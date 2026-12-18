-- Incremental migration: Play Store account deletion compliance & web deletion requests queue
CREATE TABLE IF NOT EXISTS public.deletion_requests (
  id text PRIMARY KEY DEFAULT ('del-' || substr(gen_random_uuid()::text, 1, 8)),
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processed_by text,
  purged_user_found boolean
);

CREATE INDEX IF NOT EXISTS idx_deletion_requests_status_requested_at
  ON public.deletion_requests(status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_deletion_requests_email_lower
  ON public.deletion_requests(lower(email));

ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.deletion_requests FROM PUBLIC, anon;
GRANT SELECT, UPDATE, DELETE ON TABLE public.deletion_requests TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.deletion_requests TO service_role;

DROP POLICY IF EXISTS deletion_requests_admin_select_policy ON public.deletion_requests;
CREATE POLICY deletion_requests_admin_select_policy ON public.deletion_requests
  FOR SELECT TO authenticated
  USING (private.is_markaz_admin());

DROP POLICY IF EXISTS deletion_requests_admin_update_policy ON public.deletion_requests;
CREATE POLICY deletion_requests_admin_update_policy ON public.deletion_requests
  FOR UPDATE TO authenticated
  USING (private.is_markaz_admin())
  WITH CHECK (private.is_markaz_admin());

DROP POLICY IF EXISTS deletion_requests_admin_delete_policy ON public.deletion_requests;
CREATE POLICY deletion_requests_admin_delete_policy ON public.deletion_requests
  FOR DELETE TO authenticated
  USING (private.is_markaz_admin());

-- Public web deletion request submission (no sign-in required, zero PII leakage)
CREATE OR REPLACE FUNCTION public.submit_deletion_request(
  p_email text,
  p_phone text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
  v_existing public.deletion_requests;
  v_created public.deletion_requests;
BEGIN
  IF v_email = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please provide a valid registered email address.';
  END IF;

  SELECT * INTO v_existing
  FROM public.deletion_requests
  WHERE lower(trim(email)) = v_email
    AND status = 'pending'
  ORDER BY requested_at DESC
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.deletion_requests
    SET
      phone = CASE WHEN v_phone <> '' THEN v_phone ELSE phone END,
      requested_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_existing;

    RETURN jsonb_build_object(
      'id', v_existing.id,
      'email', v_existing.email,
      'phone', v_existing.phone,
      'status', v_existing.status,
      'requested_at', v_existing.requested_at,
      'updated_existing', true
    );
  END IF;

  INSERT INTO public.deletion_requests (email, phone, status)
  VALUES (v_email, v_phone, 'pending')
  RETURNING * INTO v_created;

  RETURN jsonb_build_object(
    'id', v_created.id,
    'email', v_created.email,
    'phone', v_created.phone,
    'status', v_created.status,
    'requested_at', v_created.requested_at,
    'updated_existing', false
  );
END;
$$;

-- Self-service authenticated user deletion (database cascade; auth.users requires Edge Function w/ service_role)
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := private.current_jwt_email();
  v_user public.users;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to delete your account.';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (v_email <> '' AND lower(trim(email)) = v_email)
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides
    WHERE user_id = v_user.id;

    UPDATE public.hostels
    SET submitted_by_user_id = NULL
    WHERE submitted_by_user_id = v_user.id;

    DELETE FROM public.users
    WHERE id = v_user.id;
  END IF;

  IF v_email <> '' THEN
    UPDATE public.deletion_requests
    SET
      status = 'completed',
      processed_at = now(),
      processed_by = 'self_service',
      purged_user_found = (v_user.id IS NOT NULL)
    WHERE lower(trim(email)) = v_email
      AND status = 'pending';
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'deleted_user_id', v_user.id
  );
END;
$$;

-- Admin one-click purge for web deletion requests
CREATE OR REPLACE FUNCTION public.admin_complete_deletion_request(p_request_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_req public.deletion_requests;
  v_user public.users;
  v_admin_email text := private.current_jwt_email();
BEGIN
  IF NOT private.is_markaz_admin() THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_req
  FROM public.deletion_requests
  WHERE id = p_request_id
  LIMIT 1;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Deletion request not found.';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE lower(trim(email)) = lower(trim(v_req.email))
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides
    WHERE user_id = v_user.id;

    UPDATE public.hostels
    SET submitted_by_user_id = NULL
    WHERE submitted_by_user_id = v_user.id;

    DELETE FROM public.users
    WHERE id = v_user.id;
  END IF;

  UPDATE public.deletion_requests
  SET
    status = 'completed',
    processed_at = now(),
    processed_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    purged_user_found = (v_user.id IS NOT NULL)
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'request', to_jsonb(v_req),
    'purged_user_id', v_user.id,
    'purged_user_found', (v_user.id IS NOT NULL)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_deletion_request(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_deletion_request(text, text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_complete_deletion_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_deletion_request(text) TO authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'deletion_requests'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.deletion_requests;
    END IF;
  END IF;
END $$;
