import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { initials, pickTone, roleLabel } from '../utils/format';

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="2.5" width="12" height="8" rx="1.6" stroke="currentColor" strokeWidth="1.6" />
        <path d="M5 13.5H11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M8 10.5V13.5" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </span>
  );
}

export function SiteFooter() {
  const { user } = useAuth();
  const canViewAnalytics = user?.role === 'teacher' || user?.role === 'admin';
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-grid">
          <div>
            <Link to="/" className="footer-brand">
              <BrandMark />
              <span>Аудитория</span>
            </Link>
            <p className="footer-about">
              Платформа для живых онлайн-уроков с видеосвязью, группами для практики, общим чатом
              курса и учётом посещаемости.
            </p>
          </div>

          <div className="footer-col">
            <h4>Платформа</h4>
            <div className="footer-links">
              <Link to="/">Главная</Link>
              <Link to="/courses">Мои курсы</Link>
              {canViewAnalytics && <Link to="/analytics">Посещаемость</Link>}
              <Link to="/join">Вступить по коду</Link>
            </div>
          </div>

          <div className="footer-col">
            <h4>Документы</h4>
            <div className="footer-links">
              <Link to="/legal/terms">Пользовательское соглашение</Link>
              <Link to="/legal/privacy">Политика конфиденциальности</Link>
            </div>
          </div>

          <div className="footer-col">
            <h4>Поддержка</h4>
            <div className="footer-links">
              <Link to="/help">Справка</Link>
              <Link to="/help">Частые вопросы</Link>
              <Link to={user ? '/profile' : '/auth'}>
                {user ? 'Личный кабинет' : 'Вход в кабинет'}
              </Link>
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© 2026 Аудитория</span>
          <div className="footer-bottom-links">
            <Link to="/legal/terms">Соглашение</Link>
            <Link to="/legal/privacy">Конфиденциальность</Link>
            <Link to="/help">Справка</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

function ThemeToggleButton() {
  const { theme, toggleTheme } = useTheme();
  const label = theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему';
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
    </button>
  );
}

export function GuestShell({
  children,
  mainClassName = 'site-main',
}: {
  children: ReactNode;
  mainClassName?: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="site-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <Link to="/" className="brand" onClick={closeMenu}>
              <BrandMark />
              <span>Аудитория</span>
            </Link>
            <nav className="topnav" aria-label="Навигация">
              <NavLink to="/" end className="topnav-link">
                Главная
              </NavLink>
              <NavLink to="/help" className="topnav-link">
                Справка
              </NavLink>
            </nav>
          </div>

          <div className="topbar-right">
            <ThemeToggleButton />
            <Link to="/auth" className="btn btn-primary btn-sm">
              Войти
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-icon mobile-menu-btn"
              aria-label="Открыть меню"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        <nav className={`mobile-drawer ${menuOpen ? 'open' : ''}`} aria-label="Мобильная навигация">
          <NavLink to="/" end className="topnav-link" onClick={closeMenu}>
            Главная
          </NavLink>
          <NavLink to="/auth" className="topnav-link" onClick={closeMenu}>
            Вход и регистрация
          </NavLink>
          <NavLink to="/help" className="topnav-link" onClick={closeMenu}>
            Справка
          </NavLink>
          <NavLink to="/legal/terms" className="topnav-link" onClick={closeMenu}>
            Пользовательское соглашение
          </NavLink>
          <NavLink to="/legal/privacy" className="topnav-link" onClick={closeMenu}>
            Политика конфиденциальности
          </NavLink>
        </nav>
      </header>

      <main className={mainClassName}>{children}</main>
      <SiteFooter />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const closeMenu = () => setMenuOpen(false);

  const handleLogout = async () => {
    closeMenu();
    await logout();
    navigate('/auth');
  };

  const fullName = user ? `${user.first_name} ${user.last_name}` : '';
  const avatarTone = pickTone(user?.email ?? user?.id ?? 'user');

  return (
    <div className="site-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <Link to="/" className="brand" onClick={closeMenu}>
              <BrandMark />
              <span>Аудитория</span>
            </Link>

            <nav className="topnav" aria-label="Основная навигация">
              <NavLink to="/" end className="topnav-link">
                Главная
              </NavLink>
              <NavLink to="/courses" className="topnav-link">
                Курсы
              </NavLink>
              <NavLink to="/join" className="topnav-link">
                Вступить
              </NavLink>
              {(user?.role === 'teacher' || user?.role === 'admin') && (
                <NavLink to="/analytics" className="topnav-link">
                  Посещаемость
                </NavLink>
              )}
              {user?.role === 'admin' && (
                <NavLink to="/admin" className="topnav-link">
                  Админ
                </NavLink>
              )}
            </nav>
          </div>

          <div className="topbar-right">
            <ThemeToggleButton />

            {user && (
              <>
                <Link to="/profile" className="user-pill" title="Открыть профиль">
                  <span
                    className="avatar avatar-sm"
                    style={{ background: avatarTone.solid, color: '#fff' }}
                  >
                    {initials(fullName)}
                  </span>
                  <span
                    className="user-pill-text"
                    style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.18 }}
                  >
                    <span>{fullName}</span>
                    <span className="user-pill-role">{roleLabel(user.role)}</span>
                  </span>
                </Link>

                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Выйти"
                  title="Выйти"
                  onClick={() => void handleLogout()}
                >
                  <LogOut size={16} />
                </button>
              </>
            )}

            <button
              type="button"
              className="btn btn-ghost btn-icon mobile-menu-btn"
              aria-label="Открыть меню"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        <nav className={`mobile-drawer ${menuOpen ? 'open' : ''}`} aria-label="Мобильная навигация">
          <NavLink to="/" end className="topnav-link" onClick={closeMenu}>
            Главная
          </NavLink>
          <NavLink to="/courses" className="topnav-link" onClick={closeMenu}>
            Мои курсы
          </NavLink>
          <NavLink to="/join" className="topnav-link" onClick={closeMenu}>
            Вступить по коду
          </NavLink>
          {(user?.role === 'teacher' || user?.role === 'admin') && (
            <NavLink to="/analytics" className="topnav-link" onClick={closeMenu}>
              Посещаемость
            </NavLink>
          )}
          <NavLink to="/profile" className="topnav-link" onClick={closeMenu}>
            Профиль
          </NavLink>
          <NavLink to="/help" className="topnav-link" onClick={closeMenu}>
            Справка
          </NavLink>
          {user?.role === 'admin' && (
            <NavLink to="/admin" className="topnav-link" onClick={closeMenu}>
              Администрирование
            </NavLink>
          )}
          {user && (
            <button
              type="button"
              className="topnav-link"
              style={{ border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => void handleLogout()}
            >
              <LogOut size={15} />
              Выйти ({fullName})
            </button>
          )}
        </nav>
      </header>

      <main className="site-main">{children}</main>
      <SiteFooter />
    </div>
  );
}
