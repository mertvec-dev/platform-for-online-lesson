import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { coursesApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';

export function JoinCoursePage() {
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const { notify } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await coursesApi.joinByInvite(token.trim());
      notify('Вы присоединились к курсу');
      navigate('/courses');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось вступить по коду');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Вступить по коду</h1>
          <p className="page-subtitle">
            Вставьте код приглашения, который прислал преподаватель курса.
          </p>
        </div>
      </div>

      <div className="panel panel-pad" style={{ maxWidth: 520 }}>
        <form className="stack" onSubmit={handleSubmit}>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="field">
            <label htmlFor="invite-token">Код приглашения</label>
            <input
              id="invite-token"
              className="input mono"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Вставьте токен ссылки"
            />
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Подключаем...' : 'Присоединиться к курсу'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
