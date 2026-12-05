import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './layouts/AppShell';
import { AccountDetailPage } from './pages/AccountDetailPage';
import { AccountsPage } from './pages/AccountsPage';
import { DashboardPage } from './pages/DashboardPage';
import { GroupDetailPage } from './pages/GroupDetailPage';
import { GroupsPage } from './pages/GroupsPage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';

interface PlaceholderModuleProps {
  title: string;
  phase: string;
  description: string;
}

function ModuleRoadmapNotice({ title, phase, description }: PlaceholderModuleProps) {
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      <p className="card-subtitle">
        Scheduled for <strong>{phase}</strong> in the SRS implementation plan.
      </p>
      <p className="body-copy">{description}</p>
    </section>
  );
}

function ProtectedLayout({ children }: { children: ReactNode }) {
  const { user, initializing } = useAuth();

  if (initializing) {
    return (
      <div className="auth-layout">
        <p className="status-banner status-loading">Restoring session…</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <AppShell>{children}</AppShell>;
}

function GuestOnlyRoute({ children }: { children: ReactNode }) {
  const { user, initializing } = useAuth();

  if (initializing) {
    return (
      <div className="auth-layout">
        <p className="status-banner status-loading">Loading…</p>
      </div>
    );
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route
          path="/login"
          element={
            <GuestOnlyRoute>
              <LoginPage />
            </GuestOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnlyRoute>
              <RegisterPage />
            </GuestOnlyRoute>
          }
        />
        <Route
          path="/"
          element={
            <ProtectedLayout>
              <DashboardPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/groups"
          element={
            <ProtectedLayout>
              <GroupsPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/groups/:groupId"
          element={
            <ProtectedLayout>
              <GroupDetailPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedLayout>
              <ProfilePage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/accounts"
          element={
            <ProtectedLayout>
              <AccountsPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/accounts/:accountId"
          element={
            <ProtectedLayout>
              <AccountDetailPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/transactions"
          element={
            <ProtectedLayout>
              <ModuleRoadmapNotice
                title="Transactions & Double-Entry Ledger"
                phase="Phase 5"
                description="Immutable double-entry journal posting, approvals, and reversal workflows will be wired in Phase 5."
              />
            </ProtectedLayout>
          }
        />
        <Route
          path="/reconciliation"
          element={
            <ProtectedLayout>
              <ModuleRoadmapNotice
                title="External Statement Reconciliation"
                phase="Phase 8"
                description="CSV and XLSX statement imports, duplicate detection, and assisted transaction matching will be enabled in Phase 8."
              />
            </ProtectedLayout>
          }
        />
        <Route
          path="/reports"
          element={
            <ProtectedLayout>
              <ModuleRoadmapNotice
                title="Financial Reports & Statements"
                phase="Phase 9"
                description="Ledger-derived statements and CSV/PDF exports will be enabled once financial workflows are active."
              />
            </ProtectedLayout>
          }
        />
      </Routes>
    </AuthProvider>
  );
}

export default App;
