-- ============================================================================
-- Migration: 202612010003_academic_years_and_promotion.sql
-- Phase 3: Academic Years, Academic-Year-Scoped Uniqueness & Student Promotion
--
-- ROLLBACK NOTE:
--   1. Drop triggers trg_students_default_ay, trg_tests_default_ay,
--      trg_attendance_sessions_default_ay, trg_weekly_reports_default_ay,
--      trg_syllabus_progress_default_ay.
--   2. Drop unique_student_batch_year and restore unique_student_batch
--      on (stream, year, class, roll_number) (only if no cross-year conflicts).
--   3. DROP TABLE IF EXISTS public.student_enrollments;
--   4. DROP COLUMN IF EXISTS academic_year_id on students, tests,
--      attendance_sessions, weekly_reports, syllabus_progress, teacher_syllabus_progress.
--   5. DROP TABLE IF EXISTS public.academic_years;
-- ============================================================================

-- 1. Create academic_years table
CREATE TABLE IF NOT EXISTS public.academic_years (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    start_date DATE,
    end_date DATE,
    is_current BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Handle case where an earlier unactivated v6 table existed
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS is_current BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'academic_years' AND column_name = 'institution_id'
    ) THEN
        ALTER TABLE public.academic_years ALTER COLUMN institution_id DROP NOT NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'academic_years' AND column_name = 'start_date'
    ) THEN
        ALTER TABLE public.academic_years ALTER COLUMN start_date DROP NOT NULL;
        ALTER TABLE public.academic_years ALTER COLUMN end_date DROP NOT NULL;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.academic_years'::regclass
          AND contype = 'u'
          AND conname = 'academic_years_name_key'
    ) THEN
        BEGIN
            ALTER TABLE public.academic_years ADD CONSTRAINT academic_years_name_key UNIQUE (name);
        EXCEPTION WHEN duplicate_table OR duplicate_object THEN
            NULL;
        END;
    END IF;
END $$;

-- Ensure only one row can have is_current = true
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_years_single_current
    ON public.academic_years (is_current)
    WHERE is_current = true;

ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view academic_years" ON public.academic_years;
CREATE POLICY "Authenticated users can view academic_years" ON public.academic_years
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Admins can manage academic_years" ON public.academic_years;
CREATE POLICY "Admins can manage academic_years" ON public.academic_years
    FOR ALL USING (public.is_admin());

-- Seed 2026-27 (current) and 2027-28 (upcoming)
INSERT INTO public.academic_years (name, start_date, end_date, is_current)
VALUES ('2026-27', '2026-06-01', '2027-05-31', true)
ON CONFLICT (name) DO UPDATE SET
    start_date = COALESCE(public.academic_years.start_date, EXCLUDED.start_date),
    end_date = COALESCE(public.academic_years.end_date, EXCLUDED.end_date);

-- Guarantee at least one current year exists
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.academic_years WHERE is_current = true) THEN
        UPDATE public.academic_years SET is_current = true WHERE name = '2026-27';
    END IF;
END $$;

INSERT INTO public.academic_years (name, start_date, end_date, is_current)
VALUES ('2027-28', '2027-06-01', '2028-05-31', false)
ON CONFLICT (name) DO NOTHING;

-- 2. Add academic_year_id columns across operational tables
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT;
ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT;
ALTER TABLE public.weekly_reports ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT;

DO $$
BEGIN
    IF to_regclass('public.syllabus_progress') IS NOT NULL THEN
        ALTER TABLE public.syllabus_progress ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT;
    END IF;
    IF to_regclass('public.teacher_syllabus_progress') IS NOT NULL THEN
        ALTER TABLE public.teacher_syllabus_progress ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE RESTRICT;
    END IF;
END $$;

-- 3. Student enrollments history table (preserves historical class/year/roll per academic year)
CREATE TABLE IF NOT EXISTS public.student_enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    academic_year_id UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
    stream TEXT NOT NULL CHECK (stream IN ('Science', 'Commerce')),
    year TEXT NOT NULL CHECK (year IN ('1st Year', '2nd Year', 'Alumni')),
    class TEXT NOT NULL,
    class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
    roll_number INT,
    status TEXT NOT NULL DEFAULT 'Active',
    promoted_from_enrollment_id UUID REFERENCES public.student_enrollments(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, academic_year_id)
);

-- Ensure required columns & constraints exist if an older unactivated v6 student_enrollments existed
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS stream TEXT;
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS year TEXT;
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS class TEXT;
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Active';
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS promoted_from_enrollment_id UUID REFERENCES public.student_enrollments(id) ON DELETE SET NULL;
ALTER TABLE public.student_enrollments ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'student_enrollments' AND column_name = 'section_id'
    ) THEN
        ALTER TABLE public.student_enrollments ALTER COLUMN section_id DROP NOT NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'student_enrollments' AND column_name = 'institution_id'
    ) THEN
        ALTER TABLE public.student_enrollments ALTER COLUMN institution_id DROP NOT NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'student_enrollments'
          AND column_name = 'roll_number'
          AND data_type = 'text'
    ) THEN
        ALTER TABLE public.student_enrollments DROP CONSTRAINT IF EXISTS student_enrollments_academic_year_id_section_id_roll_number_key;
        ALTER TABLE public.student_enrollments
            ALTER COLUMN roll_number TYPE INT
            USING NULLIF(regexp_replace(roll_number, '[^0-9]', '', 'g'), '')::INT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.student_enrollments'::regclass
          AND contype IN ('u', 'p')
          AND (
            conname = 'student_enrollments_student_id_academic_year_id_key'
            OR pg_get_constraintdef(oid) LIKE '%(student_id, academic_year_id)%'
          )
    ) THEN
        ALTER TABLE public.student_enrollments
            ADD CONSTRAINT student_enrollments_student_id_academic_year_id_key UNIQUE (student_id, academic_year_id);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_enrollments_year_batch_roll
    ON public.student_enrollments (academic_year_id, stream, year, class, roll_number)
    WHERE roll_number IS NOT NULL;

ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view student_enrollments" ON public.student_enrollments;
CREATE POLICY "Authenticated users can view student_enrollments" ON public.student_enrollments
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Admins can manage student_enrollments" ON public.student_enrollments;
CREATE POLICY "Admins can manage student_enrollments" ON public.student_enrollments
    FOR ALL USING (public.is_admin());

-- 4. Backfill existing records to current academic year
DO $$
DECLARE
    curr_ay_id UUID;
BEGIN
    SELECT id INTO curr_ay_id FROM public.academic_years WHERE is_current = true LIMIT 1;
    IF curr_ay_id IS NULL THEN
        SELECT id INTO curr_ay_id FROM public.academic_years ORDER BY name LIMIT 1;
    END IF;

    UPDATE public.students SET academic_year_id = curr_ay_id WHERE academic_year_id IS NULL;
    UPDATE public.tests SET academic_year_id = curr_ay_id WHERE academic_year_id IS NULL;
    UPDATE public.attendance_sessions SET academic_year_id = curr_ay_id WHERE academic_year_id IS NULL;
    UPDATE public.weekly_reports SET academic_year_id = curr_ay_id WHERE academic_year_id IS NULL;

    IF to_regclass('public.syllabus_progress') IS NOT NULL THEN
        UPDATE public.syllabus_progress SET academic_year_id = curr_ay_id WHERE academic_year_id IS NULL;
    END IF;

    IF to_regclass('public.teacher_syllabus_progress') IS NOT NULL THEN
        UPDATE public.teacher_syllabus_progress SET academic_year_id = curr_ay_id WHERE academic_year_id IS NULL;
    END IF;

    -- Backfill student_enrollments from current students
    INSERT INTO public.student_enrollments (
        student_id, academic_year_id, stream, year, class, class_id, roll_number, status
    )
    SELECT
        s.id,
        COALESCE(s.academic_year_id, curr_ay_id),
        s.stream,
        s.year,
        s.class,
        s.class_id,
        s.roll_number,
        COALESCE(s.status, 'Active')
    FROM public.students s
    ON CONFLICT (student_id, academic_year_id) DO NOTHING;
END $$;

-- 5. Scope unique constraints by academic_year_id
DO $$
DECLARE
    c_name TEXT;
BEGIN
    -- students: replace unique_student_batch (stream, year, class, roll_number)
    ALTER TABLE public.students DROP CONSTRAINT IF EXISTS unique_student_batch;
    SELECT conname INTO c_name FROM pg_constraint
    WHERE conrelid = 'public.students'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(stream, year, class, roll_number)%';
    IF c_name IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.students DROP CONSTRAINT ' || quote_ident(c_name);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.students'::regclass AND conname = 'unique_student_batch_year'
    ) THEN
        ALTER TABLE public.students
            ADD CONSTRAINT unique_student_batch_year UNIQUE (academic_year_id, stream, year, class, roll_number);
    END IF;

    -- tests: replace (name, stream, year, class) with (academic_year_id, name, stream, year, class)
    SELECT conname INTO c_name FROM pg_constraint
    WHERE conrelid = 'public.tests'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(name, stream, year, class)%';
    IF c_name IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.tests DROP CONSTRAINT ' || quote_ident(c_name);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.tests'::regclass AND conname = 'tests_year_name_batch_key'
    ) THEN
        ALTER TABLE public.tests
            ADD CONSTRAINT tests_year_name_batch_key UNIQUE (academic_year_id, name, stream, year, class);
    END IF;

    -- attendance_sessions: replace (stream, year, class, date) with (academic_year_id, stream, year, class, date)
    SELECT conname INTO c_name FROM pg_constraint
    WHERE conrelid = 'public.attendance_sessions'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(stream, year, class, date)%';
    IF c_name IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.attendance_sessions DROP CONSTRAINT ' || quote_ident(c_name);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.attendance_sessions'::regclass AND conname = 'attendance_sessions_year_batch_date_key'
    ) THEN
        ALTER TABLE public.attendance_sessions
            ADD CONSTRAINT attendance_sessions_year_batch_date_key UNIQUE (academic_year_id, stream, year, class, date);
    END IF;
END $$;

-- 6. Trigger to auto-populate academic_year_id on insert when omitted
CREATE OR REPLACE FUNCTION public.set_default_academic_year_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.academic_year_id IS NULL THEN
        SELECT id INTO NEW.academic_year_id
        FROM public.academic_years
        WHERE is_current = true
        LIMIT 1;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_default_ay ON public.students;
CREATE TRIGGER trg_students_default_ay
    BEFORE INSERT ON public.students
    FOR EACH ROW EXECUTE FUNCTION public.set_default_academic_year_id();

DROP TRIGGER IF EXISTS trg_tests_default_ay ON public.tests;
CREATE TRIGGER trg_tests_default_ay
    BEFORE INSERT ON public.tests
    FOR EACH ROW EXECUTE FUNCTION public.set_default_academic_year_id();

DROP TRIGGER IF EXISTS trg_attendance_sessions_default_ay ON public.attendance_sessions;
CREATE TRIGGER trg_attendance_sessions_default_ay
    BEFORE INSERT ON public.attendance_sessions
    FOR EACH ROW EXECUTE FUNCTION public.set_default_academic_year_id();

DROP TRIGGER IF EXISTS trg_weekly_reports_default_ay ON public.weekly_reports;
CREATE TRIGGER trg_weekly_reports_default_ay
    BEFORE INSERT ON public.weekly_reports
    FOR EACH ROW EXECUTE FUNCTION public.set_default_academic_year_id();

DO $$
BEGIN
    IF to_regclass('public.syllabus_progress') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_syllabus_progress_default_ay ON public.syllabus_progress;
        CREATE TRIGGER trg_syllabus_progress_default_ay
            BEFORE INSERT ON public.syllabus_progress
            FOR EACH ROW EXECUTE FUNCTION public.set_default_academic_year_id();
    END IF;
END $$;

-- Performance indexes for academic year filtering
CREATE INDEX IF NOT EXISTS idx_students_academic_year ON public.students(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_tests_academic_year ON public.tests(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_academic_year ON public.attendance_sessions(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_weekly_reports_academic_year ON public.weekly_reports(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_student_enrollments_student_ay ON public.student_enrollments(student_id, academic_year_id);
