'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Supplier } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import StatsCard from '@/components/StatsCard';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { Pill } from '@/components/StatusBadge';
import { ArrowLeft, Truck, Wallet, RotateCcw } from 'lucide-react';

type PurchaseRow = { id: string; invoiceNo?: string | null; date: string; total: number; amountPaid: number; paymentStatus: string; status: string; returnedValue?: number; items?: Array<{ name?: string; quantity?: number }> };
type Detail = {
  supplier: Supplier;
  summary: { purchaseCount: number; totalPurchases: number; totalPaid: number; totalReturned: number; balance: number; periodPurchases: number; periodTotal: number };
  purchases: PurchaseRow[];
};

export default function SupplierDetailPage() {
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const [data, setData] = useState<Detail | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeShopId || !id) return;
    setLoading(true);
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    apiClient.get<Detail>(`/shops/${activeShopId}/suppliers/${id}/ledger?${q.toString()}`)
      .then((res) => setData(res.data ?? null))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [activeShopId, id, from, to]);

  if (shopLoading || loading) return <PageWrapper title={t('supplierDetails')}><SkeletonCard rows={6} /></PageWrapper>;

  return (
    <PageWrapper title={data?.supplier.name || t('supplierDetails')} description={data?.supplier.phone || ''} breadcrumb={[t('businessOwner'), t('people'), t('suppliers'), data?.supplier.name || '']}
      actions={<Link href="/owner/suppliers" className="btn-outline inline-flex items-center gap-2"><ArrowLeft size={16} /> {t('back')}</Link>}>
      {error && <div className="bg-danger/10 border border-danger/25 text-danger px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatsCard title={t('purchasesTotal')} value={formatCurrency(data.summary.totalPurchases)} tone="navy" icon={<Truck size={20} />} sub={`${data.summary.purchaseCount} ${t('purchases')}`} />
            <StatsCard title={t('paid')} value={formatCurrency(data.summary.totalPaid)} tone="teal" icon={<Wallet size={20} />} />
            <StatsCard title={t('returned')} value={formatCurrency(data.summary.totalReturned)} tone="gray" icon={<RotateCcw size={20} />} />
            <StatsCard title={t('balanceDue')} value={formatCurrency(data.summary.balance)} tone="gold" icon={<Wallet size={20} />} />
          </div>
          <div className="surface-card p-4 mb-6 flex flex-wrap items-end gap-3">
            <div><label className="block text-xs font-medium mb-1">{t('from')}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">{t('to')}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" /></div>
            <button onClick={() => { setFrom(''); setTo(''); }} className="btn-outline">{t('allTime')}</button>
            <span className="ml-auto text-sm text-subtle-foreground">{t('periodSummary')}: <strong className="text-foreground">{formatCurrency(data.summary.periodTotal)}</strong></span>
          </div>
          <div className="surface-card overflow-hidden">
            <h3 className="font-semibold px-5 py-3 border-b border-border">{t('purchases')}</h3>
            {data.purchases.length === 0 ? <EmptyState message={t('noData')} /> : (
              <div className="divide-y divide-border">
                {data.purchases.map((purchase) => (
                  <div key={purchase.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{purchase.invoiceNo || formatDateTime(purchase.date)}</p>
                      <p className="text-xs text-subtle-foreground">{formatDateTime(purchase.date)} · {purchase.items?.length ?? 0} {t('items')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold">{formatCurrency(purchase.total)}</p>
                      <Pill tone={purchase.status === 'CANCELLED' ? 'red' : purchase.paymentStatus === 'PAID' ? 'green' : 'amber'}>{purchase.status === 'CANCELLED' ? t('cancelled') : purchase.paymentStatus}</Pill>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </PageWrapper>
  );
}
