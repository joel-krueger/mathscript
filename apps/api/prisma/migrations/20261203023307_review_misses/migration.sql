-- AlterTable
ALTER TABLE "student_skill_state" ADD COLUMN     "review_misses" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "student_skill_state" ADD CONSTRAINT "student_skill_state_review_misses_nonnegative" CHECK ("review_misses" >= 0);
