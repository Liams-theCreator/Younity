CREATE TABLE "session_rotations" (
  "id" UUID PRIMARY KEY,
  "generation" INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "session_rotations_expiresAt_idx" ON "session_rotations"("expiresAt");
