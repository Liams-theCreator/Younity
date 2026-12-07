CREATE TABLE "student_avatars" (
    "user_id" UUID NOT NULL,
    "version" UUID NOT NULL,
    "media_type" VARCHAR(32) NOT NULL,
    "data" BYTEA NOT NULL,
    CONSTRAINT "student_avatars_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "student_avatars_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "student_friendships" (
    "id" UUID NOT NULL,
    "first_id" UUID NOT NULL,
    "second_id" UUID NOT NULL,
    "sent_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(6),
    CONSTRAINT "student_friendships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "student_friendships_pair_check" CHECK ("first_id" < "second_id"),
    CONSTRAINT "student_friendships_sender_check" CHECK ("sent_by_id" IN ("first_id", "second_id")),
    CONSTRAINT "student_friendships_first_id_fkey" FOREIGN KEY ("first_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "student_friendships_second_id_fkey" FOREIGN KEY ("second_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "student_friendships_first_id_second_id_key" ON "student_friendships"("first_id", "second_id");
CREATE INDEX "student_friendships_second_id_idx" ON "student_friendships"("second_id");
