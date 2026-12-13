# Pesa-plan Architecture

## 1. Architectural style

Pesa-plan is a **modular monolith** with a decoupled single-page frontend:

- `apps/api` — NestJS REST API (TypeScript), one module per business domain (auth, users, groups, accounts, ledger, fundraising, savings-lending, shares, expenses, welfare, reconciliation, notifications, storage, audit, monitoring, health, contact).
- `apps/web` — React 19 + Vite + TypeScript SPA that talks only to `/api/v1/*`.
- `apps/api/prisma` — single source of truth for the PostgreSQL schema, 7 migrations and the role/permission seed.

A modular monolith was chosen over microservices because the ledger, loans, shares and reconciliation must commit atomically in one database transaction; splitting them would turn those guarantees into distributed-transaction problems.

## 2. System context

```mermaid
flowchart LR
  U[Group member / officer] --> W[React SPA<br/>Vercel]
  W -- HTTPS + JWT / httpOnly refresh cookie --> A[NestJS API<br/>Render]
  A -- Prisma --> D[(Neon PostgreSQL)]
  A -- S3 API --> R[(Cloudflare R2<br/>private statement files)]
  A -. optional webhook .-> M[Alert webhook]
  X[Bank / M-Pesa statements<br/>CSV, XLS, XLSX] -. uploaded by treasurer .-> W
```

Pesa-plan never touches real money: the group's funds stay in its bank, M-Pesa or cash box. The system records and reconciles.

## 3. Core domain hierarchy

```text
User (single platform identity)
 └── GroupMembership (role + status per group)
      └── Group (tenant boundary)
           └── FinancialAccount (FUNDRAISING | SHARE_SAVINGS | SAVINGS_LENDING | WELFARE_EMERGENCY | CUSTOM)
                ├── AccountMembership & AccountPermissionOverride
                ├── FinancialTransaction ──▶ JournalEntry ──▶ JournalLine[]
                └── Domain entities (Pledges, Contributions, Shares, Loans, Expenses, Welfare, Reconciliation)
```

## 4. Request pipeline

Every protected request passes the same chain, so authorization cannot be forgotten per-endpoint:

`Helmet → CORS → throttling → JwtAuthGuard → GroupPermissionGuard / AccountPermissionGuard → ValidationPipe (DTO whitelist) → service (Prisma transaction) → AuditLog → HttpExceptionFilter`

## 5. Ledger lifecycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: submit
  SUBMITTED --> POSTED: post (debits = credits)
  POSTED --> REVERSED: reverse (creates linked reversal entry)
  POSTED --> [*]: immutable, never edited or deleted
```

Every domain action (a contribution, loan repayment, share purchase, approved expense) produces balanced journal lines. `GET /accounts/:id/ledger/integrity` re-checks cross-product consistency on demand.

## 6. Key architectural decisions

1. **Non-custodial boundary.** No wallets, no payment rails, no fund movement.
2. **Exact money maths.** `DECIMAL(19,4)` in PostgreSQL and `decimal.js` in TypeScript; JavaScript `number` arithmetic is not used for money.
3. **Immutable posted ledger.** Corrections are made with reversal transactions, never edits.
4. **Idempotent writes.** Retried money-moving requests (`idempotencyKey`) cannot double-post.
5. **Server-side RBAC at two levels.** Group roles (`OWNER`, `CHAIRPERSON`, `TREASURER`, `SECRETARY`, `AUDITOR`, `MEMBER`) plus per-account roles and permission overrides.
6. **Storage abstraction.** Private local directory in development; S3-compatible Cloudflare R2 required in production (the API refuses to start in production with local storage).
7. **Jest everywhere.** `ts-jest` + `@nestjs/testing` + Supertest for the API; Jest + React Testing Library for the web app.
8. **Auth extensibility.** `User.mfaEnabled` / `mfaMethod` are reserved in the schema for MFA, which is not yet implemented.

## 7. Delivery history

The schema and features were built in phases (visible as seven Prisma migrations between 5 and 11 December 2026): foundation and auth, groups and RBAC, accounts, double-entry ledger, fundraising, savings/shares/lending integration, reconciliation, contact form, and the account-deletion lifecycle. All phases are complete and deployed; see the root `README.md` for the current feature list and its [Limitations](../README.md#limitations).
