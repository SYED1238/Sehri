// Supabase Edge Function: delete-account
// Deploy with: supabase functions deploy delete-account
// Deletes DB rows AND revokes sessions + removes the auth.users identity record.
// Security: admin_request purge strictly requires an active Master Admin appointment.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Function environment is not configured.' }, 500);
  }
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing Authorization bearer token.' }, 401);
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

  if (callerErr || !caller) {
    return jsonResponse({ error: 'Invalid, expired, or suspended session.' }, 401);
  }
  const callerBanned = Boolean(caller.banned_until && new Date(caller.banned_until) > new Date());
  if (callerBanned) {
    return jsonResponse({ error: 'Invalid, expired, or suspended session.' }, 401);
  }

  let body: { mode?: string; requestId?: string } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  // Master Admin-triggered purge of a pending deletion request
  if (body.mode === 'admin_request' && body.requestId) {
    if (!caller.email_confirmed_at) {
      return jsonResponse({ error: 'Verified email required.' }, 403);
    }

    // Strict check against active Master Admin appointments (NOT flat legacy allowlist)
    const { data: masterRow } = await adminClient
      .from('master_admin_appointments')
      .select('position, is_primary, email')
      .eq('user_id', caller.id)
      .eq('status', 'active')
      .maybeSingle();

    if (!masterRow) {
      await adminClient.from('admin_audit_logs').insert({
        actor_user_id: caller.id,
        actor_email: String(caller.email ?? '').trim().toLowerCase(),
        actor_role: 'normal_admin',
        target_type: 'security',
        target_id: body.requestId,
        action: 'unauthorized_deletion_purge_attempt',
        reason: 'Non-Master Admin attempted to execute admin_request account purge.',
      });
      return jsonResponse({ error: 'Master Admin authorization required.' }, 403);
    }

    const { data: reqRow, error: reqErr } = await adminClient
      .from('deletion_requests')
      .select('id,email,status')
      .eq('id', body.requestId)
      .maybeSingle();

    if (reqErr || !reqRow) {
      return jsonResponse({ error: 'Deletion request not found.' }, 404);
    }
    if (reqRow.status !== 'pending') {
      return jsonResponse({ error: 'Deletion request was already processed.' }, 409);
    }

    const targetEmail = String(reqRow.email ?? '').trim().toLowerCase();

    const [{ data: masterTarget }, { data: activeAdminTarget }] = await Promise.all([
      adminClient
        .from('master_admin_appointments')
        .select('position')
        .ilike('email', targetEmail)
        .maybeSingle(),
      adminClient
        .from('admin_profiles')
        .select('id')
        .ilike('email', targetEmail)
        .eq('status', 'approved')
        .maybeSingle(),
    ]);

    if (masterTarget || activeAdminTarget) {
      return jsonResponse(
        { error: 'Cannot purge an active admin email. Remove or revoke admin access first.' },
        400
      );
    }

    const { data: userRow } = await adminClient
      .from('users')
      .select('id,auth_user_id')
      .ilike('email', targetEmail)
      .maybeSingle();

    const { data: rpcRes, error: rpcErr } = await callerClient.rpc(
      'admin_complete_deletion_request',
      { p_request_id: body.requestId }
    );
    if (rpcErr) {
      return jsonResponse({ error: rpcErr.message }, 500);
    }

    let authDeleted = false;
    if (userRow?.auth_user_id) {
      const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(userRow.auth_user_id);
      if (delAuthErr) {
        return jsonResponse({ error: delAuthErr.message, db_result: rpcRes }, 500);
      }
      authDeleted = true;
    }

    return jsonResponse({ ok: true, result: rpcRes, auth_deleted: authDeleted });
  }

  // Self-service deletion: refuse deleting Primary Master Admin without explicit transfer/owner action
  const { data: selfMaster } = await adminClient
    .from('master_admin_appointments')
    .select('position, is_primary')
    .eq('user_id', caller.id)
    .maybeSingle();

  if (selfMaster?.is_primary) {
    return jsonResponse(
      { error: 'The Primary Master Admin owner account cannot be deleted through self-service.' },
      403
    );
  }

  // Self-service deletion: purge DB records first, then remove auth.users identity
  const { data: dbRes, error: dbErr } = await callerClient.rpc('delete_my_account');
  if (dbErr) {
    return jsonResponse({ error: dbErr.message }, 500);
  }

  const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(caller.id);
  if (deleteAuthErr) {
    return jsonResponse({ error: deleteAuthErr.message }, 500);
  }

  return jsonResponse({
    ok: true,
    deleted_user_id: dbRes?.deleted_user_id ?? null,
    auth_deleted: true,
  });
});
