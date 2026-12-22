import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Edit3,
  IndianRupee,
  Landmark,
  Phone,
  Plus,
  Receipt,
  ScrollText,
  Search,
  ShoppingCart,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { GlassModal } from '../../components/GlassUI';
import {
  formatINR,
  FUND_SOURCE_TYPES,
  getFundSourceTypeLabel,
  getPaymentMethodLabel,
  getPurchaseCategoryLabel,
  getTodayIstIsoDate,
  PAYMENT_METHODS,
  PURCHASE_CATEGORIES,
  toMoney,
} from '../../utils/financeUtils';

const EMPTY_SOURCE_FORM = {
  id: null,
  name: '',
  source_type: 'masjid',
  promised_amount: '',
  contact_person: '',
  contact_phone: '',
  notes: '',
  initial_received_amount: '',
  initial_received_method: 'cash',
  initial_received_date: '',
};

const EMPTY_PAYMENT_FORM = {
  fund_source_id: '',
  fund_source_name: '',
  amount: '',
  received_date: '',
  payment_method: 'cash',
  reference_note: '',
  notes: '',
};

const EMPTY_PURCHASE_FORM = {
  id: null,
  title: '',
  category: 'groceries',
  amount: '',
  vendor: '',
  purchase_date: '',
  payment_method: 'cash',
  fund_source_id: '',
  notes: '',
};

function clampPct(part, whole) {
  if (!whole || whole <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
}

function formatShortDate(iso) {
  const s = String(iso || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function AdminFinanceTab({
  overview,
  canManage = true,
  requestedSection = 'funds',
  onSectionChange,
  onSaveFundSource,
  onDeleteFundSource,
  onAddContribution,
  onDeleteContribution,
  onSavePurchase,
  onDeletePurchase,
}) {
  const summary = overview?.summary || {
    total_promised: 0,
    total_received: 0,
    total_pending_promise: 0,
    total_used: 0,
    remaining_balance: 0,
  };
  const sources = overview?.sources || [];
  const contributions = overview?.contributions || [];
  const purchases = overview?.purchases || [];

  const [section, setSectionState] = useState(
    ['funds', 'purchases', 'ledger'].includes(requestedSection) ? requestedSection : 'funds'
  );
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceTypeFilter, setSourceTypeFilter] = useState('all');
  const [expandedSourceIds, setExpandedSourceIds] = useState(() => new Set());
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchaseCategoryFilter, setPurchaseCategoryFilter] = useState('all');

  // Modals
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [sourceForm, setSourceForm] = useState(EMPTY_SOURCE_FORM);
  const [sourceBusy, setSourceBusy] = useState(false);

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState(EMPTY_PAYMENT_FORM);
  const [paymentBusy, setPaymentBusy] = useState(false);

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchaseForm, setPurchaseForm] = useState(EMPTY_PURCHASE_FORM);
  const [purchaseBusy, setPurchaseBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'source'|'contribution'|'purchase', id, label, extra }
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (['funds', 'purchases', 'ledger'].includes(requestedSection)) {
      setSectionState(requestedSection);
    }
  }, [requestedSection]);

  const setSection = (next) => {
    setSectionState(next);
    onSectionChange?.(next);
  };

  const toggleExpanded = (id) => {
    setExpandedSourceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const contributionsBySource = useMemo(() => {
    const map = new Map();
    for (const c of contributions) {
      if (!map.has(c.fund_source_id)) map.set(c.fund_source_id, []);
      map.get(c.fund_source_id).push(c);
    }
    return map;
  }, [contributions]);

  const filteredSources = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    return sources.filter((s) => {
      if (sourceTypeFilter !== 'all' && s.source_type !== sourceTypeFilter) return false;
      if (!q) return true;
      return (
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.contact_person || '').toLowerCase().includes(q) ||
        String(s.contact_phone || '').toLowerCase().includes(q) ||
        String(s.notes || '').toLowerCase().includes(q)
      );
    });
  }, [sources, sourceSearch, sourceTypeFilter]);

  const filteredPurchases = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase();
    return purchases.filter((p) => {
      if (purchaseCategoryFilter !== 'all' && p.category !== purchaseCategoryFilter) return false;
      if (!q) return true;
      return (
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.vendor || '').toLowerCase().includes(q) ||
        String(p.fund_source_name || '').toLowerCase().includes(q) ||
        String(p.notes || '').toLowerCase().includes(q)
      );
    });
  }, [purchases, purchaseSearch, purchaseCategoryFilter]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map();
    for (const p of purchases) {
      totals.set(p.category, toMoney((totals.get(p.category) || 0) + toMoney(p.amount)));
    }
    return Array.from(totals.entries())
      .map(([category, total]) => ({ category, label: getPurchaseCategoryLabel(category), total }))
      .sort((a, b) => b.total - a.total);
  }, [purchases]);

  const ledgerEntries = useMemo(() => {
    const items = [
      ...contributions.map((c) => ({
        id: `in-${c.id}`,
        kind: 'in',
        date: c.received_date || '',
        createdAt: c.created_at || '',
        title: c.fund_source_name || 'Fund Received',
        subtitle: [getPaymentMethodLabel(c.payment_method), c.reference_note, c.notes]
          .filter(Boolean)
          .join(' • '),
        amount: toMoney(c.amount),
      })),
      ...purchases.map((p) => ({
        id: `out-${p.id}`,
        kind: 'out',
        date: p.purchase_date || '',
        createdAt: p.created_at || '',
        title: p.title,
        subtitle: [
          getPurchaseCategoryLabel(p.category),
          p.vendor,
          p.fund_source_name ? `From ${p.fund_source_name}` : 'General Pool',
          getPaymentMethodLabel(p.payment_method),
        ]
          .filter(Boolean)
          .join(' • '),
        amount: toMoney(p.amount),
      })),
    ];

    // Sort oldest -> newest to compute accurate running balance, then reverse for display
    items.sort((a, b) => {
      const dCmp = a.date.localeCompare(b.date);
      if (dCmp !== 0) return dCmp;
      return Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0);
    });
    let running = 0;
    const withBalance = items.map((item) => {
      running = toMoney(running + (item.kind === 'in' ? item.amount : -item.amount));
      return { ...item, runningBalance: running };
    });
    return withBalance.reverse();
  }, [contributions, purchases]);

  const receivedPct = clampPct(summary.total_received, summary.total_promised);
  const usedPct = clampPct(summary.total_used, summary.total_received);
  const isOverBudget = toMoney(summary.remaining_balance) < 0;

  const openAddSourceModal = () => {
    setSourceForm({
      ...EMPTY_SOURCE_FORM,
      initial_received_date: getTodayIstIsoDate(),
    });
    setSourceModalOpen(true);
  };

  const openEditSourceModal = (source) => {
    setSourceForm({
      id: source.id,
      name: source.name || '',
      source_type: source.source_type || 'masjid',
      promised_amount: String(source.promised_amount ?? ''),
      contact_person: source.contact_person || '',
      contact_phone: source.contact_phone || '',
      notes: source.notes || '',
      initial_received_amount: '',
      initial_received_method: 'cash',
      initial_received_date: getTodayIstIsoDate(),
    });
    setSourceModalOpen(true);
  };

  const handleSaveSource = async (e) => {
    e.preventDefault();
    if (sourceBusy) return;
    setSourceBusy(true);
    try {
      const ok = await onSaveFundSource?.({
        id: sourceForm.id,
        name: sourceForm.name,
        source_type: sourceForm.source_type,
        promised_amount: Number(sourceForm.promised_amount) || 0,
        contact_person: sourceForm.contact_person,
        contact_phone: sourceForm.contact_phone,
        notes: sourceForm.notes,
        initial_received_amount: sourceForm.id ? 0 : Number(sourceForm.initial_received_amount) || 0,
        initial_received_method: sourceForm.initial_received_method,
        initial_received_date: sourceForm.initial_received_date || getTodayIstIsoDate(),
      });
      if (ok !== false) setSourceModalOpen(false);
    } finally {
      setSourceBusy(false);
    }
  };

  const openPaymentModal = (source) => {
    setPaymentForm({
      fund_source_id: source.id,
      fund_source_name: source.name,
      amount: source.pending_amount > 0 ? String(source.pending_amount) : '',
      received_date: getTodayIstIsoDate(),
      payment_method: 'cash',
      reference_note: '',
      notes: '',
    });
    setPaymentModalOpen(true);
  };

  const handleSavePayment = async (e) => {
    e.preventDefault();
    if (paymentBusy) return;
    setPaymentBusy(true);
    try {
      const ok = await onAddContribution?.({
        fund_source_id: paymentForm.fund_source_id,
        amount: Number(paymentForm.amount),
        received_date: paymentForm.received_date || getTodayIstIsoDate(),
        payment_method: paymentForm.payment_method,
        reference_note: paymentForm.reference_note,
        notes: paymentForm.notes,
      });
      if (ok !== false) {
        setPaymentModalOpen(false);
        setExpandedSourceIds((prev) => new Set([...prev, paymentForm.fund_source_id]));
      }
    } finally {
      setPaymentBusy(false);
    }
  };

  const openAddPurchaseModal = () => {
    setPurchaseForm({
      ...EMPTY_PURCHASE_FORM,
      purchase_date: getTodayIstIsoDate(),
    });
    setPurchaseModalOpen(true);
  };

  const openEditPurchaseModal = (purchase) => {
    setPurchaseForm({
      id: purchase.id,
      title: purchase.title || '',
      category: purchase.category || 'groceries',
      amount: String(purchase.amount ?? ''),
      vendor: purchase.vendor || '',
      purchase_date: purchase.purchase_date || getTodayIstIsoDate(),
      payment_method: purchase.payment_method || 'cash',
      fund_source_id: purchase.fund_source_id || '',
      notes: purchase.notes || '',
    });
    setPurchaseModalOpen(true);
  };

  const handleSavePurchase = async (e) => {
    e.preventDefault();
    if (purchaseBusy) return;
    setPurchaseBusy(true);
    try {
      const ok = await onSavePurchase?.({
        id: purchaseForm.id,
        title: purchaseForm.title,
        category: purchaseForm.category,
        amount: Number(purchaseForm.amount),
        vendor: purchaseForm.vendor,
        purchase_date: purchaseForm.purchase_date || getTodayIstIsoDate(),
        payment_method: purchaseForm.payment_method,
        fund_source_id: purchaseForm.fund_source_id || null,
        notes: purchaseForm.notes,
      });
      if (ok !== false) setPurchaseModalOpen(false);
    } finally {
      setPurchaseBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      let ok = false;
      if (deleteTarget.type === 'source') {
        ok = await onDeleteFundSource?.(deleteTarget.id);
      } else if (deleteTarget.type === 'contribution') {
        ok = await onDeleteContribution?.(deleteTarget.id);
      } else if (deleteTarget.type === 'purchase') {
        ok = await onDeletePurchase?.(deleteTarget.id);
      }
      if (ok !== false) setDeleteTarget(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Hero Summary Card */}
      <section className="glass-card rounded-[28px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
              <Wallet className="h-3.5 w-3.5" />
              <span>Funds &amp; Purchases</span>
            </p>
            <h2 className="mt-0.5 font-display text-xl font-extrabold tracking-[-0.025em] text-[#191817] sm:text-2xl">
              Sehri Finance Overview
            </h2>
            <p className="text-xs text-[#5C544D]">
              Track promised vs received funds from Masjids &amp; organizations, purchase expenses,
              and remaining balance.
            </p>
          </div>

          {canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openAddSourceModal}
                className="fb-btn-charcoal min-h-[40px] px-4 py-2 text-xs"
              >
                <Landmark className="h-3.5 w-3.5 text-[#F3B34F]" />
                <span>Add Masjid / Org</span>
              </button>
              <button
                type="button"
                onClick={openAddPurchaseModal}
                className="fb-btn-coral min-h-[40px] px-4 py-2 text-xs"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                <span>Log Purchase</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* 4 Main KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-[22px] border border-[#F3B34F]/55 bg-[#FFF8E6] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.1em] text-[#8B5A12] uppercase">
              Total Promised
            </p>
            <p className="mt-1 font-display text-xl font-extrabold text-[#191817] tabular-nums sm:text-2xl">
              {formatINR(summary.total_promised)}
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#8B5A12]">
              {sources.length} Masjid / Org{sources.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="rounded-[22px] border border-[#B9DBC9] bg-[#EAF6EF] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.1em] text-[#17593A] uppercase">
              Total Received
            </p>
            <p className="mt-1 font-display text-xl font-extrabold text-[#17593A] tabular-nums sm:text-2xl">
              {formatINR(summary.total_received)}
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#17593A]/85 tabular-nums">
              {summary.total_promised > 0
                ? `${receivedPct}% of promised`
                : `${contributions.length} payment${contributions.length === 1 ? '' : 's'}`}
            </p>
          </div>

          <div className="rounded-[22px] border border-[#E66B50]/35 bg-[#FFF4F1] p-4">
            <p className="text-[10.5px] font-extrabold tracking-[0.1em] text-[#B64D36] uppercase">
              Used for Purchases
            </p>
            <p className="mt-1 font-display text-xl font-extrabold text-[#B64D36] tabular-nums sm:text-2xl">
              {formatINR(summary.total_used)}
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#9E3520]/85 tabular-nums">
              {purchases.length} purchase{purchases.length === 1 ? '' : 's'}
              {summary.total_received > 0 ? ` • ${usedPct}% used` : ''}
            </p>
          </div>

          <div
            className={`rounded-[22px] p-4 text-[#FAF7F1] shadow-[0_14px_28px_-16px_rgba(25,24,23,0.45)] ${
              isOverBudget
                ? 'bg-gradient-to-br from-[#7F1D1D] to-[#DC2626]'
                : 'bg-gradient-to-br from-[#191817] via-[#2D241C] to-[#17593A]'
            }`}
          >
            <p
              className={`text-[10.5px] font-extrabold tracking-[0.1em] uppercase ${
                isOverBudget ? 'text-[#FEE2E2]' : 'text-[#F3B34F]'
              }`}
            >
              Remaining Balance
            </p>
            <p className="mt-1 font-display text-xl font-extrabold tabular-nums sm:text-2xl">
              {formatINR(summary.remaining_balance)}
            </p>
            <p className="mt-1 text-[11px] font-medium text-[#FAF7F1]/82 tabular-nums">
              {isOverBudget
                ? 'Expenses exceed received funds'
                : `Pending to collect: ${formatINR(summary.total_pending_promise)}`}
            </p>
          </div>
        </div>

        {/* Dual Progress Bars */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[#191817]">Collection Progress (Received vs Promised)</span>
              <span className="text-[#17593A] tabular-nums">{receivedPct}%</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#EDE5D8]">
              <div
                className="h-full rounded-full bg-[#17593A] transition-all duration-300"
                style={{ width: `${receivedPct}%` }}
              />
            </div>
            <p className="text-[11px] font-medium text-[#5C544D] tabular-nums">
              {formatINR(summary.total_received)} received •{' '}
              {formatINR(summary.total_pending_promise)} still pending from commitments
            </p>
          </div>

          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[#191817]">Fund Usage (Purchases vs Received)</span>
              <span className={isOverBudget ? 'text-[#DC2626] tabular-nums' : 'text-[#B64D36] tabular-nums'}>
                {summary.total_received > 0
                  ? `${Math.round((summary.total_used / summary.total_received) * 100)}%`
                  : summary.total_used > 0
                    ? 'Over'
                    : '0%'}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#EDE5D8]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isOverBudget ? 'bg-[#DC2626]' : 'bg-[#E66B50]'
                }`}
                style={{ width: `${summary.total_used > 0 && summary.total_received <= 0 ? 100 : usedPct}%` }}
              />
            </div>
            <p className="text-[11px] font-medium text-[#5C544D] tabular-nums">
              {formatINR(summary.total_used)} spent • {formatINR(summary.remaining_balance)} remaining
            </p>
          </div>
        </div>
      </section>

      {/* Section Switcher */}
      <div className="glass-card hidden flex-wrap items-center gap-1.5 rounded-[24px] p-2.5 sm:flex">
        {[
          { id: 'funds', label: `Funds & Donors (${sources.length})`, icon: Landmark },
          { id: 'purchases', label: `Purchases (${purchases.length})`, icon: Receipt },
          { id: 'ledger', label: `Cash Ledger (${ledgerEntries.length})`, icon: ScrollText },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
              section === id
                ? 'bg-[#191817] text-[#FAF7F1] shadow-xs'
                : 'bg-[#F5F0E7] text-[#5C544D] hover:bg-[#EDE5D8] hover:text-[#191817]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* SECTION 1: FUNDS & DONORS */}
      {section === 'funds' ? (
        <div className="space-y-4">
          <div className="glass-card flex flex-col gap-2.5 rounded-[24px] p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                type="text"
                value={sourceSearch}
                onChange={(e) => setSourceSearch(e.target.value)}
                placeholder="Search Masjid, organization, contact person, or phone..."
                className="fb-input py-2.5 pl-9 text-xs font-medium"
              />
            </div>
            <select
              aria-label="Filter fund source type"
              value={sourceTypeFilter}
              onChange={(e) => setSourceTypeFilter(e.target.value)}
              className="fb-input py-2.5 text-xs font-bold sm:w-48"
            >
              <option value="all">All Types ({sources.length})</option>
              {FUND_SOURCE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {filteredSources.length === 0 ? (
            <div className="glass-card rounded-[26px] p-10 text-center space-y-3">
              <Landmark className="mx-auto h-9 w-9 text-[#C9B9A2]" />
              <div>
                <p className="font-display text-base font-extrabold text-[#191817]">
                  {sources.length === 0
                    ? 'No Masjids or organizations added yet'
                    : 'No fund sources match your filter'}
                </p>
                <p className="mt-1 text-xs text-[#5C544D]">
                  Add a Masjid, organization, or donor to track promised commitments and received
                  payments.
                </p>
              </div>
              {canManage && sources.length === 0 ? (
                <button type="button" onClick={openAddSourceModal} className="fb-btn-coral text-xs">
                  <Plus className="h-4 w-4" />
                  <span>Add First Masjid / Org</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredSources.map((src) => {
                const srcContribs = contributionsBySource.get(src.id) || [];
                const expanded = expandedSourceIds.has(src.id);
                const pct = clampPct(src.received_total, src.promised_amount);
                const fulfilled = src.promised_amount > 0 && src.received_total >= src.promised_amount;
                const extra =
                  src.promised_amount > 0 && src.received_total > src.promised_amount
                    ? toMoney(src.received_total - src.promised_amount)
                    : 0;

                return (
                  <div key={src.id} className="glass-card rounded-[26px] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F3B34F] uppercase">
                            <Building2 className="h-3 w-3" />
                            <span>{getFundSourceTypeLabel(src.source_type)}</span>
                          </span>
                          {fulfilled ? (
                            <span className="rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17593A]">
                              {extra > 0 ? `Fulfilled (+${formatINR(extra)})` : 'Fully Received'}
                            </span>
                          ) : src.pending_amount > 0 ? (
                            <span className="rounded-full border border-[#F3B34F]/60 bg-[#FFF8E6] px-2.5 py-0.5 text-[10px] font-extrabold text-[#8B5A12]">
                              Pending {formatINR(src.pending_amount)}
                            </span>
                          ) : null}
                        </div>
                        <h3 className="font-display text-lg font-extrabold text-[#191817]">
                          {src.name}
                        </h3>
                        {src.contact_person || src.contact_phone ? (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#5C544D]">
                            {src.contact_person ? (
                              <span className="inline-flex items-center gap-1">
                                <User className="h-3 w-3" />
                                <span>{src.contact_person}</span>
                              </span>
                            ) : null}
                            {src.contact_phone ? (
                              <a
                                href={`tel:${String(src.contact_phone).replace(/[^+\d]/g, '')}`}
                                className="inline-flex items-center gap-1 font-semibold text-[#17593A] hover:underline tabular-nums"
                              >
                                <Phone className="h-3 w-3" />
                                <span>{src.contact_phone}</span>
                              </a>
                            ) : null}
                          </div>
                        ) : null}
                        {src.notes ? (
                          <p className="text-xs text-[#5C544D]">{src.notes}</p>
                        ) : null}
                      </div>

                      {canManage ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openPaymentModal(src)}
                            className="fb-btn-coral min-h-[38px] px-3.5 py-1.5 text-xs"
                          >
                            <IndianRupee className="h-3.5 w-3.5" />
                            <span>Record Payment</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditSourceModal(src)}
                            className="fb-btn-cream min-h-[38px] px-3 py-1.5 text-xs"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'source',
                                id: src.id,
                                label: src.name,
                                extra: `This deletes ${srcContribs.length} payment record(s) under this source. Linked purchases will be kept as General Pool.`,
                              })
                            }
                            aria-label={`Delete ${src.name}`}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1] p-3">
                        <p className="text-[10px] font-bold tracking-[0.08em] text-[#8B5A12] uppercase">
                          Promised
                        </p>
                        <p className="mt-0.5 font-display text-sm font-extrabold text-[#191817] tabular-nums sm:text-base">
                          {formatINR(src.promised_amount)}
                        </p>
                      </div>
                      <div className="rounded-[16px] border border-[#B9DBC9] bg-[#EAF6EF] p-3">
                        <p className="text-[10px] font-bold tracking-[0.08em] text-[#17593A] uppercase">
                          Given
                        </p>
                        <p className="mt-0.5 font-display text-sm font-extrabold text-[#17593A] tabular-nums sm:text-base">
                          {formatINR(src.received_total)}
                        </p>
                      </div>
                      <div className="rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] p-3">
                        <p className="text-[10px] font-bold tracking-[0.08em] text-[#5C544D] uppercase">
                          Pending
                        </p>
                        <p className="mt-0.5 font-display text-sm font-extrabold text-[#191817] tabular-nums sm:text-base">
                          {formatINR(src.pending_amount)}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="h-2 overflow-hidden rounded-full bg-[#EDE5D8]">
                        <div
                          className="h-full rounded-full bg-[#17593A] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#5C544D]">
                        <span className="tabular-nums">
                          {src.promised_amount > 0 ? `${pct}% collected` : 'Open donation source'}
                          {src.used_linked_total > 0
                            ? ` • ${formatINR(src.used_linked_total)} linked purchases`
                            : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(src.id)}
                          className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#191817] hover:text-[#E66B50]"
                        >
                          <span>
                            Payments ({srcContribs.length})
                          </span>
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {expanded ? (
                      <div className="space-y-2 border-t border-[#DFD5C5] pt-3">
                        {srcContribs.length === 0 ? (
                          <p className="text-xs font-medium text-[#82786F]">
                            No payments recorded from {src.name} yet.
                          </p>
                        ) : (
                          srcContribs.map((c) => (
                            <div
                              key={c.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#DFD5C5] bg-white px-3.5 py-2.5 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-display font-extrabold text-[#17593A] tabular-nums">
                                    +{formatINR(c.amount)}
                                  </span>
                                  <span className="rounded-full bg-[#F5F0E7] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                                    {getPaymentMethodLabel(c.payment_method)}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#5C544D]">
                                    {formatShortDate(c.received_date)}
                                  </span>
                                </div>
                                {c.reference_note || c.notes ? (
                                  <p className="text-[11px] text-[#82786F]">
                                    {[c.reference_note, c.notes].filter(Boolean).join(' • ')}
                                  </p>
                                ) : null}
                              </div>
                              {canManage ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      type: 'contribution',
                                      id: c.id,
                                      label: `${formatINR(c.amount)} from ${src.name}`,
                                      extra: 'This payment will be deducted from Total Received.',
                                    })
                                  }
                                  aria-label="Delete payment record"
                                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DC2626]/30 bg-[#FEF2F2] text-[#991B1B] hover:bg-[#DC2626] hover:text-white"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* SECTION 2: PURCHASES & EXPENSES */}
      {section === 'purchases' ? (
        <div className="space-y-4">
          {categoryBreakdown.length > 0 ? (
            <div className="glass-card rounded-[24px] p-4 sm:p-5 space-y-2.5">
              <p className="text-[11px] font-extrabold tracking-[0.08em] text-[#5C544D] uppercase">
                Spending by Category
              </p>
              <div className="flex flex-wrap gap-2">
                {categoryBreakdown.map((item) => (
                  <button
                    key={item.category}
                    type="button"
                    onClick={() =>
                      setPurchaseCategoryFilter((prev) =>
                        prev === item.category ? 'all' : item.category
                      )
                    }
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                      purchaseCategoryFilter === item.category
                        ? 'border-[#191817] bg-[#191817] text-[#FAF7F1]'
                        : 'border-[#DFD5C5] bg-[#FAF7F1] text-[#191817] hover:border-[#E66B50]'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="tabular-nums opacity-85">{formatINR(item.total)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="glass-card flex flex-col gap-2.5 rounded-[24px] p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                type="text"
                value={purchaseSearch}
                onChange={(e) => setPurchaseSearch(e.target.value)}
                placeholder="Search item, vendor, fund source, or notes..."
                className="fb-input py-2.5 pl-9 text-xs font-medium"
              />
            </div>
            <select
              aria-label="Filter purchase category"
              value={purchaseCategoryFilter}
              onChange={(e) => setPurchaseCategoryFilter(e.target.value)}
              className="fb-input py-2.5 text-xs font-bold sm:w-52"
            >
              <option value="all">All Categories ({purchases.length})</option>
              {PURCHASE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            {canManage ? (
              <button
                type="button"
                onClick={openAddPurchaseModal}
                className="fb-btn-coral shrink-0 py-2.5 text-xs"
              >
                <Plus className="h-4 w-4" />
                <span>Log Purchase</span>
              </button>
            ) : null}
          </div>

          {filteredPurchases.length === 0 ? (
            <div className="glass-card rounded-[26px] p-10 text-center space-y-3">
              <ShoppingCart className="mx-auto h-9 w-9 text-[#C9B9A2]" />
              <div>
                <p className="font-display text-base font-extrabold text-[#191817]">
                  {purchases.length === 0
                    ? 'No purchases logged yet'
                    : 'No purchases match your filter'}
                </p>
                <p className="mt-1 text-xs text-[#5C544D]">
                  Log rice, oil, vegetables, packaging, gas, or rider costs to track remaining
                  funds automatically.
                </p>
              </div>
              {canManage && purchases.length === 0 ? (
                <button type="button" onClick={openAddPurchaseModal} className="fb-btn-coral text-xs">
                  <Plus className="h-4 w-4" />
                  <span>Log First Purchase</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredPurchases.map((p) => (
                <div
                  key={p.id}
                  className="glass-card flex flex-col gap-3 rounded-[22px] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="font-display text-[15px] font-extrabold text-[#191817]">
                        {p.title}
                      </h4>
                      <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-0.5 text-[10px] font-bold text-[#5C544D]">
                        {getPurchaseCategoryLabel(p.category)}
                      </span>
                      <span className="rounded-full bg-[#EDE5D8] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                        {getPaymentMethodLabel(p.payment_method)}
                      </span>
                    </div>
                    <p className="text-xs text-[#5C544D]">
                      {formatShortDate(p.purchase_date)}
                      {p.vendor ? ` • ${p.vendor}` : ''}
                      {p.fund_source_name ? ` • Paid from ${p.fund_source_name}` : ' • General Pool'}
                    </p>
                    {p.notes ? <p className="text-[11px] text-[#82786F]">{p.notes}</p> : null}
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#DFD5C5]/75 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
                    <span className="font-display text-lg font-extrabold text-[#B64D36] tabular-nums">
                      -{formatINR(p.amount)}
                    </span>
                    {canManage ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditPurchaseModal(p)}
                          aria-label={`Edit ${p.title}`}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#FAF7F1] text-[#191817] hover:border-[#E66B50]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              type: 'purchase',
                              id: p.id,
                              label: `${p.title} (${formatINR(p.amount)})`,
                              extra: 'Removing this purchase adds the amount back to Remaining Balance.',
                            })
                          }
                          aria-label={`Delete ${p.title}`}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DC2626]/30 bg-[#FEF2F2] text-[#991B1B] hover:bg-[#DC2626] hover:text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* SECTION 3: CASH LEDGER */}
      {section === 'ledger' ? (
        <div className="glass-card rounded-[26px] p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-[#191817]">
              Complete Cash Ledger
            </h3>
            <p className="text-xs text-[#5C544D]">
              Every fund payment received (+) and purchase spent (-) with running balance.
            </p>
          </div>

          {ledgerEntries.length === 0 ? (
            <p className="py-6 text-center text-xs font-semibold text-[#82786F]">
              No transactions yet. Record a payment or log a purchase to build the ledger.
            </p>
          ) : (
            <div className="divide-y divide-[#DFD5C5]">
              {ledgerEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                        entry.kind === 'in'
                          ? 'bg-[#EAF6EF] text-[#17593A]'
                          : 'bg-[#FFF4F1] text-[#B64D36]'
                      }`}
                    >
                      {entry.kind === 'in' ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-extrabold text-[#191817]">
                        {entry.title}
                      </p>
                      <p className="text-[11px] text-[#5C544D]">
                        {formatShortDate(entry.date)}
                        {entry.subtitle ? ` • ${entry.subtitle}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p
                      className={`font-display text-sm font-extrabold ${
                        entry.kind === 'in' ? 'text-[#17593A]' : 'text-[#B64D36]'
                      }`}
                    >
                      {entry.kind === 'in' ? '+' : '-'}
                      {formatINR(entry.amount)}
                    </p>
                    <p className="text-[10.5px] font-semibold text-[#82786F]">
                      Bal: {formatINR(entry.runningBalance)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Add / Edit Masjid or Organization Modal */}
      <GlassModal
        open={sourceModalOpen}
        onClose={() => setSourceModalOpen(false)}
        eyebrow="FUND SOURCE"
        title={sourceForm.id ? 'Edit Masjid / Organization' : 'Add Masjid or Organization'}
        subtitle="Track how much they promised to fund and how much they have already given."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveSource} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#24211E]">
              Masjid / Organization Name *
            </label>
            <input
              type="text"
              required
              value={sourceForm.name}
              onChange={(e) => setSourceForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Jamia Masjid Committee / Al-Khair Trust"
              className="fb-input text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Type</label>
              <select
                value={sourceForm.source_type}
                onChange={(e) => setSourceForm((f) => ({ ...f, source_type: e.target.value }))}
                className="fb-input text-xs font-bold"
              >
                {FUND_SOURCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Promised Amount (₹) *
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={sourceForm.promised_amount}
                onChange={(e) => setSourceForm((f) => ({ ...f, promised_amount: e.target.value }))}
                placeholder="e.g. 50000"
                className="fb-input text-xs font-bold tabular-nums"
              />
            </div>
          </div>

          {!sourceForm.id ? (
            <div className="rounded-[18px] border border-[#B9DBC9] bg-[#EAF6EF]/70 p-3.5 space-y-2.5">
              <p className="text-[11px] font-extrabold text-[#17593A]">
                Already received some amount? (Optional)
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={sourceForm.initial_received_amount}
                  onChange={(e) =>
                    setSourceForm((f) => ({ ...f, initial_received_amount: e.target.value }))
                  }
                  placeholder="Received (₹)"
                  className="fb-input bg-white text-xs font-bold tabular-nums"
                />
                <select
                  value={sourceForm.initial_received_method}
                  onChange={(e) =>
                    setSourceForm((f) => ({ ...f, initial_received_method: e.target.value }))
                  }
                  className="fb-input bg-white text-xs font-bold"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={sourceForm.initial_received_date}
                  onChange={(e) =>
                    setSourceForm((f) => ({ ...f, initial_received_date: e.target.value }))
                  }
                  className="fb-input bg-white text-xs"
                />
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Contact Person (Optional)
              </label>
              <input
                type="text"
                value={sourceForm.contact_person}
                onChange={(e) => setSourceForm((f) => ({ ...f, contact_person: e.target.value }))}
                placeholder="Name / Trustee"
                className="fb-input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Contact Phone (Optional)
              </label>
              <input
                type="tel"
                value={sourceForm.contact_phone}
                onChange={(e) => setSourceForm((f) => ({ ...f, contact_phone: e.target.value }))}
                placeholder="+91 98450 XXXXX"
                className="fb-input text-xs tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#24211E]">Notes (Optional)</label>
            <textarea
              rows={2}
              maxLength={500}
              value={sourceForm.notes}
              onChange={(e) => setSourceForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. Promised in 2 installments before 15th Ramadan..."
              className="fb-input text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSourceModalOpen(false)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={sourceBusy} className="fb-btn-coral text-xs disabled:opacity-60">
              <Landmark className="h-3.5 w-3.5" />
              <span>{sourceBusy ? 'Saving...' : sourceForm.id ? 'Save Changes' : 'Add Fund Source'}</span>
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Record Payment Modal */}
      <GlassModal
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        eyebrow="MONEY RECEIVED"
        title={`Record Payment: ${paymentForm.fund_source_name}`}
        subtitle="Log cash, UPI, or bank transfer received from this Masjid / organization."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSavePayment} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Amount Received (₹) *
              </label>
              <input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm((f) => ({ ...f, amount: e.target.value }))}
                placeholder="e.g. 25000"
                className="fb-input text-xs font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Date Received</label>
              <input
                type="date"
                required
                value={paymentForm.received_date}
                onChange={(e) => setPaymentForm((f) => ({ ...f, received_date: e.target.value }))}
                className="fb-input text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Method</label>
              <select
                value={paymentForm.payment_method}
                onChange={(e) => setPaymentForm((f) => ({ ...f, payment_method: e.target.value }))}
                className="fb-input text-xs font-bold"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Receipt / Ref (Optional)
              </label>
              <input
                type="text"
                value={paymentForm.reference_note}
                onChange={(e) => setPaymentForm((f) => ({ ...f, reference_note: e.target.value }))}
                placeholder="UPI ID / Receipt #"
                className="fb-input text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#24211E]">Notes (Optional)</label>
            <input
              type="text"
              value={paymentForm.notes}
              onChange={(e) => setPaymentForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. 1st installment handed to Hamza"
              className="fb-input text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPaymentModalOpen(false)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={paymentBusy} className="fb-btn-coral text-xs disabled:opacity-60">
              <IndianRupee className="h-3.5 w-3.5" />
              <span>{paymentBusy ? 'Saving...' : 'Save Payment'}</span>
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Log / Edit Purchase Modal */}
      <GlassModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        eyebrow="PURCHASE / EXPENSE"
        title={purchaseForm.id ? 'Edit Purchase' : 'Log New Purchase'}
        subtitle="Automatically deducts from your Remaining Balance."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSavePurchase} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#24211E]">
              Item / Purchase Description *
            </label>
            <input
              type="text"
              required
              value={purchaseForm.title}
              onChange={(e) => setPurchaseForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Basmati Rice 200kg, Cooking Oil, Containers..."
              className="fb-input text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Category</label>
              <select
                value={purchaseForm.category}
                onChange={(e) => setPurchaseForm((f) => ({ ...f, category: e.target.value }))}
                className="fb-input text-xs font-bold"
              >
                {PURCHASE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Amount (₹) *</label>
              <input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={purchaseForm.amount}
                onChange={(e) => setPurchaseForm((f) => ({ ...f, amount: e.target.value }))}
                placeholder="e.g. 14500"
                className="fb-input text-xs font-bold tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Purchase Date</label>
              <input
                type="date"
                required
                value={purchaseForm.purchase_date}
                onChange={(e) => setPurchaseForm((f) => ({ ...f, purchase_date: e.target.value }))}
                className="fb-input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Payment Method</label>
              <select
                value={purchaseForm.payment_method}
                onChange={(e) => setPurchaseForm((f) => ({ ...f, payment_method: e.target.value }))}
                className="fb-input text-xs font-bold"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Vendor / Shop (Optional)
              </label>
              <input
                type="text"
                value={purchaseForm.vendor}
                onChange={(e) => setPurchaseForm((f) => ({ ...f, vendor: e.target.value }))}
                placeholder="e.g. Metro Wholesale"
                className="fb-input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Paid From (Optional)
              </label>
              <select
                value={purchaseForm.fund_source_id}
                onChange={(e) => setPurchaseForm((f) => ({ ...f, fund_source_id: e.target.value }))}
                className="fb-input text-xs font-bold"
              >
                <option value="">General Pool (Combined Funds)</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-[#24211E]">Notes (Optional)</label>
            <textarea
              rows={2}
              maxLength={500}
              value={purchaseForm.notes}
              onChange={(e) => setPurchaseForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Bill number, quantity, remarks..."
              className="fb-input text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPurchaseModalOpen(false)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={purchaseBusy} className="fb-btn-coral text-xs disabled:opacity-60">
              <Receipt className="h-3.5 w-3.5" />
              <span>{purchaseBusy ? 'Saving...' : purchaseForm.id ? 'Save Changes' : 'Save Purchase'}</span>
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Delete Confirmation Modal */}
      <GlassModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        eyebrow="CONFIRM DELETE"
        title={`Delete ${deleteTarget?.label || ''}?`}
        maxWidth="max-w-md"
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[16px] border border-[#DC2626]/30 bg-[#FEF2F2] p-3.5 text-xs text-[#7F1D1D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>{deleteTarget.extra || 'This action cannot be undone.'}</span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#DC2626] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#B91C1C] disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deleteBusy ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>
    </div>
  );
}
