# Pesa-plan Deployment Guide

## 1. Target Managed Architecture (SRS §22)

- **Frontend (`apps/web`):** Vercel (static Vite build from `apps/web/dist`)
- **Backend (`apps/api`):** Managed Node.js host (Node 24 LTS or Node 26 Active LTS)
- **Database:** Managed PostgreSQL provider
- **Object Storage:** S3-compatible private bucket (`STORAGE_PROVIDER=s3`)
- **Email:** Configured transactional SMTP provider (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`)

## 2. Build & Start Commands

### Backend (`apps/api`)
- **Install:** `npm ci`
- **Generate Prisma Client:** `npm run prisma:generate`
- **Apply Migrations:** `npm run prisma:migrate:deploy`
- **Build:** `npm run build:api`
- **Start:** `npm --workspace=apps/api run start:prod`

### Frontend (`apps/web`)
- **Install:** `npm ci`
- **Build:** `npm run build:web`
- **Output Directory:** `apps/web/dist`
- **Required Env:** `VITE_API_URL=https://api.example.com/api/v1`

## 3. Pre-Deployment Checklist

1. Configure all production secrets in hosting environment variables (never commit `.env`).
2. Restrict `CORS_ORIGINS` to the deployed frontend domain(s) over HTTPS.
3. Verify `prisma migrate deploy` succeeds against the production PostgreSQL database.
4. Confirm demonstration seed data is not loaded in production.
5. Verify private object storage (`STORAGE_PROVIDER=s3`) and automated PostgreSQL backups/restoration procedures.
