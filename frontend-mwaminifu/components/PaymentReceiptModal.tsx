'use client';

import Modal from '@/components/Modal';
import { useI18n } from '@/lib/context/I18nContext';
import { paymentMethodLabel } from '@/lib/i18n/labels';
import { formatCurrency, formatDateTime } from '@/lib/format';

export type PaymentReceiptData = {
  receiptNumber?: string | null;
  customerName: string;
  amount: number;
  method: string;
  paymentDate?: string | null;
  reference?: string | null;
  remainingBalance: number;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

export default function PaymentReceiptModal({
  receipt,
  onClose,
}: {
  receipt: PaymentReceiptData | null;
  onClose: () => void;
}) {
  const { t } = useI18n();

  const print = () => {
    if (!receipt) return;
    const win = window.open('', '_blank', 'width=380,height=620');
    if (!win) return;
    const rows = [
      [t('receiptNo'), receipt.receiptNumber || '-'],
      [t('customer'), receipt.customerName],
      [t('amount'), formatCurrency(receipt.amount)],
      [t('paymentMethod'), paymentMethodLabel(t, receipt.method)],
      [t('paymentDate'), receipt.paymentDate ? formatDateTime(receipt.paymentDate) : formatDateTime(new Date().toISOString())],
      [t('paymentReference'), receipt.reference || '-'],
      [t('outstandingCredit'), formatCurrency(receipt.remainingBalance)],
    ];
    win.document.write(`<!doctype html><html><head><title>${escapeHtml(t('paymentReceipt'))}</title>
      <style>body{font-family:ui-monospace,monospace;padding:16px;color:#111;font-size:12px}h1{font-size:15px;text-align:center;margin:0 0 12px}table{width:100%;border-collapse:collapse}td{padding:4px 0;vertical-align:top}td:last-child{text-align:right;font-weight:600}hr{border:none;border-top:1px dashed #999;margin:10px 0}</style>
      </head><body><h1>${escapeHtml(t('paymentReceipt'))}</h1><table>${rows
        .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`)
        .join('')}</table><hr/><p style="text-align:center">Mwaminifu</p></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <Modal open={!!receipt} title={t('paymentReceipt')} onClose={onClose}>
      {receipt && (
        <div className="space-y-4">
          <div className="rounded-lg border border-border p-4 text-sm">
            <div className="flex justify-between py-1"><span className="text-muted-foreground">{t('receiptNo')}</span><span className="font-mono font-semibold">{receipt.receiptNumber || '-'}</span></div>
            <div className="flex justify-between py-1"><span className="text-muted-foreground">{t('customer')}</span><span className="font-semibold">{receipt.customerName}</span></div>
            <div className="flex justify-between py-1"><span className="text-muted-foreground">{t('amount')}</span><span className="font-semibold">{formatCurrency(receipt.amount)}</span></div>
            <div className="flex justify-between py-1"><span className="text-muted-foreground">{t('paymentMethod')}</span><span>{paymentMethodLabel(t, receipt.method)}</span></div>
            <div className="flex justify-between py-1"><span className="text-muted-foreground">{t('paymentDate')}</span><span>{formatDateTime(receipt.paymentDate || new Date().toISOString())}</span></div>
            <div className="flex justify-between py-1"><span className="text-muted-foreground">{t('paymentReference')}</span><span>{receipt.reference || '-'}</span></div>
            <div className="flex justify-between py-1 border-t border-border mt-2 pt-2"><span className="text-muted-foreground">{t('outstandingCredit')}</span><span className="font-bold">{formatCurrency(receipt.remainingBalance)}</span></div>
          </div>
          <div className="flex gap-3">
            <button onClick={onClose} className="btn-outline flex-1">{t('close')}</button>
            <button onClick={print} className="btn-navy flex-1">{t('print')}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
