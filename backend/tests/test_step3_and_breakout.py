"""Тесты шага 3 и MVP breakout-комнат."""

import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.core.livekit_service import LiveKitService, normalize_group_name
from backend.api.core.webhook_worker import WebhookBufferWorker
from backend.api.core.websocket import ConnectionManager
from backend.api.endpoints.auth.service import auth_service
from backend.api.endpoints.auth.teacher_invites.service import teacher_invite_service
from backend.api.endpoints.courses.invites.service import invites_service
from backend.api.endpoints.courses.service import course_service
from backend.api.endpoints.lessons_logs.service import parse_room_name
from backend.models import CourseMembership, Lesson, LessonLog, User
from backend.models.users import Role


def test_breakout_room_names_and_regex():
    lk = LiveKitService()
    assert lk.room_name(1, 2) == "course_1_lesson_2"
    assert lk.room_name(1, 2, "main") == "course_1_lesson_2"
    assert lk.room_name(1, 2, "Practice-1") == "course_1_lesson_2_group_practice-1"

    assert parse_room_name("course_1_lesson_2") == (1, 2)
    assert parse_room_name("course_1_lesson_2_group_practice-1") == (1, 2)
    assert parse_room_name("course_1_lesson_2_group_bad!") is None

    with pytest.raises(ValueError):
        normalize_group_name("../evil")


@pytest.mark.asyncio
async def test_connection_manager_multitab_and_targeted_delivery():
    manager = ConnectionManager()
    ws_tab1 = AsyncMock()
    ws_tab2 = AsyncMock()
    fake_task1 = MagicMock()
    fake_task2 = MagicMock()

    manager._connections[(1, 10)] = {ws_tab1: fake_task1, ws_tab2: fake_task2}
    assert manager.active_connections == 2

    # Отключение первой вкладки не трогает вторую
    manager.disconnect(ws_tab1, user_id=10, course_id=1)
    fake_task1.cancel.assert_called_once()
    fake_task2.cancel.assert_not_called()
    assert manager.active_connections == 1

    # send_to_users публикует конверт с target_user_ids в Redis Pub/Sub
    with patch(
        "backend.api.core.websocket.redis_pubsub.publish",
        new_callable=AsyncMock,
    ) as mock_publish:
        await manager.send_to_users(
            course_id=1,
            target_user_ids=[10],
            payload={"type": "room_switch", "group": "practice"},
        )
    mock_publish.assert_awaited_once()
    channel, raw = mock_publish.call_args.args
    assert channel == "chat:room:1"
    data = json.loads(raw)
    assert data["target_user_ids"] == [10]
    assert data["type"] == "room_switch"


@pytest.mark.asyncio
async def test_registration_stores_json_and_normalizes_email(db_session: AsyncSession):
    with (
        patch(
            "backend.api.endpoints.auth.service.request_verification",
            new_callable=AsyncMock,
        ) as mock_send,
        patch(
            "backend.api.endpoints.auth.service.redis_client.set_cache",
            new_callable=AsyncMock,
        ) as mock_set,
    ):
        await auth_service.request_registration(
            email="  User@Example.COM ",
            password="strong-password-123",
            first_name="Иван|инъекция",
            last_name="Петров",
            teacher_invite_token=None,
            db_session=db_session,
        )

    mock_send.assert_awaited_once_with("user@example.com")
    key, raw_payload = mock_set.call_args.args
    assert key == "registration:user@example.com"
    parsed = json.loads(raw_payload)
    assert parsed["first_name"] == "Иван|инъекция"
    assert parsed["teacher_invite_token"] is None


@pytest.mark.asyncio
async def test_atomic_invite_consumption_respects_max_uses(db_session: AsyncSession):
    admin = User(
        email="admin@t.com",
        password_hash="h",
        first_name="A",
        last_name="B",
        role=Role.ADMIN,
    )
    student1 = User(email="s1@t.com", password_hash="h", first_name="S", last_name="1")
    student2 = User(email="s2@t.com", password_hash="h", first_name="S", last_name="2")
    db_session.add_all([admin, student1, student2])
    await db_session.commit()

    # TeacherInvite max_uses=1: второе использование получает 410
    t_invite = await teacher_invite_service.create(admin.id, 1, None, db_session)
    consumed = await teacher_invite_service.validate_and_consume(
        t_invite.token, db_session
    )
    await db_session.commit()
    assert consumed.used_count == 1

    with pytest.raises(HTTPException) as exc:
        await teacher_invite_service.validate_and_consume(t_invite.token, db_session)
    assert exc.value.status_code == 410

    # CourseInvite max_uses=1: второй участник получает 410
    course = await course_service.create_course(
        admin.id, "Алгебра", "Описание тестового курса по алгебре", db_session
    )
    c_invite = await invites_service.create_invite_ref(
        course.id, admin.id, 1, None, db_session
    )
    await invites_service.join_by_invites_ref(student1.id, c_invite.token, db_session)
    with pytest.raises(HTTPException) as exc2:
        await invites_service.join_by_invites_ref(student2.id, c_invite.token, db_session)
    assert exc2.value.status_code == 410


@pytest.mark.asyncio
async def test_list_user_courses_excludes_inactive_membership(db_session: AsyncSession):
    owner = User(
        email="owner@t.com",
        password_hash="h",
        first_name="O",
        last_name="T",
        role=Role.TEACHER,
    )
    student = User(email="st@t.com", password_hash="h", first_name="S", last_name="T")
    db_session.add_all([owner, student])
    await db_session.commit()

    course = await course_service.create_course(
        owner.id, "История", "Описание тестового курса по истории", db_session
    )
    db_session.add(
        CourseMembership(course_id=course.id, user_id=student.id, is_active=False)
    )
    await db_session.commit()

    courses = await course_service.list_user_courses(student.id, db_session)
    assert courses == []


@pytest.mark.asyncio
async def test_webhook_worker_processes_chronologically_and_clamps_duration(
    db_session: AsyncSession,
):
    owner = User(
        email="o@t.com",
        password_hash="h",
        first_name="O",
        last_name="T",
        role=Role.TEACHER,
    )
    db_session.add(owner)
    await db_session.commit()

    course = await course_service.create_course(
        owner.id, "Химия", "Описание тестового курса по химии", db_session
    )
    lesson = Lesson(
        course_id=course.id,
        title="Урок 1",
        description="Описание тестового урока по химии",
        scheduled_at=datetime(2026, 7, 10, 12, 0, tzinfo=timezone.utc),
    )
    db_session.add(lesson)
    await db_session.commit()

    # Порядок в Redis после LPUSH: [новый join, старый leave, самый старый join]
    raw_items = [
        json.dumps(
            {
                "event": "participant_joined",
                "lesson_id": lesson.id,
                "user_id": owner.id,
                "session_id": "sess-2",
                "joined_at": "2026-07-10T12:05:00+00:00",
            }
        ),
        json.dumps(
            {
                "event": "participant_left",
                "lesson_id": lesson.id,
                "user_id": owner.id,
                "session_id": None,  # проверяем, что закроется именно sess-1, а не sess-2
                "left_at": "2026-07-10T11:59:00+00:00",  # раньше joined_at → clamp в 0
            }
        ),
        json.dumps(
            {
                "event": "participant_joined",
                "lesson_id": lesson.id,
                "user_id": owner.id,
                "session_id": "sess-1",
                "joined_at": "2026-07-10T12:00:00+00:00",
            }
        ),
    ]

    fake_pipe = MagicMock()
    fake_pipe.execute = AsyncMock(return_value=(raw_items, 1))
    fake_redis = SimpleNamespace(
        llen=AsyncMock(return_value=len(raw_items)),
        pipeline=MagicMock(return_value=fake_pipe),
        rpush=AsyncMock(),
    )

    class _FakeDb:
        def session(self):
            class _Ctx:
                async def __aenter__(self):
                    return db_session

                async def __aexit__(self, *args):
                    return False

            return _Ctx()

    worker = WebhookBufferWorker()
    worker.connect_db(_FakeDb())  # type: ignore[arg-type]

    with patch(
        "backend.api.core.webhook_worker.redis_client.get_client",
        return_value=fake_redis,
    ):
        await worker._flush()

    logs = (
        await db_session.execute(
            select(LessonLog).where(LessonLog.lesson_id == lesson.id).order_by(LessonLog.id)
        )
    ).scalars().all()
    assert len(logs) == 2
    assert logs[0].session_id == "sess-1"
    assert logs[0].duration_seconds == 0
    assert logs[1].session_id == "sess-2"
    assert logs[1].left_at is None


@pytest.mark.asyncio
async def test_logout_revokes_refresh_jti_and_ignores_access_or_missing():
    from backend.api.endpoints.auth.jwt_tokens import create_token, verify_token

    refresh_jwt = create_token({"user_id": 7}, expires_in=300, token_type="refresh")
    access_jwt = create_token({"user_id": 7}, expires_in=300, token_type="access")
    jti = verify_token(refresh_jwt)["jti"]  # type: ignore[index]

    with patch(
        "backend.api.endpoints.auth.service.redis_client.delete_cache",
        new_callable=AsyncMock,
    ) as mock_del:
        await auth_service.logout(None)
        await auth_service.logout(access_jwt)
        mock_del.assert_not_awaited()

        await auth_service.logout(refresh_jwt)
        mock_del.assert_awaited_once_with(f"refresh:jti:{jti}")


def test_extract_refresh_token_prefers_body_then_cookie():
    from backend.api.endpoints.auth.router import _extract_refresh_token
    from backend.api.endpoints.auth.schemas import RefreshTokenSchema

    req_with_cookie = SimpleNamespace(cookies={"refresh_token": "from-cookie"})
    req_empty = SimpleNamespace(cookies={})

    assert (
        _extract_refresh_token(req_with_cookie, None) == "from-cookie"  # type: ignore[arg-type]
    )
    assert (
        _extract_refresh_token(
            req_with_cookie,  # type: ignore[arg-type]
            RefreshTokenSchema(refresh_token="from-body"),
        )
        == "from-body"
    )
    assert _extract_refresh_token(req_empty, None) is None  # type: ignore[arg-type]
