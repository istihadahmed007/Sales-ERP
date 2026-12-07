# SalesFlow ERP

Production-oriented, multi-company, AI-assisted ERP monorepo built sequentially following the architecture specification in [docs/README.md](./docs/README.md).

> **Branch note:** `main` preserves the initial client-side Vite wholesale MVP (`Northstar Sales ERP`). `feat/salesflow-monorepo` implements the full-stack SalesFlow ERP platform sequentially across Phases 0–12.

---

## Monorepo Structure

- `apps/web` — Next.js App Router + TypeScript + Tailwind CSS v4 frontend
- `apps/api` — NestJS + TypeScript REST/OpenAPI API + Prisma ORM + BullMQ background workers + Pino logging
- `packages/shared-types` — Shared TypeScript DTOs, health/error contracts, and module enums
- `infra/docker` — Multi-stage Dockerfiles (`Dockerfile.api`, `Dockerfile.web`) and `docker-compose.yml`
- `.github/workflows/ci.yml` — Continuous Integration workflow (install, Prisma generate, build, typecheck, test)
- `docs/` — Phase 0 architecture, ER diagram, module contracts, OpenAPI spec, RBAC, workflows, security strategy, and roadmap

---

## Quick Start

1. Copy `.env.example` to `.env` and fill in your hosted `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, and JWT secrets (never commit `.env`).
2. Install workspace dependencies and generate Prisma client:

```powershell
npm.cmd install
npm.cmd run prisma:generate
```

3. Apply PostgreSQL migrations once `DATABASE_URL` and `DIRECT_URL` are configured:

```powershell
npm.cmd run prisma:migrate
```

4. Build, typecheck, and run unit tests:

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test
```

5. Start services in separate terminals:

```powershell
npm.cmd run dev:api      # NestJS API on :4000 + Swagger at /api/docs
npm.cmd run dev:worker   # BullMQ worker listening on Redis
npm.cmd run dev:web      # Next.js web app on :3000
```
