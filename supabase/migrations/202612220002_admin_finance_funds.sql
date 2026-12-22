-- ============================================================================
-- Markaz Sehri Distribution — Admin Finance & Funds Tracking
-- ============================================================================
-- Tracks Masjid / Organization funding commitments (promised vs received),
-- payment installments, purchases / expenses, and remaining balance.
--
-- Security & permissions:
--   - Adds 'finance' module to public.admin_permission_modules (NO existing
--     Normal Admin is auto-granted access; only the 3 Master Admins have
--     access by default and can explicitly grant View/Manage if desired).
--   - RLS enabled on all 3 tables; zero anon access; SELECT only for
--     authorized authenticated admins; all mutations go through SECURITY DEFINER
--     RPCs enforcing NOT private.is_account_banned() and finance:manage.
-- ============================================================================

-- 1. REGISTER 'finance' PERMISSION MODULE (NO AUTO-GRANTS TO NORMAL ADMINS)
INSERT INTO public.admin_permission_modules (
  module_key, label, description, supports_view, supports_manage, supports_approve, sort_order
)
VALUES (
  'finance',
  'Finance & Funds',
  'View masjid/organization funds, promised vs received totals, purchases and remaining balance; manage fund sources, payments and purchase records.',
  true, true, false, 65
)
ON CONFLICT (module_key) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  supports_view = EXCLUDED.supports_view,
  supports_manage = EXCLUDED.supports_manage,
  supports_approve = EXCLUDED.supports_approve,
  sort_order = EXCLUDED.sort_order;

-- 2. TABLES
CREATE TABLE IF NOT EXISTS public.finance_fund_sources (
  id text PRIMARY KEY DEFAULT ('fnd-' || replace(gen_random_uuid()::text, '-', '')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 160),
  source_type text NOT NULL DEFAULT 'masjid' CHECK (
    source_type IN ('masjid', 'organization', 'trust', 'individual', 'other')
  ),
  promised_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (
    promised_amount >= 0 AND promised_amount <= 100000000
  ),
  contact_person text NOT NULL DEFAULT '' CHECK (length(contact_person) <= 120),
  contact_phone text NOT NULL DEFAULT '' CHECK (length(contact_phone) <= 32),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  created_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_fund_sources_created
  ON public.finance_fund_sources (created_at DESC);

CREATE TABLE IF NOT EXISTS public.finance_contributions (
  id text PRIMARY KEY DEFAULT ('fcn-' || replace(gen_random_uuid()::text, '-', '')),
  fund_source_id text NOT NULL REFERENCES public.finance_fund_sources(id) ON DELETE CASCADE,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0 AND amount <= 100000000),
  received_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (
    payment_method IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other')
  ),
  reference_note text NOT NULL DEFAULT '' CHECK (length(reference_note) <= 200),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 400),
  recorded_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_contributions_source_date
  ON public.finance_contributions (fund_source_id, received_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.finance_purchases (
  id text PRIMARY KEY DEFAULT ('fpx-' || replace(gen_random_uuid()::text, '-', '')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 160),
  category text NOT NULL DEFAULT 'groceries' CHECK (
    category IN ('groceries', 'vegetables_meat', 'packaging', 'gas_fuel', 'transport', 'equipment', 'other')
  ),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0 AND amount <= 100000000),
  vendor text NOT NULL DEFAULT '' CHECK (length(vendor) <= 160),
  purchase_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (
    payment_method IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other')
  ),
  fund_source_id text REFERENCES public.finance_fund_sources(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  recorded_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_purchases_date
  ON public.finance_purchases (purchase_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_finance_purchases_source
  ON public.finance_purchases (fund_source_id)
  WHERE fund_source_id IS NOT NULL;

-- 3. UPDATED_AT TRIGGERS
DROP TRIGGER IF EXISTS trg_finance_fund_sources_touch ON public.finance_fund_sources;
CREATE TRIGGER trg_finance_fund_sources_touch
  BEFORE UPDATE ON public.finance_fund_sources
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_finance_purchases_touch ON public.finance_purchases;
CREATE TRIGGER trg_finance_purchases_touch
  BEFORE UPDATE ON public.finance_purchases
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 4. GRANTS & LEAST-PRIVILEGE RLS
ALTER TABLE public.finance_fund_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_purchases ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.finance_fund_sources FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.finance_contributions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.finance_purchases FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.finance_fund_sources TO authenticated;
GRANT SELECT ON TABLE public.finance_contributions TO authenticated;
GRANT SELECT ON TABLE public.finance_purchases TO authenticated;

GRANT ALL PRIVILEGES ON TABLE public.finance_fund_sources TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.finance_contributions TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.finance_purchases TO service_role;

DROP POLICY IF EXISTS finance_fund_sources_select_policy ON public.finance_fund_sources;
CREATE POLICY finance_fund_sources_select_policy ON public.finance_fund_sources
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('finance', 'view'))
    OR (select private.has_admin_permission('finance', 'manage'))
  );

DROP POLICY IF EXISTS finance_contributions_select_policy ON public.finance_contributions;
CREATE POLICY finance_contributions_select_policy ON public.finance_contributions
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('finance', 'view'))
    OR (select private.has_admin_permission('finance', 'manage'))
  );

DROP POLICY IF EXISTS finance_purchases_select_policy ON public.finance_purchases;
CREATE POLICY finance_purchases_select_policy ON public.finance_purchases
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('finance', 'view'))
    OR (select private.has_admin_permission('finance', 'manage'))
  );

-- 5. RPCS
CREATE OR REPLACE FUNCTION public.admin_get_finance_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_sources jsonb := '[]'::jsonb;
  v_contributions jsonb := '[]'::jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_total_promised numeric(12, 2) := 0;
  v_total_received numeric(12, 2) := 0;
  v_total_used numeric(12, 2) := 0;
BEGIN
  IF v_uid IS NULL
     OR private.is_account_banned(v_uid)
     OR NOT (
       private.is_master_admin()
       OR private.has_admin_permission('finance', 'view')
       OR private.has_admin_permission('finance', 'manage')
     ) THEN
    RAISE EXCEPTION 'Permission denied: Finance access required.' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(sum(promised_amount), 0)::numeric(12, 2)
  INTO v_total_promised
  FROM public.finance_fund_sources;

  SELECT coalesce(sum(amount), 0)::numeric(12, 2)
  INTO v_total_received
  FROM public.finance_contributions;

  SELECT coalesce(sum(amount), 0)::numeric(12, 2)
  INTO v_total_used
  FROM public.finance_purchases;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'name', s.name,
      'source_type', s.source_type,
      'promised_amount', s.promised_amount,
      'received_total', coalesce(c.received_total, 0),
      'contribution_count', coalesce(c.contribution_count, 0),
      'pending_amount', greatest(s.promised_amount - coalesce(c.received_total, 0), 0),
      'used_linked_total', coalesce(p.used_total, 0),
      'contact_person', s.contact_person,
      'contact_phone', s.contact_phone,
      'notes', s.notes,
      'created_by_email', s.created_by_email,
      'created_at', s.created_at,
      'updated_at', s.updated_at
    )
    ORDER BY s.created_at DESC
  ), '[]'::jsonb)
  INTO v_sources
  FROM public.finance_fund_sources s
  LEFT JOIN (
    SELECT fund_source_id, sum(amount)::numeric(12, 2) AS received_total, count(*)::integer AS contribution_count
    FROM public.finance_contributions
    GROUP BY fund_source_id
  ) c ON c.fund_source_id = s.id
  LEFT JOIN (
    SELECT fund_source_id, sum(amount)::numeric(12, 2) AS used_total
    FROM public.finance_purchases
    WHERE fund_source_id IS NOT NULL
    GROUP BY fund_source_id
  ) p ON p.fund_source_id = s.id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', fc.id,
      'fund_source_id', fc.fund_source_id,
      'fund_source_name', coalesce(fs.name, ''),
      'amount', fc.amount,
      'received_date', fc.received_date::text,
      'payment_method', fc.payment_method,
      'reference_note', fc.reference_note,
      'notes', fc.notes,
      'recorded_by_email', fc.recorded_by_email,
      'created_at', fc.created_at
    )
    ORDER BY fc.received_date DESC, fc.created_at DESC
  ), '[]'::jsonb)
  INTO v_contributions
  FROM public.finance_contributions fc
  LEFT JOIN public.finance_fund_sources fs ON fs.id = fc.fund_source_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', fp.id,
      'title', fp.title,
      'category', fp.category,
      'amount', fp.amount,
      'vendor', fp.vendor,
      'purchase_date', fp.purchase_date::text,
      'payment_method', fp.payment_method,
      'fund_source_id', fp.fund_source_id,
      'fund_source_name', CASE WHEN fp.fund_source_id IS NOT NULL THEN coalesce(fs.name, '') ELSE '' END,
      'notes', fp.notes,
      'recorded_by_email', fp.recorded_by_email,
      'created_at', fp.created_at,
      'updated_at', fp.updated_at
    )
    ORDER BY fp.purchase_date DESC, fp.created_at DESC
  ), '[]'::jsonb)
  INTO v_purchases
  FROM public.finance_purchases fp
  LEFT JOIN public.finance_fund_sources fs ON fs.id = fp.fund_source_id;

  RETURN jsonb_build_object(
    'summary', jsonb_build_object(
      'total_promised', v_total_promised,
      'total_received', v_total_received,
      'total_pending_promise', greatest(v_total_promised - v_total_received, 0),
      'total_used', v_total_used,
      'remaining_balance', (v_total_received - v_total_used)
    ),
    'sources', v_sources,
    'contributions', v_contributions,
    'purchases', v_purchases
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_finance_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_finance_overview() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_save_finance_fund_source(
  p_id text DEFAULT NULL,
  p_name text DEFAULT '',
  p_source_type text DEFAULT 'masjid',
  p_promised_amount numeric DEFAULT 0,
  p_contact_person text DEFAULT '',
  p_contact_phone text DEFAULT '',
  p_notes text DEFAULT '',
  p_initial_received_amount numeric DEFAULT 0,
  p_initial_received_method text DEFAULT 'cash',
  p_initial_received_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_name text := left(trim(coalesce(p_name, '')), 160);
  v_type text := lower(trim(coalesce(p_source_type, 'masjid')));
  v_promised numeric(12, 2) := round(coalesce(p_promised_amount, 0)::numeric, 2);
  v_initial numeric(12, 2) := round(coalesce(p_initial_received_amount, 0)::numeric, 2);
  v_method text := lower(trim(coalesce(p_initial_received_method, 'cash')));
  v_date date := coalesce(p_initial_received_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_row public.finance_fund_sources;
  v_contrib public.finance_contributions;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) OR NOT private.has_admin_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Finance (manage) permission required.' USING ERRCODE = '42501';
  END IF;
  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Enter a valid Masjid or organization name (at least 2 characters).';
  END IF;
  IF v_type NOT IN ('masjid', 'organization', 'trust', 'individual', 'other') THEN
    RAISE EXCEPTION 'Invalid fund source type.';
  END IF;
  IF v_promised < 0 OR v_promised > 100000000 THEN
    RAISE EXCEPTION 'Promised amount must be between 0 and 10,00,00,000.';
  END IF;
  IF v_initial < 0 OR v_initial > 100000000 THEN
    RAISE EXCEPTION 'Initial received amount must be between 0 and 10,00,00,000.';
  END IF;
  IF v_method NOT IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other') THEN
    v_method := 'cash';
  END IF;

  IF NULLIF(trim(coalesce(p_id, '')), '') IS NOT NULL THEN
    UPDATE public.finance_fund_sources
    SET
      name = v_name,
      source_type = v_type,
      promised_amount = v_promised,
      contact_person = left(trim(coalesce(p_contact_person, '')), 120),
      contact_phone = left(trim(coalesce(p_contact_phone, '')), 32),
      notes = left(trim(coalesce(p_notes, '')), 500),
      updated_at = now()
    WHERE id = trim(p_id)
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'Fund source not found.';
    END IF;
  ELSE
    INSERT INTO public.finance_fund_sources (
      name, source_type, promised_amount, contact_person, contact_phone, notes,
      created_by_user_id, created_by_email
    )
    VALUES (
      v_name, v_type, v_promised,
      left(trim(coalesce(p_contact_person, '')), 120),
      left(trim(coalesce(p_contact_phone, '')), 32),
      left(trim(coalesce(p_notes, '')), 500),
      v_uid, coalesce(v_email, '')
    )
    RETURNING * INTO v_row;

    IF v_initial > 0 THEN
      INSERT INTO public.finance_contributions (
        fund_source_id, amount, received_date, payment_method,
        reference_note, notes, recorded_by_user_id, recorded_by_email
      )
      VALUES (
        v_row.id, v_initial, v_date, v_method,
        'Initial payment', 'Recorded when creating fund source',
        v_uid, coalesce(v_email, '')
      )
      RETURNING * INTO v_contrib;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'source', to_jsonb(v_row),
    'initial_contribution', CASE WHEN v_contrib.id IS NOT NULL THEN to_jsonb(v_contrib) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_finance_fund_source(text, text, text, numeric, text, text, text, numeric, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_finance_fund_source(text, text, text, numeric, text, text, text, numeric, text, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_finance_fund_source(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) OR NOT private.has_admin_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Finance (manage) permission required.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.finance_fund_sources WHERE id = trim(coalesce(p_id, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fund source not found.';
  END IF;
  RETURN jsonb_build_object('ok', true, 'deleted_id', trim(p_id));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_finance_fund_source(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_finance_fund_source(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_add_finance_contribution(
  p_fund_source_id text,
  p_amount numeric,
  p_received_date date DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_reference_note text DEFAULT '',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0)::numeric, 2);
  v_method text := lower(trim(coalesce(p_payment_method, 'cash')));
  v_date date := coalesce(p_received_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_source public.finance_fund_sources;
  v_row public.finance_contributions;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) OR NOT private.has_admin_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Finance (manage) permission required.' USING ERRCODE = '42501';
  END IF;
  IF v_amount <= 0 OR v_amount > 100000000 THEN
    RAISE EXCEPTION 'Received amount must be greater than 0.';
  END IF;
  IF v_method NOT IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Invalid payment method.';
  END IF;

  SELECT * INTO v_source FROM public.finance_fund_sources WHERE id = trim(coalesce(p_fund_source_id, ''));
  IF v_source.id IS NULL THEN
    RAISE EXCEPTION 'Selected Masjid or organization not found.';
  END IF;

  INSERT INTO public.finance_contributions (
    fund_source_id, amount, received_date, payment_method, reference_note, notes,
    recorded_by_user_id, recorded_by_email
  )
  VALUES (
    v_source.id, v_amount, v_date, v_method,
    left(trim(coalesce(p_reference_note, '')), 200),
    left(trim(coalesce(p_notes, '')), 400),
    v_uid, coalesce(v_email, '')
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'contribution', to_jsonb(v_row));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_finance_contribution(text, numeric, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_finance_contribution(text, numeric, date, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_finance_contribution(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) OR NOT private.has_admin_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Finance (manage) permission required.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.finance_contributions WHERE id = trim(coalesce(p_id, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.';
  END IF;
  RETURN jsonb_build_object('ok', true, 'deleted_id', trim(p_id));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_finance_contribution(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_finance_contribution(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_save_finance_purchase(
  p_id text DEFAULT NULL,
  p_title text DEFAULT '',
  p_category text DEFAULT 'groceries',
  p_amount numeric DEFAULT 0,
  p_vendor text DEFAULT '',
  p_purchase_date date DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_fund_source_id text DEFAULT NULL,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_title text := left(trim(coalesce(p_title, '')), 160);
  v_category text := lower(trim(coalesce(p_category, 'groceries')));
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0)::numeric, 2);
  v_method text := lower(trim(coalesce(p_payment_method, 'cash')));
  v_date date := coalesce(p_purchase_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_source_id text := NULLIF(trim(coalesce(p_fund_source_id, '')), '');
  v_row public.finance_purchases;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) OR NOT private.has_admin_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Finance (manage) permission required.' USING ERRCODE = '42501';
  END IF;
  IF length(v_title) < 2 THEN
    RAISE EXCEPTION 'Enter a purchase item/description (at least 2 characters).';
  END IF;
  IF v_category NOT IN ('groceries', 'vegetables_meat', 'packaging', 'gas_fuel', 'transport', 'equipment', 'other') THEN
    RAISE EXCEPTION 'Invalid purchase category.';
  END IF;
  IF v_amount <= 0 OR v_amount > 100000000 THEN
    RAISE EXCEPTION 'Purchase amount must be greater than 0.';
  END IF;
  IF v_method NOT IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Invalid payment method.';
  END IF;
  IF v_source_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.finance_fund_sources WHERE id = v_source_id
  ) THEN
    RAISE EXCEPTION 'Linked Masjid/organization does not exist.';
  END IF;

  IF NULLIF(trim(coalesce(p_id, '')), '') IS NOT NULL THEN
    UPDATE public.finance_purchases
    SET
      title = v_title,
      category = v_category,
      amount = v_amount,
      vendor = left(trim(coalesce(p_vendor, '')), 160),
      purchase_date = v_date,
      payment_method = v_method,
      fund_source_id = v_source_id,
      notes = left(trim(coalesce(p_notes, '')), 500),
      updated_at = now()
    WHERE id = trim(p_id)
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'Purchase record not found.';
    END IF;
  ELSE
    INSERT INTO public.finance_purchases (
      title, category, amount, vendor, purchase_date, payment_method,
      fund_source_id, notes, recorded_by_user_id, recorded_by_email
    )
    VALUES (
      v_title, v_category, v_amount,
      left(trim(coalesce(p_vendor, '')), 160),
      v_date, v_method, v_source_id,
      left(trim(coalesce(p_notes, '')), 500),
      v_uid, coalesce(v_email, '')
    )
    RETURNING * INTO v_row;
  END IF;

  RETURN jsonb_build_object('ok', true, 'purchase', to_jsonb(v_row));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_finance_purchase(text, text, text, numeric, text, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_finance_purchase(text, text, text, numeric, text, date, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_finance_purchase(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) OR NOT private.has_admin_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Finance (manage) permission required.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.finance_purchases WHERE id = trim(coalesce(p_id, ''));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase record not found.';
  END IF;
  RETURN jsonb_build_object('ok', true, 'deleted_id', trim(p_id));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_finance_purchase(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_finance_purchase(text) TO authenticated, service_role;
