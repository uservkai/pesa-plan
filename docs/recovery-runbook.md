# Pesa-plan Neon PostgreSQL Backup, PITR & Recovery Runbook

## 1. Current Status & Plan Verification

> **Important:** Neon plan tier, exact PITR restore window, and retention settings cannot be verified from the repository alone and require checking the Neon Console (**Project → Settings → Storage / History**). No live Neon PITR restore drill has been executed as part of repository verification.

Typical Neon plan capabilities (verify your actual plan in the Neon Console):
- **Free plan:** Instant branching and Point-in-Time Restore (PITR) within a short history window (typically 24 hours / up to 7 days depending on current Neon Free tier limits).
- **Launch / Scale plans:** Configurable PITR history window (7–30 days) and scheduled snapshots.

## 2. When Recovery Is Appropriate

Perform a database recovery only for severe incidents such as:
- Accidental mass data deletion or corruption (e.g., unintended manual SQL, migration defect).
- Compromised credentials resulting in unauthorized data modification.
- Application bug that wrote invalid state across multiple records.

Do **not** use database restore to "undo" a single valid posted financial transaction; Pesa-plan's ledger is immutable and single-transaction corrections must use proper reversal/adjustment entries.

## 3. Identifying the Correct Recovery Point

1. Check **AuditLog** (`createdAt`, `action`, `actorUserId`) and **Render API Logs** (`X-Request-Id` and UTC timestamps) to pinpoint the exact UTC timestamp just **before** the incident occurred.
2. Record the target recovery timestamp in ISO-8601 UTC format (e.g., `2026-12-12T09:15:00Z`).

## 4. Isolated Branch Restore Procedure (Safe / Non-Destructive)

**Never overwrite the production `main` branch directly during testing or investigation.**

1. Open **Neon Console → Your Project → Branches → Create Branch**.
2. Select **Parent branch:** `main` (production).
3. Under **Include data up to**, choose **Time (PITR)** and enter the target UTC timestamp (or **Current** for a schema/backup drill).
4. Name the branch clearly, e.g., `restore-drill-YYYYMMDD-HHMM` or `recovery-candidate-YYYYMMDD`.
5. Copy the **pooled** and **unpooled** connection strings for the new branch.
6. Verify schema and migrations against the isolated branch (read-only) using PowerShell:
   ```powershell
   $env:DATABASE_URL = "<restored-branch-unpooled-url>"
   npm --workspace=apps/api exec -- prisma migrate status
   Remove-Item Env:DATABASE_URL
   ```
   *(On bash/zsh: `DATABASE_URL="<restored-branch-unpooled-url>" npm --workspace=apps/api exec -- prisma migrate status`)*
7. Run the read-only financial & relational integrity check using PowerShell:
   ```powershell
   $env:DATABASE_URL = "<restored-branch-url>"
   npx ts-node --transpile-only apps/api/prisma/verify-restored-db.ts
   Remove-Item Env:DATABASE_URL
   ```
   *(On bash/zsh: `DATABASE_URL="<restored-branch-url>" npx ts-node --transpile-only apps/api/prisma/verify-restored-db.ts`)*
8. Confirm:
   - `status` is `"VERIFIED"`.
   - `unfinishedMigrations` is `[]`.
   - `unbalancedJournalEntries` is `0` (all `JournalEntry` debits equal credits).
   - `accountMemberships`, `auditLogs`, `externalStatements`, `uploadedFiles`, and `reconciliationSessions` counts match expectations.
9. Point a local or staging API instance at the restored branch and verify `/api/v1/health` returns `database: "connected"`.

## 5. Controlled Production Recovery Plan

If the isolated branch is verified and production must be restored:

1. **Approval:** Production recovery requires explicit sign-off from:
   - **Project Owner / Technical Lead**
   - **Group / Operations Administrator** (if live user data is affected)
2. **Maintenance Window:** Put the API into maintenance or pause traffic in Render to prevent new writes during cutover.
3. **Preserve Pre-Recovery Evidence:** Keep the current production branch (rename or snapshot it as `pre-recovery-YYYYMMDD`) for forensic comparison.
4. **Assess Post-Recovery-Point Transactions:**
   - Any legitimate transactions, registrations, group memberships, or statement uploads committed **after** the recovery timestamp will be **lost** in the restored branch.
   - Export/inspect those delta records from `pre-recovery-YYYYMMDD` (`FinancialTransaction`, `JournalEntry`, `AuditLog`, `UploadedFile`) and reconcile/re-enter them cleanly after cutover.
5. **Cutover:**
   - Either promote/restore the verified branch in Neon Console (**Restore** action on `main` or swap `DATABASE_URL` / `DATABASE_URL_UNPOOLED` in Render to the verified branch).
   - Run `npm run prisma:migrate:deploy` only if required and verified on staging first.
   - Restart Render service and verify `/api/v1/health/ready` returns `200 OK`.
