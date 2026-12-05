# Pesa-plan

**Group Financial Management, Reconciliation and Accountability Platform**

Pesa-plan is a non-custodial, multi-tenant financial management platform built for informal groups and organised collectives (initially targeting Kenya with `KES` and `Africa/Nairobi` defaults). Actual funds remain in external bank, M-Pesa, or cash arrangements while Pesa-plan manages memberships, financial accounts, approvals, double-entry ledger records, external statement reconciliation, and transparent reporting.

> **Current Stage:** Phase 1 (Foundation — monorepo, PostgreSQL/Prisma schema, NestJS + Swagger shell, React + Vite shell, Jest setup, and technical documentation).

## Technology Stack

- **Architecture:** Modular monolith (REST API + React SPA)
- **Backend:** NestJS + TypeScript (`apps/api`)
- **Frontend:** React + Vite + TypeScript (`apps/web`)
- **Database & ORM:** PostgreSQL + Prisma (`apps/api/prisma/schema.prisma`)
- **Financial Precision:** `DECIMAL(19, 4)` in PostgreSQL + `decimal.js` / Prisma `Decimal` in TypeScript (never binary floats)
- **Testing:** Jest (`apps/api` and `apps/web`)
- **API Documentation:** Swagger / OpenAPI (`/api/docs`)

## Node.js Compatibility

- **Supported engines:** Node.js `>= 22.0.0` (Node 22/24/26 LTS lines) and npm `>= 10.0.0`.
- **Recommended production LTS:** Node.js 24 LTS (`.nvmrc` pinned to `24`) or Node.js 26 Active LTS. Avoid running production workloads on odd-numbered or non-LTS Node releases.

## Windows Local Setup

### Prerequisites

1. **Node.js LTS** (v22, v24, or v26) and **npm** (`>= 10`)
2. **Git**
3. **PostgreSQL** (local PostgreSQL 16+ installation or a hosted PostgreSQL connection string)

### Setup Steps (PowerShell)

```powershell
# 1. Install workspace dependencies
npm install

# 2. Configure environment variables
Copy-Item .env.example .env
# Edit .env and set DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET, etc.

# 3. Validate Prisma schema and generate Prisma Client
npm run prisma:validate
npm run prisma:generate

# 4. Run database migrations (requires a running PostgreSQL instance)
npm run prisma:migrate:dev

# 5. Seed system roles and permissions
npm run prisma:seed

# 6. Run backend and frontend in separate terminals
npm run dev:api
npm run dev:web
```

### Useful Commands

| Command | Description |
| --- | --- |
| `npm run build` | Build both `apps/api` and `apps/web` |
| `npm run typecheck` | Run TypeScript type checking across workspaces |
| `npm test` | Run Jest unit/component tests for API and Web |
| `npm run test:api:e2e` | Run NestJS Jest end-to-end tests |
| `npm run prisma:validate` | Validate `apps/api/prisma/schema.prisma` |
| `npm run prisma:generate` | Generate `@prisma/client` |
| `npm run prisma:migrate:dev` | Apply Prisma migrations (requires PostgreSQL) |

## Documentation

- [Product Proposal](docs/Pesa-plan-Proposal.md)
- [Software Requirements Specification (SRS)](docs/Pesa-plan-SRS.md)
- [Architecture Overview](docs/architecture.md)
- [Database Design](docs/database.md)
- [API Overview](docs/api.md)
- [Security & Financial Governance](docs/security.md)
- [Deployment Guide](docs/deployment.md)
