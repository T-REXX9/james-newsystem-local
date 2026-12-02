export const DISPLAY_TIME_ZONE = 'Asia/Manila';

export const formatCurrency = (value: number, withDecimals: boolean = false) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: withDecimals ? 2 : 0,
    maximumFractionDigits: withDecimals ? 2 : 0,
  }).format(value);

const parseDisplayDate = (value: string | Date): Date | null => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  const normalizedValue = value.includes(' ') && !value.includes('T')
    ? value.replace(' ', 'T')
    : value;

  // Date-only and MySQL datetime values are Philippine business dates.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(normalizedValue)
    ? new Date(`${normalizedValue}T12:00:00+08:00`)
    : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalizedValue)
      ? new Date(normalizedValue)
      : new Date(`${normalizedValue}+08:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatPhilippineDate = (value: Date): string => {
  const parts = new Intl.DateTimeFormat('en-PH', {
    timeZone: DISPLAY_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).formatToParts(value);
  const day = parts.find((part) => part.type === 'day')?.value;
  const month = parts.find((part) => part.type === 'month')?.value.toUpperCase();
  const year = parts.find((part) => part.type === 'year')?.value;
  return day && month && year ? `${day}/${month}/${year}` : '—';
};

/** The single date format used in customer-facing screens and printouts: 2/DEC/2026. */
export const formatDate = (value?: string | Date | null) => {
  if (!value) return '—';
  const parsed = parseDisplayDate(value);
  if (!parsed) return '—';
  return formatPhilippineDate(parsed);
};

/** Staff-facing Customer Since uses the same system-wide date format. */
export const formatCustomerSince = (value?: string | Date | null): string => {
  if (!value) return '';
  const parsed = parseDisplayDate(typeof value === 'string' ? value.slice(0, 10) : value);
  if (!parsed) return '';
  return formatPhilippineDate(parsed);
};

export const formatDateFull = (value?: string | Date | null) => {
  return formatDate(value);
};

/** Use this for records where the time is meaningful; the date remains standardized. */
export const formatDateTime = (value?: string | Date | null) => {
  if (!value) return '—';
  const parsed = parseDisplayDate(value);
  if (!parsed) return '—';
  return `${formatPhilippineDate(parsed)} ${parsed.toLocaleTimeString('en-PH', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: DISPLAY_TIME_ZONE,
  })}`;
};

const formatAccountingClock = (value: Date): string => new Intl.DateTimeFormat('en-PH', {
  timeZone: DISPLAY_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
}).format(value);

/** Format only the trustworthy Accounting creation time in Philippine 12-hour time. */
export const formatAccountingTime = (value?: string | Date | null) => {
  if (!value || (typeof value === 'string' && value.trim() === '')) return 'Unavailable';
  if (typeof value === 'string' && !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value.trim())) return 'Unavailable';
  const parsed = parseDisplayDate(value);
  return parsed ? formatAccountingClock(parsed) : 'Unavailable';
};

/** Format only the clock portion of trustworthy Accounting timestamps in Philippine 12-hour time.
 * Missing legacy timestamps are explicit so a business date is never mistaken
 * for an entry time.
 */
export const formatAccountingTimestamp = (value?: string | Date | null) => formatAccountingTime(value);

export const formatRelativeTime = (value?: string | null) => {
  if (!value) return 'No activity yet';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'No activity yet';
  const diffMs = Date.now() - parsed.getTime();
  const minutes = Math.max(1, Math.round(diffMs / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.round(days / 30);
  return `${months}mo ago`;
};

export const getDaysSince = (value?: string | null) => {
  if (!value) return 999;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 999;
  const diffMs = Date.now() - parsed.getTime();
  return Math.max(0, Math.round(diffMs / 86400000));
};

export const formatComment = (value?: string | null) => {
  if (!value) return 'No notes provided';
  const trimmed = value.trim();
  if (!trimmed) return 'No notes provided';
  return trimmed.length > 90 ? `${trimmed.slice(0, 87)}...` : trimmed;
};

export const matchesSearch = (contact: { company?: string | null; name?: string | null; province?: string | null; city?: string | null; salesman?: string | null; id?: string | null }, query: string) => {
  if (!query) return true;

  const normalized = query.toLowerCase();

  // Smart search: detect if query looks like a reference number (contains numbers/dashes)
  const isRefNoLike = /[\d-]/g.test(normalized);

  // Always search company, customer name, and assigned sales agent.
  const companyMatch = (contact.company || '').toLowerCase().includes(normalized);
  const nameMatch = (contact.name || '').toLowerCase().includes(normalized);
  const salesAgentMatch = (contact.salesman || '').toLowerCase().includes(normalized);

  if (companyMatch || nameMatch || salesAgentMatch) return true;

  // For reference number-like searches, also check ID field
  if (isRefNoLike && contact.id) {
    const idMatch = (contact.id || '').toLowerCase().includes(normalized);
    if (idMatch) return true;
  }

  // For text-based searches, also check location fields
  if (!isRefNoLike) {
    const provinceMatch = (contact.province || '').toLowerCase().includes(normalized);
    const cityMatch = (contact.city || '').toLowerCase().includes(normalized);
    if (provinceMatch || cityMatch) return true;
  }

  return false;
};

export const getPhoneNumber = (contact: { mobile?: string | null; phone?: string | null; contactPersons?: Array<{ mobile?: string | null; telephone?: string | null }> }) => {
  return contact.mobile || contact.phone || contact.contactPersons[0]?.mobile || contact.contactPersons[0]?.telephone || null;
};
