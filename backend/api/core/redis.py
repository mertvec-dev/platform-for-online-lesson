"""Конфигурация Redis"""

from typing import Any, Optional, cast

import redis.asyncio as redis
from redis.asyncio.client import PubSub

from .config import settings


class RedisClient:
    """
    Клиент Redis для обычных операций (кэш, rate-limiting, всякие счетчики)
    """

    def __init__(self):
        self._client: Optional[redis.Redis] = None

    def connect(self) -> None:
        self._client = redis.Redis(
            host=settings.REDIS_HOST,
            port=settings.REDIS_PORT,
            password=settings.REDIS_PASSWORD,
            decode_responses=True,
        )

    async def close(self) -> None:
        if self._client:
            await self._client.aclose()
            self._client = None

    def get_client(self) -> redis.Redis:
        if not self._client:
            raise RuntimeError("Redis не инициализирован")
        return self._client

    # === Методы кэша ===

    async def set_cache(
        self, key: str, value: Any, expire: Optional[int] = None
    ) -> None:
        """
        Устанавливает значение в кэш с опциональным TTL
        """
        local_client = self.get_client()
        if expire:
            await local_client.set(key, value, ex=expire)
        else:
            await local_client.set(key, value)

    async def get_cache(self, key: str) -> Optional[str]:
        """
        Возвращает значение из кэша по ключу
        """
        local_client = self.get_client()
        return cast(Optional[str], await local_client.get(key))

    async def delete_cache(self, key: str) -> None:
        """
        Удаляет значение из кэша по ключу
        """
        local_client = self.get_client()
        await local_client.delete(key)

    async def get_delete_cache(self, key: str) -> Optional[str]:
        """
        Атомарно получает и удаляет значение из кэша по ключу (GETDEL).
        """
        local_client = self.get_client()
        return cast(Optional[str], await local_client.getdel(key))

    # === rate-limiting ===

    # Lua выполняется на стороне Redis целиком за один шаг (атомарно):
    # TTL ставим только при первом запросе (current == 1), чтобы повторные
    # попытки не продлевали блокировку бесконечно.
    _INCR_WITH_TTL_SCRIPT = """
    local current = redis.call('INCR', KEYS[1])
    if current == 1 then
        redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
    end
    return current
    """

    async def incr_with_ttl(self, key: str, ttl: int) -> int:
        """
        Атомарно увеличивает счётчик и выставляет TTL только при первом запросе.

        Фиксированное окно не сбрасывается повторными запросами клиента.
        """
        _client = self.get_client()
        result = await _client.eval(self._INCR_WITH_TTL_SCRIPT, 1, key, ttl)
        return int(result)

    async def is_rate_limited(
        self, key: str, limit: int, window: int, scope: str = "default"
    ) -> bool:
        """
        Проверяет, превышен ли лимит запросов для заданного ключа

        `scope` — спецификатор для разделения счетчиков,
        чтобы разные операции не пересекались по ключам.
        """
        key = f"{key}:{scope}"
        count = await self.incr_with_ttl(key, window)
        return count > limit


class RedisPubSub:
    """
    Redis Pub/Sub клиент для совершения подписки на каналы и публикации сообщений
    """

    def __init__(self, redis_client: RedisClient):
        self.redis_client = redis_client
        self.pubsub: Optional[PubSub] = None

    def get_client(self) -> redis.Redis:
        return self.redis_client.get_client()

    # === Pub/Sub методы ===

    async def publish(self, channel: str, message: str) -> int:
        """Публикация сообщения в канал"""
        _client = self.get_client()
        return await _client.publish(channel, message)

    async def subscribe(self, channel: str) -> PubSub:
        """Подписка на канал (возвращает pubsub объект)"""
        _client = self.get_client()
        pubsub = _client.pubsub()
        await pubsub.subscribe(channel)
        return pubsub

    async def unsubscribe(self, pubsub: PubSub, channel: Optional[str] = None) -> None:
        """Отписка от канала"""
        if channel:
            await pubsub.unsubscribe(channel)
        else:
            await pubsub.unsubscribe()
        await pubsub.aclose()

    async def listen(self, pubsub: PubSub):
        """Асинхронный генератор для прослушивания сообщений"""
        async for message in pubsub.listen():
            if message["type"] == "message":
                yield message["data"]


redis_client = RedisClient()
redis_pubsub = RedisPubSub(redis_client)
