"""Сервис LiveKit: генерация токенов, имена комнат (включая breakout), удаление участника."""

import logging
import re
from datetime import timedelta

from livekit import api

from backend.api.core.config import settings

logger = logging.getLogger(__name__)

# Разрешаем только безопасные slug-имена групп (например: "practice", "group-1").
GROUP_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
MAIN_GROUP = "main"


def _livekit_http_url(ws_url: str) -> str:
    if ws_url.startswith("wss://"):
        return "https://" + ws_url.removeprefix("wss://")
    if ws_url.startswith("ws://"):
        return "http://" + ws_url.removeprefix("ws://")
    return ws_url


def normalize_group_name(group: str | None) -> str:
    """Нормализует имя breakout-группы; пустое значение означает основную комнату."""
    if not group:
        return MAIN_GROUP
    normalized = group.strip().lower()
    if normalized == MAIN_GROUP:
        return MAIN_GROUP
    if not GROUP_NAME_RE.match(normalized):
        raise ValueError(
            "Имя группы должно содержать 1-32 символа: строчные латинские буквы, цифры, '-' или '_'"
        )
    return normalized


class LiveKitService:
    """Генерация LiveKit-токенов и базовые операции с комнатами."""

    def generate_token(
        self,
        room_name: str,
        participant_id: str,
        participant_name: str,
        *,
        can_publish: bool = True,
    ) -> str:
        """Access Token для участника: VideoGrants с join + subscribe (+ publish).

        can_publish=False — режим тамбура (только просмотр, без камеры/микрофона).
        can_update_own_metadata=True позволяет участнику (включая наблюдателя)
        поднимать и опускать руку через LiveKit-атрибуты без публикации медиа.
        """
        token = (
            api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
            .with_identity(participant_id)
            .with_name(participant_name)
            .with_grants(
                api.VideoGrants(
                    room_join=True,
                    room=room_name,
                    can_publish=can_publish,
                    can_subscribe=True,
                    can_update_own_metadata=True,
                )
            )
            .with_ttl(timedelta(seconds=settings.LIVEKIT_TOKEN_TTL_SECONDS))
        )
        return token.to_jwt()

    def room_name(
        self,
        course_id: int,
        lesson_id: int,
        group: str | None = None,
    ) -> str:
        """Формирует имя основной или breakout-комнаты урока."""
        normalized = normalize_group_name(group)
        base = f"course_{course_id}_lesson_{lesson_id}"
        if normalized == MAIN_GROUP:
            return base
        return f"{base}_group_{normalized}"

    async def remove_participant(self, room_name: str, participant_id: str) -> None:
        """Best-effort отключение участника от старой комнаты после переноса.

        В self-hosted LiveKit нет MoveParticipant, поэтому клиент переключается
        сам по команде `room_switch`, а сервер дополнительно отключает его от
        старой комнаты, чтобы он не остался в двух конференциях одновременно.
        """
        lkapi = api.LiveKitAPI(
            url=_livekit_http_url(settings.LIVEKIT_WS_URL),
            api_key=settings.LIVEKIT_API_KEY,
            api_secret=settings.LIVEKIT_API_SECRET,
        )
        try:
            await lkapi.room.remove_participant(
                api.RoomParticipantIdentity(
                    room=room_name,
                    identity=participant_id,
                )
            )
        except Exception:
            logger.warning(
                "Не удалось отключить participant_id=%s от комнаты %s",
                participant_id,
                room_name,
                exc_info=True,
            )
        finally:
            await lkapi.aclose()

    async def clear_room_attributes(
        self,
        room_name: str,
        attr_keys: list[str],
    ) -> int:
        """Удаляет указанные атрибуты у всех участников комнаты (например, «руки»).

        В LiveKit передача пустой строки "" в attributes удаляет соответствующий ключ.
        """
        lkapi = api.LiveKitAPI(
            url=_livekit_http_url(settings.LIVEKIT_WS_URL),
            api_key=settings.LIVEKIT_API_KEY,
            api_secret=settings.LIVEKIT_API_SECRET,
        )
        cleared = 0
        try:
            try:
                resp = await lkapi.room.list_participants(
                    api.ListParticipantsRequest(room=room_name)
                )
            except api.TwirpError as exc:
                if exc.code == "not_found":
                    return 0
                raise

            empty_attrs = {key: "" for key in attr_keys}
            for participant in resp.participants:
                if not any(participant.attributes.get(key) for key in attr_keys):
                    continue
                await lkapi.room.update_participant(
                    api.UpdateParticipantRequest(
                        room=room_name,
                        identity=participant.identity,
                        attributes=empty_attrs,
                    )
                )
                cleared += 1
            return cleared
        finally:
            await lkapi.aclose()

    async def list_room_participants(self, room_name: str) -> list[dict]:
        """Возвращает участников комнаты из LiveKit (пустой список, если комнаты нет)."""
        lkapi = api.LiveKitAPI(
            url=_livekit_http_url(settings.LIVEKIT_WS_URL),
            api_key=settings.LIVEKIT_API_KEY,
            api_secret=settings.LIVEKIT_API_SECRET,
        )
        try:
            try:
                resp = await lkapi.room.list_participants(
                    api.ListParticipantsRequest(room=room_name)
                )
            except api.TwirpError as exc:
                if exc.code == "not_found":
                    return []
                raise

            return [
                {
                    "identity": participant.identity,
                    "name": participant.name,
                    "hand_raised": participant.attributes.get("hand_raised") == "true",
                }
                for participant in resp.participants
            ]
        finally:
            await lkapi.aclose()
