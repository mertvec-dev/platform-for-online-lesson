import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Clock,
  Download,
  Search,
  SlidersHorizontal,
  Users,
  Video,
} from 'lucide-react';
import { analyticsApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import type { AttendanceAnalyticsResponse } from '../types/api';
import { formatDateTime, formatDuration, initials, pickTone } from '../utils/format';

function formatHoursMinutes(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return '0 мин';
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) return `${hours} ч ${mins} мин`;
  if (mins > 0) return `${mins} мин`;
  return `${secs} с`;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[;"\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function AnalyticsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canView = user?.role === 'admin' || user?.role === 'teacher';

  const [data, setData] = useState<AttendanceAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Общие фильтры (доступны и преподавателю, и админу)
  const [courseId, setCourseId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [search, setSearch] = useState('');

  // Расширенные настройки статистики — только для администратора
  const [adminTab, setAdminTab] = useState<'students' | 'sessions'>('students');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minMinutes, setMinMinutes] = useState('');
  const [thresholdMode, setThresholdMode] = useState<'all' | 'passed' | 'below'>('all');
  const [includeOpen, setIncludeOpen] = useState(true);
  const [sortBy, setSortBy] = useState<'total_seconds' | 'lessons_count' | 'last_joined_at' | 'name'>(
    'total_seconds',
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    try {
      const response = await analyticsApi.attendance({
        course_id: courseId ? Number(courseId) : undefined,
        lesson_id: lessonId ? Number(lessonId) : undefined,
        search: search || undefined,
        ...(isAdmin
          ? {
              date_from: dateFrom || undefined,
              date_to: dateTo || undefined,
              include_open: includeOpen,
              min_duration_minutes: minMinutes !== '' ? Number(minMinutes) : undefined,
              threshold_mode: thresholdMode,
              sort_by: sortBy,
              sort_dir: sortDir,
            }
          : {}),
      });
      setData(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить статистику');
    } finally {
      setLoading(false);
    }
  }, [
    canView,
    courseId,
    lessonId,
    search,
    isAdmin,
    dateFrom,
    dateTo,
    includeOpen,
    minMinutes,
    thresholdMode,
    sortBy,
    sortDir,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [load]);

  const maxStudentSeconds = useMemo(() => {
    if (!data || data.students.length === 0) return 1;
    return Math.max(1, ...data.students.map((s) => s.total_seconds));
  }, [data]);

  const resetFilters = () => {
    setCourseId('');
    setLessonId('');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setMinMinutes('');
    setThresholdMode('all');
    setIncludeOpen(true);
    setSortBy('total_seconds');
    setSortDir('desc');
  };

  const handleExportCsv = () => {
    if (!data) return;
    const isSessions = isAdmin && adminTab === 'sessions';
    const header = isSessions
      ? ['Курс', 'Урок', 'Ученик', 'Email', 'Код сессии', 'Вход', 'Выход', 'Длительность (с)']
      : ['Ученик', 'Email', 'Уроков посещено', 'Сессий', 'Всего секунд', 'Всего (формат)', 'Последний вход'];

    const rows = isSessions
      ? data.sessions.map((s) => [
          s.course_title,
          s.lesson_title,
          `${s.first_name} ${s.last_name}`,
          s.email,
          s.session_id ?? '',
          formatDateTime(s.joined_at),
          s.left_at ? formatDateTime(s.left_at) : 'В эфире / открыта',
          s.duration_seconds ?? '',
        ])
      : data.students.map((s) => [
          `${s.first_name} ${s.last_name}`,
          s.email,
          s.lessons_count,
          s.sessions_count,
          s.total_seconds,
          formatHoursMinutes(s.total_seconds),
          formatDateTime(s.last_joined_at),
        ]);

    // BOM + `;` чтобы русский Excel сразу корректно открывал кириллицу и колонки.
    const csv =
      '\uFEFF' +
      [header, ...rows].map((line) => line.map(escapeCsvCell).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = isSessions ? 'attendance-sessions.csv' : 'attendance-students.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (!canView) {
    return (
      <div className="alert alert-error">
        Страница посещаемости доступна только преподавателям и администраторам.
      </div>
    );
  }

  return (
    <div className="anim-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Посещаемость уроков</h1>
          <p className="page-subtitle">
            {isAdmin
              ? 'Настройка выборки, пороги времени для отчётности и подробный журнал подключений.'
              : 'Быстрый просмотр по вашим курсам: кто заходил на прошлые занятия и сколько времени просидел.'}
          </p>
        </div>
        {isAdmin && data && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={data.students.length === 0 && data.sessions.length === 0}
            onClick={handleExportCsv}
          >
            <Download size={15} />
            Экспорт CSV
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="kpi-strip anim-in anim-stagger-1">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Уроков с записями</span>
            <Video size={15} />
          </div>
          <div className="kpi-value">{data ? data.summary.total_lessons : '—'}</div>
          <div className="kpi-sub">По текущей выборке</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Учеников</span>
            <Users size={15} />
          </div>
          <div className="kpi-value">{data ? data.summary.unique_students : '—'}</div>
          <div className="kpi-sub">Уникальных участников</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Суммарное время</span>
            <Clock size={15} />
          </div>
          <div className="kpi-value">
            {data ? formatHoursMinutes(data.summary.total_seconds) : '—'}
          </div>
          <div className="kpi-sub">Закрытые сессии</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Средняя сессия</span>
            <BarChart3 size={15} />
          </div>
          <div className="kpi-value">
            {data ? formatHoursMinutes(data.summary.avg_session_seconds) : '—'}
          </div>
          <div className="kpi-sub">
            {data ? `Открытых сейчас: ${data.summary.open_sessions}` : 'По закрытым записям'}
          </div>
        </div>
      </div>

      <section className="analytics-filters anim-in anim-stagger-2">
        <div className="filter-grid">
          <div className="field">
            <label htmlFor="an-search">Поиск ученика</label>
            <div className="search-wrap" style={{ maxWidth: 'none' }}>
              <Search size={15} />
              <input
                id="an-search"
                className="input"
                type="search"
                placeholder="Имя, фамилия или email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="an-course">Курс</label>
            <select
              id="an-course"
              className="select"
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setLessonId('');
              }}
            >
              <option value="">Все доступные курсы</option>
              {data?.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="an-lesson">Урок</label>
            <select
              id="an-lesson"
              className="select"
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
            >
              <option value="">Все уроки</option>
              {data?.lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isAdmin && (
          <div className="filter-grid-admin">
            <div className="field">
              <label htmlFor="an-from">Дата с</label>
              <input
                id="an-from"
                className="input"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="an-to">Дата по</label>
              <input
                id="an-to"
                className="input"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="an-min">Порог времени (мин)</label>
              <input
                id="an-min"
                className="input"
                type="number"
                min={0}
                max={1440}
                placeholder="Например, 30"
                value={minMinutes}
                onChange={(e) => setMinMinutes(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="an-threshold">Показать</label>
              <select
                id="an-threshold"
                className="select"
                value={thresholdMode}
                disabled={minMinutes === ''}
                onChange={(e) => setThresholdMode(e.target.value as 'all' | 'passed' | 'below')}
              >
                <option value="all">Всех</option>
                <option value="passed">Выполнили порог</option>
                <option value="below">Ниже порога</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="an-sort">Сортировка</label>
              <select
                id="an-sort"
                className="select"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as 'total_seconds' | 'lessons_count' | 'last_joined_at' | 'name',
                  )
                }
              >
                <option value="total_seconds">По общему времени</option>
                <option value="lessons_count">По числу уроков</option>
                <option value="last_joined_at">По последнему входу</option>
                <option value="name">По имени</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="an-dir">Порядок</label>
              <select
                id="an-dir"
                className="select"
                value={sortDir}
                onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')}
              >
                <option value="desc">По убыванию</option>
                <option value="asc">По возрастанию</option>
              </select>
            </div>
            <label className="row" style={{ alignSelf: 'end', height: 40, cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={includeOpen}
                onChange={(e) => setIncludeOpen(e.target.checked)}
              />
              <span>Включать открытые сессии</span>
            </label>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ alignSelf: 'end', justifySelf: 'start' }}
              onClick={resetFilters}
            >
              <SlidersHorizontal size={14} />
              Сбросить фильтры
            </button>
          </div>
        )}
      </section>

      {isAdmin && (
        <div className="tabs">
          <button
            type="button"
            className={`tab ${adminTab === 'students' ? 'active' : ''}`}
            onClick={() => setAdminTab('students')}
          >
            Сводка по ученикам ({data?.students.length ?? 0})
          </button>
          <button
            type="button"
            className={`tab ${adminTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setAdminTab('sessions')}
          >
            Журнал сессий ({data?.sessions.length ?? 0})
          </button>
        </div>
      )}

      {(!isAdmin || adminTab === 'students') && (
        <div className="panel anim-in anim-stagger-3" style={{ overflow: 'hidden' }}>
          {loading ? (
            <div className="empty-state">
              <p>Собираем статистику...</p>
            </div>
          ) : !data || data.students.length === 0 ? (
            <div className="empty-state">
              <h3>Записей пока нет</h3>
              <p>Как только участники зайдут на урок, здесь появятся суммарное время и посещения.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ученик</th>
                    <th>Уроков</th>
                    <th>Сессий</th>
                    <th>Общее время</th>
                    {isAdmin && minMinutes !== '' && <th>Порог</th>}
                    <th>Последний вход</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((s) => {
                    const fullName = `${s.first_name} ${s.last_name}`;
                    const tone = pickTone(s.email);
                    const pct = Math.max(4, Math.round((s.total_seconds / maxStudentSeconds) * 100));
                    return (
                      <tr key={s.user_id}>
                        <td>
                          <div className="person-cell">
                            <div
                              className="avatar avatar-sm"
                              style={{ background: tone.solid, color: '#fff' }}
                            >
                              {initials(fullName)}
                            </div>
                            <div>
                              <strong>{fullName}</strong>
                              <span>{s.email}</span>
                            </div>
                          </div>
                        </td>
                        <td className="tabular">{s.lessons_count}</td>
                        <td className="tabular" style={{ color: 'var(--ink-muted)' }}>
                          {s.sessions_count}
                        </td>
                        <td>
                          <div className="tabular" style={{ fontWeight: 600 }}>
                            {formatHoursMinutes(s.total_seconds)}
                          </div>
                          <div className="time-bar-wrap" aria-hidden="true">
                            <div
                              className={`time-bar-fill ${s.meets_threshold === false ? 'below' : ''}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        {isAdmin && minMinutes !== '' && (
                          <td>
                            <span
                              className={s.meets_threshold ? 'badge badge-live' : 'badge badge-warn'}
                            >
                              {s.meets_threshold ? 'Выполнен' : 'Ниже порога'}
                            </span>
                          </td>
                        )}
                        <td className="tabular" style={{ color: 'var(--ink-muted)' }}>
                          {formatDateTime(s.last_joined_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {isAdmin && adminTab === 'sessions' && (
        <div className="panel anim-in anim-stagger-3" style={{ overflow: 'hidden' }}>
          {loading ? (
            <div className="empty-state">
              <p>Загружаем журнал...</p>
            </div>
          ) : !data || data.sessions.length === 0 ? (
            <div className="empty-state">
              <h3>Сессии не найдены</h3>
              <p>Попробуйте расширить диапазон дат или сбросить фильтры.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ученик</th>
                    <th>Курс / урок</th>
                    <th>Вход</th>
                    <th>Выход</th>
                    <th>Длительность</th>
                    <th>Код сессии</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sessions.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="person-cell">
                          <div>
                            <strong>
                              {row.first_name} {row.last_name}
                            </strong>
                            <span>{row.email}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{row.lesson_title}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{row.course_title}</div>
                      </td>
                      <td className="tabular">{formatDateTime(row.joined_at)}</td>
                      <td className="tabular" style={{ color: 'var(--ink-muted)' }}>
                        {row.left_at ? formatDateTime(row.left_at) : <span className="badge badge-live">Открыта</span>}
                      </td>
                      <td className="tabular">{formatDuration(row.duration_seconds)}</td>
                      <td>
                        <code className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                          {row.session_id || '—'}
                        </code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
