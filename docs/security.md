# Pesa-plan Security & Financial Governance

## 1. Phase 1 Controls Implemented

- **HTTP Hardening:** `helmet` middleware enabled in `apps/api/src/main.ts`.
- **Strict CORS:** Configured via `CORS_ORIGINS` environment variable with explicit credentials support.
- **DTO Strictness:** Global `ValidationPipe` strips unknown properties (`whitelist: true`) and rejects unapproved payloads (`forbidNonWhitelisted: true`).
- **Safe Error Handling:** `HttpExceptionFilter` prevents leaking internal stack traces or database credentials in API responses.
- **Secret Hygiene:** `.gitignore` blocks `.env` files, private upload directories, and build artifacts from version control.

## 2. Architectural Security Commitments (Phases 2–8)

- **Backend-Enforced RBAC & IDOR Prevention:** Every group- and account-scoped route will verify user authentication, active group membership, account access, required permission, and account status on the server.
- **Contribution Privacy:** Accounts configured in `PRIVATE` mode will filter individual contributor details on the backend for ordinary members.
- **Immutable Ledger & Separation of Duties:** Posted `FinancialTransaction` and `JournalEntry` records cannot be edited or deleted; corrections require reversal and replacement entries. Expense creators cannot self-approve unless explicitly allowed by account policy.
- **Private Document Storage:** Uploaded statements and supporting receipts are stored outside public web roots (`local` private directory in dev, private `S3` bucket in production) and served only after server-side authorization checks.
- **Data Protection:** Designed with data minimization and auditable logging aligned with Kenya's Data Protection Act, 2019 (legal review required prior to production launch).
