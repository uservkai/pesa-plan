# Pesa-plan Security & Financial Governance

All controls below are implemented in the current codebase. Items that are **not** implemented are listed honestly in section 3.

## 1. Implemented controls

| Area | Control | Where |
| --- | --- | --- |
| HTTP hardening | `helmet` security headers | `apps/api/src/main.ts` |
| CORS | Explicit origin allow-list from `CORS_ORIGINS`, credentials enabled | `main.ts`, `config/configuration.ts` |
| Input validation | Global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted` | `main.ts`, `*/dto/*.ts` |
| Rate limiting | `@nestjs/throttler` globally; stricter limits on sensitive public routes | `app.module.ts`, controllers |
| Password storage | `bcryptjs` hashing; reset tokens stored only as hashes | `auth/auth.service.ts` |
| Sessions | Short-lived JWT access token; `httpOnly`, `Secure`, `SameSite=None` refresh cookie in production; refresh rotation; per-device `UserSession` records; logout and logout-all | `auth/*` |
| Authorization (RBAC / IDOR protection) | `JwtAuthGuard`, `GroupPermissionGuard`, `AccountPermissionGuard` verify authentication, active membership, account access, permission and account status on every protected route | `rbac/*`, `auth/jwt-auth.guard.ts` |
| Separation of duties | Expense creators cannot approve their own expenses (unless account policy explicitly allows) | `expenses/*` |
| Immutable ledger | Posted transactions/journal entries cannot be edited or deleted; reversals only; debits must equal credits | `ledger/*` |
| Idempotency | `idempotencyKey` prevents double-posting on retried requests | `common/idempotency/*` |
| Audit trail | Immutable `AuditLog` for authentication, membership, financial and reconciliation actions | `audit/*` |
| Private file storage | Statements stored in a private R2 bucket (random keys) and served only through an authenticated, permission-checked download endpoint; failed uploads are cleaned up | `storage/*`, `reconciliation/*` |
| Safe errors | `HttpExceptionFilter` hides stack traces and credentials | `common/filters/*` |
| Account deletion | Password-confirmed request, immediate session revocation, 90-day grace period with cancellation; financial and audit records retained for group integrity | `users/*` |
| Secret hygiene | `.env` ignored by Git; production start-up fails without `JWT_SECRET`, `JWT_REFRESH_SECRET` and full R2 settings | `config/configuration.ts`, `.gitignore` |
| Test isolation | E2E tests refuse to run against `NODE_ENV=production` or a non-test database | `apps/api/test/e2e-safety-check.ts` |
| Monitoring | Structured request/error logs and optional alert webhook for 5xx, storage and database failures | `monitoring/*` |

## 2. Contribution privacy

Accounts in `PRIVATE` contribution-visibility mode filter individual contributor details on the server for ordinary members.

## 3. Known gaps (not implemented)

- **No email/SMS delivery.** Password-reset tokens are issued and hashed, but there is no channel to deliver them and no reset screen in the web UI; email ownership is not verified.
- **No MFA.** Schema fields are reserved only.
- **No account lockout.** Brute-force protection relies on rate limiting.
- **Legal review pending.** Data handling is designed with data minimisation and auditability in mind and aimed at Kenya's Data Protection Act, 2019, but no formal legal review has been done.
