# Pesa-plan Deployment Guide

This document describes the production deployment setup for Pesa-plan across **Render** (NestJS API), **Vercel** (React + Vite client), **Neon** (PostgreSQL), and **Cloudflare R2** (private statement storage). See also [docs/deployment.md](docs/deployment.md) and [docs/recovery-runbook.md](docs/recovery-runbook.md).

## Live URLs

- **Frontend (Vercel):** https://pesa-plan.vercel.app/
- **Backend API (Render):** https://pesa-plan.onrender.com
- **API Health Check:** https://pesa-plan.onrender.com/api/v1/health
- **API Readiness Probe:** https://pesa-plan.onrender.com/api/v1/health/ready
- **Swagger / OpenAPI Docs:** https://pesa-plan.onrender.com/api/docs

---

## 1. Backend API Deployment (Render)

### Service Setup & Commands
- **Repository Root:** Monorepo root (`pesa-plan`)
- **Node.js Version:** `>= 22.0.0` (`.nvmrc` pinned to `24`)
- **Build Command:**
  ```bash
  npm ci && npm run prisma:generate && npm run build:api
  ```
- **Start Command:**
  ```bash
  npm --workspace=apps/api run start:prod
  ```
  *(Executes `node dist/main` inside `apps/api`)*

### Neon PostgreSQL & Prisma Migrations
- **Database Host:** Neon serverless PostgreSQL (`DATABASE_URL` configured in Render environment variables).
- **Prisma Client Generation:** Executed during the Render build command (`npm run prisma:generate`).
- **Database Migrations:** Applied via `npm run prisma:migrate:deploy` (`prisma migrate deploy` in `apps/api`) covering the 7 migrations in `apps/api/prisma/migrations/`.

### Cloudflare R2 Private Object Storage
- In production (`NODE_ENV=production`), `apps/api/src/config/configuration.ts` rejects `STORAGE_PROVIDER=local` and requires `STORAGE_PROVIDER=s3` (or `r2`) with:
  - `STORAGE_BUCKET` — production private R2 bucket name
  - `STORAGE_REGION` — `auto`
  - `STORAGE_ENDPOINT` — `https://<cloudflare-account-id>.r2.cloudflarestorage.com`
  - `STORAGE_ACCESS_KEY_ID` — R2 Access Key ID
  - `STORAGE_SECRET_ACCESS_KEY` — R2 Secret Access Key
- Staging environments must use separate R2 buckets and separate API credentials.

### Required Render Environment Variables
Never commit or expose actual secret values:
- `NODE_ENV=production`
- `DATABASE_URL` — Neon PostgreSQL connection string
- `JWT_SECRET` — strong random access-token secret (required in production)
- `JWT_REFRESH_SECRET` — strong random refresh-token secret (required in production)
- `CORS_ORIGINS=https://pesa-plan.vercel.app`
- `PORT` / `API_PORT` — listening port (Render injects `PORT`)
- `APP_TIMEZONE=Africa/Nairobi`
- `DEFAULT_CURRENCY=KES`
- `STORAGE_PROVIDER=s3` (or `r2`) plus `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`
- `ALERT_WEBHOOK_URL` *(optional)* — incoming webhook for critical 5xx / DB / storage alerts

### Health & Readiness Checks
- `GET /api/v1/health` — returns service metadata, database connectivity (`connected` / `disconnected`), storage provider configuration status, default currency (`KES`), and timezone (`Africa/Nairobi`).
- `GET /api/v1/health/ready` — strict readiness probe returning `503 Service Unavailable` if the database is unreachable.

### API Issues Encountered & Resolutions
1. **Render Dynamic Port Binding:**
   - *Issue:* Render injects a dynamic `PORT` rather than using local default `3000`.
   - *Resolution:* `apps/api/src/config/configuration.ts` resolves `process.env.PORT ?? process.env.API_PORT ?? '3000'`.
2. **Missing JWT Secrets on Initial Startup:**
   - *Issue:* Production startup throws `JWT_SECRET and JWT_REFRESH_SECRET must be configured in production.` when either secret is unset.
   - *Resolution:* Configured strong random secrets for `JWT_SECRET` and `JWT_REFRESH_SECRET` in Render.
3. **Cross-Origin Refresh Cookie Withholding:**
   - *Issue:* Vercel (`pesa-plan.vercel.app`) and Render (`pesa-plan.onrender.com`) are separate origins; `SameSite=Lax` cookies are withheld on cross-site `fetch` requests, breaking `/api/v1/auth/refresh` on page reload.
   - *Resolution:* `apps/api/src/auth/auth.controller.ts` sets `pesa_refresh_token` with `httpOnly: true`, `secure: true`, `sameSite: 'none'`, and `path: '/api/v1/auth'` when `NODE_ENV=production`.
4. **CORS Blocking Vercel Origin:**
   - *Issue:* Browser requests with `credentials: 'include'` were blocked when `CORS_ORIGINS` defaulted to `http://localhost:5173`.
   - *Resolution:* Configured `CORS_ORIGINS=https://pesa-plan.vercel.app` (no trailing slash) on Render with `credentials: true`.

---

## 2. Client Deployment (Vercel)

### Project Setup & Configuration
- **Root Directory:** `apps/web`
- **Build Command:** `npm run build` (`tsc -b && vite build`)
- **Output Directory:** `dist` (`apps/web/dist`)
- **Environment Variable:** **remove `VITE_API_URL`** (or set it to `/api/v1`). The browser must call the API on the *same origin* (`https://pesa-plan.vercel.app/api/v1/...`); `apps/web/vercel.json` proxies `/api/*` to Render. This keeps the refresh cookie first-party so mobile browsers (iOS Safari, Chrome Android, Brave, Firefox) do not drop it and sign users out on reload or desktop-mode switches. *(never place backend secrets in Vercel frontend variables)*
- **SPA Routing:** [`apps/web/vercel.json`](apps/web/vercel.json) rewrites `/(.*)` to `/index.html`.

### Client Issues Encountered & Resolutions
1. **Direct-Route & Page-Refresh 404s on Vercel:**
   - *Issue:* Navigating directly to or refreshing client-side routes (e.g., `/login`, `/groups/:id`, `/accounts/:id`) returned `404` from static hosting.
   - *Resolution:* Added [`apps/web/vercel.json`](apps/web/vercel.json) with a catch-all rewrite from `/(.*)` to `/index.html`.

---

## 3. Deployment Status: Completed vs. Pending Operational Checks

### Completed in Repository & Deployment
- Deployed React/Vite SPA on Vercel (`https://pesa-plan.vercel.app/`) with SPA rewrites.
- Deployed NestJS API on Render (`https://pesa-plan.onrender.com`) with Helmet, rate limiting, `ValidationPipe`, and Swagger (`/api/docs`).
- Connected Neon PostgreSQL with all 7 Prisma migrations in `apps/api/prisma/migrations/`.
- Implemented production R2 storage enforcement (`STORAGE_PROVIDER=s3`/`r2`) and health/readiness endpoints.

### Pending Manual / Live Operational Checks
- Verify live Cloudflare R2 statement upload and authenticated download against the production Render service and production R2 bucket.
- Verify Neon plan retention settings and execute an isolated PITR branch restore drill using [docs/recovery-runbook.md](docs/recovery-runbook.md) and `apps/api/prisma/verify-restored-db.ts`.
- Verify `/api/v1/health`, `/api/v1/health/ready`, `/api/docs`, and end-to-end login/session refresh against the live deployment.
