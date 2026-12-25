"""Тесты TeacherService"""

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.endpoints.courses.teachers.service import (
    teacher_service,
)
from backend.models import CourseMembership, User
from backend.models.users import Role


async def _create_user(
    db_session: AsyncSession,
    email: str = "t@t.com",
    role: Role = Role.TEACHER,
) -> User:
    u = User(email=email, password_hash="h", first_name="A", last_name="B", role=role)
    db_session.add(u)
    await db_session.commit()
    return u


async def _create_course(db_session: AsyncSession, user: User):
    from backend.api.endpoints.courses.service import course_service

    return await course_service.create_course(
        author_id=user.id,
        title="Test",
        description="Test course description",
        session=db_session,
    )


@pytest.mark.asyncio
async def test_add_teachers(db_session: AsyncSession):
    owner = await _create_user(db_session, "owner@t.com")
    teacher = await _create_user(db_session, "teacher@t.com", role=Role.TEACHER)
    course = await _create_course(db_session, owner)

    teachers = await teacher_service.add_teachers(
        course.id,
        [teacher.id],
        added_by_user_id=owner.id,
        session=db_session,
    )
    assert len(teachers) == 1
    assert teachers[0].user_id == teacher.id

    # Назначенному преподавателю автоматически создаётся активный CourseMembership
    membership_stmt = select(CourseMembership).where(
        CourseMembership.course_id == course.id,
        CourseMembership.user_id == teacher.id,
    )
    membership = (await db_session.execute(membership_stmt)).scalar_one_or_none()
    assert membership is not None and membership.is_active is True


@pytest.mark.asyncio
async def test_add_student_as_teacher_rejected(db_session: AsyncSession):
    owner = await _create_user(db_session, "owner@t.com")
    student = await _create_user(db_session, "student@t.com", role=Role.STUDENT)
    course = await _create_course(db_session, owner)

    with pytest.raises(HTTPException) as exc:
        await teacher_service.add_teachers(
            course.id, [student.id], owner.id, db_session
        )
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_list_teachers(db_session: AsyncSession):
    owner = await _create_user(db_session)
    teacher1 = await _create_user(db_session, "t1@t.com", role=Role.TEACHER)
    teacher2 = await _create_user(db_session, "t2@t.com", role=Role.TEACHER)
    course = await _create_course(db_session, owner)

    await teacher_service.add_teachers(
        course.id, [teacher1.id, teacher2.id], owner.id, db_session
    )

    result = await teacher_service.list_teachers(course.id, db_session)
    assert len(result) == 2


@pytest.mark.asyncio
async def test_remove_teachers(db_session: AsyncSession):
    owner = await _create_user(db_session, "owner@t.com")
    teacher = await _create_user(db_session, "teacher@t.com", role=Role.TEACHER)
    course = await _create_course(db_session, owner)

    await teacher_service.add_teachers(course.id, [teacher.id], owner.id, db_session)
    await teacher_service.remove_teachers(course.id, [teacher.id], db_session)

    result = await teacher_service.list_teachers(course.id, db_session)
    assert len(result) == 0
