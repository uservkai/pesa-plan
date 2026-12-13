# Pesa-plan Architecture Documentation

## 1. Architectural Style

Pesa-plan is implemented as a **modular monolith** backed by a single PostgreSQL database and a decoupled React Single-Page Application (SPA):

- `apps/api`: NestJS REST API (`TypeScript`, CommonJS target) organized by business domain modules.
- `apps/web`: React + Vite + TypeScript SPA communicating exclusively with `/api/v1/*`.
- `apps/api/prisma`: Single source of truth for the relational PostgreSQL schema, migrations, and system seeds.

## 2. Core Domain Hierarchy

```text
User (single platform identity)
 └── GroupMembership (role + status per group)
      └── Group (tenant boundary)
           └── FinancialAccount (FUNDRAISING | SHARE_SAVINGS | SAVINGS_LENDING | WELFARE_EMERGENCY | CUSTOM)
                ├── AccountMembership & AccountPermissionOverride
                ├── FinancialTransaction ──▶ JournalEntry ──▶ JournalLine[]
                └── Domain Entities (Pledges, Contributions, Shares, Loans, Expenses, Reconciliation)
```

## 3. Confirmed Phase 1 Architectural Decisions

1. **Non-custodial boundary:** Pesa-plan does not hold deposits, run pooled wallets, or execute external money transfers in the MVP.
2. **Financial math:** Monetary values use PostgreSQL `DECIMAL(19, 4)` and `decimal.js` / Prisma `Decimal`. JavaScript `number` arithmetic is prohibited for monetary calculations.
3. **MVP account types:** Fundraising/Harambee, Share-Based Savings, Savings & Lending, plus basic Welfare/Emergency and Custom account types built on the shared transaction/ledger/approval core. Specialized Merry-Go-Round rotation scheduling is deferred post-MVP per SRS §3.2.
4. **Testing:** Jest is used exclusively across both backend and frontend (`ts-jest`, `@nestjs/testing`, `supertest`, `@testing-library/react`).
5. **Storage abstraction:** Private local filesystem storage (`STORAGE_PROVIDER=local`) for development; S3-compatible private object storage (Cloudflare R2 via `STORAGE_PROVIDER=s3` or `r2`) required in production.
6. **Authentication extensibility:** MFA is deferred in MVP, with `User.mfaEnabled` and `User.mfaMethod` reserved in the schema for clean Phase 2+ extension.

## 4. Implementation Phases

- **Phase 1 (Current):** Monorepo, Prisma schema, NestJS + Swagger shell, React + Vite shell, Jest & build verification.
- **Phase 2:** Authentication, sessions, password recovery, user profiles.
- **Phase 3:** Groups, invitations, membership requests, group roles, group switcher.
- **Phase 4:** Financial accounts, configuration, account-level permissions, contribution visibility.
- **Phase 5:** Double-entry ledger posting, reversals, audit logging.
- **Phases 6–10:** Fundraising, savings/shares/lending, reconciliation, full UI, comprehensive E2E tests, and deployment.
