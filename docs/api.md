# Pesa-plan API Documentation

The REST API exposes **149 endpoints** across 15 domain modules. This reference is generated from the NestJS controllers in `apps/api/src/**/*.controller.ts`; the always-current, interactive version is the Swagger UI at `/api/docs` ([live](https://pesa-plan.onrender.com/api/docs)).

## 1. Conventions

- **Base path:** `/api/v1`
- **Interactive OpenAPI / Swagger UI:** `/api/docs`
- **Authentication:** `Authorization: Bearer <accessToken>` (JWT, 15 min). The refresh token lives in an `httpOnly` cookie (`pesa_refresh_token`) and is rotated on `POST /auth/refresh`. Only routes marked `@Public()` work without a token: register, login, refresh, forgot/reset password, `users/me/deletion-cancel` (authenticates with email + password in the body, rate-limited to 10/min because the session is revoked when deletion is requested), the contact form, health checks and the API root.
- **Authorization:** every group- or account-scoped route is protected server-side by `GroupPermissionGuard` / `AccountPermissionGuard` using the caller's role, account-level role and permission overrides.
- **Validation:** global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- **Idempotency:** money-moving requests (contributions, savings, loan and welfare payments, expenses) accept an optional `idempotencyKey` in the request body, so a retried request cannot double-post.
- **Error envelope** (`HttpExceptionFilter`):

```json
{ "success": false, "statusCode": 400, "timestamp": "2026-12-05T07:30:00.000Z", "path": "/api/v1/...", "error": "..." }
```

## 2. Health response (example shape)

`GET /api/v1/health` is public and reports service, database and storage status:

```json
{
  "status": "ok",
  "service": "pesa-plan-api",
  "version": "0.1.0",
  "database": "connected",
  "storage": { "provider": "s3", "configured": true },
  "defaultCurrency": "KES",
  "timezone": "Africa/Nairobi",
  "timestamp": "2026-12-13T09:00:00.000Z"
}
```

`GET /api/v1/health/ready` returns `503` when the database is unreachable.

## 3. Endpoints by module

### Authentication & sessions (11)

| Method | Path |
| --- | --- |
| `POST` | `/api/v1/auth/register` |
| `POST` | `/api/v1/auth/login` |
| `POST` | `/api/v1/auth/refresh` |
| `POST` | `/api/v1/auth/logout` |
| `POST` | `/api/v1/auth/logout-all` |
| `GET` | `/api/v1/auth/sessions` |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` |
| `GET` | `/api/v1/auth/me` |
| `POST` | `/api/v1/auth/change-password` |
| `POST` | `/api/v1/auth/forgot-password` |
| `POST` | `/api/v1/auth/reset-password` |

### User profile & account deletion (6)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/users/me` |
| `PATCH` | `/api/v1/users/me` |
| `GET` | `/api/v1/users/me/groups` |
| `GET` | `/api/v1/users/me/invitations` |
| `POST` | `/api/v1/users/me/deletion-request` |
| `POST` | `/api/v1/users/me/deletion-cancel` |

### Groups, memberships & invitations (22)

| Method | Path |
| --- | --- |
| `POST` | `/api/v1/groups` |
| `GET` | `/api/v1/groups` |
| `POST` | `/api/v1/groups/join-requests` |
| `GET` | `/api/v1/groups/:groupId` |
| `PATCH` | `/api/v1/groups/:groupId` |
| `POST` | `/api/v1/groups/:groupId/archive` |
| `POST` | `/api/v1/groups/:groupId/switch` |
| `GET` | `/api/v1/groups/:groupId/roles` |
| `GET` | `/api/v1/groups/:groupId/members` |
| `PATCH` | `/api/v1/groups/:groupId/members/:memberId/role` |
| `PATCH` | `/api/v1/groups/:groupId/members/:memberId/position` |
| `POST` | `/api/v1/groups/:groupId/transfer-ownership` |
| `DELETE` | `/api/v1/groups/:groupId/members/:memberId` |
| `POST` | `/api/v1/groups/:groupId/leave` |
| `POST` | `/api/v1/groups/:groupId/invitations` |
| `GET` | `/api/v1/groups/:groupId/invitations` |
| `DELETE` | `/api/v1/groups/:groupId/invitations/:invitationId` |
| `GET` | `/api/v1/groups/:groupId/requests` |
| `POST` | `/api/v1/groups/:groupId/requests/:requestId/approve` |
| `POST` | `/api/v1/groups/:groupId/requests/:requestId/reject` |
| `POST` | `/api/v1/invitations/:invitationId/accept` |
| `POST` | `/api/v1/invitations/:invitationId/reject` |

### Financial accounts & account access (13)

| Method | Path |
| --- | --- |
| `POST` | `/api/v1/groups/:groupId/accounts` |
| `GET` | `/api/v1/groups/:groupId/accounts` |
| `GET` | `/api/v1/accounts/:accountId` |
| `PATCH` | `/api/v1/accounts/:accountId` |
| `POST` | `/api/v1/accounts/:accountId/deactivate` |
| `POST` | `/api/v1/accounts/:accountId/reopen` |
| `DELETE` | `/api/v1/accounts/:accountId` |
| `GET` | `/api/v1/accounts/:accountId/audit-logs` |
| `GET` | `/api/v1/accounts/:accountId/roles` |
| `GET` | `/api/v1/accounts/:accountId/members` |
| `POST` | `/api/v1/accounts/:accountId/members` |
| `PATCH` | `/api/v1/accounts/:accountId/members/:memberId` |
| `DELETE` | `/api/v1/accounts/:accountId/members/:memberId` |

### Double-entry ledger & transactions (10)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/accounts/:accountId/ledger` |
| `GET` | `/api/v1/accounts/:accountId/ledger/integrity` |
| `GET` | `/api/v1/accounts/:accountId/ledger-accounts` |
| `POST` | `/api/v1/accounts/:accountId/ledger-accounts` |
| `POST` | `/api/v1/accounts/:accountId/transactions` |
| `GET` | `/api/v1/accounts/:accountId/transactions` |
| `GET` | `/api/v1/transactions/:transactionId` |
| `POST` | `/api/v1/transactions/:transactionId/submit` |
| `POST` | `/api/v1/transactions/:transactionId/post` |
| `POST` | `/api/v1/transactions/:transactionId/reverse` |

### Fundraising, pledges & contributions (8)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/accounts/:accountId/fundraising` |
| `PUT` | `/api/v1/accounts/:accountId/fundraising/campaign` |
| `GET` | `/api/v1/accounts/:accountId/pledges` |
| `POST` | `/api/v1/accounts/:accountId/pledges` |
| `PATCH` | `/api/v1/accounts/:accountId/pledges/:pledgeId/cancel` |
| `GET` | `/api/v1/accounts/:accountId/contributions` |
| `POST` | `/api/v1/accounts/:accountId/contributions` |
| `POST` | `/api/v1/accounts/:accountId/contributions/:contributionId/reverse` |

### Savings & lending (16)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/accounts/:accountId/savings` |
| `GET` | `/api/v1/accounts/:accountId/savings/configuration` |
| `PUT` | `/api/v1/accounts/:accountId/savings/configuration` |
| `POST` | `/api/v1/accounts/:accountId/savings/deposits` |
| `POST` | `/api/v1/accounts/:accountId/savings/withdrawals` |
| `GET` | `/api/v1/accounts/:accountId/loans/configuration` |
| `PUT` | `/api/v1/accounts/:accountId/loans/configuration` |
| `GET` | `/api/v1/accounts/:accountId/loans/applications` |
| `POST` | `/api/v1/accounts/:accountId/loans/applications` |
| `POST` | `/api/v1/accounts/:accountId/loans/applications/:applicationId/review` |
| `POST` | `/api/v1/accounts/:accountId/loans/applications/:applicationId/withdraw` |
| `GET` | `/api/v1/accounts/:accountId/loans` |
| `POST` | `/api/v1/accounts/:accountId/loans/:loanId/disburse` |
| `POST` | `/api/v1/accounts/:accountId/loans/:loanId/assess-interest` |
| `POST` | `/api/v1/accounts/:accountId/loans/:loanId/repayments` |
| `GET` | `/api/v1/accounts/:accountId/loans/export/csv` |

### Shares, schedules, penalties & distributions (29)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/accounts/:accountId/shares/summary` |
| `GET` | `/api/v1/accounts/:accountId/shares/pool-position` |
| `PUT` | `/api/v1/accounts/:accountId/shares/configuration` |
| `GET` | `/api/v1/accounts/:accountId/shares/periods` |
| `POST` | `/api/v1/accounts/:accountId/shares/periods` |
| `PATCH` | `/api/v1/accounts/:accountId/shares/periods/:periodId` |
| `GET` | `/api/v1/accounts/:accountId/shares/transactions` |
| `POST` | `/api/v1/accounts/:accountId/shares/purchase` |
| `POST` | `/api/v1/accounts/:accountId/shares/transactions/:shareTxId/review` |
| `POST` | `/api/v1/accounts/:accountId/shares/redeem` |
| `POST` | `/api/v1/accounts/:accountId/shares/redemptions/:shareTxId/complete` |
| `POST` | `/api/v1/accounts/:accountId/shares/transfer` |
| `PATCH` | `/api/v1/accounts/:accountId/shares/members/:userId/status` |
| `GET` | `/api/v1/accounts/:accountId/shares/arrangements` |
| `POST` | `/api/v1/accounts/:accountId/shares/arrangements` |
| `GET` | `/api/v1/accounts/:accountId/shares/obligations` |
| `GET` | `/api/v1/accounts/:accountId/shares/payments` |
| `POST` | `/api/v1/accounts/:accountId/shares/payments` |
| `POST` | `/api/v1/accounts/:accountId/shares/payments/:paymentId/verify` |
| `GET` | `/api/v1/accounts/:accountId/shares/penalties` |
| `POST` | `/api/v1/accounts/:accountId/shares/penalties/assess` |
| `POST` | `/api/v1/accounts/:accountId/shares/penalties/:penaltyId/waive` |
| `POST` | `/api/v1/accounts/:accountId/shares/penalties/:penaltyId/dispute` |
| `POST` | `/api/v1/accounts/:accountId/shares/income-expenses` |
| `GET` | `/api/v1/accounts/:accountId/shares/distributions` |
| `POST` | `/api/v1/accounts/:accountId/shares/distributions` |
| `POST` | `/api/v1/accounts/:accountId/shares/distributions/:distributionId/approve` |
| `POST` | `/api/v1/accounts/:accountId/shares/distributions/:distributionId/allocations/:allocationId/pay` |
| `GET` | `/api/v1/accounts/:accountId/shares/export/csv` |

### Expenses & approvals (6)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/accounts/:accountId/expenses/approval-rule` |
| `PUT` | `/api/v1/accounts/:accountId/expenses/approval-rule` |
| `GET` | `/api/v1/accounts/:accountId/expenses` |
| `POST` | `/api/v1/accounts/:accountId/expenses` |
| `POST` | `/api/v1/accounts/:accountId/expenses/:expenseId/decide` |
| `POST` | `/api/v1/accounts/:accountId/expenses/:expenseId/pay` |

### Welfare & emergency assistance (6)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/accounts/:accountId/welfare/summary` |
| `PUT` | `/api/v1/accounts/:accountId/welfare/configuration` |
| `POST` | `/api/v1/accounts/:accountId/welfare/contributions` |
| `POST` | `/api/v1/accounts/:accountId/welfare/requests` |
| `POST` | `/api/v1/accounts/:accountId/welfare/requests/:requestId/review` |
| `POST` | `/api/v1/accounts/:accountId/welfare/requests/:requestId/disburse` |

### Statement upload & reconciliation (13)

| Method | Path |
| --- | --- |
| `POST` | `/api/v1/accounts/:accountId/statements/upload` |
| `POST` | `/api/v1/accounts/:accountId/statements/:statementId/import` |
| `GET` | `/api/v1/accounts/:accountId/statements` |
| `GET` | `/api/v1/accounts/:accountId/statements/:statementId` |
| `GET` | `/api/v1/accounts/:accountId/statements/:statementId/download` |
| `GET` | `/api/v1/accounts/:accountId/reconciliation/sessions` |
| `POST` | `/api/v1/accounts/:accountId/reconciliation/sessions` |
| `GET` | `/api/v1/accounts/:accountId/reconciliation/sessions/:sessionId` |
| `POST` | `/api/v1/accounts/:accountId/reconciliation/sessions/:sessionId/matches/manual` |
| `POST` | `/api/v1/accounts/:accountId/reconciliation/sessions/:sessionId/matches/:matchId/decide` |
| `POST` | `/api/v1/accounts/:accountId/reconciliation/sessions/:sessionId/external/:externalTxId/dispute` |
| `POST` | `/api/v1/accounts/:accountId/reconciliation/sessions/:sessionId/complete` |
| `GET` | `/api/v1/accounts/:accountId/reconciliation/sessions/:sessionId/report.csv` |

### In-app notifications (5)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/notifications` |
| `GET` | `/api/v1/notifications/unread-count` |
| `GET` | `/api/v1/notifications/:notificationId` |
| `POST` | `/api/v1/notifications/:notificationId/read` |
| `POST` | `/api/v1/notifications/read-all` |

### Public contact form (1)

| Method | Path |
| --- | --- |
| `POST` | `/api/v1/contact` |

### Health & readiness (2)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/health` |
| `GET` | `/api/v1/health/ready` |

### API root (1)

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/` |
