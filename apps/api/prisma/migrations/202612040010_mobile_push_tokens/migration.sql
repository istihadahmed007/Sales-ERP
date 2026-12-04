-- Add optional Firebase Cloud Messaging (FCM) device push token fields to user_sessions
ALTER TABLE "user_sessions"
  ADD COLUMN IF NOT EXISTS "push_token" VARCHAR(512),
  ADD COLUMN IF NOT EXISTS "push_provider" VARCHAR(32),
  ADD COLUMN IF NOT EXISTS "push_registered_at" TIMESTAMPTZ(6);
