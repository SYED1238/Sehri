-- Incremental migration: add parent_hostel_id for sub-locations beside a hostel
ALTER TABLE public.hostels
  ADD COLUMN IF NOT EXISTS parent_hostel_id text REFERENCES public.hostels(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_hostels_parent_id ON public.hostels(parent_hostel_id);
