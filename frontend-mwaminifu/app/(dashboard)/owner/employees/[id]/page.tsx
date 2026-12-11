'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import StatsCard from '@/components/StatsCard';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { Pill } from '@/components/StatusBadge';
import { ArrowLeft, ShoppingCart, Receipt, AlertTriangle } from 'lucide-react';

type Detail = {
  employee: { id: string; role: string; isActive: boolean; user: { name: string; email?: string; phone?: string } };
  summary: { salesCount: number; salesTotal: number; expensesCount: number; expensesTotal: number; damageCount: number; damageLoss: number };
  sales: Array<{ id: string; receiptNumber?: string; saleDate: string; grandTotal: number; paymentMethod?: string; status: string; customer?: { name: string } | null }>;
  expenses: Array<{ id: string; category: string; amount: number; expenseDate: string; description?: string | null }>;
  damage: Array<{ id: string; productName: string; quantity: number; lossAmount: number; createdAt: string; status: string }>;
  shifts: Array<{ id: string; startedAt: string; closedAt?: string | null; status: string }>;
};

export default function EmployeeDetailPage() {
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
    apiClient.get<Detail>(`/shops/${activeShopId}/people/employees/${id}?${q.toString()}`)
      .then((res) => setData(res.data ?? null))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [activeShopId, id, from, to]);

  if (shopLoading || loading) return <PageWrapper title={t('employeeDetails')}><SkeletonCard rows={6} /></PageWrapper>;

  return (
    <PageWrapper title={data?.employee.user.name || t('employeeDetails')} description={data?.employee.user.email || data?.employee.user.phone || ''} breadcrumb={[t('businessOwner'), t('people'), t('employees'), data?.employee.user.name || '']}
      actions={<Link href="/owner/employees" className="btn-outline inline-flex items-center gap-2"><ArrowLeft size={16} /> {t('back')}</Link>}>
      {error && <div className="bg-danger/10 border border-danger/25 text-danger px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatsCard title={t('sales')} value={formatCurrency(data.summary.salesTotal)} tone="teal" icon={<ShoppingCart size={20} />} sub={`${data.summary.salesCount} ${t('transactions')}`} />
            <StatsCard title={t('expenses')} value={formatCurrency(data.summary.expensesTotal)} tone="gold" icon={<Receipt size={20} />} sub={`${data.summary.expensesCount}`} />
            <StatsCard title={t('stockLosses')} value={formatCurrency(data.summary.damageLoss)} tone="navy" icon={<AlertTriangle size={20} />} sub={`${data.summary.damageCount}`} />
            <StatsCard title={t('status')} value={data.employee.isActive ? t('employeeActive') : t('inactive')} tone="navy" />
          </div>
          <div className="surface-card p-4 mb-6 flex flex-wrap items-end gap-3">
            <div><label className="block text-xs font-medium mb-1">{t('from')}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">{t('to')}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" /></div>
            <button onClick={() => { setFrom(''); setTo(''); }} className="btn-outline">{t('allTime')}</button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="surface-card overflow-hidden">
              <h3 className="font-semibold px-5 py-3 border-b border-border">{t('sales')}</h3>
              {data.sales.length === 0 ? <EmptyState message={t('noData')} /> : (
                <div className="divide-y divide-border max-h-96 overflow-y-auto">
                  {data.sales.map((sale) => (
                    <div key={sale.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div><p className="text-sm font-medium">{sale.receiptNumber || formatDateTime(sale.saleDate)}</p><p className="text-xs text-subtle-foreground">{formatDateTime(sale.saleDate)}{sale.customer?.name ? ` · ${sale.customer.name}` : ''}</p></div>
                      <div className="text-right"><p className="text-sm font-semibold">{formatCurrency(sale.grandTotal)}</p><Pill tone="green">{sale.paymentMethod || sale.status}</Pill></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="surface-card overflow-hidden">
              <h3 className="font-semibold px-5 py-3 border-b border-border">{t('expenses')}</h3>
              {data.expenses.length === 0 ? <EmptyState message={t('noData')} /> : (
                <div className="divide-y divide-border max-h-96 overflow-y-auto">
                  {data.expenses.map((expense) => (
                    <div key={expense.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div><p className="text-sm font-medium">{expense.category}</p><p className="text-xs text-subtle-foreground">{formatDateTime(expense.expenseDate)}{expense.description ? ` · ${expense.description}` : ''}</p></div>
                      <p className="text-sm font-semibold">{formatCurrency(expense.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </PageWrapper>
  );
}
