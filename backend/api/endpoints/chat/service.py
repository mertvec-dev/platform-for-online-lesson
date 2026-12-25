"""Сервис чат-сообщений: сохранение, история с именами авторов, разделение курс/урок."""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....models import ChatMessage, User
from .schemas import ChatMessageListItem

logger = logging.getLogger(__name__)


class ChatMessageService:
    PAGE_SIZE = 50

    async def save(
        self,
        course_id: int,
        author_id: int,
        text: str,
        db: AsyncSession,
        *,
        lesson_id: int | None = None,
    ) -> ChatMessage:
        msg = ChatMessage(
            course_id=course_id,
            lesson_id=lesson_id,
            author_id=author_id,
            text=text,
        )
        db.add(msg)
        await db.commit()
        logger.info(
            "Сохранено сообщение: message_id=%d, course_id=%d, lesson_id=%s, author_id=%d",
            msg.id,
            course_id,
            lesson_id,
            author_id,
        )
        return msg

    async def get_history(
        self,
        course_id: int,
        db: AsyncSession,
        *,
        lesson_id: int | None = None,
        before_id: int | None = None,
    ) -> list[ChatMessageListItem]:
        statement = (
            select(ChatMessage, User)
            .join(User, ChatMessage.author_id == User.id)  # type: ignore[arg-type]
            .where(ChatMessage.course_id == course_id)  # type: ignore[arg-type]
            .order_by(ChatMessage.created_at.desc())  # type: ignore[attr-defined]
            .limit(self.PAGE_SIZE)
        )
        if lesson_id is None:
            statement = statement.where(ChatMessage.lesson_id.is_(None))  # type: ignore[attr-defined]
        else:
            statement = statement.where(ChatMessage.lesson_id == lesson_id)  # type: ignore[arg-type]

        if before_id is not None:
            sub_stmt = select(ChatMessage.created_at).where(  # type: ignore[arg-type]
                ChatMessage.id == before_id
            )
            statement = statement.where(
                ChatMessage.created_at < sub_stmt.scalar_subquery()
            )

        result = await db.execute(statement)
        rows = list(reversed(result.all()))
        return [
            ChatMessageListItem(
                id=msg.id,
                lesson_id=msg.lesson_id,
                author_id=msg.author_id,
                author_name=f"{user.first_name} {user.last_name}".strip(),
                text=msg.text,
                created_at=msg.created_at,
            )
            for msg, user in rows
        ]


chat_message_service = ChatMessageService()
