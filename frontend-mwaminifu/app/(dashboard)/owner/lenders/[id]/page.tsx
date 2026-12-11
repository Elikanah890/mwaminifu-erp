'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import StatsCard from '@/components/StatsCard';
import Modal from '@/components/Modal';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { useToast } from '@/components/Toast';
import { Pill } from '@/components/StatusBadge';
import { ArrowLeft, Landmark, HandCoins, Pencil, Trash2 } from 'lucide-react';

type LoanRow = { id: string; lender: string; amount: number; remainingBalance: number; interestRate: number; status: string; dueDate?: string | null; createdAt: string };
type RepaymentRow = { id: string; amount: number; repaymentDate: string; method: string };
type Detail = {
  contact: { id: string | null; name: string; phone?: string | null; notes?: string | null };
  summary: { loanCount: number; totalBorrowed: number; totalOutstanding: number; totalRepaid: number; periodLoans: number; periodRepayments: number };
  loans: LoanRow[];
  repayments: RepaymentRow[];
};

export default function LenderDetailPage() {
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const [data, setData] = useState<Detail | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', notes: '' });
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    if (!activeShopId || !id) return;
    setLoading(true);
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    apiClient.get<Detail>(`/shops/${activeShopId}/lenders/${encodeURIComponent(id)}?${q.toString()}`)
      .then((res) => setData(res.data ?? null))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [activeShopId, id, from, to]);

  const openEdit = () => {
    if (!data?.contact.id) return;
    setForm({ name: data.contact.name, phone: data.contact.phone || '', notes: data.contact.notes || '' });
    setEditOpen(true);
  };
  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId || !data?.contact.id) return;
    setSaving(true);
    try {
      await apiClient.put(`/shops/${activeShopId}/contacts/${data.contact.id}`, form);
      toast(t('contactSaved'), 'success');
      setEditOpen(false);
      setData({ ...data, contact: { ...data.contact, ...form } });
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };
  const archive = async () => {
    if (!activeShopId || !data?.contact.id || !window.confirm(`${t('archiveContact')} ${data.contact.name}?`)) return;
    try {
      await apiClient.del(`/shops/${activeShopId}/contacts/${data.contact.id}`);
      toast(t('contactArchived'), 'success');
      router.push('/owner/lenders');
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  if (shopLoading || loading) return <PageWrapper title={t('lenderDetails')}><SkeletonCard rows={6} /></PageWrapper>;

  return (
    <PageWrapper title={data?.contact.name || t('lenderDetails')} description={data?.contact.phone || ''} breadcrumb={[t('businessOwner'), t('people'), t('lenders'), data?.contact.name || '']}
      actions={<div className="flex gap-2"><Link href="/owner/lenders" className="btn-outline inline-flex items-center gap-2"><ArrowLeft size={16} /> {t('back')}</Link>{data?.contact.id && <><button onClick={openEdit} className="btn-outline inline-flex items-center gap-2"><Pencil size={16} /> {t('edit')}</button><button onClick={archive} className="btn-outline text-danger inline-flex items-center gap-2"><Trash2 size={16} /></button></>}</div>}>
      {error && <div className="bg-danger/10 border border-danger/25 text-danger px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatsCard title={t('total')} value={formatCurrency(data.summary.totalBorrowed)} tone="navy" icon={<Landmark size={20} />} sub={`${data.summary.loanCount} ${t('loans')}`} />
            <StatsCard title={t('outstanding')} value={formatCurrency(data.summary.totalOutstanding)} tone="gold" icon={<Landmark size={20} />} />
            <StatsCard title={t('paid')} value={formatCurrency(data.summary.totalRepaid)} tone="teal" icon={<HandCoins size={20} />} />
            <StatsCard title={t('periodSummary')} value={formatCurrency(data.summary.periodRepayments)} tone="navy" icon={<HandCoins size={20} />} sub={t('paid')} />
          </div>
          <div className="surface-card p-4 mb-6 flex flex-wrap items-end gap-3">
            <div><label className="block text-xs font-medium mb-1">{t('from')}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">{t('to')}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" /></div>
            <button onClick={() => { setFrom(''); setTo(''); }} className="btn-outline">{t('allTime')}</button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="surface-card overflow-hidden">
              <h3 className="font-semibold px-5 py-3 border-b border-border">{t('loans')}</h3>
              {data.loans.length === 0 ? <EmptyState message={t('noData')} /> : (
                <div className="divide-y divide-border max-h-96 overflow-y-auto">
                  {data.loans.map((loan) => (
                    <div key={loan.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div><p className="text-sm font-medium">{formatDateTime(loan.createdAt)}</p><p className="text-xs text-subtle-foreground">{loan.dueDate ? `${t('dueDate')}: ${formatDateTime(loan.dueDate)}` : '-'}</p></div>
                      <div className="text-right"><p className="text-sm font-semibold">{formatCurrency(loan.amount)}</p><Pill tone={loan.status === 'PAID' ? 'green' : 'amber'}>{loan.status}</Pill></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="surface-card overflow-hidden">
              <h3 className="font-semibold px-5 py-3 border-b border-border">{t('repayments')}</h3>
              {data.repayments.length === 0 ? <EmptyState message={t('noData')} /> : (
                <div className="divide-y divide-border max-h-96 overflow-y-auto">
                  {data.repayments.map((r) => (
                    <div key={r.id} className="px-5 py-3 flex items-center justify-between">
                      <div><p className="text-sm font-medium">{formatDateTime(r.repaymentDate)}</p><p className="text-xs text-subtle-foreground">{r.method}</p></div>
                      <p className="text-sm font-semibold text-secondary">{formatCurrency(r.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      <Modal open={editOpen} title={t('editContact')} onClose={() => setEditOpen(false)}>
        <form onSubmit={saveEdit} className="space-y-4">
          <div><label className="block text-sm font-medium mb-1">{t('contactName')}</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" /></div>
          <div><label className="block text-sm font-medium mb-1">{t('contactPhone')}</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" /></div>
          <div><label className="block text-sm font-medium mb-1">{t('notes')}</label><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="input-field" /></div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setEditOpen(false)} className="btn-outline">{t('cancel')}</button><button disabled={saving} className="btn-navy">{saving ? t('saving') : t('save')}</button></div>
        </form>
      </Modal>
    </PageWrapper>
  );
}
