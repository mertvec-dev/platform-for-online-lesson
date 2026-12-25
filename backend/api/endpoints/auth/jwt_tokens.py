"""JWT-токен утилиты"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

from ...core.config import settings

security = HTTPBearer(auto_error=True)
TokenType = Literal["access", "refresh"]


def create_token(
    data: dict[str, Any],
    expires_in: int,
    token_type: TokenType = "access",
) -> str:
    """
    Создает JWT-токен с уникальным jti и типом (`access` или `refresh`).

    `expires_in` задается в секундах.
    """
    payload = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
    payload.update({"exp": expire, "jti": uuid.uuid4().hex, "type": token_type})

    return jwt.encode(
        claims=payload,
        key=settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )


def verify_token(token: str) -> dict[str, Any] | None:
    """
    Проверяет JWT-токен.

    Возвращает payload токена или `None`, если токен невалиден или истёк.
    """
    try:
        return jwt.decode(
            token=token,
            key=settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except JWTError:
        return None


def extract_user_id(
    token: str,
    expected_type: TokenType | None = "access",
) -> int | None:
    """
    Извлекает user_id из JWT-токена.

    Проверяет тип токена, если `expected_type` задан.
    Возвращает user_id или None, если токен невалиден или user_id повреждён.
    """
    payload = verify_token(token)
    if payload is None:
        return None
    if expected_type is not None and payload.get("type") != expected_type:
        return None
    user_id = payload.get("user_id")
    if isinstance(user_id, int) and not isinstance(user_id, bool):
        return user_id
    return None


def get_current_user_id(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> int:
    """
    FastAPI-зависимость, извлекающая `user_id` из Bearer JWT access-токена.
    """
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Нет заголовка Authorization",
        )

    user_id = extract_user_id(credentials.credentials, expected_type="access")
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Токен не прошел верификацию",
        )

    return user_id
