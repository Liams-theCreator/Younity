BEGIN;

ALTER TABLE "events" ADD COLUMN "removed_at" TIMESTAMPTZ(6);

CREATE TABLE "attendances" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "checked_in_by_id" UUID NOT NULL,
    "checked_in_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "attendances_booking_id_key" ON "attendances"("booking_id");

ALTER TABLE "attendances" ADD CONSTRAINT "attendances_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "event_registrations"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_checked_in_by_id_fkey"
    FOREIGN KEY ("checked_in_by_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT;
