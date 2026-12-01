'use client';

import { ReportPeriod } from '@/lib/types';
import { useI18n } from '@/lib/context/I18nContext';
import { useEffect, useState } from 'react';
import { formatRangeLabel } from '@/lib/report-period';

const PERIODS: { id: ReportPeriod; labelKey: string }[] = [
  { id: 'today', labelKey: 'today' },
  { id: 'yesterday', labelKey: 'yesterday' },
  { id: 'week', labelKey: 'thisWeek' },
  { id: 'lastWeek', labelKey: 'lastWeek' },
  { id: 'last7', labelKey: 'last7Days' },
  { id: 'last30', labelKey: 'last30Days' },
  { id: 'month', labelKey: 'thisMonth' },
  { id: 'lastMonth', labelKey: 'lastMonth' },
  { id: 'year', labelKey: 'thisYear' },
  { id: 'lastYear', labelKey: 'lastYear' },
  { id: 'custom', labelKey: 'customRange' },
];

export default function PeriodSelector({
  period,
  onChange,
  from,
  to,
  onFrom,
  onTo,
  onExport,
  onApply,
}: {
  period: ReportPeriod;
  onChange: (p: ReportPeriod) => void;
  from?: string;
  to?: string;
  onFrom?: (v: string) => void;
  onTo?: (v: string) => void;
  onExport?: () => void;
  onApply?: () => void;
}) {
  const { t } = useI18n();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const rangeLabel = mounted ? formatRangeLabel(period, from, to) : '';

  return (
    <div className="mb-6 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground" htmlFor="report-period">
          {t('reportingPeriod')}
        </label>
        <select
          id="report-period"
          value={period}
          onChange={(e) => onChange(e.target.value as ReportPeriod)}
          className="input-field w-auto max-w-[220px] py-1.5 text-sm"
        >
          {PERIODS.map((p) => (
            <option key={p.id} value={p.id}>
              {t(p.labelKey)}
            </option>
          ))}
        </select>

        <span className="text-sm text-muted-foreground">
          <span className="text-subtle-foreground">{t('dateRange')}: </span>
          {rangeLabel || '…'}
        </span>

        {onExport && (
          <button onClick={onExport} className="btn-outline text-sm ml-auto">{t('csvExport')}</button>
        )}
      </div>

      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label={t('from')}
            max={to || undefined}
            value={from ?? ''}
            onChange={(e) => onFrom?.(e.target.value)}
            className="input-field max-w-[160px]"
          />
          <span className="text-subtle-foreground">—</span>
          <input
            type="date"
            aria-label={t('to')}
            min={from || undefined}
            value={to ?? ''}
            onChange={(e) => onTo?.(e.target.value)}
            className="input-field max-w-[160px]"
          />
          <button onClick={() => (onApply ? onApply() : onChange('custom'))} className="btn-navy text-sm">
            {t('apply')}
          </button>
        </div>
      )}
    </div>
  );
}
