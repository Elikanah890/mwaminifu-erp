'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Contact } from '@/lib/types';
import { formatCurrency, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import Modal from '@/components/Modal';
import { SkeletonCard, EmptyState } from '@/components/Spinner';
import { useToast } from '@/components/Toast';
import { Plus, UserRound, Phone } from 'lucide-react';

export default function OthersPage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const [rows, setRows] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', notes: '' });

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    apiClient.get<Contact[]>(`/shops/${activeShopId}/others`)
      .then((res) => setRows(res.data ?? []))
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeShopId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId || !form.name.trim()) return;
    setSaving(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/contacts`, { ...form, type: 'OTHER' });
      toast(t('contactSaved'), 'success');
      setOpen(false);
      setForm({ name: '', phone: '', notes: '' });
      load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };

  return (
    <PageWrapper title={t('others')} description={t('otherDetails')} breadcrumb={[t('businessOwner'), t('people'), t('others')]}
      actions={<button onClick={() => setOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addOther')}</button>}>
      {shopLoading || loading ? <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} rows={2} />)}</div>
        : rows.length === 0 ? <div className="surface-card"><EmptyState message={t('noContacts')} /></div> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rows.map((row) => (
              <Link key={row.id} href={`/owner/others/${row.id}`} className="surface-card p-5 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-2 text-primary"><UserRound size={18} /></span><p className="font-semibold text-foreground">{row.name}</p></div>
                {row.phone && <p className="text-xs text-muted-foreground flex items-center gap-1 mt-2"><Phone size={12} /> {row.phone}</p>}
                <div className="grid grid-cols-2 gap-2 mt-4 text-xs">
                  <div><p className="text-subtle-foreground">{t('transactions')}</p><p className="font-semibold">{row.expenseCount ?? 0}</p></div>
                  <div><p className="text-subtle-foreground">{t('paid')}</p><p className="font-semibold">{formatCurrency(row.totalPaid ?? 0)}</p></div>
                </div>
                <p className="text-xs text-primary mt-3">{t('viewDetails')} →</p>
              </Link>
            ))}
          </div>
        )}
      <Modal open={open} title={t('addOther')} onClose={() => setOpen(false)}>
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
