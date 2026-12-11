import { isInternalId } from './staffActivityRecordLink';
import type {
  StaffActivityDay,
  StaffActivityEvent,
  StaffActivityLastEvent,
} from '../../../services/staffActivityService';

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (value: number) => String(value).padStart(2, '0');
export const toIsoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Shifts a YYYY-MM-DD date by whole days. */
export const addDays = (isoDate: string, days: number): string => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return toIsoDate(new Date(year, month - 1, day + days));
};

/** Parses a server-local "YYYY-MM-DD HH:MM:SS" as wall-clock time; only differences between two such values are meaningful. */
export const parseServerTime = (value?: string | null): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(value || ''));
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s || 0)).getTime();
};

// Datetimes arrive as server-local "YYYY-MM-DD HH:MM:SS"; format the text, never convert time zones.
export const formatTime = (value?: string | null): string => {
  const match = /(\d{2}):(\d{2})/.exec(String(value || '').slice(11));
  if (!match) return '—';
  const hours = Number(match[1]);
  return `${hours % 12 || 12}:${match[2]} ${hours >= 12 ? 'PM' : 'AM'}`;
};

export const formatTimeRange = (from?: string | null, to?: string | null, separator = ' – '): string => {
  const start = formatTime(from);
  const end = formatTime(to);
  return start === end ? start : `${start}${separator}${end}`;
};

export const formatHour = (hour: number): string => `${hour % 12 || 12} ${hour >= 12 && hour < 24 ? 'PM' : 'AM'}`;

export const formatDayLabel = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${weekday}, ${MONTHS[month - 1]} ${day}, ${year}`;
};

export const formatMinutes = (minutes: number): string => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

export const formatCallLength = (seconds: number | string): string => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}m ${total % 60}s`;
};

export const formatCount = (value: number) => (Number(value) || 0).toLocaleString();

export const hasText = (value?: string | null): value is string => Boolean(value && value.trim());

export const describeCall = (event: Extract<StaffActivityEvent, { kind: 'call' }>): string => {
  const number = event.refno || 'unknown number';
  const direction = (event.action || '').trim().toLowerCase();
  const text = direction === 'missed'
    ? `Missed call from ${number}`
    : direction === 'inbound' ? `Call from ${number}` : `Called ${number}`;
  return Number(event.detail) > 0 ? `${text} · ${formatCallLength(event.detail)}` : text;
};

export const formatCalls = (summary: StaffActivityDay['summary']): string => {
  const calls = summary.call_count ? `${formatCount(summary.call_count)} · ${formatCallLength(summary.call_seconds)}` : '0';
  const missed = Number(summary.missed_call_count) || 0;
  return missed > 0 ? `${calls} · ${formatCount(missed)} missed` : calls;
};

/** One plain sentence for the newest thing a staff member did. */
export const describeLastEvent = (event: StaffActivityLastEvent): string => {
  const page = 'page' in event && hasText(event.page) ? event.page.trim() : 'a page';
  switch (event.kind) {
    case 'page':
      return `Opened ${page}`;
    case 'print':
      return `Printed from ${page}`;
    case 'call':
      return describeCall(event);
    case 'action': {
      const label = event.label || event.action || 'Saved a record';
      return hasText(event.ref_label) ? `${label}: ${event.ref_label}` : label;
    }
    case 'view': {
      if (hasText(event.ref_label)) return `Viewed ${page}: ${event.ref_label}`;
      if (hasText(event.refno) && !isInternalId(event.refno)) return `Viewed ${page} record ${event.refno}`;
      return hasText(event.detail) ? `${page}: ${event.detail}` : `Viewed ${page}`;
    }
    case 'views':
      return `Viewed ${page}`;
    default:
      return 'Activity';
  }
};

export const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.trim() ? error.message.trim() : fallback;
