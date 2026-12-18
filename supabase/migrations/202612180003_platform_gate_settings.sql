-- Incremental migration: Android Play Store browser gate toggle & Play Store URL
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS enable_android_browser_gate boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS play_store_url text NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=com.markaz.sehri';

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
    'announcement', coalesce(s.announcement, ''),
    'enable_android_browser_gate', coalesce(s.enable_android_browser_gate, false),
    'play_store_url', coalesce(s.play_store_url, 'https://play.google.com/store/apps/details?id=com.markaz.sehri')
  )
  FROM public.app_settings s
  WHERE s.id = 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_app_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_app_config() TO anon, authenticated, service_role;
