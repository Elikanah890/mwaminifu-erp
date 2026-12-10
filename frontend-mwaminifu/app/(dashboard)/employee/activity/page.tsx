'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { ReportPeriod, EmployeeActivityResult } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import { saleProductNames, saleItemCount } from '@/lib/sale-summary';
import PageWrapper from '@/components/PageWrapper';
import { statusLabel } from '@/lib/i18n/labels';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import ChartWrapper from '@/components/ChartWrapper';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { Stagger, StaggerItem } from '@/components/motion';
import { usePermissions } from '@/lib/context/PermissionsContext';
import AccessDenied from '@/components/AccessDenied';
import PeriodSelector from '@/components/PeriodSelector';

export default function EmployeeActivityPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const { can, loading: permsLoading } = usePermissions();
  const [activity, setActivity] = useState<EmployeeActivityResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<ReportPeriod>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  useEffect(() => {
    if (!activeShopId || !can('sales:view')) return;
    let cancelled = false;
    setLoading(true);
    const q = new URLSearchParams({ period });
    if (period === 'custom') {
      if (from) q.set('from', from);
      if (to) q.set('to', to);
    }
    apiClient.get<EmployeeActivityResult>(`/employee/activity?${q.toString()}`)
      .then((res) => { if (!cancelled) setActivity(res.data ?? null); })
      .catch((err) => { if (!cancelled) toast(errorMessage(err), 'error'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [activeShopId, toast, can, period, from, to]);

  if (permsLoading) {
    return <PageWrapper title={t('mySales')}><SkeletonCard rows={6} /></PageWrapper>;
  }
  if (!can('sales:view')) {
    return <PageWrapper title={t('mySales')}><AccessDenied /></PageWrapper>;
  }

  if (shopLoading || loading) {
    return (
      <PageWrapper title={t('mySales')}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonCard rows={6} />
          <SkeletonCard rows={6} />
        </div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper title={t('mySales')} description={t('salesHistory')} breadcrumb={[t('employeePortal'), t('mySales')]}>
      <PeriodSelector period={period} onChange={setPeriod} from={from} to={to} onFrom={setFrom} onTo={setTo} />

      <Stagger className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <StaggerItem>
          <ChartWrapper title={t('mySales')} subtitle={t('salesHistory')}>
            {!activity || activity.sales.length === 0 ? (
              <EmptyState message={t('noData')} />
            ) : (
              <ul className="divide-y divide-border max-h-[60vh] overflow-y-auto">
                {activity.sales.map((s) => (
                  <li key={s.id} className="py-3 flex items-center justify-between gap-4 rounded-lg px-2 transition-colors hover:bg-muted">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate" title={saleProductNames(s)}>{saleProductNames(s)}</p>
                      <p className="text-xs text-subtle-foreground truncate">
                        {s.customer?.name ?? t('walkInCustomer')} · {t('quantity')}: {saleItemCount(s)}
                      </p>
                      <p className="text-xs text-subtle-foreground">{formatDateTime(s.saleDate)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-secondary">{formatCurrency(s.grandTotal)}</p>
                      <Pill tone="teal">{statusLabel(t, s.status)}</Pill>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ChartWrapper>
        </StaggerItem>

        <StaggerItem>
          <ChartWrapper title={t('shifts')} subtitle={t('currentShift')}>
            {activity?.activeShift ? (
              <div className="mb-3 space-y-1 rounded-lg border border-border p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t('shiftOpenedAt')}</span>
                  <span className="font-medium text-foreground">{formatDateTime(activity.activeShift.startedAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t('openingBalance')}</span>
                  <span className="font-medium text-foreground">{formatCurrency(activity.activeShift.openingCashBalance)}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t('shiftSales')}</span>
                  <span className="font-medium text-secondary">{formatCurrency(activity.activeShiftSales?.total ?? 0)}</span>
                </div>
                <div className="pt-1">
                  <Pill tone="green">{t('shiftInProgress')}</Pill>
                </div>
              </div>
            ) : (
              <p className="mb-3 text-sm text-subtle-foreground">{t('noActiveShift')}</p>
            )}

            {!activity || activity.shifts.length === 0 ? (
              activity?.activeShift ? null : <EmptyState message={t('noData')} />
            ) : (
              <ul className="divide-y divide-border max-h-[60vh] overflow-y-auto">
                {activity.shifts.map((s) => (
                  <li key={s.id} className="py-3 rounded-lg px-2 transition-colors hover:bg-muted">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-foreground">{formatDateTime(s.startedAt)}</span>
                      <Pill tone={s.isActive ? 'green' : 'gray'}>{s.isActive ? t('open') : t('closed')}</Pill>
                    </div>
                    <div className="flex items-center justify-between text-xs text-subtle-foreground mt-1">
                      <span>{t('openingBalance')}: {formatCurrency(s.openingCashBalance)}</span>
                      {s.discrepancy != null && (
                        <span className={s.discrepancy === 0 ? 'text-secondary' : 'text-danger'}>
                          {t('discrepancy')}: {formatCurrency(s.discrepancy)}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ChartWrapper>
        </StaggerItem>
      </Stagger>
    </PageWrapper>
  );
}
