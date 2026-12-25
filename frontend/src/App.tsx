import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell, GuestShell } from './components/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { AdminPage } from './pages/AdminPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthPage } from './pages/AuthPage';
import { CourseDetailPage } from './pages/CourseDetailPage';
import { CoursesPage } from './pages/CoursesPage';
import { HomePage } from './pages/HomePage';
import { HelpPage, PrivacyPage, TermsPage } from './pages/InfoPages';
import { JoinCoursePage } from './pages/JoinCoursePage';
import { LessonRoomPage } from './pages/LessonRoomPage';
import { ProfilePage } from './pages/ProfilePage';

function LoadingScreen() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', color: 'var(--ink-muted)' }}>
      Загружаем...
    </div>
  );
}

function ProtectedShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/auth" replace />;
  return <AppShell>{children}</AppShell>;
}

function ProtectedFullscreen({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

// Главная, справка и правовые страницы доступны и гостям, и вошедшим пользователям.
function PublicOrShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  return user ? <AppShell>{children}</AppShell> : <GuestShell>{children}</GuestShell>;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  return (
    <Routes>
      <Route
        path="/"
        element={
          <PublicOrShell>
            <HomePage />
          </PublicOrShell>
        }
      />
      <Route
        path="/auth"
        element={!loading && user ? <Navigate to="/" replace /> : <AuthPage />}
      />
      <Route
        path="/help"
        element={
          <PublicOrShell>
            <HelpPage />
          </PublicOrShell>
        }
      />
      <Route
        path="/legal/terms"
        element={
          <PublicOrShell>
            <TermsPage />
          </PublicOrShell>
        }
      />
      <Route
        path="/legal/privacy"
        element={
          <PublicOrShell>
            <PrivacyPage />
          </PublicOrShell>
        }
      />
      <Route
        path="/courses"
        element={
          <ProtectedShell>
            <CoursesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/analytics"
        element={
          <ProtectedShell>
            <AnalyticsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/join"
        element={
          <ProtectedShell>
            <JoinCoursePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedShell>
            <ProfilePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedShell>
            <AdminPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/courses/:slug"
        element={
          <ProtectedShell>
            <CourseDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/courses/:slug/lessons/:lessonId/room"
        element={
          <ProtectedFullscreen>
            <LessonRoomPage />
          </ProtectedFullscreen>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
