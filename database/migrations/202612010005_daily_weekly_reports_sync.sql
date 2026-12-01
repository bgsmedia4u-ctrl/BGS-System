-- ============================================================================
-- Migration: 202612010005_daily_weekly_reports_sync.sql
-- Phase 5: Daily Report = Weekly Report Aggregation & Timetable/Syllabus Sync
-- ============================================================================
-- ROLLBACK NOTE:
-- To reverse this migration manually if needed:
--   DROP TRIGGER IF EXISTS trg_weekly_reports_sync_week_start ON public.weekly_reports;
--   DROP FUNCTION IF EXISTS public.sync_weekly_report_week_start();
--   DROP INDEX IF EXISTS idx_weekly_reports_user_week;
--   DROP INDEX IF EXISTS idx_weekly_reports_week_status;
--   ALTER TABLE public.weekly_reports DROP COLUMN IF EXISTS synced_syllabus_chapters;
--   ALTER TABLE public.weekly_reports DROP COLUMN IF EXISTS week_start_date;
-- ============================================================================

-- 1. Add week_start_date (ISO week Monday) & synced_syllabus_chapters to weekly_reports
-- Note: UNIQUE(user_id, report_date) remains intact because daily reports ARE weekly reports.
ALTER TABLE public.weekly_reports
  ADD COLUMN IF NOT EXISTS week_start_date DATE,
  ADD COLUMN IF NOT EXISTS synced_syllabus_chapters JSONB DEFAULT '[]'::jsonb;

-- 2. Backfill week_start_date for all existing daily/weekly report rows
UPDATE public.weekly_reports
SET week_start_date = date_trunc('week', report_date::timestamp)::date
WHERE week_start_date IS NULL;

-- 3. Trigger to keep week_start_date synced with report_date automatically
CREATE OR REPLACE FUNCTION public.sync_weekly_report_week_start()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.report_date IS NOT NULL THEN
    NEW.week_start_date := date_trunc('week', NEW.report_date::timestamp)::date;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_weekly_reports_sync_week_start ON public.weekly_reports;
CREATE TRIGGER trg_weekly_reports_sync_week_start
BEFORE INSERT OR UPDATE OF report_date ON public.weekly_reports
FOR EACH ROW
EXECUTE FUNCTION public.sync_weekly_report_week_start();

-- 4. Indexes for fast weekly aggregation queries
CREATE INDEX IF NOT EXISTS idx_weekly_reports_user_week
  ON public.weekly_reports (user_id, week_start_date, report_date);

CREATE INDEX IF NOT EXISTS idx_weekly_reports_week_status
  ON public.weekly_reports (week_start_date, status);
