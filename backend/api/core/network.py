"""Сетевые вспомогательные функции."""

from fastapi import Request

from .config import settings


def get_client_ip(request: Request) -> str:
    """Извлекает IP клиента с защитой от спуфинга X-Forwarded-For.

    За доверенным reverse-proxy (nginx) используем `X-Real-IP`, который nginx
    перезаписывает значением `$remote_addr`. Если его нет — берём последний
    (добавленный прокси) адрес из `X-Forwarded-For`.
    """
    if settings.TRUST_PROXY_HEADERS:
        real_ip = request.headers.get("X-Real-IP")
        if real_ip and real_ip.strip():
            return real_ip.strip()
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            last_ip = forwarded.split(",")[-1].strip()
            if last_ip:
                return last_ip
    return request.client.host if request.client else "unknown"
