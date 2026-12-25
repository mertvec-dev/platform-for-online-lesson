"""Тесты фикса participant.sid в webhook и агрегированной аналитики посещаемости."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.endpoints.auth.jwt_tokens import create_token
from backend.api.endpoints.courses.service import course_service
from backend.api.endpoints.livekit.webhook import _extract_session_id
from backend.models import CourseTeacher, Lesson, LessonLog, User
from backend.models.users import Role


def _auth_headers(user_id: int) -> dict[str, str]:
    token = create_token({"user_id": user_id}, expires_in=300, token_type="access")
    return {"Authorization": f"Bearer {token}"}


def test_webhook_extracts_participant_sid_over_event_id():
    event_with_sid = SimpleNamespace(
        id="EV_different_each_time",
        participant=SimpleNamespace(sid="PA_stable_session_123"),
    )
    assert _extract_session_id(event_with_sid) == "PA_stable_session_123"

    fallback_event = SimpleNamespace(
        id="EV_fallback_only",
        participant=SimpleNamespace(sid=""),
    )
    assert _extract_session_id(fallback_event) == "EV_fallback_only"


@pytest.mark.asyncio
async def test_attendance_analytics_role_scoping_and_filters(
    client: AsyncClient, db_session: AsyncSession
):
    admin = User(
        email="adm@t.com",
        password_hash="h",
        first_name="Админ",
        last_name="Главный",
        role=Role.ADMIN,
        is_active=True,
    )
    teacher_a = User(
        email="ta@t.com",
        password_hash="h",
        first_name="Анна",
        last_name="Соколова",
        role=Role.TEACHER,
        is_active=True,
    )
    teacher_b = User(
        email="tb@t.com",
        password_hash="h",
        first_name="Борис",
        last_name="Волков",
        role=Role.TEACHER,
        is_active=True,
    )
    student_1 = User(
        email="s1@t.com",
        password_hash="h",
        first_name="Иван",
        last_name="Петров",
        role=Role.STUDENT,
        is_active=True,
    )
    student_2 = User(
        email="s2@t.com",
        password_hash="h",
        first_name="Мария",
        last_name="Иванова",
        role=Role.STUDENT,
        is_active=True,
    )
    db_session.add_all([admin, teacher_a, teacher_b, student_1, student_2])
    await db_session.commit()

    course_a = await course_service.create_course(
        author_id=teacher_a.id,
        title="Алгебра",
        description="Описание тестового курса по алгебре",
        session=db_session,
    )
    course_b = await course_service.create_course(
        author_id=teacher_b.id,
        title="История",
        description="Описание тестового курса по истории",
        session=db_session,
    )
    # Назначаем teacher_a сопреподавателем? Не здесь — проверим строгую изоляцию от course_b.
    base_time = datetime(2026, 7, 10, 10, 0, tzinfo=timezone.utc)
    lesson_a = Lesson(
        course_id=course_a.id,
        title="Квадратные уравнения",
        description="Описание первого урока по алгебре",
        max_participants=20,
        scheduled_at=base_time,
    )
    lesson_b = Lesson(
        course_id=course_b.id,
        title="Древний Рим",
        description="Описание первого урока по истории",
        max_participants=20,
        scheduled_at=base_time + timedelta(days=1),
    )
    db_session.add_all([lesson_a, lesson_b])
    await db_session.commit()

    db_session.add_all(
        [
            LessonLog(
                lesson_id=lesson_a.id,
                user_id=student_1.id,
                session_id="PA_1",
                joined_at=base_time,
                left_at=base_time + timedelta(minutes=45),
                duration_seconds=2700,
            ),
            LessonLog(
                lesson_id=lesson_a.id,
                user_id=student_2.id,
                session_id="PA_2",
                joined_at=base_time,
                left_at=base_time + timedelta(minutes=10),
                duration_seconds=600,
            ),
            # Открытая сессия без left_at
            LessonLog(
                lesson_id=lesson_b.id,
                user_id=student_1.id,
                session_id="PA_3",
                joined_at=base_time + timedelta(days=1),
                left_at=None,
                duration_seconds=None,
            ),
        ]
    )
    await db_session.commit()

    # Ученик получает 403
    student_resp = await client.get(
        "/analytics/attendance",
        headers=_auth_headers(student_1.id),
    )
    assert student_resp.status_code == 403

    # Преподаватель А видит только свой курс и получает пустой raw-журнал sessions
    ta_resp = await client.get(
        "/analytics/attendance",
        headers=_auth_headers(teacher_a.id),
    )
    assert ta_resp.status_code == 200
    ta_data = ta_resp.json()["data"]
    assert ta_data["is_admin"] is False
    assert [c["id"] for c in ta_data["courses"]] == [course_a.id]
    assert ta_data["sessions"] == []
    assert ta_data["summary"]["total_sessions"] == 2
    assert ta_data["summary"]["unique_students"] == 2

    # Чужой курс для teacher_a -> 403
    forbidden_course = await client.get(
        f"/analytics/attendance?course_id={course_b.id}",
        headers=_auth_headers(teacher_a.id),
    )
    assert forbidden_course.status_code == 403

    # Назначение CourseTeacher открывает доступ к курсу
    db_session.add(
        CourseTeacher(
            course_id=course_b.id,
            user_id=teacher_a.id,
            added_by_user_id=admin.id,
        )
    )
    await db_session.commit()
    ta_shared = await client.get(
        f"/analytics/attendance?course_id={course_b.id}",
        headers=_auth_headers(teacher_a.id),
    )
    assert ta_shared.status_code == 200
    assert ta_shared.json()["data"]["summary"]["open_sessions"] == 1

    # Админ видит всё, журнал сессий и фильтр порога
    adm_resp = await client.get(
        "/analytics/attendance?min_duration_minutes=30&threshold_mode=below&include_open=false",
        headers=_auth_headers(admin.id),
    )
    assert adm_resp.status_code == 200
    adm_data = adm_resp.json()["data"]
    assert adm_data["is_admin"] is True
    assert len(adm_data["courses"]) == 2
    assert adm_data["summary"]["open_sessions"] == 0
    assert [s["user_id"] for s in adm_data["students"]] == [student_2.id]
    assert adm_data["students"][0]["meets_threshold"] is False
    assert len(adm_data["sessions"]) == 2
    assert adm_data["sessions"][0]["session_id"] in ("PA_1", "PA_2")


@pytest.mark.asyncio
async def test_chat_history_isolated_by_lesson_and_includes_author_name(
    client: AsyncClient, db_session: AsyncSession
):
    from backend.api.endpoints.chat.service import chat_message_service

    owner = User(
        email="chat-owner@t.com",
        password_hash="h",
        first_name="Ольга",
        last_name="Смирнова",
        role=Role.TEACHER,
        is_active=True,
    )
    db_session.add(owner)
    await db_session.commit()

    course = await course_service.create_course(
        author_id=owner.id,
        title="Биология",
        description="Описание тестового курса по биологии",
        session=db_session,
    )
    lesson = Lesson(
        course_id=course.id,
        title="Клетка",
        description="Строение клетки и органоиды",
        scheduled_at=datetime(2026, 7, 10, 12, 0, tzinfo=timezone.utc),
    )
    db_session.add(lesson)
    await db_session.commit()

    await chat_message_service.save(course.id, owner.id, "Общее сообщение курса", db_session)
    await chat_message_service.save(
        course.id, owner.id, "Вопрос прямо на уроке", db_session, lesson_id=lesson.id
    )

    course_resp = await client.get(
        f"/courses/{course.slug}/messages",
        headers=_auth_headers(owner.id),
    )
    assert course_resp.status_code == 200
    course_msgs = course_resp.json()["data"]
    assert [m["text"] for m in course_msgs] == ["Общее сообщение курса"]
    assert course_msgs[0]["author_name"] == "Ольга Смирнова"

    lesson_resp = await client.get(
        f"/courses/{course.slug}/messages?lesson_id={lesson.id}",
        headers=_auth_headers(owner.id),
    )
    assert lesson_resp.status_code == 200
    lesson_msgs = lesson_resp.json()["data"]
    assert [m["text"] for m in lesson_msgs] == ["Вопрос прямо на уроке"]
    assert lesson_msgs[0]["lesson_id"] == lesson.id
    assert lesson_msgs[0]["author_name"] == "Ольга Смирнова"


@pytest.mark.asyncio
async def test_breakout_state_returns_full_roster_across_groups(
    client: AsyncClient, db_session: AsyncSession
):
    from unittest.mock import AsyncMock, MagicMock, patch

    teacher = User(
        email="br-t@t.com",
        password_hash="h",
        first_name="Елена",
        last_name="Орлова",
        role=Role.TEACHER,
        is_active=True,
    )
    student = User(
        email="br-s@t.com",
        password_hash="h",
        first_name="Дмитрий",
        last_name="Котов",
        role=Role.STUDENT,
        is_active=True,
    )
    db_session.add_all([teacher, student])
    await db_session.commit()

    course = await course_service.create_course(
        author_id=teacher.id,
        title="Физика",
        description="Описание тестового курса по физике",
        session=db_session,
    )
    lesson = Lesson(
        course_id=course.id,
        title="Механика",
        description="Основы кинематики и динамики",
        scheduled_at=datetime(2026, 7, 10, 12, 0, tzinfo=timezone.utc),
    )
    db_session.add(lesson)
    await db_session.commit()

    fake_redis = MagicMock()
    fake_redis.smembers = AsyncMock(return_value={"practice"})
    fake_redis.hgetall = AsyncMock(return_value={str(student.id): "practice"})

    async def _fake_list(room_name: str):
        if room_name.endswith("_group_practice"):
            return [{"identity": str(student.id), "name": "Дмитрий Котов", "hand_raised": True}]
        return [{"identity": str(teacher.id), "name": "Елена Орлова", "hand_raised": False}]

    with (
        patch(
            "backend.api.endpoints.courses.lessons.breakout.redis_client.get_client",
            return_value=fake_redis,
        ),
        patch(
            "backend.api.endpoints.courses.lessons.breakout.livekit.list_room_participants",
            side_effect=_fake_list,
        ),
    ):
        resp = await client.get(
            f"/courses/{course.slug}/lessons/{lesson.id}/breakout/state",
            headers=_auth_headers(teacher.id),
        )

    assert resp.status_code == 200
    participants = resp.json()["data"]["participants"]
    assert len(participants) == 2
    by_id = {p["user_id"]: p for p in participants}
    assert by_id[student.id]["group"] == "practice"
    assert by_id[student.id]["online"] is True
    assert by_id[student.id]["hand_raised"] is True
    assert by_id[student.id]["first_name"] == "Дмитрий"
    assert by_id[teacher.id]["group"] == "main"

