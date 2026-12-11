'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Contact } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import StatsCard from '@/components/StatsCard';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { Pill } from '@/components/StatusBadge';
import { ArrowLeft, Receipt, Pencil, Trash2 } from 'lucide-react';

type ExpenseRow = { id: string; category: string; amount: number; expenseDate: string; description?: string | null; paymentMethod?: string };
type Detail = { contact: Contact; summary: { expenseCount: number; totalPaid: number }; expenses: ExpenseRow[] };

export default function OtherDetailPage() {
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
    apiClient.get<Detail>(`/shops/${activeShopId}/others/${id}?${q.toString()}`)
      .then((res) => setData(res.data ?? null))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [activeShopId, id, from, to]);

  const openEdit = () => {
    if (!data) return;
    setForm({ name: data.contact.name, phone: data.contact.phone || '', notes: data.contact.notes || '' });
    setEditOpen(true);
  };
  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId || !data) return;
    setSaving(true);
    try {
      await apiClient.put(`/shops/${activeShopId}/contacts/${data.contact.id}`, form);
      toast(t('contactSaved'), 'success');
      setEditOpen(false);
      setData({ ...data, contact: { ...data.contact, ...form } });
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };
  const archive = async () => {
    if (!activeShopId || !data || !window.confirm(`${t('archiveContact')} ${data.contact.name}?`)) return;
    try {
      await apiClient.del(`/shops/${activeShopId}/contacts/${data.contact.id}`);
      toast(t('contactArchived'), 'success');
      router.push('/owner/others');
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  if (shopLoading || loading) return <PageWrapper title={t('otherDetails')}><SkeletonCard rows={6} /></PageWrapper>;

  return (
    <PageWrapper title={data?.contact.name || t('otherDetails')} description={data?.contact.phone || ''} breadcrumb={[t('businessOwner'), t('people'), t('others'), data?.contact.name || '']}
      actions={<div className="flex gap-2"><Link href="/owner/others" className="btn-outline inline-flex items-center gap-2"><ArrowLeft size={16} /> {t('back')}</Link>{data && <><button onClick={openEdit} className="btn-outline inline-flex items-center gap-2"><Pencil size={16} /> {t('edit')}</button><button onClick={archive} className="btn-outline text-danger inline-flex items-center gap-2"><Trash2 size={16} /></button></>}</div>}>
      {error && <div className="bg-danger/10 border border-danger/25 text-danger px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            <StatsCard title={t('transactions')} value={String(data.summary.expenseCount)} tone="navy" icon={<Receipt size={20} />} />
            <StatsCard title={t('paid')} value={formatCurrency(data.summary.totalPaid)} tone="teal" icon={<Receipt size={20} />} />
          </div>
          <div className="surface-card p-4 mb-6 flex flex-wrap items-end gap-3">
            <div><label className="block text-xs font-medium mb-1">{t('from')}</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">{t('to')}</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" /></div>
            <button onClick={() => { setFrom(''); setTo(''); }} className="btn-outline">{t('allTime')}</button>
          </div>
          <div className="surface-card overflow-hidden">
            <h3 className="font-semibold px-5 py-3 border-b border-border">{t('expenses')}</h3>
            {data.expenses.length === 0 ? <EmptyState message={t('noData')} /> : (
              <div className="divide-y divide-border">
                {data.expenses.map((expense) => (
                  <div key={expense.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div><p className="text-sm font-medium">{expense.category}</p><p className="text-xs text-subtle-foreground">{formatDateTime(expense.expenseDate)}{expense.description ? ` · ${expense.description}` : ''}</p></div>
                    <div className="text-right"><p className="text-sm font-semibold">{formatCurrency(expense.amount)}</p><Pill tone="navy">{expense.paymentMethod || 'cash'}</Pill></div>
                  </div>
                ))}
              </div>
            )}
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
