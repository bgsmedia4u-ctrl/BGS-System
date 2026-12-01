-- ============================================================================
-- Migration: 202612010006_syllabus_cleanup.sql
-- Phase 6: Retire Legacy syllabus_progress in favor of teacher_syllabus_progress
-- ============================================================================
-- ROLLBACK NOTE:
-- Recreate legacy table from database/migrations/202501060000_five_new_modules.sql
-- if ever needed, though the application exclusively reads/writes
-- public.teacher_syllabus_progress going forward.
-- ============================================================================

-- 1. Preserve any legacy syllabus_progress rows by migrating into teacher_syllabus_progress
DO $$
BEGIN
  IF to_regclass('public.syllabus_progress') IS NOT NULL
     AND to_regclass('public.syllabus_modules') IS NOT NULL
     AND to_regclass('public.teacher_syllabus_progress') IS NOT NULL THEN

    INSERT INTO public.teacher_syllabus_progress (
      teacher_id,
      academic_year,
      stream,
      class_name,
      subject,
      chapter_name,
      status,
      completion_percentage,
      remarks,
      updated_at
    )
    SELECT
      sp.teacher_id,
      CASE
        WHEN sm.year ILIKE '%2nd%' OR sm.year ILIKE '%II%' THEN '2nd PUC'
        ELSE '1st PUC'
      END AS academic_year,
      sm.stream,
      COALESCE(public.normalize_class_name(sm.class), sm.class),
      sm.subject,
      sm.chapter_name,
      sp.status::text,
      CASE WHEN sp.status::text = 'completed' THEN 100 WHEN sp.status::text = 'in_progress' THEN 50 ELSE 0 END,
      COALESCE('Migrated from legacy syllabus_progress (' || sp.completion_date::text || ')', 'Migrated from legacy syllabus_progress'),
      NOW()
    FROM public.syllabus_progress sp
    JOIN public.syllabus_modules sm ON sm.id = sp.module_id
    ON CONFLICT (teacher_id, academic_year, stream, class_name, subject, chapter_name) DO NOTHING;
  END IF;
END $$;

-- 2. Drop trigger & retire legacy table
DROP TRIGGER IF EXISTS trg_syllabus_progress_default_ay ON public.syllabus_progress;
DROP TABLE IF EXISTS public.syllabus_progress CASCADE;
