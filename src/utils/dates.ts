import type { DateRange } from '../types';

export type DateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
export type TimeFormat = '12h' | '24h';

interface FormatPrefs {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
}

let prefs: FormatPrefs = { dateFormat: 'DD/MM/YYYY', timeFormat: '12h' };

export function setFormatPrefs(next: Partial<FormatPrefs>): void {
  prefs = { ...prefs, ...next };
}

export function getFormatPrefs(): FormatPrefs {
  return prefs;
}

export function nowIso(): string {
  return new Date().toISOString();
}

const pad = (n: number): string => String(n).padStart(2, '0');

export function formatDate(iso: string, format: DateFormat = prefs.dateFormat): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = pad(d.getDate());
  const mm = pad(d.getMonth() + 1);
  const yyyy = String(d.getFullYear());
  if (format === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  if (format === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  return `${dd}/${mm}/${yyyy}`;
}

export function formatTime(iso: string, format: TimeFormat = prefs.timeFormat): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (format === '24h') return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const h = d.getHours();
  const suffix = h >= 12 ? 'p. m.' : 'a. m.';
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(d.getMinutes())} ${suffix}`;
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)} ${formatTime(iso)}`;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 0, 0, 0, 0);
}

export type RangeKey = 'today' | 'yesterday' | 'last7' | 'thisMonth' | 'lastMonth' | 'custom';

export const RANGE_LABELS: Record<RangeKey, string> = {
  today: 'Hoy',
  yesterday: 'Ayer',
  last7: 'Últimos 7 días',
  thisMonth: 'Este mes',
  lastMonth: 'Mes anterior',
  custom: 'Personalizado',
};

/** Rango [from, to) en ISO UTC, calculado con los límites de día locales del dispositivo. */
export function rangeFor(key: RangeKey, now: Date = new Date(), custom?: { from: string; to: string }): DateRange {
  const today = startOfDay(now);
  let from: Date;
  let to: Date;
  switch (key) {
    case 'today':
      from = today;
      to = addDays(today, 1);
      break;
    case 'yesterday':
      from = addDays(today, -1);
      to = today;
      break;
    case 'last7':
      from = addDays(today, -6);
      to = addDays(today, 1);
      break;
    case 'thisMonth':
      from = new Date(today.getFullYear(), today.getMonth(), 1);
      to = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      break;
    case 'lastMonth':
      from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      to = new Date(today.getFullYear(), today.getMonth(), 1);
      break;
    case 'custom': {
      if (!custom) throw new Error('Rango personalizado sin fechas');
      from = parseInputDate(custom.from);
      to = addDays(parseInputDate(custom.to), 1);
      break;
    }
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Interpreta "YYYY-MM-DD" (input type=date) como fecha local. */
export function parseInputDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}

export function toInputDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fileStamp(date: Date = new Date()): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
