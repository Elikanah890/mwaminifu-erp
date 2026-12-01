import type { ReportPeriod } from '@/lib/types';

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000; // Africa/Dar_es_Salaam (UTC+3, no DST)
const DAY_MS = 24 * 60 * 60 * 1000;

interface Ymd {
  y: number;
  m: number;
  d: number;
}

function eatParts(date: Date): Ymd {
  const shifted = new Date(date.getTime() + EAT_OFFSET_MS);
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth(), d: shifted.getUTCDate() };
}

function eatMidnight(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - EAT_OFFSET_MS);
}

function addDays(ymd: Ymd, days: number): Ymd {
  const next = new Date(Date.UTC(ymd.y, ymd.m, ymd.d + days));
  return { y: next.getUTCFullYear(), m: next.getUTCMonth(), d: next.getUTCDate() };
}

function startOfWeek(ymd: Ymd): Ymd {
  const weekday = new Date(Date.UTC(ymd.y, ymd.m, ymd.d)).getUTCDay();
  const diff = weekday === 0 ? -6 : 1 - weekday;
  return addDays(ymd, diff);
}

function parseYmd(value?: string): Ymd | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) };
}

export interface ReportRange {
  from: Date;
  to: Date;
}

/** Same business-timezone ranges as the backend, for client-side filtering. */
export function resolveReportRange(
  period: ReportPeriod,
  from?: string,
  to?: string,
  now: Date = new Date()
): ReportRange {
  const today = eatParts(now);
  let start: Ymd;
  let end: Ymd;

  switch (period) {
    case 'today':
      start = end = today;
      break;
    case 'yesterday':
      start = end = addDays(today, -1);
      break;
    case 'week':
      start = startOfWeek(today);
      end = addDays(start, 6);
      break;
    case 'lastWeek':
      start = addDays(startOfWeek(today), -7);
      end = addDays(start, 6);
      break;
    case 'last7':
      start = addDays(today, -6);
      end = today;
      break;
    case 'last30':
      start = addDays(today, -29);
      end = today;
      break;
    case 'month':
      start = { y: today.y, m: today.m, d: 1 };
      end = { y: today.y, m: today.m + 1, d: 0 };
      break;
    case 'lastMonth':
      start = { y: today.y, m: today.m - 1, d: 1 };
      end = { y: today.y, m: today.m, d: 0 };
      break;
    case 'year':
      start = { y: today.y, m: 0, d: 1 };
      end = { y: today.y, m: 11, d: 31 };
      break;
    case 'lastYear':
      start = { y: today.y - 1, m: 0, d: 1 };
      end = { y: today.y - 1, m: 11, d: 31 };
      break;
    case 'custom': {
      const customFrom = parseYmd(from) ?? addDays(today, -29);
      const customTo = parseYmd(to) ?? today;
      const fromMs = eatMidnight(customFrom.y, customFrom.m, customFrom.d).getTime();
      const toMs = eatMidnight(customTo.y, customTo.m, customTo.d).getTime();
      if (toMs < fromMs) {
        start = customTo;
        end = customFrom;
      } else {
        start = customFrom;
        end = customTo;
      }
      break;
    }
    default:
      start = addDays(today, -29);
      end = today;
  }

  return {
    from: eatMidnight(start.y, start.m, start.d),
    to: new Date(eatMidnight(end.y, end.m, end.d).getTime() + DAY_MS - 1),
  };
}

/** YYYY-MM-DD (business timezone) for an instant. */
export function eatDateInput(date: Date): string {
  const { y, m, d } = eatParts(date);
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Human readable range, e.g. "01 Nov 2026 – 30 Nov 2026". */
export function formatRangeLabel(period: ReportPeriod, from?: string, to?: string, now: Date = new Date()): string {
  const { from: start, to: end } = resolveReportRange(period, from, to, now);
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });
  return `${fmt(start)} – ${fmt(end)}`;
}
