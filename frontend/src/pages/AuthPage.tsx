import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '../api/endpoints';
import { GuestShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

type AuthMode = 'login' | 'register' | 'verify';

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [teacherInvite, setTeacherInvite] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { completeAuth } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const tokens = await authApi.login({ email, password });
      await completeAuth(tokens);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await authApi.register({
        email,
        password,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        teacher_invite_token: teacherInvite.trim() || null,
      });
      notify(`Код подтверждения отправлен на ${email}`);
      setMode('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить код');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const tokens = await authApi.verify({ email, code: code.trim() });
      await completeAuth(tokens);
      notify('Регистрация завершена');
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Неверный код подтверждения');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GuestShell mainClassName="auth-main">
      <section className="auth-editorial">
        <h1>Живой класс для занятий и разборов</h1>
        <p className="auth-lead">
          Собирайте группу в одном курсе, ведите онлайн-уроки по видеосвязи, общайтесь в общем
          чате и делите учеников на комнаты для практики в один клик.
        </p>

        <div className="auth-steps">
          <div className="auth-step">
            <span className="auth-step-num">01</span>
            <strong>Создайте курс</strong>
            <p>Сгенерируйте код приглашения и отправьте его ученикам или коллегам.</p>
          </div>
          <div className="auth-step">
            <span className="auth-step-num">02</span>
            <strong>Проведите урок</strong>
            <p>Подключайтесь с камерой, демонстрацией экрана или в режиме наблюдателя.</p>
          </div>
          <div className="auth-step">
            <span className="auth-step-num">03</span>
            <strong>Разделите на группы</strong>
            <p>Переносите тех, кто уже разобрался, в комнату практики и возвращайте обратно.</p>
          </div>
        </div>
      </section>

      <section className="auth-card">
        {mode === 'login' && (
          <>
            <h2>Вход в аккаунт</h2>
            <p className="auth-card-sub">Введите почту и пароль, чтобы перейти к курсам.</p>
            <form className="auth-form" onSubmit={handleLogin}>
              {error && <div className="alert alert-error">{error}</div>}
              <div className="field">
                <label htmlFor="login-email">Почта</label>
                <input
                  id="login-email"
                  className="input"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div className="field">
                <label htmlFor="login-password">Пароль</label>
                <input
                  id="login-password"
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={12}
                  maxLength={72}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Минимум 12 символов"
                />
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
                {submitting ? 'Входим...' : 'Войти'}
              </button>
            </form>
            <div className="auth-switch">
              Нет аккаунта?{' '}
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('register');
                }}
              >
                Создать аккаунт
              </button>
            </div>
          </>
        )}

        {mode === 'register' && (
          <>
            <h2>Регистрация</h2>
            <p className="auth-card-sub">
              Отправим 6-значный код подтверждения на указанную почту.
            </p>
            <form className="auth-form" onSubmit={handleRegister}>
              {error && <div className="alert alert-error">{error}</div>}
              <div className="two-col">
                <div className="field">
                  <label htmlFor="reg-first">Имя</label>
                  <input
                    id="reg-first"
                    className="input"
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="reg-last">Фамилия</label>
                  <input
                    id="reg-last"
                    className="input"
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="reg-email">Почта</label>
                <input
                  id="reg-email"
                  className="input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div className="field">
                <label htmlFor="reg-password">Пароль</label>
                <input
                  id="reg-password"
                  className="input"
                  type="password"
                  required
                  minLength={12}
                  maxLength={72}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="12–72 символа"
                />
              </div>
              <div className="field">
                <label htmlFor="reg-invite">Код преподавателя (необязательно)</label>
                <input
                  id="reg-invite"
                  className="input mono"
                  type="text"
                  value={teacherInvite}
                  onChange={(e) => setTeacherInvite(e.target.value)}
                  placeholder="Если выдал администратор"
                />
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
                {submitting ? 'Отправляем код...' : 'Получить код'}
              </button>
              <p className="field-hint" style={{ textAlign: 'center' }}>
                Продолжая, вы принимаете{' '}
                <Link to="/legal/terms" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                  условия использования
                </Link>{' '}
                и{' '}
                <Link to="/legal/privacy" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                  политику конфиденциальности
                </Link>
                .
              </p>
            </form>
            <div className="auth-switch">
              Уже есть аккаунт?{' '}
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
              >
                Войти
              </button>
            </div>
          </>
        )}

        {mode === 'verify' && (
          <>
            <h2>Подтверждение почты</h2>
            <p className="auth-card-sub">
              Введите 6-значный код, отправленный на <strong>{email}</strong>.
            </p>
            <form className="auth-form" onSubmit={handleVerify}>
              {error && <div className="alert alert-error">{error}</div>}
              <div className="field">
                <label htmlFor="verify-code">Код из письма</label>
                <input
                  id="verify-code"
                  className="input mono"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  style={{ fontSize: 20, letterSpacing: '0.28em', textAlign: 'center', height: 46 }}
                />
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
                {submitting ? 'Проверяем...' : 'Подтвердить и войти'}
              </button>
            </form>
            <div className="auth-switch">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('register');
                }}
              >
                Вернуться к регистрации
              </button>
            </div>
          </>
        )}
      </section>
    </GuestShell>
  );
}
