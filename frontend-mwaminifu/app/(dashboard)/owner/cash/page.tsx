'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { CashTransaction, CashSummary } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import { cashTypeLabel, cashTransactionDescription } from '@/lib/i18n/labels';
import PageWrapper from '@/components/PageWrapper';
import { SkeletonTable, SkeletonCard, EmptyState } from '@/components/Spinner';
import { Stagger, StaggerItem, Reveal } from '@/components/motion';
import StatsCard from '@/components/StatsCard';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { Wallet, ArrowDownCircle, ArrowUpCircle, ArrowLeftRight } from 'lucide-react';
import Modal from '@/components/Modal';

export default function CashPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const [transactions, setTransactions] = useState<CashTransaction[]>([]);
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({ fromMethod: 'cash', toMethod: 'bank', amount: '', note: '' });

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    Promise.all([
      apiClient.get<CashTransaction[]>(`/shops/${activeShopId}/cash?limit=200`),
      apiClient.get<CashSummary>(`/shops/${activeShopId}/cash/summary`),
    ])
      .then(([tx, s]) => {
        setTransactions(tx.data ?? []);
        setSummary(s.data ?? null);
      })
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load();   }, [activeShopId]);

  return (
    <PageWrapper
      title={t('cashManagement')}
      description={t('cashManagement')}
      breadcrumb={[t('businessOwner'), t('finance'), t('cashInOut')]}
    >
      <p className="mb-4 text-sm text-muted-foreground">
        {t('cashReadOnlyNote')}{' '}
        <Link href="/owner/owner-transactions" className="font-medium text-primary hover:underline">
          {t('ownerTransactions')}
        </Link>
      </p>
      <div className="mb-4 flex justify-end">
        <button onClick={() => setTransferOpen(true)} className="btn-outline inline-flex items-center gap-2"><ArrowLeftRight size={16} /> {t('transferBetweenAccounts')}</button>
      </div>

      {shopLoading || loading ? (
        <div className="space-y-4"><SkeletonCard /><SkeletonTable rows={5} /></div>
      ) : (
        <>
          <Stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StaggerItem><StatsCard title={t('openingBalance')} value={formatCurrency(summary?.openingBalance ?? 0)} tone="navy" icon={<Wallet size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('cashIn')} value={formatCurrency(summary?.totalIn ?? 0)} tone="teal" icon={<ArrowDownCircle size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('cashOut')} value={formatCurrency(summary?.totalOut ?? 0)} tone="red" icon={<ArrowUpCircle size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('closingBalance')} value={formatCurrency(summary?.closingBalance ?? 0)} tone="gold" icon={<Wallet size={20} />} /></StaggerItem>
          </Stagger>

          <Stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            <StaggerItem><StatsCard title={t('drawerAccount')} value={formatCurrency(summary?.accounts?.drawer ?? 0)} tone="green" icon={<Wallet size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('mpesaAccount')} value={formatCurrency(summary?.accounts?.mpesa ?? 0)} tone="teal" icon={<Wallet size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('mixxAccount')} value={formatCurrency(summary?.accounts?.mixx ?? 0)} tone="navy" icon={<Wallet size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('bankAccount')} value={formatCurrency(summary?.accounts?.bank ?? 0)} tone="gold" icon={<Wallet size={20} />} /></StaggerItem>
            {(summary?.accounts?.other ?? 0) > 0 && <StaggerItem><StatsCard title={t('other')} value={formatCurrency(summary?.accounts?.other ?? 0)} tone="navy" icon={<Wallet size={20} />} /></StaggerItem>}
          </Stagger>

          {transactions.length === 0 ? (
            <Reveal><div className="surface-card"><EmptyState message={t('noData')} /></div></Reveal>
          ) : (
            <Reveal><div className="surface-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                  <tr>
                    <th className="px-4 py-3">{t('date')}</th>
                    <th className="px-4 py-3">{t('type')}</th>
                    <th className="px-4 py-3">{t('note')}</th>
                    <th className="px-4 py-3 text-right">{t('amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-muted transition-colors hover:shadow-[inset_3px_0_0_var(--secondary)]">
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDateTime(tx.createdAt)}</td>
                      <td className="px-4 py-3"><Pill tone={tx.amount >= 0 ? 'green' : 'red'}>{cashTypeLabel(t, tx.type)}</Pill></td>
                      <td className="px-4 py-3 text-muted-foreground">{cashTransactionDescription(t, locale, tx)}</td>
                      <td className={`px-4 py-3 text-right font-semibold ${tx.amount >= 0 ? 'text-secondary' : 'text-danger'}`}>{tx.amount >= 0 ? '+' : ''}{formatCurrency(tx.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div></Reveal>
          )}
        </>
      )}
      <Modal open={transferOpen} title={t('transferBetweenAccounts')} onClose={() => setTransferOpen(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeShopId) return;
            try {
              await apiClient.post(`/shops/${activeShopId}/cash/transfer`, { ...transferForm, amount: Number(transferForm.amount) });
              toast(t('savedChanges'), 'success');
              setTransferOpen(false);
              setTransferForm({ fromMethod: 'cash', toMethod: 'bank', amount: '', note: '' });
              load();
            } catch (err) { toast(errorMessage(err), 'error'); }
          }}
          className="space-y-3"
        >
          <select value={transferForm.fromMethod} onChange={(e) => setTransferForm({ ...transferForm, fromMethod: e.target.value })} className="input-field">
            <option value="cash">{t('drawerAccount')}</option><option value="mpesa">{t('mpesaAccount')}</option><option value="mixx">{t('mixxAccount')}</option><option value="bank">{t('bankAccount')}</option>
          </select>
          <select value={transferForm.toMethod} onChange={(e) => setTransferForm({ ...transferForm, toMethod: e.target.value })} className="input-field">
            <option value="bank">{t('bankAccount')}</option><option value="cash">{t('drawerAccount')}</option><option value="mpesa">{t('mpesaAccount')}</option><option value="mixx">{t('mixxAccount')}</option>
          </select>
          <input required type="number" min={1} value={transferForm.amount} onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })} className="input-field" placeholder={t('amount')} />
          <input value={transferForm.note} onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })} className="input-field" placeholder={t('notes')} />
          <button type="submit" className="btn-navy w-full">{t('save')}</button>
        </form>
      </Modal>
    </PageWrapper>
  );
}
