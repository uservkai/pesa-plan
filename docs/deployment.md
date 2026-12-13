# Pesa-plan Deployment Guide

> For the primary submission deployment reference, see the root [DEPLOYMENT.md](../DEPLOYMENT.md).

## 1. Deployed Infrastructure

Pesa-plan is deployed across three managed services:

- **Frontend (`apps/web`):** Vercel — https://pesa-plan.vercel.app/
- **Backend (`apps/api`):** Render — https://pesa-plan.onrender.com
- **Database:** Neon PostgreSQL (serverless PostgreSQL)
- **Frontend API Variable:** `VITE_API_URL=https://pesa-plan.onrender.com/api/v1`

Verification endpoints:
- **API Health:** https://pesa-plan.onrender.com/api/v1/health
- **Swagger / OpenAPI Docs:** https://pesa-plan.onrender.com/api/docs

---

## 2. Build & Deployment Configuration

### Backend on Render (`apps/api`)

- **Build Command:** `npm ci && npm run prisma:generate && npm run build:api`
- **Start Command:** `npm --workspace=apps/api run start:prod` (executes `node dist/main`)
- **Database Migrations:** `npm run prisma:migrate:deploy` (`prisma migrate deploy` in `apps/api`)

Required Render environment variables (never commit or expose actual values):

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` |
| `DATABASE_URL` | Neon PostgreSQL connection string |
| `JWT_SECRET` | Strong random secret for access tokens |
| `JWT_REFRESH_SECRET` | Strong random secret for refresh tokens |
| `CORS_ORIGINS` | `https://pesa-plan.vercel.app` (comma-separated if multiple) |
| `PORT` / `API_PORT` | Listening port (Render injects `PORT`) |
| `APP_TIMEZONE` | `Africa/Nairobi` |
| `DEFAULT_CURRENCY` | `KES` |

### Frontend on Vercel (`apps/web`)

- **Root Directory:** `apps/web`
- **Build Command:** `npm run build` (`tsc -b && vite build`)
- **Output Directory:** `dist` (i.e. `apps/web/dist`)
- **SPA Rewrite Config:** [`apps/web/vercel.json`](../apps/web/vercel.json) rewrites `/(.*)` to `/index.html`
- **Environment Variable:** `VITE_API_URL=https://pesa-plan.onrender.com/api/v1`

### CORS & Cookie Configuration

- **CORS (`apps/api/src/main.ts`):** Splits `CORS_ORIGINS` by comma, trims whitespace, and enables `app.enableCors({ origin: corsOrigins, credentials: true })`.
- **Refresh Cookie (`apps/api/src/auth/auth.controller.ts`):** Sets `pesa_refresh_token` with `httpOnly: true`, `path: '/api/v1/auth'`, `secure: isProd`, and `sameSite: isProd ? 'none' : 'lax'` where `isProd` checks `nodeEnv === 'production'`.

---

## 3. Deployment Issues & Resolutions

1. **Render Port Configuration**
   - **Problem:** Render assigns a dynamic `PORT` at runtime rather than using the local default `3000`.
   - **Resolution:** `apps/api/src/config/configuration.ts` resolves `process.env.PORT ?? process.env.API_PORT ?? '3000'` into `port`, and `apps/api/src/main.ts` reads `API_PORT` (default `3000`). Ensuring the platform port / `API_PORT` aligns lets Render bind and route traffic to the API.
   - **Verification:** `GET https://pesa-plan.onrender.com/api/v1/health` responds with `200 OK`.

2. **Missing JWT Secrets on Initial Render Startup**
   - **Problem:** In `apps/api/src/config/configuration.ts`, production startup intentionally throws `JWT_SECRET and JWT_REFRESH_SECRET must be configured in production.` if either secret is unset.
   - **Resolution:** Configured strong random values for `JWT_SECRET` and `JWT_REFRESH_SECRET` in Render environment variables.
   - **Verification:** Render service boots cleanly without configuration errors and `/api/v1/health` returns readiness metadata.

3. **CORS Between Vercel and Render**
   - **Problem:** Browser requests from `https://pesa-plan.vercel.app` to `https://pesa-plan.onrender.com` with `credentials: 'include'` were blocked when `CORS_ORIGINS` defaulted to `http://localhost:5173`.
   - **Resolution:** Set `CORS_ORIGINS=https://pesa-plan.vercel.app` on Render (matching the origin without a trailing slash) with `credentials: true`.
   - **Verification:** Authenticated API requests from the Vercel frontend succeed without CORS errors.

4. **Vercel SPA Direct-Route & Refresh 404 Errors**
   - **Problem:** Navigating directly to or refreshing client-side routes (e.g., `/login`, `/groups/:id`, `/accounts/:id`) returned `404` from Vercel static hosting.
   - **Resolution:** Added [`apps/web/vercel.json`](../apps/web/vercel.json) with a catch-all rewrite from `/(.*)` to `/index.html`.
   - **Verification:** Direct loads and page refreshes on nested SPA routes resolve to the React application.

5. **Cross-Site Refresh Cookie Configuration**
   - **Problem:** Vercel (`pesa-plan.vercel.app`) and Render (`pesa-plan.onrender.com`) are separate origins; cookies with `SameSite=Lax` are withheld on cross-site `fetch` requests, breaking `/api/v1/auth/refresh` on page reload.
   - **Resolution:** `apps/api/src/auth/auth.controller.ts` sets `secure: true` and `sameSite: 'none'` on `pesa_refresh_token` when `NODE_ENV=production`.
   - **Verification:** Confirmed in `setRefreshCookie` and `clearRefreshCookie` in `apps/api/src/auth/auth.controller.ts`.

---

## 4. Production Readiness

### Completed
- Deployed React/Vite SPA on Vercel with SPA fallback rewrites (`apps/web/vercel.json`).
- Deployed NestJS API on Render with Helmet, rate limiting (`ThrottlerModule`), strict `ValidationPipe`, and Swagger docs (`/api/docs`).
- Connected Neon PostgreSQL database with all 7 Prisma migrations in `apps/api/prisma/migrations`.
- Configured cross-origin `CORS_ORIGINS` and production `SameSite=None; Secure` `httpOnly` refresh cookies.
- Implemented Cloudflare R2 (`s3`/`r2`) private object storage requirement in production (`apps/api/src/config/configuration.ts` and `StorageService`).

### Outstanding / Requires Live Dashboard Verification
- **Production R2 Bucket & Credentials:** Production R2 credentials (`STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`) must be configured in Render to match the production bucket; staging must use separate R2 credentials and resources. Live R2 upload/download verification requires running against the deployed service.
- **Automated Backups & Recovery Testing:** Neon automated backup retention and PITR restore drills must be verified in the Neon Console (see `docs/recovery-runbook.md`).
- **Monitoring, Alerting & Custom Domains:** `ALERT_WEBHOOK_URL` is supported in the API for critical error alerts; external uptime monitoring and custom domains are configured outside the repository.

---

## 5. Deployment Verification Checklist

1. Confirm `npm run prisma:migrate:deploy` succeeds against the Neon production database.
2. Verify `GET https://pesa-plan.onrender.com/api/v1/health` returns `200 OK` with `defaultCurrency: "KES"` and `timezone: "Africa/Nairobi"`.
3. Verify `GET https://pesa-plan.onrender.com/api/docs` loads the Swagger UI.
4. Confirm `https://pesa-plan.vercel.app/` loads and direct refreshes on `/login` and `/groups` do not 404.
5. Verify login, session refresh across reload, and group/account workflows against the live API.
