-- ============================================================================
-- Incremental migration: Structured Post-Google-Sign-In Onboarding Profile
-- ============================================================================
-- Adds structured education and occupation columns to public.users while
-- preserving full compatibility with legacy college, course, and semester
-- fields, existing rows, RLS policies, and privilege-escalation protections.
-- ============================================================================

-- 1. Add structured profile columns to public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS qualification text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS program text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS branch text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS stream text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS academic_level text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS profession text NOT NULL DEFAULT '';

-- 2. Keep protect_user_columns() normalization & anti-escalation guards intact
CREATE OR REPLACE FUNCTION public.protect_user_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
BEGIN
  NEW.email = lower(trim(NEW.email));
  NEW.gender = CASE
    WHEN lower(trim(coalesce(NEW.gender, ''))) IN ('male', 'female') THEN lower(trim(NEW.gender))
    ELSE ''
  END;
  NEW.college = trim(coalesce(NEW.college, ''));
  NEW.course = trim(coalesce(NEW.course, ''));
  NEW.semester = trim(coalesce(NEW.semester, ''));
  NEW.student_id = trim(coalesce(NEW.student_id, ''));
  NEW.room_number = trim(coalesce(NEW.room_number, ''));
  NEW.qualification = trim(coalesce(NEW.qualification, ''));
  NEW.program = trim(coalesce(NEW.program, ''));
  NEW.branch = trim(coalesce(NEW.branch, ''));
  NEW.stream = trim(coalesce(NEW.stream, ''));
  NEW.academic_level = trim(coalesce(NEW.academic_level, ''));
  NEW.profession = trim(coalesce(NEW.profession, ''));

  IF NEW.role = 'student' THEN
    NEW.people_count = 1;
  END IF;

  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT (select private.is_markaz_admin()) THEN
    NEW.role = 'student';
    NEW.people_count = 1;
    IF TG_OP = 'INSERT' THEN
      NEW.auth_user_id = (select auth.uid());
      NEW.email = (select private.current_jwt_email());
      NEW.status = 'pending';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        RAISE EXCEPTION 'Cannot alter registered email';
      END IF;
      IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'Only Markaz Admin can approve accounts';
      END IF;
      IF OLD.status = 'approved' AND NEW.status IS DISTINCT FROM 'approved' THEN
        IF NOT (
          current_setting('markaz.allow_resubmit_pending', true) = '1'
          AND NEW.status = 'pending'
        ) THEN
          RAISE EXCEPTION 'Only Markaz Admin can change approval status';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_user_columns() FROM PUBLIC, anon, authenticated;

-- 3. Save/update recipient profile BEFORE hostel selection (sets hostel_id = NULL on first creation)
CREATE OR REPLACE FUNCTION public.save_recipient_profile(
  p_full_name text,
  p_phone text,
  p_gender text DEFAULT '',
  p_college text DEFAULT '',
  p_course text DEFAULT '',
  p_semester text DEFAULT '',
  p_student_id text DEFAULT '',
  p_room_number text DEFAULT '',
  p_qualification text DEFAULT '',
  p_program text DEFAULT '',
  p_branch text DEFAULT '',
  p_stream text DEFAULT '',
  p_academic_level text DEFAULT '',
  p_profession text DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_existing public.users;
  v_user_id text;
  v_gender text := CASE
    WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender))
    ELSE ''
  END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF trim(coalesce(p_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;

  IF trim(coalesce(p_phone, '')) = '' THEN
    RAISE EXCEPTION 'Contact phone number is required';
  END IF;

  SELECT * INTO v_existing
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND (auth_user_id IS NULL OR auth_user_id = v_uid))
  LIMIT 1;

  IF v_existing.id IS NULL THEN
    v_user_id := 'user-' || substr(gen_random_uuid()::text, 1, 8);

    INSERT INTO public.users (
      id, auth_user_id, email, full_name, phone, gender,
      college, course, semester, student_id, room_number,
      qualification, program, branch, stream, academic_level, profession,
      role, hostel_id, people_count, status
    )
    VALUES (
      v_user_id,
      v_uid,
      v_email,
      trim(p_full_name),
      trim(p_phone),
      v_gender,
      trim(coalesce(p_college, '')),
      trim(coalesce(p_course, '')),
      trim(coalesce(p_semester, '')),
      trim(coalesce(p_student_id, '')),
      trim(coalesce(p_room_number, '')),
      trim(coalesce(p_qualification, '')),
      trim(coalesce(p_program, '')),
      trim(coalesce(p_branch, '')),
      trim(coalesce(p_stream, '')),
      trim(coalesce(p_academic_level, '')),
      trim(coalesce(p_profession, '')),
      'student',
      NULL,
      1,
      'pending'
    )
    RETURNING * INTO v_result;
  ELSE
    UPDATE public.users
    SET
      auth_user_id = coalesce(auth_user_id, v_uid),
      full_name = trim(p_full_name),
      phone = trim(p_phone),
      gender = v_gender,
      college = trim(coalesce(p_college, '')),
      course = trim(coalesce(p_course, '')),
      semester = trim(coalesce(p_semester, '')),
      student_id = trim(coalesce(p_student_id, '')),
      room_number = trim(coalesce(p_room_number, '')),
      qualification = trim(coalesce(p_qualification, '')),
      program = trim(coalesce(p_program, '')),
      branch = trim(coalesce(p_branch, '')),
      stream = trim(coalesce(p_stream, '')),
      academic_level = trim(coalesce(p_academic_level, '')),
      profession = trim(coalesce(p_profession, ''))
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.save_recipient_profile(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_recipient_profile(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text
) TO authenticated, service_role;

-- 4. Replace register_recipient_with_hostel with structured profile parameters
--    (defaulting new params to '' so any cached 12-arg callers continue working)
DROP FUNCTION IF EXISTS public.register_recipient_with_hostel(text, text, text, integer, text, jsonb);
DROP FUNCTION IF EXISTS public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.register_recipient_with_hostel(
  p_full_name text,
  p_phone text,
  p_role text,
  p_people_count integer,
  p_hostel_id text DEFAULT NULL,
  p_new_hostel jsonb DEFAULT NULL,
  p_gender text DEFAULT '',
  p_college text DEFAULT '',
  p_course text DEFAULT '',
  p_semester text DEFAULT '',
  p_student_id text DEFAULT '',
  p_room_number text DEFAULT '',
  p_qualification text DEFAULT '',
  p_program text DEFAULT '',
  p_branch text DEFAULT '',
  p_stream text DEFAULT '',
  p_academic_level text DEFAULT '',
  p_profession text DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user_id text;
  v_existing_hostel_id text;
  v_final_hostel_id text := NULLIF(trim(coalesce(p_hostel_id, '')), '');
  v_parent_hostel_id text;
  v_lat double precision;
  v_lng double precision;
  v_role text := 'student';
  v_people integer := 1;
  v_gender text := CASE
    WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender))
    ELSE ''
  END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF trim(coalesce(p_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;

  IF trim(coalesce(p_phone, '')) = '' THEN
    RAISE EXCEPTION 'Contact phone number is required';
  END IF;

  SELECT id, hostel_id INTO v_user_id, v_existing_hostel_id
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND (auth_user_id IS NULL OR auth_user_id = v_uid))
  LIMIT 1;

  IF v_user_id IS NULL THEN
    v_user_id := 'user-' || substr(gen_random_uuid()::text, 1, 8);
  END IF;

  IF p_new_hostel IS NOT NULL AND jsonb_typeof(p_new_hostel) = 'object' THEN
    IF trim(coalesce(p_new_hostel ->> 'name', '')) = ''
       OR trim(coalesce(p_new_hostel ->> 'address', '')) = ''
       OR trim(coalesce(p_new_hostel ->> 'landmark', '')) = '' THEN
      RAISE EXCEPTION 'Place name, address, and nearby landmark are required';
    END IF;

    v_lat := (p_new_hostel ->> 'lat')::double precision;
    v_lng := (p_new_hostel ->> 'lng')::double precision;
    IF v_lat IS NULL OR v_lng IS NULL OR v_lat < -90 OR v_lat > 90 OR v_lng < -180 OR v_lng > 180 THEN
      RAISE EXCEPTION 'Valid map coordinates are required';
    END IF;

    v_parent_hostel_id := NULLIF(trim(coalesce(p_new_hostel ->> 'parent_hostel_id', '')), '');
    IF v_parent_hostel_id IS NOT NULL THEN
      PERFORM 1 FROM public.hostels WHERE id = v_parent_hostel_id AND status = 'approved';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected parent hostel does not exist or is not approved';
      END IF;
    END IF;

    INSERT INTO public.hostels (
      name, address, landmark, pickup_phone, pickup_phone_2, parent_hostel_id, lat, lng, status, submitted_by_user_id, notes
    )
    VALUES (
      trim(coalesce(p_new_hostel ->> 'name', '')),
      trim(coalesce(p_new_hostel ->> 'address', '')),
      trim(coalesce(p_new_hostel ->> 'landmark', '')),
      trim(coalesce(p_new_hostel ->> 'pickup_phone', '')),
      trim(coalesce(p_new_hostel ->> 'pickup_phone_2', '')),
      v_parent_hostel_id,
      v_lat,
      v_lng,
      'pending',
      v_user_id,
      trim(coalesce(p_new_hostel ->> 'notes', ''))
    )
    RETURNING id INTO v_final_hostel_id;
  ELSE
    IF v_final_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Please select an approved hostel or pin a delivery location';
    END IF;

    SELECT id INTO v_final_hostel_id
    FROM public.hostels
    WHERE id = v_final_hostel_id
      AND (status = 'approved' OR id = v_existing_hostel_id)
    LIMIT 1;

    IF v_final_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Selected hostel is not available';
    END IF;
  END IF;

  PERFORM set_config('markaz.allow_resubmit_pending', '1', true);

  INSERT INTO public.users (
    id, auth_user_id, email, full_name, phone, gender,
    college, course, semester, student_id, room_number,
    qualification, program, branch, stream, academic_level, profession,
    role, hostel_id, people_count, status
  )
  VALUES (
    v_user_id,
    v_uid,
    v_email,
    trim(p_full_name),
    trim(p_phone),
    v_gender,
    trim(coalesce(p_college, '')),
    trim(coalesce(p_course, '')),
    trim(coalesce(p_semester, '')),
    trim(coalesce(p_student_id, '')),
    trim(coalesce(p_room_number, '')),
    trim(coalesce(p_qualification, '')),
    trim(coalesce(p_program, '')),
    trim(coalesce(p_branch, '')),
    trim(coalesce(p_stream, '')),
    trim(coalesce(p_academic_level, '')),
    trim(coalesce(p_profession, '')),
    v_role,
    v_final_hostel_id,
    v_people,
    'pending'
  )
  ON CONFLICT (id) DO UPDATE SET
    auth_user_id = EXCLUDED.auth_user_id,
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    gender = EXCLUDED.gender,
    college = EXCLUDED.college,
    course = EXCLUDED.course,
    semester = EXCLUDED.semester,
    student_id = EXCLUDED.student_id,
    room_number = EXCLUDED.room_number,
    qualification = EXCLUDED.qualification,
    program = EXCLUDED.program,
    branch = EXCLUDED.branch,
    stream = EXCLUDED.stream,
    academic_level = EXCLUDED.academic_level,
    profession = EXCLUDED.profession,
    role = EXCLUDED.role,
    hostel_id = EXCLUDED.hostel_id,
    people_count = EXCLUDED.people_count,
    status = 'pending'
  RETURNING * INTO v_result;

  PERFORM set_config('markaz.allow_resubmit_pending', '', true);

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.register_recipient_with_hostel(
  text, text, text, integer, text, jsonb, text, text, text, text, text, text,
  text, text, text, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.register_recipient_with_hostel(
  text, text, text, integer, text, jsonb, text, text, text, text, text, text,
  text, text, text, text, text, text
) TO authenticated, service_role;
