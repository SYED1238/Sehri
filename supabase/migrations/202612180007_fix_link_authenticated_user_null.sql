-- Fix link_authenticated_user() returning {"id": null, "email": null, ...} instead of null
-- when an authenticated Google user has not registered in public.users yet.
CREATE OR REPLACE FUNCTION public.link_authenticated_user()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('user', null, 'is_admin', false);
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
  LIMIT 1;

  IF v_user.id IS NULL THEN
    UPDATE public.users
    SET auth_user_id = v_uid
    WHERE lower(email) = v_email
      AND auth_user_id IS NULL;

    SELECT * INTO v_user
    FROM public.users
    WHERE auth_user_id = v_uid
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'is_admin', (select private.is_markaz_admin())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.link_authenticated_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_authenticated_user() TO authenticated, service_role;
