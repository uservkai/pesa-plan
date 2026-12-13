# Pesa-plan Database Design

## 1. Database & ORM

- **Database:** PostgreSQL
- **ORM:** Prisma (`6.19.3`)
- **Schema file:** `apps/api/prisma/schema.prisma`

## 2. Schema Standards

- **Primary keys:** UUID (`@db.Uuid` with `@default(uuid())`) across all domain entities.
- **Monetary fields:** `@db.Decimal(19, 4)` for amounts; `@db.Decimal(8, 4)` for interest rates.
- **Timestamps:** UTC `TIMESTAMPTZ(3)` (`@db.Timestamptz(3)`). UI presentation defaults to `Africa/Nairobi` (EAT) or the user's configured timezone.
- **Referential integrity:** `onDelete: Restrict` on financial and audit tables to ensure historical financial data cannot be silently erased when users leave or accounts close.

## 3. Entity Groups

1. **Identity & Sessions:** `User`, `UserSession`, `PasswordResetToken`
2. **Groups & RBAC:** `Group`, `Role`, `Permission`, `RolePermission`, `GroupMembership`, `GroupInvitation`, `MembershipRequest`
3. **Financial Accounts:** `FinancialAccount`, `AccountConfiguration`, `AccountMembership`, `AccountPermissionOverride`, `FinancialPeriod`
4. **Double-Entry Ledger:** `LedgerAccount`, `FinancialTransaction`, `JournalEntry`, `JournalLine`, `TransactionReference`, `TransactionAttachment`
5. **Fundraising:** `FundraisingCampaign`, `Pledge`, `Contribution`
6. **Share-Based Savings:** `ShareConfiguration`, `MemberShareholding`, `ShareTransaction`, `Distribution`, `DistributionAllocation`
7. **Savings & Lending:** `SavingsRecord`, `LoanConfiguration`, `LoanApplication`, `Loan`, `LoanSchedule`, `InterestAssessment`, `LoanRepayment`
8. **Welfare, Expenses & Approvals:** `WelfareRequest`, `Expense`, `ApprovalRule`, `ApprovalRequest`, `ApprovalDecision`
9. **Reconciliation:** `ExternalStatement`, `ExternalStatementTransaction`, `ReconciliationSession`, `ReconciliationMatch`
10. **Files, Audit & Notifications:** `UploadedFile`, `AuditLog`, `Notification`, `SystemSetting`

## 4. Core relationships

```mermaid
erDiagram
  USER ||--o{ GROUP_MEMBERSHIP : has
  GROUP ||--o{ GROUP_MEMBERSHIP : has
  GROUP ||--o{ FINANCIAL_ACCOUNT : owns
  FINANCIAL_ACCOUNT ||--o{ ACCOUNT_MEMBERSHIP : grants
  FINANCIAL_ACCOUNT ||--o{ FINANCIAL_TRANSACTION : records
  FINANCIAL_TRANSACTION ||--o{ JOURNAL_ENTRY : posts
  JOURNAL_ENTRY ||--|{ JOURNAL_LINE : balances
  FINANCIAL_ACCOUNT ||--o{ EXTERNAL_STATEMENT : receives
  EXTERNAL_STATEMENT ||--o{ EXTERNAL_STATEMENT_TRANSACTION : contains
  RECONCILIATION_SESSION ||--o{ RECONCILIATION_MATCH : produces
  FINANCIAL_TRANSACTION ||--o{ RECONCILIATION_MATCH : matched_by
```

## 5. Migrations

Seven migrations are committed in `apps/api/prisma/migrations/` (init, integration/idempotency, share enums, shares/loan integration, group official positions, contact submissions, account-deletion lifecycle).

```powershell
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:dev      # development
npm run prisma:migrate:deploy   # staging / production
npm run prisma:seed             # system roles and permissions
```

`apps/api/prisma/verify-restored-db.ts` is a read-only integrity check used after database restores (see `docs/recovery-runbook.md`).
