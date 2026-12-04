# SalesFlow ERP — API Conventions & Infrastructure Standards

## Versioning & Base Path

- **Global Prefix**: `/api`
- **URI Versioning**: `/api/v{major}/...` (default active version: `v1`)
- **Health Endpoints** (unversioned operational probes + versioned API status):
  - `GET /api/health` — Full readiness probe (PostgreSQL, Redis, BullMQ queue connectivity, memory/disk thresholds)
  - `GET /api/health/live` — Liveness probe (process up)
  - `GET /api/health/ready` — Readiness probe (DB + Redis ready)
  - `GET /api/v1/system/info` — Version, environment, enabled core capabilities
- **OpenAPI / Swagger**:
  - Interactive UI: `GET /api/docs` (configurable via `SWAGGER_ENABLED`)
  - Machine-readable JSON: `GET /api/docs-json`

---

## Standard Response Envelope

### Success Response
```json
{
  "success": true,
  "data": {},
  "meta": {
    "requestId": "c1f3c6f4-4c6c-4a62-b1c1-9a14df1c9b2e",
    "timestamp": "2026-11-29T17:30:00.000Z",
    "version": "1"
  }
}
```

### Error Response (Global Exception Filter)
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "statusCode": 400,
    "details": [
      {
        "field": "slug",
        "message": "slug must match ^[a-z0-9-]+$"
      }
    ]
  },
  "meta": {
    "requestId": "c1f3c6f4-4c6c-4a62-b1c1-9a14df1c9b2e",
    "timestamp": "2026-11-29T17:30:00.000Z",
    "path": "/api/v1/tenants",
    "version": "1"
  }
}
```

---

## Validation & Error Mapping

1. **Transport DTO Validation**: Global NestJS `ValidationPipe` strips unknown fields (`whitelist: true`), rejects extra fields (`forbidNonWhitelisted: true`), and transforms primitives cleanly.
2. **Domain / Contract Validation**: Shared Zod schemas in `@salesflow/contracts` ensure Web, API, and external integrations share identical constraints.
3. **Database Error Translation**: Prisma known request errors (`P2002` unique violation → `409 Conflict`, `P2025` record not found → `404 Not Found`, `P2003` foreign key violation → `400 Bad Request`) are normalized centrally in `GlobalExceptionFilter`.
4. **Sensitive Data Redaction**: Request headers (`authorization`, `cookie`, `x-api-key`) and body secrets (`password`, `token`, `secret`) are redacted from structured Pino logs.

---

## Background Processing (Redis & BullMQ)

- Redis serves as both cache/coordination backend and BullMQ transport.
- Dedicated foundational queue: `system-tasks` (with heartbeats/smoke jobs and standardized retry/backoff defaults).
- BullMQ workers only process jobs when `WORKER_ENABLED=true` (or dedicated worker entrypoint), enabling single-process local dev and horizontally scalable API/worker separation in production.
