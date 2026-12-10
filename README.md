# Pesa-plan

**Deployed Group Financial Management, Accountability, and Reconciliation Platform**

Pesa-plan is a deployed, non-custodial, multi-tenant financial management platform built for informal groups, chamas, and organised collectives (with `KES` and `Africa/Nairobi` defaults). Actual funds remain in external bank, M-Pesa, or cash arrangements; Pesa-plan records, tracks, and reconciles financial activity, memberships, approvals, and accountability reports without acting as a payment processor or custodian.

## Live Deployment

- **Frontend (Vercel):** https://pesa-plan.vercel.app/
- **Backend (Render):** https://pesa-plan.onrender.com
- **API Health Check:** https://pesa-plan.onrender.com/api/v1/health
- **Swagger / OpenAPI Docs:** https://pesa-plan.onrender.com/api/docs

> **Non-custodial model:** Pesa-plan does not hold, move, or process member money. All cash remains in the group's external bank accounts, mobile money (M-Pesa), or cash box. Every posted internal entry is backed by an immutable double-entry ledger and reconciled against external statements.

## Implemented Features

- **Authentication & Sessions:** User registration, login with password show/hide toggle, JWT access tokens, `httpOnly` refresh-token cookie rotation (`pesa_refresh_token`), session tracking (`UserSession`), logout, logout-all, and password reset workflows.
- **Groups, Memberships & Governance:** Group creation, email/phone/code invitations, membership requests, active group switching, role-based access control (`OWNER`, `CHAIRPERSON`, `TREASURER`, `SECRETARY`, `AUDITOR`, `MEMBER`), separate official positions (`CHAIRPERSON`, `TREASURER`, `SECRETARY`, etc. — assignable without surrendering ownership), and dedicated ownership transfer.
- **Financial Accounts & Access Control:** Account creation across `FUNDRAISING`, `SHARE_SAVINGS`, `SAVINGS_LENDING`, `WELFARE_EMERGENCY`, and `CUSTOM` types; group-member account visibility with optional per-account `AccountMembership` roles and permission overrides; account deactivation/closure, reopening with audit reason, and deletion protection on active accounts.
- **Double-Entry Ledger & Audit Trail:** Account-scoped chart of accounts, `DRAFT` → `SUBMITTED` → `POSTED` transaction lifecycle, atomic balanced journal lines (`DECIMAL(19, 4)` + `decimal.js`), immutable posted entries with reversal transactions, idempotency protection, and immutable `AuditLog` records.
- **Fundraising / Harambee:** Campaign creation, member pledges, contribution tracking, and ledger posting.
- **Share-Based Savings & Investment Pool:** Share purchases and redemptions, periodic contribution schedules and obligations (`WEEKLY`, `FORTNIGHTLY`, `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`, `ANNUAL`, `CUSTOM`), advance/partial prepayments, configurable penalties and waivers, time-weighted (`TIME_WEIGHTED_SHARES`) and configurable return distributions, loan-offset settlements, and pool cash-availability checks (`1000`/`1100` cash accounts).
- **Savings & Lending:** Member savings deposits and withdrawals, loan eligibility checks, loan applications, approval reviews, optional `SHARE_SAVINGS` funding-pool integration, disbursements, interest assessments (crediting `2210` Due to Funding Pool on pool-funded loans), and principal/interest repayments.
- **Expenses, Approvals & Welfare:** Expense submission and approval workflows (with self-approval separation) and welfare/emergency assistance requests linked to disbursements.
- **External Statement Reconciliation:** Statement upload/parsing (CSV/JSON), transaction matching, duplicate/discrepancy detection, and reconciliation status tracking.
- **Reporting, Notifications & Integrity Controls:** Ledger summaries, financial report exports, in-app notifications (`NotificationsModule`), request throttling, Helmet security headers, and strict DTO validation.

## Technology Stack

- **Architecture:** Modular monolith (NestJS REST API + React SPA)
- **Frontend:** React, Vite, TypeScript (`apps/web`), deployed on **Vercel**
- **Backend:** NestJS, TypeScript (`apps/api`), deployed on **Render**
- **Database & ORM:** PostgreSQL + Prisma (`apps/api/prisma/schema.prisma`), hosted on **Neon**
- **Financial Precision:** `DECIMAL(19, 4)` in PostgreSQL + `decimal.js` / Prisma `Decimal` in TypeScript (no binary floating-point arithmetic for money)
- **Testing:** Jest, Supertest, and React Testing Library (`apps/api` and `apps/web`)
- **API Documentation:** Swagger / OpenAPI (`/api/docs`)

## Node.js Compatibility

- **Supported engines:** Node.js `>= 22.0.0` and npm `>= 10.0.0` (`.nvmrc` pinned to `24`).

## Screenshots

No genuine application screenshot is currently committed in this repository; an application screenshot still needs to be captured from the running frontend and added under `docs/screenshots/`.

## Windows Local Setup (PowerShell)

### Prerequisites

1. **Node.js LTS** (`>= 22.0.0`) and **npm** (`>= 10.0.0`)
2. **Git**
3. **PostgreSQL** (local PostgreSQL 16+ or a Neon/hosted PostgreSQL connection string)

### Setup Steps

```powershell
# 1. Clone the repository and enter the workspace
git clone <repository-url>
Set-Location pesa-plan

# 2. Install workspace dependencies
npm install

# 3. Configure environment variables
Copy-Item .env.example .env
# Edit .env (and optionally apps/api/.env) with your local values
```

Required environment variables (see [`.env.example`](.env.example); never commit real secrets):

- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — strong random access-token secret (required in production)
- `JWT_REFRESH_SECRET` — strong random refresh-token secret (required in production)
- `CORS_ORIGINS` — comma-separated allowed frontend origins (e.g. `http://localhost:5173`)
- `VITE_API_URL` — public API base URL for the Vite frontend (e.g. `http://localhost:3000/api/v1`)
- `API_PORT` / `PORT` — API listening port (defaults to `3000`)

```powershell
# 4. Validate Prisma schema, generate Prisma Client, and apply migrations
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:dev

# 5. Seed system roles and permissions
npm run prisma:seed

# 6. Start the API and Web frontend in separate PowerShell terminals
npm run dev:api
npm run dev:web
```

Local URLs:
- Frontend: `http://localhost:5173`
- API: `http://localhost:3000/api/v1`
- Swagger docs: `http://localhost:3000/api/docs`

### Useful Workspace Commands

| Command | Description |
| --- | --- |
| `npm run typecheck` | Run TypeScript type checking in `apps/api` and `apps/web` |
| `npm run build` | Build both `apps/api` and `apps/web` |
| `npm run test:api` | Run API Jest unit tests (`apps/api/src/**/*.spec.ts`) |
| `npm run test:api:e2e` | Run API NestJS + Supertest E2E suites (`apps/api/test/*.e2e-spec.ts`) |
| `npm run test:web` | Run Web Jest + React Testing Library component tests (`apps/web/src/**/*.spec.tsx`) |
| `npm run prisma:validate` | Validate `apps/api/prisma/schema.prisma` |
| `npm run prisma:generate` | Generate `@prisma/client` |
| `npm run prisma:migrate:dev` | Apply Prisma migrations in development |
| `npm run prisma:migrate:deploy` | Apply pending Prisma migrations in deployment |
| `npm run prisma:seed` | Seed system roles and permissions |

## Testing

- **Unit & Component Tests (`npm run test:api`, `npm run test:web`):** Fast, isolated tests using mocked Prisma/fetch dependencies to verify RBAC guards, money precision, idempotency, share schedules, loan calculations, reconciliation parsing, and React UI components.
- **End-to-End Tests (`npm run test:api:e2e`):** Full NestJS HTTP + Supertest suites running against PostgreSQL to verify authentication, group membership and account visibility, official positions, double-entry ledger balancing, reversals, share pool workflows, and pool-funded loans.

Verified suite inventory and latest run results:
- **API Unit Tests (`npm run test:api`):** 19 suites, 92 tests passed.
- **Web Component Tests (`npm run test:web`):** 7 suites, 21 tests passed.
- **API E2E Tests (`npm run test:api:e2e`):** 3 suites (`app.e2e-spec.ts`, `phase6-group-accounts.e2e-spec.ts`, `phase6-financial-workflows.e2e-spec.ts`), 8 tests passed.

## Documentation

- [Product Proposal](docs/Pesa-plan-Proposal.md)
- [Software Requirements Specification (SRS)](docs/Pesa-plan-SRS.md)
- [Architecture Overview](docs/architecture.md)
- [Database Design](docs/database.md)
- [API Overview](docs/api.md)
- [Security & Financial Governance](docs/security.md)
- [Deployment Guide](docs/deployment.md)
