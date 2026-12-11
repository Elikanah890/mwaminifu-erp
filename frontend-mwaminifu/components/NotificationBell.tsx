'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { useI18n } from '@/lib/context/I18nContext';
import { useToast } from '@/components/Toast';
import { errorMessage, formatCurrency, formatDateTime } from '@/lib/format';
import { damageDecisionLabel } from '@/lib/i18n/labels';

type AppNotification = {
  id: string;
  title: string;
  body: string;
  type?: string | null;
  data?: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: string;
  shopId?: string | null;
};

export default function NotificationBell({ role, shopId }: { role: string; shopId?: string | null }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [limitFor, setLimitFor] = useState<string | null>(null);
  const [limitValue, setLimitValue] = useState('');
  const [damageDecision, setDamageDecision] = useState<{ notification: AppNotification; decision: string; price: string } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  const load = () => {
    apiClient.get<AppNotification[]>('/notifications')
      .then((res) => setItems(res.data ?? []))
      .catch(() => {});
  };

  useEffect(() => {
    load();
    const id = window.setInterval(load, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const approvalTypes = ['CREDIT_SALE', 'EXPENSE', 'STOCK_ADJUSTMENT', 'DAMAGE', 'STOCK_COUNT'];
  const isDecided = (n: AppNotification) => ['APPROVED', 'REJECTED', 'AUTO_REJECTED'].includes(String(n.data?.status || ''));
  const pendingItems = items.filter((n) => approvalTypes.includes(String(n.data?.type || '')) && !isDecided(n));
  const decidedItems = items.filter((n) => approvalTypes.includes(String(n.data?.type || '')) && isDecided(n));
  const otherItems = items.filter((n) => !approvalTypes.includes(String(n.data?.type || '')));
  const orderedItems = [...pendingItems, ...decidedItems, ...otherItems];
  const unread = items.filter((n) => !n.isRead).length;

  const markRead = async (id: string) => {
    await apiClient.put(`/notifications/${id}/read`).catch(() => {});
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  };

  const act = async (notification: AppNotification, action: 'approve' | 'reject') => {
    const requestId = notification.data?.requestId;
    const targetShop = notification.shopId || shopId;
    if (!requestId || !targetShop) return;
    setBusyId(notification.id);
    try {
      await apiClient.post(`/shops/${targetShop}/approval-requests/${requestId}/${action}`, {});
      await markRead(notification.id);
      toast(action === 'approve' ? t('approved') : t('rejected'), 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const actExpense = async (notification: AppNotification, action: 'approve' | 'reject') => {
    const expenseId = notification.data?.expenseId;
    if (!expenseId) return;
    setBusyId(notification.id);
    try {
      await apiClient.put(`/expenses/${expenseId}/${action}`);
      await markRead(notification.id);
      toast(action === 'approve' ? t('approved') : t('rejected'), 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const actDamage = async (notification: AppNotification, decision: string, price?: string) => {
    const damageId = notification.data?.damageId;
    const targetShop = notification.shopId || shopId;
    if (!damageId || !targetShop) return;
    setBusyId(notification.id);
    try {
      await apiClient.post(`/shops/${targetShop}/damage-reports/${damageId}/decide`, { decision, damagedPrice: price ? Number(price) : undefined, verified: decision !== 'REJECT' });
      await markRead(notification.id);
      toast(decision === 'REJECT' ? t('reportRejected') : t('lossRecorded'), 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const actStockCount = async (notification: AppNotification, action: 'approve' | 'reject') => {
    const countId = notification.data?.countId;
    const targetShop = notification.shopId || shopId;
    if (!countId || !targetShop) return;
    const loss = Number(notification.data?.shortageValue || 0);
    if (action === 'approve' && !window.confirm(`${t('approveCount')}? ${t('lossValue')}: ${formatCurrency(loss)}. ${t('stockCountLossNote')}`)) return;
    setBusyId(notification.id);
    try {
      await apiClient.post(`/shops/${targetShop}/stock-counts/${countId}/${action}`, {});
      await markRead(notification.id);
      toast(action === 'approve' ? t('countApprovedMsg') : t('countRejectedMsg'), 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const increase = async (notification: AppNotification) => {
    const requestId = notification.data?.requestId;
    const targetShop = notification.shopId || shopId;
    if (!requestId || !targetShop || !Number(limitValue)) return;
    setBusyId(notification.id);
    try {
      await apiClient.post(`/shops/${targetShop}/approval-requests/${requestId}/increase-limit`, { limit: Number(limitValue) });
      await markRead(notification.id);
      toast(t('savedChanges'), 'success');
      setLimitFor(null);
      setLimitValue('');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => { setOpen((v) => !v); if (!open) load(); }}
        className="relative rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-brand"
        aria-label={t('notifications')}
      >
        <Bell size={19} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-danger px-1 text-center text-[10px] font-bold leading-[18px] text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[340px] max-w-[90vw] rounded-xl border border-border bg-card shadow-xl">
          <div className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">{t('notifications')}</div>
          <div className="max-h-[420px] overflow-y-auto">
            {orderedItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t('noData')}</p>
            ) : (
              orderedItems.map((notification, index) => {
                const requestId = notification.data?.requestId;
                const decided = isDecided(notification);
                const isCreditRequest = notification.data?.type === 'CREDIT_SALE' && role === 'BUSINESS_OWNER' && Boolean(requestId) && !decided;
                const expenseId = notification.data?.expenseId;
                const isExpenseRequest = notification.data?.type === 'EXPENSE' && role === 'BUSINESS_OWNER' && Boolean(expenseId) && !decided;
                const isStockRequest = notification.data?.type === 'STOCK_ADJUSTMENT' && role === 'BUSINESS_OWNER' && Boolean(requestId) && !decided;
                const isStockCountRequest = notification.data?.type === 'STOCK_COUNT' && role === 'BUSINESS_OWNER' && Boolean(notification.data?.countId) && !decided;
                const isDamageRequest = notification.data?.type === 'DAMAGE' && role === 'BUSINESS_OWNER' && Boolean(notification.data?.damageId) && !decided;
                return (
                  <Fragment key={notification.id}>
                    {index === 0 && pendingItems.length > 0 && (
                      <div className="bg-muted/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle-foreground">{t('awaitingDecision')}</div>
                    )}
                    {index === pendingItems.length && decidedItems.length > 0 && (
                      <div className="bg-muted/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle-foreground">{t('decided')}</div>
                    )}
                  <div className={`border-b border-border px-4 py-3 text-sm ${notification.isRead ? '' : 'bg-muted/40'}`}>
                    <p className="font-semibold text-foreground">{notification.title}</p>
                    <p className="mt-0.5 text-muted-foreground">{notification.body}</p>
                    <p className="mt-1 text-[11px] text-subtle-foreground">{formatDateTime(notification.createdAt)}</p>
                    {isExpenseRequest && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button onClick={() => actExpense(notification, 'approve')} disabled={busyId === notification.id} className="rounded-md bg-secondary px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('approve')}</button>
                        <button onClick={() => actExpense(notification, 'reject')} disabled={busyId === notification.id} className="rounded-md bg-danger px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('reject')}</button>
                      </div>
                    )}
                    {isDamageRequest && (
                      <div className="mt-2 space-y-2">
                        <div className="flex flex-wrap gap-2">
                          {['WRITE_OFF','SELL_DAMAGED','RETURN_SUPPLIER','REJECT'].map((decision) => (
                            <button key={decision} onClick={() => setDamageDecision({ notification, decision, price: '' })} className="rounded-md border border-border-strong px-2 py-1 text-xs font-semibold text-foreground">
                              {damageDecisionLabel(locale, decision)}
                            </button>
                          ))}
                        </div>
                        {damageDecision?.notification.id === notification.id && (
                          <div className="rounded-md border border-border p-2 space-y-2">
                            <p className="text-xs text-foreground">{t('verifyDamageConfirm').replace('{loss}', formatCurrency(Number(notification.data?.loss || 0)))}</p>
                            {(damageDecision.decision === 'SELL_DAMAGED' || damageDecision.decision === 'RETURN_SUPPLIER') && (
                              <input type="number" min={0} value={damageDecision.price} onChange={(e) => setDamageDecision({ ...damageDecision, price: e.target.value })} className="input-field py-1 text-sm" placeholder={t(damageDecision.decision === 'SELL_DAMAGED' ? 'damagedPrice' : 'supplierReturnPrice')} />
                            )}
                            <div className="flex gap-2">
                              <button onClick={() => setDamageDecision(null)} className="rounded-md border border-border-strong px-2 py-1 text-xs">{t('no')}</button>
                              <button onClick={() => actDamage(notification, damageDecision.decision, damageDecision.price)} disabled={busyId === notification.id} className="rounded-md bg-primary px-2 py-1 text-xs font-semibold text-white">{t('yesVerified')}</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {isStockRequest && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button onClick={() => act(notification, 'approve')} disabled={busyId === notification.id} className="rounded-md bg-secondary px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('approve')}</button>
                        <button onClick={() => act(notification, 'reject')} disabled={busyId === notification.id} className="rounded-md bg-danger px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('reject')}</button>
                      </div>
                    )}
                    {notification.data?.type === 'LOW_STOCK' && Boolean(notification.data?.productId) && (
                      <div className="mt-2">
                        <Link href={`/owner/purchases?productId=${String(notification.data.productId)}`} className="rounded-md bg-secondary px-2.5 py-1 text-xs font-semibold text-white">{t('buy')}</Link>
                      </div>
                    )}
                    {isStockCountRequest && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button onClick={() => actStockCount(notification, 'approve')} disabled={busyId === notification.id} className="rounded-md bg-secondary px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('approve')}</button>
                        <button onClick={() => actStockCount(notification, 'reject')} disabled={busyId === notification.id} className="rounded-md bg-danger px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('reject')}</button>
                      </div>
                    )}
                    {isCreditRequest && (
                      <div className="mt-2 space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => act(notification, 'approve')} disabled={busyId === notification.id} className="rounded-md bg-secondary px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('approve')}</button>
                          <button onClick={() => act(notification, 'reject')} disabled={busyId === notification.id} className="rounded-md bg-danger px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('reject')}</button>
                          <button onClick={() => { setLimitFor(String(requestId)); setLimitValue(''); }} className="rounded-md border border-border-strong px-2.5 py-1 text-xs font-semibold text-foreground">{t('increaseLimit')}</button>
                        </div>
                        {limitFor === String(requestId) && (
                          <div className="flex gap-2">
                            <input type="number" min={1} value={limitValue} onChange={(e) => setLimitValue(e.target.value)} className="input-field py-1 text-sm" placeholder={t('creditLimit')} />
                            <button onClick={() => increase(notification)} disabled={busyId === notification.id} className="rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{t('confirm')}</button>
                          </div>
                        )}
                      </div>
                    )}
                  {decided && (
                    <p className={`mt-2 text-xs font-semibold ${String(notification.data?.status) === 'REJECTED' || String(notification.data?.status) === 'AUTO_REJECTED' ? 'text-danger' : 'text-secondary'}`}>
                      {String(notification.data?.status) === 'REJECTED' || String(notification.data?.status) === 'AUTO_REJECTED' ? t('rejected') : t('approved')}
                      {notification.data?.decidedByName ? ` — ${notification.data.decidedByName}` : ''}
                      {notification.data?.decidedAt ? `, ${formatDateTime(String(notification.data.decidedAt))}` : ''}
                    </p>
                  )}
                  </div>
                  </Fragment>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
