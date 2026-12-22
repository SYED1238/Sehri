import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Edit3,
  FolderPlus,
  Layers,
  Minus,
  Package,
  PackageCheck,
  PackageX,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { GlassModal } from '../../components/GlassUI';

const UNIT_OPTIONS = [
  { value: 'kg', label: 'kg', hint: 'Weight in kg' },
  { value: 'unit', label: 'unit', hint: 'Pieces / items' },
  { value: 'liter', label: 'liter', hint: 'Volume in liter' },
  { value: 'packet', label: 'packet', hint: 'Packets / bags' },
  { value: 'box', label: 'box', hint: 'Boxes / cartons' },
];

const SUGGESTED_CATEGORIES = [
  'Rice & Grains',
  'Oil & Ghee',
  'Meat & Protein',
  'Vegetables & Fruits',
  'Spices & Dry Fruits',
  'Dairy & Milk',
  'Packing & Water',
];

function formatQuantity(qty) {
  const num = Number(qty);
  if (!Number.isFinite(num) || num <= 0) return '0';
  return Number.isInteger(num) ? String(num) : String(Math.round(num * 100) / 100);
}

const EMPTY_ITEM_FORM = {
  category_id: '',
  name: '',
  quantity: '1',
  unit: 'kg',
  in_stock: true,
  notes: '',
};

export function AdminInventoryTab({
  categories = [],
  items = [],
  liveSupabase = false,
  inventorySchemaReady = true,
  canManage = true,
  requestedStockFilter = null,
  onStockFilterChange,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
  onCreateItem,
  onUpdateItem,
  onSetItemStock,
  onAdjustItemQuantity,
  onDeleteItem,
}) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [stockFilter, setStockFilterState] = useState(
    requestedStockFilter === 'in_stock' || requestedStockFilter === 'out_of_stock'
      ? requestedStockFilter
      : 'all'
  ); // 'all' | 'in_stock' | 'out_of_stock'

  const setStockFilter = (next) => {
    const resolved = typeof next === 'function' ? next(stockFilter) : next;
    setStockFilterState(resolved);
    onStockFilterChange?.(resolved);
  };

  useEffect(() => {
    if (
      requestedStockFilter === 'all' ||
      requestedStockFilter === 'in_stock' ||
      requestedStockFilter === 'out_of_stock'
    ) {
      setStockFilterState(requestedStockFilter);
    }
  }, [requestedStockFilter]);

  // Category modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryNameInput, setCategoryNameInput] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemForm, setItemForm] = useState(EMPTY_ITEM_FORM);
  const [inlineNewCatOpen, setInlineNewCatOpen] = useState(false);
  const [inlineNewCatName, setInlineNewCatName] = useState('');
  const [itemError, setItemError] = useState('');
  const [itemBusy, setItemBusy] = useState(false);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'category' | 'item', data, itemCount? }
  const [deleteBusy, setDeleteBusy] = useState(false);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const itemCountByCategory = useMemo(() => {
    const counts = new Map();
    for (const item of items) {
      counts.set(item.category_id, (counts.get(item.category_id) || 0) + 1);
    }
    return counts;
  }, [items]);

  const inStockCount = useMemo(
    () => items.filter((item) => item.in_stock !== false).length,
    [items]
  );
  const outOfStockCount = items.length - inStockCount;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategoryId !== 'all' && item.category_id !== selectedCategoryId) {
        return false;
      }
      if (stockFilter === 'in_stock' && item.in_stock === false) {
        return false;
      }
      if (stockFilter === 'out_of_stock' && item.in_stock !== false) {
        return false;
      }
      if (q) {
        const catName = categoryMap.get(item.category_id)?.name?.toLowerCase() || '';
        const match =
          String(item.name || '').toLowerCase().includes(q) ||
          catName.includes(q) ||
          String(item.unit || '').toLowerCase().includes(q) ||
          String(item.notes || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [items, selectedCategoryId, stockFilter, search, categoryMap]);

  const visibleCategoryGroups = useMemo(() => {
    const q = search.trim();
    const groups = [];

    const targetCategories =
      selectedCategoryId === 'all'
        ? categories
        : categories.filter((c) => c.id === selectedCategoryId);

    for (const cat of targetCategories) {
      const catItems = filteredItems.filter((item) => item.category_id === cat.id);
      const totalInCategory = itemCountByCategory.get(cat.id) || 0;
      // When searching or filtering stock, hide unrelated empty categories; otherwise show all categories so new empty ones appear immediately
      const shouldHideEmpty = (Boolean(q) || stockFilter !== 'all') && catItems.length === 0;
      if (!shouldHideEmpty) {
        groups.push({
          category: cat,
          items: catItems,
          totalInCategory,
        });
      }
    }

    if (selectedCategoryId === 'all') {
      const orphanItems = filteredItems.filter((item) => !categoryMap.has(item.category_id));
      if (orphanItems.length > 0) {
        groups.push({
          category: { id: '__uncategorized', name: 'Other Items', virtual: true },
          items: orphanItems,
          totalInCategory: orphanItems.length,
        });
      }
    }

    return groups;
  }, [categories, filteredItems, selectedCategoryId, stockFilter, search, itemCountByCategory, categoryMap]);

  const openAddCategoryModal = () => {
    setEditingCategory(null);
    setCategoryNameInput('');
    setCategoryError('');
    setCategoryModalOpen(true);
  };

  const openEditCategoryModal = (cat) => {
    setEditingCategory(cat);
    setCategoryNameInput(cat.name);
    setCategoryError('');
    setCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    const trimmed = categoryNameInput.trim();
    if (!trimmed) {
      setCategoryError('Please enter a category name.');
      return;
    }
    setCategoryError('');
    setCategoryBusy(true);
    try {
      if (editingCategory) {
        await onUpdateCategory(editingCategory.id, { name: trimmed });
      } else {
        const created = await onCreateCategory({ name: trimmed });
        if (created?.id && selectedCategoryId !== 'all') {
          setSelectedCategoryId(created.id);
        }
      }
      setCategoryModalOpen(false);
    } catch (err) {
      setCategoryError(err?.message || 'Could not save category.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const openAddItemModal = (presetCategoryId = '') => {
    const defaultCatId =
      presetCategoryId ||
      (selectedCategoryId !== 'all' ? selectedCategoryId : categories[0]?.id || '');
    setEditingItem(null);
    setItemForm({
      ...EMPTY_ITEM_FORM,
      category_id: defaultCatId,
    });
    setInlineNewCatOpen(categories.length === 0);
    setInlineNewCatName('');
    setItemError('');
    setItemModalOpen(true);
  };

  const openEditItemModal = (item) => {
    setEditingItem(item);
    setItemForm({
      category_id: item.category_id || categories[0]?.id || '',
      name: item.name || '',
      quantity: formatQuantity(item.quantity),
      unit: item.unit || 'kg',
      in_stock: item.in_stock !== false,
      notes: item.notes || '',
    });
    setInlineNewCatOpen(false);
    setInlineNewCatName('');
    setItemError('');
    setItemModalOpen(true);
  };

  const handleCreateInlineCategory = async () => {
    const trimmed = inlineNewCatName.trim();
    if (!trimmed) {
      setItemError('Type a new category name first.');
      return;
    }
    setItemError('');
    setCategoryBusy(true);
    try {
      const created = await onCreateCategory({ name: trimmed });
      if (created?.id) {
        setItemForm((f) => ({ ...f, category_id: created.id }));
      }
      setInlineNewCatName('');
      setInlineNewCatOpen(false);
    } catch (err) {
      setItemError(err?.message || 'Could not add category.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    setItemError('');

    const cleanName = itemForm.name.trim();
    if (!cleanName) {
      setItemError('Please enter an item name.');
      return;
    }

    let resolvedCategoryId = itemForm.category_id;
    if (inlineNewCatOpen) {
      const typedCat = inlineNewCatName.trim();
      if (!typedCat) {
        setItemError('Please type a new category name or click "Pick Existing".');
        return;
      }
      const existingMatch = categories.find(
        (c) => String(c.name || '').trim().toLowerCase() === typedCat.toLowerCase()
      );
      if (existingMatch) {
        resolvedCategoryId = existingMatch.id;
      } else {
        setItemBusy(true);
        try {
          const createdCat = await onCreateCategory({ name: typedCat });
          resolvedCategoryId = createdCat?.id || '';
        } catch (err) {
          setItemError(err?.message || 'Could not create category.');
          setItemBusy(false);
          return;
        }
      }
    }

    if (!resolvedCategoryId) {
      setItemError('Please pick a category or create a new one.');
      return;
    }

    const parsedQty = Number(itemForm.quantity);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      setItemError('Please enter a valid quantity (0 or more).');
      return;
    }

    setItemBusy(true);
    try {
      const payload = {
        category_id: resolvedCategoryId,
        name: cleanName,
        quantity: parsedQty,
        unit: itemForm.unit,
        in_stock: Boolean(itemForm.in_stock),
        notes: itemForm.notes.trim(),
      };
      if (editingItem) {
        await onUpdateItem(editingItem.id, payload);
      } else {
        await onCreateItem(payload);
      }
      setItemModalOpen(false);
    } catch (err) {
      setItemError(err?.message || 'Could not save item.');
    } finally {
      setItemBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      let ok;
      if (deleteTarget.type === 'category') {
        ok = await onDeleteCategory(deleteTarget.data.id);
        if (ok !== false && selectedCategoryId === deleteTarget.data.id) {
          setSelectedCategoryId('all');
        }
      } else {
        ok = await onDeleteItem(deleteTarget.data.id);
      }
      if (ok !== false) {
        setDeleteTarget(null);
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  const availableSuggestions = SUGGESTED_CATEGORIES.filter(
    (s) => !categories.some((c) => String(c?.name || '').trim().toLowerCase() === s.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* Header + Main Actions */}
      <div className="glass-card rounded-[28px] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Kitchen Inventory &amp; Stock
            </h2>
            <p className="text-xs text-[#5C544D]">
              Add categories and items with quantities (kg, unit, liter), and switch{' '}
              <strong className="text-[#17593A]">In Stock</strong> /{' '}
              <strong className="text-[#9E3520]">Out of Stock</strong> with one tap.
            </p>
          </div>

          {canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={openAddCategoryModal} className="fb-btn-cream text-xs">
                <FolderPlus className="h-4 w-4 text-[#E66B50]" />
                <span>Add Category</span>
              </button>
              <button type="button" onClick={() => openAddItemModal()} className="fb-btn-coral text-xs">
                <Plus className="h-4 w-4" />
                <span>Add Item</span>
              </button>
            </div>
          ) : (
            <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#5C544D]">
              View-only inventory access
            </span>
          )}
        </div>

        {liveSupabase && !inventorySchemaReady ? (
          <div className="flex items-start gap-2.5 rounded-[20px] border border-[#F3B34F]/55 bg-[#FFF9EC] px-4 py-3 text-xs text-[#8B5A12]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D9822B]" />
            <div>
              <p className="font-bold">Saved locally in this browser</p>
              <p className="mt-0.5 text-[11px] leading-relaxed">
                Run <code>supabase/migrations/202612180006_admin_inventory.sql</code> in your
                Supabase SQL Editor to sync inventory across devices.
              </p>
            </div>
          </div>
        ) : null}

        {/* 3 Easy Click-to-Filter Summary Cards */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setStockFilter('all')}
            className={`cursor-pointer rounded-[20px] border p-2.5 text-left transition sm:rounded-[22px] sm:p-4 ${
              stockFilter === 'all'
                ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#C9B9A2]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span
                className={`text-[9.5px] leading-tight font-bold tracking-[0.08em] uppercase sm:text-[10px] sm:tracking-[0.1em] ${
                  stockFilter === 'all' ? 'text-[#F3B34F]' : 'text-[#5C544D]'
                }`}
              >
                All Items
              </span>
              <Boxes
                className={`h-4 w-4 shrink-0 ${
                  stockFilter === 'all' ? 'text-[#F3B34F]' : 'text-[#82786F]'
                }`}
              />
            </div>
            <p className="mt-1.5 font-display text-xl font-extrabold tabular-nums sm:text-2xl">
              {items.length}
            </p>
            <p
              className={`text-[10.5px] font-medium ${
                stockFilter === 'all' ? 'text-[#FAF7F1]/75' : 'text-[#5C544D]'
              }`}
            >
              {categories.length} {categories.length === 1 ? 'category' : 'categories'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setStockFilter((f) => (f === 'in_stock' ? 'all' : 'in_stock'))}
            className={`cursor-pointer rounded-[20px] border p-2.5 text-left transition sm:rounded-[22px] sm:p-4 ${
              stockFilter === 'in_stock'
                ? 'border-[#17593A] bg-[#17593A] text-white shadow-sm'
                : 'border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A] hover:border-[#17593A]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[9.5px] leading-tight font-bold tracking-[0.08em] uppercase sm:text-[10px] sm:tracking-[0.1em]">In Stock</span>
              <PackageCheck className="h-4 w-4 shrink-0" />
            </div>
            <p className="mt-1.5 font-display text-xl font-extrabold tabular-nums sm:text-2xl">
              {inStockCount}
            </p>
            <p className="text-[10.5px] font-medium opacity-85">Available now</p>
          </button>

          <button
            type="button"
            onClick={() => setStockFilter((f) => (f === 'out_of_stock' ? 'all' : 'out_of_stock'))}
            className={`cursor-pointer rounded-[20px] border p-2.5 text-left transition sm:rounded-[22px] sm:p-4 ${
              stockFilter === 'out_of_stock'
                ? 'border-[#D4583D] bg-[#D4583D] text-white shadow-sm'
                : 'border-[#E66B50]/45 bg-[#FCEAE6] text-[#9E3520] hover:border-[#D4583D]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[9.5px] leading-tight font-bold tracking-[0.08em] uppercase sm:text-[10px] sm:tracking-[0.1em]">Out of Stock</span>
              <PackageX className="h-4 w-4 shrink-0" />
            </div>
            <p className="mt-1.5 font-display text-xl font-extrabold tabular-nums sm:text-2xl">
              {outOfStockCount}
            </p>
            <p className="text-[10.5px] font-medium opacity-85">Needs restock</p>
          </button>
        </div>

        {/* Search & Quick Filter Row */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, category, or unit (kg, unit, liter)..."
              className="fb-input py-2.5 pl-9 text-xs font-medium"
            />
          </div>

          <div className="hidden shrink-0 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1 sm:inline-flex">
            {[
              { id: 'all', label: 'All' },
              { id: 'in_stock', label: 'In Stock' },
              { id: 'out_of_stock', label: 'Out of Stock' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStockFilter(opt.id)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                  stockFilter === opt.id
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'text-[#5C544D] hover:text-[#191817]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[#DFD5C5]/80 pt-3.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.08em] text-[#5C544D] uppercase">
            <Layers className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Categories:</span>
          </span>

          <button
            type="button"
            onClick={() => setSelectedCategoryId('all')}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              selectedCategoryId === 'all'
                ? 'bg-[#191817] text-[#FAF7F1]'
                : 'border border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#E66B50]'
            }`}
          >
            All ({items.length})
          </button>

          {categories.map((cat) => {
            const count = itemCountByCategory.get(cat.id) || 0;
            const active = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'bg-[#E66B50] text-[#FAF7F1] shadow-sm'
                    : 'border border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#E66B50]'
                }`}
              >
                {cat.name}{' '}
                <span className={`tabular-nums ${active ? 'text-[#FAF7F1]/85' : 'text-[#82786F]'}`}>
                  ({count})
                </span>
              </button>
            );
          })}

          {canManage ? (
            <button
              type="button"
              onClick={openAddCategoryModal}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-[#C9B9A2] bg-[#F5F0E7] px-3 py-1.5 text-xs font-bold text-[#5C544D] transition hover:border-[#E66B50] hover:text-[#191817]"
            >
              <Plus className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>New Category</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Category Groups & Item List */}
      {categories.length === 0 && items.length === 0 ? (
        <div className="glass-card rounded-[28px] p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EDE5D8] text-[#E66B50]">
            <Package className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-display text-base font-extrabold text-[#191817]">
              No Inventory Items Yet
            </h3>
            <p className="mt-1 text-xs text-[#5C544D]">
              Start by adding a category (like Rice &amp; Grains or Oil) and then add your kitchen
              items.
            </p>
          </div>
          {canManage ? (
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button type="button" onClick={openAddCategoryModal} className="fb-btn-cream text-xs">
                <FolderPlus className="h-4 w-4 text-[#E66B50]" />
                <span>Add Category</span>
              </button>
              <button type="button" onClick={() => openAddItemModal()} className="fb-btn-coral text-xs">
                <Plus className="h-4 w-4" />
                <span>Add First Item</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : visibleCategoryGroups.length === 0 ? (
        <div className="glass-card rounded-[28px] p-8 text-center space-y-2">
          <p className="font-display text-sm font-extrabold text-[#191817]">
            No items match your search or stock filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedCategoryId('all');
              setStockFilter('all');
            }}
            className="fb-btn-cream mt-2 text-xs"
          >
            Show All Items
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleCategoryGroups.map(({ category, items: catItems, totalInCategory }) => {
            const catOutCount = catItems.filter((i) => i.in_stock === false).length;

            return (
              <section
                key={category.id}
                className="glass-card rounded-[28px] p-4 sm:p-5 space-y-3.5"
              >
                {/* Category Section Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD5C5]/80 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-extrabold text-[#191817] sm:text-base">
                      {category.name}
                    </h3>
                    <span className="rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-0.5 text-[11px] font-bold text-[#191817] tabular-nums">
                      {catItems.length} {catItems.length === 1 ? 'item' : 'items'}
                    </span>
                    {catOutCount > 0 ? (
                      <span className="rounded-full border border-[#E66B50]/45 bg-[#FCEAE6] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#9E3520] tabular-nums">
                        {catOutCount} out of stock
                      </span>
                    ) : null}
                  </div>

                  {!category.virtual && canManage ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAddItemModal(category.id)}
                        className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50] hover:text-[#E66B50]"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#E66B50]" />
                        <span>Add Item</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCategoryModal(category)}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#F5F0E7] text-[#5C544D] transition hover:border-[#191817] hover:text-[#191817]"
                        title={`Rename ${category.name}`}
                        aria-label={`Rename ${category.name}`}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            type: 'category',
                            data: category,
                            itemCount: totalInCategory,
                          })
                        }
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E66B50]/35 bg-[#FCEAE6] text-[#9E3520] transition hover:bg-[#FAD7CF]"
                        title={`Delete ${category.name}`}
                        aria-label={`Delete ${category.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Items inside Category */}
                {catItems.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-dashed border-[#DFD5C5] bg-[#F5F0E7]/65 px-4 py-3 text-xs text-[#5C544D]">
                    <span>No items in {category.name} yet.</span>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => openAddItemModal(category.id)}
                        className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#E66B50] hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add first item</span>
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {catItems.map((item) => {
                      const isInStock = item.in_stock !== false;

                      return (
                        <div
                          key={item.id}
                          className={`flex flex-col gap-3 rounded-[22px] border p-3.5 transition sm:p-4 lg:flex-row lg:items-center lg:justify-between ${
                            isInStock
                              ? 'border-[#DFD5C5] bg-[#FFFFFF]'
                              : 'border-[#E66B50]/50 bg-[#FFF7F5]'
                          }`}
                        >
                          {/* Item Name & Notes */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                  isInStock ? 'bg-[#17593A]' : 'bg-[#D4583D]'
                                }`}
                                aria-hidden="true"
                              />
                              <h4 className="font-display text-sm font-extrabold text-[#191817] sm:text-[15px]">
                                {item.name}
                              </h4>
                            </div>
                            {item.notes ? (
                              <p className="mt-1 pl-4.5 text-xs text-[#5C544D]">{item.notes}</p>
                            ) : null}
                          </div>

                          {/* Quantity Stepper + Clear In Stock / Out of Stock Buttons + Edit/Delete */}
                          <div className="flex flex-wrap items-center justify-between gap-2.5 lg:justify-end">
                            {/* Quantity & Unit Pill with +/- */}
                            <div className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1">
                              {canManage ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={Number(item.quantity) <= 0}
                                    onClick={() => onAdjustItemQuantity(item, -1)}
                                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#FFFFFF] text-[#191817] shadow-xs transition hover:bg-[#EDE5D8] disabled:cursor-not-allowed disabled:opacity-40"
                                    aria-label={`Decrease ${item.name} quantity`}
                                    title="Decrease by 1"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openEditItemModal(item)}
                                    className="cursor-pointer px-2.5 text-center font-display text-xs font-extrabold text-[#191817] tabular-nums hover:text-[#E66B50] sm:text-sm"
                                    title="Tap to edit quantity or unit"
                                  >
                                    {formatQuantity(item.quantity)}{' '}
                                    <span className="font-bold text-[#5C544D]">{item.unit}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onAdjustItemQuantity(item, 1)}
                                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#FFFFFF] text-[#191817] shadow-xs transition hover:bg-[#EDE5D8]"
                                    aria-label={`Increase ${item.name} quantity`}
                                    title="Increase by 1"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              ) : (
                                <span className="px-3 py-1 text-center font-display text-xs font-extrabold text-[#191817] tabular-nums sm:text-sm">
                                  {formatQuantity(item.quantity)}{' '}
                                  <span className="font-bold text-[#5C544D]">{item.unit}</span>
                                </span>
                              )}
                            </div>

                            {/* Crystal-clear 1-tap In Stock / Out of Stock Switch */}
                            {canManage ? (
                              <div
                                role="group"
                                aria-label={`Stock status for ${item.name}`}
                                className="inline-flex rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isInStock) onSetItemStock(item, true);
                                  }}
                                  aria-pressed={isInStock}
                                  className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold transition ${
                                    isInStock
                                      ? 'bg-[#17593A] text-white shadow-sm'
                                      : 'text-[#5C544D] hover:text-[#17593A]'
                                  }`}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  <span>In Stock</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isInStock) onSetItemStock(item, false);
                                  }}
                                  aria-pressed={!isInStock}
                                  className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold transition ${
                                    !isInStock
                                      ? 'bg-[#D4583D] text-white shadow-sm'
                                      : 'text-[#5C544D] hover:text-[#9E3520]'
                                  }`}
                                >
                                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                                  <span>Out of Stock</span>
                                </button>
                              </div>
                            ) : (
                              <span
                                className={`inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold ${
                                  isInStock
                                    ? 'border border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A]'
                                    : 'border border-[#E66B50]/45 bg-[#FCEAE6] text-[#9E3520]'
                                }`}
                              >
                                {isInStock ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <span>{isInStock ? 'In Stock' : 'Out of Stock'}</span>
                              </span>
                            )}

                            {/* Edit & Delete */}
                            {canManage ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditItemModal(item)}
                                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8]"
                                  aria-label={`Edit ${item.name}`}
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span className="hidden sm:inline">Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget({ type: 'item', data: item })}
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E66B50]/35 bg-[#FCEAE6] text-[#9E3520] transition hover:bg-[#FAD7CF]"
                                  aria-label={`Delete ${item.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Add / Edit Category Modal */}
      <GlassModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        eyebrow="INVENTORY CATEGORY"
        title={editingCategory ? 'Rename Category' : 'Add New Category'}
        subtitle="Group similar kitchen supplies together so stock is quick to check."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <label
              htmlFor="inv-category-name"
              className="mb-1.5 block text-xs font-bold text-[#24211E]"
            >
              Category Name
            </label>
            <input
              id="inv-category-name"
              type="text"
              value={categoryNameInput}
              onChange={(e) => {
                setCategoryNameInput(e.target.value);
                if (categoryError) setCategoryError('');
              }}
              placeholder="e.g. Rice & Grains, Oil & Ghee, Packing"
              className="fb-input font-semibold"
              autoFocus
              required
            />
          </div>

          {!editingCategory && availableSuggestions.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[#5C544D]">Quick suggestions:</p>
              <div className="flex flex-wrap gap-1.5">
                {availableSuggestions.map((label) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setCategoryNameInput(label);
                      if (categoryError) setCategoryError('');
                    }}
                    className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#191817] transition hover:border-[#E66B50] hover:text-[#E66B50]"
                  >
                    + {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {categoryError ? (
            <p className="text-xs font-semibold text-[#D4583D]">{categoryError}</p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCategoryModalOpen(false)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={categoryBusy} className="fb-btn-coral text-xs">
              {categoryBusy
                ? 'Saving...'
                : editingCategory
                  ? 'Save Category'
                  : 'Add Category'}
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Add / Edit Item Modal */}
      <GlassModal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        eyebrow="KITCHEN INVENTORY ITEM"
        title={editingItem ? 'Edit Inventory Item' : 'Add Inventory Item'}
        subtitle="Set the category, item name, quantity unit (kg, unit, liter), and stock status."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          {/* Category Selection + Inline Create */}
          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="inv-item-category"
                className="text-xs font-extrabold text-[#191817]"
              >
                1. Category
              </label>
              <button
                type="button"
                onClick={() => setInlineNewCatOpen((v) => !v)}
                className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-bold text-[#E66B50] hover:border-[#E66B50]"
              >
                {inlineNewCatOpen ? 'Pick Existing' : '+ New Category'}
              </button>
            </div>

            {!inlineNewCatOpen && categories.length > 0 ? (
              <select
                id="inv-item-category"
                value={itemForm.category_id}
                onChange={(e) => setItemForm((f) => ({ ...f, category_id: e.target.value }))}
                className="fb-input font-bold"
                required
              >
                <option value="">Select a category...</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex gap-2">
                <input
                  id="inv-item-category"
                  type="text"
                  value={inlineNewCatName}
                  onChange={(e) => setInlineNewCatName(e.target.value)}
                  placeholder="Type new category (e.g. Vegetables)"
                  className="fb-input flex-1 text-xs font-semibold"
                />
                <button
                  type="button"
                  disabled={categoryBusy}
                  onClick={handleCreateInlineCategory}
                  className="fb-btn-charcoal shrink-0 px-4 text-xs"
                >
                  {categoryBusy ? 'Adding...' : 'Create'}
                </button>
              </div>
            )}
          </div>

          {/* Item Name */}
          <div>
            <label htmlFor="inv-item-name" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              2. Item Name
            </label>
            <input
              id="inv-item-name"
              type="text"
              value={itemForm.name}
              onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Basmati Rice, Cooking Oil, Water Bottles"
              className="fb-input font-semibold"
              required
            />
          </div>

          {/* Quantity & Unit */}
          <div className="space-y-2.5">
            <label
              htmlFor="inv-item-quantity"
              className="block text-xs font-bold text-[#24211E]"
            >
              3. Quantity &amp; Unit
            </label>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <input
                  id="inv-item-quantity"
                  type="number"
                  min="0"
                  step="any"
                  value={itemForm.quantity}
                  onChange={(e) => setItemForm((f) => ({ ...f, quantity: e.target.value }))}
                  placeholder="0"
                  className="fb-input text-base font-extrabold tabular-nums"
                  required
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                {UNIT_OPTIONS.map((opt) => {
                  const selected = itemForm.unit === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setItemForm((f) => ({ ...f, unit: opt.value }))}
                      title={opt.hint}
                      className={`min-h-[42px] flex-1 cursor-pointer rounded-[14px] border px-3 py-1.5 text-xs font-extrabold transition ${
                        selected
                          ? 'border-[#191817] bg-[#191817] text-[#F3B34F] shadow-sm'
                          : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#E66B50]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] text-[#5C544D]">
              Showing as:{' '}
              <strong className="text-[#191817] tabular-nums">
                {formatQuantity(itemForm.quantity || 0)} {itemForm.unit}
              </strong>
            </p>
          </div>

          {/* Stock Status Button Pair */}
          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-[#24211E]">4. Stock Status</span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setItemForm((f) => ({ ...f, in_stock: true }))}
                className={`flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[16px] border text-xs font-extrabold transition ${
                  itemForm.in_stock
                    ? 'border-[#17593A] bg-[#17593A] text-white shadow-sm'
                    : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#5C544D] hover:border-[#17593A] hover:text-[#17593A]'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>In Stock</span>
              </button>

              <button
                type="button"
                onClick={() => setItemForm((f) => ({ ...f, in_stock: false }))}
                className={`flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[16px] border text-xs font-extrabold transition ${
                  !itemForm.in_stock
                    ? 'border-[#D4583D] bg-[#D4583D] text-white shadow-sm'
                    : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#5C544D] hover:border-[#D4583D] hover:text-[#9E3520]'
                }`}
              >
                <XCircle className="h-4 w-4" />
                <span>Out of Stock</span>
              </button>
            </div>
          </div>

          {/* Optional Note */}
          <div>
            <label htmlFor="inv-item-notes" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Note (Optional)
            </label>
            <input
              id="inv-item-notes"
              type="text"
              value={itemForm.notes}
              onChange={(e) => setItemForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. 25 kg sacks, dry store rack"
              className="fb-input text-xs"
            />
          </div>

          {itemError ? <p className="text-xs font-semibold text-[#D4583D]">{itemError}</p> : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={itemBusy} className="fb-btn-coral text-xs">
              {itemBusy ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Item'}
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Delete Confirmation Modal */}
      <GlassModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget?.type === 'category' ? 'Delete Category?' : 'Delete Item?'}
        subtitle="You can always add it again later."
        maxWidth="max-w-md"
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <p className="text-sm text-[#24211E]">
              Are you sure you want to delete{' '}
              <strong>{deleteTarget.data?.name}</strong>?
              {deleteTarget.type === 'category' && deleteTarget.itemCount > 0 ? (
                <span className="mt-1.5 block text-xs font-semibold text-[#B64D36]">
                  This will also remove {deleteTarget.itemCount} item(s) inside this category.
                </span>
              ) : null}
            </p>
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
                onClick={handleConfirmDelete}
                className="fb-btn-coral text-xs"
              >
                {deleteBusy ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>
    </div>
  );
}
