-- ============================================================================
-- Migration: 202612010004_attendance_status_and_source.sql
-- Phase 4: Attendance Status ('Present', 'Absent', 'Leave') & Source Tracking
-- ============================================================================
-- ROLLBACK NOTE:
-- To reverse this migration manually if needed:
--   DROP TRIGGER IF EXISTS trg_attendance_records_sync_status ON public.attendance_records;
--   DROP FUNCTION IF EXISTS public.sync_attendance_record_status();
--   ALTER TABLE public.attendance_records DROP COLUMN IF EXISTS source;
--   ALTER TABLE public.attendance_records DROP COLUMN IF EXISTS status;
--   ALTER TABLE public.attendance_sessions DROP COLUMN IF EXISTS source;
--   ALTER TABLE public.biometric_attendance_records DROP COLUMN IF EXISTS source;
--   ALTER TABLE public.biometric_attendance_records DROP CONSTRAINT IF EXISTS biometric_attendance_records_status_check;
-- ============================================================================

-- 1. Add source to attendance_sessions (teacher sheet vs biometric)
ALTER TABLE public.attendance_sessions
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'teacher';

ALTER TABLE public.attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_source_check;
ALTER TABLE public.attendance_sessions
  ADD CONSTRAINT attendance_sessions_source_check
  CHECK (source IN ('teacher', 'biometric'));

-- 2. Add status & source to attendance_records
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS status TEXT;

ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'teacher';

-- Backfill existing records cleanly before enforcing NOT NULL / CHECK
UPDATE public.attendance_records
SET status = CASE
  WHEN status IN ('Present', 'Absent', 'Leave') THEN status
  WHEN status = 'Late' THEN 'Present'
  WHEN is_absent = true THEN 'Absent'
  ELSE 'Present'
END
WHERE status IS NULL OR status NOT IN ('Present', 'Absent', 'Leave');

ALTER TABLE public.attendance_records
  ALTER COLUMN status SET DEFAULT 'Present';
ALTER TABLE public.attendance_records
  ALTER COLUMN status SET NOT NULL;

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS attendance_records_status_check;
ALTER TABLE public.attendance_records
  ADD CONSTRAINT attendance_records_status_check
  CHECK (status IN ('Present', 'Absent', 'Leave'));

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS attendance_records_source_check;
ALTER TABLE public.attendance_records
  ADD CONSTRAINT attendance_records_source_check
  CHECK (source IN ('teacher', 'biometric'));

-- Keep legacy boolean is_absent strictly synchronized with status
-- Rule: is_absent = true ONLY when status = 'Absent' (never for 'Leave')
UPDATE public.attendance_records
SET is_absent = (status = 'Absent')
WHERE is_absent IS DISTINCT FROM (status = 'Absent');

CREATE OR REPLACE FUNCTION public.sync_attendance_record_status()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS NULL THEN
      NEW.status := CASE WHEN COALESCE(NEW.is_absent, false) THEN 'Absent' ELSE 'Present' END;
    ELSIF NEW.status = 'Late' THEN
      NEW.status := 'Present';
    END IF;
    NEW.is_absent := (NEW.status = 'Absent');
  ELSE
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'Late' THEN
        NEW.status := 'Present';
      END IF;
      NEW.is_absent := (NEW.status = 'Absent');
    ELSIF NEW.is_absent IS DISTINCT FROM OLD.is_absent THEN
      NEW.status := CASE WHEN COALESCE(NEW.is_absent, false) THEN 'Absent' ELSE 'Present' END;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_attendance_records_sync_status ON public.attendance_records;
CREATE TRIGGER trg_attendance_records_sync_status
BEFORE INSERT OR UPDATE ON public.attendance_records
FOR EACH ROW
EXECUTE FUNCTION public.sync_attendance_record_status();

-- 3. Standardize biometric_attendance_records statuses (no 'Late' status) and add source='biometric'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'biometric_attendance_records'
  ) THEN
    ALTER TABLE public.biometric_attendance_records
      ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'biometric';

    UPDATE public.biometric_attendance_records
    SET status = 'Present'
    WHERE status = 'Late' OR status NOT IN ('Present', 'Absent', 'Leave');

    ALTER TABLE public.biometric_attendance_records
      DROP CONSTRAINT IF EXISTS biometric_attendance_records_status_check;
    ALTER TABLE public.biometric_attendance_records
      ADD CONSTRAINT biometric_attendance_records_status_check
      CHECK (status IN ('Present', 'Absent', 'Leave'));

    ALTER TABLE public.biometric_attendance_records
      DROP CONSTRAINT IF EXISTS biometric_attendance_records_source_check;
    ALTER TABLE public.biometric_attendance_records
      ADD CONSTRAINT biometric_attendance_records_source_check
      CHECK (source IN ('teacher', 'biometric'));
  END IF;
END $$;
