import { Route, Routes } from 'react-router-dom';
import { AppShell } from './layouts/AppShell';
import { FoundationStatusPage } from './pages/FoundationStatusPage';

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

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<FoundationStatusPage />} />
        <Route
          path="/groups"
          element={
            <ModuleRoadmapNotice
              title="My Groups"
              phase="Phase 3"
              description="Group creation, invitations, membership approvals, and role-scoped group switching will be connected to NestJS endpoints in Phase 3."
            />
          }
        />
        <Route
          path="/accounts"
          element={
            <ModuleRoadmapNotice
              title="Financial Accounts"
              phase="Phase 4"
              description="Independent group financial accounts (Fundraising, Share-Based Savings, Savings & Lending, Welfare, Custom) with account-level permissions will be enabled in Phase 4."
            />
          }
        />
        <Route
          path="/transactions"
          element={
            <ModuleRoadmapNotice
              title="Transactions & Double-Entry Ledger"
              phase="Phase 5"
              description="Immutable double-entry journal posting, approvals, and reversal workflows will be wired in Phase 5."
            />
          }
        />
        <Route
          path="/reconciliation"
          element={
            <ModuleRoadmapNotice
              title="External Statement Reconciliation"
              phase="Phase 8"
              description="CSV and XLSX statement imports, duplicate detection, and assisted transaction matching will be enabled in Phase 8."
            />
          }
        />
        <Route
          path="/reports"
          element={
            <ModuleRoadmapNotice
              title="Financial Reports & Statements"
              phase="Phase 9"
              description="Ledger-derived statements and CSV/PDF exports will be enabled once financial workflows are active."
            />
          }
        />
      </Routes>
    </AppShell>
  );
}

export default App;
