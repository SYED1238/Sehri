// Supabase Edge Function: delete-account
// Deploy with: supabase functions deploy delete-account
// Deletes DB rows AND revokes sessions + removes the auth.users identity record.
// Security:
//  - admin_request purge strictly requires an active Master Admin appointment.
//  - Uses exact DB-authoritative email matching inside admin_complete_deletion_request()
//    (ZERO .ilike() wildcard matching).
//  - Handles users, rider_profiles, and non-approved admin_profiles.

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

  if (callerErr || !caller) {
    return jsonResponse(req, { error: 'Invalid, expired, or suspended session.' }, 401);
  }
  const callerBanned = Boolean(caller.banned_until && new Date(caller.banned_until) > new Date());
  if (callerBanned) {
    return jsonResponse(req, { error: 'Invalid, expired, or suspended session.' }, 401);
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
      return jsonResponse(req, { error: 'Verified email required.' }, 403);
    }

    const requestId = String(body.requestId).trim();
    if (!requestId) {
      return jsonResponse(req, { error: 'Valid request ID is required.' }, 400);
    }

    // Strict check against active Master Admin appointments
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
        target_id: requestId,
        action: 'unauthorized_deletion_purge_attempt',
        reason: 'Non-Master Admin attempted to execute admin_request account purge.',
      });
      return jsonResponse(req, { error: 'Master Admin authorization required.' }, 403);
    }

    const { data: reqRow, error: reqErr } = await adminClient
      .from('deletion_requests')
      .select('id,status')
      .eq('id', requestId)
      .maybeSingle();

    if (reqErr || !reqRow) {
      return jsonResponse(req, { error: 'Deletion request not found.' }, 404);
    }
    if (reqRow.status !== 'pending') {
      return jsonResponse(req, { error: 'Deletion request was already processed.' }, 409);
    }

    // Perform exact lower(trim(email)) matching, admin safety guards, dispatch release, and DB purge atomically
    const { data: rpcRes, error: rpcErr } = await callerClient.rpc(
      'admin_complete_deletion_request',
      { p_request_id: requestId }
    );
    if (rpcErr) {
      const code = String((rpcErr as { code?: string }).code ?? '');
      if (code === '42501') {
        return jsonResponse(req, { error: rpcErr.message }, 400);
      }
      console.error('admin_complete_deletion_request failed:', rpcErr.message);
      return jsonResponse(req, { error: 'Unable to complete account deletion right now.' }, 500);
    }

    const rawIds: unknown[] = Array.isArray(rpcRes?.target_auth_user_ids)
      ? rpcRes.target_auth_user_ids
      : rpcRes?.target_auth_user_id
        ? [rpcRes.target_auth_user_id]
        : [];
    const targetAuthIds = Array.from(
      new Set(rawIds.map((id) => String(id ?? '').trim()).filter(Boolean))
    );

    let authDeleted = false;
    const deletedAuthCount = { count: 0 };

    for (const authUid of targetAuthIds) {
      // Defense-in-depth: never delete an active Master Admin or approved Normal Admin auth identity
      const [{ data: masterByUid }, { data: activeAdminByUid }] = await Promise.all([
        adminClient
          .from('master_admin_appointments')
          .select('position')
          .eq('user_id', authUid)
          .maybeSingle(),
        adminClient
          .from('admin_profiles')
          .select('id')
          .eq('user_id', authUid)
          .eq('status', 'approved')
          .maybeSingle(),
      ]);
      if (masterByUid || activeAdminByUid) {
        continue;
      }

      try {
        await adminClient.auth.admin.signOut(authUid, 'global');
      } catch {
        // best-effort session revocation before deleting user
      }

      const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(authUid);
      if (delAuthErr) {
        console.error('auth.admin.deleteUser failed:', delAuthErr.message);
        return jsonResponse(
          req,
          { error: 'Database records purged, but removing the authentication account failed. Please retry cleanup.', db_result: rpcRes, auth_deleted: false },
          500
        );
      }
      deletedAuthCount.count += 1;
      authDeleted = true;
    }

    return jsonResponse(req, {
      ok: true,
      result: rpcRes,
      auth_deleted: authDeleted,
      auth_deleted_count: deletedAuthCount.count,
    });
  }

  // Self-service deletion: refuse deleting any active Master Admin appointment
  const { data: selfMaster } = await adminClient
    .from('master_admin_appointments')
    .select('position, is_primary')
    .eq('user_id', caller.id)
    .maybeSingle();

  if (selfMaster) {
    return jsonResponse(
      req,
      {
        error: selfMaster.is_primary
          ? 'The Primary Master Admin owner account cannot be deleted through self-service.'
          : 'Active Master Admin accounts cannot be deleted through self-service. Ask the Primary Master Admin to remove your appointment first.',
      },
      403
    );
  }

  // Self-service deletion: purge DB records first, then remove auth.users identity (unless holding active normal admin)
  const { data: dbRes, error: dbErr } = await callerClient.rpc('delete_my_account');
  if (dbErr) {
    const code = String((dbErr as { code?: string }).code ?? '');
    if (code === '42501' || code === '28000') {
      return jsonResponse(req, { error: dbErr.message }, code === '28000' ? 401 : 403);
    }
    console.error('delete_my_account failed:', dbErr.message);
    return jsonResponse(req, { error: 'Unable to delete account right now.' }, 500);
  }

  if (dbRes?.has_active_admin === true) {
    return jsonResponse(req, {
      ok: true,
      deleted_user_id: dbRes?.deleted_user_id ?? null,
      deleted_rider_id: dbRes?.deleted_rider_id ?? null,
      auth_deleted: false,
      retained_for_active_admin: true,
    });
  }

  try {
    await adminClient.auth.admin.signOut(caller.id, 'global');
  } catch {
    // best-effort session revocation before removing auth record
  }

  const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(caller.id);
  if (deleteAuthErr) {
    console.error('self auth.admin.deleteUser failed:', deleteAuthErr.message);
    return jsonResponse(
      req,
      {
        error: 'Profile data deleted, but removing your authentication login failed. Please contact support.',
        auth_deleted: false,
      },
      500
    );
  }

  return jsonResponse(req, {
    ok: true,
    deleted_user_id: dbRes?.deleted_user_id ?? null,
    deleted_rider_id: dbRes?.deleted_rider_id ?? null,
    auth_deleted: true,
  });
});
