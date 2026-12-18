-- Incremental migration: Student academic details & gender (Male/Female) on public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS college text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS course text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS semester text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS student_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS room_number text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_gender_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_gender_check CHECK (gender IN ('', 'male', 'female'));
  END IF;
END $$;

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
  IF NEW.role = 'student' THEN
    NEW.people_count = 1;
  END IF;

  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT private.is_markaz_admin() THEN
    NEW.role = 'student';
    NEW.people_count = 1;
    IF TG_OP = 'INSERT' THEN
      NEW.auth_user_id = (select auth.uid());
      NEW.email = private.current_jwt_email();
      NEW.status = 'pending';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        RAISE EXCEPTION 'Cannot alter registered email';
      END IF;
      IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'Only Markaz Admin can approve accounts';
      END IF;
      IF OLD.status = 'approved' AND NEW.status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'Only Markaz Admin can change approval status';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS public.register_recipient_with_hostel(text, text, text, integer, text, jsonb);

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
  p_room_number text DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := private.current_jwt_email();
  v_user_id text;
  v_final_hostel_id text := p_hostel_id;
  v_role text := 'student';
  v_people integer := 1;
  v_gender text := CASE WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender)) ELSE '' END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id INTO v_user_id
  FROM public.users
  WHERE auth_user_id = v_uid OR lower(trim(email)) = v_email
  LIMIT 1;

  IF v_user_id IS NULL THEN
    v_user_id := 'user-' || substr(gen_random_uuid()::text, 1, 8);
  END IF;

  IF p_new_hostel IS NOT NULL THEN
    INSERT INTO public.hostels (
      name, address, landmark, pickup_phone, pickup_phone_2, parent_hostel_id, lat, lng, status, submitted_by_user_id, notes
    )
    VALUES (
      trim(coalesce(p_new_hostel ->> 'name', '')),
      trim(coalesce(p_new_hostel ->> 'address', '')),
      trim(coalesce(p_new_hostel ->> 'landmark', '')),
      trim(coalesce(p_new_hostel ->> 'pickup_phone', '')),
      trim(coalesce(p_new_hostel ->> 'pickup_phone_2', '')),
      NULLIF(trim(coalesce(p_new_hostel ->> 'parent_hostel_id', '')), ''),
      (p_new_hostel ->> 'lat')::double precision,
      (p_new_hostel ->> 'lng')::double precision,
      'pending',
      v_user_id,
      trim(coalesce(p_new_hostel ->> 'notes', ''))
    )
    RETURNING id INTO v_final_hostel_id;
  END IF;

  INSERT INTO public.users (
    id, auth_user_id, email, full_name, phone, gender, college, course, semester, student_id, room_number, role, hostel_id, people_count, status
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
    role = EXCLUDED.role,
    hostel_id = EXCLUDED.hostel_id,
    people_count = EXCLUDED.people_count,
    status = 'pending'
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text) TO authenticated, service_role;
