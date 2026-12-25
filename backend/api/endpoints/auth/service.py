"""Сервисы аутентификации"""

import asyncio
import json
import logging

from bcrypt import checkpw, gensalt, hashpw
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....models import User
from ....models.users import Role
from ...core import redis_client
from ...core.config import settings
from ...core.redis_keys import (
    CODE_TTL,
    refresh_jti_key,
    registration_key,
)
from .email_auth import request_verification, verify_code
from .jwt_tokens import create_token, verify_token
from .schemas import TokenPair
from .teacher_invites.service import teacher_invite_service

logger = logging.getLogger(__name__)


def _normalize_email(email: str) -> str:
    """Приводит email к единому виду, чтобы исключить дубли по регистру."""
    return email.strip().lower()


class AuthService:
    async def _make_token_pair(self, user_id: int) -> TokenPair:
        """Создаёт пару токенов и сохраняет refresh jti в Redis-whitelist."""
        access_token = create_token(
            {"user_id": user_id},
            expires_in=settings.ACCESS_JWT_TOKEN_EXPIRES_IN_SECONDS,
            token_type="access",
        )
        refresh_token = create_token(
            {"user_id": user_id},
            expires_in=settings.REFRESH_JWT_TOKEN_EXPIRES_IN_SECONDS,
            token_type="refresh",
        )

        payload = verify_token(refresh_token)
        jti = payload["jti"] if payload else None
        if jti:
            await redis_client.set_cache(
                refresh_jti_key(jti),
                str(user_id),
                expire=settings.REFRESH_JWT_TOKEN_EXPIRES_IN_SECONDS,
            )

        return TokenPair(access_token=access_token, refresh_token=refresh_token)

    async def request_registration(
        self,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        teacher_invite_token: str | None,
        db_session: AsyncSession,
    ) -> None:
        """Отправляет код на почту и сохраняет данные регистрации в Redis (JSON)."""
        email = _normalize_email(email)
        existing = await db_session.execute(
            select(User).where(User.email == email)  # type: ignore[arg-type]
        )
        if existing.scalar():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Пользователь с такой почтой уже существует",
            )

        # Сначала отправляем код (с rate-limit), чтобы при 429 или ошибке SMTP
        # не перезаписать уже ожидающие подтверждения данные регистрации.
        await request_verification(email)

        hashed_password = await asyncio.to_thread(
            lambda: hashpw(password.encode("utf-8"), gensalt()).decode()
        )
        # Храним в JSON вместо строки с `|`, чтобы разделитель в имени/фамилии
        # не мог сломать разбор полей или подменить invite-токен.
        payload = json.dumps(
            {
                "password_hash": hashed_password,
                "first_name": first_name,
                "last_name": last_name,
                "teacher_invite_token": teacher_invite_token or None,
            },
            ensure_ascii=False,
        )
        await redis_client.set_cache(
            registration_key(email),
            payload,
            expire=CODE_TTL,
        )
        logger.info("Запрошена регистрация для email=%s", email)

    async def confirm_registration(
        self,
        email: str,
        code: str,
        db_session: AsyncSession,
    ) -> TokenPair:
        """Сверяет код, создаёт пользователя в БД, возвращает токены."""
        email = _normalize_email(email)
        if not await verify_code(email, code):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Неверный или истёкший код подтверждения",
            )

        raw_reg_data = await redis_client.get_cache(registration_key(email))
        if raw_reg_data is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Данные регистрации истекли. Зарегистрируйтесь заново.",
            )

        try:
            reg_data = json.loads(raw_reg_data)
            password_hash = reg_data["password_hash"]
            first_name = reg_data["first_name"]
            last_name = reg_data["last_name"]
            teacher_invite_token = reg_data.get("teacher_invite_token") or None
        except (json.JSONDecodeError, KeyError, TypeError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Данные регистрации повреждены. Зарегистрируйтесь заново.",
            )

        existing = await db_session.execute(
            select(User).where(User.email == email)  # type: ignore[arg-type]
        )
        if existing.scalar():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Пользователь с такой почтой уже существует",
            )

        user = User(
            email=email,
            password_hash=password_hash,
            first_name=first_name,
            last_name=last_name,
            is_active=True,
        )
        db_session.add(user)
        await db_session.flush()

        # validate_and_consume атомарно увеличивает used_count в БД через
        # условный UPDATE (защита от превышения max_uses при гонке запросов).
        if teacher_invite_token:
            await teacher_invite_service.validate_and_consume(
                teacher_invite_token, db_session
            )
            user.role = Role.TEACHER

        await db_session.commit()
        await redis_client.delete_cache(registration_key(email))

        token_pair = await self._make_token_pair(user.id)
        logger.info("Подтверждена регистрация: user_id=%d, email=%s", user.id, email)
        return token_pair

    async def login(
        self,
        email: str,
        password: str,
        db_session: AsyncSession,
    ) -> TokenPair:
        email = _normalize_email(email)
        result = await db_session.execute(
            select(User).where(User.email == email)  # type: ignore[arg-type]
        )
        user = result.scalar()
        if not user or not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Неверные учетные данные",
            )

        is_valid = await asyncio.to_thread(
            checkpw, password.encode("utf-8"), user.password_hash.encode("utf-8")
        )
        if not is_valid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Неверные учетные данные",
            )

        token_pair = await self._make_token_pair(user.id)
        logger.info("Пользователь user_id=%d вошёл в систему", user.id)
        return token_pair

    async def refresh_token(
        self,
        token: str,
        db_session: AsyncSession,
    ) -> TokenPair:
        payload = verify_token(token)
        if payload is None or payload.get("type") != "refresh":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Невалидный или истёкший refresh-токен",
            )

        jti = payload.get("jti")
        if not jti:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="В токене отсутствует jti",
            )

        user_id = payload.get("user_id")
        if not isinstance(user_id, int) or isinstance(user_id, bool):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Неверный refresh-токен",
            )

        if await redis_client.get_delete_cache(refresh_jti_key(jti)) is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Refresh-токен уже был использован или отозван",
            )

        user = await db_session.get(User, user_id)
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Пользователь не найден",
            )
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Пользователь деактивирован",
            )

        token_pair = await self._make_token_pair(user.id)
        logger.info("Refresh-токен обновлён для user_id=%d", user.id)
        return token_pair

    async def logout(self, refresh_token: str | None) -> None:
        """Отзывает refresh-токен, удаляя его jti из Redis-whitelist.

        Идемпотентно: если токен не передан, уже истёк или невалиден,
        ошибку не поднимаем — вызывающий эндпоинт всё равно очистит куки.
        """
        if not refresh_token:
            return

        payload = verify_token(refresh_token)
        if payload is None or payload.get("type") != "refresh":
            return

        jti = payload.get("jti")
        if not jti:
            return

        await redis_client.delete_cache(refresh_jti_key(jti))
        logger.info("Refresh-токен отозван при выходе (logout)")


auth_service = AuthService()
