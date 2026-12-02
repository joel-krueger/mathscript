-- CreateTable
CREATE TABLE "parent_students" (
    "parent_user_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_students_pkey" PRIMARY KEY ("parent_user_id","student_id")
);

-- CreateTable
CREATE TABLE "parent_invites" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "redeemed_by_user_id" UUID,
    "redeemed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_codes" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "redeemed_by_user_id" UUID,
    "redeemed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "parent_students_student_id_idx" ON "parent_students"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "parent_invites_code_key" ON "parent_invites"("code");

-- CreateIndex
CREATE INDEX "parent_invites_student_id_idx" ON "parent_invites"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "transfer_codes_code_key" ON "transfer_codes"("code");

-- CreateIndex
CREATE INDEX "transfer_codes_student_id_idx" ON "transfer_codes"("student_id");

-- AddForeignKey
ALTER TABLE "parent_students" ADD CONSTRAINT "parent_students_parent_user_id_fkey" FOREIGN KEY ("parent_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_students" ADD CONSTRAINT "parent_students_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_invites" ADD CONSTRAINT "parent_invites_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_invites" ADD CONSTRAINT "parent_invites_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_invites" ADD CONSTRAINT "parent_invites_redeemed_by_user_id_fkey" FOREIGN KEY ("redeemed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_codes" ADD CONSTRAINT "transfer_codes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_codes" ADD CONSTRAINT "transfer_codes_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_codes" ADD CONSTRAINT "transfer_codes_redeemed_by_user_id_fkey" FOREIGN KEY ("redeemed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written CHECKs for parent_invites (Prisma can't express them).
ALTER TABLE "parent_invites" ADD CONSTRAINT "parent_invites_code_format" CHECK ("code" ~ '^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{8}$');
ALTER TABLE "parent_invites" ADD CONSTRAINT "parent_invites_expires_after_created" CHECK ("expires_at" > "created_at");
ALTER TABLE "parent_invites" ADD CONSTRAINT "parent_invites_redeemer_has_time" CHECK ("redeemed_by_user_id" IS NULL OR "redeemed_at" IS NOT NULL);

-- Hand-written CHECKs for transfer_codes (Prisma can't express them).
ALTER TABLE "transfer_codes" ADD CONSTRAINT "transfer_codes_code_format" CHECK ("code" ~ '^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{8}$');
ALTER TABLE "transfer_codes" ADD CONSTRAINT "transfer_codes_expires_after_created" CHECK ("expires_at" > "created_at");
ALTER TABLE "transfer_codes" ADD CONSTRAINT "transfer_codes_redeemer_has_time" CHECK ("redeemed_by_user_id" IS NULL OR "redeemed_at" IS NOT NULL);
