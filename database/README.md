# database/ — BGS PU College Sidlaghatta Portal

## Single Source of Truth

| Path | Purpose |
|------|---------|
| `master_schema.sql` | **The only file to trust** for current active tables, constraints, RLS policies, triggers, and indexes. |
| `migrations/` | Ordered incremental migrations applied on top of the initial setup. New changes get timestamped files (`YYYYMMDDHHmm_short_description.sql`) with a rollback note at the top. |
| `archive/` | Unapplied / superseded normalized multi-tenant blueprints (`v5`–`v8`). Archived for reference only; do not run on live DB. |
| `seeds/` | Safe sample student seed (`sample_students.sql`) with fake students and `parent_phone = NULL`. Real student rosters belong in `private-seeds/` (gitignored). |

## Identity Tables: `profiles` vs `persons` vs `employees`

The application maintains backwards-compatible identity sync across three tables:

1. **`public.profiles`** — Legacy/primary user view referenced by auth RLS helpers (`public.is_admin()`, `public.is_user_approved()`), `weekly_reports.user_id`, `tests.created_by`, and `teacher_subject_assignments.teacher_id`. Holds `id` (FK -> `auth.users`), `name`, `email`, `phone`, `role` (`'teacher' | 'admin' | 'office'`), `status`, `subject`, `department`, `staff_type`.
2. **`public.persons`** — Central person identity (`id`, `user_id` FK -> `auth.users`, `first_name`, `last_name`, `email`, `phone`).
3. **`public.employees`** — Staff employment attributes (`person_id` FK -> `persons`, `role`, `status`, `subject`, `department`, `staff_type`).

Sync behavior (via `202607251000`–`202607251002`):
- Auth signup/writes sync `persons` and `employees`, while triggers (`sync_profiles_to_persons_employees` / `profiles` sync trigger) keep `profiles` up to date so older FKs and RLS policies continue working without breaking queries.
- Frontend `profileService.js` checks `persons` + `employees` first and falls back transparently to `profiles`.

## Syllabus Tracking

- **`public.teacher_syllabus_progress`** + **`public.teacher_subject_assignments`** (with master curriculum JSON in `Syllabus/`) is the single active syllabus tracking system.
- Legacy `public.syllabus_progress` has been retired and removed in `202612010006_syllabus_cleanup.sql`.

## Rules

1. **All schema changes go into `migrations/` first** (idempotent SQL + rollback comment at top), then get reflected in `master_schema.sql`.
2. **Never store real student names, phone numbers, or PII in `seeds/`.** Keep real rosters strictly in `private-seeds/` (gitignored).
3. **Never drop columns or tables without migrating/backing up data first.**
