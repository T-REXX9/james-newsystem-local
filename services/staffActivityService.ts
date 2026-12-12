import { requestLocalApi } from './localApiClient';

export interface StaffActivityUser {
  user_id: string;
  name: string;
}

export interface StaffActivityIdleGap {
  from: string;
  to: string;
  minutes: number;
}

export interface StaffActivitySummary {
  first_at: string | null;
  last_at: string | null;
  active_minutes: number;
  /** Minutes of keyboard/mouse activity in each hour 0-23. */
  active_by_hour?: number[];
  page_count: number;
  view_count: number;
  action_count: number;
  /** Connected (inbound/outbound) calls only; missed calls are in `missed_call_count`. */
  call_count: number;
  call_seconds: number;
  missed_call_count: number;
  print_count: number;
  idle_gaps: StaffActivityIdleGap[];
}

/** Where an entry leads, placed by the server: module tab plus its deep-link payload. */
export interface StaffActivityLink {
  tab: string;
  payload: Record<string, string>;
}

/** One record view or search inside a collapsed "views" group. */
export interface StaffActivityViewItem {
  kind?: 'view';
  at: string;
  page: string;
  refno?: string;
  detail?: string;
  /** Customer name for customer record views; show instead of `refno` when present. */
  ref_label?: string;
  /** 'customer' when `refno` is a customer ID the server recognised. */
  ref_type?: string;
  /** Exact place to open (record, tab, item), when the server could place it; false when the record is gone. */
  link?: StaffActivityLink | false;
}

export type StaffActivityEvent =
  | { kind: 'page'; at: string; page: string }
  | { kind: 'print'; at: string; page: string }
  | { kind: 'action'; at: string; page: string; action: string; refno: string; detail: string; label: string; ref_label?: string; ref_type?: string; /** Internal ID of a Sales Order/Inquiry found from its number. */ record_id?: string; link?: StaffActivityLink | false }
  /** `action` is the call direction, `refno` the phone number, `detail` the duration in seconds. */
  | { kind: 'call'; at: string; page?: string; action: string; refno: string; detail: string; link?: StaffActivityLink }
  | { kind: 'idle'; at: string; to: string; minutes: number }
  | { kind: 'views'; at: string; to: string; page: string; count: number; items: StaffActivityViewItem[] };

export interface StaffActivityDay {
  /** YYYY-MM-DD */
  date: string;
  summary: StaffActivitySummary;
  /** Oldest first. */
  events: StaffActivityEvent[];
}

export interface StaffActivityPage {
  /** Newest day first. */
  days: StaffActivityDay[];
  next_before: string | null;
}

/** The newest thing a staff member did: a timeline event, or a single record view. */
export type StaffActivityLastEvent = StaffActivityEvent | (StaffActivityViewItem & { kind: 'view' });

export interface StaffActivityOverviewItem extends StaffActivityUser {
  /** Null when the staff member has no activity that day. */
  summary: StaffActivitySummary | null;
  last_event: StaffActivityLastEvent | null;
}

export interface StaffActivityOverview {
  /** YYYY-MM-DD */
  date: string;
  /** Server clock "YYYY-MM-DD HH:MM:SS", same clock as every activity time. */
  server_now: string;
  items: StaffActivityOverviewItem[];
}

export async function fetchStaffActivityOverview(date?: string): Promise<StaffActivityOverview> {
  const query = date ? `?${new URLSearchParams({ date }).toString()}` : '';
  const result = await requestLocalApi<StaffActivityOverview>(`/staff-activity/overview${query}`, 'GET');
  return {
    date: result?.date || date || '',
    server_now: result?.server_now || '',
    items: Array.isArray(result?.items) ? result.items : [],
  };
}

export async function fetchStaffActivityUsers(): Promise<StaffActivityUser[]> {
  const result = await requestLocalApi<{ items: StaffActivityUser[] }>('/staff-activity/users', 'GET');
  return Array.isArray(result?.items) ? result.items : [];
}

export async function fetchStaffActivity(p: {
  userId: string;
  dateFrom: string;
  dateTo: string;
  before?: string;
}): Promise<StaffActivityPage> {
  const params = new URLSearchParams({ user_id: p.userId, date_from: p.dateFrom, date_to: p.dateTo });
  if (p.before) params.set('before', p.before);
  const result = await requestLocalApi<StaffActivityPage>(`/staff-activity?${params.toString()}`, 'GET');
  return {
    days: Array.isArray(result?.days) ? result.days : [],
    next_before: result?.next_before ?? null,
  };
}
