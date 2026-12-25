import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar,
  ChevronRight,
  Hand,
  Radio,
  Split,
  Video,
} from 'lucide-react';
import { coursesApi, lessonsApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import type { CourseListItem, LessonListItem } from '../types/api';
import {
  formatShortDateParts,
  initials,
  lessonStatusBadge,
  lessonStatusLabel,
  pickTone,
  roleLabel,
} from '../utils/format';

interface DashboardLesson extends LessonListItem {
  courseSlug: string;
  courseTitle: string;
}

function GuestLanding() {
  return (
    <div>
      <section className="hero-band anim-in">
        <div>
          <span className="hero-kicker">
            <span className="live-dot pulse" />
            Онлайн-классы и работа в группах
          </span>
          <h1 className="hero-title">Живые онлайн-уроки, где никого не теряют по дороге</h1>
          <p className="hero-lead">
            Проводите занятия по видеосвязи, делите класс на группы для практики по поднятой руке,
            ведите отдельный чат урока и получайте точную статистику посещаемости.
          </p>
          <div className="hero-actions">
            <Link to="/auth" className="btn btn-primary btn-lg">
              Войти или создать аккаунт
              <ArrowRight size={17} />
            </Link>
            <a href="#features" className="btn btn-secondary btn-lg">
              Возможности
            </a>
          </div>
        </div>

        <aside className="showcase-frame anim-in anim-stagger-1" aria-label="Пример интерфейса урока">
          <div className="showcase-bar">
            <span style={{ fontWeight: 600 }}>Алгебра · Квадратные уравнения</span>
            <div className="showcase-tabs">
              <span className="showcase-tab active">Основная</span>
              <span className="showcase-tab">practice</span>
              <span className="showcase-tab">qa</span>
            </div>
          </div>
          <div className="showcase-body">
            <div className="showcase-stage">
              <div className="showcase-tile speaking">
                <div className="showcase-tile-mono" style={{ background: '#1b4d3e' }}>АК</div>
                <span className="showcase-tile-name">Анна Крылова</span>
              </div>
              <div className="showcase-tile hand">
                <span className="showcase-hand-tag">Рука</span>
                <div className="showcase-tile-mono" style={{ background: '#2b4764' }}>МС</div>
                <span className="showcase-tile-name">Максим Соколов</span>
              </div>
              <div className="showcase-tile">
                <div className="showcase-tile-mono" style={{ background: '#6e323c' }}>ЕЛ</div>
                <span className="showcase-tile-name">Елена Лебедева</span>
              </div>
              <div className="showcase-tile hand">
                <span className="showcase-hand-tag">Рука</span>
                <div className="showcase-tile-mono" style={{ background: '#7c5823' }}>ИП</div>
                <span className="showcase-tile-name">Иван Петров</span>
              </div>
            </div>
            <div className="showcase-side">
              <div className="showcase-side-head">Все комнаты</div>
              <div className="showcase-row">
                <span>Основная</span>
                <span className="showcase-pill">4</span>
              </div>
              <div className="showcase-row">
                <span>practice</span>
                <span className="showcase-pill">6</span>
              </div>
              <div className="showcase-row">
                <span>qa</span>
                <span className="showcase-pill">2</span>
              </div>
              <div className="showcase-side-head" style={{ marginTop: 6 }}>Посещаемость</div>
              <div className="showcase-row">
                <span>Среднее время</span>
                <span style={{ color: '#9be3c8', fontWeight: 600 }}>44 мин</span>
              </div>
            </div>
          </div>
          <div className="showcase-foot">
            <span>Пример рабочего пространства урока</span>
            <span>Чат урока · Группы · Руки</span>
          </div>
        </aside>
      </section>

      <section id="features" className="landing-section anim-in anim-stagger-2">
        <h2 className="section-heading">Всё нужное для проведения занятия</h2>
        <p className="section-sub">
          Каждый инструмент встроен в поток урока: от входа в эфир до отчёта о том, кто и сколько
          присутствовал.
        </p>

        <div className="feature-grid">
          <article className="feature-card">
            <div className="feature-icon">
              <Split size={18} />
            </div>
            <h3>Группы для практики</h3>
            <p>
              Делите поток на основную комнату и подгруппы. Все участники видны в одном списке,
              перенос и возврат работают без переключения между вкладками.
            </p>
          </article>

          <article className="feature-card">
            <div className="feature-icon">
              <Hand size={18} />
            </div>
            <h3>Поднятие руки и очередь</h3>
            <p>
              Кто разобрался с темой — поднимает руку. Участники с рукой поднимаются вверх списка и
              отмечаются в один клик перед переносом в следующую комнату.
            </p>
          </article>

          <article className="feature-card">
            <div className="feature-icon">
              <BarChart3 size={18} />
            </div>
            <h3>Точная посещаемость</h3>
            <p>
              Учёт входов, выходов и суммарного времени каждого ученика. Преподаватель видит простую
              сводку, администратор — фильтры по датам, пороги и экспорт в CSV.
            </p>
          </article>
        </div>
      </section>

      <section className="landing-section anim-in anim-stagger-3">
        <h2 className="section-heading">Подходит для разных форматов занятий</h2>
        <p className="section-sub">
          Одна логика курса и видеокомнаты работает и для индивидуального репетитора, и для потока
          онлайн-школы.
        </p>

        <div className="feature-grid">
          <article className="role-card">
            <h3>Мини-группы и репетиторы</h3>
            <ul>
              <li>Вход по короткому коду приглашения без сложной настройки.</li>
              <li>Отдельный чат урока и общая лента курса для домашних заданий.</li>
              <li>Быстрый просмотр, сколько минут каждый ученик провёл на занятии.</li>
            </ul>
          </article>
          <article className="role-card">
            <h3>Школьные классы</h3>
            <ul>
              <li>Режим наблюдателя для тех, кто подключается без камеры и микрофона.</li>
              <li>Поднятие руки прямо на нижней панели для спокойной работы с классом.</li>
              <li>Разделение на тех, кто решает сам, и тех, кому нужен дополнительный разбор.</li>
            </ul>
          </article>
          <article className="role-card">
            <h3>Онлайн-школы</h3>
            <ul>
              <li>Несколько преподавателей на одном курсе и разграничение прав.</li>
              <li>Подробный журнал подключений с фильтрами по датам и порогу присутствия.</li>
              <li>Выгрузка отчётов в CSV, готовая к открытию в Excel.</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="landing-section anim-in anim-stagger-4">
        <h2 className="section-heading">Частые вопросы</h2>
        <p className="section-sub">Короткие ответы перед началом работы.</p>
        <div className="faq-accordion">
          <details>
            <summary>Можно ли разделить учеников на комнаты и вернуть всех разом?</summary>
            <p>
              Да. Преподаватель видит все комнаты урока в одном списке, переносит выбранных людей
              в нужную группу, возвращает точечно или собирает всех обратно в основную комнату
              одной кнопкой.
            </p>
          </details>
          <details>
            <summary>Смешивается ли переписка с урока с общим чатом курса?</summary>
            <p>
              Нет. У каждого урока свой отдельный чат внутри комнаты, а общий чат курса на странице
              курса остаётся для объявлений и вопросов между занятиями.
            </p>
          </details>
          <details>
            <summary>Как контролировать, кто действительно сидел на занятии?</summary>
            <p>
              Система автоматически фиксирует входы, выходы и длительность участия. Преподавателю
              доступна сводка по времени на своих курсах, администратору — расширенные фильтры,
              журнал подключений и экспорт отчёта в CSV.
            </p>
          </details>
          <details>
            <summary>Нужно ли что-то устанавливать на компьютер?</summary>
            <p>
              Нет, платформа работает прямо в современном браузере — достаточно ссылки, камеры или
              режима наблюдателя.
            </p>
          </details>
        </div>
      </section>

      <div className="cta-band anim-in anim-stagger-4">
        <div>
          <h2>Готовы провести первое занятие?</h2>
          <p>Войдите в кабинет или создайте аккаунт, чтобы открыть курсы и комнаты.</p>
        </div>
        <div className="row">
          <Link to="/help" className="btn btn-secondary">
            Открыть справку
          </Link>
          <Link to="/auth" className="btn btn-primary">
            Перейти ко входу
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}

function UserDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [courses, setCourses] = useState<CourseListItem[]>([]);
  const [lessons, setLessons] = useState<DashboardLesson[]>([]);
  const [loading, setLoading] = useState(true);

  const canViewAnalytics = user?.role === 'teacher' || user?.role === 'admin';

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const myCourses = await coursesApi.my();
        if (!active) return;
        setCourses(myCourses);

        const lessonBatches = await Promise.allSettled(
          myCourses.slice(0, 6).map(async (c) => {
            const list = await lessonsApi.list(c.slug, 20, 0);
            return list.map<DashboardLesson>((l) => ({
              ...l,
              courseSlug: c.slug,
              courseTitle: c.title,
            }));
          }),
        );
        if (!active) return;
        const collected: DashboardLesson[] = [];
        for (const result of lessonBatches) {
          if (result.status === 'fulfilled') collected.push(...result.value);
        }
        collected.sort((a, b) => {
          if (a.status === 'running' && b.status !== 'running') return -1;
          if (b.status === 'running' && a.status !== 'running') return 1;
          return new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime();
        });
        setLessons(collected);
      } catch {
        // Если сеть временно недоступна, оставим пустое состояние без падения страницы
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const runningLessons = lessons.filter((l) => l.status === 'running');
  const upcomingLessons = lessons.filter((l) => l.status !== 'ended').slice(0, 5);
  const recentCourses = courses.slice(0, 4);

  return (
    <div className="anim-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Здравствуйте, {user?.first_name}</h1>
          <p className="page-subtitle">
            Роль: {user ? roleLabel(user.role) : ''}. Короткая сводка по вашим курсам и ближайшим урокам.
          </p>
        </div>
        <div className="row">
          <Link to="/courses" className="btn btn-secondary">
            <BookOpen size={15} />
            Все курсы
          </Link>
          {canViewAnalytics ? (
            <Link to="/analytics" className="btn btn-primary">
              <BarChart3 size={15} />
              Посещаемость
            </Link>
          ) : (
            <Link to="/join" className="btn btn-primary">
              Вступить по коду
            </Link>
          )}
        </div>
      </div>

      {runningLessons.length > 0 && (
        <div className="live-banner anim-in anim-stagger-1">
          <div className="live-banner-info">
            <Radio size={20} color="var(--live)" />
            <div>
              <strong>Идёт сейчас: {runningLessons[0].title}</strong>
              <span>Курс «{runningLessons[0].courseTitle}»</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-live"
            onClick={() =>
              navigate(`/courses/${runningLessons[0].courseSlug}/lessons/${runningLessons[0].id}/room`)
            }
          >
            <Video size={16} />
            Войти в эфир
          </button>
        </div>
      )}

      <div className="kpi-strip anim-in anim-stagger-1">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Мои курсы</span>
            <BookOpen size={15} />
          </div>
          <div className="kpi-value">{loading ? '—' : courses.length}</div>
          <div className="kpi-sub">Активных: {courses.filter((c) => c.is_active).length}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>В эфире сейчас</span>
            <Radio size={15} />
          </div>
          <div className="kpi-value">{loading ? '—' : runningLessons.length}</div>
          <div className="kpi-sub">Можно подключиться сразу</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Предстоящих уроков</span>
            <Calendar size={15} />
          </div>
          <div className="kpi-value">
            {loading ? '—' : lessons.filter((l) => l.status === 'scheduled').length}
          </div>
          <div className="kpi-sub">По вашим курсам</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Завершённых уроков</span>
            <Video size={15} />
          </div>
          <div className="kpi-value">
            {loading ? '—' : lessons.filter((l) => l.status === 'ended').length}
          </div>
          <div className="kpi-sub">
            {canViewAnalytics ? 'Логи доступны в «Посещаемости»' : 'В последних курсах'}
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="stack">
          <section className="anim-in anim-stagger-2">
            <div className="section-bar">
              <h2>Ближайшие занятия</h2>
              <Link to="/courses">К курсам →</Link>
            </div>
            {loading ? (
              <div className="panel empty-state">
                <p>Загружаем расписание...</p>
              </div>
            ) : upcomingLessons.length === 0 ? (
              <div className="panel empty-state">
                <p>Активных или запланированных уроков пока нет.</p>
              </div>
            ) : (
              <div className="lesson-list">
                {upcomingLessons.map((lesson) => {
                  const dateParts = formatShortDateParts(lesson.scheduled_at);
                  return (
                    <div
                      key={`${lesson.courseSlug}-${lesson.id}`}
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
                          <span>Курс: {lesson.courseTitle}</span>
                        </div>
                      </div>
                      <div className="row lesson-actions" style={{ justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className={lesson.status === 'running' ? 'btn btn-live btn-sm' : 'btn btn-primary btn-sm'}
                          onClick={() => navigate(`/courses/${lesson.courseSlug}/lessons/${lesson.id}/room`)}
                        >
                          <Video size={14} />
                          {lesson.status === 'running' ? 'Войти' : 'Комната'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="anim-in anim-stagger-3">
            <div className="section-bar">
              <h2>Ваши курсы</h2>
              <Link to="/courses">Смотреть все ({courses.length}) →</Link>
            </div>
            {loading ? (
              <div className="panel empty-state">
                <p>Загружаем курсы...</p>
              </div>
            ) : recentCourses.length === 0 ? (
              <div className="panel empty-state">
                <p>Курсов пока нет. Вступите по коду приглашения или создайте первый курс.</p>
                <Link to="/courses" className="btn btn-primary btn-sm">
                  Открыть раздел курсов
                </Link>
              </div>
            ) : (
              <div className="course-list">
                {recentCourses.map((course) => {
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
                            width: 38,
                            height: 38,
                            background: tone.soft,
                            color: tone.solid,
                            fontFamily: 'var(--font-serif)',
                            fontSize: 14,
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
          </section>
        </div>

        <aside className="stack anim-in anim-stagger-2">
          <div className="side-widget">
            <h3>Быстрые переходы</h3>
            <div className="side-link-list">
              <Link to="/courses">
                <span>Каталог курсов</span>
                <ChevronRight size={14} />
              </Link>
              <Link to="/join">
                <span>Вступить по коду</span>
                <ChevronRight size={14} />
              </Link>
              {canViewAnalytics && (
                <Link to="/analytics">
                  <span>Статистика посещений</span>
                  <ChevronRight size={14} />
                </Link>
              )}
              <Link to="/profile">
                <span>Настройки профиля</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          </div>

          <div className="side-widget">
            <h3>Справка и документы</h3>
            <div className="side-link-list">
              <Link to="/help">
                <span>Вопросы и ответы</span>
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
    </div>
  );
}

export function HomePage() {
  const { user } = useAuth();
  return user ? <UserDashboard /> : <GuestLanding />;
}
