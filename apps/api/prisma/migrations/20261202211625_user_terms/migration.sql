-- AlterTable
ALTER TABLE "users" ADD COLUMN     "terms_accepted_at" TIMESTAMPTZ(3),
ADD COLUMN     "terms_version" TEXT;

-- Hand-written: Prisma can't express CHECK constraints.
ALTER TABLE "users" ADD CONSTRAINT "users_terms_version_has_time" CHECK (("terms_version" IS NULL) = ("terms_accepted_at" IS NULL));
