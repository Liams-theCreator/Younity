ALTER TABLE "events"
  ADD COLUMN "removal_reason" TEXT,
  ADD COLUMN "removed_by_id" UUID;

ALTER TABLE "events"
  ADD CONSTRAINT "events_removed_by_id_fkey"
  FOREIGN KEY ("removed_by_id") REFERENCES "users"("id")
  ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE INDEX "events_removed_by_id_idx" ON "events"("removed_by_id");
