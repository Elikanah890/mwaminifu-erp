/**
 * Reporting periods shared by every date-based report.
 *
 * Boundaries are calculated in the business timezone (Africa/Dar_es_Salaam,
 * UTC+3, no DST) and returned as UTC instants for Prisma queries. This avoids
 * the classic "first day of the month shows zero" bug where server-UTC
 * boundaries miss sales recorded just after local midnight.
 */

export type ReportPeriod =
  | 'today'
  | 'yesterday'
  | 'week'
  | 'lastWeek'
  | 'last7'
  | 'last30'
  | 'month'
  | 'lastMonth'
  | 'year'
  | 'lastYear'
  | 'custom';

export const REPORT_PERIODS: ReportPeriod[] = [
  'today',
  'yesterday',
  'week',
  'lastWeek',
  'last7',
  'last30',
  'month',
  'lastMonth',
  'year',
  'lastYear',
  'custom',
];

export const isReportPeriod = (value: unknown): value is ReportPeriod =>
  typeof value === 'string' && (REPORT_PERIODS as string[]).includes(value);

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Ymd {
  y: number;
  m: number;
  d: number;
}

/** Calendar parts of an instant as seen in the business timezone. */
function eatParts(date: Date): Ymd {
  const shifted = new Date(date.getTime() + EAT_OFFSET_MS);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth(),
    d: shifted.getUTCDate(),
  };
}

/** UTC instant for 00:00 business-time on the given calendar date. */
function eatMidnight(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - EAT_OFFSET_MS);
}

function addDays(ymd: Ymd, days: number): Ymd {
  const next = new Date(Date.UTC(ymd.y, ymd.m, ymd.d + days));
  return { y: next.getUTCFullYear(), m: next.getUTCMonth(), d: next.getUTCDate() };
}

/** Monday-based start of the business week containing the date. */
function startOfWeek(ymd: Ymd): Ymd {
  const weekday = new Date(Date.UTC(ymd.y, ymd.m, ymd.d)).getUTCDay(); // 0=Sun
  const diff = weekday === 0 ? -6 : 1 - weekday;
  return addDays(ymd, diff);
}

function parseYmd(value?: string): Ymd | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) {
    return { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) };
  }
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) return null;
  return eatParts(parsed);
}

export interface ReportRange {
  from: Date;
  to: Date;
}

/**
 * Resolve a reporting period to an inclusive UTC range.
 *
 * - week / lastWeek use real Monday–Sunday calendar weeks.
 * - last7 / last30 are rolling windows that include today.
 * - month / lastMonth use real calendar month boundaries.
 * - year / lastYear use real calendar year boundaries.
 * - custom accepts YYYY-MM-DD (business time) and falls back to the last 30
 *   days when the range is missing or reversed.
 */
export function resolveReportRange(
  period: ReportPeriod = 'month',
  from?: string,
  to?: string,
  now: Date = new Date()
): ReportRange {
  const today = eatParts(now);
  let start: Ymd;
  let end: Ymd;

  switch (period) {
    case 'today':
      start = today;
      end = today;
      break;
    case 'yesterday':
      start = addDays(today, -1);
      end = addDays(today, -1);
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

  const fromDate = eatMidnight(start.y, start.m, start.d);
  const toDate = new Date(eatMidnight(end.y, end.m, end.d).getTime() + DAY_MS - 1);
  return { from: fromDate, to: toDate };
}

/** YYYY-MM-DD key in the business timezone, used for grouping chart points. */
export function eatDateKey(date: Date): string {
  const { y, m, d } = eatParts(date);
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Business-time day number, used for month grouping labels. */
export function eatDayOfMonth(date: Date): number {
  return eatParts(date).d;
}

export function eatMonthLabel(date: Date, locale = 'en-US'): string {
  const { y, m } = eatParts(date);
  return new Date(Date.UTC(y, m, 1)).toLocaleDateString(locale, { month: 'short' });
}

/** Start of a business-time YYYY-MM-DD date (inclusive), or null if invalid. */
export function businessDateStart(value?: string): Date | null {
  const parsed = parseYmd(value);
  if (!parsed) return null;
  return eatMidnight(parsed.y, parsed.m, parsed.d);
}

/** End of a business-time YYYY-MM-DD date (inclusive), or null if invalid. */
export function businessDateEnd(value?: string): Date | null {
  const parsed = parseYmd(value);
  if (!parsed) return null;
  return new Date(eatMidnight(parsed.y, parsed.m, parsed.d).getTime() + DAY_MS - 1);
}


/** True when both instants fall on the same business-time calendar day. */
export function isSameBusinessDay(a: Date, b: Date): boolean {
  const pa = eatParts(a);
  const pb = eatParts(b);
  return pa.y === pb.y && pa.m === pb.m && pa.d === pb.d;
}
