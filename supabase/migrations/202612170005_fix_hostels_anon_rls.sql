-- Fix: allow anonymous visitors to read approved hostels without hitting REVOKE ALL on public.users
CREATE OR REPLACE FUNCTION private.is_user_assigned_hostel(target_hostel_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
  SELECT (select auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.hostel_id = target_hostel_id
      AND (
        u.auth_user_id = (select auth.uid())
        OR (private.current_jwt_email() <> '' AND lower(trim(u.email)) = private.current_jwt_email())
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_user_assigned_hostel(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_user_assigned_hostel(text) TO authenticated, service_role;

DROP POLICY IF EXISTS hostels_select_policy ON public.hostels;
DROP POLICY IF EXISTS hostels_anon_select_policy ON public.hostels;
CREATE POLICY hostels_anon_select_policy ON public.hostels
  FOR SELECT TO anon
  USING (status = 'approved');

DROP POLICY IF EXISTS hostels_auth_select_policy ON public.hostels;
CREATE POLICY hostels_auth_select_policy ON public.hostels
  FOR SELECT TO authenticated
  USING (
    status = 'approved'
    OR private.is_markaz_admin()
    OR private.is_user_assigned_hostel(hostels.id)
  );
