-- Incremental migration: Guide daily partial headcount (requested_count) & Markaz announcement banner
ALTER TABLE public.availability_overrides
  ADD COLUMN IF NOT EXISTS requested_count integer CHECK (requested_count IS NULL OR (requested_count >= 0 AND requested_count <= 200));

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS announcement text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.get_public_app_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'ramadan_start_date', s.ramadan_start_date::text,
    'current_ramadan_day', s.current_ramadan_day,
    'daily_cutoff_time', s.daily_cutoff_time,
    'buffer_percentage', s.buffer_percentage,
    'announcement', coalesce(s.announcement, '')
  )
  FROM public.app_settings s
  WHERE s.id = 1;
$$;
