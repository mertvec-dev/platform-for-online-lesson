import type {
  AttendanceAnalyticsResponse,
  BreakoutStateResponse,
  ChatMessageListItem,
  CourseInviteRead,
  CourseListItem,
  CourseMembershipListItem,
  CourseRead,
  CourseTeacherListItem,
  LessonListItem,
  LessonLogListItem,
  LessonRead,
  LiveKitTokenResponse,
  MoveParticipantsResponse,
  RecordingUrlResponse,
  Role,
  TeacherInviteListItem,
  TeacherInviteRead,
  TokenPair,
  UserListItem,
  UserRead,
} from '../types/api';
import { apiRequest } from './client';

export const authApi = {
  register: (data: {
    email: string;
    password: string;
    first_name: string;
    last_name: string;
    teacher_invite_token?: string | null;
  }) => apiRequest<null>('/auth/register', { method: 'POST', body: data, skipAuth: true }),

  verify: (data: { email: string; code: string }) =>
    apiRequest<TokenPair>('/auth/verify', { method: 'POST', body: data, skipAuth: true }),

  login: (data: { email: string; password: string }) =>
    apiRequest<TokenPair>('/auth/login', { method: 'POST', body: data, skipAuth: true }),

  logout: () => apiRequest<null>('/auth/logout', { method: 'POST', skipRefresh: true }),
};

export const usersApi = {
  me: () => apiRequest<UserRead>('/users/me'),
  updateMe: (data: { first_name?: string; last_name?: string }) =>
    apiRequest<UserRead>('/users/me', { method: 'PATCH', body: data }),
  list: (limit = 100, offset = 0) =>
    apiRequest<UserListItem[]>(`/users/?limit=${limit}&offset=${offset}`),
  updateByAdmin: (
    userId: number,
    data: {
      first_name?: string;
      last_name?: string;
      email?: string;
      role?: Role;
      is_active?: boolean;
    },
  ) => apiRequest<UserRead>(`/users/${userId}`, { method: 'PATCH', body: data }),
  setActive: (userIds: number[], isActive: boolean) =>
    apiRequest<null>('/users/set-active', {
      method: 'POST',
      body: { user_ids: userIds, is_active: isActive },
    }),
  remove: (userIds: number[]) =>
    apiRequest<null>('/users/delete', {
      method: 'POST',
      body: { user_ids: userIds },
    }),
};

export const teacherInvitesApi = {
  list: () => apiRequest<TeacherInviteListItem[]>('/admin/teacher-invites/'),
  create: (data: { max_uses?: number | null; expires_at?: string | null }) =>
    apiRequest<TeacherInviteRead>('/admin/teacher-invites/', { method: 'POST', body: data }),
  update: (
    token: string,
    data: { is_active?: boolean; max_uses?: number | null; expires_at?: string | null },
  ) =>
    apiRequest<TeacherInviteRead>(`/admin/teacher-invites/${encodeURIComponent(token)}`, {
      method: 'PATCH',
      body: data,
    }),
  remove: (token: string) =>
    apiRequest<null>(`/admin/teacher-invites/${encodeURIComponent(token)}`, {
      method: 'DELETE',
    }),
};

export const coursesApi = {
  my: () => apiRequest<CourseListItem[]>('/courses/my'),
  get: (slug: string) => apiRequest<CourseRead>(`/courses/${encodeURIComponent(slug)}`),
  create: (data: { title: string; description: string }) =>
    apiRequest<CourseRead>('/courses/create', { method: 'POST', body: data }),
  update: (
    slug: string,
    data: { title?: string; description?: string; is_active?: boolean },
  ) =>
    apiRequest<CourseRead>(`/courses/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: data,
    }),
  remove: (slug: string) =>
    apiRequest<null>(`/courses/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
  joinByInvite: (token: string) =>
    apiRequest<null>('/invites/join', { method: 'POST', body: { token } }),

  messages: (slug: string, beforeId?: number, lessonId?: number) => {
    const params = new URLSearchParams();
    if (beforeId) params.set('before_id', String(beforeId));
    if (lessonId) params.set('lesson_id', String(lessonId));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<ChatMessageListItem[]>(
      `/courses/${encodeURIComponent(slug)}/messages${qs}`,
    );
  },

  members: (slug: string) =>
    apiRequest<CourseMembershipListItem[]>(`/courses/${encodeURIComponent(slug)}/members`),
  removeMembers: (slug: string, userIds: number[]) =>
    apiRequest<null>(`/courses/${encodeURIComponent(slug)}/members`, {
      method: 'DELETE',
      body: { user_ids: userIds },
    }),

  teachers: (slug: string) =>
    apiRequest<CourseTeacherListItem[]>(`/courses/${encodeURIComponent(slug)}/teachers`),
  addTeachers: (slug: string, userIds: number[]) =>
    apiRequest<CourseTeacherListItem[]>(`/courses/${encodeURIComponent(slug)}/teachers`, {
      method: 'POST',
      body: { user_ids: userIds },
    }),
  removeTeachers: (slug: string, userIds: number[]) =>
    apiRequest<null>(`/courses/${encodeURIComponent(slug)}/teachers`, {
      method: 'DELETE',
      body: { user_ids: userIds },
    }),

  getInvite: (slug: string) =>
    apiRequest<CourseInviteRead>(`/courses/${encodeURIComponent(slug)}/invite`),
  createInvite: (slug: string, data: { max_uses?: number | null; expires_at?: string | null }) =>
    apiRequest<CourseInviteRead>(`/courses/${encodeURIComponent(slug)}/invite`, {
      method: 'POST',
      body: data,
    }),
  updateInvite: (
    slug: string,
    data: { is_active?: boolean; max_uses?: number | null; expires_at?: string | null },
  ) =>
    apiRequest<null>(`/courses/${encodeURIComponent(slug)}/invite`, {
      method: 'PATCH',
      body: data,
    }),
  deleteInvite: (slug: string) =>
    apiRequest<null>(`/courses/${encodeURIComponent(slug)}/invite`, {
      method: 'DELETE',
    }),
};

export const lessonsApi = {
  list: (slug: string, limit = 50, offset = 0) =>
    apiRequest<LessonListItem[]>(
      `/courses/${encodeURIComponent(slug)}/lessons?limit=${limit}&offset=${offset}`,
    ),
  get: (slug: string, lessonId: number) =>
    apiRequest<LessonRead>(`/courses/${encodeURIComponent(slug)}/lessons/${lessonId}`),
  create: (
    slug: string,
    data: {
      title: string;
      description: string;
      max_participants: number;
      scheduled_at: string;
    },
  ) =>
    apiRequest<LessonRead>(`/courses/${encodeURIComponent(slug)}/lessons`, {
      method: 'POST',
      body: data,
    }),
  update: (
    slug: string,
    lessonId: number,
    data: {
      title?: string;
      description?: string;
      max_participants?: number;
      scheduled_at?: string;
    },
  ) =>
    apiRequest<LessonRead>(`/courses/${encodeURIComponent(slug)}/lessons/${lessonId}`, {
      method: 'PATCH',
      body: data,
    }),
  start: (slug: string, lessonId: number) =>
    apiRequest<LessonRead>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/start`,
      { method: 'POST', body: {} },
    ),
  end: (slug: string, lessonId: number) =>
    apiRequest<LessonRead>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/end`,
      { method: 'POST', body: {} },
    ),
  remove: (slug: string, lessonId: number) =>
    apiRequest<null>(`/courses/${encodeURIComponent(slug)}/lessons/${lessonId}`, {
      method: 'DELETE',
    }),
  token: (slug: string, lessonId: number, options?: { preview?: boolean; group?: string }) => {
    const params = new URLSearchParams();
    if (options?.preview) params.set('preview', 'true');
    if (options?.group) params.set('group', options.group);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<LiveKitTokenResponse>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/token${qs}`,
    );
  },
  logs: (slug: string, lessonId: number) =>
    apiRequest<LessonLogListItem[]>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/logs`,
    ),
  recording: (slug: string, lessonId: number) =>
    apiRequest<RecordingUrlResponse>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/recording`,
    ),

  breakoutState: (slug: string, lessonId: number) =>
    apiRequest<BreakoutStateResponse>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/breakout/state`,
    ),
  breakoutMove: (
    slug: string,
    lessonId: number,
    data: { user_ids: number[]; group: string; kick_from_previous?: boolean },
  ) =>
    apiRequest<MoveParticipantsResponse>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/breakout/move`,
      { method: 'POST', body: data },
    ),
  breakoutRecallAll: (slug: string, lessonId: number) =>
    apiRequest<MoveParticipantsResponse>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/breakout/recall-all`,
      { method: 'POST' },
    ),
  breakoutLowerHands: (slug: string, lessonId: number, group = 'main') =>
    apiRequest<{ lesson_id: number; group: string; room_name: string; lowered_count: number }>(
      `/courses/${encodeURIComponent(slug)}/lessons/${lessonId}/breakout/lower-hands`,
      { method: 'POST', body: { group } },
    ),
};

export interface AttendanceQuery {
  course_id?: number;
  lesson_id?: number;
  date_from?: string;
  date_to?: string;
  search?: string;
  include_open?: boolean;
  min_duration_minutes?: number;
  threshold_mode?: 'all' | 'passed' | 'below';
  sort_by?: 'total_seconds' | 'lessons_count' | 'last_joined_at' | 'name';
  sort_dir?: 'asc' | 'desc';
}

export const analyticsApi = {
  attendance: (query: AttendanceQuery = {}) => {
    const params = new URLSearchParams();
    if (query.course_id) params.set('course_id', String(query.course_id));
    if (query.lesson_id) params.set('lesson_id', String(query.lesson_id));
    if (query.date_from) params.set('date_from', query.date_from);
    if (query.date_to) params.set('date_to', query.date_to);
    if (query.search?.trim()) params.set('search', query.search.trim());
    if (query.include_open !== undefined) params.set('include_open', String(query.include_open));
    if (query.min_duration_minutes !== undefined) {
      params.set('min_duration_minutes', String(query.min_duration_minutes));
    }
    if (query.threshold_mode) params.set('threshold_mode', query.threshold_mode);
    if (query.sort_by) params.set('sort_by', query.sort_by);
    if (query.sort_dir) params.set('sort_dir', query.sort_dir);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<AttendanceAnalyticsResponse>(`/analytics/attendance${qs}`);
  },
};
