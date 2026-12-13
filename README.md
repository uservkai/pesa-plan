# Pesa-plan

**Group Financial Management, Accountability, and Reconciliation Platform**

Pesa-plan is a non-custodial, multi-tenant financial management platform built for informal groups, chamas, and organised collectives (defaulting to `KES` and `Africa/Nairobi`). It helps groups manage memberships, financial accounts, double-entry ledgers, fundraising campaigns, share-based savings, loans, expenses, welfare disbursements, and external statement reconciliation.

> **Non-custodial operating model:** Pesa-plan manages **financial records**, not **actual funds**. All money remains in the group's external bank accounts, mobile money arrangements (such as M-Pesa), or physical cash box. Pesa-plan does not hold deposits, process payments, or move money between external accounts. Every posted internal record is backed by an immutable double-entry ledger and reconciled against external statements.

---

## Capstone Summary

| | |
| --- | --- |
| **Problem** | Chamas and other member-led groups pool real money using notebooks, spreadsheets and chat messages, so balances are hard to verify and disputes are common. |
| **Solution** | A non-custodial platform that records every financial action in an immutable double-entry ledger, enforces roles and approvals, and reconciles the books against bank and M-Pesa statements. |
| **UN SDG alignment** | **SDG 16** (accountable institutions, primary), **SDG 1**, **SDG 8**, **SDG 5**, **SDG 10**. Details and feature mapping: [docs/SDG_ALIGNMENT.md](docs/SDG_ALIGNMENT.md). |
| **Advanced (stretch) feature** | **Statement reconciliation engine**, described below. |
| **Live app** | Frontend <https://pesa-plan.vercel.app/> · API <https://pesa-plan.onrender.com/api/v1/health> · Swagger <https://pesa-plan.onrender.com/api/docs> |
| **Project type** | Individual capstone. |

### Advanced feature: statement reconciliation engine

Treasurers upload a bank or M-Pesa statement and Pesa-plan matches it against the group's internal ledger.

- **Parsing:** CSV and XLSX (XLSX parsed without third-party libraries using Node's `zlib`), flexible column detection (M-Pesa receipt, Paid In / Withdrawn, Debit / Credit, signed amounts), BOM and quoted-field handling, Excel serial dates and `DD/MM/YYYY` dates; file signature checks reject mislabelled files.
- **Safety:** whole-file SHA hash blocks re-uploading the same statement; per-row fingerprints flag duplicate rows; imported statements cannot be imported twice.
- **Matching:** automatic matching by exact reference + amount + direction, then amount/date, producing `SUGGESTED` matches that a human must confirm or reject; manual matching; one internal transaction can never match two external rows; confirmed matches can be reversed.
- **Discrepancies:** amount, reference, date and duplicate discrepancies are detected and external items can be disputed; a session cannot be marked `RECONCILED` while unmatched items, pending suggestions or discrepancies remain.
- **Storage and reporting:** statements are stored privately in Cloudflare R2 with unpredictable keys and downloaded only through a permission-checked endpoint; sessions export to CSV.
- **Where:** `apps/api/src/reconciliation/` (parser, service, controller; 19 unit tests across the parser, service and controller specs, plus e2e statement-upload and permission tests) and the Reconciliation page in the web app.

### Pilot testing

The application was pilot-tested before submission using real statement files: CSV and XLSX statements were imported through the statement upload workflow. To protect participants' privacy, the screenshots below deliberately use the public pages and sign-in/registration screens, and the in-app screens show test accounts only, so no real member data appears in this repository.

### How to check the submission

1. Open the live frontend and the Swagger UI (links above); `GET /api/v1/health` reports service, database and storage status.
2. Read the 15 screenshots in [docs/screenshots](docs/screenshots/README.md).
3. Run the test commands in the Testing section; the ZIP and the repository contain the same code.

---

## Core Capabilities

All capabilities documented below reflect implemented functionality in the current codebase:

- **User Authentication & Account Management:** Registration, login, JWT access tokens, `httpOnly` refresh-token cookie rotation (`pesa_refresh_token`), `UserSession` tracking, logout, logout-all, a password-reset token API (token delivery is not yet active; see [Limitations](#limitations)), and profile management (`GET/PATCH /api/v1/users/me`).
- **Account Deletion Lifecycle (90-Day Grace Period):** Users can request account deletion (`POST /api/v1/users/me/deletion-request`), which immediately revokes active sessions and schedules deletion 90 days ahead (`ACCOUNT_DELETION_GRACE_DAYS = 90`). Pending requests can be cancelled during the grace period (`POST /api/v1/users/me/deletion-cancel`). Financial and audit records are retained for group ledger integrity.
- **Groups, Memberships & Governance:** Group creation, invitations, membership requests, active group switching, role-based access control (`OWNER`, `CHAIRPERSON`, `TREASURER`, `SECRETARY`, `AUDITOR`, `MEMBER`), assignable official positions without surrendering ownership, and dedicated ownership transfer.
- **Financial Accounts & Access Control:** Account creation across `FUNDRAISING`, `SHARE_SAVINGS`, `SAVINGS_LENDING`, `WELFARE_EMERGENCY`, and `CUSTOM` types; group-member visibility with optional per-account `AccountMembership` roles and permission overrides; account deactivation/closure, reopening with an audit reason, and deletion protection on active accounts.
- **Double-Entry Accounting & Ledger Management:** Account-scoped chart of accounts, `DRAFT` → `SUBMITTED` → `POSTED` transaction lifecycle, atomic balanced journal lines (`DECIMAL(19, 4)` in PostgreSQL + `decimal.js` in TypeScript), immutable posted entries corrected only via reversal transactions, idempotency protection, and immutable `AuditLog` records.
- **Fundraising, Pledges & Contributions:** Campaign creation, member pledges, contribution tracking, and ledger posting.
- **Savings & Lending:** Member savings deposits and withdrawals, loan eligibility checks, loan applications, approval reviews, optional `SHARE_SAVINGS` funding-pool integration, disbursements, interest assessments (crediting `2210` Due to Funding Pool on pool-funded loans), and principal/interest repayments.
- **Shares & Investments:** Share purchases and redemptions, periodic contribution schedules and obligations (`WEEKLY`, `FORTNIGHTLY`, `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`, `ANNUAL`, `CUSTOM`), advance/partial prepayments, configurable penalties and waivers, time-weighted (`TIME_WEIGHTED_SHARES`) and configurable return distributions, loan-offset settlements, and pool cash-availability checks (`1000`/`1100` cash accounts).
- **Expenses, Welfare & Approvals:** Expense submission and approval workflows (with self-approval separation) and welfare/emergency assistance requests linked to disbursements.
- **Statement Reconciliation:** External statement upload and parsing (`.csv`, `.xlsx`), automated and manual transaction matching, duplicate/discrepancy detection, and reconciliation session tracking.
- **Private Financial Statement Storage (Cloudflare R2):** Uploaded statements are stored privately using S3-compatible object storage (`@aws-sdk/client-s3` configured for Cloudflare R2 in staging/production, or a private local directory in development) and downloaded only through authenticated, permission-checked API endpoints (`GET /api/v1/accounts/:accountId/statements/:statementId/download`).
- **Financial Reporting, Audit Trails & Notifications:** Ledger summaries, financial report exports, immutable audit logs, and in-app notifications (`NotificationsModule`).

---

## Technical Architecture

- **Architecture Style:** Modular monolith (NestJS REST API + decoupled React SPA)
- **Frontend (`apps/web`):**
  - React `^19.3.1`, React Router `^7.5.1`, TypeScript `~6.0.3`, Vite `^8.4.1`
  - Deployed on **Vercel** (`apps/web/vercel.json` SPA rewrites)
- **Backend (`apps/api`):**
  - NestJS `^11.2.12`, TypeScript `~6.0.3`, Swagger / OpenAPI (`@nestjs/swagger` `^11.4.8`)
  - Deployed on **Render**
- **Database & ORM:**
  - **Neon PostgreSQL** with **Prisma ORM** `6.19.3` (`@prisma/client` `6.19.3`)
  - Financial precision enforced with `DECIMAL(19, 4)` in PostgreSQL and `decimal.js` (`^10.6.0`) in TypeScript
- **Authentication & Sessions:**
  - JWT access tokens (`@nestjs/jwt` `^12.0.5`) and `httpOnly` refresh-token cookies (`SameSite=None; Secure` in production, `SameSite=Lax` in development)
- **Private Object Storage:**
  - Cloudflare R2 (S3-compatible) via `@aws-sdk/client-s3` (`^3.1188.0`) in staging/production; private local directory in development
- **Node.js & npm:**
  - Node.js `>= 22.0.0` (`.nvmrc` pinned to `24`) and npm `>= 10.0.0`

---

## Local Development Setup (Windows PowerShell)

### Prerequisites

1. **Node.js** `>= 22.0.0` (`.nvmrc` is set to `24`) and **npm** `>= 10.0.0`
2. **Git**
3. **PostgreSQL** (local PostgreSQL 16+ or a development Neon PostgreSQL connection string)

### Installation & Configuration

```powershell
# 1. Clone the repository and enter the workspace
git clone <repository-url>
Set-Location pesa-plan

# 2. Install workspace dependencies
npm install

# 3. Create your local environment file from the template
Copy-Item .env.example .env
# Edit .env with your local DATABASE_URL and settings (never commit .env)
```

> **Local vs. Production Configuration:**
> - In **local development** (`NODE_ENV=development`), `STORAGE_PROVIDER=local` stores uploaded statements in `./storage/private`, and `configuration.ts` provides development fallback JWT secrets if `JWT_SECRET` / `JWT_REFRESH_SECRET` are omitted.
> - In **production** (`NODE_ENV=production`), startup **strictly requires** explicit `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `STORAGE_PROVIDER=s3` (or `r2`) with all Cloudflare R2 bucket credentials (`STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`). Local filesystem storage is rejected in production.

### Database & Application Startup

```powershell
# 4. Validate Prisma schema and generate Prisma Client
npm run prisma:validate
npm run prisma:generate

# 5. Apply development migrations and seed system roles/permissions
npm run prisma:migrate:dev
npm run prisma:seed

# 6. Start the API and Web frontend in separate PowerShell terminals
npm run dev:api
npm run dev:web
```

Local URLs:
- **Frontend:** `http://localhost:5173`
- **API Base URL:** `http://localhost:3000/api/v1`
- **Swagger Docs:** `http://localhost:3000/api/docs`

### Workspace Commands

| Command | Description |
| --- | --- |
| `npm run typecheck` | Run TypeScript type checking in `apps/api` and `apps/web` |
| `npm run build` | Build both `apps/api` and `apps/web` |
| `npm test` | Run all unit/component tests (`test:api` and `test:web`) |
| `npm run test:api` | Run API Jest unit tests (`apps/api/src/**/*.spec.ts`) |
| `npm run test:api:e2e` | Run API NestJS + Supertest E2E suites (`apps/api/test/*.e2e-spec.ts`) |
| `npm run test:web` | Run Web Jest + React Testing Library tests (`apps/web/src/**/*.spec.tsx`) |
| `npm run prisma:validate` | Validate `apps/api/prisma/schema.prisma` |
| `npm run prisma:generate` | Generate `@prisma/client` |
| `npm run prisma:migrate:dev` | Apply Prisma migrations in development |
| `npm run prisma:migrate:deploy` | Apply pending Prisma migrations in staging/production |
| `npm run prisma:seed` | Seed system roles and permissions |

---

## Environment Variables

Use [`.env.example`](.env.example) as a reference. Never commit real secrets, tokens, or database URLs.

### Backend Variables (`apps/api` / Render)

These variables belong **exclusively to the backend** and must never be exposed in frontend environment settings:

| Variable | Purpose | Example / Placeholder |
| --- | --- | --- |
| `NODE_ENV` | Runtime environment (`development`, `test`, `production`) | `development` |
| `APP_TIMEZONE` | Default application timezone | `Africa/Nairobi` |
| `DEFAULT_CURRENCY` | Default currency code | `KES` |
| `API_PORT` / `PORT` | API listening port (`PORT` is injected by Render) | `3000` |
| `API_URL` | Public API base URL | `http://localhost:3000` |
| `WEB_URL` | Public frontend URL | `http://localhost:5173` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://USER:PASSWORD@HOST:PORT/DB?schema=public` |
| `JWT_SECRET` | Strong random access-token secret (required in production) | `<strong-random-secret>` |
| `JWT_REFRESH_SECRET` | Strong random refresh-token secret (required in production) | `<strong-random-secret>` |
| `JWT_ACCESS_EXPIRES_IN` | Access token TTL | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | Refresh token TTL | `7d` |
| `STORAGE_PROVIDER` | `local` (dev only) or `s3` / `r2` (required in production) | `local` |
| `STORAGE_LOCAL_DIR` | Private local directory when `STORAGE_PROVIDER=local` | `./storage/private` |
| `STORAGE_MAX_FILE_SIZE_BYTES` | Max statement upload size in bytes | `10485760` |
| `STORAGE_BUCKET` | Private Cloudflare R2 bucket name | `pesa-plan-statements-private` |
| `STORAGE_REGION` | S3/R2 region (`auto` for Cloudflare R2) | `auto` |
| `STORAGE_ENDPOINT` | Cloudflare R2 S3-compatible endpoint | `https://<account-id>.r2.cloudflarestorage.com` |
| `STORAGE_ACCESS_KEY_ID` | R2 Access Key ID | `<r2-access-key-id>` |
| `STORAGE_SECRET_ACCESS_KEY` | R2 Secret Access Key | `<r2-secret-access-key>` |
| `ALERT_WEBHOOK_URL` | Optional webhook URL for critical 5xx / storage / DB alerts | *(optional)* |

### Frontend Variables (`apps/web` / Vercel)

| Variable | Purpose | Example / Placeholder |
| --- | --- | --- |
| `VITE_API_URL` | Public API base URL compiled into the Vite bundle | `http://localhost:3000/api/v1` |

> **Security note:** Never place `JWT_SECRET`, `JWT_REFRESH_SECRET`, `DATABASE_URL`, or R2 credentials in Vercel frontend environment variables.

---

## Testing

- **Unit & Component Tests (`npm test`):** Isolated Jest suites using mocked Prisma/fetch dependencies to verify RBAC guards, money precision, idempotency, share schedules, loan calculations, storage handling, reconciliation parsing, account deletion, and React UI components.
- **End-to-End Tests (`npm run test:api:e2e`):** Full NestJS HTTP + Supertest suites (`app.e2e-spec.ts`, `phase6-group-accounts.e2e-spec.ts`, `phase6-financial-workflows.e2e-spec.ts`, `compliance-workflows.e2e-spec.ts`) requiring an isolated PostgreSQL database.

Verified test results from the current workspace:
- **API Unit Tests (`npm run test:api`):** **25 suites, 123 tests passed**
- **Web Component Tests (`npm run test:web`):** **10 suites, 43 tests passed**
- **Typecheck (`npm run typecheck`) & Build (`npm run build`):** **Passed**
- **API E2E Tests (`npm run test:api:e2e`):** **4 suites, 12 tests passed** (executed against the isolated Neon test branch).

---

## Deployment & Live URLs

Pesa-plan is deployed across Vercel (frontend), Render (API), Neon (PostgreSQL), and Cloudflare R2 (private object storage).

### Live Deployment

- **Frontend (Vercel):** https://pesa-plan.vercel.app/
- **Backend API (Render):** https://pesa-plan.onrender.com
- **API Health Check:** https://pesa-plan.onrender.com/api/v1/health
- **API Readiness Probe:** https://pesa-plan.onrender.com/api/v1/health/ready
- **Swagger / OpenAPI Docs:** https://pesa-plan.onrender.com/api/docs

### Frontend on Vercel (`apps/web`)
- **Root Directory:** `apps/web`
- **Build Command:** `npm run build` (`tsc -b && vite build`)
- **Output Directory:** `dist`
- **SPA Routing:** [`apps/web/vercel.json`](apps/web/vercel.json) rewrites `/(.*)` to `/index.html`
- **Environment Variable:** `VITE_API_URL=https://pesa-plan.onrender.com/api/v1`
- **Deployed URL:** https://pesa-plan.vercel.app/

### Backend on Render (`apps/api`)
- **Build Command:** `npm ci && npm run prisma:generate && npm run build:api`
- **Start Command:** `npm --workspace=apps/api run start:prod` (`node dist/main`)
- **Database Migrations:** `npm run prisma:migrate:deploy`
- **Deployed URL:** https://pesa-plan.onrender.com

> **Environment Isolation (Staging vs. Production):** Production Cloudflare R2 credentials (`STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`) must match the production R2 bucket. Any staging environment must use separate R2 buckets, separate API tokens, and a separate Neon database branch.

### API Documentation

Interactive OpenAPI / Swagger documentation is served by the NestJS backend:

- **Production Swagger UI:** https://pesa-plan.onrender.com/api/docs
- **Local Swagger UI:** `http://localhost:3000/api/docs`

To test protected endpoints in Swagger UI:
1. Call `POST /api/v1/auth/login` (or `/api/v1/auth/register`) to obtain an `accessToken`.
2. Click **Authorize** in Swagger UI and paste the JWT access token into the `access-token` Bearer scheme.

---

## Application Screenshots

### 1. Public Homepage
![Public Homepage](docs/screenshots/01-public-homepage.png)
*Public landing page presenting Pesa-plan's non-custodial group financial management model.*

### 2. Authentication (Login & Registration)
![Login Screen](docs/screenshots/02-login-register.png)
*User sign-in screen with JWT and refresh-cookie session authentication.*

![Registration Screen](docs/screenshots/02-register.png)
*New user registration screen.*

### 3. Authenticated Dashboard
![Authenticated Dashboard](docs/screenshots/03-auth-dashboard.png)
*Authenticated workspace overview showing active group context and key financial summaries.*

### 4. Group & Membership Management
![Group and Membership Management](docs/screenshots/04-group-memberships.png)
*Group governance panel for managing members, roles, official positions, and invitations.*

### 5. Financial Accounts
![Financial Accounts](docs/screenshots/11-financial-accounts.png)
*Multi-account overview across fundraising, share savings, savings & lending, and welfare accounts.*

### 6. Fundraising & Contributions
![Fundraising and Contributions](docs/screenshots/05-fundraising-contributions.png)
*Harambee/fundraising campaign tracking with member pledges and recorded contributions.*

### 7. Savings & Lending
![Savings and Lending Overview](docs/screenshots/06-savings-lending.png)
*Member savings deposits, withdrawals, and loan management.*

![Savings and Lending Details](docs/screenshots/06-savings-lending-1.png)
*Loan application, approval, and repayment tracking.*

### 8. Shares & Investments
![Shares and Investments](docs/screenshots/07-shares-investments.png)
*Shareholdings, contribution schedules, and time-weighted return distributions.*

### 9. Expenses & Approvals
![Expenses and Approvals](docs/screenshots/08-expenses-approvals.png)
*Expense submission and multi-step approval workflow with separation of duties.*

### 10. Statement Reconciliation & Financial Reports
![Statement Reconciliation](docs/screenshots/09-reconciliation-reports.png)
*External bank/M-Pesa statement upload and transaction reconciliation.*

![Financial Reports](docs/screenshots/09-reconciliation-reports-1.png)
*Reconciliation results and financial reporting views.*

### 11. User Profile & Account Deletion Controls
![User Profile](docs/screenshots/10-profile.png)
*Authenticated user profile management.*

![Account Deletion Controls](docs/screenshots/10-profile-account-deletion.png)
*Self-service account deletion request with 90-day grace period and cancellation controls.*

---

## Project Structure

```text
pesa-plan/
├── apps/
│   ├── api/                        # NestJS REST API (@pesa-plan/api)
│   │   ├── prisma/
│   │   │   ├── migrations/         # 7 Prisma PostgreSQL migrations
│   │   │   ├── schema.prisma       # Relational database schema
│   │   │   ├── seed.ts             # System roles and permissions seed
│   │   │   └── verify-restored-db.ts # Read-only DB & ledger integrity check
│   │   ├── src/
│   │   │   ├── accounts/           # Financial accounts & account memberships
│   │   │   ├── audit/              # Immutable audit logging
│   │   │   ├── auth/               # JWT auth, sessions & refresh cookies
│   │   │   ├── common/             # Filters, idempotency, money utils, middleware
│   │   │   ├── config/             # Environment & Swagger configuration
│   │   │   ├── contact/            # Public contact form submissions
│   │   │   ├── expenses/           # Expense submissions & approvals
│   │   │   ├── fundraising/        # Campaigns, pledges & contributions
│   │   │   ├── groups/             # Groups, memberships, roles & positions
│   │   │   ├── health/             # /health and /health/ready endpoints
│   │   │   ├── ledger/             # Chart of accounts, journals & reversals
│   │   │   ├── monitoring/         # Structured request/error logging & alerts
│   │   │   ├── notifications/      # In-app user notifications
│   │   │   ├── prisma/             # PrismaService lifecycle wrapper
│   │   │   ├── rbac/               # Group & account permission guards
│   │   │   ├── reconciliation/     # Statement upload, parsing & matching
│   │   │   ├── savings-lending/    # Savings deposits, withdrawals & loans
│   │   │   ├── shares/             # Share pools, schedules & distributions
│   │   │   ├── storage/            # Local & S3/R2 private file storage
│   │   │   ├── users/              # User profiles & 90-day deletion lifecycle
│   │   │   └── welfare/            # Welfare/emergency assistance workflows
│   │   └── test/                   # NestJS + Supertest E2E test suites
│   └── web/                        # React + Vite SPA (@pesa-plan/web)
│       ├── src/
│       │   ├── components/         # Shared UI & domain panels
│       │   ├── context/            # Auth & active group state
│       │   ├── layouts/            # Public & authenticated app shells
│       │   ├── pages/              # Route-level pages
│       │   ├── services/           # Typed API client modules
│       │   └── utils/              # Formatting & client helpers
│       └── vercel.json             # Vercel SPA rewrite configuration
├── docs/                           # Architecture, DB, API, security & ops docs
│   └── screenshots/                # Application screenshots
├── .env.example                    # Environment variable template (placeholders)
└── package.json                    # Monorepo scripts and workspaces
```

---

## Security & Data Handling

- **Role-Based Access Control (RBAC):** Server-side guards (`JwtAuthGuard`, `GroupPermissionGuard`, `AccountPermissionGuard`) enforce authentication, active group membership, account-level permissions, and account status on every protected route.
- **Private Statement Storage & Authenticated Downloads:** Statement files are stored privately outside public web roots (Cloudflare R2 in production, private local directory in development) and served only through `GET /api/v1/accounts/:accountId/statements/:statementId/download` after verifying `RECONCILE_TRANSACTIONS` permission.
- **Immutable Posted Ledger Entries:** Posted `FinancialTransaction` and `JournalEntry` records cannot be edited or deleted; corrections are recorded via reversal transactions.
- **Account Deletion & Financial-Record Retention:** Deletion requests enforce a 90-day grace period with immediate session revocation while preserving group financial and audit records for accountability.
- **Non-Custodial Handling of Funds:** Pesa-plan never holds or transfers real money; it records and reconciles external financial activity.
- **Monitoring & Health Endpoints:** `MonitoringService` emits structured JSON logs and optional webhook alerts (`ALERT_WEBHOOK_URL`) for 5xx/storage/DB failures. `/api/v1/health` reports service/DB/storage status and `/api/v1/health/ready` returns `503 Service Unavailable` if the database is unreachable.

---

## Limitations

- **Password Reset Not End-to-End:** `POST /auth/forgot-password` issues a hashed, one-hour reset token and `POST /auth/reset-password` consumes it, but there is no email/SMS delivery channel and no reset screen in the web UI, so a user cannot yet recover a forgotten password on their own. Email ownership verification is also not implemented.
- **No Account Lockout:** brute-force protection relies on rate limiting (`@nestjs/throttler`).
- **Statement Formats:** only `.csv` and `.xlsx` are accepted.
- **MFA Deferred:** `User.mfaEnabled` and `User.mfaMethod` exist in the schema for future extension, but TOTP / authenticator-app MFA is not yet implemented.
- **No Direct Payment Rails:** Consistent with the non-custodial model, M-Pesa STK Push, bank APIs, and automated external payouts are not integrated.

---

## Documentation & Submission Assets

- [Architecture Overview](docs/architecture.md)
- [Database Design](docs/database.md)
- [API Overview](docs/api.md)
- [Security & Financial Governance](docs/security.md)
- [Deployment Guide](DEPLOYMENT.md) (and [detailed deployment notes](docs/deployment.md))
- [UN SDG Alignment](docs/SDG_ALIGNMENT.md)
- [Neon Recovery Runbook](docs/recovery-runbook.md)
- [Application Screenshots Index](docs/screenshots/README.md)
