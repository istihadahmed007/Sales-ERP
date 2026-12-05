-- Non-destructive additive column for server-side platform operator authorization on operational endpoints.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_platform_operator" BOOLEAN NOT NULL DEFAULT false;
