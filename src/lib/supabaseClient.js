import { createClient } from '@supabase/supabase-js';

const supabaseUrl = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const supabasePublishableKey = String(
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || ''
).trim();

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl && supabasePublishableKey);
}

export function getSupabaseConfig() {
  return {
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
    configured: isSupabaseConfigured(),
    projectRef: supabaseUrl.replace(/^https?:\/\//, '').split('.')[0] || '',
  };
}

export const supabase = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;
