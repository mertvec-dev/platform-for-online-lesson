import type { LessonStatus, Role } from '../types/api';

export function roleLabel(role: Role): string {
  switch (role) {
    case 'admin':
      return 'Администратор';
    case 'teacher':
      return 'Преподаватель';
    default:
      return 'Ученик';
  }
}

export function lessonStatusLabel(status: LessonStatus): string {
  switch (status) {
    case 'running':
      return 'Идёт сейчас';
    case 'ended':
      return 'Завершён';
    default:
      return 'Запланирован';
  }
}

export function lessonStatusBadge(status: LessonStatus): string {
  switch (status) {
    case 'running':
      return 'badge badge-live';
    case 'ended':
      return 'badge badge-neutral';
    default:
      return 'badge badge-accent';
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs} с`;
  return `${mins} мин ${secs} с`;
}

export function toLocalInputValue(iso?: string): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const ACCENT_PALETTE = [
  { solid: '#1b4d3e', soft: '#e7f0ec' },
  { solid: '#6e323c', soft: '#f4e9eb' },
  { solid: '#2b4764', soft: '#e8eef3' },
  { solid: '#7c5823', soft: '#f5efe5' },
  { solid: '#474363', soft: '#eeedf3' },
  { solid: '#3d5245', soft: '#eaece9' },
];

export function pickTone(seed: string | number): { solid: string; soft: string } {
  const str = String(seed);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return ACCENT_PALETTE[hash % ACCENT_PALETTE.length];
}

export function formatShortDateParts(iso: string): { day: string; month: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { day: '--', month: '', time: '' };
  return {
    day: date.toLocaleDateString('ru-RU', { day: '2-digit' }),
    month: date.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', ''),
    time: date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
  };
}
