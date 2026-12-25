import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BookOpen, ChevronRight, Plus, Search } from 'lucide-react';
import { coursesApi } from '../api/endpoints';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { CourseListItem } from '../types/api';
import { formatDateTime, initials, pickTone } from '../utils/format';

export function CoursesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [courses, setCourses] = useState<CourseListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [joinToken, setJoinToken] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');

  const canCreate = user?.role === 'teacher' || user?.role === 'admin';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await coursesApi.my();
      setCourses(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить курсы');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) => c.title.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q),
    );
  }, [courses, query]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const created = await coursesApi.create({
        title: title.trim(),
        description: description.trim(),
      });
      notify('Курс создан');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      navigate(`/courses/${created.slug}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Не удалось создать курс');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickJoin = async (e: FormEvent) => {
    e.preventDefault();
    const token = joinToken.trim();
    if (!token) return;
    setJoinError('');
    setJoining(true);
    try {
      await coursesApi.joinByInvite(token);
      notify('Вы присоединились к курсу');
      setJoinToken('');
      await load();
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Не удалось вступить по коду');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="anim-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Мои курсы</h1>
          <p className="page-subtitle">
            Откройте курс, чтобы запланировать занятие, перейти в чат или пригласить учеников.
          </p>
        </div>
        {canCreate && (
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} />
            Создать курс
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="courses-layout">
        <div>
          {!loading && courses.length > 0 && (
            <div className="toolbar">
              <div className="search-wrap">
                <Search size={15} />
                <input
                  className="input"
                  type="search"
                  placeholder="Найти курс по названию..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <span className="tabular" style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                Показано: {filtered.length}
              </span>
            </div>
          )}

          {loading ? (
            <div className="panel empty-state">
              <p>Загружаем курсы...</p>
            </div>
          ) : courses.length === 0 ? (
            <div className="panel empty-state">
              <div className="empty-icon">
                <BookOpen size={22} />
              </div>
              <h3>Курсов пока нет</h3>
              <p>
                {canCreate
                  ? 'Создайте первый курс или вступите в существующий по коду приглашения.'
                  : 'Попросите преподавателя прислать код приглашения и введите его справа.'}
              </p>
              {canCreate && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setCreateOpen(true)}
                  >
                    Создать курс
                  </button>
                </div>
              )}
            </div>
          ) : filtered.length === 0 ? (
            <div className="panel empty-state">
              <h3>Ничего не найдено</h3>
              <p>Попробуйте изменить поисковый запрос.</p>
            </div>
          ) : (
            <div className="course-list">
              {filtered.map((course) => {
                const tone = pickTone(course.slug);
                return (
                  <button
                    key={course.id}
                    type="button"
                    className="course-row-card"
                    onClick={() => navigate(`/courses/${course.slug}`)}
                  >
                    <span className="course-spine" style={{ background: tone.solid }} aria-hidden="true" />
                    <div className="course-row-mono">
                      <span
                        className="avatar"
                        style={{
                          width: 40,
                          height: 40,
                          background: tone.soft,
                          color: tone.solid,
                          fontFamily: 'var(--font-serif)',
                          fontSize: 15,
                          fontWeight: 700,
                        }}
                      >
                        {initials(course.title)}
                      </span>
                    </div>
                    <div className="course-row-main">
                      <div className="course-row-title">{course.title}</div>
                      <div className="course-row-meta">
                        <span className="mono">{course.slug}</span>
                        <span className="tabular">Создан {formatDateTime(course.created_at)}</span>
                        <span className={course.is_active ? 'badge badge-live' : 'badge badge-neutral'}>
                          {course.is_active ? 'Активен' : 'Архив'}
                        </span>
                      </div>
                    </div>
                    <div className="course-row-action">
                      <span>Открыть</span>
                      <ChevronRight size={16} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="stack">
          <div className="side-widget">
            <h3>Вступить по коду</h3>
            <p>Если преподаватель прислал код приглашения, введите его здесь.</p>
            <form className="stack-sm" style={{ marginTop: 12 }} onSubmit={handleQuickJoin}>
              {joinError && (
                <div className="alert alert-error" style={{ fontSize: 12.5, padding: '8px 10px' }}>
                  {joinError}
                </div>
              )}
              <input
                className="input mono"
                type="text"
                required
                value={joinToken}
                onChange={(e) => setJoinToken(e.target.value)}
                placeholder="Вставьте токен..."
                style={{ height: 36, fontSize: 13 }}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={joining}>
                {joining ? 'Подключаем...' : 'Присоединиться'}
              </button>
            </form>
          </div>

          <div className="side-widget">
            <h3>Полезное</h3>
            <div className="side-link-list">
              <Link to="/help">
                <span>Справка и FAQ</span>
                <ChevronRight size={14} />
              </Link>
              <Link to="/legal/terms">
                <span>Пользовательское соглашение</span>
                <ChevronRight size={14} />
              </Link>
              <Link to="/legal/privacy">
                <span>Политика конфиденциальности</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        </aside>
      </div>

      {createOpen && (
        <Modal
          title="Новый курс"
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
                Отмена
              </button>
              <button type="submit" form="create-course-form" className="btn btn-primary" disabled={saving}>
                {saving ? 'Создаём...' : 'Создать курс'}
              </button>
            </>
          }
        >
          <form id="create-course-form" className="stack-sm" onSubmit={handleCreate}>
            {formError && <div className="alert alert-error">{formError}</div>}
            <div className="field">
              <label htmlFor="course-title">Название</label>
              <input
                id="course-title"
                className="input"
                type="text"
                required
                maxLength={60}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Алгебра 10 класс"
              />
            </div>
            <div className="field">
              <label htmlFor="course-desc">Описание</label>
              <textarea
                id="course-desc"
                className="textarea"
                required
                minLength={10}
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Регулярные занятия, разбор задач и подготовка к контрольным"
              />
              <span className="field-hint">От 10 до 300 символов</span>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
