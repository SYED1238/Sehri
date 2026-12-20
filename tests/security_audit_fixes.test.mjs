import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { getTimeUntilCutoff, isPastDailyCutoff } from '../src/utils/dateUtils.js';

const ROOT = resolve(process.cwd());
const read = (relPath) => readFileSync(resolve(ROOT, relPath), 'utf8');

test('isPastDailyCutoff uses Asia/Kolkata (IST) instead of device local time', () => {
  // 2026-12-20T15:29:00Z === 20:59 IST (1 minute before 21:00 cutoff)
  assert.equal(isPastDailyCutoff('21:00', new Date('2026-12-20T15:29:00Z')), false);
  // 2026-12-20T15:30:00Z === 21:00 IST (at 21:00 cutoff)
  assert.equal(isPastDailyCutoff('21:00', new Date('2026-12-20T15:30:00Z')), true);
  // 2026-12-20T18:45:00Z === 00:15 IST next day (after midnight, before 21:00 IST)
  assert.equal(isPastDailyCutoff('21:00', new Date('2026-12-20T18:45:00Z')), false);
});

test('getTimeUntilCutoff computes remaining minutes in Asia/Kolkata (IST)', () => {
  const before = getTimeUntilCutoff('21:00', new Date('2026-12-20T15:29:00Z'));
  assert.equal(before.locked, false);
  assert.equal(before.totalMinutes, 1);
  assert.equal(before.label, 'Locks in 1m');

  const twoHoursBefore = getTimeUntilCutoff('21:00', new Date('2026-12-20T13:30:00Z'));
  assert.equal(twoHoursBefore.locked, false);
  assert.equal(twoHoursBefore.totalMinutes, 120);
  assert.equal(twoHoursBefore.label, 'Locks in 2h 0m');

  const atCutoff = getTimeUntilCutoff('21:00', new Date('2026-12-20T15:30:00Z'));
  assert.equal(atCutoff.locked, true);
  assert.equal(atCutoff.totalMinutes, 0);
  assert.equal(atCutoff.label, 'Locked after 9:00 PM');
});

test('database hardening migration enforces least-privilege grants, avatar allowlist, ban checks, and cycle scoping', () => {
  const sql = read('supabase/migrations/202612200001_security_and_bug_hardening.sql');

  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER/i);
  assert.match(sql, /REVOKE SELECT ON public\.hostels FROM anon/i);
  assert.match(sql, /\\\.googleusercontent\\\.com/);
  assert.match(sql, /\\\.supabase\\\.co\/storage\/v1\/object\/public\//);
  assert.match(sql, /AND cycle_date = v_cycle_date/);
  assert.match(sql, /position\('%' in v_email\) > 0/i);
  assert.match(sql, /target_auth_user_ids/);
  assert.match(sql, /private\.is_account_banned\(v_uid\)/);
  assert.match(sql, /private\.has_google_identity\(v_uid\)/);
});

test('Edge Functions avoid wildcard ilike, wildcard CORS, raw 500 errors, and revoke sessions globally', () => {
  for (const rel of [
    'supabase/functions/delete-account/index.ts',
    'supabase/functions/admin-account-control/index.ts',
  ]) {
    const src = read(rel);
    const codeOnly = src.replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(codeOnly, /\.ilike\s*\(/i, `${rel} must not use .ilike()`);
    assert.doesNotMatch(
      src,
      /'Access-Control-Allow-Origin'\s*:\s*'\*'/,
      `${rel} must not return wildcard CORS`
    );
    assert.match(src, /ALLOWED_ORIGINS/, `${rel} must enforce ALLOWED_ORIGINS`);
    assert.match(src, /Vary['"]?\s*:\s*'Origin'/, `${rel} must send Vary: Origin`);
    assert.match(src, /signOut\([^)]*'global'\)/, `${rel} must revoke sessions globally`);
    assert.doesNotMatch(
      src,
      /error:\s*(delAuthErr|deleteAuthErr|banErr|unbanErr)\.message/,
      `${rel} must not expose raw auth backend error messages`
    );
    assert.doesNotMatch(
      src,
      /error:\s*(rpcErr|dbErr)\.message\s*\}\s*,\s*500/,
      `${rel} must not expose raw RPC error messages on 500 responses`
    );
  }
});

test('frontend hardening checks cover OAuth cleanup, strict 404 fallback, avatar validation, and TWA backup', () => {
  const authService = read('src/services/authService.js');
  for (const param of ['id_token', 'token_hash', 'token', 'type']) {
    assert.match(authService, new RegExp(`'${param}'`), `cleanOAuthQueryParams should strip ${param}`);
  }
  assert.doesNotMatch(
    authService,
    /notDeployed\s*=[^;]*failed to send/i,
    'deleteMyAccount must not silently fall back on network errors'
  );

  const dataService = read('src/services/dataService.js');
  assert.doesNotMatch(
    dataService,
    /notReachable\s*=[^;]*failed to send/i,
    'approveAndPurgeDeletionRequest must not silently fall back on network errors'
  );

  const deletePage = read('src/pages/DeleteAccountPage.jsx');
  assert.doesNotMatch(deletePage, /zero personal information is retained/i);
  assert.match(deletePage, /submittedRequest\.id\s*\?/);

  const riderPortal = read('src/portals/RiderPortal.jsx');
  assert.match(riderPortal, /googleusercontent\\\.com/);
  assert.match(riderPortal, /\/storage\/v1\/object\/public\//);

  const recipientPortal = read('src/portals/RecipientPortal.jsx');
  assert.match(recipientPortal, /RiderChipAvatar/);
  assert.match(recipientPortal, /Marked OFF \(0 meals requested\)/);
  assert.match(recipientPortal, /assignedRider\.mobile_number\s*\?/);

  const signInModal = read('src/portals/recipient/GoogleSignInModal.jsx');
  assert.match(signInModal, /showDevFallback/);
  assert.match(signInModal, /isSupabaseConfigured/);

  const adminPortal = read('src/portals/AdminPortal.jsx');
  assert.match(adminPortal, /res\?\.authControl\?\.ok === false/);
  assert.match(adminPortal, /released_dispatches_count/);

  const dashboardTab = read('src/portals/admin/AdminDashboardTab.jsx');
  assert.match(dashboardTab, /draggingRef/);

  const manifest = read('android-twa/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:allowBackup="false"/);
});
