import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ScrollToTop } from './components/public/ScrollToTop';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './layouts/AppShell';
import { AboutPage } from './pages/AboutPage';
import { AccountDetailPage } from './pages/AccountDetailPage';
import { AccountsPage } from './pages/AccountsPage';
import { ContactPage } from './pages/ContactPage';
import { DashboardPage } from './pages/DashboardPage';
import { FaqPage } from './pages/FaqPage';
import { FeaturesPage } from './pages/FeaturesPage';
import { GroupDetailPage } from './pages/GroupDetailPage';
import { GroupsPage } from './pages/GroupsPage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { ReportsPage } from './pages/ReportsPage';
import { TermsPage } from './pages/TermsPage';
import { TransactionsPage } from './pages/TransactionsPage';

function ProtectedLayout() {
  const { user, initializing, sessionError, retrySession } = useAuth();

  if (initializing) {
    return (
      <div className="auth-layout">
        <p className="status-banner status-loading">Restoring session…</p>
      </div>
    );
  }

  if (!user && sessionError) {
    return (
      <div className="auth-layout">
        <div className="auth-card card">
          <div className="status-banner status-error" role="alert">
            {sessionError}
          </div>
          {retrySession && (
            <button
              type="button"
              className="btn btn-full"
              onClick={() => void retrySession()}
            >
              Retry Session
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function GuestOnlyRoute() {
  const { user, initializing } = useAuth();

  if (initializing) {
    return (
      <div className="auth-layout">
        <p className="status-banner status-loading">Loading…</p>
      </div>
    );
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ScrollToTop />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/features" element={<FeaturesPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/faq" element={<FaqPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route element={<GuestOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
        <Route element={<ProtectedLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/groups" element={<GroupsPage />} />
          <Route path="/groups/:groupId" element={<GroupDetailPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/accounts/:accountId" element={<AccountDetailPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/reconciliation" element={<ReportsPage mode="reconciliation" />} />
          <Route path="/reports" element={<ReportsPage mode="reports" />} />
          <Route path="/notifications" element={<NotificationsPage />} />
        </Route>
      </Routes>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
