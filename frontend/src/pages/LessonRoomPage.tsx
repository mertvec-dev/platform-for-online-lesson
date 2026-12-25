import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eye,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PanelLeft,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  PhoneOff,
  RefreshCw,
  RotateCcw,
  Send,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import {
  Room,
  RoomEvent,
  Track,
  type LocalParticipant,
  type Participant,
  type RemoteParticipant,
  type TrackPublication,
} from 'livekit-client';
import { buildChatWsUrl } from '../api/client';
import { coursesApi, lessonsApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  BreakoutStateResponse,
  ChatMessageListItem,
  CourseRead,
  LessonRead,
  RoomSwitchEvent,
} from '../types/api';
import { formatTime, initials, lessonStatusLabel, pickTone } from '../utils/format';

const HAND_ATTR = 'hand_raised';
const HAND_AT_ATTR = 'hand_raised_at';

const PANEL_WIDTH_STORAGE_KEY = 'auditoria-room-panel-width';
const PANEL_SIDE_STORAGE_KEY = 'auditoria-room-panel-side';
const DEFAULT_PANEL_WIDTH = 356;
const MIN_PANEL_WIDTH = 260;
const COLLAPSE_PANEL_THRESHOLD = 195;
const MAX_PANEL_WIDTH = 560;
const PULL_OPEN_THRESHOLD = 42;

type PanelSide = 'left' | 'right';

function readInitialPanelSide(): PanelSide {
  try {
    const raw = window.localStorage.getItem(PANEL_SIDE_STORAGE_KEY);
    if (raw === 'left' || raw === 'right') return raw;
  } catch {
    // localStorage может быть недоступен в приватном режиме
  }
  return 'right';
}

function readInitialPanelWidth(): number {
  try {
    const raw = window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed)) {
      return Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, Math.round(parsed)));
    }
  } catch {
    // localStorage может быть недоступен в приватном режиме
  }
  return DEFAULT_PANEL_WIDTH;
}

function isHandRaised(participant: Participant): boolean {
  return participant.attributes[HAND_ATTR] === 'true';
}

function getHandRaisedAt(participant: Participant): number {
  const ts = Number(participant.attributes[HAND_AT_ATTR]);
  return Number.isFinite(ts) ? ts : 0;
}

interface ParticipantItem {
  identity: string;
  name: string;
  isLocal: boolean;
  handRaised: boolean;
  handRaisedAt: number;
}

interface TileData {
  key: string;
  name: string;
  identity: string;
  isLocal: boolean;
  isScreen: boolean;
  videoTrack: Track | null;
  micMuted: boolean;
  speaking: boolean;
  handRaised: boolean;
}

function VideoTile({ tile }: { tile: TileData }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    const track = tile.videoTrack;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [tile.videoTrack]);

  const tone = pickTone(tile.identity);
  const showHand = tile.handRaised && !tile.isScreen;

  return (
    <div className={`video-tile ${showHand ? 'hand-raised' : ''} ${tile.speaking ? 'speaking' : ''}`}>
      {tile.videoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={tile.isLocal}
          style={tile.isScreen ? { objectFit: 'contain' } : undefined}
        />
      ) : (
        <div className="video-avatar" style={{ background: tone.solid }}>
          {initials(tile.name || tile.identity)}
        </div>
      )}
      {showHand && (
        <div className="video-hand-badge">
          <Hand size={13} />
          <span>Рука поднята</span>
        </div>
      )}
      <div className="video-label">
        {tile.micMuted && !tile.isScreen && <MicOff size={13} color="#ff9c9c" />}
        <span>
          {tile.name || `ID ${tile.identity}`}
          {tile.isScreen ? ' (экран)' : tile.isLocal ? ' (вы)' : ''}
        </span>
      </div>
    </div>
  );
}

function RemoteAudioTrack({ track }: { track: Track }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <audio ref={audioRef} autoPlay />;
}

function buildTiles(room: Room | null, speakers: Set<string>): TileData[] {
  if (!room) return [];
  const all: Array<{ participant: LocalParticipant | RemoteParticipant; isLocal: boolean }> = [
    { participant: room.localParticipant, isLocal: true },
    ...Array.from(room.remoteParticipants.values()).map((participant) => ({
      participant,
      isLocal: false,
    })),
  ];

  const tiles: TileData[] = [];
  for (const { participant, isLocal } of all) {
    const camPub = participant.getTrackPublication(Track.Source.Camera);
    const micPub = participant.getTrackPublication(Track.Source.Microphone);
    const screenPub = participant.getTrackPublication(Track.Source.ScreenShare);

    const camTrack = camPub?.track && !camPub.isMuted ? camPub.track : null;
    const screenTrack = screenPub?.track && !screenPub.isMuted ? screenPub.track : null;

    tiles.push({
      key: `${participant.identity}-cam`,
      name: participant.name || participant.identity,
      identity: participant.identity,
      isLocal,
      isScreen: false,
      videoTrack: camTrack,
      micMuted: !micPub || micPub.isMuted,
      speaking: speakers.has(participant.identity),
      handRaised: isHandRaised(participant),
    });

    if (screenTrack) {
      tiles.push({
        key: `${participant.identity}-screen`,
        name: participant.name || participant.identity,
        identity: participant.identity,
        isLocal,
        isScreen: true,
        videoTrack: screenTrack,
        micMuted: false,
        speaking: false,
        handRaised: false,
      });
    }
  }
  return tiles;
}

function gridClass(count: number): string {
  if (count <= 1) return 'video-grid count-1';
  if (count === 2) return 'video-grid count-2';
  if (count <= 4) return 'video-grid count-4';
  return 'video-grid count-many';
}

export function LessonRoomPage() {
  const { slug = '', lessonId: lessonIdParam = '' } = useParams();
  const lessonId = Number(lessonIdParam);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();

  const [course, setCourse] = useState<CourseRead | null>(null);
  const [lesson, setLesson] = useState<LessonRead | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState('');

  // Лобби с живым предпросмотром камеры
  const [joined, setJoined] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [wantMic, setWantMic] = useState(false);
  const [wantCam, setWantCam] = useState(false);
  const lobbyVideoRef = useRef<HTMLVideoElement | null>(null);
  const lobbyStreamRef = useRef<MediaStream | null>(null);

  // LiveKit-состояние
  const roomRef = useRef<Room | null>(null);
  const connectGenRef = useRef(0);
  const micPrefRef = useRef(false);
  const camPrefRef = useRef(false);

  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [currentGroup, setCurrentGroup] = useState('main');
  const [micEnabled, setMicEnabled] = useState(false);
  const [camEnabled, setCamEnabled] = useState(false);
  const [screenEnabled, setScreenEnabled] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [handBusy, setHandBusy] = useState(false);
  const [roomNotice, setRoomNotice] = useState('');
  const [speakers, setSpeakers] = useState<Set<string>>(new Set());
  const [remoteAudios, setRemoteAudios] = useState<Array<{ sid: string; track: Track }>>([]);
  const [participants, setParticipants] = useState<ParticipantItem[]>([]);
  const [, setRenderTick] = useState(0);

  // Боковая панель: чат, группы, сторона (слева/справа), ширина и вытягивание
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelSide, setPanelSide] = useState<PanelSide>(readInitialPanelSide);
  const [panelWidth, setPanelWidth] = useState<number>(readInitialPanelWidth);
  const [isResizing, setIsResizing] = useState(false);
  const [willCollapse, setWillCollapse] = useState(false);
  const roomBodyRef = useRef<HTMLDivElement | null>(null);
  const dragActiveRef = useRef(false);
  const pullStartXRef = useRef<number | null>(null);
  const lastValidWidthRef = useRef(panelWidth);
  const rosterRefreshTimerRef = useRef<number | null>(null);

  const [sideTab, setSideTab] = useState<'chat' | 'groups'>('chat');
  const [messages, setMessages] = useState<ChatMessageListItem[]>([]);
  const [chatText, setChatText] = useState('');
  const [wsOpen, setWsOpen] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Управление breakout-группами
  const [breakout, setBreakout] = useState<BreakoutStateResponse>({
    lesson_id: lessonId,
    groups: [],
    assignments: {},
    participants: [],
  });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [targetGroup, setTargetGroup] = useState('practice');
  const [moving, setMoving] = useState(false);

  const canTeach =
    user?.role === 'admin' ||
    (course !== null && user !== null && course.created_by_user_id === user.id) ||
    user?.role === 'teacher';

  const stopLobbyStream = useCallback(() => {
    const stream = lobbyStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      lobbyStreamRef.current = null;
    }
    if (lobbyVideoRef.current) {
      lobbyVideoRef.current.srcObject = null;
    }
  }, []);

  // Локальное предпросмотр-видео в лобби
  useEffect(() => {
    if (joined || previewMode || !wantCam) {
      stopLobbyStream();
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        lobbyStreamRef.current = stream;
        if (lobbyVideoRef.current) {
          lobbyVideoRef.current.srcObject = stream;
        }
      } catch {
        setWantCam(false);
        notify('Не удалось получить доступ к камере', 'error');
      }
    })();
    return () => {
      cancelled = true;
      stopLobbyStream();
    };
  }, [joined, previewMode, wantCam, notify, stopLobbyStream]);

  const syncRoomSnapshot = useCallback((activeRoom: Room | null) => {
    if (!activeRoom) {
      setParticipants([]);
      setRemoteAudios([]);
      setHandRaised(false);
      setRenderTick((t) => t + 1);
      return;
    }

    setHandRaised(isHandRaised(activeRoom.localParticipant));
    setParticipants([
      {
        identity: activeRoom.localParticipant.identity,
        name: activeRoom.localParticipant.name || activeRoom.localParticipant.identity,
        isLocal: true,
        handRaised: isHandRaised(activeRoom.localParticipant),
        handRaisedAt: getHandRaisedAt(activeRoom.localParticipant),
      },
      ...Array.from(activeRoom.remoteParticipants.values()).map((p: Participant) => ({
        identity: p.identity,
        name: p.name || p.identity,
        isLocal: false,
        handRaised: isHandRaised(p),
        handRaisedAt: getHandRaisedAt(p),
      })),
    ]);

    const audios: Array<{ sid: string; track: Track }> = [];
    for (const p of activeRoom.remoteParticipants.values()) {
      for (const pub of p.audioTrackPublications.values()) {
        if (pub.track && pub.isSubscribed) {
          audios.push({ sid: pub.trackSid, track: pub.track });
        }
      }
    }
    setRemoteAudios(audios);
    setRenderTick((t) => t + 1);
  }, []);

  const disconnectCurrentRoom = useCallback(async () => {
    const oldRoom = roomRef.current;
    roomRef.current = null;
    if (oldRoom) {
      try {
        await oldRoom.disconnect();
      } catch {
        // Игнорируем повторное отключение
      }
    }
    setConnected(false);
    setScreenEnabled(false);
    syncRoomSnapshot(null);
  }, [syncRoomSnapshot]);

  const loadBreakoutState = useCallback(async () => {
    if (!canTeach) return;
    try {
      setBreakout(await lessonsApi.breakoutState(slug, lessonId));
    } catch {
      // У студентов или при отсутствии прав игнорируем
    }
  }, [canTeach, lessonId, slug]);

  const connectWithToken = useCallback(
    async (
      wsUrl: string,
      token: string,
      group: string,
      options: { mic: boolean; cam: boolean },
    ) => {
      const gen = ++connectGenRef.current;
      setConnecting(true);
      await disconnectCurrentRoom();
      if (connectGenRef.current !== gen) return;

      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const refresh = () => {
        if (roomRef.current === room) syncRoomSnapshot(room);
      };
      const refreshWithRoster = () => {
        refresh();
        if (!canTeach) return;
        if (rosterRefreshTimerRef.current !== null) {
          window.clearTimeout(rosterRefreshTimerRef.current);
        }
        rosterRefreshTimerRef.current = window.setTimeout(() => {
          void loadBreakoutState();
        }, 250);
      };

      room
        .on(RoomEvent.ParticipantConnected, refreshWithRoster)
        .on(RoomEvent.ParticipantDisconnected, refreshWithRoster)
        .on(RoomEvent.TrackSubscribed, (_track: Track, _pub: TrackPublication) => refresh())
        .on(RoomEvent.TrackUnsubscribed, refresh)
        .on(RoomEvent.TrackMuted, refresh)
        .on(RoomEvent.TrackUnmuted, refresh)
        .on(RoomEvent.LocalTrackPublished, refresh)
        .on(RoomEvent.LocalTrackUnpublished, refresh)
        .on(RoomEvent.ParticipantAttributesChanged, refreshWithRoster)
        .on(RoomEvent.ActiveSpeakersChanged, (list) => {
          if (roomRef.current === room) {
            setSpeakers(new Set(list.map((p) => p.identity)));
          }
        })
        .on(RoomEvent.Disconnected, () => {
          if (roomRef.current !== room) return;
          setConnected(false);
          setScreenEnabled(false);
          syncRoomSnapshot(null);
        });

      try {
        await room.connect(wsUrl, token);
        if (connectGenRef.current !== gen) {
          await room.disconnect();
          return;
        }
        setCurrentGroup(group);
        setConnected(true);
        syncRoomSnapshot(room);

        try {
          if (options.mic) await room.localParticipant.setMicrophoneEnabled(true);
          setMicEnabled(options.mic);
          micPrefRef.current = options.mic;
        } catch {
          setMicEnabled(false);
          micPrefRef.current = false;
        }

        try {
          if (options.cam) await room.localParticipant.setCameraEnabled(true);
          setCamEnabled(options.cam);
          camPrefRef.current = options.cam;
        } catch {
          setCamEnabled(false);
          camPrefRef.current = false;
        }
      } catch (err) {
        if (connectGenRef.current === gen) {
          notify(
            err instanceof Error ? `LiveKit: ${err.message}` : 'Не удалось подключиться к видеокомнате',
            'error',
          );
          roomRef.current = null;
          setConnected(false);
        }
      } finally {
        if (connectGenRef.current === gen) setConnecting(false);
      }
    },
    [disconnectCurrentRoom, notify, syncRoomSnapshot],
  );

  // Загружаем курс, урок и историю сообщений
  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingMeta(true);
      setMetaError('');
      try {
        const [c, l, history] = await Promise.all([
          coursesApi.get(slug),
          lessonsApi.get(slug, lessonId),
          coursesApi.messages(slug, undefined, lessonId),
        ]);
        if (!active) return;
        setCourse(c);
        setLesson(l);
        setMessages(history);
      } catch (err) {
        if (!active) return;
        setMetaError(err instanceof Error ? err.message : 'Не удалось открыть урок');
      } finally {
        if (active) setLoadingMeta(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [slug, lessonId]);

  useEffect(() => {
    if (joined && canTeach) {
      void loadBreakoutState();
    }
  }, [joined, canTeach, loadBreakoutState]);

  // WebSocket для чата и мгновенных `room_switch` с автопереподключением
  useEffect(() => {
    if (!joined || !course) return;
    let disposed = false;
    let retryTimer: number | null = null;
    let attempt = 0;

    const openSocket = () => {
      if (disposed) return;
      const ws = new WebSocket(buildChatWsUrl(course.id));
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsOpen(true);
      };
      ws.onclose = () => {
        setWsOpen(false);
        if (!disposed) {
          const delay = Math.min(1000 * 2 ** attempt, 5000);
          attempt += 1;
          retryTimer = window.setTimeout(openSocket, delay);
        }
      };
      ws.onmessage = async (event) => {
        try {
          const data = JSON.parse(event.data) as Record<string, unknown>;
          if (data.type === 'room_switch') {
            const sw = data as unknown as RoomSwitchEvent;
            if (sw.lesson_id !== lessonId) return;
            const label = sw.group === 'main' ? 'основную комнату' : `группу «${sw.group}»`;
            setRoomNotice(`Преподаватель перенёс вас в ${label}`);
            window.setTimeout(() => setRoomNotice(''), 4500);
            await connectWithToken(sw.ws_url, sw.token, sw.group, {
              mic: micPrefRef.current,
              cam: camPrefRef.current,
            });
            return;
          }
          if (data.type === 'system' || typeof data.error === 'string') return;
          if (typeof data.id === 'number' && typeof data.text === 'string') {
            // Показываем в комнате только сообщения этого урока (чат курса отдельный).
            if (Number(data.lesson_id) !== lessonId) return;
            const incoming: ChatMessageListItem = {
              id: data.id,
              lesson_id: lessonId,
              author_id: Number(data.author_id),
              author_name: typeof data.author_name === 'string' ? data.author_name : undefined,
              text: data.text,
              created_at: String(data.created_at ?? new Date().toISOString()),
            };
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
            );
            chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          }
        } catch {
          // Игнорируем некорректный кадр
        }
      };
    };

    openSocket();
    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [joined, course, lessonId, connectWithToken]);

  useEffect(() => {
    return () => {
      stopLobbyStream();
      connectGenRef.current += 1;
      if (rosterRefreshTimerRef.current !== null) {
        window.clearTimeout(rosterRefreshTimerRef.current);
      }
      void disconnectCurrentRoom();
    };
  }, [disconnectCurrentRoom, stopLobbyStream]);

  const handleJoin = async () => {
    stopLobbyStream();
    try {
      const tokenData = await lessonsApi.token(slug, lessonId, { preview: previewMode });
      setJoined(true);
      await connectWithToken(tokenData.ws_url, tokenData.token, tokenData.group, {
        mic: !previewMode && wantMic,
        cam: !previewMode && wantCam,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось получить токен комнаты', 'error');
    }
  };

  const handleSwitchGroupTab = async (group: string) => {
    if (group === currentGroup || connecting) return;
    try {
      const tokenData = await lessonsApi.token(slug, lessonId, { preview: previewMode, group });
      setSelectedIds([]);
      await connectWithToken(tokenData.ws_url, tokenData.token, tokenData.group, {
        mic: micPrefRef.current,
        cam: camPrefRef.current,
      });
      await loadBreakoutState();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось переключиться в группу', 'error');
    }
  };

  const handleToggleMic = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
      micPrefRef.current = next;
    } catch {
      notify('Микрофон недоступен (проверьте права браузера или режим просмотра)', 'error');
    }
  };

  const handleToggleCam = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !camEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCamEnabled(next);
      camPrefRef.current = next;
    } catch {
      notify('Камера недоступна (проверьте права браузера или режим просмотра)', 'error');
    }
  };

  const handleToggleScreen = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !screenEnabled;
    try {
      await room.localParticipant.setScreenShareEnabled(next);
      setScreenEnabled(next);
    } catch {
      notify('Не удалось включить демонстрацию экрана', 'error');
    }
  };

  const handleToggleHand = async () => {
    const room = roomRef.current;
    if (!room || !connected || handBusy) return;
    const next = !handRaised;
    setHandBusy(true);
    try {
      await room.localParticipant.setAttributes({
        [HAND_ATTR]: next ? 'true' : '',
        [HAND_AT_ATTR]: next ? String(Date.now()) : '',
      });
      setHandRaised(next);
      syncRoomSnapshot(room);
    } catch {
      notify('Не удалось обновить статус руки (проверьте обновление бэкенда)', 'error');
    } finally {
      setHandBusy(false);
    }
  };

  const persistPanelWidth = (width: number) => {
    try {
      window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(Math.round(width)));
    } catch {
      // Игнорируем ошибку записи в localStorage
    }
  };

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !roomBodyRef.current) return;
    e.preventDefault();
    dragActiveRef.current = true;
    lastValidWidthRef.current = panelWidth;
    setIsResizing(true);
    setWillCollapse(false);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizeMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragActiveRef.current || !roomBodyRef.current) return;
    const rect = roomBodyRef.current.getBoundingClientRect();
    const rawWidth = panelSide === 'right' ? rect.right - e.clientX : e.clientX - rect.left;
    // Сильное перетаскивание к внешнему краю полностью закрывает панель.
    if (rawWidth < COLLAPSE_PANEL_THRESHOLD) {
      setWillCollapse(true);
      setPanelWidth(Math.max(COLLAPSE_PANEL_THRESHOLD, Math.round(rawWidth)));
      return;
    }
    const maxWidth = Math.min(MAX_PANEL_WIDTH, Math.floor(rect.width * 0.55));
    const nextWidth = Math.min(maxWidth, Math.max(MIN_PANEL_WIDTH, Math.round(rawWidth)));
    setWillCollapse(false);
    lastValidWidthRef.current = nextWidth;
    setPanelWidth(nextWidth);
  };

  const handleTogglePanelSide = () => {
    const next: PanelSide = panelSide === 'right' ? 'left' : 'right';
    setPanelSide(next);
    try {
      window.localStorage.setItem(PANEL_SIDE_STORAGE_KEY, next);
    } catch {
      // Игнорируем ошибку записи в localStorage
    }
  };

  const handleEdgePullStart = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    pullStartXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleEdgePullMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (pullStartXRef.current === null) return;
    const inwardDelta =
      panelSide === 'right' ? pullStartXRef.current - e.clientX : e.clientX - pullStartXRef.current;
    if (inwardDelta >= PULL_OPEN_THRESHOLD) {
      pullStartXRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setPanelOpen(true);
    }
  };

  const handleEdgePullEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (pullStartXRef.current !== null) {
      pullStartXRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const finishResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragActiveRef.current) return;
    dragActiveRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const shouldCollapse = willCollapse;
    setIsResizing(false);
    setWillCollapse(false);
    if (shouldCollapse) {
      setPanelWidth(lastValidWidthRef.current);
      setPanelOpen(false);
      persistPanelWidth(lastValidWidthRef.current);
    } else {
      persistPanelWidth(lastValidWidthRef.current);
    }
  };

  const handleResizeReset = () => {
    setPanelWidth(DEFAULT_PANEL_WIDTH);
    lastValidWidthRef.current = DEFAULT_PANEL_WIDTH;
    persistPanelWidth(DEFAULT_PANEL_WIDTH);
  };

  const handleLeave = async () => {
    connectGenRef.current += 1;
    await disconnectCurrentRoom();
    navigate(`/courses/${slug}`);
  };

  const handleSendChat = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !course || !user) return;
    wsRef.current.send(JSON.stringify({ course_id: course.id, lesson_id: lessonId, text: trimmed }));
    setMessages((prev) => [
      ...prev,
      {
        id: -Date.now(),
        lesson_id: lessonId,
        author_id: user.id,
        author_name: `${user.first_name} ${user.last_name}`.trim(),
        text: trimmed,
        created_at: new Date().toISOString(),
      },
    ]);
    setChatText('');
    window.setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
  };

  const toggleSelected = (uid: number) => {
    setSelectedIds((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  // Единый список участников по всем комнатам (для преподавателя) с наложением живого статуса текущей комнаты.
  const rosterMap = new Map<
    number,
    {
      user_id: number;
      name: string;
      group: string;
      online: boolean;
      handRaised: boolean;
      handRaisedAt: number;
      isLocal: boolean;
    }
  >();

  if (canTeach) {
    for (const bp of breakout.participants) {
      rosterMap.set(bp.user_id, {
        user_id: bp.user_id,
        name: `${bp.first_name} ${bp.last_name}`.trim() || `ID ${bp.user_id}`,
        group: bp.group,
        online: bp.online,
        handRaised: bp.hand_raised,
        handRaisedAt: 0,
        isLocal: bp.user_id === user?.id,
      });
    }
  }
  for (const p of participants) {
    const uid = Number(p.identity);
    if (!Number.isInteger(uid) || uid <= 0) continue;
    rosterMap.set(uid, {
      user_id: uid,
      name: p.name,
      group: currentGroup,
      online: true,
      handRaised: p.handRaised,
      handRaisedAt: p.handRaisedAt,
      isLocal: p.isLocal,
    });
  }

  const allRoster = Array.from(rosterMap.values());
  const selectableIds = (canTeach ? allRoster : [])
    .filter((p) => !p.isLocal)
    .map((p) => p.user_id);

  const raisedSelectableIds = (canTeach ? allRoster : [])
    .filter((p) => !p.isLocal && p.handRaised)
    .map((p) => p.user_id);

  const raisedCount = (canTeach ? allRoster : participants.map((p) => ({ handRaised: p.handRaised }))).filter(
    (p) => p.handRaised,
  ).length;

  const sortedParticipants = [...participants].sort((a, b) => {
    if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
    if (a.handRaised && b.handRaised) return a.handRaisedAt - b.handRaisedAt;
    return 0;
  });

  const groupNamesForOverview = Array.from(
    new Set(['main', currentGroup, ...breakout.groups, ...allRoster.map((p) => p.group)]),
  ).sort((a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b)));

  const toggleSelectAll = () => {
    if (selectedIds.length === selectableIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableIds);
    }
  };

  const selectRaisedHands = () => {
    setSelectedIds(raisedSelectableIds);
  };

  const handleReturnSingleToMain = async (uid: number) => {
    setMoving(true);
    try {
      await lessonsApi.breakoutMove(slug, lessonId, {
        user_ids: [uid],
        group: 'main',
        kick_from_previous: true,
      });
      notify('Участник возвращён в основную комнату');
      setSelectedIds((prev) => prev.filter((id) => id !== uid));
      await loadBreakoutState();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось вернуть участника', 'error');
    } finally {
      setMoving(false);
    }
  };

  const handleLowerAllHands = async () => {
    setMoving(true);
    try {
      await lessonsApi.breakoutLowerHands(slug, lessonId, currentGroup);
      notify('Руки в текущей комнате опущены');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось опустить руки', 'error');
    } finally {
      setMoving(false);
    }
  };

  const handleMoveSelected = async (groupOverride?: string) => {
    const grp = (groupOverride ?? targetGroup).trim().toLowerCase();
    if (!grp || selectedIds.length === 0) return;
    setMoving(true);
    try {
      await lessonsApi.breakoutMove(slug, lessonId, {
        user_ids: selectedIds,
        group: grp,
        kick_from_previous: true,
      });
      notify(grp === 'main' ? 'Участники возвращены в основную комнату' : `Участники перенесены в «${grp}»`);
      setSelectedIds([]);
      await loadBreakoutState();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось перенести участников', 'error');
    } finally {
      setMoving(false);
    }
  };

  const handleRecallAll = async () => {
    setMoving(true);
    try {
      await lessonsApi.breakoutRecallAll(slug, lessonId);
      notify('Все участники возвращены в основную комнату');
      setSelectedIds([]);
      await loadBreakoutState();
      if (currentGroup !== 'main') {
        await handleSwitchGroupTab('main');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось вернуть участников', 'error');
    } finally {
      setMoving(false);
    }
  };

  if (loadingMeta) {
    return (
      <div className="room-shell" style={{ display: 'grid', placeItems: 'center' }}>
        <p style={{ color: 'var(--room-muted)' }}>Подготавливаем урок...</p>
      </div>
    );
  }

  if (metaError || !course || !lesson) {
    return (
      <div className="lobby-page" style={{ background: 'var(--bg)' }}>
        <div style={{ maxWidth: 480, width: '100%' }}>
          <Link to={`/courses/${slug}`} className="back-link">
            <ArrowLeft size={15} />
            Назад к курсу
          </Link>
          <div className="alert alert-error">{metaError || 'Урок не найден'}</div>
        </div>
      </div>
    );
  }

  if (!joined) {
    const myName = user ? `${user.first_name} ${user.last_name}` : 'Вы';
    const myTone = pickTone(user?.id ?? 'me');
    return (
      <div className="room-shell">
        <header className="room-topbar">
          <div className="room-topbar-left">
            <Link to={`/courses/${slug}`} className="btn btn-ghost btn-sm" style={{ color: 'var(--room-muted)' }}>
              <ArrowLeft size={15} />
              {course.title}
            </Link>
          </div>
          <span className="badge badge-accent">{lessonStatusLabel(lesson.status)}</span>
        </header>

        <div className="lobby-page">
          <div className="lobby-card">
            <div className="lobby-preview">
              {wantCam && !previewMode ? (
                <video ref={lobbyVideoRef} autoPlay playsInline muted />
              ) : (
                <div className="stack-sm" style={{ alignItems: 'center' }}>
                  <div className="video-avatar" style={{ background: myTone.solid }}>
                    {initials(myName)}
                  </div>
                  <span style={{ fontSize: 13, color: 'var(--room-muted)' }}>
                    {previewMode ? 'Режим просмотра' : 'Камера выключена'}
                  </span>
                </div>
              )}

              {!previewMode && (
                <div className="lobby-controls">
                  <button
                    type="button"
                    className={`dock-btn circle ${wantMic ? 'active-on' : 'active-off'}`}
                    aria-label={wantMic ? 'Выключить микрофон' : 'Включить микрофон'}
                    title={wantMic ? 'Микрофон включён' : 'Микрофон выключен'}
                    onClick={() => setWantMic((v) => !v)}
                  >
                    {wantMic ? <Mic size={17} /> : <MicOff size={17} />}
                  </button>
                  <button
                    type="button"
                    className={`dock-btn circle ${wantCam ? 'active-on' : 'active-off'}`}
                    aria-label={wantCam ? 'Выключить камеру' : 'Включить камеру'}
                    title={wantCam ? 'Камера включена' : 'Камера выключена'}
                    onClick={() => setWantCam((v) => !v)}
                  >
                    {wantCam ? <Video size={17} /> : <VideoOff size={17} />}
                  </button>
                </div>
              )}
            </div>

            <div className="lobby-info">
              <div>
                <h1>{lesson.title}</h1>
                <p style={{ marginTop: 8, color: 'var(--room-muted)', fontSize: 14, lineHeight: 1.55 }}>
                  {lesson.description}
                </p>
              </div>

              <label className="lobby-mode">
                <input
                  type="checkbox"
                  checked={previewMode}
                  style={{ marginTop: 3 }}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPreviewMode(checked);
                    if (checked) {
                      setWantMic(false);
                      setWantCam(false);
                    }
                  }}
                />
                <div>
                  <div className="row" style={{ gap: 6 }}>
                    <Eye size={14} />
                    <strong>Войти как наблюдатель</strong>
                  </div>
                  <span>Только смотреть и слушать, без камеры и микрофона.</span>
                </div>
              </label>

              {lesson.status === 'scheduled' && (
                <div className="alert alert-info" style={{ fontSize: 13 }}>
                  Урок ещё не запущен. Перенос по breakout-группам станет доступен после нажатия «Начать».
                </div>
              )}

              <button type="button" className="btn btn-live btn-lg" onClick={() => void handleJoin()}>
                <Video size={17} />
                Присоединиться к уроку
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const tiles = buildTiles(roomRef.current, speakers);
  const allGroups = ['main', ...breakout.groups.filter((g) => g !== 'main')];
  const presetGroups = Array.from(new Set(['practice', 'qa', ...breakout.groups.filter((g) => g !== 'main')]));
  const nameByIdentity = new Map(participants.map((p) => [p.identity, p.name]));

  return (
    <div className="room-shell">
      <header className="room-topbar">
        <div className="room-topbar-left">
          <Link to={`/courses/${slug}`} className="btn btn-ghost btn-sm" style={{ color: 'var(--room-muted)' }}>
            <ArrowLeft size={15} />
            Курс
          </Link>
          <span className="room-title">{lesson.title}</span>
          {canTeach ? (
            <div className="room-group-tabs" aria-label="Комнаты урока">
              {allGroups.map((grp) => (
                <button
                  key={grp}
                  type="button"
                  className={`room-group-btn ${currentGroup === grp ? 'active' : ''}`}
                  onClick={() => void handleSwitchGroupTab(grp)}
                >
                  {grp === 'main' ? 'Основная' : grp}
                </button>
              ))}
            </div>
          ) : (
            <span className="badge badge-accent">
              {currentGroup === 'main' ? 'Основная комната' : `Группа: ${currentGroup}`}
            </span>
          )}
        </div>

        <div className="room-topbar-right">
          <span className={connected ? 'badge badge-live' : 'badge badge-neutral'}>
            <span className={`live-dot ${connected ? 'pulse' : ''}`} />
            {connecting ? 'Подключение...' : connected ? 'В эфире' : 'Отключено'}
          </span>
          <span className="badge badge-neutral tabular">
            <Users size={13} />
            {participants.length}
          </span>
        </div>
      </header>

      <div
        ref={roomBodyRef}
        className={`room-body side-${panelSide} ${panelOpen ? '' : 'panel-closed'} ${isResizing ? 'is-resizing' : ''} ${willCollapse ? 'is-closing' : ''}`}
        style={{ '--room-side-width': `${panelWidth}px` } as CSSProperties}
      >
        <div className="room-stage">
          {!panelOpen && (
            <button
              type="button"
              className={`room-edge-pull side-${panelSide}`}
              aria-label="Открыть боковую панель"
              title="Потяните к центру или нажмите, чтобы открыть панель"
              onClick={() => setPanelOpen(true)}
              onPointerDown={handleEdgePullStart}
              onPointerMove={handleEdgePullMove}
              onPointerUp={handleEdgePullEnd}
              onPointerCancel={handleEdgePullEnd}
            >
              {panelSide === 'right' ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
            </button>
          )}
          {roomNotice && <div className="room-notice">{roomNotice}</div>}

          <div className={gridClass(tiles.length)}>
            {tiles.map((tile) => (
              <VideoTile key={tile.key} tile={tile} />
            ))}
          </div>

          <div hidden>
            {remoteAudios.map((item) => (
              <RemoteAudioTrack key={item.sid} track={item.track} />
            ))}
          </div>

          <div className="room-dock" role="toolbar" aria-label="Управление звонком">
            <button
              type="button"
              className={`dock-btn circle ${micEnabled ? 'active-on' : 'active-off'}`}
              onClick={() => void handleToggleMic()}
              disabled={!connected}
              title={micEnabled ? 'Выключить микрофон' : 'Включить микрофон'}
              aria-label={micEnabled ? 'Выключить микрофон' : 'Включить микрофон'}
            >
              {micEnabled ? <Mic size={18} /> : <MicOff size={18} />}
            </button>
            <button
              type="button"
              className={`dock-btn circle ${camEnabled ? 'active-on' : 'active-off'}`}
              onClick={() => void handleToggleCam()}
              disabled={!connected}
              title={camEnabled ? 'Выключить камеру' : 'Включить камеру'}
              aria-label={camEnabled ? 'Выключить камеру' : 'Включить камеру'}
            >
              {camEnabled ? <Video size={18} /> : <VideoOff size={18} />}
            </button>
            <button
              type="button"
              className={`dock-btn circle ${screenEnabled ? 'active-on' : ''}`}
              onClick={() => void handleToggleScreen()}
              disabled={!connected}
              title={screenEnabled ? 'Остановить показ экрана' : 'Показать экран'}
              aria-label={screenEnabled ? 'Остановить показ экрана' : 'Показать экран'}
            >
              {screenEnabled ? <MonitorOff size={18} /> : <Monitor size={18} />}
            </button>
            <button
              type="button"
              className={`dock-btn circle ${handRaised ? 'active-hand' : ''}`}
              onClick={() => void handleToggleHand()}
              disabled={!connected || handBusy}
              title={handRaised ? 'Опустить руку' : 'Поднять руку'}
              aria-label={handRaised ? 'Опустить руку' : 'Поднять руку'}
            >
              <Hand size={18} />
            </button>
            <span className="dock-sep" />
            <button
              type="button"
              className="dock-btn circle"
              onClick={() => setPanelOpen((prev) => !prev)}
              title={panelOpen ? 'Скрыть панель' : 'Показать панель'}
              aria-label={panelOpen ? 'Скрыть панель' : 'Показать панель'}
            >
              {panelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
            </button>
            <button type="button" className="dock-btn leave" onClick={() => void handleLeave()}>
              <PhoneOff size={16} />
              Выйти
            </button>
          </div>
        </div>

        {panelOpen && (
          <aside className="room-side">
            <div
              className="room-resize-handle"
              role="separator"
              aria-orientation="vertical"
              aria-label="Изменить ширину или скрыть панель"
              title="Потяните, чтобы изменить ширину; сильный сдвиг к краю скроет панель. Двойной клик сбросит ширину."
              onPointerDown={handleResizeStart}
              onPointerMove={handleResizeMove}
              onPointerUp={finishResize}
              onPointerCancel={finishResize}
              onDoubleClick={handleResizeReset}
            />
            <div className="room-side-head">
              <div className="room-side-tabs">
                <button
                  type="button"
                  className={`room-side-tab ${sideTab === 'chat' ? 'active' : ''}`}
                  onClick={() => setSideTab('chat')}
                >
                  <span className="row" style={{ justifyContent: 'center', gap: 6 }}>
                    <MessageSquare size={14} />
                    Чат
                  </span>
                </button>
                <button
                  type="button"
                  className={`room-side-tab ${sideTab === 'groups' ? 'active' : ''}`}
                  onClick={() => {
                    setSideTab('groups');
                    void loadBreakoutState();
                  }}
                >
                  <span className="row" style={{ justifyContent: 'center', gap: 6 }}>
                    <Users size={14} />
                    Группы ({canTeach ? allRoster.length : participants.length})
                    {raisedCount > 0 && (
                      <span className="hand-count-pill" title="Участники с поднятой рукой">
                        <Hand size={11} />
                        {raisedCount}
                      </span>
                    )}
                  </span>
                </button>
              </div>
              <button
                type="button"
                className="room-side-dock-toggle"
                onClick={handleTogglePanelSide}
                title={panelSide === 'right' ? 'Перенести панель влево' : 'Перенести панель вправо'}
                aria-label={panelSide === 'right' ? 'Перенести панель влево' : 'Перенести панель вправо'}
              >
                {panelSide === 'right' ? <PanelLeft size={15} /> : <PanelRight size={15} />}
              </button>
            </div>

            {sideTab === 'chat' ? (
              <>
                <div className="room-side-body">
                  <div className="ws-status">
                    <span
                      className="live-dot"
                      style={{ color: wsOpen ? '#4dae8c' : '#eab05c' }}
                    />
                    {wsOpen ? 'Связь активна (чат и автоперенос работают)' : 'Переподключаемся к каналу...'}
                  </div>

                  {messages.length === 0 ? (
                    <p style={{ fontSize: 13, color: 'var(--room-muted)' }}>
                      Сообщений пока нет.
                    </p>
                  ) : (
                    messages.map((msg) => {
                      const mine = msg.author_id === user?.id;
                      const author = mine
                        ? 'Вы'
                        : msg.author_name ||
                          nameByIdentity.get(String(msg.author_id)) ||
                          `Участник #${msg.author_id}`;
                      return (
                        <div key={msg.id} className={`chat-msg ${mine ? 'mine' : ''}`}>
                          <div className="chat-msg-meta">
                            <strong>{author}</strong>
                            <span>{formatTime(msg.created_at)}</span>
                          </div>
                          <div className="chat-msg-text">{msg.text}</div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatBottomRef} />
                </div>

                <form className="room-chat-composer" onSubmit={handleSendChat}>
                  <input
                    className="input"
                    type="text"
                    maxLength={500}
                    placeholder="Написать в чат..."
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-icon"
                    style={{ height: 38, width: 38 }}
                    disabled={!wsOpen || !chatText.trim()}
                    aria-label="Отправить"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </>
            ) : (
              <div className="room-side-body">
                <div className="ws-status">
                  <span
                    className="live-dot"
                    style={{ color: wsOpen ? '#4dae8c' : '#eab05c' }}
                  />
                  {wsOpen ? 'Канал переноса подключён' : 'Нет связи с каналом переноса'}
                </div>

                {canTeach && (
                  <div className="breakout-box">
                    <div className="row-between">
                      <strong style={{ fontSize: 13 }}>Перенос участников</strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--room-muted)' }}
                        onClick={() => void loadBreakoutState()}
                        title="Обновить состояние групп"
                      >
                        <RefreshCw size={13} />
                      </button>
                    </div>

                    <div className="chip-row">
                      {presetGroups.map((g) => (
                        <button
                          key={g}
                          type="button"
                          className={`chip ${targetGroup === g ? 'active' : ''}`}
                          onClick={() => setTargetGroup(g)}
                        >
                          {g}
                        </button>
                      ))}
                    </div>

                    <input
                      id="breakout-group"
                      className="input mono"
                      type="text"
                      value={targetGroup}
                      onChange={(e) => setTargetGroup(e.target.value)}
                      placeholder="Имя группы (латиница)"
                    />

                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={moving || selectedIds.length === 0 || lesson.status !== 'running'}
                        onClick={() => void handleMoveSelected()}
                      >
                        Перенести ({selectedIds.length})
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ background: 'var(--room-elevated)', borderColor: 'var(--room-border)', color: 'var(--room-ink)' }}
                        disabled={moving || selectedIds.length === 0 || lesson.status !== 'running'}
                        onClick={() => void handleMoveSelected('main')}
                      >
                        В основную
                      </button>
                    </div>

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ background: 'transparent', borderColor: 'var(--room-border)', color: 'var(--room-muted)' }}
                      disabled={moving || lesson.status !== 'running'}
                      onClick={() => void handleRecallAll()}
                    >
                      <RotateCcw size={13} />
                      Вернуть всех в основную
                    </button>

                    {lesson.status !== 'running' && (
                      <span style={{ fontSize: 12, color: 'var(--room-muted)' }}>
                        Сначала запустите урок, чтобы переносить учеников.
                      </span>
                    )}
                  </div>
                )}

                <div className="stack-sm">
                  <div className="row-between">
                    <span style={{ fontSize: 12.5, color: 'var(--room-muted)' }}>
                      {canTeach ? 'Все комнаты урока' : 'В комнате сейчас'}
                    </span>
                    {canTeach && (
                      <div className="row" style={{ gap: 4 }}>
                        {raisedSelectableIds.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: '#f5d293', padding: '0 6px', height: 24 }}
                            onClick={selectRaisedHands}
                          >
                            С рукой ({raisedSelectableIds.length})
                          </button>
                        )}
                        {raisedCount > 0 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--room-muted)', padding: '0 6px', height: 24 }}
                            disabled={moving}
                            onClick={() => void handleLowerAllHands()}
                          >
                            Опустить
                          </button>
                        )}
                        {selectableIds.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--accent)', padding: '0 6px', height: 24 }}
                            onClick={toggleSelectAll}
                          >
                            {selectedIds.length === selectableIds.length ? 'Снять' : 'Все'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {canTeach
                    ? groupNamesForOverview.map((grp) => {
                        const membersInGroup = allRoster
                          .filter((m) => m.group === grp)
                          .sort((a, b) => {
                            if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
                            if (a.online !== b.online) return a.online ? -1 : 1;
                            return a.name.localeCompare(b.name);
                          });
                        if (membersInGroup.length === 0 && grp !== 'main' && grp !== currentGroup) {
                          return null;
                        }
                        return (
                          <div key={grp} className="group-bucket">
                            <div className="group-bucket-head">
                              <span>
                                <strong>{grp === 'main' ? 'Основная' : grp}</strong> ({membersInGroup.length})
                                {grp === currentGroup ? ' · вы здесь' : ''}
                              </span>
                            </div>
                            {membersInGroup.length === 0 ? (
                              <span style={{ fontSize: 12, color: 'var(--room-muted)', padding: '2px 4px' }}>
                                Пусто
                              </span>
                            ) : (
                              membersInGroup.map((m) => {
                                const pTone = pickTone(String(m.user_id));
                                const selectable = !m.isLocal;
                                return (
                                  <div
                                    key={m.user_id}
                                    className={`participant-check ${m.handRaised ? 'hand-raised' : ''}`}
                                  >
                                    <label>
                                      {selectable && (
                                        <input
                                          type="checkbox"
                                          checked={selectedIds.includes(m.user_id)}
                                          onChange={() => toggleSelected(m.user_id)}
                                        />
                                      )}
                                      <div className="avatar avatar-sm" style={{ background: pTone.solid, color: '#fff' }}>
                                        {initials(m.name)}
                                      </div>
                                      <span
                                        style={{
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          whiteSpace: 'nowrap',
                                          opacity: m.online ? 1 : 0.65,
                                        }}
                                      >
                                        {m.name}
                                        {m.isLocal ? ' (вы)' : ''}
                                      </span>
                                    </label>
                                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                                      <span
                                        className={`online-dot ${m.online ? 'on' : 'off'}`}
                                        title={m.online ? 'В сети' : 'Ожидает подключения'}
                                      />
                                      {m.handRaised && (
                                        <span className="hand-count-pill" title="Рука поднята">
                                          <Hand size={11} />
                                        </span>
                                      )}
                                      {grp !== 'main' && !m.isLocal && lesson.status === 'running' && (
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-icon"
                                          style={{ width: 24, height: 24, color: 'var(--room-muted)' }}
                                          title="Вернуть в основную комнату"
                                          aria-label="Вернуть в основную комнату"
                                          disabled={moving}
                                          onClick={() => void handleReturnSingleToMain(m.user_id)}
                                        >
                                          <RotateCcw size={12} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        );
                      })
                    : sortedParticipants.map((p) => {
                        const pTone = pickTone(p.identity);
                        return (
                          <div
                            key={p.identity}
                            className={`participant-check ${p.handRaised ? 'hand-raised' : ''}`}
                          >
                            <label>
                              <div className="avatar avatar-sm" style={{ background: pTone.solid, color: '#fff' }}>
                                {initials(p.name)}
                              </div>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {p.name}
                                {p.isLocal ? ' (вы)' : ''}
                              </span>
                            </label>
                            {p.handRaised && (
                              <span className="hand-count-pill" title="Рука поднята">
                                <Hand size={11} />
                              </span>
                            )}
                          </div>
                        );
                      })}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
