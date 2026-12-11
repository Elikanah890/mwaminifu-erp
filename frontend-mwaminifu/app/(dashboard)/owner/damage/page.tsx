'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Product } from '@/lib/types';
import { formatCurrency, formatDateTime, errorMessage } from '@/lib/format';
import { damageTypeLabel, damageDecisionLabel } from '@/lib/i18n/labels';
import PageWrapper from '@/components/PageWrapper';
import Modal from '@/components/Modal';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { useToast } from '@/components/Toast';
import { Plus } from 'lucide-react';

type Report = { id: string; productName: string; quantity: number; damageType: string; notes?: string | null; status: string; decision?: string | null; lossAmount: number; createdAt: string };
const TYPES = ['Broken', 'Wet', 'Factory defect', 'Other'];

export default function DamagePage() {
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [expiring, setExpiring] = useState<Array<{ id: string; name: string; stock: number; expiryDate: string; daysLeft: number; expired: boolean; lossValue: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ productId: '', quantity: '1', damageType: 'Broken', notes: '', imageUrl: '' });
  const { locale } = useI18n();
  const [decisionTarget, setDecisionTarget] = useState<{ report: Report; decision: string } | null>(null);
  const [decisionPrice, setDecisionPrice] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);

  const load = () => {
    if (!activeShopId) return;
    setLoading(true);
    Promise.all([
      apiClient.get<Product[]>(`/shops/${activeShopId}/products?limit=200`),
      apiClient.get<Report[]>(`/shops/${activeShopId}/damage-reports`),
      apiClient.get<Array<{ id: string; name: string; stock: number; expiryDate: string; daysLeft: number; expired: boolean; lossValue: number }>>(`/shops/${activeShopId}/products/expiring`),
    ]).then(([p, r, e]) => { setProducts(p.data ?? []); setReports(r.data ?? []); setExpiring(e.data ?? []); })
      .catch((err) => toast(errorMessage(err), 'error'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeShopId]);

  const report = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShopId) return;
    try {
      await apiClient.post(`/shops/${activeShopId}/damage-reports`, { ...form, quantity: Number(form.quantity) });
      toast(t('damageReported'), 'success'); setOpen(false); setForm({ productId: '', quantity: '1', damageType: 'Broken', notes: '', imageUrl: '' }); load();
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const openDecision = (report: Report, decision: string) => {
    setDecisionTarget({ report, decision });
    setDecisionPrice('');
  };

  const confirmDecision = async () => {
    if (!decisionTarget || !activeShopId) return;
    const { report, decision } = decisionTarget;
    const needsPrice = decision === 'SELL_DAMAGED' || decision === 'RETURN_SUPPLIER';
    if (needsPrice && !Number(decisionPrice)) return;
    setDecisionBusy(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/damage-reports/${report.id}/decide`, {
        decision,
        damagedPrice: needsPrice ? Number(decisionPrice) : undefined,
        verified: decision !== 'REJECT',
      });
      toast(decision === 'REJECT' ? t('reportRejected') : t('lossRecorded'), 'success');
      setDecisionTarget(null);
      load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setDecisionBusy(false); }
  };

  return (
    <PageWrapper title={t('damageReports')} description={t('damageReports')} breadcrumb={[t('inventory'), t('damageReports')]}>
      <div className="mb-4 flex justify-end">
        <button onClick={() => setOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('reportDamage')}</button>
      </div>
      {expiring.length > 0 && (
        <div className="surface-card mb-4 overflow-x-auto">
          <div className="px-4 py-3 font-semibold text-foreground">{t('expiringSoon')}</div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border">
              {expiring.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-2 font-medium">{item.name}</td>
                  <td className="px-4 py-2 text-right">{item.stock}</td>
                  <td className={`px-4 py-2 font-semibold ${item.expired ? 'text-danger' : 'text-warning'}`}>
                    {item.expired ? t('expiredAwaitingDecision') : `${item.daysLeft} ${t('daysLeft')}`}
                  </td>
                  <td className="px-4 py-2 text-right text-danger">{formatCurrency(item.lossValue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shopLoading || loading ? <SkeletonTable rows={8} /> : reports.length === 0 ? <div className="surface-card"><EmptyState message={t('noData')} /></div> : (
        <div className="surface-card overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-subtle-foreground"><tr>
            <th className="px-4 py-3">{t('date')}</th><th className="px-4 py-3">{t('product')}</th><th className="px-4 py-3 text-right">{t('quantity')}</th><th className="px-4 py-3">{t('type')}</th><th className="px-4 py-3 text-right">{t('loss')}</th><th className="px-4 py-3">{t('status')}</th><th className="px-4 py-3">{t('decision')}</th><th className="px-4 py-3 text-right">{t('actions')}</th>
          </tr></thead>
          <tbody className="divide-y divide-border">{reports.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
              <td className="px-4 py-3">{r.productName}</td>
              <td className="px-4 py-3 text-right">{r.quantity}</td>
              <td className="px-4 py-3 text-muted-foreground">{damageTypeLabel(locale, r.damageType)}</td>
              <td className="px-4 py-3 text-right font-semibold text-danger">{formatCurrency(r.lossAmount)}</td>
              <td className="px-4 py-3 text-muted-foreground">{r.status}</td>
              <td className="px-4 py-3 text-muted-foreground">{damageDecisionLabel(locale, r.decision)}</td>
              <td className="px-4 py-3 text-right space-x-2">
                {r.status === 'PENDING' && <>
                  <button onClick={() => openDecision(r, 'WRITE_OFF')} className="text-xs text-danger hover:underline">{t('fullWriteOff')}</button>
                  <button onClick={() => openDecision(r, 'SELL_DAMAGED')} className="text-xs text-secondary hover:underline">{t('sellDamaged')}</button>
                  <button onClick={() => openDecision(r, 'RETURN_SUPPLIER')} className="text-xs text-primary hover:underline">{t('returnToSupplier')}</button>
                  <button onClick={() => openDecision(r, 'REJECT')} className="text-xs text-muted-foreground hover:underline">{t('reject')}</button>
                </>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <Modal open={open} title={t('reportDamage')} onClose={() => setOpen(false)}>
        <form onSubmit={report} className="space-y-3">
          <select required value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className="input-field">
            <option value="">{t('product')}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input required type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="input-field" placeholder={t('quantity')} />
          <select value={form.damageType} onChange={(e) => setForm({ ...form, damageType: e.target.value })} className="input-field">{TYPES.map((type) => <option key={type} value={type}>{damageTypeLabel(locale, type)}</option>)}</select>
          <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="input-field" placeholder={t('notes')} />
          <input value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} className="input-field" placeholder={t('photoOptional')} />
          <button type="submit" className="btn-navy w-full">{t('save')}</button>
        </form>
      </Modal>
      <Modal open={!!decisionTarget} title={t('verifyDamageConfirm')} onClose={() => setDecisionTarget(null)}>
        {decisionTarget && (
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              {t('verifyDamageConfirm').replace('{loss}', formatCurrency(decisionTarget.report.lossAmount))} — {decisionTarget.report.productName} × {decisionTarget.report.quantity}
            </p>
            {(decisionTarget.decision === 'SELL_DAMAGED' || decisionTarget.decision === 'RETURN_SUPPLIER') && (
              <input type="number" min={0} value={decisionPrice} onChange={(e) => setDecisionPrice(e.target.value)} placeholder={t(decisionTarget.decision === 'SELL_DAMAGED' ? 'damagedPrice' : 'supplierReturnPrice')} className="input-field" />
            )}
            <div className="flex gap-3">
              <button onClick={() => setDecisionTarget(null)} className="btn-outline flex-1">{t('no')}</button>
              <button onClick={confirmDecision} disabled={decisionBusy} className="btn-navy flex-1">{decisionBusy ? t('loading') : t('yesVerified')}</button>
            </div>
          </div>
        )}
      </Modal>
    </PageWrapper>
  );
}
