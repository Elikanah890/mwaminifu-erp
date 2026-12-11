'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { usePermissions } from '@/lib/context/PermissionsContext';
import { Product, Supplier } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import { paymentMethodLabel } from '@/lib/i18n/labels';
import PageWrapper from '@/components/PageWrapper';
import Modal from '@/components/Modal';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { useToast } from '@/components/Toast';
import { Plus, Banknote } from 'lucide-react';

type PurchaseRow = {
  id: string; type?: string; invoiceNo?: string | null; description?: string | null; date: string;
  supplier?: { name: string } | null; total: number; amountPaid: number; paymentStatus: string; status: string;
  items?: Array<{ productId: string; quantity: number; receivedQuantity?: number; returnedQuantity?: number; name?: string }>;
};
type Row = { productId: string; quantity: string; unitCost: string; expiryDate: string };
const METHODS = ['cash', 'mpesa', 'tigo', 'airtel', 'halopesa', 'mixx', 'card', 'bank'];
const todayInput = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nowTime = () => new Date().toTimeString().slice(0, 5);

export default function PurchasesManager() {
  const { activeShopId, loading: shopLoading } = useShop();
  const searchParams = useSearchParams();
  const prefillDone = useRef(false);
  const { t } = useI18n();
  const { can } = usePermissions();
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [payTarget, setPayTarget] = useState<PurchaseRow | null>(null);
  const [pay, setPay] = useState({ amount: '', method: 'cash', date: todayInput(), time: nowTime(), reference: '' });
  const [form, setForm] = useState({
    type: 'STOCK', supplierId: '', invoiceNo: '', description: '', amount: '', receiveNow: true,
    paymentMethod: 'cash', amountPaid: '', paymentDate: todayInput(), paymentTime: nowTime(), paymentReference: '',
  });
  const [rows, setRows] = useState<Row[]>([{ productId: '', quantity: '1', unitCost: '', expiryDate: '' }]);
  const [newProduct, setNewProduct] = useState({ open: false, name: '', cost: '', selling: '', qty: '1' });

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    Promise.all([
      apiClient.get<Product[]>(`/shops/${activeShopId}/products?limit=200`),
      apiClient.get<Supplier[]>(`/shops/${activeShopId}/suppliers?limit=200`).catch(() => ({ data: [] })),
      apiClient.get<PurchaseRow[]>(`/shops/${activeShopId}/purchases?limit=200${filter ? `&type=${filter}` : ''}`),
    ])
      .then(([p, s, purchasesRes]) => { setProducts(p.data ?? []); setSuppliers((s.data as Supplier[]) ?? []); setPurchases(purchasesRes.data ?? []); })
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeShopId, filter]);

  useEffect(() => {
    if (prefillDone.current || !products.length) return;
    const productId = searchParams.get('productId');
    if (!productId) return;
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    prefillDone.current = true;
    const supplierId = searchParams.get('supplierId') || '';
    const qty = searchParams.get('qty') || '1';
    setRows([{ productId: product.id, quantity: qty, unitCost: String(product.costPrice || ''), expiryDate: '' }]);
    setForm((prev) => ({ ...prev, type: 'STOCK', supplierId }));
    setOpen(true);
  }, [products, searchParams]);

  const stockTotal = useMemo(() => rows.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unitCost) || 0), 0), [rows]);
  const total = form.type === 'STOCK' ? stockTotal : Number(form.amount) || 0;

  const reset = () => {
    setForm({ type: 'STOCK', supplierId: '', invoiceNo: '', description: '', amount: '', receiveNow: true, paymentMethod: 'cash', amountPaid: '', paymentDate: todayInput(), paymentTime: nowTime(), paymentReference: '' });
    setRows([{ productId: '', quantity: '1', unitCost: '', expiryDate: '' }]);
    setNewProduct({ open: false, name: '', cost: '', selling: '', qty: '1' });
  };

  const createNewProduct = async () => {
    if (!activeShopId || !newProduct.name.trim()) return;
    try {
      const res = await apiClient.post<Product>(`/shops/${activeShopId}/products`, {
        name: newProduct.name.trim(), costPrice: Number(newProduct.cost) || 0, sellingPrice: Number(newProduct.selling) || 0, stockQuantity: 0, baseUnitName: 'piece',
      });
      const product = res.data;
      if (product) {
        setProducts((prev) => [product, ...prev]);
        setRows((prev) => [...prev.filter((r) => r.productId), { productId: product.id, quantity: newProduct.qty || '1', unitCost: newProduct.cost || String(product.costPrice || ''), expiryDate: '' }]);
        setNewProduct({ open: false, name: '', cost: '', selling: '', qty: '1' });
        toast(t('productAddedSuccess'), 'success');
      }
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId) return;
    setSubmitting(true);
    try {
      const paymentDate = new Date(`${form.paymentDate}T${form.paymentTime || '00:00'}:00`).toISOString();
      const body: Record<string, unknown> = {
        type: form.type, supplierId: form.supplierId || undefined, invoiceNo: form.invoiceNo || undefined,
        description: form.description || undefined, receiveNow: form.receiveNow, paymentMethod: form.paymentMethod,
        paymentDate, paymentReference: form.paymentReference || undefined,
      };
      if (form.type === 'STOCK') {
        const items = rows.filter((r) => r.productId && Number(r.quantity) > 0);
        if (items.length === 0) throw new Error(t('addAtLeastOneItem'));
        body.items = items.map((r) => ({ productId: r.productId, quantity: Number(r.quantity), unitCost: Number(r.unitCost) || 0, ...(r.expiryDate ? { expiryDate: r.expiryDate } : {}) }));
        body.amountPaid = Number(form.amountPaid || stockTotal);
      } else {
        body.amount = Number(form.amount) || 0;
        if (!body.amount) throw new Error(t('amountRequired'));
        body.amountPaid = Number(form.amountPaid || form.amount) || 0;
      }
      await apiClient.post(`/shops/${activeShopId}/purchases`, body);
      toast(t('purchaseRecorded'), 'success');
      setOpen(false); reset(); load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSubmitting(false); }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      await apiClient.post(`/purchases/${payTarget.id}/pay`, {
        amount: Number(pay.amount), method: pay.method, date: new Date(`${pay.date}T${pay.time || '00:00'}:00`).toISOString(), reference: pay.reference || undefined,
      });
      toast(t('paymentRecorded'), 'success'); setPayTarget(null); load();
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const typeLabel = (type?: string) => type === 'ASSET' ? t('businessAssets') : type === 'OTHER' ? t('otherPurchases') : t('stockPurchases');
  const purchaseStatus = (purchase: PurchaseRow) =>
    purchase.status === 'CANCELLED' ? t('cancelled')
      : purchase.paymentStatus === 'PAID' ? t('paid')
        : purchase.paymentStatus === 'PARTIAL' ? t('partial')
          : t('unpaid');

  const returnToSupplier = async (purchase: PurchaseRow) => {
    if (!activeShopId) return;
    const reason = window.prompt(t('returnReason'));
    if (!reason || reason.trim().length < 3) return;
    const items = (purchase.items ?? [])
      .map((item) => ({
        productId: item.productId,
        quantity: Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0)),
      }))
      .filter((item) => item.quantity > 0);
    if (items.length === 0) { toast(t('returnNothingSelected'), 'error'); return; }
    try {
      await apiClient.post(`/purchases/${purchase.id}/return`, { reason: reason.trim(), items });
      toast(t('returnRecorded'), 'success');
      load();
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  return (
    <PageWrapper title={t('purchases')} description={t('purchases')} breadcrumb={[t('salesAndPurchases'), t('purchases')]}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {[{ id: '', key: 'all' }, { id: 'STOCK', key: 'stockPurchases' }, { id: 'ASSET', key: 'businessAssets' }, { id: 'OTHER', key: 'otherPurchases' }].map((tab) => (
            <button key={tab.id} onClick={() => setFilter(tab.id)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${filter === tab.id ? 'bg-primary text-white' : 'border border-border-strong text-foreground'}`}>{t(tab.key)}</button>
          ))}
        </div>
        {can('purchases:create') && <button onClick={() => setOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('newPurchase')}</button>}
      </div>
      {shopLoading || loading ? <SkeletonTable rows={8} /> : purchases.length === 0 ? <div className="surface-card"><EmptyState message={t('noData')} /></div> : (
        <div className="surface-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-subtle-foreground"><tr>
              <th className="px-4 py-3">{t('date')}</th><th className="px-4 py-3">{t('purchaseType')}</th><th className="px-4 py-3">{t('supplier')}</th><th className="px-4 py-3">{t('description')}</th><th className="px-4 py-3 text-right">{t('total')}</th><th className="px-4 py-3 text-right">{t('paid')}</th><th className="px-4 py-3">{t('status')}</th><th className="px-4 py-3 text-right">{t('actions')}</th>
            </tr></thead>
            <tbody className="divide-y divide-border">{purchases.map((purchase) => (
              <tr key={purchase.id}>
                <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDateTime(purchase.date)}</td>
                <td className="px-4 py-3">{typeLabel(purchase.type)}</td>
                <td className="px-4 py-3 text-muted-foreground">{purchase.supplier?.name ?? '-'}</td>
                <td className="px-4 py-3 text-muted-foreground max-w-[220px] truncate">{purchase.description || purchase.invoiceNo || '-'}</td>
                <td className="px-4 py-3 text-right font-semibold">{formatCurrency(purchase.total)}</td>
                <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(purchase.amountPaid)}</td>
                <td className="px-4 py-3 text-muted-foreground">{purchaseStatus(purchase)}</td>
                <td className="px-4 py-3 text-right">{can('purchases:approve') && purchase.paymentStatus !== 'PAID' && purchase.status !== 'CANCELLED' && (
                  <button onClick={() => { setPayTarget(purchase); setPay({ amount: String(Math.max(0, purchase.total - purchase.amountPaid)), method: 'cash', date: todayInput(), time: nowTime(), reference: '' }); }} className="inline-flex items-center gap-1 text-xs font-medium text-secondary hover:underline"><Banknote size={14} /> {t('recordPayment')}</button>
                )}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <Modal open={open} title={t('newPurchase')} onClose={() => setOpen(false)} wide>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">{['STOCK', 'ASSET', 'OTHER'].map((type) => (
            <button type="button" key={type} onClick={() => setForm({ ...form, type })} className={`rounded-lg border px-3 py-2 text-sm font-medium ${form.type === type ? 'border-primary bg-primary/10 text-primary' : 'border-border-strong text-foreground'}`}>{typeLabel(type)}</button>
          ))}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="input-field"><option value="">{t('supplier')} —</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <input value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })} placeholder={t('invoiceNo')} className="input-field" />
          </div>
          {form.type === 'STOCK' ? (
            <div className="space-y-2">
              {rows.map((row, index) => (
                <div key={index} className="grid grid-cols-12 gap-2">
                  <select value={row.productId} onChange={(e) => setRows((prev) => prev.map((r, i) => i === index ? { ...r, productId: e.target.value } : r))} className="input-field col-span-6"><option value="">{t('product')}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <input type="number" min={1} value={row.quantity} onChange={(e) => setRows((prev) => prev.map((r, i) => i === index ? { ...r, quantity: e.target.value } : r))} className="input-field col-span-2" placeholder={t('quantity')} />
                  <input type="number" min={0} value={row.unitCost} onChange={(e) => setRows((prev) => prev.map((r, i) => i === index ? { ...r, unitCost: e.target.value } : r))} className="input-field col-span-2" placeholder={t('costPrice')} />
                  <input required={Boolean(products.find((p) => p.id === row.productId)?.hasExpiry)} type="date" value={row.expiryDate} onChange={(e) => setRows((prev) => prev.map((r, i) => i === index ? { ...r, expiryDate: e.target.value } : r))} className="input-field col-span-1" title={t('expiryDate')} />
                  <button type="button" onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))} className="col-span-1 text-danger">×</button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setRows((prev) => [...prev, { productId: '', quantity: '1', unitCost: '', expiryDate: '' }])} className="btn-outline text-sm">{t('addItem')}</button>
                <button type="button" onClick={() => setNewProduct({ ...newProduct, open: !newProduct.open })} className="btn-outline text-sm">{t('newProduct')}</button>
              </div>
              {newProduct.open && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-border p-2">
                <input value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })} placeholder={t('name')} className="input-field" />
                <input type="number" value={newProduct.cost} onChange={(e) => setNewProduct({ ...newProduct, cost: e.target.value })} placeholder={t('costPrice')} className="input-field" />
                <input type="number" value={newProduct.selling} onChange={(e) => setNewProduct({ ...newProduct, selling: e.target.value })} placeholder={t('sellingPrice')} className="input-field" />
                <button type="button" onClick={createNewProduct} className="btn-teal">{t('add')}</button>
              </div>}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={form.type === 'ASSET' ? t('assetName') : t('description')} className="input-field" />
              <input required type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={t('amount')} className="input-field" />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.receiveNow} onChange={(e) => setForm({ ...form, receiveNow: e.target.checked })} />{t('receivedAndPaidNow')}</label>
          {form.receiveNow && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} className="input-field">{METHODS.map((m) => <option key={m} value={m}>{paymentMethodLabel(t, m)}</option>)}</select>
            <input type="number" min={0} value={form.amountPaid} onChange={(e) => setForm({ ...form, amountPaid: e.target.value })} placeholder={String(total)} className="input-field" />
            <input type="date" value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} className="input-field" />
            <input type="time" value={form.paymentTime} onChange={(e) => setForm({ ...form, paymentTime: e.target.value })} className="input-field" />
            <input value={form.paymentReference} onChange={(e) => setForm({ ...form, paymentReference: e.target.value })} placeholder={t('paymentReference')} className="input-field sm:col-span-2" />
          </div>}
          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('loading') : t('save')}</button>
        </form>
      </Modal>
      <Modal open={!!payTarget} title={t('recordPayment')} onClose={() => setPayTarget(null)}>
        <form onSubmit={submitPayment} className="space-y-3">
          <input required type="number" min={1} max={payTarget ? payTarget.total - payTarget.amountPaid : undefined} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} className="input-field" />
          <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} className="input-field">{METHODS.map((m) => <option key={m} value={m}>{paymentMethodLabel(t, m)}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><input type="date" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} className="input-field" /><input type="time" value={pay.time} onChange={(e) => setPay({ ...pay, time: e.target.value })} className="input-field" /></div>
          <input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder={t('paymentReference')} className="input-field" />
          <button type="submit" className="btn-navy w-full">{t('save')}</button>
        </form>
      </Modal>
    </PageWrapper>
  );
}
