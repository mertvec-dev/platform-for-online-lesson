"""WebSocket-чат курса/урока и REST-эндпоинт истории сообщений."""

import logging

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from ....models import Course, Lesson, User
from ....models.users import Role
from ...core import ApiResponse, db, websocket_manager
from ...core.access_helpers import (
    _course_membership_exists,
    _course_teacher_assignment_exists,
)
from ..auth.ws_auth import get_user_id_from_cookie
from ..courses.dependencies import ensure_course_member_or_admin_by_slug
from .schemas import ChatMessageListItem, CreateChatMessage
from .service import chat_message_service

ws_router = APIRouter(prefix="/ws/chat", tags=["ws_chat"])
chat_history_router = APIRouter(tags=["course-chat"])

logger = logging.getLogger(__name__)


async def _can_access_chat(
    session: AsyncSession,
    course_id: int,
    user_id: int,
) -> bool:
    """Проверяет, что пользователь активен и имеет доступ к чату курса."""
    user = await session.get(User, user_id)
    if user is None or not user.is_active:
        return False
    if user.role == Role.ADMIN:
        return True
    if await _course_membership_exists(session, course_id, user_id):
        return True
    return await _course_teacher_assignment_exists(session, course_id, user_id)


@ws_router.websocket("/{course_id}")
async def ws_chat(
    websocket: WebSocket,
    course_id: int,
    user_id: int = Depends(get_user_id_from_cookie),
):
    """
    WebSocket для чата курса, чатов уроков (`lesson_id`) и команд `room_switch`.

    Аутентификация — через httponly куку `access_token`.
    """
    logger.info(
        "WS /ws/chat/%d — подключение к чату курса, пользователь %d", course_id, user_id
    )
    async with db.session() as session:
        if not await _can_access_chat(session, course_id, user_id):
            await websocket.close(code=4003)
            return

    await websocket_manager.connect(websocket, user_id, course_id)

    try:
        while True:
            try:
                raw = await websocket.receive_text()
            except WebSocketDisconnect:
                break
            if not raw.strip():
                continue

            try:
                msg = CreateChatMessage.model_validate_json(raw)
            except ValidationError:
                await websocket.send_json(
                    {
                        "error": (
                            "Невалидное сообщение. "
                            "Ожидаются поля: course_id (int), text (str, 1-500), lesson_id (опционально)"
                        )
                    }
                )
                continue

            if msg.course_id != course_id:
                await websocket.send_json(
                    {"error": "course_id в сообщении не совпадает с каналом чата"}
                )
                continue

            async with db.session() as session:
                # Перепроверяем активность на случай блокировки уже после подключения.
                user = await session.get(User, user_id)
                if user is None or not user.is_active:
                    await websocket.close(code=4003)
                    break

                if msg.lesson_id is not None:
                    lesson = await session.get(Lesson, msg.lesson_id)
                    if lesson is None or lesson.course_id != course_id:
                        await websocket.send_json(
                            {"error": "Указанный урок не найден в этом курсе"}
                        )
                        continue

                author_name = f"{user.first_name} {user.last_name}".strip()
                saved = await chat_message_service.save(
                    course_id=course_id,
                    author_id=user_id,
                    text=msg.text,
                    db=session,
                    lesson_id=msg.lesson_id,
                )

            payload = {
                "id": saved.id,
                "course_id": course_id,
                "lesson_id": saved.lesson_id,
                "author_id": user_id,
                "author_name": author_name,
                "text": msg.text,
                "created_at": saved.created_at.isoformat(),
                "sender_id": user_id,
            }
            await websocket_manager.broadcast(course_id, payload)
    finally:
        websocket_manager.disconnect(websocket, user_id, course_id)


@chat_history_router.get(
    "/{slug}/messages",
    summary="История сообщений чата курса или конкретного урока",
    response_model=ApiResponse[list[ChatMessageListItem]],
)
async def get_chat_history(
    course: Course = Depends(ensure_course_member_or_admin_by_slug),
    lesson_id: int | None = None,
    before_id: int | None = None,
    session: AsyncSession = Depends(db.get_session),
):
    """Возвращает сообщения курса (`lesson_id` не указан) или конкретного урока."""
    if lesson_id is not None:
        lesson = await session.get(Lesson, lesson_id)
        if lesson is None or lesson.course_id != course.id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Урок не найден в этом курсе",
            )

    messages = await chat_message_service.get_history(
        course.id,
        session,
        lesson_id=lesson_id,
        before_id=before_id,
    )
    return ApiResponse.ok(data=messages, message="История чата")
