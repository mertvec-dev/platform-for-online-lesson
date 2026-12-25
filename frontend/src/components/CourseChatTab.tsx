import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { buildChatWsUrl } from '../api/client';
import { coursesApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import type { ChatMessageListItem, UserListItem } from '../types/api';
import { formatTime } from '../utils/format';

interface CourseChatTabProps {
  courseId: number;
  courseSlug: string;
  usersById: Map<number, UserListItem>;
}

export function CourseChatTab({ courseId, courseSlug, usersById }: CourseChatTabProps) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessageListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadHistory = useCallback(async (beforeId?: number) => {
    try {
      const batch = await coursesApi.messages(courseSlug, beforeId);
      if (beforeId) {
        setMessages((prev) => {
          const existing = new Set(prev.map((m) => m.id));
          return [...batch.filter((m) => !existing.has(m.id)), ...prev];
        });
      } else {
        setMessages(batch);
      }
      setHasMore(batch.length === 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить историю чата');
    } finally {
      setLoading(false);
    }
  }, [courseSlug]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const ws = new WebSocket(buildChatWsUrl(courseId));
    wsRef.current = ws;

    ws.onopen = () => setWsOpen(true);
    ws.onclose = () => setWsOpen(false);
    ws.onerror = () => setError('Не удалось подключиться к чату в реальном времени');
    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as Record<string, unknown>;
        if (payload.type === 'room_switch' || payload.type === 'system') return;
        if (typeof payload.error === 'string') {
          setError(payload.error);
          return;
        }
        if (typeof payload.id === 'number' && typeof payload.text === 'string') {
          // Сообщения из чатов конкретных уроков не показываем в общем чате курса.
          if (payload.lesson_id !== null && payload.lesson_id !== undefined) return;
          const incoming: ChatMessageListItem = {
            id: payload.id,
            lesson_id: null,
            author_id: Number(payload.author_id),
            author_name: typeof payload.author_name === 'string' ? payload.author_name : undefined,
            text: payload.text,
            created_at: String(payload.created_at ?? new Date().toISOString()),
          };
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
          );
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
      } catch {
        // Игнорируем некорректный кадр
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [courseId]);

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !user) return;

    wsRef.current.send(JSON.stringify({ course_id: courseId, text: trimmed }));
    // Сервер не возвращает отправителю эхо через Pub/Sub, поэтому добавляем локально.
    const optimistic: ChatMessageListItem = {
      id: -Date.now(),
      author_id: user.id,
      text: trimmed,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setText('');
    setError('');
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
  };

  const authorName = (msg: ChatMessageListItem): string => {
    if (msg.author_id === user?.id) return 'Вы';
    if (msg.author_name) return msg.author_name;
    const known = usersById.get(msg.author_id);
    if (known) return `${known.first_name} ${known.last_name}`;
    return `Участник #${msg.author_id}`;
  };

  return (
    <div className="panel chat-box">
      <div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>Общий чат курса</span>
        <span className={wsOpen ? 'badge badge-live' : 'badge badge-neutral'}>
          <span className="live-dot" />
          {wsOpen ? 'В сети' : 'Нет подключения'}
        </span>
      </div>

      {error && (
        <div className="alert alert-error" style={{ margin: '10px 14px 0' }}>
          {error}
        </div>
      )}

      <div className="chat-messages">
        {hasMore && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ alignSelf: 'center' }}
            onClick={() => void loadHistory(messages[0]?.id)}
          >
            Загрузить более ранние
          </button>
        )}

        {loading ? (
          <div className="empty-state">
            <p>Загружаем сообщения...</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="empty-state">
            <p>Сообщений пока нет. Напишите первым.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const mine = msg.author_id === user?.id;
            return (
              <div key={msg.id} className={`chat-msg ${mine ? 'mine' : ''}`}>
                <div className="chat-msg-meta">
                  <strong>{authorName(msg)}</strong>
                  <span>{formatTime(msg.created_at)}</span>
                </div>
                <div className="chat-msg-text">{msg.text}</div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form className="chat-composer" onSubmit={handleSend}>
        <input
          className="input"
          type="text"
          maxLength={500}
          placeholder="Сообщение (до 500 символов)..."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={!wsOpen || !text.trim()}>
          <Send size={15} />
          Отправить
        </button>
      </form>
    </div>
  );
}
