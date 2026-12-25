"""Зависимости и политики для уроков"""

from collections.abc import Awaitable, Callable

from fastapi import Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from .....models import Course, Lesson, User
from .....models.users import Role
from ....core import db
from ....core.access_helpers import (
    _course_membership_exists,
    _course_teacher_assignment_exists,
    get_course_by_slug_or_404,
    get_lesson_or_404,
)
from ....core.permissions import Permission, RolePermissions
from ...auth.dependencies import get_current_user


class LessonAccessPolicy:
    """Правила доступа к урокам."""

    @staticmethod
    def can_view_lesson(
        user: User,
        course: Course,
        *,
        has_membership: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_VIEW):
            return False
        return course.created_by_user_id == user.id or has_membership

    @staticmethod
    def can_create_lesson(
        user: User,
        course: Course,
        *,
        is_course_teacher: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_CREATE):
            return False
        return course.created_by_user_id == user.id or is_course_teacher

    @staticmethod
    def can_update_lesson(
        user: User,
        course: Course,
        *,
        is_course_teacher: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_UPDATE):
            return False
        return course.created_by_user_id == user.id or is_course_teacher

    @staticmethod
    def can_delete_lesson(
        user: User,
        course: Course,
        *,
        is_course_teacher: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_DELETE):
            return False
        return course.created_by_user_id == user.id or is_course_teacher

    @staticmethod
    def can_start_lesson(
        user: User,
        course: Course,
        *,
        is_course_teacher: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_START):
            return False
        return course.created_by_user_id == user.id or is_course_teacher

    @staticmethod
    def can_end_lesson(
        user: User,
        course: Course,
        *,
        is_course_teacher: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_END):
            return False
        return course.created_by_user_id == user.id or is_course_teacher

    @staticmethod
    def can_view_lesson_logs(
        user: User,
        course: Course,
        *,
        is_course_teacher: bool,
    ) -> bool:
        if user.role == Role.ADMIN:
            return True
        if not RolePermissions.allows(user.role, Permission.LESSON_VIEW_LOGS):
            return False
        return course.created_by_user_id == user.id or is_course_teacher


def _ensure_lesson_belongs_to_course(lesson: Lesson, course: Course) -> None:
    if lesson.course_id != course.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Урок не найден в этом курсе",
        )


def _require_lesson_policy(
    policy_check: Callable[..., bool],
    error_detail: str,
) -> Callable[..., Awaitable[Lesson]]:
    """Фабрика FastAPI-зависимостей для проверки конкретного права на урок.

    Принимает метод из `LessonAccessPolicy` (например, `can_delete_lesson`),
    проверяет, что `lesson` действительно относится к курсу из `{slug}`,
    и возвращает 403 с понятным сообщением, если у роли нет нужного разрешения.
    """
    async def dependency(
        course: Course = Depends(get_course_by_slug_or_404),
        lesson: Lesson = Depends(get_lesson_or_404),
        current_user: User = Depends(get_current_user),
        session: AsyncSession = Depends(db.get_session),
    ) -> Lesson:
        _ensure_lesson_belongs_to_course(lesson, course)
        is_course_teacher = await _course_teacher_assignment_exists(
            session,
            course.id,
            current_user.id,
        )
        if policy_check(
            current_user,
            course,
            is_course_teacher=is_course_teacher,
        ):
            return lesson
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=error_detail,
        )

    return dependency


async def ensure_lesson_course_member_or_admin(
    course: Course = Depends(get_course_by_slug_or_404),
    lesson: Lesson = Depends(get_lesson_or_404),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(db.get_session),
) -> Lesson:
    """Разрешает доступ к уроку участнику его курса или администратору"""
    _ensure_lesson_belongs_to_course(lesson, course)

    has_membership = await _course_membership_exists(
        session,
        course.id,
        current_user.id,
    )

    if LessonAccessPolicy.can_view_lesson(
        current_user, course, has_membership=has_membership
    ):
        return lesson

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Пользователь не имеет доступа к этому уроку",
    )


ensure_can_update_lesson = _require_lesson_policy(
    LessonAccessPolicy.can_update_lesson,
    "Недостаточно прав для изменения урока",
)
ensure_can_start_lesson = _require_lesson_policy(
    LessonAccessPolicy.can_start_lesson,
    "Недостаточно прав для запуска урока",
)
ensure_can_end_lesson = _require_lesson_policy(
    LessonAccessPolicy.can_end_lesson,
    "Недостаточно прав для завершения урока",
)
ensure_can_delete_lesson = _require_lesson_policy(
    LessonAccessPolicy.can_delete_lesson,
    "Недостаточно прав для удаления урока",
)
ensure_can_view_lesson_logs = _require_lesson_policy(
    LessonAccessPolicy.can_view_lesson_logs,
    "Недостаточно прав для просмотра логов урока",
)
