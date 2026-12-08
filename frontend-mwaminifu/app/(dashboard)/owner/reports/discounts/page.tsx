'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { ReportPeriod } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import PeriodSelector from '@/components/PeriodSelector';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { Reveal } from '@/components/motion';
import { useToast } from '@/components/Toast';

type DiscountRow = {
  id: string;
  date: string;
  receiptNumber?: string | null;
  cashier?: string | null;
  customer?: string | null;
  product: string;
  quantity: number;
  unitName?: string | null;
  originalUnitPrice: number;
  finalUnitPrice: number;
  discountAmount: number;
  total: number;
};

type DiscountReport = {
  rows: DiscountRow[];
  summary: { totalDiscount: number; transactions: number };
};

export default function DiscountsReportPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<DiscountReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeShopId) return;
    setLoading(true);
    const q = new URLSearchParams({ period });
    if (period === 'custom') {
      if (from) q.set('from', from);
      if (to) q.set('to', to);
    }
    apiClient.get<DiscountReport>(`/shops/${activeShopId}/reports/discounts?${q.toString()}`)
      .then((res) => setData(res.data ?? null))
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  }, [activeShopId, period, from, to, toast]);

  return (
    <PageWrapper
      title={t('discountsGiven')}
      description={t('discountsGiven')}
      breadcrumb={[t('businessOwner'), t('reports'), t('discountsGiven')]}
    >
      <PeriodSelector period={period} onChange={setPeriod} from={from} to={to} onFrom={setFrom} onTo={setTo} />

      {shopLoading || loading ? (
        <SkeletonTable rows={8} />
      ) : !data || data.rows.length === 0 ? (
        <div className="surface-card"><EmptyState message={t('noData')} /></div>
      ) : (
        <Reveal className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="surface-card p-4">
              <p className="text-xs text-muted-foreground">{t('totalDiscountGiven')}</p>
              <p className="mt-1 text-xl font-bold text-primary">{formatCurrency(data.summary.totalDiscount)}</p>
            </div>
            <div className="surface-card p-4">
              <p className="text-xs text-muted-foreground">{t('discountEntries')}</p>
              <p className="mt-1 text-xl font-bold text-secondary">{data.summary.transactions}</p>
            </div>
          </div>

          <div className="surface-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                <tr>
                  <th className="px-4 py-3">{t('date')}</th>
                  <th className="px-4 py-3">{t('cashier')}</th>
                  <th className="px-4 py-3">{t('receipt')}</th>
                  <th className="px-4 py-3">{t('products')}</th>
                  <th className="px-4 py-3 text-right">{t('quantity')}</th>
                  <th className="px-4 py-3 text-right">{t('originalPrice')}</th>
                  <th className="px-4 py-3 text-right">{t('finalPrice')}</th>
                  <th className="px-4 py-3 text-right">{t('discount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-muted transition-colors">
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDateTime(row.date)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{row.cashier ?? '-'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{row.receiptNumber ?? '-'}</td>
                    <td className="px-4 py-3 text-foreground">{row.product}</td>
                    <td className="px-4 py-3 text-right">{row.quantity}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(row.originalUnitPrice)}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(row.finalUnitPrice)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-danger">{formatCurrency(row.discountAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      )}
    </PageWrapper>
  );
}
