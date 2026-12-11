'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { LenderSummary } from '@/lib/types';
import { formatCurrency, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import Modal from '@/components/Modal';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { useToast } from '@/components/Toast';
import { Plus, Landmark, Phone } from 'lucide-react';

export default function LendersPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const [lenders, setLenders] = useState<LenderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', notes: '' });

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    apiClient.get<LenderSummary[]>(`/shops/${activeShopId}/lenders`)
      .then((res) => setLenders(res.data ?? []))
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeShopId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId || !form.name.trim()) return;
    setSaving(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/contacts`, { ...form, type: 'LENDER' });
      toast(t('contactSaved'), 'success');
      setOpen(false);
      setForm({ name: '', phone: '', notes: '' });
      load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };

  const totalOutstanding = lenders.reduce((sum, l) => sum + Number(l.totalOutstanding || 0), 0);

  return (
    <PageWrapper title={t('lenders')} description={t('lenderDetails')} breadcrumb={[t('businessOwner'), t('people'), t('lenders')]}
      actions={<button onClick={() => setOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addLender')}</button>}>
      <div className="surface-card p-5 mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-2 text-primary"><Landmark size={20} /></span><span className="font-semibold">{t('balanceDue')}</span></div>
        <span className="text-xl font-bold text-primary">{formatCurrency(totalOutstanding)}</span>
      </div>
      {shopLoading || loading ? <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} rows={2} />)}</div>
        : lenders.length === 0 ? <div className="surface-card"><EmptyState message={t('noContacts')} /></div> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {lenders.map((lender) => (
              <Link key={`${lender.contactId || 'name'}-${lender.name}`} href={`/owner/lenders/${encodeURIComponent(lender.contactId || lender.name)}`} className="surface-card p-5 hover:shadow-md transition-shadow">
                <p className="font-semibold text-foreground">{lender.name}</p>
                {lender.phone && <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1"><Phone size={12} /> {lender.phone}</p>}
                <div className="grid grid-cols-2 gap-2 mt-4 text-xs">
                  <div><p className="text-subtle-foreground">{t('purchasesTotal')}</p><p className="font-semibold">{formatCurrency(lender.totalBorrowed)}</p></div>
                  <div><p className="text-subtle-foreground">{t('outstanding')}</p><p className="font-semibold text-danger">{formatCurrency(lender.totalOutstanding)}</p></div>
                </div>
                <p className="text-xs text-primary mt-3">{t('viewDetails')} →</p>
              </Link>
            ))}
          </div>
        )}
      <Modal open={open} title={t('addLender')} onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          <div><label className="block text-sm font-medium mb-1">{t('contactName')}</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" /></div>
          <div><label className="block text-sm font-medium mb-1">{t('contactPhone')}</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" /></div>
          <div><label className="block text-sm font-medium mb-1">{t('notes')}</label><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="input-field" /></div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className="btn-outline">{t('cancel')}</button><button disabled={saving} className="btn-navy">{saving ? t('saving') : t('save')}</button></div>
        </form>
      </Modal>
    </PageWrapper>
  );
}
