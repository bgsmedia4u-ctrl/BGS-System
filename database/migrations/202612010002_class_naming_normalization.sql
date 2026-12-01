-- ============================================================================
-- Migration: 202612010002_class_naming_normalization.sql
-- Phase 2: Canonical Class Lookup Table & Normalization Mapping
--
-- ROLLBACK NOTE:
--   1. DROP TABLE IF EXISTS public.class_migration_log;
--   2. ALTER TABLE public.students DROP COLUMN IF EXISTS class_id;
--      ALTER TABLE public.tests DROP COLUMN IF EXISTS class_id;
--      ALTER TABLE public.attendance_sessions DROP COLUMN IF EXISTS class_id;
--      ALTER TABLE public.timetable DROP COLUMN IF EXISTS class_id;
--      ALTER TABLE public.syllabus_modules DROP COLUMN IF EXISTS class_id;
--   3. DROP FUNCTION IF EXISTS public.normalize_class_name(TEXT);
--   4. DROP TABLE IF EXISTS public.classes;
--   (Row value normalization in-place should be restored from pre-migration backup.)
-- ============================================================================

-- 1. Create canonical classes lookup table
CREATE TABLE IF NOT EXISTS public.classes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream TEXT NOT NULL CHECK (stream IN ('Science', 'Commerce')),
    year TEXT NOT NULL CHECK (year IN ('1st Year', '2nd Year')),
    name TEXT NOT NULL,
    display_name TEXT NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream, year, name)
);

-- If an earlier unactivated v6 classes table existed, ensure required columns & constraints exist
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS year TEXT;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'classes' AND column_name = 'institution_id'
    ) THEN
        ALTER TABLE public.classes ALTER COLUMN institution_id DROP NOT NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.classes'::regclass
          AND contype = 'u'
          AND conname = 'classes_stream_year_name_key'
    ) THEN
        BEGIN
            ALTER TABLE public.classes ADD CONSTRAINT classes_stream_year_name_key UNIQUE (stream, year, name);
        EXCEPTION WHEN duplicate_table OR duplicate_object THEN
            NULL;
        END;
    END IF;
END $$;

ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view classes" ON public.classes;
CREATE POLICY "Authenticated users can view classes" ON public.classes
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Admins can manage classes" ON public.classes;
CREATE POLICY "Admins can manage classes" ON public.classes
    FOR ALL USING (public.is_admin());

-- 2. Seed canonical classes (separate stream, year, and canonical class name)
INSERT INTO public.classes (stream, year, name, display_name, sort_order) VALUES
    ('Science', '1st Year', 'FTB - 1', 'FTB - 1', 1),
    ('Science', '1st Year', 'FTB - 2', 'FTB - 2', 2),
    ('Science', '1st Year', 'FTB - 3', 'FTB - 3', 3),
    ('Science', '1st Year', 'CS',      'CS',      4),
    ('Science', '1st Year', 'Class A', 'Class A', 5),
    ('Science', '1st Year', 'Class B', 'Class B', 6),
    ('Science', '1st Year', 'Inspire', 'Inspire', 7),
    ('Science', '2nd Year', 'FTB - 1', 'FTB - 1', 1),
    ('Science', '2nd Year', 'FTB - 2', 'FTB - 2', 2),
    ('Science', '2nd Year', 'FTB - 3', 'FTB - 3', 3),
    ('Science', '2nd Year', 'CS',      'CS',      4),
    ('Science', '2nd Year', 'Class A', 'Class A', 5),
    ('Science', '2nd Year', 'Class B', 'Class B', 6),
    ('Science', '2nd Year', 'Inspire', 'Inspire', 7),
    ('Commerce', '1st Year', 'Class A', 'Class A', 1),
    ('Commerce', '1st Year', 'Class B', 'Class B', 2),
    ('Commerce', '2nd Year', 'Class A', 'Class A', 1),
    ('Commerce', '2nd Year', 'Class B', 'Class B', 2)
ON CONFLICT (stream, year, name) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    sort_order = EXCLUDED.sort_order;

-- 3. Audit log table for unmapped or colliding class values (never fails migration)
CREATE TABLE IF NOT EXISTS public.class_migration_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_table TEXT NOT NULL,
    row_id TEXT,
    raw_value TEXT NOT NULL,
    stream TEXT,
    year TEXT,
    reason TEXT NOT NULL,
    logged_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.class_migration_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view class_migration_log" ON public.class_migration_log;
CREATE POLICY "Admins can view class_migration_log" ON public.class_migration_log
    FOR SELECT USING (public.is_admin());

-- 4. Canonical normalization SQL helper
CREATE OR REPLACE FUNCTION public.normalize_class_name(raw_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    cleaned TEXT;
BEGIN
    IF raw_name IS NULL OR btrim(raw_name) = '' THEN
        RETURN NULL;
    END IF;

    cleaned := lower(btrim(raw_name));
    -- Strip redundant year prefixes if embedded (e.g. "1st FTB - 1", "2nd CS", "I PUC Class A")
    cleaned := regexp_replace(cleaned, '^((1st|2nd)\s*(year|puc)?\s*[-:]?\s*|(i|ii)(\s*(year|puc))?(\s+|[-:]\s*))', '', 'i');
    cleaned := btrim(cleaned);

    -- FTB variants: "FTB", "FTB - 1", "FTB-01", "ftb01", "ftb_01"
    IF cleaned ~ '^ftb\s*[-_]?\s*0?1$' OR cleaned = 'ftb' THEN
        RETURN 'FTB - 1';
    ELSIF cleaned ~ '^ftb\s*[-_]?\s*0?2$' THEN
        RETURN 'FTB - 2';
    ELSIF cleaned ~ '^ftb\s*[-_]?\s*0?3$' THEN
        RETURN 'FTB - 3';
    ELSIF cleaned ~ '^(cs|computer\s*science)$' THEN
        RETURN 'CS';
    ELSIF cleaned ~ '^(class\s*[-_]?\s*a|sec(tion)?\s*[-_]?\s*a|a)$' THEN
        RETURN 'Class A';
    ELSIF cleaned ~ '^(class\s*[-_]?\s*b|sec(tion)?\s*[-_]?\s*b|b)$' THEN
        RETURN 'Class B';
    ELSIF cleaned ~ '^inspire$' THEN
        RETURN 'Inspire';
    END IF;

    RETURN NULL;
END;
$$;

-- 5. Add nullable class_id FK columns for relational lookup support
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;
ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;
ALTER TABLE public.attendance_sessions ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;
ALTER TABLE public.timetable ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;
ALTER TABLE public.syllabus_modules ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;

-- 6. Safely map existing class values across all tables, logging unmapped or colliding rows
DO $$
DECLARE
    rec RECORD;
    canonical TEXT;
BEGIN
    -- students
    FOR rec IN SELECT id, stream, year, class FROM public.students LOOP
        canonical := public.normalize_class_name(rec.class);
        IF canonical IS NULL THEN
            INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
            VALUES ('students', rec.id::text, COALESCE(rec.class, ''), rec.stream, rec.year, 'unmapped_value');
            RAISE NOTICE 'Unmapped class value in students id=%: %', rec.id, rec.class;
        ELSIF rec.class IS DISTINCT FROM canonical THEN
            BEGIN
                UPDATE public.students SET class = canonical WHERE id = rec.id;
            EXCEPTION WHEN unique_violation THEN
                INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                VALUES ('students', rec.id::text, rec.class, rec.stream, rec.year, 'unique_collision_for_' || canonical);
                RAISE NOTICE 'Unique collision normalizing students id=% (% -> %)', rec.id, rec.class, canonical;
            END;
        END IF;
    END LOOP;

    -- tests
    FOR rec IN SELECT id, stream, year, class FROM public.tests LOOP
        canonical := public.normalize_class_name(rec.class);
        IF canonical IS NULL THEN
            INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
            VALUES ('tests', rec.id::text, COALESCE(rec.class, ''), rec.stream, rec.year, 'unmapped_value');
            RAISE NOTICE 'Unmapped class value in tests id=%: %', rec.id, rec.class;
        ELSIF rec.class IS DISTINCT FROM canonical THEN
            BEGIN
                UPDATE public.tests SET class = canonical WHERE id = rec.id;
            EXCEPTION WHEN unique_violation THEN
                INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                VALUES ('tests', rec.id::text, rec.class, rec.stream, rec.year, 'unique_collision_for_' || canonical);
                RAISE NOTICE 'Unique collision normalizing tests id=% (% -> %)', rec.id, rec.class, canonical;
            END;
        END IF;
    END LOOP;

    -- attendance_sessions
    FOR rec IN SELECT id, stream, year, class FROM public.attendance_sessions LOOP
        canonical := public.normalize_class_name(rec.class);
        IF canonical IS NULL THEN
            INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
            VALUES ('attendance_sessions', rec.id::text, COALESCE(rec.class, ''), rec.stream, rec.year, 'unmapped_value');
            RAISE NOTICE 'Unmapped class value in attendance_sessions id=%: %', rec.id, rec.class;
        ELSIF rec.class IS DISTINCT FROM canonical THEN
            BEGIN
                UPDATE public.attendance_sessions SET class = canonical WHERE id = rec.id;
            EXCEPTION WHEN unique_violation THEN
                INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                VALUES ('attendance_sessions', rec.id::text, rec.class, rec.stream, rec.year, 'unique_collision_for_' || canonical);
                RAISE NOTICE 'Unique collision normalizing attendance_sessions id=% (% -> %)', rec.id, rec.class, canonical;
            END;
        END IF;
    END LOOP;

    -- timetable
    FOR rec IN SELECT id, stream, year, class FROM public.timetable LOOP
        canonical := public.normalize_class_name(rec.class);
        IF canonical IS NULL THEN
            INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
            VALUES ('timetable', rec.id::text, COALESCE(rec.class, ''), rec.stream, rec.year, 'unmapped_value');
            RAISE NOTICE 'Unmapped class value in timetable id=%: %', rec.id, rec.class;
        ELSIF rec.class IS DISTINCT FROM canonical THEN
            BEGIN
                UPDATE public.timetable SET class = canonical WHERE id = rec.id;
            EXCEPTION WHEN unique_violation THEN
                INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                VALUES ('timetable', rec.id::text, rec.class, rec.stream, rec.year, 'unique_collision_for_' || canonical);
                RAISE NOTICE 'Unique collision normalizing timetable id=% (% -> %)', rec.id, rec.class, canonical;
            END;
        END IF;
    END LOOP;

    -- syllabus_modules
    FOR rec IN SELECT id, stream, year, class FROM public.syllabus_modules LOOP
        canonical := public.normalize_class_name(rec.class);
        IF canonical IS NULL THEN
            INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
            VALUES ('syllabus_modules', rec.id::text, COALESCE(rec.class, ''), rec.stream, rec.year, 'unmapped_value');
            RAISE NOTICE 'Unmapped class value in syllabus_modules id=%: %', rec.id, rec.class;
        ELSIF rec.class IS DISTINCT FROM canonical THEN
            UPDATE public.syllabus_modules SET class = canonical WHERE id = rec.id;
        END IF;
    END LOOP;

    -- teacher_subject_assignments (if table exists)
    IF to_regclass('public.teacher_subject_assignments') IS NOT NULL THEN
        FOR rec IN SELECT id, stream, academic_year, class_name FROM public.teacher_subject_assignments LOOP
            canonical := public.normalize_class_name(rec.class_name);
            IF canonical IS NULL THEN
                INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                VALUES ('teacher_subject_assignments', rec.id::text, COALESCE(rec.class_name, ''), rec.stream, rec.academic_year, 'unmapped_value');
                RAISE NOTICE 'Unmapped class_name in teacher_subject_assignments id=%: %', rec.id, rec.class_name;
            ELSIF rec.class_name IS DISTINCT FROM canonical THEN
                BEGIN
                    UPDATE public.teacher_subject_assignments SET class_name = canonical WHERE id = rec.id;
                EXCEPTION WHEN unique_violation THEN
                    INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                    VALUES ('teacher_subject_assignments', rec.id::text, rec.class_name, rec.stream, rec.academic_year, 'unique_collision_for_' || canonical);
                END;
            END IF;
        END LOOP;
    END IF;

    -- teacher_syllabus_progress (if table exists)
    IF to_regclass('public.teacher_syllabus_progress') IS NOT NULL THEN
        FOR rec IN SELECT id, stream, academic_year, class_name FROM public.teacher_syllabus_progress LOOP
            canonical := public.normalize_class_name(rec.class_name);
            IF canonical IS NULL THEN
                INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                VALUES ('teacher_syllabus_progress', rec.id::text, COALESCE(rec.class_name, ''), rec.stream, rec.academic_year, 'unmapped_value');
                RAISE NOTICE 'Unmapped class_name in teacher_syllabus_progress id=%: %', rec.id, rec.class_name;
            ELSIF rec.class_name IS DISTINCT FROM canonical THEN
                BEGIN
                    UPDATE public.teacher_syllabus_progress SET class_name = canonical WHERE id = rec.id;
                EXCEPTION WHEN unique_violation THEN
                    INSERT INTO public.class_migration_log (source_table, row_id, raw_value, stream, year, reason)
                    VALUES ('teacher_syllabus_progress', rec.id::text, rec.class_name, rec.stream, rec.academic_year, 'unique_collision_for_' || canonical);
                END;
            END IF;
        END LOOP;
    END IF;
END $$;

-- 7. Backfill class_id FKs from public.classes
UPDATE public.students s
SET class_id = c.id
FROM public.classes c
WHERE s.stream = c.stream AND s.year = c.year AND s.class = c.name AND s.class_id IS DISTINCT FROM c.id;

UPDATE public.tests t
SET class_id = c.id
FROM public.classes c
WHERE t.stream = c.stream AND t.year = c.year AND t.class = c.name AND t.class_id IS DISTINCT FROM c.id;

UPDATE public.attendance_sessions a
SET class_id = c.id
FROM public.classes c
WHERE a.stream = c.stream AND a.year = c.year AND a.class = c.name AND a.class_id IS DISTINCT FROM c.id;

UPDATE public.timetable tt
SET class_id = c.id
FROM public.classes c
WHERE tt.stream = c.stream AND tt.year = c.year AND tt.class = c.name AND tt.class_id IS DISTINCT FROM c.id;

UPDATE public.syllabus_modules sm
SET class_id = c.id
FROM public.classes c
WHERE sm.stream = c.stream AND sm.year = c.year AND sm.class = c.name AND sm.class_id IS DISTINCT FROM c.id;
