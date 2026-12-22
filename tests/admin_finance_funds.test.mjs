import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    get length() {
      return store.size;
    },
  };
}

const memLocalStorage = createMemoryStorage();
const memSessionStorage = createMemoryStorage();

globalThis.window = {
  localStorage: memLocalStorage,
  sessionStorage: memSessionStorage,
  dispatchEvent() {
    return true;
  },
  addEventListener() {},
  removeEventListener() {},
  CustomEvent: class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  },
};
globalThis.localStorage = memLocalStorage;
globalThis.sessionStorage = memSessionStorage;
globalThis.CustomEvent = globalThis.window.CustomEvent;

const perms = await import('../src/utils/adminPermissions.js');
const financeUtils = await import('../src/utils/financeUtils.js');
const dataService = await import('../src/services/dataService.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const migrationPath = path.join(
  repoRoot,
  'supabase',
  'migrations',
  '202612220002_admin_finance_funds.sql'
);

const PRIMARY_EMAIL = 'admin@markaz.org';
const VIEWER_ADMIN_EMAIL = 'fin.viewer@example.com';
const MANAGER_ADMIN_EMAIL = 'fin.manager@example.com';

beforeEach(async () => {
  memLocalStorage.clear();
  memSessionStorage.clear();
  await dataService.resetDemoData();
});

describe('Admin Finance — funds, installments, purchases, remaining balance & permissions', () => {
  test('tracks promised vs received, installments, purchases, and remaining balance accurately', async () => {
    const masjid = await dataService.saveFinanceFundSource(
      {
        name: 'Jamia Masjid Committee',
        source_type: 'masjid',
        promised_amount: 100000,
        contact_person: 'Haji Kareem',
        contact_phone: '+91 98450 12345',
        initial_received_amount: 40000,
        initial_received_method: 'cash',
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );
    assert.equal(masjid.ok, true);
    assert.ok(masjid.initial_contribution);

    const org = await dataService.saveFinanceFundSource(
      {
        name: 'Al-Khair Foundation',
        source_type: 'organization',
        promised_amount: 50000,
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );

    // Record second payment from Masjid & partial from Org
    await dataService.addFinanceContribution(
      {
        fund_source_id: masjid.source.id,
        amount: 25000,
        payment_method: 'upi',
        reference_note: 'UPI-9911',
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );
    const orgPay = await dataService.addFinanceContribution(
      {
        fund_source_id: org.source.id,
        amount: 20000,
        payment_method: 'bank_transfer',
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );

    // Log 2 purchases (one linked to Masjid, one General Pool)
    const p1 = await dataService.saveFinancePurchase(
      {
        title: 'Basmati Rice 200kg',
        category: 'groceries',
        amount: 18500.5,
        vendor: 'Wholesale Mart',
        fund_source_id: masjid.source.id,
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );
    await dataService.saveFinancePurchase(
      {
        title: 'Packing Boxes',
        category: 'packaging',
        amount: 6499.5,
        vendor: 'City Pack',
        fund_source_id: null,
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );

    let ov = dataService.getFinanceOverview();
    assert.equal(ov.summary.total_promised, 150000);
    assert.equal(ov.summary.total_received, 85000);
    assert.equal(ov.summary.total_pending_promise, 65000);
    assert.equal(ov.summary.total_used, 25000);
    assert.equal(ov.summary.remaining_balance, 60000);

    const masjidRow = ov.sources.find((s) => s.id === masjid.source.id);
    assert.equal(masjidRow.received_total, 65000);
    assert.equal(masjidRow.pending_amount, 35000);
    assert.equal(masjidRow.used_linked_total, 18500.5);
    assert.equal(masjidRow.contribution_count, 2);

    // Delete org payment -> received drops by 20,000
    await dataService.deleteFinanceContribution(orgPay.contribution.id, {
      _localActorEmail: PRIMARY_EMAIL,
    });
    ov = dataService.getFinanceOverview();
    assert.equal(ov.summary.total_received, 65000);
    assert.equal(ov.summary.remaining_balance, 40000);

    // Delete Masjid -> cascades its contributions, keeps purchase as General Pool
    await dataService.deleteFinanceFundSource(masjid.source.id, {
      _localActorEmail: PRIMARY_EMAIL,
    });
    ov = dataService.getFinanceOverview();
    assert.equal(ov.summary.total_promised, 50000);
    assert.equal(ov.summary.total_received, 0);
    assert.equal(ov.summary.total_used, 25000);
    assert.equal(ov.summary.remaining_balance, -25000);
    assert.equal(ov.purchases.find((p) => p.id === p1.purchase.id)?.fund_source_id, null);

    // Delete purchase -> remaining recovers
    await dataService.deleteFinancePurchase(p1.purchase.id, {
      _localActorEmail: PRIMARY_EMAIL,
    });
    ov = dataService.getFinanceOverview();
    assert.equal(ov.summary.total_used, 6499.5);
    assert.equal(ov.summary.remaining_balance, -6499.5);
  });

  test('enforces finance:manage permission strictly', async () => {
    const reqViewer = await dataService.submitAdminRegistration({
      full_name: 'Finance Viewer',
      _localEmail: VIEWER_ADMIN_EMAIL,
    });
    await dataService.approveNormalAdmin(
      reqViewer.id,
      {
        ...perms.createEmptyPermissionsMap(),
        finance: { can_view: true, can_manage: false, can_approve: false },
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );

    const reqMgr = await dataService.submitAdminRegistration({
      full_name: 'Finance Treasurer',
      _localEmail: MANAGER_ADMIN_EMAIL,
    });
    await dataService.approveNormalAdmin(
      reqMgr.id,
      {
        ...perms.createEmptyPermissionsMap(),
        finance: { can_view: true, can_manage: true, can_approve: false },
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );

    const viewerState = dataService.getAdminAccessState(VIEWER_ADMIN_EMAIL);
    assert.equal(perms.hasAdminPermission(viewerState, 'finance', 'view'), true);
    assert.equal(perms.hasAdminPermission(viewerState, 'finance', 'manage'), false);
    assert.ok(perms.getVisibleAdminNavIds(viewerState).includes('finance'));

    await assert.rejects(
      () =>
        dataService.saveFinanceFundSource(
          { name: 'Blocked Masjid', source_type: 'masjid', promised_amount: 10000 },
          { _localActorEmail: VIEWER_ADMIN_EMAIL }
        ),
      /Permission denied/
    );

    const allowed = await dataService.saveFinanceFundSource(
      { name: 'Treasurer Masjid', source_type: 'masjid', promised_amount: 10000 },
      { _localActorEmail: MANAGER_ADMIN_EMAIL }
    );
    assert.equal(allowed.ok, true);
  });

  test('formats INR currency cleanly', () => {
    assert.equal(financeUtils.formatINR(125000), '₹1,25,000');
    assert.equal(financeUtils.formatINR(500.5), '₹500.50');
    assert.equal(financeUtils.formatINR(-2500), '-₹2,500');
  });
});

describe('SQL migration static security audit (202612220002)', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  test('enables RLS, forbids permissive policies, sets safe search_path & revokes anon', () => {
    for (const tbl of ['finance_fund_sources', 'finance_contributions', 'finance_purchases']) {
      assert.match(sql, new RegExp(`ALTER\\s+TABLE\\s+public\\.${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i'));
    }
    assert.doesNotMatch(sql, /USING\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(sql, /WITH\s+CHECK\s*\(\s*true\s*\)/i);
    const searchPaths = sql.match(/SET\s+search_path\s*=\s*[^;\n]+/gi) || [];
    assert.ok(searchPaths.length >= 7);
    for (const sp of searchPaths) {
      assert.match(sp, /pg_temp/i);
    }
    for (const rpc of [
      'admin_get_finance_overview',
      'admin_save_finance_fund_source',
      'admin_delete_finance_fund_source',
      'admin_add_finance_contribution',
      'admin_delete_finance_contribution',
      'admin_save_finance_purchase',
      'admin_delete_finance_purchase',
    ]) {
      assert.match(sql, new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${rpc}\\([^)]*\\)\\s+FROM\\s+PUBLIC,\\s*anon`, 'i'));
    }
  });
});
