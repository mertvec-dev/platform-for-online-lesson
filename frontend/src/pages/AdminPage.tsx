import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, Plus, Search, Trash2 } from 'lucide-react';
import { teacherInvitesApi, usersApi } from '../api/endpoints';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Role, TeacherInviteListItem, UserListItem } from '../types/api';
import { formatDateTime, initials, pickTone, roleLabel } from '../utils/format';

type AdminTab = 'users' | 'invites';
type RoleFilter = 'all' | Role;

export function AdminPage() {
  const { user: me } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState<AdminTab>('users');

  const [users, setUsers] = useState<UserListItem[]>([]);
  const [invites, setInvites] = useState<TeacherInviteListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');

  const [editingUser, setEditingUser] = useState<UserListItem | null>(null);
  const [editRole, setEditRole] = useState<Role>('student');
  const [editActive, setEditActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [maxUses, setMaxUses] = useState('1');
  const [expiresAt, setExpiresAt] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [u, ti] = await Promise.all([usersApi.list(100, 0), teacherInvitesApi.list()]);
      setUsers(u);
      setInvites(ti);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить данные');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        `${u.first_name} ${u.last_name}`.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        String(u.id) === q
      );
    });
  }, [users, search, roleFilter]);

  if (me?.role !== 'admin') {
    return <div className="alert alert-error">Этот раздел доступен только администратору.</div>;
  }

  const openEditUser = (u: UserListItem) => {
    setEditingUser(u);
    setEditRole(u.role);
    setEditActive(u.is_active);
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    try {
      await usersApi.updateByAdmin(editingUser.id, {
        role: editRole,
        is_active: editActive,
      });
      notify('Пользователь обновлён');
      setEditingUser(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка обновления', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDeleteUser = async (u: UserListItem) => {
    if (!window.confirm(`Удалить пользователя ${u.email}?`)) return;
    try {
      await usersApi.remove([u.id]);
      notify('Пользователь удалён');
      await load();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Не удалось удалить (возможно, есть связанные курсы или логи)',
        'error',
      );
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingInvite(true);
    try {
      const created = await teacherInvitesApi.create({
        max_uses: maxUses ? Number(maxUses) : null,
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
      });
      notify('Код для преподавателя создан');
      try {
        await navigator.clipboard.writeText(created.token);
      } catch {
        // Буфер обмена может быть недоступен
      }
      setInviteOpen(false);
      setMaxUses('1');
      setExpiresAt('');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось создать код', 'error');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleToggleInvite = async (item: TeacherInviteListItem) => {
    try {
      await teacherInvitesApi.update(item.token, { is_active: !item.is_active });
      notify(item.is_active ? 'Код деактивирован' : 'Код активирован');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось изменить код', 'error');
    }
  };

  const handleDeleteInvite = async (item: TeacherInviteListItem) => {
    if (!window.confirm('Удалить код приглашения преподавателя?')) return;
    try {
      await teacherInvitesApi.remove(item.token);
      notify('Код удалён');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Не удалось удалить код', 'error');
    }
  };

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      notify('Скопировано');
    } catch {
      notify('Не удалось скопировать в буфер', 'error');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Администрирование</h1>
          <p className="page-subtitle">
            Роли, доступ пользователей и коды регистрации для новых преподавателей.
          </p>
        </div>
        {tab === 'invites' && (
          <button type="button" className="btn btn-primary" onClick={() => setInviteOpen(true)}>
            <Plus size={16} />
            Создать код преподавателя
          </button>
        )}
      </div>

      <div className="tabs">
        <button
          type="button"
          className={`tab ${tab === 'users' ? 'active' : ''}`}
          onClick={() => setTab('users')}
        >
          Пользователи ({users.length})
        </button>
        <button
          type="button"
          className={`tab ${tab === 'invites' ? 'active' : ''}`}
          onClick={() => setTab('invites')}
        >
          Инвайты преподавателей ({invites.length})
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      {tab === 'users' && (
        <div className="stack">
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <div className="search-wrap">
              <Search size={15} />
              <input
                className="input"
                type="search"
                placeholder="Поиск по имени, почте или ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="tabs-compact">
              {(
                [
                  ['all', 'Все'],
                  ['student', 'Ученики'],
                  ['teacher', 'Преподаватели'],
                  ['admin', 'Админы'],
                ] as Array<[RoleFilter, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`tab ${roleFilter === value ? 'active' : ''}`}
                  onClick={() => setRoleFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel" style={{ overflow: 'hidden' }}>
            {loading ? (
              <div className="empty-state">
                <p>Загружаем пользователей...</p>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="empty-state">
                <h3>Ничего не найдено</h3>
                <p>Сбросьте фильтр или измените поисковый запрос.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Пользователь</th>
                      <th>ID</th>
                      <th>Роль</th>
                      <th>Статус</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => {
                      const fullName = `${u.first_name} ${u.last_name}`;
                      const tone = pickTone(u.email);
                      return (
                        <tr key={u.id}>
                          <td>
                            <div className="person-cell">
                              <div className="avatar avatar-sm" style={{ background: tone.solid, color: '#fff' }}>
                                {initials(fullName)}
                              </div>
                              <div>
                                <strong>{fullName}</strong>
                                <span>{u.email}</span>
                              </div>
                            </div>
                          </td>
                          <td className="tabular" style={{ color: 'var(--ink-muted)' }}>{u.id}</td>
                          <td>
                            <span
                              className={
                                u.role === 'admin'
                                  ? 'badge badge-warn'
                                  : u.role === 'teacher'
                                    ? 'badge badge-accent'
                                    : 'badge badge-neutral'
                              }
                            >
                              {roleLabel(u.role)}
                            </span>
                          </td>
                          <td>
                            <span className={u.is_active ? 'badge badge-live' : 'badge badge-danger'}>
                              {u.is_active ? 'Активен' : 'Отключён'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div className="row" style={{ justifyContent: 'flex-end' }}>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditUser(u)}>
                                Изменить
                              </button>
                              {u.id !== me.id && (
                                <button
                                  type="button"
                                  className="btn btn-danger-ghost btn-icon"
                                  aria-label="Удалить"
                                  onClick={() => void handleDeleteUser(u)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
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

      {tab === 'invites' && (
        <div className="panel" style={{ overflow: 'hidden' }}>
          {loading ? (
            <div className="empty-state">
              <p>Загружаем коды...</p>
            </div>
          ) : invites.length === 0 ? (
            <div className="empty-state">
              <h3>Кодов ещё нет</h3>
              <p>Создайте код, чтобы новый пользователь при регистрации сразу получил роль преподавателя.</p>
              <button type="button" className="btn btn-primary" onClick={() => setInviteOpen(true)}>
                Создать код
              </button>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Токен</th>
                    <th>Использований</th>
                    <th>Истекает</th>
                    <th>Статус</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {invites.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="row">
                          <code style={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.token}
                          </code>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            aria-label="Скопировать токен"
                            onClick={() => void copyToken(item.token)}
                          >
                            <Copy size={14} />
                          </button>
                        </div>
                      </td>
                      <td className="tabular">
                        {item.used_count} / {item.max_uses ?? '∞'}
                      </td>
                      <td className="tabular" style={{ color: 'var(--ink-muted)' }}>
                        {formatDateTime(item.expires_at)}
                      </td>
                      <td>
                        <span className={item.is_active ? 'badge badge-live' : 'badge badge-neutral'}>
                          {item.is_active ? 'Активен' : 'Отключён'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleToggleInvite(item)}
                          >
                            {item.is_active ? 'Отключить' : 'Включить'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-icon"
                            aria-label="Удалить код"
                            onClick={() => void handleDeleteInvite(item)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {editingUser && (
        <Modal
          title={`${editingUser.first_name} ${editingUser.last_name}`}
          onClose={() => setEditingUser(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setEditingUser(null)}>
                Отмена
              </button>
              <button type="submit" form="edit-user-form" className="btn btn-primary" disabled={savingUser}>
                {savingUser ? 'Сохраняем...' : 'Сохранить'}
              </button>
            </>
          }
        >
          <form id="edit-user-form" className="stack-sm" onSubmit={handleSaveUser}>
            <div className="field">
              <label htmlFor="edit-role">Роль</label>
              <select
                id="edit-role"
                className="select"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as Role)}
              >
                <option value="student">Ученик</option>
                <option value="teacher">Преподаватель</option>
                <option value="admin">Администратор</option>
              </select>
            </div>
            <label className="row" style={{ cursor: 'pointer', marginTop: 4 }}>
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              <span>Аккаунт активен</span>
            </label>
          </form>
        </Modal>
      )}

      {inviteOpen && (
        <Modal
          title="Новый код преподавателя"
          onClose={() => setInviteOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setInviteOpen(false)}>
                Отмена
              </button>
              <button type="submit" form="create-ti-form" className="btn btn-primary" disabled={creatingInvite}>
                {creatingInvite ? 'Создаём...' : 'Создать'}
              </button>
            </>
          }
        >
          <form id="create-ti-form" className="stack-sm" onSubmit={handleCreateInvite}>
            <div className="field">
              <label htmlFor="ti-max">Максимум использований</label>
              <input
                id="ti-max"
                className="input"
                type="number"
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Пусто — без лимита"
              />
            </div>
            <div className="field">
              <label htmlFor="ti-exp">Действует до (необязательно)</label>
              <input
                id="ti-exp"
                className="input"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
