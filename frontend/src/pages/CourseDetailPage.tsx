import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Copy,
  FileVideo,
  History,
  Link2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Radio,
  Square,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { ApiError } from '../api/client';
import { coursesApi, lessonsApi, usersApi } from '../api/endpoints';
import { CourseChatTab } from '../components/CourseChatTab';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  CourseInviteRead,
  CourseMembershipListItem,
  CourseRead,
  CourseTeacherListItem,
  LessonListItem,
  LessonLogListItem,
  UserListItem,
} from '../types/api';
import {
  formatDateTime,
  formatDuration,
  formatShortDateParts,
  initials,
  lessonStatusBadge,
  lessonStatusLabel,
  pickTone,
  toLocalInputValue,
} from '../utils/format';

type CourseTab = 'lessons' | 'chat' | 'members' | 'teachers' | 'invite';

export function CourseDetailPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<CourseTab>('lessons');
  const [course, setCourse] = useState<CourseRead | null>(null);
  const [lessons, setLessons] = useState<LessonListItem[]>([]);
  const [members, setMembers] = useState<CourseMembershipListItem[]>([]);
  const [teachers, setTeachers] = useState<CourseTeacherListItem[]>([]);
  const [invite, setInvite] = useState<CourseInviteRead | null>(null);
  const [allUsers, setAllUsers] = useState<UserListItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editCourseOpen, setEditCourseOpen] = useState(false);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseActive, setCourseActive] = useState(true);

  const [lessonModalOpen, setLessonModalOpen] = useState(false);
  const [editingLessonId, setEditingLessonId] = useState<number | null>(null);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonDesc, setLessonDesc] = useState('');
  const [lessonMax, setLessonMax] = useState('30');
  const [lessonScheduled, setLessonScheduled] = useState(toLocalInputValue());

  const [logsLesson, setLogsLesson] = useState<LessonListItem | null>(null);
  const [logs, setLogs] = useState<LessonLogListItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const [teacherIdInput, setTeacherIdInput] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState('');
  const [inviteExpires, setInviteExpires] = useState('');

  const isAdmin = user?.role === 'admin';
  const isCreator = Boolean(course && user && course.created_by_user_id === user.id);
  const canManageCourse = isAdmin || isCreator;
  const canTeach = isAdmin || isCreator || user?.role === 'teacher';

  const usersById = useMemo(() => {
    const map = new Map<number, UserListItem>();
    for (const u of allUsers) map.set(u.id, u);
    return map;
  }, [allUsers]);

  const userName = (userId: number) => {
    if (userId === user?.id) return `${user.first_name} ${user.last_name}`;
    const known = usersById.get(userId);
    if (known) return `${known.first_name} ${known.last_name}`;
    return `Пользователь #${userId}`;
  };

  const userSub = (userId: number) => {
    if (userId === user?.id) return user.email;
    const known = usersById.get(userId);
    return known ? known.email : `ID ${userId}`;
  };

  const loadCore = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [c, ls, ms] = await Promise.all([
        coursesApi.get(slug),
        lessonsApi.list(slug, 100, 0),
        coursesApi.members(slug),
      ]);
      setCourse(c);
      setLessons(ls);
      setMembers(ms);

      if (user?.role === 'admin') {
        try {
          setAllUsers(await usersApi.list(100, 0));
        } catch {
          // Необязательное обогащение имён
        }
      }

      if (user?.role === 'admin' || c.created_by_user_id === user?.id) {
        const ts = await coursesApi.teachers(slug);
        setTeachers(ts);
        try {
          setInvite(await coursesApi.getInvite(slug));
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            setInvite(null);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить курс');
    } finally {
      setLoading(false);
    }
  }, [slug, user?.id, user?.role]);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  const openEditCourse = () => {
    if (!course) return;
    setCourseTitle(course.title);
    setCourseDesc(course.description);
    setCourseActive(course.is_active);
    setEditCourseOpen(true);
  };

  const handleSaveCourse = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const updated = await coursesApi.update(slug, {
        title: courseTitle.trim(),
        description: courseDesc.trim(),
        is_active: courseActive,
      });
      notify('Курс обновлён');
      setEditCourseOpen(false);
      if (updated.slug !== slug) {
        navigate(`/courses/${updated.slug}`, { replace: true });
      } else {
        setCourse(updated);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка обновления курса', 'error');
    }
  };

  const handleDeleteCourse = async () => {
    if (!course || !window.confirm(`Удалить курс «${course.title}» со всеми уроками?`)) return;
    try {
      await coursesApi.remove(slug);
      notify('Курс удалён');
      navigate('/courses');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось удалить курс', 'error');
    }
  };

  const openCreateLesson = () => {
    setEditingLessonId(null);
    setLessonTitle('');
    setLessonDesc('');
    setLessonMax('30');
    setLessonScheduled(toLocalInputValue());
    setLessonModalOpen(true);
  };

  const openEditLesson = async (item: LessonListItem) => {
    try {
      const full = await lessonsApi.get(slug, item.id);
      setEditingLessonId(full.id);
      setLessonTitle(full.title);
      setLessonDesc(full.description);
      setLessonMax(String(full.max_participants));
      setLessonScheduled(toLocalInputValue(full.scheduled_at));
      setLessonModalOpen(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось загрузить урок', 'error');
    }
  };

  const handleSaveLesson = async (e: FormEvent) => {
    e.preventDefault();
    const iso = new Date(lessonScheduled).toISOString();
    try {
      if (editingLessonId === null) {
        await lessonsApi.create(slug, {
          title: lessonTitle.trim(),
          description: lessonDesc.trim(),
          max_participants: Number(lessonMax),
          scheduled_at: iso,
        });
        notify('Урок создан');
      } else {
        await lessonsApi.update(slug, editingLessonId, {
          title: lessonTitle.trim(),
          description: lessonDesc.trim(),
          max_participants: Number(lessonMax),
          scheduled_at: iso,
        });
        notify('Урок обновлён');
      }
      setLessonModalOpen(false);
      setLessons(await lessonsApi.list(slug, 100, 0));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось сохранить урок', 'error');
    }
  };

  const handleStartLesson = async (lessonId: number) => {
    try {
      await lessonsApi.start(slug, lessonId);
      notify('Урок начат');
      setLessons(await lessonsApi.list(slug, 100, 0));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось начать урок', 'error');
    }
  };

  const handleEndLesson = async (lessonId: number) => {
    if (!window.confirm('Завершить урок? Все участники будут возвращены из breakout-групп.')) return;
    try {
      await lessonsApi.end(slug, lessonId);
      notify('Урок завершён');
      setLessons(await lessonsApi.list(slug, 100, 0));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось завершить урок', 'error');
    }
  };

  const handleDeleteLesson = async (lessonId: number) => {
    if (!window.confirm('Удалить урок и его логи посещений?')) return;
    try {
      await lessonsApi.remove(slug, lessonId);
      notify('Урок удалён');
      setLessons(await lessonsApi.list(slug, 100, 0));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось удалить урок', 'error');
    }
  };

  const openLogs = async (lesson: LessonListItem) => {
    setLogsLesson(lesson);
    setLogsLoading(true);
    try {
      setLogs(await lessonsApi.logs(slug, lesson.id));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось загрузить логи', 'error');
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  };

  const openRecording = async (lessonId: number) => {
    try {
      const rec = await lessonsApi.recording(slug, lessonId);
      window.open(rec.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Запись не найдена', 'error');
    }
  };

  const handleRemoveMember = async (userId: number) => {
    if (!window.confirm(`Исключить участника #${userId} из курса?`)) return;
    try {
      await coursesApi.removeMembers(slug, [userId]);
      notify('Участник исключён');
      setMembers(await coursesApi.members(slug));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось исключить участника', 'error');
    }
  };

  const handleAddTeacher = async (e: FormEvent) => {
    e.preventDefault();
    const uid = Number(teacherIdInput);
    if (!uid) return;
    try {
      await coursesApi.addTeachers(slug, [uid]);
      notify('Преподаватель добавлен');
      setTeacherIdInput('');
      setTeachers(await coursesApi.teachers(slug));
      setMembers(await coursesApi.members(slug));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось добавить преподавателя', 'error');
    }
  };

  const handleRemoveTeacher = async (userId: number) => {
    try {
      await coursesApi.removeTeachers(slug, [userId]);
      notify('Преподаватель удалён из курса');
      setTeachers(await coursesApi.teachers(slug));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось удалить преподавателя', 'error');
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await coursesApi.createInvite(slug, {
        max_uses: inviteMaxUses ? Number(inviteMaxUses) : null,
        expires_at: inviteExpires ? new Date(inviteExpires).toISOString() : null,
      });
      setInvite(created);
      setInviteMaxUses('');
      setInviteExpires('');
      notify('Приглашение создано');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось создать приглашение', 'error');
    }
  };

  const handleToggleInvite = async () => {
    if (!invite) return;
    try {
      await coursesApi.updateInvite(slug, { is_active: !invite.is_active });
      setInvite(await coursesApi.getInvite(slug));
      notify(invite.is_active ? 'Ссылка отключена' : 'Ссылка включена');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось обновить ссылку', 'error');
    }
  };

  const handleDeleteInvite = async () => {
    if (!window.confirm('Удалить приглашение курса?')) return;
    try {
      await coursesApi.deleteInvite(slug);
      setInvite(null);
      notify('Ссылка удалена');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось удалить ссылку', 'error');
    }
  };

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify('Скопировано');
    } catch {
      notify('Не удалось скопировать', 'error');
    }
  };

  if (loading) {
    return (
      <div className="panel empty-state">
        <p>Загружаем курс...</p>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div>
        <Link to="/courses" className="back-link">
          <ArrowLeft size={15} />
          К списку курсов
        </Link>
        <div className="alert alert-error">{error || 'Курс не найден'}</div>
      </div>
    );
  }

  const tone = pickTone(course.slug);
  const runningLesson = lessons.find((l) => l.status === 'running');
  const eligibleTeachers = allUsers.filter(
    (u) => (u.role === 'teacher' || u.role === 'admin') && !teachers.some((t) => t.user_id === u.id),
  );

  return (
    <div>
      <Link to="/courses" className="back-link">
        <ArrowLeft size={15} />
        К списку курсов
      </Link>

      <div className="course-hero">
        <div className="course-hero-left">
          <div className="avatar avatar-lg" style={{ background: tone.solid, color: '#fff' }}>
            {initials(course.title)}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="row">
              <h1 className="page-title">{course.title}</h1>
              <span className={course.is_active ? 'badge badge-live' : 'badge badge-neutral'}>
                {course.is_active ? 'Активен' : 'Архив'}
              </span>
            </div>
            <p className="page-subtitle">{course.description}</p>
            <div className="row" style={{ marginTop: 10, fontSize: 12.5, color: 'var(--ink-subtle)' }}>
              <code className="mono">{course.slug}</code>
              <span>Участников: {members.length}</span>
              <span>Уроков: {lessons.length}</span>
            </div>
          </div>
        </div>

        <div className="row">
          {canManageCourse && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={openEditCourse}>
              <Pencil size={14} />
              Настройки
            </button>
          )}
          {isAdmin && (
            <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => void handleDeleteCourse()}>
              <Trash2 size={14} />
              Удалить
            </button>
          )}
        </div>
      </div>

      {runningLesson && (
        <div className="live-banner">
          <div className="live-banner-info">
            <Radio size={20} color="var(--live)" />
            <div>
              <strong>Идёт занятие: {runningLesson.title}</strong>
              <span>Начался {formatDateTime(runningLesson.started_at)}</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-live"
            onClick={() => navigate(`/courses/${slug}/lessons/${runningLesson.id}/room`)}
          >
            <Video size={16} />
            Войти в эфир
          </button>
        </div>
      )}

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'lessons'} className={`tab ${tab === 'lessons' ? 'active' : ''}`} onClick={() => setTab('lessons')}>
          <Calendar size={14} />
          Уроки ({lessons.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'chat'} className={`tab ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          <MessageSquare size={14} />
          Чат
        </button>
        <button type="button" role="tab" aria-selected={tab === 'members'} className={`tab ${tab === 'members' ? 'active' : ''}`} onClick={() => setTab('members')}>
          <Users size={14} />
          Участники ({members.length})
        </button>
        {canManageCourse && (
          <>
            <button type="button" role="tab" aria-selected={tab === 'teachers'} className={`tab ${tab === 'teachers' ? 'active' : ''}`} onClick={() => setTab('teachers')}>
              Преподаватели ({teachers.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'invite'} className={`tab ${tab === 'invite' ? 'active' : ''}`} onClick={() => setTab('invite')}>
              <Link2 size={14} />
              Приглашение
            </button>
          </>
        )}
      </div>

      {tab === 'lessons' && (
        <div className="stack">
          {canTeach && (
            <div className="row-between">
              <span style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
                Расписание и управление видеоуроками
              </span>
              <button type="button" className="btn btn-primary" onClick={openCreateLesson}>
                <Plus size={16} />
                Создать урок
              </button>
            </div>
          )}

          {lessons.length === 0 ? (
            <div className="panel empty-state">
              <div className="empty-icon">
                <Video size={22} />
              </div>
              <h3>Уроков пока нет</h3>
              <p>
                {canTeach
                  ? 'Запланируйте первое занятие, чтобы запускать видеокомнаты и собирать посещаемость.'
                  : 'Преподаватель ещё не добавил занятия в этот курс.'}
              </p>
              {canTeach && (
                <button type="button" className="btn btn-primary" onClick={openCreateLesson}>
                  Создать урок
                </button>
              )}
            </div>
          ) : (
            <div className="lesson-list">
              {lessons.map((lesson) => {
                const dateParts = formatShortDateParts(lesson.scheduled_at);
                return (
                  <div
                    key={lesson.id}
                    className={`lesson-card ${lesson.status === 'running' ? 'is-running' : ''}`}
                  >
                    <div className="lesson-date-box">
                      <span className="day">{dateParts.day}</span>
                      <span className="month">{dateParts.month}</span>
                      <span className="time">{dateParts.time}</span>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div className="row">
                        <span className="lesson-title">{lesson.title}</span>
                        <span className={lessonStatusBadge(lesson.status)}>
                          {lesson.status === 'running' && <span className="live-dot pulse" />}
                          {lessonStatusLabel(lesson.status)}
                        </span>
                      </div>
                      <div className="lesson-meta">
                        {lesson.started_at && <span>Начат: {formatDateTime(lesson.started_at)}</span>}
                        {lesson.ended_at && <span>Завершён: {formatDateTime(lesson.ended_at)}</span>}
                        {!lesson.started_at && <span>Запланирован: {formatDateTime(lesson.scheduled_at)}</span>}
                      </div>
                    </div>

                    <div className="row lesson-actions" style={{ justifyContent: 'flex-end' }}>
                      {lesson.status !== 'ended' && (
                        <button
                          type="button"
                          className={lesson.status === 'running' ? 'btn btn-live btn-sm' : 'btn btn-primary btn-sm'}
                          onClick={() => navigate(`/courses/${slug}/lessons/${lesson.id}/room`)}
                        >
                          <Video size={14} />
                          {lesson.status === 'running' ? 'Войти в эфир' : 'Комната'}
                        </button>
                      )}
                      {canTeach && lesson.status === 'scheduled' && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleStartLesson(lesson.id)}>
                          <Play size={14} />
                          Начать
                        </button>
                      )}
                      {canTeach && lesson.status === 'running' && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleEndLesson(lesson.id)}>
                          <Square size={14} />
                          Завершить
                        </button>
                      )}
                      {canTeach && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openLogs(lesson)}>
                          <History size={14} />
                          Логи
                        </button>
                      )}
                      {lesson.status === 'ended' && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openRecording(lesson.id)}>
                          <FileVideo size={14} />
                          Запись
                        </button>
                      )}
                      {canTeach && (
                        <button type="button" className="btn btn-ghost btn-icon" aria-label="Изменить урок" onClick={() => void openEditLesson(lesson)}>
                          <Pencil size={14} />
                        </button>
                      )}
                      {isAdmin && (
                        <button type="button" className="btn btn-danger-ghost btn-icon" aria-label="Удалить урок" onClick={() => void handleDeleteLesson(lesson.id)}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'chat' && (
        <CourseChatTab courseId={course.id} courseSlug={course.slug} usersById={usersById} />
      )}

      {tab === 'members' && (
        <div className="panel" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Участник</th>
                  <th>Вступил</th>
                  <th>Статус</th>
                  {canManageCourse && <th />}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const name = userName(m.user_id);
                  const mTone = pickTone(m.user_id);
                  return (
                    <tr key={m.id}>
                      <td>
                        <div className="person-cell">
                          <div className="avatar avatar-sm" style={{ background: mTone.solid, color: '#fff' }}>
                            {initials(name)}
                          </div>
                          <div>
                            <strong>
                              {name}
                              {m.user_id === user?.id ? ' (вы)' : ''}
                            </strong>
                            <span>{userSub(m.user_id)}</span>
                          </div>
                        </div>
                      </td>
                      <td className="tabular" style={{ color: 'var(--ink-muted)' }}>
                        {formatDateTime(m.joined_at)}
                      </td>
                      <td>
                        <span className={m.is_active ? 'badge badge-live' : 'badge badge-neutral'}>
                          {m.is_active ? 'Активен' : 'Отключён'}
                        </span>
                      </td>
                      {canManageCourse && (
                        <td style={{ textAlign: 'right' }}>
                          {m.user_id === course.created_by_user_id ? (
                            <span className="badge badge-accent">Создатель</span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-sm"
                              onClick={() => void handleRemoveMember(m.user_id)}
                            >
                              Исключить
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'teachers' && canManageCourse && (
        <div className="stack">
          <div className="panel panel-pad">
            <form className="row" onSubmit={handleAddTeacher} style={{ alignItems: 'flex-end' }}>
              <div className="field" style={{ flex: 1, minWidth: 220 }}>
                <label htmlFor="teacher-user-id">
                  {eligibleTeachers.length > 0 ? 'Выберите преподавателя' : 'ID пользователя (роль teacher или admin)'}
                </label>
                {eligibleTeachers.length > 0 ? (
                  <select
                    id="teacher-user-id"
                    className="select"
                    value={teacherIdInput}
                    onChange={(e) => setTeacherIdInput(e.target.value)}
                    required
                  >
                    <option value="">Выберите пользователя</option>
                    {eligibleTeachers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.first_name} {u.last_name} ({u.email}) — ID {u.id}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="teacher-user-id"
                    className="input"
                    type="number"
                    min={1}
                    required
                    value={teacherIdInput}
                    onChange={(e) => setTeacherIdInput(e.target.value)}
                    placeholder="Например, 2"
                  />
                )}
              </div>
              <button type="submit" className="btn btn-primary">
                Добавить преподавателя
              </button>
            </form>
          </div>

          <div className="panel" style={{ overflow: 'hidden' }}>
            {teachers.length === 0 ? (
              <div className="empty-state">
                <p>Дополнительные преподаватели пока не назначены.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Преподаватель</th>
                      <th>Добавлен</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {teachers.map((t) => {
                      const name = userName(t.user_id);
                      const tTone = pickTone(t.user_id);
                      return (
                        <tr key={t.id}>
                          <td>
                            <div className="person-cell">
                              <div className="avatar avatar-sm" style={{ background: tTone.solid, color: '#fff' }}>
                                {initials(name)}
                              </div>
                              <div>
                                <strong>{name}</strong>
                                <span>{userSub(t.user_id)}</span>
                              </div>
                            </div>
                          </td>
                          <td className="tabular" style={{ color: 'var(--ink-muted)' }}>
                            {formatDateTime(t.created_at)}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-sm"
                              onClick={() => void handleRemoveTeacher(t.user_id)}
                            >
                              Убрать
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'invite' && canManageCourse && (
        <div className="panel panel-pad" style={{ maxWidth: 620 }}>
          {invite ? (
            <div className="stack">
              <div className="row-between">
                <strong>Код приглашения в курс</strong>
                <span className={invite.is_active ? 'badge badge-live' : 'badge badge-neutral'}>
                  {invite.is_active ? 'Активен' : 'Отключён'}
                </span>
              </div>
              <div className="token-box">
                <code>{invite.token}</code>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyText(invite.token)}>
                  <Copy size={14} />
                  Копировать
                </button>
              </div>
              <div className="row tabular" style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
                <span>Использований: {invite.used_count} / {invite.max_uses ?? '∞'}</span>
                <span>Истекает: {formatDateTime(invite.expires_at)}</span>
              </div>
              <div className="row">
                <button type="button" className="btn btn-secondary" onClick={() => void handleToggleInvite()}>
                  {invite.is_active ? 'Отключить ссылку' : 'Включить ссылку'}
                </button>
                <button type="button" className="btn btn-danger-ghost" onClick={() => void handleDeleteInvite()}>
                  Удалить ссылку
                </button>
              </div>
            </div>
          ) : (
            <form className="stack" onSubmit={handleCreateInvite}>
              <div>
                <strong>Приглашение ещё не создано</strong>
                <p style={{ fontSize: 13.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                  Создайте код, чтобы ученики могли самостоятельно вступить в курс.
                </p>
              </div>
              <div className="two-col">
                <div className="field">
                  <label htmlFor="ci-max">Макс. использований</label>
                  <input
                    id="ci-max"
                    className="input"
                    type="number"
                    min={1}
                    value={inviteMaxUses}
                    onChange={(e) => setInviteMaxUses(e.target.value)}
                    placeholder="Без лимита"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ci-exp">Действует до</label>
                  <input
                    id="ci-exp"
                    className="input"
                    type="datetime-local"
                    value={inviteExpires}
                    onChange={(e) => setInviteExpires(e.target.value)}
                  />
                </div>
              </div>
              <div className="row">
                <button type="submit" className="btn btn-primary">
                  Создать приглашение
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {editCourseOpen && (
        <Modal
          title="Настройки курса"
          onClose={() => setEditCourseOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setEditCourseOpen(false)}>
                Отмена
              </button>
              <button type="submit" form="edit-course-form" className="btn btn-primary">
                Сохранить
              </button>
            </>
          }
        >
          <form id="edit-course-form" className="stack-sm" onSubmit={handleSaveCourse}>
            <div className="field">
              <label htmlFor="ec-title">Название</label>
              <input
                id="ec-title"
                className="input"
                type="text"
                required
                maxLength={60}
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ec-desc">Описание</label>
              <textarea
                id="ec-desc"
                className="textarea"
                required
                minLength={10}
                maxLength={300}
                value={courseDesc}
                onChange={(e) => setCourseDesc(e.target.value)}
              />
            </div>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={courseActive} onChange={(e) => setCourseActive(e.target.checked)} />
              <span>Курс активен</span>
            </label>
          </form>
        </Modal>
      )}

      {lessonModalOpen && (
        <Modal
          title={editingLessonId === null ? 'Новый урок' : 'Редактирование урока'}
          onClose={() => setLessonModalOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setLessonModalOpen(false)}>
                Отмена
              </button>
              <button type="submit" form="lesson-form" className="btn btn-primary">
                {editingLessonId === null ? 'Создать' : 'Сохранить'}
              </button>
            </>
          }
        >
          <form id="lesson-form" className="stack-sm" onSubmit={handleSaveLesson}>
            <div className="field">
              <label htmlFor="l-title">Название</label>
              <input
                id="l-title"
                className="input"
                type="text"
                required
                maxLength={60}
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
                placeholder="Квадратные уравнения"
              />
            </div>
            <div className="field">
              <label htmlFor="l-desc">Описание</label>
              <textarea
                id="l-desc"
                className="textarea"
                required
                minLength={10}
                maxLength={300}
                value={lessonDesc}
                onChange={(e) => setLessonDesc(e.target.value)}
                placeholder="Разбор дискриминанта и практических задач"
              />
            </div>
            <div className="two-col">
              <div className="field">
                <label htmlFor="l-max">Макс. участников</label>
                <input
                  id="l-max"
                  className="input"
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={lessonMax}
                  onChange={(e) => setLessonMax(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="l-date">Начало урока</label>
                <input
                  id="l-date"
                  className="input"
                  type="datetime-local"
                  required
                  value={lessonScheduled}
                  onChange={(e) => setLessonScheduled(e.target.value)}
                />
              </div>
            </div>
          </form>
        </Modal>
      )}

      {logsLesson && (
        <Modal title={`Логи посещений: ${logsLesson.title}`} onClose={() => setLogsLesson(null)}>
          {logsLoading ? (
            <p style={{ color: 'var(--ink-muted)' }}>Загружаем логи...</p>
          ) : logs.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)' }}>Записей о подключении пока нет.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Участник</th>
                    <th>Вход</th>
                    <th>Выход</th>
                    <th>Длительность</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((entry) => (
                    <tr key={entry.id}>
                      <td>{userName(entry.user_id)}</td>
                      <td className="tabular">{formatDateTime(entry.joined_at)}</td>
                      <td className="tabular">{formatDateTime(entry.left_at)}</td>
                      <td className="tabular">{formatDuration(entry.duration_seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
