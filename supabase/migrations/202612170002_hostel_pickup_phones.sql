-- Incremental migration: add Main & Secondary Hostel Pickup Numbers
ALTER TABLE public.hostels
  ADD COLUMN IF NOT EXISTS pickup_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pickup_phone_2 text NOT NULL DEFAULT '';
