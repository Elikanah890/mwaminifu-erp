'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useI18n } from '@/lib/context/I18nContext';
import { CustomerProfile } from '@/lib/types';
import { formatCurrency, formatCreditLimit, formatDateTime, errorMessage } from '@/lib/format';
import { saleProductNames, saleItemCount } from '@/lib/sale-summary';
import PageWrapper from '@/components/PageWrapper';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { Stagger, StaggerItem, Reveal } from '@/components/motion';
import Modal from '@/components/Modal';
import StatsCard from '@/components/StatsCard';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { paymentMethodLabel } from '@/lib/i18n/labels';
import PaymentReceiptModal, { PaymentReceiptData } from '@/components/PaymentReceiptModal';
import { ArrowLeft, HandCoins, Share2 } from 'lucide-react';

const PAYMENT_METHODS = ['cash', 'mpesa', 'tigo', 'airtel', 'halopesa', 'mixx', 'card', 'bank'];
const todayInput = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const nowTime = () => new Date().toTimeString().slice(0, 5);

const ledgerTypeKey = {
  CHARGE: 'ledgerCharge',
  REPAYMENT: 'ledgerRepayment',
  WRITE_OFF: 'ledgerWriteOff',
  ADJUSTMENT: 'ledgerAdjustment',
} as const;

export default function CustomerProfilePage() {
  const params = useParams();
  const router = useRouter();
  const { t } = useI18n();
  const { toast } = useToast();
  const id = typeof params.id === 'string' ? params.id : '';
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payDate, setPayDate] = useState(todayInput());
  const [payTime, setPayTime] = useState(nowTime());
  const [payReference, setPayReference] = useState('');
  const [payReceipt, setPayReceipt] = useState<PaymentReceiptData | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    if (!id) return;
    setLoading(true);
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    apiClient.get<CustomerProfile>(`/customers/${id}/profile${q.toString() ? `?${q.toString()}` : ''}`)
      .then((res) => setProfile(res.data ?? null))
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id, from, to]);

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSubmitting(true);
    try {
      const amount = Number(payAmount);
      const paidAt = payDate ? new Date(`${payDate}T${payTime || '00:00'}:00`).toISOString() : undefined;
      const res = await apiClient.post<Record<string, unknown>>(`/customers/${profile.id}/credit-payment`, {
        amount,
        method: payMethod,
        paymentDate: paidAt,
        reference: payReference.trim() || undefined,
      });
      toast(t('paymentRecorded'), 'success');
      setPayReceipt({
        receiptNumber: (res.data?.receiptNumber as string | undefined) ?? null,
        customerName: profile.name,
        amount,
        method: payMethod,
        paymentDate: (res.data?.paymentDate as string | undefined) ?? paidAt,
        reference: payReference.trim() || null,
        remainingBalance: Math.max(0, profile.outstandingBalance - amount),
      });
      setPayOpen(false);
      setPayAmount('');
      setPayReference('');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const shareStatement = () => {
    if (!profile) return;
    const lines = (profile.recentPayments ?? []).map((p) => `${formatDateTime(p.paymentDate)} — ${formatCurrency(p.amount)}${p.receiptNumber || p.reference ? ` (${p.receiptNumber || p.reference})` : ''}`).join('\n');
    const text = `*${t('statement')}: ${profile.name}*\n${t('outstandingCredit')}: ${formatCurrency(profile.outstandingBalance)}\n${t('creditLimit')}: ${formatCreditLimit(profile.creditLimit, t('noCreditLimit'))}\n\n${lines || t('noData')}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  const fs = profile?.financialSummary;

  return (
    <PageWrapper
      title={t('customerProfile')}
      description={profile?.name ?? ''}
      breadcrumb={[t('businessOwner'), t('customers'), t('customerProfile')]}
      actions={
        <div className="flex items-center gap-2">
          <button onClick={() => router.push('/owner/customers')} className="btn-outline inline-flex items-center gap-2 text-sm"><ArrowLeft size={16} /> {t('back')}</button>
          {profile && (profile.outstandingBalance > 0) && (
            <button onClick={() => { setPayAmount(''); setPayMethod('cash'); setPayDate(todayInput()); setPayTime(nowTime()); setPayReference(''); setPayOpen(true); }} className="btn-navy inline-flex items-center gap-2"><HandCoins size={16} /> {t('recordPayment')}</button>
          )}
          {profile && (
            <button onClick={shareStatement} className="btn-teal inline-flex items-center gap-2"><Share2 size={16} /> {t('sendReminder')}</button>
          )}
        </div>
      }
    >
      {loading ? (
        <div className="space-y-6">
          <SkeletonCard rows={4} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} rows={1} />)}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SkeletonCard rows={5} />
            <SkeletonCard rows={5} />
          </div>
        </div>
      ) : !profile ? (
        <div className="surface-card"><EmptyState message={t('noData')} /></div>
      ) : (
        <div className="space-y-6">
          <Reveal><div className="surface-card p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-xl font-bold text-primary">{profile.name}</h2>
                <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {profile.phone && <p>{t('phone')}: {profile.phone}</p>}
                  {profile.email && <p>{t('email')}: {profile.email}</p>}
                  {profile.address && <p>{t('address')}: {profile.address}</p>}
                  {profile.notes && <p>{t('notes')}: {profile.notes}</p>}
                </div>
              </div>
              {profile.isBlacklisted ? <Pill tone="red">{t('blacklisted')}</Pill> : profile.outstandingBalance > 0 ? <Pill tone="amber">{t('owed')}</Pill> : <Pill tone="green">{t('paidAll')}</Pill>}
            </div>
          </div></Reveal>

          <div className="surface-card p-4 flex flex-wrap items-end gap-3">
            <div><label className="block text-xs font-medium mb-1">{t('from')}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">{t('to')}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" /></div>
            <button onClick={() => { setFrom(''); setTo(''); }} className="btn-outline">{t('allTime')}</button>
          </div>
          <Stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StaggerItem><StatsCard title={t('totalPurchases')} value={formatCurrency(fs?.totalPurchases ?? 0)} tone="navy" /></StaggerItem>
            <StaggerItem><StatsCard title={t('totalPaid')} value={formatCurrency(fs?.totalPaid ?? 0)} tone="teal" /></StaggerItem>
            <StaggerItem><StatsCard title={t('outstandingCredit')} value={formatCurrency(fs?.outstandingBalance ?? 0)} tone="red" /></StaggerItem>
            <StaggerItem><StatsCard title={t('creditLimit')} value={formatCreditLimit(fs?.creditLimit, t('noCreditLimit'))} tone="gold" /></StaggerItem>
          </Stagger>

          <Reveal className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="surface-card overflow-x-auto">
              <div className="px-4 py-3 border-b border-border font-semibold text-foreground">{t('recentPurchases')}</div>
              {(profile.recentSales ?? []).length === 0 ? (
                <div className="p-4"><EmptyState message={t('noData')} /></div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                    <tr>
                      <th className="px-4 py-3">{t('products')}</th>
                      <th className="px-4 py-3">{t('date')}</th>
                      <th className="px-4 py-3 text-right">{t('total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {profile.recentSales.map((s) => (
                      <tr key={s.id} className="hover:bg-muted transition-colors">
                        <td className="px-4 py-3 max-w-[220px]">
                          <p className="font-medium text-foreground truncate" title={saleProductNames(s)}>{saleProductNames(s)}</p>
                          <p className="text-xs text-subtle-foreground">{t('quantity')}: {saleItemCount(s)}</p>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDateTime(s.saleDate)}</td>
                        <td className="px-4 py-3 text-right font-semibold">{formatCurrency(s.grandTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="surface-card overflow-x-auto">
              <div className="px-4 py-3 border-b border-border font-semibold text-foreground">{t('creditHistory')}</div>
              {(profile.ledger ?? []).length === 0 ? (
                <div className="p-4"><EmptyState message={t('noData')} /></div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                    <tr>
                      <th className="px-4 py-3">{t('date')}</th>
                      <th className="px-4 py-3">{t('type')}</th>
                      <th className="px-4 py-3 text-right">{t('amount')}</th>
                      <th className="px-4 py-3 text-right">{t('balance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {profile.ledger.map((l) => (
                      <tr key={l.id} className="hover:bg-muted transition-colors">
                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                          {formatDateTime(l.createdAt)}
                          {(l.receiptNumber || l.reference) && <span className="block text-xs text-subtle-foreground">{l.receiptNumber || l.reference}</span>}
                        </td>
                        <td className="px-4 py-3"><Pill tone={l.type === 'CHARGE' ? 'amber' : 'green'}>{ledgerTypeKey[l.type as keyof typeof ledgerTypeKey] ? t(ledgerTypeKey[l.type as keyof typeof ledgerTypeKey]) : l.type}</Pill></td>
                        <td className="px-4 py-3 text-right font-semibold">{formatCurrency(l.amount)}</td>
                        <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(l.balanceAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Reveal>
        </div>
      )}

      <Modal open={payOpen} title={`${t('recordPayment')} — ${profile?.name ?? ''}`} onClose={() => setPayOpen(false)}>
        <form onSubmit={submitPayment} className="space-y-4">
          <p className="text-sm text-muted-foreground">{t('outstandingCredit')}: <span className="font-semibold text-foreground">{formatCurrency(profile?.outstandingBalance ?? 0)}</span></p>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('amount')}</label>
            <input required type="number" min={1} max={profile?.outstandingBalance} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="input-field" />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('paymentMethod')}</label>
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="input-field">
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{paymentMethodLabel(t, m)}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('paymentDate')}</label>
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="input-field" />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('time')}</label>
              <input type="time" value={payTime} onChange={(e) => setPayTime(e.target.value)} className="input-field" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('paymentReference')}</label>
            <input value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder={t('referencePlaceholder')} className="input-field" />
          </div>
          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('loading') : t('save')}</button>
        </form>
      </Modal>

      <PaymentReceiptModal receipt={payReceipt} onClose={() => setPayReceipt(null)} />
    </PageWrapper>
  );
}
