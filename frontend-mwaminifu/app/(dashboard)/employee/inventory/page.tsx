'use client';

import { useEffect, useRef, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Product, Category } from '@/lib/types';
import { formatCurrency, errorMessage, formatUnitName } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { Reveal } from '@/components/motion';
import StatusBadge from '@/components/StatusBadge';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { Search, Lock, Plus, Package } from 'lucide-react';
import { usePermissions } from '@/lib/context/PermissionsContext';
import { productCategoryLabel, damageTypeLabel } from '@/lib/i18n/labels';
import AccessDenied from '@/components/AccessDenied';

export default function EmployeeInventoryPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t, locale } = useI18n();
  const { can, loading: permsLoading } = usePermissions();
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const requestSeq = useRef(0);
  const loadedShopRef = useRef<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [damageTarget, setDamageTarget] = useState<Product | null>(null);
  const [damageForm, setDamageForm] = useState({ quantity: '1', damageType: 'Broken', notes: '', imageUrl: '' });
  const [damageSaving, setDamageSaving] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustForm, setAdjustForm] = useState({ quantityChange: '', reason: 'Stock count correction' });
  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [editForm, setEditForm] = useState({ name: '', description: '' });
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: '',
    categoryId: '',
    barcode: '',
    costPrice: '',
    sellingPrice: '',
    maxDiscountType: 'PERCENT',
    maxDiscountValue: '',
    stockQuantity: '',
    reorderLevel: '10',
    baseUnitName: 'piece',
  });

  const allowed = can('inventory:view') || can('products:view') || can('products:create');

  useEffect(() => {
    if (!activeShopId || !allowed) return;
    const seq = ++requestSeq.current;
    // Only show the skeleton on the first load for a shop. Searching or
    // refreshing after a product is added keeps the current list on screen.
    if (loadedShopRef.current !== activeShopId) setLoading(true);
    const timer = setTimeout(() => {
      const q = search ? `&search=${encodeURIComponent(search)}` : '';
      apiClient.get<Product[]>(`/shops/${activeShopId}/products?limit=200&compact=1${q}`)
        .then((res) => {
          if (seq !== requestSeq.current) return;
          setProducts(res.data ?? []);
          setError('');
        })
        .catch((err) => {
          if (seq === requestSeq.current) setError(errorMessage(err));
        })
        .finally(() => {
          if (seq !== requestSeq.current) return;
          loadedShopRef.current = activeShopId;
          setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [activeShopId, search, allowed, refreshKey]);

  useEffect(() => {
    if (!activeShopId || !allowed) return;
    apiClient
      .get<Category[]>(`/shops/${activeShopId}/categories`)
      .then((res) => setCategories(res.data ?? []))
      .catch(() => setCategories([]));
  }, [activeShopId, allowed]);

  if (permsLoading) {
    return <PageWrapper title={t('stockLookup')}><SkeletonTable rows={6} /></PageWrapper>;
  }
  if (!allowed) {
    return <PageWrapper title={t('stockLookup')}><AccessDenied /></PageWrapper>;
  }

  const submitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post<Product>(`/shops/${activeShopId}/products`, {
        name: form.name.trim(),
        categoryId: form.categoryId || undefined,
        barcode: form.barcode.trim() || undefined,
        costPrice: Number(form.costPrice) || 0,
        sellingPrice: Number(form.sellingPrice) || 0,
        ...(can('products:discount') ? { maxDiscountType: form.maxDiscountType, maxDiscountValue: Number(form.maxDiscountValue) || 0 } : {}),
        stockQuantity: 0,
        reorderLevel: form.reorderLevel === '' ? undefined : Number(form.reorderLevel),
        baseUnitName: form.baseUnitName.trim() || 'piece',
      });
      const created = res.data;
      // Show the new product immediately instead of waiting for the full list
      // to reload; a background refresh then reconciles it with the server.
      if (created && !search) {
        const category = categories.find((c) => c.id === form.categoryId);
        setProducts((prev) => [
          { ...created, category: created.category ?? (category ? { id: category.id, name: category.name } : null) },
          ...prev.filter((p) => p.id !== created.id),
        ]);
      }
      toast(t('productAddedSuccess'), 'success');
      setAddOpen(false);
      setForm({
        name: '',
        categoryId: '',
        barcode: '',
        costPrice: '',
        sellingPrice: '',
        maxDiscountType: 'PERCENT',
        maxDiscountValue: '',
        stockQuantity: '',
        reorderLevel: '10',
        baseUnitName: 'piece',
      });
      setRefreshKey((v) => v + 1);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId || !adjustTarget) return;
    try {
      await apiClient.post(`/products/${adjustTarget.id}/adjust-stock`, {
        quantityChange: Number(adjustForm.quantityChange),
        reason: adjustForm.reason,
      });
      toast(t('creditRequestSent'), 'success');
      setAdjustTarget(null);
      setRefreshKey((v) => v + 1);
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await apiClient.put(`/products/${editTarget.id}`, { name: editForm.name, description: editForm.description });
      toast(t('savedChanges'), 'success');
      setEditTarget(null);
      setRefreshKey((v) => v + 1);
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const submitDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId || !damageTarget) return;
    setDamageSaving(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/damage-reports`, {
        productId: damageTarget.id,
        quantity: Number(damageForm.quantity),
        damageType: damageForm.damageType,
        notes: damageForm.notes || undefined,
        imageUrl: damageForm.imageUrl || undefined,
      });
      toast(t('damageReported'), 'success');
      setDamageTarget(null);
      setRefreshKey((v) => v + 1);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setDamageSaving(false); }
  };

  return (
    <PageWrapper
      title={t('stockLookup')}
      description={t('inventory')}
      breadcrumb={[t('employeePortal'), t('inventory')]}
      actions={can('products:create') ? <button onClick={() => setAddOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addProduct')}</button> : undefined}
    >
      <Reveal className="mb-4">
        <div className="surface-card p-4">
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Lock size={16} className="text-secondary" />
            {t('inventory')} — {t('view')}
          </div>
        </div>
      </Reveal>

      <Reveal className="mb-6">
        <div className="surface-card p-4">
          <div className="relative max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${t('search')}...`} className="input-field pl-9" />
          </div>
        </div>
      </Reveal>

      {error && <div className="bg-danger/10 border border-danger/25 text-danger px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}

      {shopLoading || loading ? (
        <SkeletonTable rows={6} />
      ) : products.length === 0 ? (
        <Reveal><div className="surface-card"><EmptyState
          icon={<Package size={22} />}
          title={t('noProductsYet')}
          description={t('noProductsDesc')}
          action={can('products:create') ? <button onClick={() => setAddOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addProduct')}</button> : undefined}
        /></div></Reveal>
      ) : (
        <Reveal>
          <div className="surface-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('products')}</th>
                  <th className="px-4 py-3 font-semibold">{t('category')}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t('sellingPrice')}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t('quantityInStock')}</th>
                  <th className="px-4 py-3 font-semibold">{t('status')}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t('actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-muted transition-colors hover:shadow-[inset_3px_0_0_var(--secondary)]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{p.name}</p>
                      <p className="text-xs text-subtle-foreground">{p.sku ?? '-'} · {formatUnitName(p.unit)}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{productCategoryLabel(locale, p.category?.name)}</td>
                    <td className="px-4 py-3 text-right font-medium text-foreground">{formatCurrency(p.sellingPrice)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{p.stockQuantity}</td>
                    <td className="px-4 py-3"><StatusBadge active={p.stockQuantity > p.reorderLevel} activeLabel={t('inStock')} inactiveLabel={t('lowStock')} /></td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      {can('products:update') && <button onClick={() => { setEditTarget(p); setEditForm({ name: p.name, description: '' }); }} className="text-xs font-medium text-primary hover:underline">{t('edit')}</button>}
                      {can('inventory:adjust') && <button onClick={() => { setAdjustTarget(p); setAdjustForm({ quantityChange: '', reason: 'Stock count correction' }); }} className="text-xs font-medium text-secondary hover:underline">{t('adjustStock')}</button>}
                      {can('damage:report') && <button onClick={() => { setDamageTarget(p); setDamageForm({ quantity: '1', damageType: 'Broken', notes: '', imageUrl: '' }); }} className="text-xs font-medium text-danger hover:underline">{t('reportDamage')}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      )}
      <Modal open={addOpen} title={t('addProduct')} onClose={() => setAddOpen(false)}>
        <form onSubmit={submitProduct} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('name')}</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('category')}</label>
              <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="input-field">
                <option value="">—</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{productCategoryLabel(locale, c.name)}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('unitLabel')}</label>
              <input value={form.baseUnitName} onChange={(e) => setForm({ ...form, baseUnitName: e.target.value })} className="input-field" placeholder={t('unitPlaceholder')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('costPrice')}</label>
              <input required type="number" min={0} value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('sellingPrice')}</label>
              <input required type="number" min={0} value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} className="input-field" />
            </div>
          </div>
          {can('products:discount') && (
            <div className="space-y-2">
              <label className="block text-sm font-medium text-foreground mb-1">{t('maxDiscount')}</label>
              <div className="grid grid-cols-2 gap-2">
                <select value={form.maxDiscountType} onChange={(e) => setForm({ ...form, maxDiscountType: e.target.value })} className="input-field">
                  <option value="PERCENT">{t('percentOption')}</option>
                  <option value="AMOUNT">{t('amountOption')}</option>
                </select>
                <input type="number" min={0} max={form.maxDiscountType === 'PERCENT' ? 100 : undefined} value={form.maxDiscountValue} onChange={(e) => setForm({ ...form, maxDiscountValue: e.target.value })} className="input-field" />
              </div>
              <p className="text-[11px] text-subtle-foreground">{t('maxDiscountHint')}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <p className="text-xs text-muted-foreground sm:col-span-2">{t('stockFromPurchasesHint')}</p>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('reorderLevel')}</label>
              <input type="number" min={0} value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} className="input-field" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('barcode')}</label>
            <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="input-field" placeholder="1234567890128" />
          </div>
          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('saving') : t('addProduct')}</button>
        </form>
      </Modal>
      <Modal open={!!adjustTarget} title={`${t('adjustStock')} — ${adjustTarget?.name ?? ''}`} onClose={() => setAdjustTarget(null)}>
        <form onSubmit={submitAdjust} className="space-y-3">
          <input required type="number" value={adjustForm.quantityChange} onChange={(e) => setAdjustForm({ ...adjustForm, quantityChange: e.target.value })} className="input-field" placeholder={t('quantity')} />
          <select value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} className="input-field">
            <option value="Stock count correction">{t('stockCountCorrection')}</option><option value="Damaged">{t('damaged')}</option><option value="Expired">{t('expired')}</option><option value="Theft / loss">{t('theftLoss')}</option><option value="Other">{t('other')}</option>
          </select>
          <button type="submit" className="btn-navy w-full">{t('save')}</button>
        </form>
      </Modal>

      <Modal open={!!editTarget} title={`${t('edit')} — ${editTarget?.name ?? ''}`} onClose={() => setEditTarget(null)}>
        <form onSubmit={submitEdit} className="space-y-3">
          <input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="input-field" />
          <input value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} className="input-field" placeholder={t('description')} />
          <button type="submit" className="btn-navy w-full">{t('save')}</button>
        </form>
      </Modal>

      <Modal open={!!damageTarget} title={`${t('reportDamage')} — ${damageTarget?.name ?? ''}`} onClose={() => setDamageTarget(null)}>
        <form onSubmit={submitDamage} className="space-y-3">
          <input required type="number" min={1} max={damageTarget?.stockQuantity} value={damageForm.quantity} onChange={(e) => setDamageForm({ ...damageForm, quantity: e.target.value })} className="input-field" placeholder={t('quantity')} />
          <select value={damageForm.damageType} onChange={(e) => setDamageForm({ ...damageForm, damageType: e.target.value })} className="input-field">
            <option value="Broken">{damageTypeLabel(locale, 'Broken')}</option><option value="Wet">{damageTypeLabel(locale, 'Wet')}</option><option value="Factory defect">{damageTypeLabel(locale, 'Factory defect')}</option><option value="Other">{damageTypeLabel(locale, 'Other')}</option>
          </select>
          <input value={damageForm.notes} onChange={(e) => setDamageForm({ ...damageForm, notes: e.target.value })} className="input-field" placeholder={t('notes')} />
          <input value={damageForm.imageUrl} onChange={(e) => setDamageForm({ ...damageForm, imageUrl: e.target.value })} className="input-field" placeholder={t('photoOptional')} />
          <button type="submit" disabled={damageSaving} className="btn-navy w-full">{damageSaving ? t('loading') : t('save')}</button>
        </form>
      </Modal>
    </PageWrapper>
  );
}
