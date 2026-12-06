-- Non-destructive additive columns for strict isolation of demo preview users and demo sandbox tenants.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_demo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "is_demo" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "users_is_demo_idx" ON "users"("is_demo");
CREATE INDEX IF NOT EXISTS "tenants_is_demo_idx" ON "tenants"("is_demo");
