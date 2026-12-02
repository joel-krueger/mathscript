-- CreateTable
CREATE TABLE "classes" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "grade_level" SMALLINT NOT NULL,
    "class_code" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_teachers" (
    "class_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_teachers_pkey" PRIMARY KEY ("class_id","user_id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_initial" TEXT NOT NULL,
    "grade_level" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "student_code" TEXT NOT NULL,
    "enrolled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "classes_class_code_key" ON "classes"("class_code");

-- CreateIndex
CREATE INDEX "class_teachers_user_id_idx" ON "class_teachers"("user_id");

-- CreateIndex
CREATE INDEX "enrollments_student_id_idx" ON "enrollments"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_active_class_student_code_key" ON "enrollments"("class_id", "student_code") WHERE (ended_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_active_class_student_key" ON "enrollments"("class_id", "student_id") WHERE (ended_at IS NULL);

-- AddForeignKey
ALTER TABLE "class_teachers" ADD CONSTRAINT "class_teachers_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_teachers" ADD CONSTRAINT "class_teachers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: Prisma can't express CHECK constraints.
-- Class codes: 6 characters from an alphabet without look-alikes (no 0/O/1/I/L), stored uppercase.
ALTER TABLE "classes" ADD CONSTRAINT "classes_class_code_format" CHECK ("class_code" ~ '^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{6}$');
ALTER TABLE "classes" ADD CONSTRAINT "classes_grade_level_range" CHECK ("grade_level" BETWEEN 0 AND 8);
ALTER TABLE "classes" ADD CONSTRAINT "classes_name_not_blank" CHECK (length(trim("name")) > 0);
ALTER TABLE "classes" ADD CONSTRAINT "classes_timezone_not_blank" CHECK (length(trim("timezone")) > 0);

ALTER TABLE "students" ADD CONSTRAINT "students_first_name_not_blank" CHECK (length(trim("first_name")) > 0);
ALTER TABLE "students" ADD CONSTRAINT "students_last_initial_one_char" CHECK (char_length("last_initial") = 1);
ALTER TABLE "students" ADD CONSTRAINT "students_grade_level_range" CHECK ("grade_level" BETWEEN 0 AND 8);

ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_student_code_format" CHECK ("student_code" ~ '^[0-9]{4}$');
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_ended_after_enrolled" CHECK ("ended_at" IS NULL OR "ended_at" >= "enrolled_at");
