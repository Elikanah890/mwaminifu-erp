'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Purchase, Supplier, Product, ReturnablePurchase, SupplierReturn } from '@/lib/types';
import { formatCurrency, formatDate, errorMessage } from '@/lib/format';
import { statusLabel } from '@/lib/i18n/labels';
import PageWrapper from '@/components/PageWrapper';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { Reveal } from '@/components/motion';
import Modal from '@/components/Modal';
import BarcodeScanner from '@/components/BarcodeScanner';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { usePermissions } from '@/lib/context/PermissionsContext';
import { Plus, PackageCheck, Banknote, X, ScanBarcode, RotateCcw } from 'lucide-react';

const statusTone: Record<string, 'green' | 'amber' | 'red' | 'gray' | 'teal' | 'navy'> = {
  DRAFT: 'gray', ORDERED: 'navy', PARTIALLY_RECEIVED: 'amber', RECEIVED: 'green', CANCELLED: 'red',
  PAID: 'green', PARTIAL: 'amber', UNPAID: 'red',
};

export default function PurchasesPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const { can } = usePermissions();
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [returns, setReturns] = useState<SupplierReturn[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({ supplierId: '', invoiceNo: '', tax: '', discount: '' });
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string; unitCost: string; unitConfigId: string }>>([]);

  const [receiveTarget, setReceiveTarget] = useState<Purchase | null>(null);
  const [receiveAll, setReceiveAll] = useState(true);
  const [payTarget, setPayTarget] = useState<Purchase | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'cash' });
  const [scanOpen, setScanOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Purchase | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [returnTarget, setReturnTarget] = useState<Purchase | null>(null);
  const [returnable, setReturnable] = useState<ReturnablePurchase | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState('');
  const [returnLoading, setReturnLoading] = useState(false);
  const [returning, setReturning] = useState(false);
  const [settleTarget, setSettleTarget] = useState<SupplierReturn | null>(null);
  const [settleNote, setSettleNote] = useState('');
  const [settling, setSettling] = useState(false);

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    Promise.all([
      apiClient.get<Purchase[]>(`/shops/${activeShopId}/purchases?limit=200`),
      apiClient.get<Supplier[]>(`/shops/${activeShopId}/suppliers?limit=200`),
      apiClient.get<Product[]>(`/shops/${activeShopId}/products?limit=300`),
      apiClient.get<SupplierReturn[]>(`/shops/${activeShopId}/supplier-returns?limit=100`),
    ])
      .then(([p, s, pr, r]) => {
        setPurchases(p.data ?? []);
        setSuppliers(s.data ?? []);
        setProducts(pr.data ?? []);
        setReturns(r.data ?? []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { load();   }, [activeShopId]);

  const addLine = () => setLines((prev) => [...prev, { productId: '', quantity: '1', unitCost: '', unitConfigId: '' }]);

  const productById = (id: string) => products.find((p) => p.id === id);
  const baseUnitsFor = (productId: string, unitConfigId: string) => {
    const cfg = productById(productId)?.unitConfigs?.find((c) => c.id === unitConfigId);
    return cfg ? cfg.baseUnits : 1;
  };

  const handleScan = async (barcode: string) => {
    setScanOpen(false);
    if (!barcode) return;
    try {
      const res = await apiClient.get<Product>(`/shops/${activeShopId}/products/by-barcode/${encodeURIComponent(barcode)}`);
      if (res.data) {
        setLines((prev) => [...prev, { productId: res.data!.id, quantity: '1', unitCost: String(res.data!.costPrice ?? 0), unitConfigId: '' }]);
        toast(res.data.name, 'success');
      } else {
        toast(t('noResults'), 'error');
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      toast(t('emptyCart'), 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/purchases`, {
        supplierId: form.supplierId || undefined,
        invoiceNo: form.invoiceNo || undefined,
        items: validLines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitCost: Number(l.unitCost) || 0,
          unitConfigId: l.unitConfigId || undefined,
          baseUnits: baseUnitsFor(l.productId, l.unitConfigId),
        })),
        tax: Number(form.tax) || 0,
        discount: Number(form.discount) || 0,
        status: 'ORDERED',
      });
      toast(t('purchaseRecorded'), 'success');
      setCreateOpen(false);
      setForm({ supplierId: '', invoiceNo: '', tax: '', discount: '' });
      setLines([]);
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitReceive = async () => {
    if (!receiveTarget) return;
    setSubmitting(true);
    try {
      await apiClient.post(`/purchases/${receiveTarget.id}/receive`, { receivedAll: receiveAll });
      toast(t('stockReceived'), 'success');
      setReceiveTarget(null);
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setSubmitting(true);
    try {
      await apiClient.post(`/purchases/${payTarget.id}/pay`, { amount: Number(payForm.amount), method: payForm.method });
      toast(t('paymentRecorded'), 'success');
      setPayTarget(null);
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openReturn = async (p: Purchase) => {
    setReturnTarget(p);
    setReturnable(null);
    setReturnQtys({});
    setReturnReason('');
    setReturnLoading(true);
    try {
      const res = await apiClient.get<ReturnablePurchase>(`/purchases/${p.id}/returnable`);
      setReturnable(res.data ?? null);
    } catch (err) {
      toast(errorMessage(err), 'error');
      setReturnTarget(null);
    } finally {
      setReturnLoading(false);
    }
  };

  const returnValue = returnable
    ? returnable.items.reduce((sum, line) => {
        const qty = Number(returnQtys[line.productId]) || 0;
        return sum + qty * (line.unitCost || 0);
      }, 0)
    : 0;

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget || !returnable) return;
    const reason = returnReason.trim();
    if (reason.length < 3) {
      toast(t('returnReasonRequired'), 'error');
      return;
    }
    const items = Object.entries(returnQtys)
      .map(([productId, qty]) => ({ productId, quantity: Number(qty) || 0 }))
      .filter((i) => i.quantity > 0);
    if (items.length === 0) {
      toast(t('returnNothingSelected'), 'error');
      return;
    }
    for (const item of items) {
      const line = returnable.items.find((l) => l.productId === item.productId);
      if (!line || item.quantity > line.remainingQuantity + 1e-9) {
        toast(t('returnExceedsRemaining'), 'error');
        return;
      }
    }

    setReturning(true);
    try {
      await apiClient.post(`/purchases/${returnTarget.id}/return`, { reason, items });
      toast(t('returnRecorded'), 'success');
      setReturnTarget(null);
      setReturnable(null);
      setReturnQtys({});
      setReturnReason('');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setReturning(false);
    }
  };

  const submitSettle = async () => {
    if (!settleTarget) return;
    setSettling(true);
    try {
      await apiClient.post(`/supplier-returns/${settleTarget.id}/settle`, { note: settleNote.trim() || undefined });
      toast(t('creditSettled'), 'success');
      setSettleTarget(null);
      setSettleNote('');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSettling(false);
    }
  };

  const cancelBlockReason = (p: Purchase): string | null => {
    if (p.status === 'CANCELLED') return t('alreadyCancelled');
    if (p.status === 'RECEIVED' || p.status === 'PARTIALLY_RECEIVED') return t('cannotCancelReceived');
    if ((p.amountPaid ?? 0) > 0 || p.paymentStatus === 'PARTIAL' || p.paymentStatus === 'PAID') return t('cannotCancelPaid');
    return null;
  };

  const cancelPurchase = async () => {
    if (!cancelTarget || cancelBlockReason(cancelTarget)) return;
    setCancelling(true);
    try {
      await apiClient.put(`/purchases/${cancelTarget.id}/cancel`, { reason: cancelReason.trim() || undefined });
      toast(t('cancelledSuccessfully'), 'success');
      setCancelTarget(null);
      setCancelReason('');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <PageWrapper
      title={t('purchases')}
      description={t('purchases')}
      breadcrumb={[t('businessOwner'), t('inventory'), t('purchases')]}
      actions={<button onClick={() => setCreateOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addPurchase')}</button>}
    >
      {shopLoading || loading ? (
        <SkeletonTable rows={8} />
      ) : purchases.length === 0 ? (
        <Reveal><div className="surface-card"><EmptyState
          icon={<PackageCheck size={22} />}
          title={t('noPurchasesYet')}
          description={t('noPurchasesDesc')}
          action={<button onClick={() => setCreateOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addPurchase')}</button>}
        /></div></Reveal>
      ) : (
        <Reveal><div className="surface-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
              <tr>
                <th className="px-4 py-3">{t('invoiceNo')}</th>
                <th className="px-4 py-3">{t('supplier')}</th>
                <th className="px-4 py-3">{t('date')}</th>
                <th className="px-4 py-3 text-right">{t('total')}</th>
                <th className="px-4 py-3 text-right">{t('paid')}</th>
                <th className="px-4 py-3 text-right">{t('returned')}</th>
                <th className="px-4 py-3">{t('status')}</th>
                <th className="px-4 py-3">{t('payment')}</th>
                <th className="px-4 py-3 text-right">{t('actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-muted transition-colors hover:shadow-[inset_3px_0_0_var(--secondary)]">
                  <td className="px-4 py-3 font-medium text-foreground">{p.invoiceNo ?? '-'}</td>
                  <td className="px-4 py-3 text-muted-foreground">{p.supplier?.name ?? '-'}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(p.date)}</td>
                  <td className="px-4 py-3 text-right font-semibold">{formatCurrency(p.total)}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(p.amountPaid)}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(p.returnedValue ?? 0)}</td>
                  <td className="px-4 py-3"><Pill tone={statusTone[p.status] ?? 'gray'}>{statusLabel(t, p.status)}</Pill></td>
                  <td className="px-4 py-3"><Pill tone={statusTone[p.paymentStatus] ?? 'gray'}>{statusLabel(t, p.paymentStatus)}</Pill></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {can('purchases:create') && (p.status === 'ORDERED' || p.status === 'PARTIALLY_RECEIVED') && (
                      <button onClick={() => { setReceiveTarget(p); setReceiveAll(true); }} className="text-xs font-medium text-secondary hover:underline inline-flex items-center gap-1 mr-3"><PackageCheck size={13} /> {t('receiveStock')}</button>
                    )}
                    {can('purchases:approve') && (p.status === 'RECEIVED' || p.status === 'PARTIALLY_RECEIVED') && (p.returnedValue ?? 0) < p.total - 0.001 && (
                      <button onClick={() => openReturn(p)} className="text-xs font-medium text-warning hover:underline inline-flex items-center gap-1 mr-3"><RotateCcw size={13} /> {t('returnToSupplier')}</button>
                    )}
                    {can('purchases:approve') && p.paymentStatus !== 'PAID' && p.status !== 'CANCELLED' && (
                      <button onClick={() => { setPayTarget(p); setPayForm({ amount: String(p.total - p.amountPaid), method: 'cash' }); }} className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 mr-3"><Banknote size={13} /> {t('recordPayment')}</button>
                    )}
                    {can('purchases:approve') && (p.status === 'DRAFT' || p.status === 'ORDERED') && (
                      <button onClick={() => { setCancelTarget(p); setCancelReason(''); }} className="text-xs font-medium text-danger hover:underline inline-flex items-center gap-1"><X size={13} /> {t('cancel')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></Reveal>
      )}

      {/* Supplier returns history */}
      <Reveal className="mt-6">
        <div className="surface-card p-4">
          <h2 className="mb-3 text-lg font-semibold text-foreground">{t('purchaseReturns')}</h2>
          {returns.length === 0 ? (
            <EmptyState message={t('noReturnsYet')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-subtle-foreground">
                  <tr>
                    <th className="px-3 py-2">{t('invoiceNo')}</th>
                    <th className="px-3 py-2">{t('date')}</th>
                    <th className="px-3 py-2">{t('supplier')}</th>
                    <th className="px-3 py-2">{t('purchase')}</th>
                    <th className="px-3 py-2 text-right">{t('returnValue')}</th>
                    <th className="px-3 py-2 text-right">{t('supplierCredit')}</th>
                    <th className="px-3 py-2">{t('refundStatus')}</th>
                    <th className="px-3 py-2 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {returns.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-medium text-foreground">{r.reference}</td>
                      <td className="px-3 py-2 text-muted-foreground">{formatDate(r.createdAt)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{r.supplier?.name ?? '—'}</td>
                      <td className="px-3 py-2 text-muted-foreground">{r.purchase?.invoiceNo ?? '—'}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatCurrency(r.totalValue)}</td>
                      <td className="px-3 py-2 text-right text-secondary">{formatCurrency(r.creditAmount)}</td>
                      <td className="px-3 py-2">
                        <Pill tone={r.refundStatus === 'PENDING' ? 'amber' : r.refundStatus === 'SETTLED' ? 'green' : 'gray'}>
                          {r.refundStatus === 'PENDING' ? t('refundPending') : r.refundStatus === 'SETTLED' ? t('approved') : t('noRefundDue')}
                        </Pill>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {can('purchases:approve') && r.refundStatus === 'PENDING' && r.creditAmount > 0 && (
                          <button onClick={() => { setSettleTarget(r); setSettleNote(''); }} className="text-xs font-medium text-secondary hover:underline">
                            {t('settleCredit')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Reveal>

      {/* Create purchase */}
      <Modal open={createOpen} title={t('addPurchase')} onClose={() => setCreateOpen(false)} wide>
        <form onSubmit={submitCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('supplier')}</label>
              <select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="input-field">
                <option value="">—</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('invoiceNo')}</label>
              <input value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })} className="input-field" />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-foreground">{t('items')}</label>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setScanOpen(true)} className="text-xs font-medium text-secondary hover:underline inline-flex items-center gap-1"><ScanBarcode size={13} /> {t('scan')}</button>
                <button type="button" onClick={addLine} className="text-xs font-medium text-secondary hover:underline">+ {t('add')}</button>
              </div>
            </div>
            {lines.length === 0 && <p className="text-xs text-subtle-foreground">{t('emptyCart')}</p>}
            <div className="space-y-2">
              {lines.map((l, i) => {
                const prod = productById(l.productId);
                const configs = prod?.unitConfigs ?? [];
                return (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    className="input-field col-span-4"
                    value={l.productId}
                    onChange={(e) => {
                      const p = productById(e.target.value);
                      setLines((prev) => prev.map((x, j) => (j === i ? { ...x, productId: e.target.value, unitConfigId: '', unitCost: p ? String(p.costPrice ?? 0) : x.unitCost } : x)));
                    }}
                  >
                    <option value="">—</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  {configs.length > 0 ? (
                    <select
                      className="input-field col-span-3"
                      value={l.unitConfigId}
                      onChange={(e) => {
                        const cfg = configs.find((c) => c.id === e.target.value);
                        const cost = cfg ? (prod?.costPrice ?? 0) * cfg.baseUnits : (prod?.costPrice ?? 0);
                        setLines((prev) => prev.map((x, j) => (j === i ? { ...x, unitConfigId: e.target.value, unitCost: String(cost) } : x)));
                      }}
                    >
                      <option value="">{prod?.baseUnitName ?? prod?.unit} (1×)</option>
                      {configs.map((c) => <option key={c.id} value={c.id}>{c.unitName} ({c.baseUnits}×)</option>)}
                    </select>
                  ) : (
                    <div className="col-span-3 text-xs text-subtle-foreground self-center px-2">{prod?.baseUnitName ?? prod?.unit ?? ''}</div>
                  )}
                  <input type="number" min={1} placeholder={t('quantity')} className="input-field col-span-2" value={l.quantity} onChange={(e) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                  <input type="number" min={0} placeholder={t('costPrice')} className="input-field col-span-2" value={l.unitCost} onChange={(e) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, unitCost: e.target.value } : x)))} />
                  <button type="button" onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))} className="col-span-1 text-danger">×</button>
                </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('tax')}</label>
              <input type="number" min={0} value={form.tax} onChange={(e) => setForm({ ...form, tax: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('discount')}</label>
              <input type="number" min={0} value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} className="input-field" />
            </div>
          </div>

          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('loading') : t('save')}</button>
        </form>
      </Modal>

      {/* Receive stock */}
      <Modal open={!!receiveTarget} title={t('receiveStock')} onClose={() => setReceiveTarget(null)}>
        <p className="text-sm text-muted-foreground mb-4">{receiveTarget?.invoiceNo ?? ''} — {receiveTarget?.supplier?.name ?? ''}</p>
        <label className="flex items-center gap-2 text-sm mb-4">
          <input type="checkbox" checked={receiveAll} onChange={(e) => setReceiveAll(e.target.checked)} />
          {t('all')} ({receiveTarget?.items?.length ?? 0} {t('items')})
        </label>
        <button onClick={submitReceive} disabled={submitting} className="btn-teal w-full">{submitting ? t('loading') : t('receiveStock')}</button>
      </Modal>

      {/* Pay purchase */}
      <Modal open={!!payTarget} title={t('recordPayment')} onClose={() => setPayTarget(null)}>
        <form onSubmit={submitPay} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('amount')}</label>
            <input required type="number" min={0} value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('method')}</label>
            <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })} className="input-field">
              <option value="cash">{t('cash')}</option>
              <option value="bank">{t('bank')}</option>
              <option value="mobile">{t('mobileMoney')}</option>
            </select>
          </div>
          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('loading') : t('save')}</button>
        </form>
      </Modal>

      {/* Cancel purchase confirmation */}
      <Modal open={!!cancelTarget} title={t('cancelPurchaseTitle')} onClose={() => setCancelTarget(null)}>
        {cancelTarget && (
          <div className="space-y-4">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t('invoiceNo')}</dt>
                <dd className="font-medium text-foreground">{cancelTarget.invoiceNo ?? cancelTarget.id}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t('supplier')}</dt>
                <dd className="font-medium text-foreground">{cancelTarget.supplier?.name ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t('total')}</dt>
                <dd className="font-semibold text-foreground">{formatCurrency(cancelTarget.total)}</dd>
              </div>
            </dl>

            {cancelBlockReason(cancelTarget) ? (
              <div className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-sm text-danger">
                {cancelBlockReason(cancelTarget)}
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">{t('cancelPurchaseExplain')}</p>
                <div>
                  <label className="mb-1 block text-sm font-medium text-foreground">{t('cancelReasonLabel')}</label>
                  <textarea
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="input-field min-h-[72px]"
                  />
                </div>
              </>
            )}

            <div className="flex gap-3">
              <button onClick={() => setCancelTarget(null)} className="btn-outline flex-1">{t('close')}</button>
              {!cancelBlockReason(cancelTarget) && (
                <button
                  onClick={cancelPurchase}
                  disabled={cancelling}
                  className="flex-1 rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {cancelling ? t('loading') : t('cancelPurchaseConfirm')}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Return to supplier */}
      <Modal open={!!returnTarget} title={t('returnToSupplier')} onClose={() => setReturnTarget(null)} wide>
        {returnLoading || !returnable ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : (
          <form onSubmit={submitReturn} className="space-y-4">
            <dl className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-subtle-foreground">{t('invoiceNo')}</dt>
                <dd className="font-medium text-foreground">{returnable.purchase.invoiceNo ?? returnable.purchase.id}</dd>
              </div>
              <div>
                <dt className="text-subtle-foreground">{t('supplier')}</dt>
                <dd className="font-medium text-foreground">{returnable.purchase.supplier?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-subtle-foreground">{t('total')}</dt>
                <dd className="font-medium text-foreground">{formatCurrency(returnable.purchase.total)}</dd>
              </div>
            </dl>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-left text-xs uppercase tracking-wider text-subtle-foreground">
                  <tr>
                    <th className="px-3 py-2">{t('products')}</th>
                    <th className="px-3 py-2 text-right">{t('receivedQuantity')}</th>
                    <th className="px-3 py-2 text-right">{t('returnedQuantity')}</th>
                    <th className="px-3 py-2 text-right">{t('remainingQuantity')}</th>
                    <th className="px-3 py-2 text-right">{t('returnQuantity')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {returnable.items.filter((line) => line.remainingQuantity > 0).map((line) => (
                    <tr key={line.productId}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-foreground">{line.name ?? line.productId}</p>
                        <p className="text-xs text-subtle-foreground">{formatCurrency(line.unitCost)} / {line.unitName ?? 'unit'}</p>
                      </td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{line.receivedQuantity}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{line.returnedQuantity}</td>
                      <td className="px-3 py-2 text-right font-medium">{line.remainingQuantity}</td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={line.remainingQuantity}
                          step="any"
                          value={returnQtys[line.productId] ?? ''}
                          onChange={(e) => setReturnQtys((prev) => ({ ...prev, [line.productId]: e.target.value }))}
                          className="input-field w-24 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{t('returnReason')}</label>
              <textarea
                required
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="input-field min-h-[72px]"
              />
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{t('returnValue')}</span>
              <span className="text-base font-semibold text-secondary">{formatCurrency(returnValue)}</span>
            </div>

            <div className="flex gap-3">
              <button type="button" onClick={() => setReturnTarget(null)} className="btn-outline flex-1">{t('cancel')}</button>
              <button type="submit" disabled={returning || returnValue <= 0} className="btn-navy flex-1 disabled:opacity-50">
                {returning ? t('loading') : t('confirmReturn')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!settleTarget} title={t('settleCreditTitle')} onClose={() => setSettleTarget(null)}>
        {settleTarget && (
          <div className="space-y-4">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t('reference')}</dt>
                <dd className="font-medium text-foreground">{settleTarget.reference}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t('supplierCredit')}</dt>
                <dd className="font-semibold text-foreground">{formatCurrency(settleTarget.creditAmount)}</dd>
              </div>
            </dl>
            <p className="text-sm text-muted-foreground">{t('settleCreditExplain')}</p>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{t('settlementNote')}</label>
              <textarea value={settleNote} onChange={(e) => setSettleNote(e.target.value)} className="input-field min-h-[72px]" />
            </div>
            <div className="flex gap-3">
              <button onClick={() => setSettleTarget(null)} className="btn-outline flex-1">{t('cancel')}</button>
              <button onClick={submitSettle} disabled={settling} className="btn-navy flex-1 disabled:opacity-50">
                {settling ? t('loading') : t('settleCreditConfirm')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <BarcodeScanner open={scanOpen} onClose={() => setScanOpen(false)} onScan={handleScan} />
    </PageWrapper>
  );
}
