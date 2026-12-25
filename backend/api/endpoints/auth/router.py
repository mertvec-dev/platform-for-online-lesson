"""Роуты аутентификации"""

import logging

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from ...core import db, redis_client
from ...core.config import settings
from ...core.network import get_client_ip
from ...core.redis_keys import (
    LOGIN_IP_LIMIT,
    LOGIN_IP_WINDOW,
    REGISTER_IP_LIMIT,
    REGISTER_IP_WINDOW,
    ratelimit_login_ip_key,
    ratelimit_register_ip_key,
)
from ...core.response import ApiResponse
from .schemas import (
    AuthSchema,
    RefreshTokenSchema,
    RegistrationSchema,
    TokenPair,
    VerifyEmailSchema,
)
from .service import auth_service

auth_router = APIRouter(
    prefix="/auth",
    tags=["auth"],
)

logger = logging.getLogger(__name__)


def _set_auth_cookies(response: Response, token_pair: TokenPair) -> None:
    """Ставит httponly куки с access и refresh токенами."""
    secure = settings.ENVIRONMENT == "production"
    response.set_cookie(
        key="access_token",
        value=token_pair.access_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=settings.ACCESS_JWT_TOKEN_EXPIRES_IN_SECONDS,
    )
    response.set_cookie(
        key="refresh_token",
        value=token_pair.refresh_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=settings.REFRESH_JWT_TOKEN_EXPIRES_IN_SECONDS,
    )


def _clear_auth_cookies(response: Response) -> None:
    """Удаляет httponly куки access_token и refresh_token."""
    secure = settings.ENVIRONMENT == "production"
    for key in ("access_token", "refresh_token"):
        response.delete_cookie(
            key=key,
            httponly=True,
            secure=secure,
            samesite="lax",
        )


def _extract_refresh_token(
    request: Request,
    body: RefreshTokenSchema | None,
) -> str | None:
    """Берёт refresh_token из JSON-тела (CLI/Swagger), иначе — из httponly куки."""
    if body is not None:
        return body.refresh_token
    return request.cookies.get("refresh_token")


@auth_router.post(
    "/register",
    summary="Регистрация",
    response_model=ApiResponse[None],
)
async def register(
    body: RegistrationSchema,
    request: Request,
    session: AsyncSession = Depends(db.get_session),
):
    """Сохраняет данные в Redis и отправляет код подтверждения на почту."""
    logger.info("POST /auth/register — регистрация пользователя %s", body.email)
    ip = get_client_ip(request)
    count = await redis_client.incr_with_ttl(
        ratelimit_register_ip_key(ip), REGISTER_IP_WINDOW
    )
    if count > REGISTER_IP_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Слишком много запросов. Попробуйте позже.",
        )

    await auth_service.request_registration(
        email=body.email,
        password=body.password,
        first_name=body.first_name,
        last_name=body.last_name,
        teacher_invite_token=body.teacher_invite_token,
        db_session=session,
    )
    return ApiResponse.ok(
        data=None,
        message=f"Код подтверждения отправлен на {body.email}",
    )


@auth_router.post(
    "/verify",
    summary="Подтвердить почту и завершить регистрацию",
    response_model=ApiResponse[TokenPair],
    status_code=status.HTTP_201_CREATED,
)
async def verify_email(
    body: VerifyEmailSchema,
    response: Response,
    session: AsyncSession = Depends(db.get_session),
):
    """Сверяет код, создаёт пользователя в БД, возвращает токены."""
    logger.info("POST /auth/verify — подтверждение почты %s", body.email)
    token_pair = await auth_service.confirm_registration(
        email=body.email,
        code=body.code,
        db_session=session,
    )
    _set_auth_cookies(response, token_pair)
    return ApiResponse.ok(
        data=token_pair,
        message="Регистрация завершена",
        status_code=status.HTTP_201_CREATED,
    )


@auth_router.post(
    "/login",
    summary="Вход",
    response_model=ApiResponse[TokenPair],
)
async def login(
    body: AuthSchema,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(db.get_session),
):
    """Аутентифицирует пользователя и возвращает пару токенов."""
    logger.info("POST /auth/login — вход пользователя %s", body.email)
    ip = get_client_ip(request)
    count = await redis_client.incr_with_ttl(
        ratelimit_login_ip_key(ip), LOGIN_IP_WINDOW
    )
    if count > LOGIN_IP_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Слишком много попыток входа. Попробуйте позже.",
        )

    token_pair = await auth_service.login(
        email=body.email,
        password=body.password,
        db_session=session,
    )
    _set_auth_cookies(response, token_pair)
    return ApiResponse.ok(
        data=token_pair,
        message="Вход выполнен",
    )


@auth_router.post(
    "/refresh",
    summary="Обновить токены",
    response_model=ApiResponse[TokenPair],
)
async def refresh(
    request: Request,
    response: Response,
    body: RefreshTokenSchema | None = Body(default=None),
    session: AsyncSession = Depends(db.get_session),
):
    """Обновляет пару токенов по refresh-токену (из тела или httponly куки)."""
    logger.info("POST /auth/refresh — обновление токенов")
    token = _extract_refresh_token(request, body)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Отсутствует refresh-токен",
        )

    token_pair = await auth_service.refresh_token(
        token=token,
        db_session=session,
    )
    _set_auth_cookies(response, token_pair)
    return ApiResponse.ok(
        data=token_pair,
        message="Токены обновлены",
    )


@auth_router.post(
    "/logout",
    summary="Выход из системы",
    response_model=ApiResponse[None],
)
async def logout(
    request: Request,
    response: Response,
    body: RefreshTokenSchema | None = Body(default=None),
):
    """Отзывает refresh-токен в Redis и очищает httponly куки.

    Не требует живого access_token, чтобы пользователь мог выйти даже после
    истечения короткоживущего токена доступа.
    """
    logger.info("POST /auth/logout — выход пользователя")
    token = _extract_refresh_token(request, body)
    await auth_service.logout(token)
    _clear_auth_cookies(response)
    return ApiResponse.ok(
        data=None,
        message="Выход выполнен",
    )
