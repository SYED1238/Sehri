// Supabase Edge Function: admin-account-control
// Server-side Supabase Auth ban/unban & global session revocation for Master Admin revocation actions.
// Never exposes SUPABASE_SERVICE_ROLE_KEY to the browser.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = new Set([
  'https://sehri.foodbliz.in',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
]);

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  } else if (!origin) {
    headers['Access-Control-Allow-Origin'] = 'https://sehri.foodbliz.in';
  }
  return headers;
}

function jsonResponse(req: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(req, { error: 'Function environment is not configured.' }, 500);
  }
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(req, { error: 'Missing Authorization bearer token.' }, 401);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const {
    data: { user: caller },
    error: callerErr,
  } = await callerClient.auth.getUser();

  if (callerErr || !caller || !caller.email_confirmed_at) {
    return jsonResponse(req, { error: 'Invalid, unverified, or suspended session.' }, 401);
  }
  const callerBanned = Boolean(caller.banned_until && new Date(caller.banned_until) > new Date());
  if (callerBanned) {
    return jsonResponse(req, { error: 'Invalid, unverified, or suspended session.' }, 401);
  }

  let body: {
    action?: 'revoke_auth' | 'reinstate_auth';
    targetType?: 'normal_admin' | 'rider' | 'student';
    targetId?: string;
  } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const action = body.action;
  const targetType = body.targetType;
  const targetId = String(body.targetId ?? '').trim();

  if (!action || !['revoke_auth', 'reinstate_auth'].includes(action)) {
    return jsonResponse(req, { error: 'Unsupported action.' }, 400);
  }
  if (!targetType || !['normal_admin', 'rider', 'student'].includes(targetType) || !targetId) {
    return jsonResponse(req, { error: 'Target type and target ID are required.' }, 400);
  }

  // Strictly verify caller holds an active Master Admin appointment
  const { data: masterRow } = await adminClient
    .from('master_admin_appointments')
    .select('position, is_primary, email')
    .eq('user_id', caller.id)
    .eq('status', 'active')
    .maybeSingle();

  const callerEmail = String(caller.email ?? '').trim().toLowerCase();

  if (!masterRow) {
    await adminClient.from('admin_audit_logs').insert({
      actor_user_id: caller.id,
      actor_email: callerEmail,
      actor_role: 'normal_admin',
      target_type: 'security',
      target_id: targetId,
      action: 'unauthorized_auth_control_attempt',
      reason: `Non-Master Admin attempted ${action} on ${targetType}:${targetId}.`,
    });
    return jsonResponse(req, { error: 'Master Admin authorization required.' }, 403);
  }

  const actorRole = masterRow.is_primary ? 'primary_master_admin' : 'master_admin';

  // Authoritatively look up target row in DB (never trust client-supplied auth user ID)
  let targetAuthUserId: string | null = null;
  let targetEmail = '';
  let targetStatus = '';

  if (targetType === 'normal_admin') {
    const { data } = await adminClient
      .from('admin_profiles')
      .select('id, user_id, email, status')
      .eq('id', targetId)
      .maybeSingle();
    targetAuthUserId = data?.user_id ?? null;
    targetEmail = String(data?.email ?? '').toLowerCase();
    targetStatus = String(data?.status ?? '');
  } else if (targetType === 'rider') {
    const { data } = await adminClient
      .from('rider_profiles')
      .select('id, user_id, email, status')
      .eq('id', targetId)
      .maybeSingle();
    targetAuthUserId = data?.user_id ?? null;
    targetEmail = String(data?.email ?? '').toLowerCase();
    targetStatus = String(data?.status ?? '');
  } else {
    const { data } = await adminClient
      .from('users')
      .select('id, auth_user_id, email, status')
      .eq('id', targetId)
      .maybeSingle();
    targetAuthUserId = data?.auth_user_id ?? null;
    targetEmail = String(data?.email ?? '').toLowerCase();
    targetStatus = String(data?.status ?? '');
  }

  if (!targetAuthUserId) {
    return jsonResponse(req, {
      ok: true,
      auth_updated: false,
      reason: 'Target has no linked Supabase Auth user ID.',
    });
  }

  // Never ban an active Master Admin account
  const { data: targetMaster } = await adminClient
    .from('master_admin_appointments')
    .select('position, is_primary')
    .eq('user_id', targetAuthUserId)
    .maybeSingle();

  if (targetMaster) {
    return jsonResponse(req, {
      ok: true,
      auth_updated: false,
      reason: 'Target holds an active Master Admin position; auth session preserved.',
    });
  }

  if (action === 'revoke_auth') {
    if (targetStatus !== 'revoked' && targetStatus !== 'suspended') {
      return jsonResponse(req, { error: 'Target account must be revoked in DB before auth ban.' }, 409);
    }

    // Check whether target holds another active approved role so we don't break unrelated roles
    const [{ data: otherAdmin }, { data: otherRider }, { data: otherStudent }] = await Promise.all([
      targetType !== 'normal_admin'
        ? adminClient
            .from('admin_profiles')
            .select('id')
            .eq('user_id', targetAuthUserId)
            .eq('status', 'approved')
            .maybeSingle()
        : Promise.resolve({ data: null }),
      targetType !== 'rider'
        ? adminClient
            .from('rider_profiles')
            .select('id')
            .eq('user_id', targetAuthUserId)
            .eq('status', 'approved')
            .maybeSingle()
        : Promise.resolve({ data: null }),
      targetType !== 'student'
        ? adminClient
            .from('users')
            .select('id')
            .eq('auth_user_id', targetAuthUserId)
            .eq('status', 'approved')
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (otherAdmin || otherRider || otherStudent) {
      return jsonResponse(req, {
        ok: true,
        auth_updated: false,
        has_other_active_role: true,
        reason: 'Target holds another active approved role; only the revoked role was blocked at DB/RLS level.',
      });
    }

    const { error: banErr } = await adminClient.auth.admin.updateUserById(targetAuthUserId, {
      ban_duration: '876600h', // ~100 years until explicitly reinstated
    });
    if (banErr) {
      console.error('auth ban failed:', banErr.message);
      await adminClient.from('admin_audit_logs').insert({
        actor_user_id: caller.id,
        actor_email: callerEmail,
        actor_role: actorRole,
        target_type: 'auth_session',
        target_id: targetId,
        target_user_id: targetAuthUserId,
        target_email: targetEmail,
        action: 'auth_revocation_failed',
        reason: banErr.message.slice(0, 500),
      });
      return jsonResponse(req, { error: 'Failed to ban authentication account.' }, 500);
    }

    let sessionsRevoked = false;
    try {
      const { error: signOutErr } = await adminClient.auth.admin.signOut(targetAuthUserId, 'global');
      if (signOutErr) {
        console.error('global signOut warning:', signOutErr.message);
      } else {
        sessionsRevoked = true;
      }
    } catch (e) {
      console.error('global signOut threw:', e);
    }

    await adminClient.from('admin_audit_logs').insert({
      actor_user_id: caller.id,
      actor_email: callerEmail,
      actor_role: actorRole,
      target_type: 'auth_session',
      target_id: targetId,
      target_user_id: targetAuthUserId,
      target_email: targetEmail,
      action: 'auth_session_banned',
      new_state: { banned: true, sessions_revoked: sessionsRevoked, target_type: targetType },
      reason: 'Supabase Auth account banned after Master Admin revocation.',
    });

    return jsonResponse(req, { ok: true, auth_updated: true, banned: true, sessions_revoked: sessionsRevoked });
  }

  // Reinstate auth (unban)
  if (targetStatus !== 'approved') {
    return jsonResponse(req, { error: 'Target account must be reinstated in DB first.' }, 409);
  }

  const { error: unbanErr } = await adminClient.auth.admin.updateUserById(targetAuthUserId, {
    ban_duration: 'none',
  });
  if (unbanErr) {
    console.error('auth unban failed:', unbanErr.message);
    return jsonResponse(req, { error: 'Failed to reinstate authentication account.' }, 500);
  }

  await adminClient.from('admin_audit_logs').insert({
    actor_user_id: caller.id,
    actor_email: callerEmail,
    actor_role: actorRole,
    target_type: 'auth_session',
    target_id: targetId,
    target_user_id: targetAuthUserId,
    target_email: targetEmail,
    action: 'auth_session_reinstated',
    new_state: { banned: false, target_type: targetType },
    reason: 'Supabase Auth account unbanned after Master Admin reinstatement.',
  });

  return jsonResponse(req, { ok: true, auth_updated: true, banned: false });
});
