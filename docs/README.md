# SalesFlow ERP — Phase 0: Architecture & Engineering Specification

This directory contains the complete **Phase 0** architectural blueprint for **SalesFlow ERP** — a production-grade, multi-company, AI-powered ERP spanning a Next.js web application, NestJS API + worker backend, PostgreSQL + Prisma database, Redis + BullMQ job queues, S3-compatible object storage, and a native Kotlin + Jetpack Compose offline-first Android application.

> **Branch Strategy:** The initial client-side wholesale MVP (`Northstar Sales ERP`) remains preserved on `main`. `feat/salesflow-monorepo` transitions the repository into the full-stack SalesFlow ERP platform sequentially across Phases 0–12.

## Documentation Index

| Document | Scope |
| --- | --- |
| [01-system-architecture.md](./01-system-architecture.md) | System topology, monorepo layout, tech stack decisions, sync & scalability architecture |
| [02-database-er-diagram.md](./02-database-er-diagram.md) | Full multi-tenant ER diagram, core tables, double-entry & inventory invariants |
| [03-module-relationships.md](./03-module-relationships.md) | Domain dependency graph, shared-core integration for Retail POS & Travel extensions |
| [04-api-specifications.md](./04-api-specifications.md) | REST + OpenAPI 3.1 conventions, tenant headers, idempotency, endpoint catalog, Android sync |
| [05-roles-and-permissions.md](./05-roles-and-permissions.md) | Role-based access control (RBAC), branch scoping, and AI approval guardrails |
| [06-business-workflows.md](./06-business-workflows.md) | End-to-end transactional flows, state machines, accounting & stock side effects |
| [07-security-strategy.md](./07-security-strategy.md) | Multi-tenant isolation, auth/OAuth, encryption, audit immutability, AI & S3 security |
| [08-development-roadmap.md](./08-development-roadmap.md) | Phases 1–12 execution plan, acceptance gates, and required environment variables |
