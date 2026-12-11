'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { StockCountDetail } from '@/lib/types';
import { formatCurrency, formatDate, errorMessage, formatNumber } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import { SkeletonCard } from '@/components/Spinner';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { ArrowLeft, Save, Send, Check, X } from 'lucide-react';

export default function StockCountDetailPage() {
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const { activeShopId, loading: shopLoading } = useShop();
  const { t } = useI18n();
  const { toast } = useToast();
  const [count, setCount] = useState<StockCountDetail | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    if (!activeShopId || !id) return;
    setLoading(true);
    apiClient.get<StockCountDetail>(`/shops/${activeShopId}/stock-counts/${id}`)
      .then((res) => {
        const next = res.data ?? null;
        setCount(next);
        if (next) {
          const initial: Record<string, string> = {};
          for (const item of next.items) initial[item.id] = item.countedQty === null || item.countedQty === undefined ? '' : String(item.countedQty);
          setQty(initial);
        }
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeShopId, id]);

  const counted = useMemo(() => Object.values(qty).filter((v) => v !== '').length, [qty]);
  const totals = useMemo(() => {
    if (!count) return { shortage: 0, surplus: 0 };
    let shortage = 0; let surplus = 0;
    for (const item of count.items) {
      const value = count.status === 'COUNTING'
        ? (qty[item.id] === '' || qty[item.id] === undefined ? 0 : (Number(qty[item.id]) - item.systemQty) * item.unitCost)
        : Number(item.varianceValue || 0);
      if (value < 0) shortage += Math.abs(value); else surplus += value;
    }
    return { shortage, surplus };
  }, [count, qty]);

  const save = async (submitAfter: boolean) => {
    if (!activeShopId || !count) return;
    setSaving(true);
    try {
      const items = count.items.map((item) => ({ itemId: item.id, countedQty: qty[item.id] === '' ? null : Number(qty[item.id]) }));
      await apiClient.put(`/shops/${activeShopId}/stock-counts/${count.id}/items`, { items });
      if (submitAfter) {
        await apiClient.post(`/shops/${activeShopId}/stock-counts/${count.id}/submit`, {});
        toast(t('countSubmitted'), 'success');
      } else {
        toast(t('savedChanges'), 'success');
      }
      load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };

  const decide = async (action: 'approve' | 'reject') => {
    if (!activeShopId || !count) return;
    const message = action === 'approve'
      ? `${t('approveCount')}? ${t('lossValue')}: ${formatCurrency(totals.shortage)}. ${t('stockCountLossNote')}`
      : `${t('rejectCount')}?`;
    if (!window.confirm(message)) return;
    setSaving(true);
    try {
      await apiClient.post(`/shops/${activeShopId}/stock-counts/${count.id}/${action}`, {});
      toast(action === 'approve' ? t('countApprovedMsg') : t('countRejectedMsg'), 'success');
      load();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSaving(false); }
  };

  if (shopLoading || loading) return <PageWrapper title={t('stockCountDetail')}><SkeletonCard rows={8} /></PageWrapper>;

  return (
    <PageWrapper title={`${t('stockCountDetail')} — ${count?.type === 'SPOT' ? t('spotCount') : t('fullCount')}`} description={count ? formatDate(count.createdAt) : ''} breadcrumb={[t('businessOwner'), t('inventory'), t('stockCounts'), count?.type || '']}
      actions={<Link href="/owner/stock-counts" className="btn-outline inline-flex items-center gap-2"><ArrowLeft size={16} /> {t('back')}</Link>}>
      {error && <div className="bg-danger/10 border border-danger/25 text-danger px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
      {count && (
        <>
          <div className="surface-card p-5 mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3"><Pill tone={count.status === 'APPROVED' ? 'green' : count.status === 'REJECTED' ? 'red' : count.status === 'PENDING' ? 'amber' : 'navy'}>{count.status}</Pill><span className="text-sm text-subtle-foreground">{t('countProgress')}: {count.status === 'COUNTING' ? `${counted}/${count.items.length}` : `${count.items.filter((i) => i.countedQty !== null).length}/${count.items.length}`}</span></div>
            <div className="flex gap-4 text-sm"><span>{t('lossValue')}: <strong className="text-danger">{formatCurrency(totals.shortage)}</strong></span><span>{t('surplusValue')}: <strong className="text-secondary">{formatCurrency(totals.surplus)}</strong></span></div>
          </div>
          {count.status === 'COUNTING' && <p className="text-xs text-subtle-foreground mb-3">{t('countInstructions')}</p>}
          {count.status === 'PENDING' && <p className="text-xs text-subtle-foreground mb-3">{t('stockCountLossNote')}</p>}
          <div className="surface-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/70 text-left text-xs uppercase tracking-wider text-subtle-foreground">
                <tr><th className="px-4 py-3">{t('product')}</th><th className="px-4 py-3 text-right">{t('systemQty')}</th><th className="px-4 py-3 text-right">{t('countedQty')}</th><th className="px-4 py-3 text-right">{t('variance')}</th><th className="px-4 py-3 text-right">{t('varianceValue')}</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {count.items.map((item) => {
                  const countedValue = qty[item.id];
                  const variance = count.status === 'COUNTING'
                    ? (countedValue === '' || countedValue === undefined ? null : Number(countedValue) - item.systemQty)
                    : (item.varianceQty ?? null);
                  const varianceValue = variance === null ? null : variance * item.unitCost;
                  return (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-medium">{item.productName}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground">{count.status === 'COUNTING' ? '—' : formatNumber(item.systemQty)}</td>
                      <td className="px-4 py-3 text-right">
                        {count.status === 'COUNTING'
                          ? <input type="number" min={0} step="0.001" value={countedValue ?? ''} onChange={(e) => setQty((prev) => ({ ...prev, [item.id]: e.target.value }))} className="input-field w-28 text-right ml-auto" />
                          : formatNumber(item.countedQty ?? 0)}
                      </td>
                      <td className={`px-4 py-3 text-right font-medium ${variance !== null && variance < 0 ? 'text-danger' : variance !== null && variance > 0 ? 'text-secondary' : ''}`}>{variance === null ? '—' : formatNumber(variance)}</td>
                      <td className={`px-4 py-3 text-right ${varianceValue !== null && varianceValue < 0 ? 'text-danger' : varianceValue !== null && varianceValue > 0 ? 'text-secondary' : ''}`}>{varianceValue === null ? '—' : formatCurrency(varianceValue)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {count.status === 'COUNTING' && (
            <div className="flex flex-wrap justify-end gap-2 mt-4">
              <button disabled={saving} onClick={() => save(false)} className="btn-outline inline-flex items-center gap-2"><Save size={16} /> {t('save')}</button>
              <button disabled={saving} onClick={() => save(true)} className="btn-navy inline-flex items-center gap-2"><Send size={16} /> {t('submitForApproval')}</button>
            </div>
          )}
          {count.status === 'PENDING' && (
            <div className="flex flex-wrap justify-end gap-2 mt-4">
              <button disabled={saving} onClick={() => decide('reject')} className="btn-outline text-danger inline-flex items-center gap-2"><X size={16} /> {t('rejectCount')}</button>
              <button disabled={saving} onClick={() => decide('approve')} className="btn-navy inline-flex items-center gap-2"><Check size={16} /> {t('approveCount')}</button>
            </div>
          )}
          {count.note && <p className="text-xs text-subtle-foreground mt-4">{t('notes')}: {count.note}</p>}
        </>
      )}
    </PageWrapper>
  );
}
