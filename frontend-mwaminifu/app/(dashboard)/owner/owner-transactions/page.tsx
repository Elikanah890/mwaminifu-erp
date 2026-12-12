'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { OwnerCapitalTransaction, CapitalSummary } from '@/lib/types';
import { formatCurrency, formatDate, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import { SkeletonTable, SkeletonCard, EmptyState } from '@/components/Spinner';
import { Stagger, StaggerItem, Reveal } from '@/components/motion';
import StatsCard from '@/components/StatsCard';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { Wallet, TrendingUp, TrendingDown, Scale } from 'lucide-react';

const TYPES = ['OPENING', 'INJECTION', 'DRAWING'] as const;

export default function OwnerTransactionsPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const isOwner = apiClient.getUser()?.role === 'BUSINESS_OWNER';

  const [transactions, setTransactions] = useState<OwnerCapitalTransaction[]>([]);
  const [summary, setSummary] = useState<CapitalSummary | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    type: 'INJECTION',
    amount: '',
    method: 'cash',
    date: new Date().toISOString().slice(0, 10),
    note: '',
  });

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    Promise.all([
      apiClient.get<OwnerCapitalTransaction[]>(`/shops/${activeShopId}/capital-transactions`),
      apiClient.get<CapitalSummary>(`/shops/${activeShopId}/capital-transactions/summary`),
    ])
      .then(([list, s]) => {
        setTransactions(list.data ?? []);
        setSummary(s.data ?? null);
      })
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeShopId]);

  const filteredTransactions = transactions.filter((tx) => {
    const date = new Date(tx.transactionDate ?? tx.createdAt).getTime();
    if (from && date < new Date(from).getTime()) return false;
    if (to && date > new Date(`${to}T23:59:59`).getTime()) return false;
    return true;
  });

  const periodTotals = filteredTransactions.reduce((acc, tx) => {
    if (tx.type === 'INJECTION') acc.injections += Number(tx.amount || 0);
    else if (tx.type === 'DRAWING') acc.drawings += Number(tx.amount || 0);
    else if (tx.type === 'OPENING') acc.openings += Number(tx.amount || 0);
    else if (tx.type === 'OPENING_STOCK') acc.openingStock += Number(tx.amount || 0);
    return acc;
  }, { injections: 0, drawings: 0, openings: 0, openingStock: 0 });
  const periodNet = periodTotals.openings + periodTotals.openingStock + periodTotals.injections - periodTotals.drawings;

  const typeLabel = (type: string) =>
    type === 'OPENING' ? t('ownerOpening') : type === 'INJECTION' ? t('injections') : type === 'OPENING_STOCK' ? t('ownerOpeningStock') : t('drawings');

  const methodLabel = (method?: string | null) => {
    if (!method) return '-';
    if (method === 'mobile') return t('mobileMoney');
    if (method === 'bank') return t('bank');
    return t('cash');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId) return;
    setSubmitting(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/capital-transactions`, {
        type: form.type,
        amount: Number(form.amount),
        method: form.method,
        transactionDate: (() => {
          const now = new Date();
          const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
          const time = form.date === today ? now.toTimeString().slice(0, 5) : '12:00';
          return new Date(`${form.date}T${time}:00`).toISOString();
        })(),
        note: form.note || undefined,
      });
      toast(t('ownerTransactionRecorded'), 'success');
      setForm({ type: 'INJECTION', amount: '', method: 'cash', date: new Date().toISOString().slice(0, 10), note: '' });
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageWrapper
      title={t('ownerTransactions')}
      description={t('ownerTransactionsDesc')}
      breadcrumb={[t('businessOwner'), t('finance'), t('ownerTransactions')]}
    >
      {shopLoading || loading ? (
        <div className="space-y-4"><SkeletonCard /><SkeletonTable rows={5} /></div>
      ) : (
        <>
          <Stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StaggerItem><StatsCard title={t('ownerOpening')} value={formatCurrency(summary?.openings ?? 0)} tone="navy" icon={<Wallet size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('ownerOpeningStock')} value={formatCurrency(summary?.openingStock ?? 0)} tone="navy" icon={<Wallet size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('injections')} value={formatCurrency(summary?.injections ?? 0)} tone="teal" icon={<TrendingUp size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('drawings')} value={formatCurrency(summary?.drawings ?? 0)} tone="red" icon={<TrendingDown size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('ownerNet')} value={formatCurrency(summary?.net ?? 0)} tone="gold" icon={<Scale size={20} />} /></StaggerItem>
          </Stagger>

          <div className="surface-card p-4 mb-6 flex flex-wrap items-end gap-3">
            <div><label className="block text-xs font-medium mb-1">{t('from')}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">{t('to')}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" /></div>
            <button onClick={() => { setFrom(''); setTo(''); }} className="btn-outline">{t('allTime')}</button>
          </div>

          {(from || to) && (
            <div className="surface-card p-4 mb-6 flex flex-wrap gap-6 text-sm">
              <span>{t('periodSummary')}:</span>
              <span>{t('injections')}: <strong className="text-secondary">{formatCurrency(periodTotals.injections)}</strong></span>
              <span>{t('drawings')}: <strong className="text-danger">{formatCurrency(periodTotals.drawings)}</strong></span>
              <span>{t('ownerNet')}: <strong className="text-primary">{formatCurrency(periodNet)}</strong></span>
            </div>
          )}

          {isOwner && (
            <Reveal className="mb-6">
              <div className="surface-card p-4">
                <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground">{t('type')}</label>
                    <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="input-field">
                      {TYPES.map((type) => (
                        <option key={type} value={type} disabled={type === 'OPENING' && Boolean(summary?.hasOpening)}>
                          {typeLabel(type)}
                        </option>
                      ))}
                    </select>
                    {summary?.hasOpening && (
                      <p className="mt-1 text-[11px] text-subtle-foreground">{t('openingOnlyOnce')}</p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground">{t('amount')}</label>
                    <input required type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="input-field" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground">{t('method')}</label>
                    <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })} className="input-field">
                      <option value="cash">{t('cash')}</option>
                      <option value="mobile">{t('mobileMoney')}</option>
                      <option value="bank">{t('bank')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground">{t('date')}</label>
                    <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="input-field" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-sm font-medium text-foreground">{t('notes')}</label>
                    <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="input-field" />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <button type="submit" disabled={submitting} className="btn-navy w-full sm:w-auto">
                      {submitting ? t('loading') : t('save')}
                    </button>
                  </div>
                </form>
              </div>
            </Reveal>
          )}

          {filteredTransactions.length === 0 ? (
            <Reveal><div className="surface-card"><EmptyState message={t('noOwnerTransactions')} /></div></Reveal>
          ) : (
            <Reveal><div className="surface-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                  <tr>
                    <th className="px-4 py-3">{t('date')}</th>
                    <th className="px-4 py-3">{t('type')}</th>
                    <th className="px-4 py-3">{t('method')}</th>
                    <th className="px-4 py-3">{t('notes')}</th>
                    <th className="px-4 py-3">{t('user')}</th>
                    <th className="px-4 py-3 text-right">{t('amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredTransactions.map((tx) => {
                    const negative = tx.type === 'DRAWING';
                    return (
                      <tr key={tx.id} className="hover:bg-muted transition-colors">
                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDate(tx.transactionDate ?? tx.createdAt)}</td>
                        <td className="px-4 py-3">
                          <Pill tone={tx.type === 'DRAWING' ? 'red' : tx.type === 'INJECTION' ? 'green' : 'navy'}>{typeLabel(tx.type)}</Pill>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{methodLabel(tx.method)}</td>
                        <td className="px-4 py-3 text-muted-foreground">{tx.note ?? '-'}</td>
                        <td className="px-4 py-3 text-muted-foreground">{tx.user?.name ?? '-'}</td>
                        <td className={`px-4 py-3 text-right font-semibold ${negative ? 'text-danger' : 'text-secondary'}`}>
                          {negative ? '−' : '+'}{formatCurrency(tx.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div></Reveal>
          )}
        </>
      )}
    </PageWrapper>
  );
}
