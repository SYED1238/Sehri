import { createClient } from '@supabase/supabase-js';

const rawSupabaseUrl = String(import.meta.env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const supabasePublishableKey = String(
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || ''
).trim();

function normalizeSupabaseUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    return url;
  } catch {
    return '';
  }
}

const supabaseUrl = normalizeSupabaseUrl(rawSupabaseUrl);

function extractProjectRef(url) {
  if (!url) return '';
  try {
    const host = new URL(url).hostname;
    if (host.endsWith('.supabase.co')) {
      return host.slice(0, -'.supabase.co'.length);
    }
    return host.split('.')[0] || '';
  } catch {
    return '';
  }
}

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl && supabasePublishableKey);
}

export function getSupabaseConfig() {
  return {
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
    configured: isSupabaseConfigured(),
    projectRef: extractProjectRef(supabaseUrl),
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
