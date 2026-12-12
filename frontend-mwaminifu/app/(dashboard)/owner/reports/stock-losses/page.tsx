'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { ReportPeriod } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import { damageTypeLabel, damageDecisionLabel } from '@/lib/i18n/labels';
import PageWrapper from '@/components/PageWrapper';
import PeriodSelector from '@/components/PeriodSelector';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { Reveal } from '@/components/motion';
import { useToast } from '@/components/Toast';

type Row = { id: string; productName: string; quantity: number; damageType: string; decision?: string | null; lossAmount: number; createdAt: string };
type Data = { rows: Row[]; summary: { totalLoss: number; count: number } };

export default function StockLossesPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeShopId) return;
    setLoading(true);
    const q = new URLSearchParams({ period });
    if (period === 'custom') { if (from) q.set('from', from); if (to) q.set('to', to); }
    apiClient.get<Data>(`/shops/${activeShopId}/reports/stock-losses?${q}`)
      .then((res) => setData(res.data ?? null))
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  }, [activeShopId, period, from, to, toast]);

  return (
    <PageWrapper title={t('stockLosses')} description={t('stockLosses')} breadcrumb={[t('businessOwner'), t('reports'), t('stockLosses')]}>
      <PeriodSelector period={period} onChange={setPeriod} from={from} to={to} onFrom={setFrom} onTo={setTo} />
      {shopLoading || loading ? <SkeletonTable rows={8} /> : !data || data.rows.length === 0 ? <div className="surface-card"><EmptyState message={t('noData')} /></div> : (
        <Reveal className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="surface-card p-4"><p className="text-xs text-muted-foreground">{t('totalLoss')}</p><p className="mt-1 text-xl font-bold text-danger">{formatCurrency(data.summary.totalLoss)}</p></div>
            <div className="surface-card p-4"><p className="text-xs text-muted-foreground">{t('damageReports')}</p><p className="mt-1 text-xl font-bold text-secondary">{data.summary.count}</p></div>
          </div>
          <div className="surface-card overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-subtle-foreground"><tr>
              <th className="px-4 py-3">{t('date')}</th><th className="px-4 py-3">{t('product')}</th><th className="px-4 py-3 text-right">{t('quantity')}</th><th className="px-4 py-3">{t('type')}</th><th className="px-4 py-3">{t('decision')}</th><th className="px-4 py-3 text-right">{t('loss')}</th>
            </tr></thead>
            <tbody className="divide-y divide-border">{data.rows.map((r) => (
              <tr key={r.id}><td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDateTime(r.createdAt)}</td><td className="px-4 py-3">{r.productName}</td><td className="px-4 py-3 text-right">{r.quantity}</td><td className="px-4 py-3 text-muted-foreground">{damageTypeLabel(locale, r.damageType)}</td><td className="px-4 py-3 text-muted-foreground">{damageDecisionLabel(locale, r.decision)}</td><td className="px-4 py-3 text-right font-semibold text-danger">{formatCurrency(r.lossAmount)}</td></tr>
            ))}</tbody>
          </table></div>
        </Reveal>
      )}
    </PageWrapper>
  );
}
