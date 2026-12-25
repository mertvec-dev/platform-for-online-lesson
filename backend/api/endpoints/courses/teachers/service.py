"""Сервисы для управления учителями"""

import logging
from typing import cast

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .....models import CourseMembership, CourseTeacher, User
from .....models.users import Role

logger = logging.getLogger(__name__)


class TeacherService:
    async def add_teachers(
        self,
        course_id: int,
        user_ids: list[int],
        added_by_user_id: int,
        session: AsyncSession,
    ) -> list[CourseTeacher]:
        # Убираем дубликаты из входного списка с сохранением порядка.
        unique_ids = list(dict.fromkeys(user_ids))

        users_stmt = select(User).where(User.id.in_(unique_ids))  # type: ignore[arg-type]
        users = (await session.execute(users_stmt)).scalars().all()
        users_by_id = {user.id: user for user in users}

        missing_ids = [uid for uid in unique_ids if uid not in users_by_id]
        if missing_ids:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Пользователи не найдены: {missing_ids}",
            )

        invalid_role_ids = [
            uid
            for uid in unique_ids
            if users_by_id[uid].role not in (Role.TEACHER, Role.ADMIN)
        ]
        if invalid_role_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Назначать преподавателем курса можно только пользователей "
                    f"с ролью teacher или admin: {invalid_role_ids}"
                ),
            )

        existing_stmt = select(CourseTeacher.user_id).where(  # type: ignore[arg-type]
            CourseTeacher.course_id == course_id,  # type: ignore[arg-type]
            CourseTeacher.user_id.in_(unique_ids),  # type: ignore[arg-type]
        )
        existing_teacher_ids = set((await session.execute(existing_stmt)).scalars().all())
        new_ids = [uid for uid in unique_ids if uid not in existing_teacher_ids]
        if not new_ids:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Указанные пользователи уже назначены преподавателями курса",
            )

        teachers = [
            CourseTeacher(
                course_id=course_id,
                user_id=uid,
                added_by_user_id=added_by_user_id,
            )
            for uid in new_ids
        ]
        session.add_all(teachers)

        # Выдаём назначенным преподавателям активный CourseMembership, чтобы
        # курс отображался в /courses/my и были доступны просмотр, уроки и чат.
        memberships_stmt = select(CourseMembership).where(
            CourseMembership.course_id == course_id,  # type: ignore[arg-type]
            CourseMembership.user_id.in_(new_ids),  # type: ignore[arg-type]
        )
        existing_memberships = {
            m.user_id: m for m in (await session.execute(memberships_stmt)).scalars().all()
        }
        for uid in new_ids:
            membership = existing_memberships.get(uid)
            if membership is None:
                session.add(
                    CourseMembership(
                        course_id=course_id,
                        user_id=uid,
                        is_active=True,
                    )
                )
            elif not membership.is_active:
                membership.is_active = True

        await session.commit()
        logger.info(
            "Добавлены преподаватели в курс: course_id=%d, user_ids=%s",
            course_id,
            new_ids,
        )
        return teachers

    async def list_teachers(
        self,
        course_id: int,
        session: AsyncSession,
    ) -> list[CourseTeacher]:
        stmt = select(CourseTeacher).where(CourseTeacher.course_id == course_id)  # type: ignore[arg-type]
        result = await session.execute(stmt)
        return cast("list[CourseTeacher]", result.scalars().all())

    async def remove_teachers(
        self,
        course_id: int,
        user_ids: list[int],
        session: AsyncSession,
    ) -> None:
        stmt = select(CourseTeacher).where(
            CourseTeacher.course_id == course_id,  # type: ignore[arg-type]
            CourseTeacher.user_id.in_(user_ids),  # type: ignore[arg-type]
        )
        result = await session.execute(stmt)
        assignments = result.scalars().all()

        if not assignments:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Указанные преподаватели не найдены в курсе",
            )

        for assignment in assignments:
            await session.delete(assignment)
        await session.commit()
        logger.info(
            "Удалены преподаватели из курса: course_id=%d, user_ids=%s",
            course_id,
            user_ids,
        )


teacher_service = TeacherService()
