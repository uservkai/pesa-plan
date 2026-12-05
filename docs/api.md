# Pesa-plan API Documentation

## 1. Conventions

- **Base path:** `/api/v1`
- **Interactive OpenAPI / Swagger UI:** `/api/docs`
- **Validation:** Global NestJS `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).
- **Error envelope:** Standardized by `HttpExceptionFilter`:
  ```json
  {
    "success": false,
    "statusCode": 400,
    "timestamp": "2026-12-05T07:30:00.000Z",
    "path": "/api/v1/...",
    "error": "..."
  }
  ```

## 2. Implemented Endpoints (Phase 1)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Service and PostgreSQL connectivity readiness check |

## 3. Planned Route Groups (Phases 2–8, per SRS §17)

- `/api/v1/auth/*` & `/api/v1/users/*` (Phase 2)
- `/api/v1/groups/*` & `/api/v1/invitations/*` (Phase 3)
- `/api/v1/accounts/*` (Phase 4)
- `/api/v1/transactions/*` (Phase 5)
- `/api/v1/accounts/:accountId/pledges`, `contributions`, `expenses` (Phases 6)
- `/api/v1/accounts/:accountId/savings`, `shares`, `loans` (Phase 7)
- `/api/v1/accounts/:accountId/statements`, `reconciliation` (Phase 8)
- `/api/v1/accounts/:accountId/reports/*` (Phases 6–9)
