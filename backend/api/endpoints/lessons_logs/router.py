"""Агрегированная аналитика посещаемости уроков для админа и преподавателей."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.core import ApiResponse, db
from backend.api.endpoints.auth.dependencies import get_current_user
from backend.models import Course, CourseTeacher, Lesson, LessonLog, User
from backend.models.users import Role

analytics_router = APIRouter(prefix="/analytics", tags=["analytics"])


class AnalyticsCourseOption(BaseModel):
    id: int
    slug: str
    title: str


class AnalyticsLessonOption(BaseModel):
    id: int
    course_id: int
    title: str
    scheduled_at: datetime
    status: str


class AttendanceSummary(BaseModel):
    total_lessons: int
    unique_students: int
    total_sessions: int
    open_sessions: int
    total_seconds: int
    avg_session_seconds: int


class StudentAttendanceRow(BaseModel):
    user_id: int
    first_name: str
    last_name: str
    email: str
    lessons_count: int
    sessions_count: int
    total_seconds: int
    avg_duration_seconds: int
    first_joined_at: datetime
    last_joined_at: datetime
    meets_threshold: bool | None = None


class AttendanceSessionRow(BaseModel):
    id: int
    lesson_id: int
    lesson_title: str
    course_id: int
    course_slug: str
    course_title: str
    user_id: int
    first_name: str
    last_name: str
    email: str
    session_id: str | None
    joined_at: datetime
    left_at: datetime | None
    duration_seconds: int | None


class AttendanceAnalyticsResponse(BaseModel):
    is_admin: bool
    courses: list[AnalyticsCourseOption]
    lessons: list[AnalyticsLessonOption]
    summary: AttendanceSummary
    students: list[StudentAttendanceRow]
    sessions: list[AttendanceSessionRow]


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _parse_date_bound(raw: str | None, *, end_of_day: bool = False) -> datetime | None:
    if not raw or not raw.strip():
        return None
    text = raw.strip()
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Некорректный формат даты: {raw}",
        ) from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    # Если передана дата YYYY-MM-DD без времени, правая граница включает весь день.
    if end_of_day and len(text) == 10:
        parsed = parsed.replace(hour=23, minute=59, second=59, microsecond=999999)
    return parsed


@analytics_router.get(
    "/attendance",
    summary="Статистика посещаемости уроков (админ — всё, преподаватель — свои курсы)",
    response_model=ApiResponse[AttendanceAnalyticsResponse],
)
async def get_attendance_analytics(
    course_id: int | None = Query(default=None, ge=1),
    lesson_id: int | None = Query(default=None, ge=1),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    include_open: bool = Query(default=True),
    min_duration_minutes: int | None = Query(default=None, ge=0, le=1440),
    threshold_mode: Literal["all", "passed", "below"] = Query(default="all"),
    sort_by: Literal["total_seconds", "lessons_count", "last_joined_at", "name"] = Query(
        default="total_seconds"
    ),
    sort_dir: Literal["asc", "desc"] = Query(default="desc"),
    session_limit: int = Query(default=200, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(db.get_session),
):
    if current_user.role not in (Role.ADMIN, Role.TEACHER):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Статистика посещаемости доступна только преподавателям и администраторам",
        )

    is_admin = current_user.role == Role.ADMIN
    from_dt = _parse_date_bound(date_from, end_of_day=False) if is_admin else None
    to_dt = _parse_date_bound(date_to, end_of_day=True) if is_admin else None

    # 1. Доступные курсы с учётом роли.
    if is_admin:
        course_stmt = select(Course).order_by(Course.title.asc())
    else:
        teacher_course_ids = select(CourseTeacher.course_id).where(
            CourseTeacher.user_id == current_user.id  # type: ignore[arg-type]
        )
        course_stmt = (
            select(Course)
            .where(
                or_(
                    Course.created_by_user_id == current_user.id,  # type: ignore[arg-type]
                    Course.id.in_(teacher_course_ids),  # type: ignore[arg-type]
                )
            )
            .order_by(Course.title.asc())
        )

    accessible_courses = (await session.execute(course_stmt)).scalars().all()
    course_options = [
        AnalyticsCourseOption(id=c.id, slug=c.slug, title=c.title)
        for c in accessible_courses
    ]
    accessible_ids = [c.id for c in accessible_courses]

    empty_summary = AttendanceSummary(
        total_lessons=0,
        unique_students=0,
        total_sessions=0,
        open_sessions=0,
        total_seconds=0,
        avg_session_seconds=0,
    )
    if not accessible_ids:
        return ApiResponse.ok(
            data=AttendanceAnalyticsResponse(
                is_admin=is_admin,
                courses=[],
                lessons=[],
                summary=empty_summary,
                students=[],
                sessions=[],
            ),
            message="Нет доступных курсов",
        )

    if course_id is not None and course_id not in accessible_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Нет доступа к выбранному курсу",
        )

    lesson_course_filter = [course_id] if course_id is not None else accessible_ids
    lesson_stmt = (
        select(Lesson)
        .where(Lesson.course_id.in_(lesson_course_filter))  # type: ignore[arg-type]
        .order_by(Lesson.scheduled_at.desc())
    )
    available_lessons = (await session.execute(lesson_stmt)).scalars().all()
    lesson_options = [
        AnalyticsLessonOption(
            id=ls.id,
            course_id=ls.course_id,
            title=ls.title,
            scheduled_at=_ensure_utc(ls.scheduled_at),
            status=str(ls.status.value if hasattr(ls.status, "value") else ls.status),
        )
        for ls in available_lessons
    ]

    if lesson_id is not None and not any(ls.id == lesson_id for ls in available_lessons):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Урок не найден в выбранной выборке курсов",
        )

    # 2. Загружаем логи посещений с автором, уроком и курсом.
    logs_stmt = (
        select(LessonLog, User, Lesson, Course)
        .join(User, LessonLog.user_id == User.id)  # type: ignore[arg-type]
        .join(Lesson, LessonLog.lesson_id == Lesson.id)  # type: ignore[arg-type]
        .join(Course, Lesson.course_id == Course.id)  # type: ignore[arg-type]
        .where(Lesson.course_id.in_(lesson_course_filter))  # type: ignore[arg-type]
        .order_by(LessonLog.joined_at.desc())  # type: ignore[attr-defined]
    )
    if lesson_id is not None:
        logs_stmt = logs_stmt.where(LessonLog.lesson_id == lesson_id)  # type: ignore[arg-type]
    if from_dt is not None:
        logs_stmt = logs_stmt.where(LessonLog.joined_at >= from_dt)  # type: ignore[arg-type]
    if to_dt is not None:
        logs_stmt = logs_stmt.where(LessonLog.joined_at <= to_dt)  # type: ignore[arg-type]
    if is_admin and not include_open:
        logs_stmt = logs_stmt.where(LessonLog.left_at.is_not(None))  # type: ignore[attr-defined]

    raw_rows = (await session.execute(logs_stmt)).all()

    search_q = (search or "").strip().lower()
    filtered_rows = []
    for log, user, lesson, course in raw_rows:
        if search_q:
            haystack = (
                f"{user.first_name} {user.last_name} {user.email} "
                f"{lesson.title} {course.title}"
            ).lower()
            if search_q not in haystack:
                continue
        filtered_rows.append((log, user, lesson, course))

    # 3. Агрегируем в Python (портативно между PostgreSQL и SQLite).
    per_student: dict[int, dict] = {}
    lesson_ids_seen: set[int] = set()
    total_seconds = 0
    closed_durations: list[int] = []
    open_sessions = 0
    session_rows: list[AttendanceSessionRow] = []

    for log, user, lesson, course in filtered_rows:
        joined_at = _ensure_utc(log.joined_at)
        left_at = _ensure_utc(log.left_at) if log.left_at is not None else None
        dur = log.duration_seconds
        lesson_ids_seen.add(lesson.id)

        if left_at is None:
            open_sessions += 1
        elif dur is not None:
            total_seconds += dur
            closed_durations.append(dur)

        bucket = per_student.get(user.id)
        if bucket is None:
            bucket = {
                "user_id": user.id,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "email": user.email,
                "lesson_ids": set(),
                "sessions_count": 0,
                "total_seconds": 0,
                "closed_count": 0,
                "first_joined_at": joined_at,
                "last_joined_at": joined_at,
            }
            per_student[user.id] = bucket

        bucket["lesson_ids"].add(lesson.id)
        bucket["sessions_count"] += 1
        if dur is not None:
            bucket["total_seconds"] += dur
            bucket["closed_count"] += 1
        if joined_at < bucket["first_joined_at"]:
            bucket["first_joined_at"] = joined_at
        if joined_at > bucket["last_joined_at"]:
            bucket["last_joined_at"] = joined_at

        if is_admin and len(session_rows) < session_limit:
            session_rows.append(
                AttendanceSessionRow(
                    id=log.id,
                    lesson_id=lesson.id,
                    lesson_title=lesson.title,
                    course_id=course.id,
                    course_slug=course.slug,
                    course_title=course.title,
                    user_id=user.id,
                    first_name=user.first_name,
                    last_name=user.last_name,
                    email=user.email,
                    session_id=log.session_id,
                    joined_at=joined_at,
                    left_at=left_at,
                    duration_seconds=dur,
                )
            )

    threshold_seconds = (
        min_duration_minutes * 60
        if (is_admin and min_duration_minutes is not None)
        else None
    )

    students: list[StudentAttendanceRow] = []
    for bucket in per_student.values():
        avg_sec = (
            round(bucket["total_seconds"] / bucket["closed_count"])
            if bucket["closed_count"] > 0
            else 0
        )
        meets: bool | None = None
        if threshold_seconds is not None:
            meets = bucket["total_seconds"] >= threshold_seconds
            if threshold_mode == "passed" and not meets:
                continue
            if threshold_mode == "below" and meets:
                continue
        students.append(
            StudentAttendanceRow(
                user_id=bucket["user_id"],
                first_name=bucket["first_name"],
                last_name=bucket["last_name"],
                email=bucket["email"],
                lessons_count=len(bucket["lesson_ids"]),
                sessions_count=bucket["sessions_count"],
                total_seconds=bucket["total_seconds"],
                avg_duration_seconds=avg_sec,
                first_joined_at=bucket["first_joined_at"],
                last_joined_at=bucket["last_joined_at"],
                meets_threshold=meets,
            )
        )

    reverse = sort_dir == "desc"
    if sort_by == "name":
        students.sort(
            key=lambda s: f"{s.last_name} {s.first_name}".lower(),
            reverse=reverse,
        )
    elif sort_by == "lessons_count":
        students.sort(key=lambda s: (s.lessons_count, s.total_seconds), reverse=reverse)
    elif sort_by == "last_joined_at":
        students.sort(key=lambda s: s.last_joined_at, reverse=reverse)
    else:
        students.sort(key=lambda s: (s.total_seconds, s.lessons_count), reverse=reverse)

    avg_session = (
        round(sum(closed_durations) / len(closed_durations))
        if closed_durations
        else 0
    )
    summary = AttendanceSummary(
        total_lessons=len(lesson_ids_seen),
        unique_students=len(students),
        total_sessions=len(filtered_rows),
        open_sessions=open_sessions,
        total_seconds=total_seconds,
        avg_session_seconds=avg_session,
    )

    return ApiResponse.ok(
        data=AttendanceAnalyticsResponse(
            is_admin=is_admin,
            courses=course_options,
            lessons=lesson_options,
            summary=summary,
            students=students,
            sessions=session_rows,
        ),
        message="Статистика посещаемости",
    )
