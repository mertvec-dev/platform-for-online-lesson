"""Тесты исправлений шага 2: webhook, recording, S3 aliases, proxy IP, bcrypt, Redis."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.core.config import Config
from backend.api.core.egress_service import _livekit_http_url
from backend.api.core.network import get_client_ip
from backend.api.core.redis import RedisClient
from backend.api.endpoints.auth.jwt_tokens import create_token
from backend.api.endpoints.auth.schemas import AuthSchema, RegistrationSchema
from backend.api.endpoints.courses.service import course_service
from backend.api.endpoints.livekit.webhook import (
    _extract_egress_location,
    _parse_timestamp,
)
from backend.models import Lesson, User
from backend.models.users import Role


def _auth_headers(user_id: int) -> dict[str, str]:
    token = create_token({"user_id": user_id}, expires_in=300, token_type="access")
    return {"Authorization": f"Bearer {token}"}


def test_config_s3_aliases_and_escaped_database_url(monkeypatch):
    monkeypatch.setenv("LIVEKIT_S3_ACCESS_KEY", "alias-key")
    monkeypatch.setenv("LIVEKIT_S3_SECRET_KEY", "alias-secret")
    monkeypatch.setenv("LIVEKIT_S3_BUCKET", "alias-bucket")
    monkeypatch.setenv("LIVEKIT_S3_REGION", "eu-central-1")
    monkeypatch.setenv("LIVEKIT_S3_ENDPOINT", "https://s3.example.com")

    cfg = Config(
        _env_file=None,
        ENVIRONMENT="development",
        POSTGRES_USER="pg:user",
        POSTGRES_PASSWORD="p@ss/word?123#456",
        POSTGRES_DB="testdb",
        REDIS_PASSWORD="strong-redis-password",
        JWT_SECRET_KEY="strong-jwt-secret",
        WEBHOOK_SECRET="strong-webhook-secret",
        DEFAULT_ADMIN_PASSWORD="strong-admin-password",
    )

    assert cfg.S3_ACCESS_KEY == "alias-key"
    assert cfg.S3_SECRET_KEY == "alias-secret"
    assert cfg.S3_BUCKET == "alias-bucket"
    assert cfg.S3_REGION == "eu-central-1"
    assert cfg.S3_ENDPOINT == "https://s3.example.com"
    assert "pg%3Auser:p%40ss%2Fword%3F123%23456@database:5432/testdb" in cfg.DATABASE_URL


def test_get_client_ip_respects_trust_proxy_headers():
    req = SimpleNamespace(
        headers={
            "X-Forwarded-For": "1.2.3.4, 203.0.113.10",
            "X-Real-IP": "198.51.100.7",
        },
        client=SimpleNamespace(host="172.18.0.5"),
    )

    with patch("backend.api.core.network.settings.TRUST_PROXY_HEADERS", False):
        assert get_client_ip(req) == "172.18.0.5"  # type: ignore[arg-type]

    with patch("backend.api.core.network.settings.TRUST_PROXY_HEADERS", True):
        assert get_client_ip(req) == "198.51.100.7"  # type: ignore[arg-type]

    req_no_real = SimpleNamespace(
        headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.10"},
        client=SimpleNamespace(host="172.18.0.5"),
    )
    with patch("backend.api.core.network.settings.TRUST_PROXY_HEADERS", True):
        assert get_client_ip(req_no_real) == "203.0.113.10"  # type: ignore[arg-type]


def test_password_72_byte_utf8_limit():
    cyrillic_too_long = "я" * 40  # 40 символов, но 80 байт в UTF-8
    with pytest.raises(ValidationError):
        RegistrationSchema(
            email="u@example.com",
            password=cyrillic_too_long,
            first_name="Иван",
            last_name="Иванов",
        )
    with pytest.raises(ValidationError):
        AuthSchema(email="u@example.com", password=cyrillic_too_long)

    valid_ascii = "a" * 72
    reg = RegistrationSchema(
        email="u@example.com",
        password=valid_ascii,
        first_name="Иван",
        last_name="Иванов",
    )
    assert reg.password == valid_ascii


def test_livekit_helpers_parse_epoch_and_egress_location():
    epoch = 1734567890
    parsed = _parse_timestamp(epoch)
    assert parsed == datetime.fromtimestamp(epoch, tz=timezone.utc)

    iso_parsed = _parse_timestamp("2026-12-19T07:00:00Z")
    assert iso_parsed == datetime(2026, 12, 19, 7, 0, tzinfo=timezone.utc)

    egress_info = SimpleNamespace(
        file_results=[
            SimpleNamespace(location="https://cdn.example.com/rec.mp4", filename="")
        ],
        file=None,
    )
    assert _extract_egress_location(egress_info) == "https://cdn.example.com/rec.mp4"

    assert _livekit_http_url("ws://livekit:7880") == "http://livekit:7880"
    assert _livekit_http_url("wss://edu.example.com/livekit") == "https://edu.example.com/livekit"


@pytest.mark.asyncio
async def test_redis_incr_with_ttl_uses_atomic_lua_script():
    client = RedisClient()
    fake_redis = SimpleNamespace(eval=AsyncMock(return_value=1))
    client._client = fake_redis  # type: ignore[assignment]

    count = await client.incr_with_ttl("ratelimit:test", 30)
    assert count == 1
    fake_redis.eval.assert_awaited_once()


@pytest.mark.asyncio
async def test_recording_endpoint_returns_404_and_typed_payload(
    client: AsyncClient, db_session: AsyncSession
):
    owner = User(
        email="owner@t.com",
        password_hash="hashed",
        first_name="Owner",
        last_name="Test",
        role=Role.TEACHER,
        is_active=True,
    )
    db_session.add(owner)
    await db_session.commit()

    course = await course_service.create_course(
        author_id=owner.id,
        title="Физика",
        description="Описание тестового курса по физике",
        session=db_session,
    )
    lesson = Lesson(
        course_id=course.id,
        title="Урок 1",
        description="Описание тестового урока один",
        max_participants=20,
        scheduled_at=datetime(2026, 7, 10, 12, 0, tzinfo=timezone.utc),
    )
    db_session.add(lesson)
    await db_session.commit()

    missing_resp = await client.get(
        f"/courses/{course.slug}/lessons/{lesson.id}/recording",
        headers=_auth_headers(owner.id),
    )
    assert missing_resp.status_code == 404

    lesson.recording_url = "https://cdn.example.com/recordings/lesson_1.mp4"
    await db_session.commit()

    ok_resp = await client.get(
        f"/courses/{course.slug}/lessons/{lesson.id}/recording",
        headers=_auth_headers(owner.id),
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["data"]["lesson_id"] == lesson.id
    assert body["data"]["url"] == "https://cdn.example.com/recordings/lesson_1.mp4"
