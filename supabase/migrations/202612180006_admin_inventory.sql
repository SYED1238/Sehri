-- ============================================================================
-- Migration 0006: Admin Kitchen Inventory (Categories, Items, Units, Stock)
-- ============================================================================
-- Adds admin-only inventory management:
--   1. public.inventory_categories (id, name, created_at)
--   2. public.inventory_items (id, category_id, name, quantity, unit, in_stock, notes, created_at, updated_at)
--   3. Triggers for trimming/normalizing names & maintaining updated_at
--   4. Foreign key & filter indexes + case-insensitive unique category name index
--   5. Strict Admin-only RLS policies using (select private.is_markaz_admin())
--   6. Realtime publication for multi-coordinator admin sync
--   7. Initial starter seed data (inserted only if inventory_categories is empty)
-- ============================================================================

-- 1. Tables
CREATE TABLE IF NOT EXISTS public.inventory_categories (
  id text PRIMARY KEY DEFAULT ('cat-' || substr(gen_random_uuid()::text, 1, 8)),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id text PRIMARY KEY DEFAULT ('inv-' || substr(gen_random_uuid()::text, 1, 8)),
  category_id text NOT NULL REFERENCES public.inventory_categories(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  quantity numeric(12, 2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit text NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg', 'unit', 'liter', 'packet', 'box', 'g', 'ml')),
  in_stock boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Indexes (FK index + case-insensitive unique category name + filter/sort indexes)
CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_categories_name_lower
  ON public.inventory_categories (lower(trim(name)));

CREATE INDEX IF NOT EXISTS idx_inventory_categories_created_at
  ON public.inventory_categories (created_at);

CREATE INDEX IF NOT EXISTS idx_inventory_items_category_id
  ON public.inventory_items (category_id);

CREATE INDEX IF NOT EXISTS idx_inventory_items_in_stock
  ON public.inventory_items (in_stock);

CREATE INDEX IF NOT EXISTS idx_inventory_items_name
  ON public.inventory_items (name);

-- 3. Input Normalization & updated_at Triggers (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.normalize_inventory_category()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.name = trim(coalesce(NEW.name, ''));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_inventory_category ON public.inventory_categories;
CREATE TRIGGER trg_normalize_inventory_category
  BEFORE INSERT OR UPDATE ON public.inventory_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_inventory_category();

CREATE OR REPLACE FUNCTION public.normalize_inventory_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.name = trim(coalesce(NEW.name, ''));
  NEW.unit = lower(trim(coalesce(NEW.unit, 'kg')));
  NEW.notes = trim(coalesce(NEW.notes, ''));
  NEW.quantity = GREATEST(0, coalesce(NEW.quantity, 0));
  NEW.in_stock = coalesce(NEW.in_stock, true);
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_inventory_item ON public.inventory_items;
CREATE TRIGGER trg_normalize_inventory_item
  BEFORE INSERT OR UPDATE ON public.inventory_items
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_inventory_item();

-- 4. Grants & Admin-Only Row-Level Security (RLS)
ALTER TABLE public.inventory_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.inventory_categories FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.inventory_items FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_items TO authenticated;

GRANT ALL PRIVILEGES ON TABLE public.inventory_categories TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.inventory_items TO service_role;

-- inventory_categories policies
DROP POLICY IF EXISTS inventory_categories_admin_select_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_select_policy ON public.inventory_categories
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS inventory_categories_admin_insert_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_insert_policy ON public.inventory_categories
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS inventory_categories_admin_update_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_update_policy ON public.inventory_categories
  FOR UPDATE TO authenticated
  USING ((select private.is_markaz_admin()))
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS inventory_categories_admin_delete_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_delete_policy ON public.inventory_categories
  FOR DELETE TO authenticated
  USING ((select private.is_markaz_admin()));

-- inventory_items policies
DROP POLICY IF EXISTS inventory_items_admin_select_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_select_policy ON public.inventory_items
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS inventory_items_admin_insert_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_insert_policy ON public.inventory_items
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS inventory_items_admin_update_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_update_policy ON public.inventory_items
  FOR UPDATE TO authenticated
  USING ((select private.is_markaz_admin()))
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS inventory_items_admin_delete_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_delete_policy ON public.inventory_items
  FOR DELETE TO authenticated
  USING ((select private.is_markaz_admin()));

-- 5. Realtime Publication (Admin-only low-frequency sync)
DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['inventory_categories', 'inventory_items']
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

-- 6. Starter Kitchen Inventory Seed (only inserted if categories table is empty)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.inventory_categories LIMIT 1) THEN
    INSERT INTO public.inventory_categories (id, name) VALUES
      ('cat-grains', 'Rice & Grains'),
      ('cat-oils', 'Oil & Ghee'),
      ('cat-protein', 'Meat & Protein'),
      ('cat-spices', 'Spices & Dry Fruits'),
      ('cat-packing', 'Packing & Water')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.inventory_items (id, category_id, name, quantity, unit, in_stock, notes) VALUES
      ('inv-1', 'cat-grains', 'Basmati Rice', 120, 'kg', true, '25 kg sacks in dry store'),
      ('inv-2', 'cat-grains', 'Wheat Flour (Atta)', 45, 'kg', true, 'For chapati prep'),
      ('inv-3', 'cat-oils', 'Sunflower Cooking Oil', 30, 'liter', true, '15L tins'),
      ('inv-4', 'cat-oils', 'Pure Cow Ghee', 0, 'liter', false, 'Need restock before tonight'),
      ('inv-5', 'cat-protein', 'Fresh Chicken', 65, 'kg', true, 'Morning kitchen batch'),
      ('inv-6', 'cat-spices', 'Dates (Khajoor)', 20, 'kg', true, 'Packed with Sehri kits'),
      ('inv-7', 'cat-packing', 'Meal Foil Containers', 650, 'unit', true, '750ml rectangular boxes'),
      ('inv-8', 'cat-packing', 'Water Bottles (500ml)', 0, 'unit', false, 'Reorder 25 cases')
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
