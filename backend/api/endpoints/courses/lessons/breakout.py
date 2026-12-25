"""MVP breakout-комнат для LiveKit (self-hosted).

В open-source LiveKit нет серверного метода MoveParticipant, поэтому перенос
выбранных учеников в другую комнату работает на уровне приложения:
1. Текущее распределение `user_id -> group` хранится в Redis (эфемерное состояние
   на время урока; при F5 /token возвращает ученика в его текущую комнату).
2. Бэкенд генерирует новый LiveKit JWT на целевую комнату и адресно отправляет
   событие `room_switch` через WebSocket (Redis Pub/Sub).
3. Опционально отключает ученика от старой комнаты через RoomService API.
"""

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .....models import Course, CourseMembership, CourseTeacher, Lesson, User
from .....models.lessons import LessonStatus
from ....core import ApiResponse, LiveKitService, db, redis_client, websocket_manager
from ....core.config import settings
from ....core.livekit_service import MAIN_GROUP, normalize_group_name
from ....core.redis_keys import (
    BREAKOUT_TTL_SECONDS,
    breakout_assignments_key,
    breakout_groups_key,
)
from .dependencies import ensure_can_start_lesson

logger = logging.getLogger(__name__)

breakout_router = APIRouter(tags=["lesson-breakout"])
livekit = LiveKitService()


class MoveParticipantsRequest(BaseModel):
    user_ids: list[int] = Field(
        ...,
        min_length=1,
        max_length=50,
        description="ID пользователей, которых нужно перенести",
    )
    group: str = Field(
        default="practice",
        min_length=1,
        max_length=32,
        description="Имя целевой группы (`main` для возврата в основную комнату)",
    )
    kick_from_previous: bool = Field(
        default=True,
        description="Отключать ли участника от старой LiveKit-комнаты после отправки команды",
    )


class MoveParticipantsResponse(BaseModel):
    lesson_id: int
    group: str
    room_name: str
    moved_user_ids: list[int]
    ws_url: str


class BreakoutParticipantInfo(BaseModel):
    user_id: int
    first_name: str
    last_name: str
    group: str
    online: bool
    hand_raised: bool = False


class BreakoutStateResponse(BaseModel):
    lesson_id: int
    groups: list[str]
    assignments: dict[int, str]
    participants: list[BreakoutParticipantInfo] = []


class LowerHandsRequest(BaseModel):
    group: str = Field(
        default=MAIN_GROUP,
        min_length=1,
        max_length=32,
        description="Комната урока, в которой нужно опустить руки (`main` или имя группы)",
    )


class LowerHandsResponse(BaseModel):
    lesson_id: int
    group: str
    room_name: str
    lowered_count: int


async def get_assigned_group(lesson_id: int, user_id: int) -> str:
    """Возвращает текущую breakout-группу пользователя из Redis (или `main`)."""
    client = redis_client.get_client()
    group = await client.hget(breakout_assignments_key(lesson_id), str(user_id))
    return group or MAIN_GROUP


async def clear_breakout_state(lesson_id: int) -> None:
    """Удаляет Redis-состояние breakout-комнат (вызывается при завершении урока)."""
    try:
        client = redis_client.get_client()
        await client.delete(
            breakout_assignments_key(lesson_id),
            breakout_groups_key(lesson_id),
        )
    except Exception:
        logger.warning(
            "Не удалось очистить breakout-состояние для lesson_id=%d",
            lesson_id,
            exc_info=True,
        )


async def _load_allowed_users(
    session: AsyncSession,
    course: Course,
    user_ids: list[int],
) -> list[User]:
    """Проверяет, что переносимые пользователи существуют и относятся к курсу."""
    unique_ids = list(dict.fromkeys(user_ids))

    users_stmt = select(User).where(User.id.in_(unique_ids))  # type: ignore[arg-type]
    users = (await session.execute(users_stmt)).scalars().all()
    users_by_id = {u.id: u for u in users}

    missing_ids = [uid for uid in unique_ids if uid not in users_by_id]
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Пользователи не найдены: {missing_ids}",
        )

    members_stmt = select(CourseMembership.user_id).where(  # type: ignore[arg-type]
        CourseMembership.course_id == course.id,  # type: ignore[arg-type]
        CourseMembership.user_id.in_(unique_ids),  # type: ignore[arg-type]
        CourseMembership.is_active.is_(True),  # type: ignore[attr-defined]
    )
    teachers_stmt = select(CourseTeacher.user_id).where(  # type: ignore[arg-type]
        CourseTeacher.course_id == course.id,  # type: ignore[arg-type]
        CourseTeacher.user_id.in_(unique_ids),  # type: ignore[arg-type]
    )
    allowed_ids = {course.created_by_user_id}
    allowed_ids.update((await session.execute(members_stmt)).scalars().all())
    allowed_ids.update((await session.execute(teachers_stmt)).scalars().all())

    foreign_ids = [uid for uid in unique_ids if uid not in allowed_ids]
    if foreign_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Пользователи не состоят в этом курсе: {foreign_ids}",
        )

    return [users_by_id[uid] for uid in unique_ids]


async def _dispatch_room_switch(
    *,
    course_id: int,
    lesson_id: int,
    user: User,
    previous_group: str,
    target_group: str,
    kick_from_previous: bool,
) -> None:
    """Генерирует персональный LiveKit-токен и отправляет команду `room_switch`."""
    target_room = livekit.room_name(course_id, lesson_id, target_group)
    token = livekit.generate_token(
        room_name=target_room,
        participant_id=str(user.id),
        participant_name=f"{user.first_name} {user.last_name}",
        can_publish=True,
    )
    await websocket_manager.send_to_users(
        course_id=course_id,
        target_user_ids=[user.id],
        payload={
            "type": "room_switch",
            "lesson_id": lesson_id,
            "group": target_group,
            "room_name": target_room,
            "ws_url": settings.LIVEKIT_PUBLIC_WS_URL,
            "token": token,
        },
    )

    if kick_from_previous and previous_group != target_group:
        old_room = livekit.room_name(course_id, lesson_id, previous_group)
        await livekit.remove_participant(old_room, str(user.id))


@breakout_router.post(
    "/{slug}/lessons/{lesson_id}/breakout/move",
    summary="Перенести выбранных участников в breakout-комнату (или обратно в main)",
    response_model=ApiResponse[MoveParticipantsResponse],
)
async def move_participants(
    body: MoveParticipantsRequest,
    lesson: Lesson = Depends(ensure_can_start_lesson),  # type: ignore[arg-type]
    session: AsyncSession = Depends(db.get_session),
):
    if lesson.status != LessonStatus.RUNNING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Переносить участников можно только во время идущего урока",
        )

    try:
        target_group = normalize_group_name(body.group)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    course = await session.get(Course, lesson.course_id)
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Курс не найден",
        )

    users = await _load_allowed_users(session, course, body.user_ids)
    client = redis_client.get_client()
    assign_key = breakout_assignments_key(lesson.id)
    groups_key = breakout_groups_key(lesson.id)

    previous_groups: dict[int, str] = {}
    for user in users:
        prev = await client.hget(assign_key, str(user.id))
        previous_groups[user.id] = prev or MAIN_GROUP

    # Сохраняем новое распределение в Redis; возврат в `main` просто удаляет override.
    pipe = client.pipeline()
    if target_group == MAIN_GROUP:
        pipe.hdel(assign_key, *[str(u.id) for u in users])
    else:
        mapping = {str(u.id): target_group for u in users}
        pipe.hset(assign_key, mapping=mapping)
        pipe.sadd(groups_key, target_group)
        pipe.expire(assign_key, BREAKOUT_TTL_SECONDS)
        pipe.expire(groups_key, BREAKOUT_TTL_SECONDS)
    await pipe.execute()

    for user in users:
        await _dispatch_room_switch(
            course_id=course.id,
            lesson_id=lesson.id,
            user=user,
            previous_group=previous_groups[user.id],
            target_group=target_group,
            kick_from_previous=body.kick_from_previous,
        )

    target_room = livekit.room_name(course.id, lesson.id, target_group)
    moved_ids = [u.id for u in users]
    logger.info(
        "Breakout move: lesson_id=%d, group=%s, moved=%s",
        lesson.id,
        target_group,
        moved_ids,
    )
    return ApiResponse.ok(
        data=MoveParticipantsResponse(
            lesson_id=lesson.id,
            group=target_group,
            room_name=target_room,
            moved_user_ids=moved_ids,
            ws_url=settings.LIVEKIT_PUBLIC_WS_URL,
        ),
        message="Участники перенесены",
    )


@breakout_router.post(
    "/{slug}/lessons/{lesson_id}/breakout/recall-all",
    summary="Вернуть всех участников из breakout-комнат в основную комнату",
    response_model=ApiResponse[MoveParticipantsResponse],
)
async def recall_all_participants(
    lesson: Lesson = Depends(ensure_can_start_lesson),  # type: ignore[arg-type]
    session: AsyncSession = Depends(db.get_session),
):
    client = redis_client.get_client()
    raw_assignments: dict[str, str] = await client.hgetall(
        breakout_assignments_key(lesson.id)
    )
    await clear_breakout_state(lesson.id)

    main_room = livekit.room_name(lesson.course_id, lesson.id, MAIN_GROUP)
    if not raw_assignments:
        return ApiResponse.ok(
            data=MoveParticipantsResponse(
                lesson_id=lesson.id,
                group=MAIN_GROUP,
                room_name=main_room,
                moved_user_ids=[],
                ws_url=settings.LIVEKIT_PUBLIC_WS_URL,
            ),
            message="Активных переносов нет",
        )

    user_ids = [int(uid) for uid in raw_assignments]
    users_stmt = select(User).where(User.id.in_(user_ids))  # type: ignore[arg-type]
    users = (await session.execute(users_stmt)).scalars().all()

    moved_ids: list[int] = []
    for user in users:
        prev_group = raw_assignments.get(str(user.id), MAIN_GROUP)
        await _dispatch_room_switch(
            course_id=lesson.course_id,
            lesson_id=lesson.id,
            user=user,
            previous_group=prev_group,
            target_group=MAIN_GROUP,
            kick_from_previous=True,
        )
        moved_ids.append(user.id)

    return ApiResponse.ok(
        data=MoveParticipantsResponse(
            lesson_id=lesson.id,
            group=MAIN_GROUP,
            room_name=main_room,
            moved_user_ids=moved_ids,
            ws_url=settings.LIVEKIT_PUBLIC_WS_URL,
        ),
        message="Все участники возвращены в основную комнату",
    )


@breakout_router.get(
    "/{slug}/lessons/{lesson_id}/breakout/state",
    summary="Текущее распределение участников по всем комнатам урока",
    response_model=ApiResponse[BreakoutStateResponse],
)
async def get_breakout_state(
    lesson: Lesson = Depends(ensure_can_start_lesson),  # type: ignore[arg-type]
    session: AsyncSession = Depends(db.get_session),
):
    client = redis_client.get_client()
    groups = sorted(await client.smembers(breakout_groups_key(lesson.id)))
    raw_assignments: dict[str, str] = await client.hgetall(
        breakout_assignments_key(lesson.id)
    )
    assignments = {int(uid): grp for uid, grp in raw_assignments.items()}

    # Собираем живых участников из всех комнат урока, чтобы преподаватель видел
    # и возвращал людей из других групп, не переключаясь в них вручную.
    rooms_to_check = [MAIN_GROUP, *[g for g in groups if g != MAIN_GROUP]]

    async def _fetch_group(grp: str) -> tuple[str, list[dict]]:
        rname = livekit.room_name(lesson.course_id, lesson.id, grp)
        try:
            items = await livekit.list_room_participants(rname)
            return grp, items
        except Exception:
            logger.warning(
                "Не удалось получить список участников комнаты %s",
                rname,
                exc_info=True,
            )
            return grp, []

    room_results = await asyncio.gather(*[_fetch_group(g) for g in rooms_to_check])

    merged: dict[int, dict] = {}
    for uid, assigned_group in assignments.items():
        merged[uid] = {
            "group": assigned_group,
            "online": False,
            "hand_raised": False,
            "fallback_name": f"#{uid}",
        }

    for grp, items in room_results:
        for item in items:
            try:
                uid = int(item["identity"])
            except (ValueError, TypeError):
                continue
            merged[uid] = {
                "group": grp,
                "online": True,
                "hand_raised": bool(item.get("hand_raised")),
                "fallback_name": item.get("name") or f"#{uid}",
            }

    users_by_id: dict[int, User] = {}
    if merged:
        users_stmt = select(User).where(User.id.in_(list(merged.keys())))  # type: ignore[arg-type]
        for user in (await session.execute(users_stmt)).scalars().all():
            users_by_id[user.id] = user

    participants: list[BreakoutParticipantInfo] = []
    for uid, info in merged.items():
        user = users_by_id.get(uid)
        if user is not None:
            first_name, last_name = user.first_name, user.last_name
        else:
            parts = str(info["fallback_name"]).split(" ", 1)
            first_name = parts[0]
            last_name = parts[1] if len(parts) > 1 else ""
        participants.append(
            BreakoutParticipantInfo(
                user_id=uid,
                first_name=first_name,
                last_name=last_name,
                group=info["group"],
                online=info["online"],
                hand_raised=info["hand_raised"],
            )
        )

    participants.sort(
        key=lambda p: (
            0 if p.group == MAIN_GROUP else 1,
            p.group,
            0 if p.hand_raised else 1,
            0 if p.online else 1,
            f"{p.first_name} {p.last_name}".lower(),
        )
    )

    return ApiResponse.ok(
        data=BreakoutStateResponse(
            lesson_id=lesson.id,
            groups=groups,
            assignments=assignments,
            participants=participants,
        ),
        message="Состояние breakout-комнат",
    )


@breakout_router.post(
    "/{slug}/lessons/{lesson_id}/breakout/lower-hands",
    summary="Опустить руки у всех участников в указанной комнате урока",
    response_model=ApiResponse[LowerHandsResponse],
)
async def lower_all_hands(
    body: LowerHandsRequest,
    lesson: Lesson = Depends(ensure_can_start_lesson),  # type: ignore[arg-type]
):
    try:
        target_group = normalize_group_name(body.group)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    target_room = livekit.room_name(lesson.course_id, lesson.id, target_group)
    try:
        lowered_count = await livekit.clear_room_attributes(
            target_room,
            ["hand_raised", "hand_raised_at"],
        )
    except Exception:
        logger.warning(
            "Не удалось опустить руки в комнате %s",
            target_room,
            exc_info=True,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Не удалось обновить состояние комнат в LiveKit",
        )

    return ApiResponse.ok(
        data=LowerHandsResponse(
            lesson_id=lesson.id,
            group=target_group,
            room_name=target_room,
            lowered_count=lowered_count,
        ),
        message="Руки опущены",
    )
