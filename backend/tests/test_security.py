"""Регрессионные тесты безопасности и авторизации."""

import base64
import json
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.core.config import Config
from backend.api.core.livekit_service import LiveKitService
from backend.api.endpoints.auth.jwt_tokens import create_token, extract_user_id
from backend.api.endpoints.auth.service import auth_service
from backend.api.endpoints.courses.service import course_service
from backend.models import Course, CourseMembership, CourseTeacher, Lesson, User
from backend.models.users import Role


def _auth_headers(user_id: int, token_type: str = "access") -> dict[str, str]:
    token = create_token({"user_id": user_id}, expires_in=300, token_type=token_type)  # type: ignore[arg-type]
    return {"Authorization": f"Bearer {token}"}


async def _make_user(
    session: AsyncSession,
    email: str,
    role: Role = Role.STUDENT,
    *,
    is_active: bool = True,
) -> User:
    user = User(
        email=email,
        password_hash="hashed",
        first_name="Test",
        last_name="User",
        role=role,
        is_active=is_active,
    )
    session.add(user)
    await session.commit()
    return user


async def _make_course_and_lesson(
    session: AsyncSession,
    owner: User,
    title: str = "Курс по математике",
) -> tuple[Course, Lesson]:
    course = await course_service.create_course(
        author_id=owner.id,
        title=title,
        description="Описание тестового курса для проверки доступа",
        session=session,
    )
    lesson = Lesson(
        course_id=course.id,
        title="Урок 1",
        description="Описание тестового урока один",
        max_participants=20,
        scheduled_at=datetime(2026, 7, 10, 12, 0, tzinfo=timezone.utc),
    )
    session.add(lesson)
    await session.commit()
    return course, lesson


@pytest.mark.asyncio
async def test_members_endpoints_require_auth(
    client: AsyncClient, db_session: AsyncSession
):
    owner = await _make_user(db_session, "owner@t.com", Role.TEACHER)
    course, _ = await _make_course_and_lesson(db_session, owner)

    get_resp = await client.get(f"/courses/{course.slug}/members")
    assert get_resp.status_code == 401

    del_resp = await client.request(
        "DELETE",
        f"/courses/{course.slug}/members",
        json={"user_ids": [owner.id]},
    )
    assert del_resp.status_code == 401


@pytest.mark.asyncio
async def test_members_rbac_and_creator_protection(
    client: AsyncClient, db_session: AsyncSession
):
    owner = await _make_user(db_session, "owner@t.com", Role.TEACHER)
    student = await _make_user(db_session, "student@t.com", Role.STUDENT)
    outsider = await _make_user(db_session, "outsider@t.com", Role.STUDENT)
    course, _ = await _make_course_and_lesson(db_session, owner)

    db_session.add(CourseMembership(course_id=course.id, user_id=student.id))
    await db_session.commit()

    # Посторонний не может просматривать участников
    outsider_resp = await client.get(
        f"/courses/{course.slug}/members",
        headers=_auth_headers(outsider.id),
    )
    assert outsider_resp.status_code == 403

    # Участник может просматривать, но не удалять
    student_get = await client.get(
        f"/courses/{course.slug}/members",
        headers=_auth_headers(student.id),
    )
    assert student_get.status_code == 200

    student_del = await client.request(
        "DELETE",
        f"/courses/{course.slug}/members",
        json={"user_ids": [student.id]},
        headers=_auth_headers(student.id),
    )
    assert student_del.status_code == 403

    # Создатель не может исключить сам себя
    self_del = await client.request(
        "DELETE",
        f"/courses/{course.slug}/members",
        json={"user_ids": [owner.id]},
        headers=_auth_headers(owner.id),
    )
    assert self_del.status_code == 400

    # Создатель может исключить студента
    owner_del = await client.request(
        "DELETE",
        f"/courses/{course.slug}/members",
        json={"user_ids": [student.id]},
        headers=_auth_headers(owner.id),
    )
    assert owner_del.status_code == 200


@pytest.mark.asyncio
async def test_teacher_cannot_delete_lesson_but_admin_can(
    client: AsyncClient, db_session: AsyncSession
):
    owner = await _make_user(db_session, "owner@t.com", Role.TEACHER)
    teacher = await _make_user(db_session, "teacher@t.com", Role.TEACHER)
    admin = await _make_user(db_session, "admin@t.com", Role.ADMIN)
    course, lesson = await _make_course_and_lesson(db_session, owner)

    db_session.add(
        CourseTeacher(
            course_id=course.id,
            user_id=teacher.id,
            added_by_user_id=owner.id,
        )
    )
    await db_session.commit()

    # Назначенный преподаватель может запустить урок
    start_resp = await client.post(
        f"/courses/{course.slug}/lessons/{lesson.id}/start",
        json={},
        headers=_auth_headers(teacher.id),
    )
    assert start_resp.status_code == 200

    # Но не может удалить урок (нет Permission.LESSON_DELETE)
    teacher_del = await client.delete(
        f"/courses/{course.slug}/lessons/{lesson.id}",
        headers=_auth_headers(teacher.id),
    )
    assert teacher_del.status_code == 403

    # Создатель-преподаватель тоже не может удалить урок
    owner_del = await client.delete(
        f"/courses/{course.slug}/lessons/{lesson.id}",
        headers=_auth_headers(owner.id),
    )
    assert owner_del.status_code == 403

    # Админ может удалить урок
    admin_del = await client.delete(
        f"/courses/{course.slug}/lessons/{lesson.id}",
        headers=_auth_headers(admin.id),
    )
    assert admin_del.status_code == 200


@pytest.mark.asyncio
async def test_lesson_slug_mismatch_returns_404(
    client: AsyncClient, db_session: AsyncSession
):
    owner = await _make_user(db_session, "owner@t.com", Role.TEACHER)
    course_a, _ = await _make_course_and_lesson(db_session, owner, "Курс А")
    _, lesson_b = await _make_course_and_lesson(db_session, owner, "Курс Б")

    resp = await client.get(
        f"/courses/{course_a.slug}/lessons/{lesson_b.id}",
        headers=_auth_headers(owner.id),
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_refresh_token_cannot_be_used_as_access_token(
    client: AsyncClient, db_session: AsyncSession
):
    user = await _make_user(db_session, "u@t.com", Role.STUDENT)
    refresh_jwt = create_token({"user_id": user.id}, expires_in=300, token_type="refresh")

    assert extract_user_id(refresh_jwt, expected_type="access") is None
    assert extract_user_id(refresh_jwt, expected_type="refresh") == user.id

    resp = await client.get(
        "/users/me",
        headers={"Authorization": f"Bearer {refresh_jwt}"},
    )
    assert resp.status_code == 401


def test_bool_user_id_in_jwt_is_rejected():
    token = create_token({"user_id": True}, expires_in=300, token_type="access")
    assert extract_user_id(token, expected_type="access") is None


@pytest.mark.asyncio
async def test_access_token_rejected_on_refresh(db_session: AsyncSession):
    user = await _make_user(db_session, "u@t.com", Role.STUDENT)
    access_jwt = create_token({"user_id": user.id}, expires_in=300, token_type="access")

    with pytest.raises(HTTPException) as exc:
        await auth_service.refresh_token(access_jwt, db_session)
    assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_deactivated_user_cannot_refresh_and_jti_consumed(
    db_session: AsyncSession,
):
    user = await _make_user(db_session, "u@t.com", Role.STUDENT, is_active=False)
    refresh_jwt = create_token({"user_id": user.id}, expires_in=300, token_type="refresh")

    mock_getdel = AsyncMock(return_value=str(user.id))
    with patch(
        "backend.api.endpoints.auth.service.redis_client.get_delete_cache",
        mock_getdel,
    ):
        with pytest.raises(HTTPException) as exc:
            await auth_service.refresh_token(refresh_jwt, db_session)
    assert exc.value.status_code == 403
    mock_getdel.assert_awaited_once()


def test_config_rejects_wildcard_cors_and_default_prod_livekit():
    base_kwargs = {
        "_env_file": None,
        "ENVIRONMENT": "production",
        "POSTGRES_PASSWORD": "strong-pg-password-123",
        "REDIS_PASSWORD": "strong-redis-password-123",
        "JWT_SECRET_KEY": "strong-jwt-secret-key",
        "WEBHOOK_SECRET": "strong-webhook-secret",
        "SMTP_PASSWORD": "strong-smtp-password",
        "DEFAULT_ADMIN_PASSWORD": "strong-admin-password-123",
        "LIVEKIT_API_KEY": "strong-livekit-key",
        "LIVEKIT_API_SECRET": "strong-livekit-secret",
        "ALLOWED_ORIGINS": ["https://edu.example.com"],
    }

    # Валидный prod-конфиг создаётся без ошибок
    cfg = Config(**base_kwargs)
    assert cfg.ALLOWED_ORIGINS == ["https://edu.example.com"]

    with pytest.raises(ValueError, match="ALLOWED_ORIGINS"):
        Config(**{**base_kwargs, "ALLOWED_ORIGINS": ["*"]})

    with pytest.raises(ValueError, match="LIVEKIT_API_KEY"):
        Config(**{**base_kwargs, "LIVEKIT_API_KEY": "CHANGE_IT_IMMEDIATELY!!!"})

    with pytest.raises(ValueError, match="LIVEKIT_API_SECRET"):
        Config(**{**base_kwargs, "LIVEKIT_API_SECRET": "CHANGE_IT_IMMEDIATELY!!!"})


def test_livekit_preview_token_keeps_subscribe_enabled():
    service = LiveKitService()
    jwt_token = service.generate_token(
        room_name="course_1_lesson_2",
        participant_id="42",
        participant_name="Иван Петров",
        can_publish=False,
    )
    payload_b64 = jwt_token.split(".")[1]
    padded = payload_b64 + "=" * (-len(payload_b64) % 4)
    payload = json.loads(base64.urlsafe_b64decode(padded))

    assert payload["video"]["canPublish"] is False
    assert payload["video"]["canSubscribe"] is True
    assert payload["video"]["roomJoin"] is True
    assert payload["video"]["canUpdateOwnMetadata"] is True


@pytest.mark.asyncio
async def test_lower_hands_requires_teacher_and_calls_livekit(
    client: AsyncClient, db_session: AsyncSession
):
    owner = await _make_user(db_session, "owner@t.com", Role.TEACHER)
    student = await _make_user(db_session, "student@t.com", Role.STUDENT)
    course, lesson = await _make_course_and_lesson(db_session, owner)
    db_session.add(CourseMembership(course_id=course.id, user_id=student.id))
    await db_session.commit()

    # Ученик не может опускать руки всем участникам
    student_resp = await client.post(
        f"/courses/{course.slug}/lessons/{lesson.id}/breakout/lower-hands",
        json={"group": "main"},
        headers=_auth_headers(student.id),
    )
    assert student_resp.status_code == 403

    mock_clear = AsyncMock(return_value=2)
    with patch(
        "backend.api.endpoints.courses.lessons.breakout.livekit.clear_room_attributes",
        mock_clear,
    ):
        owner_resp = await client.post(
            f"/courses/{course.slug}/lessons/{lesson.id}/breakout/lower-hands",
            json={"group": "practice"},
            headers=_auth_headers(owner.id),
        )
    assert owner_resp.status_code == 200
    assert owner_resp.json()["data"]["lowered_count"] == 2
    mock_clear.assert_awaited_once_with(
        f"course_{course.id}_lesson_{lesson.id}_group_practice",
        ["hand_raised", "hand_raised_at"],
    )
