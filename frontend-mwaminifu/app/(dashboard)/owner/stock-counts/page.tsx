'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Product, StockCountRow } from '@/lib/types';
import { formatCurrency, formatDate, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import Modal from '@/components/Modal';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { ClipboardList, Plus } from 'lucide-react';

const statusTone = (status: string) => status === 'APPROVED' ? 'green' : status === 'REJECTED' ? 'red' : status === 'PENDING' ? 'amber' : 'navy';

export default function StockCountsPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const [counts, setCounts] = useState<StockCountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [type, setType] = useState<'FULL' | 'SPOT'>('FULL');
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    apiClient.get<StockCountRow[]>(`/shops/${activeShopId}/stock-counts`)
      .then((res) => setCounts(res.data ?? []))
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeShopId]);

  const start = async () => {
    if (!activeShopId) return;
    if (type === 'SPOT' && selected.length === 0) { toast(t('addAtLeastOneItem'), 'error'); return; }
    setSaving(true);
    try {
      const res = await apiClient.post<{ id: string }>(`/shops/${activeShopId}/stock-counts`, { type, productIds: type === 'SPOT' ? selected : undefined, note: note || undefined });
      toast(t('countCreated'), 'success');
      setOpen(false);
      if (res.data?.id) window.location.href = `/owner/stock-counts/${res.data.id}`;
      else load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };

  const openModal = () => {
    setOpen(true);
    setType('FULL');
    setSelected([]);
    setNote('');
    if (activeShopId && products.length === 0) {
      apiClient.get<Product[]>(`/shops/${activeShopId}/products?limit=500`)
        .then((res) => setProducts(res.data ?? []))
        .catch(() => {});
    }
  };

  const toggle = (id: string) => setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  return (
    <PageWrapper title={t('stockCounts')} description={t('countHistory')} breadcrumb={[t('businessOwner'), t('inventory'), t('stockCounts')]}
      actions={<button onClick={openModal} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('newStockCount')}</button>}>
      {shopLoading || loading ? <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} rows={3} />)}</div>
        : counts.length === 0 ? <div className="surface-card"><EmptyState message={t('noStockCounts')} /></div> : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {counts.map((count) => (
              <Link key={count.id} href={`/owner/stock-counts/${count.id}`} className="surface-card p-5 hover:shadow-md transition-shadow">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2"><ClipboardList size={18} className="text-primary" /><span className="font-semibold">{count.type === 'SPOT' ? t('spotCount') : t('fullCount')}</span>{count.surplusValue > 0 && <Pill tone="green">{t('stockSurplus')}</Pill>}</div>
                  <Pill tone={statusTone(count.status)}>{count.status}</Pill>
                </div>
                <p className="text-xs text-subtle-foreground mt-2">{formatDate(count.createdAt)} · {count.countedItems}/{count.itemCount} {t('countedItems')}</p>
                <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                  <div><p className="text-subtle-foreground">{t('lossValue')}</p><p className="font-semibold text-danger">{formatCurrency(count.shortageValue)}</p></div>
                  <div><p className="text-subtle-foreground">{t('surplusValue')}</p><p className="font-semibold text-secondary">{formatCurrency(count.surplusValue)}</p></div>
                </div>
              </Link>
            ))}
          </div>
        )}
      <Modal open={open} title={t('newStockCount')} onClose={() => setOpen(false)} wide>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">{t('countType')}</label>
            <select value={type} onChange={(e) => setType(e.target.value as 'FULL' | 'SPOT')} className="input-field">
              <option value="FULL">{t('fullCount')} — {t('allProducts')}</option>
              <option value="SPOT">{t('spotCount')}</option>
            </select>
          </div>
          {type === 'SPOT' && (
            <div>
              <label className="block text-sm font-medium mb-1">{t('products')}</label>
              <div className="border border-border rounded-lg max-h-60 overflow-y-auto divide-y divide-border">
                {products.map((product) => (
                  <label key={product.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={selected.includes(product.id)} onChange={() => toggle(product.id)} />
                    <span className="flex-1">{product.name}</span>
                    <span className="text-xs text-subtle-foreground">{product.stockQuantity}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div>
            <label className="block text-sm font-medium mb-1">{t('notes')}</label>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="input-field" />
          </div>
          <div className="flex justify-end gap-2"><button onClick={() => setOpen(false)} className="btn-outline">{t('cancel')}</button><button disabled={saving} onClick={start} className="btn-navy">{saving ? t('loading') : t('startCount')}</button></div>
        </div>
      </Modal>
    </PageWrapper>
  );
}
