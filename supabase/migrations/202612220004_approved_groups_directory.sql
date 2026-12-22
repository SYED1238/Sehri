-- ============================================================================
-- Markaz Sehri Distribution — Safe Approved Groups Directory RPC
-- ============================================================================
-- Lets authenticated recipients browsing "Join Group" see already-approved
-- groups with ZERO member PII (no names, emails, phones, or raw lat/lng).
-- Keeps private group locations strictly hidden from the public Hostel list
-- and still requires explicit confirmation + Admin approval to join.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_approved_groups_directory()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_groups jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required to view approved groups.' USING ERRCODE = '28000';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'found', true,
      'group_id', g.id,
      'group_code', g.group_code,
      'group_name', g.group_name,
      'status', g.status,
      'building_name', h.name,
      'place_type', private.extract_location_type_badge(h.notes, h.parent_hostel_id IS NOT NULL),
      'address_summary', h.address,
      'landmark', h.landmark,
      'is_beside_hostel', (h.parent_hostel_id IS NOT NULL),
      'parent_hostel_name', ph.name,
      'member_count', coalesce(mc.member_count, 0)
    )
    ORDER BY g.created_at DESC
  ), '[]'::jsonb)
  INTO v_groups
  FROM public.stay_groups g
  JOIN public.hostels h
    ON h.id = g.location_hostel_id
   AND h.status = 'approved'
   AND h.location_scope = 'group_private'
  LEFT JOIN public.hostels ph
    ON ph.id = h.parent_hostel_id
  LEFT JOIN (
    SELECT group_id, count(*)::integer AS member_count
    FROM public.group_memberships
    WHERE status = 'active'
    GROUP BY group_id
  ) mc ON mc.group_id = g.id
  WHERE g.status = 'approved'
    AND g.group_code IS NOT NULL;

  RETURN v_groups;
END;
$$;

REVOKE ALL ON FUNCTION public.get_approved_groups_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_approved_groups_directory() TO authenticated, service_role;
