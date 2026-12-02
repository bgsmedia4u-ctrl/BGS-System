-- Migration: Allow anyone signing in with Google OAuth to auto-provision as an approved teacher
-- Rollback note:
--   1. DROP FUNCTION IF EXISTS public.ensure_teacher_profile();
--   2. Restore previous public.handle_new_user() and public.protect_employee_privileges() from
--      database/migrations/202502040000_remove_approval_requirement.sql and
--      database/migrations/202607251000_create_persons_employees.sql.

-- 1. Allow self/trigger creation of approved 'teacher' employee rows while still blocking
--    non-admins from assigning 'admin'/'office' or modifying role/status on UPDATE.
CREATE OR REPLACE FUNCTION public.protect_employee_privileges()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Only administrators can update employee role or status';
      END IF;
    ELSIF TG_OP = 'INSERT' THEN
      IF pg_trigger_depth() <= 1 AND (NEW.role <> 'teacher' OR NEW.status NOT IN ('pending', 'approved')) THEN
        RAISE EXCEPTION 'Only administrators can create non-standard employee roles or statuses';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Harden handle_new_user() for Google / OAuth sign-ins:
--    - Supports both 'full_name' and Google 'name' metadata keys, plus email prefix fallback
--    - Auto-approves every non-admin user as 'teacher'
--    - Safe against duplicate id/email conflicts so OAuth signup never crashes
--    - Ensures persons + employees records exist alongside legacy profiles
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT;
  v_name TEXT;
  v_role TEXT;
  v_subject TEXT;
  v_staff_type TEXT;
  v_person_id UUID;
BEGIN
  v_email := COALESCE(NULLIF(trim(COALESCE(NEW.email, '')), ''), NEW.id::text || '@users.local');
  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(v_email, '@', 1), ''),
    'Teacher'
  );
  v_role := CASE WHEN lower(v_email) = 'admin@bgs.edu' THEN 'admin' ELSE 'teacher' END;
  v_subject := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'subject', '')), '');
  v_staff_type := COALESCE(NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'staff_type', '')), ''), 'teaching');

  BEGIN
    INSERT INTO public.profiles (id, name, email, role, status, subject, staff_type)
    VALUES (
      NEW.id,
      v_name,
      v_email,
      v_role,
      'approved',
      v_subject,
      v_staff_type
    )
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    -- Keep signup succeeding if a stale legacy profile row holds this email under another id
    NULL;
  END;

  INSERT INTO public.persons (user_id, first_name, last_name, email)
  VALUES (NEW.id, v_name, '', v_email)
  ON CONFLICT (user_id) DO NOTHING
  RETURNING id INTO v_person_id;

  IF v_person_id IS NULL THEN
    SELECT id INTO v_person_id FROM public.persons WHERE user_id = NEW.id;
  END IF;

  IF v_person_id IS NOT NULL THEN
    INSERT INTO public.employees (person_id, role, status, subject, staff_type)
    VALUES (v_person_id, v_role, 'approved', v_subject, v_staff_type)
    ON CONFLICT (person_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. Idempotent RPC called by client auth context if a signed-in Google/OAuth user
--    does not yet have a profile or person/employee record.
CREATE OR REPLACE FUNCTION public.ensure_teacher_profile()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_name TEXT;
  v_role TEXT;
  v_subject TEXT;
  v_staff_type TEXT;
  v_person_id UUID;
  v_result JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT
    COALESCE(NULLIF(trim(COALESCE(u.email, '')), ''), v_uid::text || '@users.local'),
    COALESCE(
      NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''),
      NULLIF(trim(u.raw_user_meta_data->>'name'), ''),
      NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
      'Teacher'
    ),
    CASE WHEN lower(COALESCE(u.email, '')) = 'admin@bgs.edu' THEN 'admin' ELSE 'teacher' END,
    NULLIF(trim(COALESCE(u.raw_user_meta_data->>'subject', '')), ''),
    COALESCE(NULLIF(trim(COALESCE(u.raw_user_meta_data->>'staff_type', '')), ''), 'teaching')
  INTO v_email, v_name, v_role, v_subject, v_staff_type
  FROM auth.users u
  WHERE u.id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auth user not found';
  END IF;

  BEGIN
    INSERT INTO public.profiles (id, name, email, role, status, subject, staff_type)
    VALUES (v_uid, v_name, v_email, v_role, 'approved', v_subject, v_staff_type)
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  INSERT INTO public.persons (user_id, first_name, last_name, email)
  VALUES (v_uid, v_name, '', v_email)
  ON CONFLICT (user_id) DO NOTHING
  RETURNING id INTO v_person_id;

  IF v_person_id IS NULL THEN
    SELECT id INTO v_person_id FROM public.persons WHERE user_id = v_uid;
  END IF;

  IF v_person_id IS NOT NULL THEN
    INSERT INTO public.employees (person_id, role, status, subject, staff_type)
    VALUES (v_person_id, v_role, 'approved', v_subject, v_staff_type)
    ON CONFLICT (person_id) DO NOTHING;
  END IF;

  SELECT jsonb_build_object(
    'id', v_uid,
    'person_id', p.id,
    'name', COALESCE(NULLIF(p.first_name, ''), pr.name, v_name),
    'email', COALESCE(p.email, pr.email, v_email),
    'phone', COALESCE(p.phone, pr.phone),
    'role', COALESCE(e.role, pr.role, v_role),
    'status', COALESCE(e.status, pr.status, 'approved'),
    'subject', COALESCE(e.subject, pr.subject),
    'department', COALESCE(e.department, pr.department),
    'staff_type', COALESCE(e.staff_type, pr.staff_type, 'teaching')
  )
  INTO v_result
  FROM public.persons p
  LEFT JOIN public.employees e ON e.person_id = p.id
  LEFT JOIN public.profiles pr ON pr.id = v_uid
  WHERE p.user_id = v_uid;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_teacher_profile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_teacher_profile() TO authenticated;

-- 4. Backfill any existing auth.users who signed in previously without a complete profile
DO $$
DECLARE
  u RECORD;
  v_email TEXT;
  v_name TEXT;
  v_role TEXT;
  v_person_id UUID;
BEGIN
  FOR u IN
    SELECT au.id, au.email, au.raw_user_meta_data
    FROM auth.users au
    LEFT JOIN public.profiles pr ON pr.id = au.id
    LEFT JOIN public.persons p ON p.user_id = au.id
    LEFT JOIN public.employees e ON e.person_id = p.id
    WHERE pr.id IS NULL OR p.id IS NULL OR e.id IS NULL
  LOOP
    v_email := COALESCE(NULLIF(trim(COALESCE(u.email, '')), ''), u.id::text || '@users.local');
    v_name := COALESCE(
      NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''),
      NULLIF(trim(u.raw_user_meta_data->>'name'), ''),
      NULLIF(split_part(v_email, '@', 1), ''),
      'Teacher'
    );
    v_role := CASE WHEN lower(v_email) = 'admin@bgs.edu' THEN 'admin' ELSE 'teacher' END;

    BEGIN
      INSERT INTO public.profiles (id, name, email, role, status, subject, staff_type)
      VALUES (
        u.id,
        v_name,
        v_email,
        v_role,
        'approved',
        NULLIF(trim(COALESCE(u.raw_user_meta_data->>'subject', '')), ''),
        COALESCE(NULLIF(trim(COALESCE(u.raw_user_meta_data->>'staff_type', '')), ''), 'teaching')
      )
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;

    INSERT INTO public.persons (user_id, first_name, last_name, email)
    VALUES (u.id, v_name, '', v_email)
    ON CONFLICT (user_id) DO NOTHING
    RETURNING id INTO v_person_id;

    IF v_person_id IS NULL THEN
      SELECT id INTO v_person_id FROM public.persons WHERE user_id = u.id;
    END IF;

    IF v_person_id IS NOT NULL THEN
      INSERT INTO public.employees (person_id, role, status, staff_type)
      VALUES (v_person_id, v_role, 'approved', 'teaching')
      ON CONFLICT (person_id) DO NOTHING;
    END IF;
  END LOOP;
END $$;
