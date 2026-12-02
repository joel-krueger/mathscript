-- CreateEnum
CREATE TYPE "skill_catalog_status" AS ENUM ('active', 'pending', 'inactive');

-- CreateTable
CREATE TABLE "standards" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "grade" SMALLINT NOT NULL,
    "domain" TEXT NOT NULL,
    "cluster" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "standards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "standard_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "grade" SMALLINT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "generator_key" TEXT,
    "status" "skill_catalog_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill_prereqs" (
    "skill_id" UUID NOT NULL,
    "prereq_skill_id" UUID NOT NULL,

    CONSTRAINT "skill_prereqs_pkey" PRIMARY KEY ("skill_id","prereq_skill_id")
);

-- CreateTable
CREATE TABLE "lessons" (
    "id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "content_md" TEXT NOT NULL,
    "example_seed" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "standards_code_key" ON "standards"("code");

-- CreateIndex
CREATE UNIQUE INDEX "skills_slug_key" ON "skills"("slug");

-- CreateIndex
CREATE INDEX "skills_grade_idx" ON "skills"("grade");

-- CreateIndex
CREATE INDEX "skills_standard_id_idx" ON "skills"("standard_id");

-- CreateIndex
CREATE INDEX "skill_prereqs_prereq_skill_id_idx" ON "skill_prereqs"("prereq_skill_id");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_skill_id_version_key" ON "lessons"("skill_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_one_active_per_skill_key" ON "lessons"("skill_id") WHERE (is_active);

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_standard_id_fkey" FOREIGN KEY ("standard_id") REFERENCES "standards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_prereqs" ADD CONSTRAINT "skill_prereqs_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_prereqs" ADD CONSTRAINT "skill_prereqs_prereq_skill_id_fkey" FOREIGN KEY ("prereq_skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: Prisma can't express CHECK constraints.
ALTER TABLE "standards" ADD CONSTRAINT "standards_grade_range" CHECK ("grade" BETWEEN 0 AND 8);

ALTER TABLE "skills" ADD CONSTRAINT "skills_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "skills" ADD CONSTRAINT "skills_grade_range" CHECK ("grade" BETWEEN 0 AND 8);
ALTER TABLE "skills" ADD CONSTRAINT "skills_active_has_generator" CHECK ("status" <> 'active' OR "generator_key" IS NOT NULL);

ALTER TABLE "skill_prereqs" ADD CONSTRAINT "skill_prereqs_not_self" CHECK ("skill_id" <> "prereq_skill_id");

ALTER TABLE "lessons" ADD CONSTRAINT "lessons_version_positive" CHECK ("version" >= 1);
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_example_seed_non_negative" CHECK ("example_seed" >= 0);
