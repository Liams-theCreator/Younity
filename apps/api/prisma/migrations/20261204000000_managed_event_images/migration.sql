CREATE TABLE "managed_event_images" (
    "filename" VARCHAR(41) NOT NULL,
    "owner_id" UUID NOT NULL,
    "removed_at" TIMESTAMP(6),

    CONSTRAINT "managed_event_images_pkey" PRIMARY KEY ("filename")
);
