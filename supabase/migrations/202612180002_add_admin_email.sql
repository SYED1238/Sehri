-- Incremental migration: Add syedhamza12328@gmail.com as an authorized Markaz Admin
UPDATE public.app_settings
SET authorized_admin_emails = array_append(authorized_admin_emails, 'syedhamza12328@gmail.com')
WHERE id = 1
  AND NOT ('syedhamza12328@gmail.com' = ANY (
    SELECT lower(trim(e)) FROM unnest(authorized_admin_emails) AS e
  ));
