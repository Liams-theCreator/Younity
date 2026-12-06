CREATE TABLE "organizer_api_keys" (
    "id" UUID NOT NULL,
    "organizer_id" UUID NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "window_ends_at" TIMESTAMPTZ(6),
    "request_count" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "organizer_api_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "organizer_api_keys_organizer_id_fkey" FOREIGN KEY ("organizer_id")
        REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "organizer_api_keys_key_hash_key" ON "organizer_api_keys"("key_hash");
CREATE INDEX "organizer_api_keys_organizer_id_idx" ON "organizer_api_keys"("organizer_id");
