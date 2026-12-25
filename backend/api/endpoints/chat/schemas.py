"""Схемы для сообщений чата"""

from datetime import datetime

from pydantic import BaseModel, Field


class CreateChatMessage(BaseModel):
    course_id: int = Field(..., description="Идентификатор курса")
    lesson_id: int | None = Field(
        default=None,
        ge=1,
        description="ID урока (если сообщение относится к чату урока, иначе NULL)",
    )
    text: str = Field(
        ...,
        min_length=1,
        max_length=500,
        description="Текст сообщения",
    )


class UpdateChatMessage(BaseModel):
    text: str = Field(
        ...,
        min_length=1,
        max_length=500,
        description="Обновленный текст сообщения",
    )


class ChatMessageRead(BaseModel):
    id: int
    course_id: int
    lesson_id: int | None = None
    author_id: int
    text: str
    created_at: datetime
    updated_at: datetime


class ChatMessageListItem(BaseModel):
    id: int
    lesson_id: int | None = None
    author_id: int
    author_name: str
    text: str
    created_at: datetime
