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

const SUPABASE_REQUEST_TIMEOUT_MS = 15_000;

function fetchWithTimeout(input, init = {}) {
  if (typeof fetch !== 'function') {
    return Promise.reject(new Error('Fetch API is unavailable in this environment.'));
  }
  if (typeof AbortController === 'undefined') {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const callerSignal = init?.signal || null;
  const abortFromCaller = () => {
    controller.abort(callerSignal?.reason);
  };
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', abortFromCaller, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new Error('Request timed out. Please check your internet connection.'));
  }, SUPABASE_REQUEST_TIMEOUT_MS);

  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', abortFromCaller);
    }
  });
}

export const supabase = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabasePublishableKey, {
      global: {
        fetch: fetchWithTimeout,
      },
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;
