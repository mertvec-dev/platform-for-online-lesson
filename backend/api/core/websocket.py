"""
WebSocket Connection Manager

Каждое подключение подписывается на Redis-канал курса.
Сообщения идут через Redis Pub/Sub — прозрачно между несколькими инстансами.

Архитектура:
  connect       → subscribe на канал курса, запуск фонового слушателя
  broadcast     → publish в канал (все, кроме sender_id — чат без эха)
  send_to_users → publish с полем target_user_ids (например, перенос в breakout-комнату)
  disconnect    → отмена слушателя конкретного сокета (поддержка нескольких вкладок)
"""

import asyncio
import json
import logging
from collections.abc import Sequence
from typing import Any

from fastapi import WebSocket
from redis.asyncio.client import PubSub

from .redis import redis_pubsub
from .redis_keys import chat_channel

logger = logging.getLogger(__name__)


class ConnectionManager:
    def __init__(self) -> None:
        # (course_id, user_id) → {WebSocket: asyncio.Task}.
        # Словарь сокетов нужен, чтобы открытие второй вкладки одним
        # пользователем не перезаписывало и не «утекало» первую вкладку.
        self._connections: dict[tuple[int, int], dict[WebSocket, asyncio.Task[None]]] = {}

    @property
    def active_connections(self) -> int:
        return sum(len(sockets) for sockets in self._connections.values())

    async def connect(self, websocket: WebSocket, user_id: int, course_id: int) -> None:
        """Принимает сокет, подписывает его на Redis-канал курса и запускает слушатель."""
        await websocket.accept()
        key = (course_id, user_id)

        pubsub = await redis_pubsub.subscribe(chat_channel(course_id))
        task = asyncio.create_task(self._forward(websocket, pubsub, key))
        self._connections.setdefault(key, {})[websocket] = task

    async def _forward(
        self, ws: WebSocket, pubsub: PubSub, key: tuple[int, int]
    ) -> None:
        """
        Слушает Redis-канал и пересылает сообщения в WebSocket.

        Два режима маршрутизации:
        1. Если есть `target_user_ids` — адресная доставка только указанным пользователям
           (используется для системных команд, например `room_switch` в breakout-комнату).
        2. Иначе (обычный чат) — получают все, кроме `sender_id` (без эха отправителю).
        """
        _course_id, user_id = key
        try:
            async for raw in redis_pubsub.listen(pubsub):
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    continue

                target_user_ids = msg.get("target_user_ids")
                if target_user_ids is not None:
                    if user_id not in target_user_ids:
                        continue
                elif msg.get("sender_id") == user_id:
                    continue

                try:
                    await ws.send_json(msg)
                except Exception:
                    break
        finally:
            await redis_pubsub.unsubscribe(pubsub)
            sockets = self._connections.get(key)
            if sockets is not None:
                sockets.pop(ws, None)
                if not sockets:
                    self._connections.pop(key, None)

    def disconnect(self, websocket: WebSocket, user_id: int, course_id: int) -> None:
        """Отменяет слушатель конкретного сокета (вкладки) и удаляет его из реестра."""
        key = (course_id, user_id)
        sockets = self._connections.get(key)
        if not sockets:
            return
        task = sockets.pop(websocket, None)
        if task:
            task.cancel()
        if not sockets:
            self._connections.pop(key, None)

    async def shutdown(self) -> None:
        """
        Graceful shutdown: закрывает все активные WebSocket-соединения
        и дожидается отписки фоновых задач до закрытия соединения с Redis.
        """
        if not self._connections:
            return

        logger.info("Завершение %d активных WebSocket-соединений", self.active_connections)

        shutdown_msg = json.dumps(
            {"type": "system", "text": "Сервер завершает работу. Соединение закрыто."}
        )

        tasks_to_wait: list[asyncio.Task[None]] = []
        for _key, sockets in list(self._connections.items()):
            for ws, task in list(sockets.items()):
                try:
                    await ws.send_text(shutdown_msg)
                    await ws.close(code=1001)
                except Exception:
                    pass
                task.cancel()
                tasks_to_wait.append(task)

        self._connections.clear()
        if tasks_to_wait:
            await asyncio.gather(*tasks_to_wait, return_exceptions=True)

    async def broadcast(self, course_id: int, payload: dict[str, Any]) -> None:
        """Публикует сообщение в Redis-канал курса (всем, кроме sender_id)."""
        await redis_pubsub.publish(
            chat_channel(course_id),
            json.dumps(payload, default=str),
        )

    async def send_to_users(
        self,
        course_id: int,
        target_user_ids: Sequence[int],
        payload: dict[str, Any],
    ) -> None:
        """Адресно отправляет событие указанным пользователям через Redis Pub/Sub."""
        if not target_user_ids:
            return
        envelope = {**payload, "target_user_ids": list(target_user_ids)}
        await redis_pubsub.publish(
            chat_channel(course_id),
            json.dumps(envelope, default=str),
        )


websocket_manager = ConnectionManager()
