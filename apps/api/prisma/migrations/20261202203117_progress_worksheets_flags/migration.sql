-- CreateEnum
CREATE TYPE "skill_mastery_status" AS ENUM ('not_started', 'learning', 'mastered', 'needs_review');

-- CreateEnum
CREATE TYPE "worksheet_mode" AS ENUM ('interactive', 'paper');

-- CreateEnum
CREATE TYPE "worksheet_source" AS ENUM ('skill', 'adaptive', 'placement');

-- CreateEnum
CREATE TYPE "creator_role" AS ENUM ('teacher', 'parent', 'student');

-- CreateEnum
CREATE TYPE "worksheet_status" AS ENUM ('assigned', 'in_progress', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "attempt_source" AS ENUM ('interactive', 'paper');

-- CreateEnum
CREATE TYPE "flag_status" AS ENUM ('open', 'acknowledged', 'resolved');

-- CreateTable
CREATE TABLE "student_skill_state" (
    "student_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "status" "skill_mastery_status" NOT NULL DEFAULT 'not_started',
    "mastery_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "wrong_streak" INTEGER NOT NULL DEFAULT 0,
    "last_practiced_at" TIMESTAMPTZ(3),
    "mastered_at" TIMESTAMPTZ(3),
    "next_review_at" TIMESTAMPTZ(3),
    "review_interval_days" INTEGER,
    "lesson_viewed_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_skill_state_pkey" PRIMARY KEY ("student_id","skill_id")
);

-- CreateTable
CREATE TABLE "worksheets" (
    "id" UUID NOT NULL,
    "mode" "worksheet_mode" NOT NULL,
    "source" "worksheet_source" NOT NULL,
    "seed" INTEGER NOT NULL,
    "student_id" UUID NOT NULL,
    "class_id" UUID,
    "created_by_user_id" UUID,
    "created_by_role" "creator_role" NOT NULL,
    "batch_id" UUID,
    "short_code" TEXT NOT NULL,
    "due_at" TIMESTAMPTZ(3),
    "status" "worksheet_status" NOT NULL DEFAULT 'assigned',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "worksheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worksheet_items" (
    "id" UUID NOT NULL,
    "worksheet_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "skill_id" UUID NOT NULL,
    "generator_key" TEXT NOT NULL,
    "generator_version" INTEGER NOT NULL,
    "seed" INTEGER NOT NULL,
    "difficulty" SMALLINT NOT NULL,
    "is_review" BOOLEAN NOT NULL DEFAULT false,
    "problem_json" JSONB NOT NULL,

    CONSTRAINT "worksheet_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempts" (
    "id" UUID NOT NULL,
    "worksheet_item_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "response_json" JSONB NOT NULL,
    "is_correct" BOOLEAN NOT NULL,
    "time_ms" INTEGER,
    "source" "attempt_source" NOT NULL,
    "counts_for_flags" BOOLEAN NOT NULL DEFAULT true,
    "recorded_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flags" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "flag_status" NOT NULL DEFAULT 'open',
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_by_user_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_skill_state_student_id_next_review_at_idx" ON "student_skill_state"("student_id", "next_review_at");

-- CreateIndex
CREATE UNIQUE INDEX "worksheets_short_code_key" ON "worksheets"("short_code");

-- CreateIndex
CREATE INDEX "worksheets_student_id_status_idx" ON "worksheets"("student_id", "status");

-- CreateIndex
CREATE INDEX "worksheets_class_id_idx" ON "worksheets"("class_id");

-- CreateIndex
CREATE INDEX "worksheets_batch_id_idx" ON "worksheets"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "worksheet_items_worksheet_id_position_key" ON "worksheet_items"("worksheet_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "attempts_worksheet_item_id_key" ON "attempts"("worksheet_item_id");

-- CreateIndex
CREATE INDEX "attempts_student_id_skill_id_created_at_idx" ON "attempts"("student_id", "skill_id", "created_at");

-- CreateIndex
CREATE INDEX "flags_student_id_status_idx" ON "flags"("student_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "flags_one_unresolved_per_student_skill_key" ON "flags"("student_id", "skill_id") WHERE (status <> 'resolved');

-- AddForeignKey
ALTER TABLE "student_skill_state" ADD CONSTRAINT "student_skill_state_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_skill_state" ADD CONSTRAINT "student_skill_state_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worksheet_items" ADD CONSTRAINT "worksheet_items_worksheet_id_fkey" FOREIGN KEY ("worksheet_id") REFERENCES "worksheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worksheet_items" ADD CONSTRAINT "worksheet_items_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_worksheet_item_id_fkey" FOREIGN KEY ("worksheet_item_id") REFERENCES "worksheet_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flags" ADD CONSTRAINT "flags_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flags" ADD CONSTRAINT "flags_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flags" ADD CONSTRAINT "flags_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written: Prisma can't express CHECK constraints.
ALTER TABLE "student_skill_state" ADD CONSTRAINT "student_skill_state_score_range" CHECK ("mastery_score" >= 0 AND "mastery_score" <= 1);
ALTER TABLE "student_skill_state" ADD CONSTRAINT "student_skill_state_counts_valid" CHECK ("attempts" >= 0 AND "correct" >= 0 AND "wrong_streak" >= 0 AND "correct" <= "attempts" AND "wrong_streak" <= "attempts");
ALTER TABLE "student_skill_state" ADD CONSTRAINT "student_skill_state_review_interval_positive" CHECK ("review_interval_days" IS NULL OR "review_interval_days" > 0);

ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_short_code_format" CHECK ("short_code" ~ '^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{8}$');
ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_seed_non_negative" CHECK ("seed" >= 0);
ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_student_created_has_no_user" CHECK ("created_by_role" <> 'student' OR "created_by_user_id" IS NULL);
ALTER TABLE "worksheets" ADD CONSTRAINT "worksheets_completed_at_matches_status" CHECK (("status" = 'completed') = ("completed_at" IS NOT NULL));

ALTER TABLE "worksheet_items" ADD CONSTRAINT "worksheet_items_position_positive" CHECK ("position" >= 1);
ALTER TABLE "worksheet_items" ADD CONSTRAINT "worksheet_items_difficulty_range" CHECK ("difficulty" BETWEEN 1 AND 3);
ALTER TABLE "worksheet_items" ADD CONSTRAINT "worksheet_items_seed_non_negative" CHECK ("seed" >= 0);
ALTER TABLE "worksheet_items" ADD CONSTRAINT "worksheet_items_generator_version_positive" CHECK ("generator_version" >= 1);

ALTER TABLE "attempts" ADD CONSTRAINT "attempts_time_ms_non_negative" CHECK ("time_ms" IS NULL OR "time_ms" >= 0);

ALTER TABLE "flags" ADD CONSTRAINT "flags_resolved_at_matches_status" CHECK (("status" = 'resolved') = ("resolved_at" IS NOT NULL));
