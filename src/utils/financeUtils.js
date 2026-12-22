/**
 * Shared Finance formatting, constants, and calculation helpers
 * for Masjid / Organization funding and purchase expense tracking.
 */

export const FUND_SOURCE_TYPES = Object.freeze([
  { value: 'masjid', label: 'Masjid' },
  { value: 'organization', label: 'Organization' },
  { value: 'trust', label: 'Trust / Charity' },
  { value: 'individual', label: 'Individual Donor' },
  { value: 'other', label: 'Other' },
]);

export const PURCHASE_CATEGORIES = Object.freeze([
  { value: 'groceries', label: 'Groceries & Grains' },
  { value: 'vegetables_meat', label: 'Vegetables & Meat' },
  { value: 'packaging', label: 'Packaging & Water' },
  { value: 'gas_fuel', label: 'Gas & Fuel' },
  { value: 'transport', label: 'Rider / Transport' },
  { value: 'equipment', label: 'Kitchen Equipment' },
  { value: 'other', label: 'Other' },
]);

export const PAYMENT_METHODS = Object.freeze([
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
]);

const FUND_TYPE_LABEL_MAP = new Map(FUND_SOURCE_TYPES.map((t) => [t.value, t.label]));
const PURCHASE_CAT_LABEL_MAP = new Map(PURCHASE_CATEGORIES.map((c) => [c.value, c.label]));
const PAYMENT_METHOD_LABEL_MAP = new Map(PAYMENT_METHODS.map((m) => [m.value, m.label]));

export function getFundSourceTypeLabel(value) {
  return FUND_TYPE_LABEL_MAP.get(String(value || '').toLowerCase()) || 'Organization';
}

export function getPurchaseCategoryLabel(value) {
  return PURCHASE_CAT_LABEL_MAP.get(String(value || '').toLowerCase()) || 'Other';
}

export function getPaymentMethodLabel(value) {
  return PAYMENT_METHOD_LABEL_MAP.get(String(value || '').toLowerCase()) || 'Cash';
}

export function toMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

const INR_WHOLE_FMT = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const INR_DEC_FMT = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(value) {
  const num = toMoney(value);
  const abs = Math.abs(num);
  const hasPaise = Math.round((abs % 1) * 100) !== 0;
  const formatted = hasPaise ? INR_DEC_FMT.format(abs) : INR_WHOLE_FMT.format(abs);
  return num < 0 ? `-${formatted}` : formatted;
}

export function getTodayIstIsoDate() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function computeFinanceOverview(sources = [], contributions = [], purchases = []) {
  const receivedBySource = new Map();
  const countBySource = new Map();
  let totalReceived = 0;

  for (const c of contributions) {
    const amt = toMoney(c.amount);
    if (amt <= 0) continue;
    totalReceived += amt;
    receivedBySource.set(c.fund_source_id, toMoney((receivedBySource.get(c.fund_source_id) || 0) + amt));
    countBySource.set(c.fund_source_id, (countBySource.get(c.fund_source_id) || 0) + 1);
  }

  const usedBySource = new Map();
  let totalUsed = 0;
  for (const p of purchases) {
    const amt = toMoney(p.amount);
    if (amt <= 0) continue;
    totalUsed += amt;
    if (p.fund_source_id) {
      usedBySource.set(p.fund_source_id, toMoney((usedBySource.get(p.fund_source_id) || 0) + amt));
    }
  }

  let totalPromised = 0;
  const enrichedSources = sources
    .map((s) => {
      const promised = Math.max(0, toMoney(s.promised_amount));
      const received = toMoney(receivedBySource.get(s.id) || 0);
      const pending = Math.max(0, toMoney(promised - received));
      const usedLinked = toMoney(usedBySource.get(s.id) || 0);
      totalPromised += promised;
      return {
        ...s,
        promised_amount: promised,
        received_total: received,
        contribution_count: countBySource.get(s.id) || 0,
        pending_amount: pending,
        used_linked_total: usedLinked,
      };
    })
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));

  const sourceNameMap = new Map(enrichedSources.map((s) => [s.id, s.name]));

  const enrichedContributions = contributions
    .map((c) => ({
      ...c,
      amount: toMoney(c.amount),
      fund_source_name: c.fund_source_name || sourceNameMap.get(c.fund_source_id) || '',
    }))
    .sort((a, b) => {
      const dCmp = String(b.received_date || '').localeCompare(String(a.received_date || ''));
      if (dCmp !== 0) return dCmp;
      return Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);
    });

  const enrichedPurchases = purchases
    .map((p) => ({
      ...p,
      amount: toMoney(p.amount),
      fund_source_name: p.fund_source_id
        ? p.fund_source_name || sourceNameMap.get(p.fund_source_id) || ''
        : '',
    }))
    .sort((a, b) => {
      const dCmp = String(b.purchase_date || '').localeCompare(String(a.purchase_date || ''));
      if (dCmp !== 0) return dCmp;
      return Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);
    });

  totalPromised = toMoney(totalPromised);
  totalReceived = toMoney(totalReceived);
  totalUsed = toMoney(totalUsed);

  return {
    summary: {
      total_promised: totalPromised,
      total_received: totalReceived,
      total_pending_promise: Math.max(0, toMoney(totalPromised - totalReceived)),
      total_used: totalUsed,
      remaining_balance: toMoney(totalReceived - totalUsed),
    },
    sources: enrichedSources,
    contributions: enrichedContributions,
    purchases: enrichedPurchases,
  };
}
