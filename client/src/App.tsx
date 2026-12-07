import * as React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { AppShell } from '@/components/Shell/app-sidebar';
import { useApp } from '@/lib/app-context';
import { LoginPage } from '@/pages/login';
import { TodayPage } from '@/pages/today';
import { AllTasksPage } from '@/pages/all-tasks';
import { CalendarPage } from '@/pages/calendar';
import { InboxPage } from '@/pages/inbox';
import { ProjectsPage } from '@/pages/projects';
import { ProjectDetailPage } from '@/pages/project-detail';
import { TaskDetailPage } from '@/pages/task-detail';
import { NotePage } from '@/pages/note';
import { NotesPage } from '@/pages/notes';
import { LogsPage } from '@/pages/logs';
import { SearchPage } from '@/pages/search';
import { SettingsPage } from '@/pages/settings';
import { TrashPage } from '@/pages/trash';

function FullScreenLoading({ label = '正在加载…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="size-2 animate-pulse rounded-full bg-primary" />
        {label}
      </div>
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, initialised } = useApp();
  const location = useLocation();
  if (!initialised) return <FullScreenLoading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

export default function App() {
  const { user, initialised } = useApp();

  return (
    <Routes>
      <Route
        path="/login"
        element={initialised && user ? <Navigate to="/today" replace /> : <LoginPage />}
      />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Navigate to="/today" replace />} />
        <Route path="/today" element={<TodayPage />} />
        <Route path="/tasks" element={<AllTasksPage />} />
        <Route path="/notes" element={<NotesPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/inbox" element={<InboxPage />} />
        <Route path="/ideas" element={<Navigate to="/inbox" replace />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/project/:uid" element={<ProjectDetailPage />} />
        <Route path="/task/:uid" element={<TaskDetailPage />} />
        <Route path="/note/:uid" element={<NotePage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/trash" element={<TrashPage />} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Route>
    </Routes>
  );
}
