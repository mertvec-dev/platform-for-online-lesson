"""Эндпоинты LiveKit: webhook-обработчик событий с проверкой JWT-подписи."""

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Header, Request
from livekit.api import TokenVerifier, WebhookReceiver
from starlette.responses import Response

from backend.api.core.config import settings
from backend.api.core.network import get_client_ip
from backend.api.core.redis import redis_client
from backend.api.core.redis_keys import (
    WEBHOOK_IP_LIMIT,
    WEBHOOK_IP_WINDOW,
    ratelimit_webhook_ip_key,
)
from backend.api.core.webhook_worker import worker
from backend.api.endpoints.lessons_logs.service import parse_room_name

logger = logging.getLogger(__name__)

livekit_webhook_router = APIRouter(prefix="/livekit", tags=["livekit-webhooks"])


def _get_webhook_receiver() -> WebhookReceiver:
    verifier = TokenVerifier(
        api_key=settings.LIVEKIT_API_KEY,
        api_secret=settings.LIVEKIT_API_SECRET,
    )
    return WebhookReceiver(verifier)


def _parse_timestamp(raw: int | float | str | None) -> datetime:
    """Парсит timestamp из LiveKit webhook (Unix epoch сек или ISO-8601)."""
    if raw is None or raw == "" or raw == 0:
        return datetime.now(timezone.utc)
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        try:
            return datetime.fromtimestamp(raw, tz=timezone.utc)
        except (OSError, OverflowError, ValueError):
            return datetime.now(timezone.utc)
    if isinstance(raw, str):
        try:
            return datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            try:
                return datetime.fromtimestamp(float(raw), tz=timezone.utc)
            except (OSError, OverflowError, ValueError):
                return datetime.now(timezone.utc)
    return datetime.now(timezone.utc)


def _extract_session_id(event) -> str | None:
    """Возвращает стабильный SID сессии участника LiveKit.

    В LiveKit `event.id` различается у `participant_joined` и `participant_left`,
    а `event.participant.sid` одинаковый на всю сессию подключения — это критично
    при быстром переносе между breakout-комнатами.
    """
    participant = getattr(event, "participant", None)
    participant_sid = getattr(participant, "sid", "") if participant is not None else ""
    return participant_sid or getattr(event, "id", "") or None


def _extract_egress_location(egress_info) -> str:
    """Извлекает путь/URL готового файла из LiveKit EgressInfo."""
    file_results = getattr(egress_info, "file_results", None) or []
    for item in file_results:
        location = getattr(item, "location", "") or getattr(item, "filename", "")
        if location:
            return location

    legacy_file = getattr(egress_info, "file", None)
    if legacy_file is not None:
        return getattr(legacy_file, "location", "") or getattr(
            legacy_file, "filename", ""
        )
    return ""


@livekit_webhook_router.post(
    "/webhook",
    summary="Webhook-обработчик событий LiveKit",
)
async def livekit_webhook(
    request: Request,
    authorization: str | None = Header(default=None),
) -> Response:
    # Rate-limit: защита от флуда до проверки подписи
    ip = get_client_ip(request)
    count = await redis_client.incr_with_ttl(
        ratelimit_webhook_ip_key(ip), WEBHOOK_IP_WINDOW
    )
    if count > WEBHOOK_IP_LIMIT:
        logger.warning("Webhook: слишком много запросов с IP %s, отбрасываем", ip)
        return Response(status_code=429)

    if not authorization:
        logger.warning("Webhook: отсутствует заголовок Authorization")
        return Response(status_code=401)

    body = await request.body()
    try:
        body_str = body.decode("utf-8")
        event = _get_webhook_receiver().receive(body_str, authorization)
    except Exception:
        logger.warning("Webhook: недействительная подпись или тело запроса")
        return Response(status_code=401)

    event_name = event.event or "unknown"
    room_name = event.room.name if event.room else ""
    participant_id = event.participant.identity if event.participant else ""

    logger.info(
        "Webhook: %s, комната: %s, участник: %s",
        event_name,
        room_name,
        participant_id,
    )

    if event_name in ("participant_joined", "participant_left"):
        parsed = parse_room_name(room_name)
        if parsed is None:
            logger.debug(
                "Webhook: комната '%s' не соответствует шаблону course_X_lesson_Y",
                room_name,
            )
            return Response(status_code=200)

        _course_id, lesson_id = parsed

        try:
            user_id = int(participant_id)
        except (ValueError, TypeError):
            logger.warning(
                "Webhook: нечисловой participant_id '%s', пропускаем",
                participant_id,
            )
            return Response(status_code=200)

        ts = _parse_timestamp(event.created_at)
        session_id = _extract_session_id(event)
        ts_field = "joined_at" if event_name == "participant_joined" else "left_at"

        await worker.push(
            {
                "event": event_name,
                "lesson_id": lesson_id,
                "user_id": user_id,
                "session_id": session_id,
                ts_field: ts.isoformat(),
            }
        )

    elif event_name == "room_finished":
        try:
            await worker.flush_now()
        except Exception:
            logger.exception(
                "Принудительный флаш буфера при завершении комнаты провален"
            )

    elif event_name == "egress_ended":
        egress_info = event.egress_info
        egress_id = egress_info.egress_id if egress_info else ""
        file_path = _extract_egress_location(egress_info) if egress_info else ""
        await _save_recording_url(egress_id, file_path)

    return Response(status_code=200)


async def _save_recording_url(egress_id: str, file_path: str) -> None:
    """Сохраняет URL записи в урок по egress_id."""
    if not egress_id or not file_path:
        logger.warning("egress_ended: пустой egress_id или file_path")
        return

    try:
        from sqlalchemy import update

        from backend.api.core.database import db
        from backend.models.lessons import Lesson

        async with db.session() as session:
            stmt = (
                update(Lesson)
                .where(Lesson.egress_id == egress_id)  # type: ignore[arg-type]
                .values(recording_url=file_path)
            )
            await session.execute(stmt)
            await session.commit()
            logger.info("Запись сохранена: egress_id=%s, path=%s", egress_id, file_path)
    except Exception:
        logger.exception("Ошибка сохранения recording_url для egress_id=%s", egress_id)
