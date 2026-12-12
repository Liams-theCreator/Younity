ALTER TABLE "users"
  ADD COLUMN "reset_token_hash" VARCHAR(64),
  ADD COLUMN "reset_expires_at" TIMESTAMP(6),
  ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "users_reset_token_hash_key" ON "users"("reset_token_hash");
