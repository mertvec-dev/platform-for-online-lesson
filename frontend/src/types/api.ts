export type Role = 'student' | 'teacher' | 'admin';

export type LessonStatus = 'scheduled' | 'running' | 'ended';

export interface ApiResponse<T> {
  is_success: boolean;
  message: string;
  status_code: number;
  data: T;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface UserRead {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserListItem {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  role: Role;
  is_active: boolean;
}

export interface CourseRead {
  id: number;
  created_by_user_id: number;
  title: string;
  description: string;
  slug: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CourseListItem {
  id: number;
  title: string;
  slug: string;
  is_active: boolean;
  created_at: string;
}

export interface LessonRead {
  id: number;
  course_id: number;
  title: string;
  description: string;
  max_participants: number;
  status: LessonStatus;
  scheduled_at: string;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LessonListItem {
  id: number;
  course_id: number;
  title: string;
  status: LessonStatus;
  scheduled_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface LessonLogListItem {
  id: number;
  lesson_id: number;
  user_id: number;
  session_id: string | null;
  joined_at: string;
  left_at: string | null;
  duration_seconds: number | null;
}

export interface RecordingUrlResponse {
  url: string;
  lesson_id: number;
}

export interface LiveKitTokenResponse {
  token: string;
  room_name: string;
  group: string;
  ws_url: string;
}

export interface BreakoutParticipantInfo {
  user_id: number;
  first_name: string;
  last_name: string;
  group: string;
  online: boolean;
  hand_raised: boolean;
}

export interface BreakoutStateResponse {
  lesson_id: number;
  groups: string[];
  assignments: Record<string, string>;
  participants: BreakoutParticipantInfo[];
}

export interface MoveParticipantsResponse {
  lesson_id: number;
  group: string;
  room_name: string;
  moved_user_ids: number[];
  ws_url: string;
}

export interface CourseInviteRead {
  id: number;
  course_id: number;
  created_by_user_id: number;
  token: string;
  is_active: boolean;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CourseMembershipListItem {
  id: number;
  course_id: number;
  user_id: number;
  is_active: boolean;
  joined_at: string;
}

export interface CourseTeacherListItem {
  id: number;
  course_id: number;
  user_id: number;
  created_at: string;
}

export interface TeacherInviteRead {
  id: number;
  token: string;
  created_by_user_id: number | null;
  is_active: boolean;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TeacherInviteListItem {
  id: number;
  token: string;
  is_active: boolean;
  used_count: number;
  max_uses: number | null;
  expires_at: string | null;
}

export interface ChatMessageListItem {
  id: number;
  lesson_id?: number | null;
  author_id: number;
  author_name?: string;
  text: string;
  created_at: string;
}

export interface RoomSwitchEvent {
  type: 'room_switch';
  lesson_id: number;
  group: string;
  room_name: string;
  ws_url: string;
  token: string;
}

export interface AnalyticsCourseOption {
  id: number;
  slug: string;
  title: string;
}

export interface AnalyticsLessonOption {
  id: number;
  course_id: number;
  title: string;
  scheduled_at: string;
  status: LessonStatus;
}

export interface AttendanceSummary {
  total_lessons: number;
  unique_students: number;
  total_sessions: number;
  open_sessions: number;
  total_seconds: number;
  avg_session_seconds: number;
}

export interface StudentAttendanceRow {
  user_id: number;
  first_name: string;
  last_name: string;
  email: string;
  lessons_count: number;
  sessions_count: number;
  total_seconds: number;
  avg_duration_seconds: number;
  first_joined_at: string;
  last_joined_at: string;
  meets_threshold: boolean | null;
}

export interface AttendanceSessionRow {
  id: number;
  lesson_id: number;
  lesson_title: string;
  course_id: number;
  course_slug: string;
  course_title: string;
  user_id: number;
  first_name: string;
  last_name: string;
  email: string;
  session_id: string | null;
  joined_at: string;
  left_at: string | null;
  duration_seconds: number | null;
}

export interface AttendanceAnalyticsResponse {
  is_admin: boolean;
  courses: AnalyticsCourseOption[];
  lessons: AnalyticsLessonOption[];
  summary: AttendanceSummary;
  students: StudentAttendanceRow[];
  sessions: AttendanceSessionRow[];
}
