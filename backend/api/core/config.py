"""Настройка приложения"""

from enum import Enum
from typing import Self
from urllib.parse import quote_plus

from pydantic import AliasChoices, EmailStr, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_SECRET = "CHANGE_IT_IMMEDIATELY!!!"
DEFAULT_EMAIL = "noreply@example.com"
MIN_PASSWORD_LENGTH = 12


class Environment(str, Enum):
    DEVELOPMENT = "development"
    PRODUCTION = "production"


class Config(BaseSettings):
    APP_NAME: str = Field(default="МояПлатформа", description="Название приложения")
    ENVIRONMENT: Environment = Field(
        default=Environment.DEVELOPMENT,
        description="Окружение: development или production",
    )

    # === БАЗА ДАННЫХ ===
    DATABASE_HOST: str = Field(default="database", description="Хост PostgreSQL")
    POSTGRES_USER: str = Field(
        default="postgres", description="Имя пользователя PostgreSQL"
    )
    POSTGRES_PASSWORD: str = Field(
        default=DEFAULT_SECRET, description="Пароль PostgreSQL"
    )
    POSTGRES_DB: str = Field(default="db", description="Имя базы данных PostgreSQL")

    DATABASE_URL: str = ""

    # === Redis ===
    REDIS_HOST: str = Field(default="redis", description="Хост Redis")
    REDIS_PORT: int = Field(default=6379, description="Порт Redis")
    REDIS_PASSWORD: str = Field(default=DEFAULT_SECRET, description="Пароль Redis")

    # === JWT ===
    JWT_SECRET_KEY: str = Field(
        default=DEFAULT_SECRET,
        description="Секрет для проверки сигнатуры JWT-токена",
    )
    JWT_ALGORITHM: str = Field(
        default="HS256",
        description="Алгоритм для проверки сигнатуры JWT-токена",
    )
    ACCESS_JWT_TOKEN_EXPIRES_IN_MINUTES: int = Field(
        default=30,
        description="Время жизни access JWT-токена в минутах",
    )
    REFRESH_JWT_TOKEN_EXPIRES_IN_DAYS: int = Field(
        default=7,
        description="Время жизни refresh JWT-токена в днях",
    )

    # === Подтверждение email ===
    VERIFICATION_CODE_TTL_IN_MINUTES: int = Field(
        default=5,
        description="Время жизни кода подтверждения в минутах",
    )

    # === LiveKit (видео/аудио) ===
    LIVEKIT_HOST: str = Field(default="livekit", description="Хост LiveKit-сервера")
    LIVEKIT_API_KEY: str = Field(default=DEFAULT_SECRET, description="LiveKit API Key")
    LIVEKIT_API_SECRET: str = Field(
        default=DEFAULT_SECRET, description="LiveKit API Secret"
    )
    LIVEKIT_WS_URL: str = Field(
        default="ws://livekit:7880",
        description="LiveKit WebSocket URL (внутренний, для вебхуков)",
    )
    LIVEKIT_PUBLIC_WS_URL: str = Field(
        default="ws://localhost:7880",
        description="LiveKit WebSocket URL для фронтенда (браузера)",
    )
    LIVEKIT_TOKEN_TTL_SECONDS: int = Field(
        default=3600, description="Время жизни LiveKit-токена в секундах"
    )

    # === Egress (запись занятий) ===
    LIVEKIT_EGRESS_ENABLED: bool = Field(
        default=False, description="Включить автоматическую запись занятий"
    )
    S3_ACCESS_KEY: str = Field(
        default="minioadmin",
        validation_alias=AliasChoices("LIVEKIT_S3_ACCESS_KEY", "S3_ACCESS_KEY"),
        description="S3/MinIO Access Key",
    )
    S3_SECRET_KEY: str = Field(
        default="minioadmin",
        validation_alias=AliasChoices("LIVEKIT_S3_SECRET_KEY", "S3_SECRET_KEY"),
        description="S3/MinIO Secret Key",
    )
    S3_BUCKET: str = Field(
        default="recordings",
        validation_alias=AliasChoices("LIVEKIT_S3_BUCKET", "S3_BUCKET"),
        description="S3/MinIO Bucket для записей",
    )
    S3_REGION: str = Field(
        default="us-east-1",
        validation_alias=AliasChoices("LIVEKIT_S3_REGION", "S3_REGION"),
        description="S3 Region",
    )
    S3_ENDPOINT: str = Field(
        default="http://minio:9000",
        validation_alias=AliasChoices("LIVEKIT_S3_ENDPOINT", "S3_ENDPOINT"),
        description="S3/MinIO Endpoint URL",
    )
    PRESIGNED_URL_TTL_HOURS: int = Field(
        default=24,
        description="Время жизни presigned URL для записей в часах",
    )
    WEBHOOK_SECRET: str = Field(
        default=DEFAULT_SECRET,
        description="Секрет для LiveKit-webhook (проверка SHA-256 подписи)",
    )
    WEBHOOK_FLUSH_INTERVAL_SECONDS: int = Field(
        default=5, description="Интервал (сек) сброса webhook-буфера в БД"
    )

    # === SMTP (почта) ===
    SMTP_HOST: str = Field(default="smtp.yandex.ru", description="SMTP-хост")
    SMTP_PORT: int = Field(default=465, description="SMTP-порт")
    SMTP_FROM_EMAIL: EmailStr = Field(
        default=DEFAULT_EMAIL,
        description="Адрес отправителя",
    )
    SMTP_PASSWORD: str = Field(default=DEFAULT_SECRET, description="Пароль SMTP")

    # === Seed (дефолтный админ) ===
    DEFAULT_ADMIN_EMAIL: EmailStr = Field(
        default="admin@example.com",
        description="Почта дефолтного админа при первом запуске",
    )
    DEFAULT_ADMIN_PASSWORD: str = Field(
        default=DEFAULT_SECRET,
        description="Пароль дефолтного админа при первом запуске",
    )

    # === Rate-limiting ===
    RATE_LIMIT_SEND_LIMIT: int = Field(
        default=1, description="Макс. отправок кода на один email за окно"
    )
    RATE_LIMIT_SEND_WINDOW: int = Field(
        default=30, description="Окно (сек) для отправки кода на email"
    )
    RATE_LIMIT_CHECK_LIMIT: int = Field(
        default=5, description="Макс. попыток проверки кода за окно"
    )
    RATE_LIMIT_CHECK_WINDOW: int = Field(
        default=10, description="Окно (сек) для проверки кода"
    )
    RATE_LIMIT_REGISTER_IP_LIMIT: int = Field(
        default=5, description="Макс. регистраций с одного IP за окно"
    )
    RATE_LIMIT_REGISTER_IP_WINDOW: int = Field(
        default=30, description="Окно (сек) для регистраций с IP"
    )
    RATE_LIMIT_LOGIN_IP_LIMIT: int = Field(
        default=10, description="Макс. попыток входа с IP за окно"
    )
    RATE_LIMIT_LOGIN_IP_WINDOW: int = Field(
        default=30, description="Окно (сек) для попыток входа с IP"
    )
    RATE_LIMIT_WEBHOOK_IP_LIMIT: int = Field(
        default=100, description="Макс. webhook-запросов с IP за окно"
    )
    RATE_LIMIT_WEBHOOK_IP_WINDOW: int = Field(
        default=60, description="Окно (сек) для webhook-запросов с IP"
    )

    # === Прокси ===
    TRUST_PROXY_HEADERS: bool = Field(
        default=False,
        description="Доверять X-Real-IP / X-Forwarded-For от reverse-proxy (nginx)",
    )

    # === CORS ===
    ALLOWED_ORIGINS: list[str] = Field(
        default=["http://localhost:3000", "http://localhost:5173"],
        description="Список разрешённых источников (CORS) в формате JSON-массива",
    )

    @property
    def ACCESS_JWT_TOKEN_EXPIRES_IN_SECONDS(self) -> int:
        """Access-токен: минуты → секунды"""
        return self.ACCESS_JWT_TOKEN_EXPIRES_IN_MINUTES * 60

    @property
    def REFRESH_JWT_TOKEN_EXPIRES_IN_SECONDS(self) -> int:
        """Refresh-токен: дни → секунды"""
        return self.REFRESH_JWT_TOKEN_EXPIRES_IN_DAYS * 86400

    def model_post_init(self, __context: object) -> None:
        """Инициализация DATABASE_URL и переключение настроек под окружение"""
        if not self.DATABASE_URL:
            user = quote_plus(self.POSTGRES_USER)
            password = quote_plus(self.POSTGRES_PASSWORD)
            self.DATABASE_URL = (
                f"postgresql+asyncpg://{user}:{password}"
                f"@{self.DATABASE_HOST}:5432/{self.POSTGRES_DB}"
            )

        if self.ENVIRONMENT == Environment.DEVELOPMENT:
            self.SMTP_HOST = "mailpit"
            self.SMTP_PORT = 1025
            self.SMTP_PASSWORD = "any"  # Mailpit не требует пароля

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @model_validator(mode="after")
    def check_security(self) -> Self:
        errors: list[str] = []

        # Поля, которые не должны быть равны дефолту
        secret_fields: dict[str, str] = {
            "POSTGRES_PASSWORD": self.POSTGRES_PASSWORD,
            "WEBHOOK_SECRET": self.WEBHOOK_SECRET,
            "JWT_SECRET_KEY": self.JWT_SECRET_KEY,
            "REDIS_PASSWORD": self.REDIS_PASSWORD,
        }

        if self.ENVIRONMENT == Environment.PRODUCTION:
            secret_fields["SMTP_PASSWORD"] = self.SMTP_PASSWORD
            secret_fields["LIVEKIT_API_KEY"] = self.LIVEKIT_API_KEY
            secret_fields["LIVEKIT_API_SECRET"] = self.LIVEKIT_API_SECRET

        for name, value in secret_fields.items():
            if value == DEFAULT_SECRET:
                errors.append(f"{name} — не переопределён в .env (остался дефолтным)")
            elif name == "POSTGRES_PASSWORD" and len(value) < MIN_PASSWORD_LENGTH:
                errors.append(
                    f"{name} — слишком короткий "
                    f"({len(value)} < {MIN_PASSWORD_LENGTH} символов)"
                )

        if "*" in self.ALLOWED_ORIGINS:
            errors.append(
                "ALLOWED_ORIGINS не должен содержать '*' при allow_credentials=True"
            )
        if self.ENVIRONMENT == Environment.PRODUCTION and not self.ALLOWED_ORIGINS:
            errors.append("ALLOWED_ORIGINS — должен содержать хотя бы один домен")

        # Дефолтный пароль админа не должен совпадать с плейсхолдером
        if self.DEFAULT_ADMIN_PASSWORD == DEFAULT_SECRET:
            errors.append(
                "DEFAULT_ADMIN_PASSWORD — не переопределён в .env (остался дефолтным)"
            )
        elif len(self.DEFAULT_ADMIN_PASSWORD) < MIN_PASSWORD_LENGTH:
            errors.append(
                f"DEFAULT_ADMIN_PASSWORD — слишком короткий "
                f"({len(self.DEFAULT_ADMIN_PASSWORD)} < {MIN_PASSWORD_LENGTH} символов)"
            )

        if errors:
            raise ValueError(
                "Ошибки в конфигурации безопасности:\n  • " + "\n  • ".join(errors)
            )

        return self


settings = Config()
