import { useState, type FormEvent } from 'react';
import { Moon, Sun } from 'lucide-react';
import { usersApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime, roleLabel } from '../utils/format';

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();

  const [firstName, setFirstName] = useState(user?.first_name ?? '');
  const [lastName, setLastName] = useState(user?.last_name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!user) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await usersApi.updateMe({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
      });
      await refreshUser();
      notify('Профиль обновлён');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Профиль</h1>
          <p className="page-subtitle">
            Личные данные отображаются участникам видеокомнаты и в списке курса.
          </p>
        </div>
      </div>

      <div className="stack" style={{ maxWidth: 560 }}>
        <div className="panel panel-pad">
          <form className="stack" onSubmit={handleSave}>
            {error && <div className="alert alert-error">{error}</div>}
            <div className="two-col">
              <div className="field">
                <label htmlFor="profile-first">Имя</label>
                <input
                  id="profile-first"
                  className="input"
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="profile-last">Фамилия</label>
                <input
                  id="profile-last"
                  className="input"
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label>Почта</label>
              <input className="input" type="text" value={user.email} disabled />
            </div>
            <div className="row-between">
              <div className="row">
                <span className="badge badge-accent">{roleLabel(user.role)}</span>
                <span className="badge badge-neutral">ID {user.id}</span>
                <span style={{ fontSize: 12.5, color: 'var(--ink-subtle)' }}>
                  Создан {formatDateTime(user.created_at)}
                </span>
              </div>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Сохраняем...' : 'Сохранить'}
              </button>
            </div>
          </form>
        </div>

        <div className="panel panel-pad row-between">
          <div>
            <strong>Оформление интерфейса</strong>
            <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 3 }}>
              Комната урока всегда открывается в тёмной палитре для комфорта на долгих занятиях.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={toggleTheme}>
            {theme === 'light' ? <Sun size={15} /> : <Moon size={15} />}
            {theme === 'light' ? 'Светлая' : 'Тёмная'}
          </button>
        </div>
      </div>
    </div>
  );
}
