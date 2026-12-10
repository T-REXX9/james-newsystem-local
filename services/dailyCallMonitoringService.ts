import {
  CallLogEntry,
  CallReportMessage,
  CallReportThread,
  Contact,
  CustomerLogEntry,
  CustomerStatus,
  DailyActivityRecord,
  DailyCallCustomerFilterStatus,
  DailyCallCustomerRow,
  DailyCallDoNotContactCustomer,
  DailyCallMasterCustomerRow,
  DailyCallMasterListMeta,
  DailyCallSalesColorBreakdown,
  PendingDuplicateProspect,
  PendingDuplicateConflict,
  Inquiry,
  LBCRTORecord,
  Purchase,
  SalesReportConversation,
  SalesReportConversationMessage,
  SalesReportMessageEditHistoryEntry,
  TeamMessage,
} from '../types';
import { formatDateFull } from '../utils/formatUtils';
import { resolveDailyCallListCategory } from '../utils/dailyCallListCategory';
import { getLocalAuthSession } from './localAuthService';
import { CUSTOMER_IDENTIFIERS_UPDATED_EVENT } from '../utils/customerStarEvents';
import { parseApiErrorMessage } from './localApiAuth';

export interface DailyCallFilterParams {
  status?: DailyCallCustomerFilterStatus;
  search?: string;
  viewerUserId?: string | number;
}

export interface DailyActivityDateRange {
  from: string;
  to: string;
}

export interface DailyCallRealtimeCallbacks {
  onInsert?: () => void;
  onUpdate?: () => void;
  onDelete?: () => void;
  onError?: (error: Error) => void;
}

export interface DailyCallAgentSnapshot {
  contacts: DailyCallCustomerRow[];
  masterList: DailyCallMasterCustomerRow[];
  doNotContactCustomers: DailyCallDoNotContactCustomer[];
  callLogs: CallLogEntry[];
  inquiries: Inquiry[];
  purchases: Purchase[];
  teamMessages: TeamMessage[];
  bookmarkedContactId: string | null;
}

export interface DailyCallMasterListParams {
  fromDate?: string;
  search?: string;
  forceRefresh?: boolean;
}

export interface DailyCallMasterListResult {
  items: DailyCallMasterCustomerRow[];
  pendingDuplicateProspects: PendingDuplicateProspect[];
  meta: DailyCallMasterListMeta;
}

export const fetchDailyCallSalesColorBreakdown = async (
  options?: { signal?: AbortSignal }
): Promise<DailyCallSalesColorBreakdown> => {
  const params = new URLSearchParams({ main_id: String(resolveMainId()) });
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/sales-color-breakdown?${params.toString()}`,
    { signal: options?.signal }
  );
  return payload?.data as DailyCallSalesColorBreakdown;
};

interface PurchaseHistoryRow {
  id: string;
  contact_id: string;
  total_amount?: number;
  purchase_date?: string;
}

interface CustomerMetricRow {
  contact_id: string;
  outstanding_balance?: number;
  average_monthly_purchase?: number;
}

interface CallLogRow {
  id: string;
  contact_id: string;
  occurred_at: string;
  channel: 'call' | 'text';
  agent_name?: string;
  direction?: 'inbound' | 'outbound';
  duration_seconds?: number;
  notes?: string;
  outcome?: string;
  next_action?: string | null;
  next_action_due?: string | null;
}

export interface WeeklyRangeBucket {
  label: string;
  startDay: number;
  endDay: number;
  month: number;
  year: number;
}

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);
const MASTER_LIST_CACHE_TTL_MS = 2 * 60 * 1000;
const NETWORK_RETRY_DELAY_MS = 250;

type MasterListCacheEntry = {
  expiresAt: number;
  result: DailyCallMasterListResult;
};

const masterListCache = new Map<string, MasterListCacheEntry>();
const masterListRequests = new Map<string, Promise<DailyCallMasterListResult>>();

const resolveMainId = (): number => {
  const session = getLocalAuthSession();
  const dynamicMainId = Number(
    session?.context?.main_userid || session?.context?.user?.main_userid || session?.userProfile?.main_userid || 0
  );
  if (Number.isFinite(dynamicMainId) && dynamicMainId > 0) return dynamicMainId;
  return API_MAIN_ID || 1;
};

const resolveViewerId = (): string => {
  const session = getLocalAuthSession();
  return String(session?.userProfile?.id || session?.context?.user?.id || 'anonymous');
};

const getAuthHeaders = (): HeadersInit => {
  const session = getLocalAuthSession();
  return session?.token ? { Authorization: `Bearer ${session.token}` } : {};
};

const getDailyCallMasterListCacheKey = (mainId: number, params: DailyCallMasterListParams = {}) => {
  const fromDate = params.fromDate || '2025-10-01';
  const search = (params.search || '').trim().toLowerCase();
  return `${mainId}|${resolveViewerId()}|${fromDate}|${search}`;
};

export const getCachedDailyCallMasterList = (
  params: DailyCallMasterListParams = {}
): DailyCallMasterListResult | null => {
  const key = getDailyCallMasterListCacheKey(resolveMainId(), params);
  const cached = masterListCache.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    if (cached) masterListCache.delete(key);
    return null;
  }
  return cached.result;
};

export const invalidateDailyCallMasterListCache = () => {
  masterListCache.clear();
  masterListRequests.clear();
};

const isRetryableNetworkError = (error: unknown): boolean => {
  if (error instanceof TypeError) return true;
  const message = String((error as any)?.message || error || '').toLowerCase();
  return message.includes('networkerror') || message.includes('failed to fetch') || message.includes('load failed');
};

const requestJson = async (url: string, init?: RequestInit): Promise<any> => {
  const method = String(init?.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const session = getLocalAuthSession();
      const headers = new Headers(init?.headers);
      if (session?.token) headers.set('Authorization', `Bearer ${session.token}`);
      const response = await fetch(url, { ...init, headers });
      if (!response.ok) {
        throw new Error(await parseApiErrorMessage(response));
      }
      return response.json();
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryableNetworkError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, NETWORK_RETRY_DELAY_MS));
    }
  }

  throw new Error('API request failed');
};

export const fetchOwnerSnapshotForDailyCall = async (mainId = resolveMainId()): Promise<any> => {
  const params = new URLSearchParams({ main_id: String(mainId) });
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/owner-snapshot?${params.toString()}`);
  return payload?.data || {};
};

export interface DailyCallClaim {
  contact_id: string;
  status: 'in_progress' | 'completed';
  agent_user_id: string;
  agent_name: string;
  expires_at?: string;
}

export const claimCustomerCallForDailyCall = async (contactId: string): Promise<DailyCallClaim> => {
  const session = getLocalAuthSession();
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/call-claims`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      main_id: resolveMainId(),
      contact_id: contactId,
    }),
  });
  return payload?.data as DailyCallClaim;
};

export const releaseCustomerCallForDailyCall = async (contactId: string): Promise<void> => {
  await requestJson(`${API_BASE_URL}/daily-call-monitoring/call-claims/${encodeURIComponent(contactId)}/release`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: resolveMainId() }),
  });
};

export const fetchDailyCallBookmark = async (): Promise<string | null> => {
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/call-bookmark`, { cache: 'no-store' });
  return payload?.data?.contact_id ? String(payload.data.contact_id) : null;
};

export const setDailyCallBookmark = async (contactId: string | null): Promise<string | null> => {
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/call-bookmark`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: resolveMainId(), contact_id: contactId }),
  });
  return payload?.data?.contact_id ? String(payload.data.contact_id) : null;
};

const cleanNullableText = (value: unknown, fallback = ''): string => {
  const normalized = String(value ?? '').trim();
  if (!normalized || normalized.toLowerCase() === 'null' || normalized.toLowerCase() === 'undefined') {
    return fallback;
  }
  return normalized;
};

const formatCodeDate = (codeText?: string | null, codeDate?: string | null) => {
  const trimmedText = (codeText || '').trim();
  const formattedDate = formatDateFull(codeDate);
  if (trimmedText && formattedDate !== '—') {
    return `${trimmedText} (${formattedDate})`;
  }
  if (trimmedText) return trimmedText;
  if (formattedDate !== '—') return formattedDate;
  return '—';
};

const normalizeText = (value: string) => value.trim().toLowerCase();

const mapStatusFilter = (status: DailyCallCustomerFilterStatus): CustomerStatus | null => {
  if (status === 'active') return CustomerStatus.ACTIVE;
  if (status === 'inactive') return CustomerStatus.INACTIVE;
  if (status === 'prospective') return CustomerStatus.PROSPECTIVE;
  return null;
};

const createMonthRange = () => {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
  };
};

export const getWeeklyRangeBuckets = (referenceDate = new Date()): WeeklyRangeBucket[] => {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = referenceDate.toLocaleString('en-US', { month: 'long' }).toUpperCase();
  const buckets: WeeklyRangeBucket[] = [];
  let rangeStart: number | null = null;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const dayOfWeek = date.getDay();
    const isSunday = dayOfWeek === 0;
    const isSaturday = dayOfWeek === 6;

    if (isSunday) {
      if (rangeStart !== null) {
        buckets.push({
          label: `${monthLabel} ${rangeStart}-${day - 1}`,
          startDay: rangeStart,
          endDay: day - 1,
          month,
          year,
        });
        rangeStart = null;
      }
      continue;
    }

    if (rangeStart === null) rangeStart = day;

    if (isSaturday || day === daysInMonth) {
      buckets.push({
        label: `${monthLabel} ${rangeStart}-${day}`,
        startDay: rangeStart,
        endDay: day,
        month,
        year,
      });
      rangeStart = null;
    }
  }

  return buckets;
};

const computeMonthlyOrderTotal = (purchaseRows: PurchaseHistoryRow[]) => {
  const monthRange = createMonthRange();
  return purchaseRows
    .filter((row) => {
      if (!row.purchase_date) return false;
      return row.purchase_date >= monthRange.from && row.purchase_date <= monthRange.to;
    })
    .reduce((sum, row) => sum + (row.total_amount || 0), 0);
};

const computeWeeklyRangeTotals = (
  purchaseRows: PurchaseHistoryRow[],
  buckets: WeeklyRangeBucket[]
) => {
  const totals = buckets.map(() => 0);

  purchaseRows.forEach((row) => {
    if (!row.purchase_date) return;
    const date = new Date(row.purchase_date);
    if (Number.isNaN(date.getTime())) return;

    buckets.forEach((bucket, index) => {
      if (date.getFullYear() !== bucket.year || date.getMonth() !== bucket.month) return;
      const day = date.getDate();
      if (day >= bucket.startDay && day <= bucket.endDay) {
        totals[index] += row.total_amount || 0;
      }
    });
  });

  return totals;
};

const buildActivityByDay = (logs: CallLogRow[]): DailyActivityRecord[] => {
  const map = new Map<string, DailyActivityRecord>();

  logs.forEach((log) => {
    const date = new Date(log.occurred_at);
    if (Number.isNaN(date.getTime())) return;

    const dateKey = date.toISOString().slice(0, 10);
    const isSalesAgentReport = log.notes?.trim().startsWith('[Sales Agent Report]') ?? false;
    const key = isSalesAgentReport ? `${dateKey}-report-${log.id}` : dateKey;
    const existing = map.get(key);
    const nextType = log.channel === 'text' ? 'text' : 'call';

    if (!existing) {
      map.set(key, {
        id: `${log.contact_id}-${key}`,
        contact_id: log.contact_id,
        activity_date: dateKey,
        activity_type: nextType,
        activity_count: 1,
        notes: log.notes,
        agent_name: log.agent_name,
      });
      return;
    }

    map.set(key, {
      ...existing,
      activity_count: existing.activity_count + 1,
      activity_type: existing.activity_type === 'call' || nextType === 'call' ? 'call' : 'text',
      notes: existing.notes || log.notes,
      agent_name: existing.agent_name || log.agent_name,
    });
  });

  return Array.from(map.values()).sort((a, b) => b.activity_date.localeCompare(a.activity_date));
};

const mapCallLog = (row: any): CallLogEntry => ({
  id: String(row?.id || ''),
  contact_id: String(row?.contact_id || ''),
  agent_name: String(row?.agent_name || ''),
  channel: row?.channel === 'text' ? 'text' : 'call',
  direction: row?.direction === 'inbound' ? 'inbound' : 'outbound',
  duration_seconds: Number(row?.duration_seconds || 0),
  notes: row?.notes || undefined,
  outcome: (row?.outcome || 'logged') as any,
  occurred_at: String(row?.occurred_at || ''),
  next_action: row?.next_action ?? null,
  next_action_due: row?.next_action_due ?? null,
});

const mapCustomerLog = (row: any): CustomerLogEntry => ({
  id: String(row?.id || ''),
  contact_id: String(row?.contact_id || ''),
  entry_type: row?.entry_type === 'Status' ? 'Status' : 'Note',
  topic: row?.topic === 'Payment' || row?.topic === 'Comment' || row?.topic === 'Status' ? row.topic : 'Sales',
  status: cleanNullableText(row?.status, 'Note'),
  note: cleanNullableText(row?.note),
  promise_to_pay: cleanNullableText(row?.promise_to_pay),
  comments: cleanNullableText(row?.comments),
  attachment: cleanNullableText(row?.attachment) || null,
  occurred_at: String(row?.occurred_at || ''),
  created_by: String(row?.created_by || ''),
  created_by_name: cleanNullableText(row?.created_by_name, String(row?.created_by || '')),
});

const mapInquiry = (row: any): Inquiry => ({
  id: String(row?.id || ''),
  contact_id: String(row?.contact_id || ''),
  title: String(row?.title || row?.status || 'Inquiry'),
  channel: 'call',
  occurred_at: String(row?.occurred_at || row?.sales_date || ''),
  notes: row?.notes || undefined,
});

const mapPurchase = (row: any): Purchase => ({
  id: String(row?.id || ''),
  contact_id: String(row?.contact_id || ''),
  amount: Number(row?.amount ?? row?.total_amount ?? 0),
  status: (row?.status || 'paid') as Purchase['status'],
  purchased_at: String(row?.purchased_at || row?.purchase_date || row?.date || ''),
  notes: row?.notes || undefined,
});

const mapTeamMessage = (row: any): TeamMessage => ({
  id: String(row?.id || ''),
  sender_id: String(row?.sender_id || row?.senderId || ''),
  sender_name: String(row?.sender_name || row?.senderName || ''),
  sender_avatar: row?.sender_avatar || row?.senderAvatar || undefined,
  message: String(row?.message || ''),
  created_at: String(row?.created_at || row?.createdAt || ''),
  is_from_owner: Boolean(row?.is_from_owner),
});

const mapApiStatusToCustomerStatus = (status: string): CustomerStatus => {
  const normalized = (status || '').trim().toLowerCase();
  if (normalized === 'inactive') return CustomerStatus.INACTIVE;
  if (normalized === 'verified_prospect' || normalized === 'verified prospect') return CustomerStatus.VERIFIED_PROSPECT;
  if (normalized === 'prospective') return CustomerStatus.PROSPECTIVE;
  if (normalized === 'blacklisted') return CustomerStatus.BLACKLISTED;
  return CustomerStatus.ACTIVE;
};

const mapDailyCallCustomerRow = (row: any): DailyCallCustomerRow => ({
  id: String(row?.id || ''),
  doNotContact: Boolean(row?.doNotContact ?? row?.do_not_contact),
  doNotContactReason: cleanNullableText(row?.doNotContactReason ?? row?.do_not_contact_reason),
  source: cleanNullableText(row?.source, 'Manual'),
  assignedTo: cleanNullableText(row?.assignedTo ?? row?.assigned_to, 'Unassigned'),
  assignedAgentId: cleanNullableText(row?.assignedAgentId ?? row?.assigned_agent_id ?? row?.sales_person_id ?? row?.salesPersonId),
  assignedTeamId: cleanNullableText(row?.assignedTeamId ?? row?.assigned_team_id),
  assignedTeam: cleanNullableText(row?.assignedTeam ?? row?.assigned_team),
  assignedDate: cleanNullableText(row?.assignedDate ?? row?.assigned_date),
  clientSince: cleanNullableText(row?.clientSince ?? row?.client_since),
  province: cleanNullableText(row?.province, ''),
  city: cleanNullableText(row?.city, ''),
  shopName: cleanNullableText(row?.shopName ?? row?.shop_name, 'Unnamed Shop'),
  pastName: cleanNullableText(row?.pastName ?? row?.past_name ?? row?.oldName ?? row?.old_name),
  contactNumber: cleanNullableText(row?.contactNumber ?? row?.contact_number, ''),
  contactPersonName: cleanNullableText(row?.contactPersonName ?? row?.contact_person_name),
  contactPersonNames: cleanNullableText(row?.contactPersonNames ?? row?.contact_person_names),
  contactNumbers: cleanNullableText(row?.contactNumbers ?? row?.contact_numbers),
  codeDate: cleanNullableText(row?.codeDate ?? row?.code_date, '—'),
  dealerPriceGroup: cleanNullableText(row?.dealerPriceGroup ?? row?.dealer_price_group),
  dealerPriceDate: cleanNullableText(row?.dealerPriceDate ?? row?.dealer_price_date),
  ishinomotoDealerSince: cleanNullableText(row?.ishinomotoDealerSince ?? row?.dealerSince ?? row?.dealer_since),
  ishinomotoSignageSince: cleanNullableText(row?.ishinomotoSignageSince ?? row?.signageSince ?? row?.signage_since),
  preferredBrand: cleanNullableText(row?.preferredBrand ?? row?.preferred_brand),
  quota: Number(row?.quota || 0),
  terms: cleanNullableText(row?.terms),
  modeOfPayment: cleanNullableText(row?.modeOfPayment ?? row?.mode_of_payment, '—'),
  courier: cleanNullableText(row?.courier, '—'),
  status: mapApiStatusToCustomerStatus(String(row?.status || row?.statusLabel || row?.status_label || 'active')),
  verification: cleanNullableText(row?.verification),
  debtType: cleanNullableText(row?.debtType ?? row?.debt_type, 'Good'),
  customerStatus: Number(row?.customerStatus ?? row?.customer_status ?? 1),
  statusDate: cleanNullableText(row?.statusDate ?? row?.status_date),
  lastPurchaseDate: cleanNullableText(row?.lastPurchaseDate ?? row?.last_purchase_date),
  outstandingBalance: Number(row?.outstandingBalance ?? row?.outstanding_balance ?? 0),
  averageMonthlyOrder: Number(row?.averageMonthlyOrder ?? row?.average_monthly_purchase ?? 0),
  monthlyOrder: Number(row?.monthlyOrder ?? row?.monthly_order ?? 0),
  lastMonthOrder: Number(row?.lastMonthOrder ?? row?.last_month_order ?? 0),
  weeklyRangeTotals: Array.isArray(row?.weeklyRangeTotals ?? row?.weekly_range_totals)
    ? (row?.weeklyRangeTotals ?? row?.weekly_range_totals).map((value: unknown) => Number(value || 0))
    : [],
  dailyActivity: Array.isArray(row?.dailyActivity ?? row?.daily_activity)
    ? (row?.dailyActivity ?? row?.daily_activity)
    : [],
});

const mapDailyCallMasterCustomerRow = (row: any): DailyCallMasterCustomerRow => {
  const purchaseAgeGroup = String(row?.purchaseAgeGroup ?? row?.purchase_age_group);
  const normalizedPurchaseAgeGroup: DailyCallMasterCustomerRow['purchaseAgeGroup'] =
    purchaseAgeGroup === 'recent' || purchaseAgeGroup === 'two_weeks_to_one_month' || purchaseAgeGroup === 'over_one_month' || purchaseAgeGroup === 'no_purchase'
      ? purchaseAgeGroup
      : 'over_one_month';

  return {
    id: String(row?.id || ''),
    isOverridden: row?.isOverridden === true || row?.isOverridden === 1 || row?.isOverridden === '1'
      || row?.is_overridden === true || row?.is_overridden === 1 || row?.is_overridden === '1',
    overrideReason: cleanNullableText(row?.overrideReason ?? row?.override_reason),
    doNotContact: Boolean(row?.doNotContact ?? row?.do_not_contact),
    doNotContactReason: cleanNullableText(row?.doNotContactReason ?? row?.do_not_contact_reason),
    shopName: cleanNullableText(row?.shopName ?? row?.shop_name, 'Unnamed Shop'),
    isStarred: (row?.isStarred ?? row?.is_starred) === true
      || (row?.isStarred ?? row?.is_starred) === 1
      || (row?.isStarred ?? row?.is_starred) === '1',
    pastName: cleanNullableText(row?.pastName ?? row?.past_name ?? row?.oldName ?? row?.old_name),
    province: cleanNullableText(row?.province, '—'),
    city: cleanNullableText(row?.city, '—'),
    contactNumber: cleanNullableText(row?.contactNumber ?? row?.contact_number, '—'),
    contactPersonName: cleanNullableText(row?.contactPersonName ?? row?.contact_person_name),
    assignedTo: cleanNullableText(row?.assignedTo ?? row?.assigned_to, 'Unassigned'),
    assignedAgentId: cleanNullableText(row?.assignedAgentId ?? row?.assigned_agent_id),
    assignedTeamId: cleanNullableText(row?.assignedTeamId ?? row?.assigned_team_id),
    assignedTeam: cleanNullableText(row?.assignedTeam ?? row?.assigned_team),
    assignedAgentTeam: cleanNullableText(row?.assignedAgentTeam ?? row?.assigned_agent_team),
    assignedDate: cleanNullableText(row?.assignedDate ?? row?.assigned_date),
    profileType: cleanNullableText(row?.profileType ?? row?.profile_type),
    verification: cleanNullableText(row?.verification),
    customerStatus: Number(row?.customerStatus ?? row?.customer_status ?? 1),
    debtType: cleanNullableText(row?.debtType ?? row?.debt_type, 'Good'),
    dataIntegrityException: Boolean(row?.dataIntegrityException ?? row?.data_integrity_exception),
    dataIntegrityMessage: cleanNullableText(row?.dataIntegrityMessage ?? row?.data_integrity_message),
    verifiedBy: cleanNullableText(row?.verifiedBy ?? row?.verified_by),
    verifiedInSystem: Boolean(row?.verifiedInSystem ?? row?.verified_in_system),
    prospectSource: cleanNullableText(row?.prospectSource ?? row?.prospect_source),
    prospectCreatedBy: cleanNullableText(row?.prospectCreatedBy ?? row?.prospect_created_by),
    prospectCreatorId: cleanNullableText(row?.prospectCreatorId ?? row?.prospect_creator_id),
    latestSalesReportMessage: cleanNullableText(row?.latestSalesReportMessage ?? row?.latest_sales_report_message),
    latestSalesReportAuthor: cleanNullableText(row?.latestSalesReportAuthor ?? row?.latest_sales_report_author),
    latestSalesReportSource: cleanNullableText(row?.latestSalesReportSource ?? row?.latest_sales_report_source),
    latestSalesReportAt: cleanNullableText(row?.latestSalesReportAt ?? row?.latest_sales_report_at),
    createdAt: cleanNullableText(row?.createdAt ?? row?.created_at ?? row?.statusDate ?? row?.status_date),
    duplicateExistingProspectId: Number(row?.duplicateExistingProspectId ?? row?.duplicate_existing_prospect_id ?? 0),
    duplicateExistingCompany: cleanNullableText(row?.duplicateExistingCompany ?? row?.duplicate_existing_company),
    duplicateExistingContactPerson: cleanNullableText(row?.duplicateExistingContactPerson ?? row?.duplicate_existing_contact_person),
    duplicateExistingPhone: cleanNullableText(row?.duplicateExistingPhone ?? row?.duplicate_existing_phone),
    duplicateMatchingFields: cleanNullableText(row?.duplicateMatchingFields ?? row?.duplicate_matching_fields),
    duplicateStatus: cleanNullableText(row?.duplicateStatus ?? row?.duplicate_status),
    priceGroup: cleanNullableText(row?.priceGroup ?? row?.price_group),
    firstPurchaseDate: cleanNullableText(row?.firstPurchaseDate ?? row?.first_purchase_date, '—'),
    firstPurchaseDateRaw: cleanNullableText(row?.firstPurchaseDateRaw ?? row?.first_purchase_date_raw),
    lastPurchaseDate: cleanNullableText(row?.lastPurchaseDate ?? row?.last_purchase_date, '—'),
    lastPurchaseDateRaw: cleanNullableText(row?.lastPurchaseDateRaw ?? row?.last_purchase_date_raw),
    purchaseCount: Number(row?.purchaseCount ?? row?.purchase_count ?? 0),
    priorityTransactionCount: Number(row?.priorityTransactionCount ?? row?.priority_transaction_count ?? 0),
    ledgerTransactionCount: Number(row?.ledgerTransactionCount ?? row?.ledger_transaction_count ?? 0),
    historicalTransactionCount: Number(row?.historicalTransactionCount ?? row?.historical_transaction_count ?? 0),
    listCategory: resolveDailyCallListCategory({
      listCategory: (() => {
        const category = String(row?.listCategory ?? row?.list_category ?? '');
        return category === 'priority' || category === 'recovery' || category === 'no_purchase'
          ? category
          : undefined;
      })(),
      priorityTransactionCount: Number(row?.priorityTransactionCount ?? row?.priority_transaction_count ?? 0),
      ledgerTransactionCount: Number(row?.ledgerTransactionCount ?? row?.ledger_transaction_count ?? 0),
      purchaseCount: Number(row?.purchaseCount ?? row?.purchase_count ?? 0),
      lastPurchaseDateRaw: cleanNullableText(row?.lastPurchaseDateRaw ?? row?.last_purchase_date_raw),
    }),
    totalSales: Number(row?.totalSales ?? row?.total_sales ?? 0),
    currentMonthSales: Number(row?.currentMonthSales ?? row?.current_month_sales ?? 0),
    currentMonthVipSpend: Number(row?.currentMonthVipSpend ?? row?.current_month_vip_spend ?? row?.currentMonthSales ?? row?.current_month_sales ?? 0),
    lastMonthSales: Number(row?.lastMonthSales ?? row?.last_month_sales ?? 0),
    averageMonthlySales: Number(row?.averageMonthlySales ?? row?.average_monthly_sales ?? 0),
    averageMonthlySalesMonthCount: Number(row?.averageMonthlySalesMonthCount ?? row?.average_monthly_sales_month_count ?? 0),
    averageMonthlySalesYear: Number(row?.averageMonthlySalesYear ?? row?.average_monthly_sales_year ?? 0),
    recentThreeMonthSales: Number(row?.recentThreeMonthSales ?? row?.recent_three_month_sales ?? 0),
    previousThreeMonthSales: Number(row?.previousThreeMonthSales ?? row?.previous_three_month_sales ?? 0),
    salesTrendPercent: Number(row?.salesTrendPercent ?? row?.sales_trend_percent ?? 0),
    daysSinceLastPurchase: Number(row?.daysSinceLastPurchase ?? row?.days_since_last_purchase ?? 0),
    monthsSinceLastPurchase: Number(row?.monthsSinceLastPurchase ?? row?.months_since_last_purchase ?? 0),
    purchaseAgeGroup: normalizedPurchaseAgeGroup,
  };
};

export const setDailyCallDoNotContactFlag = async (contactId: string, marked: boolean, reason = '', reasonOption = reason): Promise<boolean> => {
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/do-not-contact-flag`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: resolveMainId(), contact_id: contactId, marked, reason, reason_option: reasonOption }),
  });
  const updated = Boolean(payload?.data?.marked);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CUSTOMER_IDENTIFIERS_UPDATED_EVENT));
  return updated;
};

export const setDailyCallDoNotContactFlagsBulk = async (contactIds: string[], reason: string, reasonOption = reason): Promise<number> => {
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/do-not-contact-flags/bulk`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: resolveMainId(), contact_ids: contactIds, reason, reason_option: reasonOption }),
  });
  const markedCount = Number(payload?.data?.marked_count ?? 0);
  if (markedCount > 0 && typeof window !== 'undefined') window.dispatchEvent(new Event(CUSTOMER_IDENTIFIERS_UPDATED_EVENT));
  return markedCount;
};

const mapDailyCallDoNotContactCustomer = (row: any): DailyCallDoNotContactCustomer => ({
  id: String(row?.id || ''),
  shopName: cleanNullableText(row?.shopName ?? row?.shop_name, 'Unnamed Shop'),
  assignedTo: cleanNullableText(row?.assignedTo ?? row?.assigned_to, 'Unassigned'),
  assignedTeam: cleanNullableText(row?.assignedTeam ?? row?.assigned_team),
});

const fetchCompanyDoNotContactCustomers = async (signal?: AbortSignal): Promise<DailyCallDoNotContactCustomer[]> => {
  const params = new URLSearchParams({ main_id: String(resolveMainId()) });
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/do-not-contact-customers?${params.toString()}`,
    { signal }
  );
  if (!Array.isArray(payload?.data)) {
    throw new Error('Company Do Not Contact list is unavailable.');
  }
  return payload.data.map(mapDailyCallDoNotContactCustomer);
};

const matchesSearch = (contact: Contact, query: string) => {
  if (!query) return true;
  const normalizedQuery = normalizeText(query);

  const searchable = [
    contact.company,
    contact.pastName || '',
    contact.name,
    contact.city,
    contact.province,
    contact.phone,
    contact.mobile || '',
    contact.salesman,
    contact.deliveryAddress,
  ]
    .join(' ')
    .toLowerCase();

  return searchable.includes(normalizedQuery);
};

export const fetchCustomerDailyActivity = async (
  contactId: string,
  dateRange: DailyActivityDateRange
): Promise<DailyActivityRecord[]> => {
  try {
    const mainId = resolveMainId();
    const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

    const url = new URL(`${API_BASE_URL}/daily-call-monitoring/customers/${contactId}/call-logs`, window.location.origin);
    url.searchParams.set('main_id', String(mainId));
    url.searchParams.set('from_date', dateRange.from);
    url.searchParams.set('to_date', dateRange.to);

    const response = await fetch(url.toString(), { headers: getAuthHeaders() });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const { data } = (await response.json()) as { data: CallLogRow[] };
    return buildActivityByDay((data || []) as CallLogRow[]);
  } catch (error) {
    console.error('Error fetching customer daily activity:', error);
    return [];
  }
};

export const fetchLBCRTOData = async (contactId: string): Promise<LBCRTORecord[]> => {
  try {
    const mainId = resolveMainId();
    const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

    const url = new URL(`${API_BASE_URL}/daily-call-monitoring/customers/${contactId}/returns`, window.location.origin);
    url.searchParams.set('main_id', String(mainId));

    const response = await fetch(url.toString(), { headers: getAuthHeaders() });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const { data } = (await response.json()) as { data: LBCRTORecord[] };
    return (data || []) as LBCRTORecord[];
  } catch (error) {
    console.error('Error fetching LBC RTO data:', error);
    return [];
  }
};

export const fetchCustomersForDailyCall = async (
  filters: DailyCallFilterParams = {}
): Promise<DailyCallCustomerRow[]> => {
  const statusFilter = filters.status || 'all';
  const search = filters.search || '';
  const viewerUserId = filters.viewerUserId;

  try {
    const mainId = resolveMainId();
    const params = new URLSearchParams({
      main_id: String(mainId),
      status: statusFilter,
      search,
    });
    if (viewerUserId !== undefined && viewerUserId !== null && String(viewerUserId).trim() !== '') {
      params.set('viewer_user_id', String(viewerUserId));
    }
    const response = await fetch(`${API_BASE_URL}/daily-call-monitoring/excel?${params.toString()}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw new Error(await parseApiErrorMessage(response));
    const payload = await response.json();
    const data = payload?.data;
    if (!Array.isArray(data)) return [];
    return data.map(mapDailyCallCustomerRow);
  } catch (error) {
    console.error('Error fetching daily call customers via local API:', error);
    return [];
  }
};

export const fetchDailyCallMasterList = async (
  params: DailyCallMasterListParams = {}
): Promise<DailyCallMasterListResult> => {
  const mainId = resolveMainId();
  const cacheKey = getDailyCallMasterListCacheKey(mainId, params);

  if (!params.forceRefresh) {
    const cached = masterListCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.result;

    const pendingRequest = masterListRequests.get(cacheKey);
    if (pendingRequest) return pendingRequest;
  }

  const query = new URLSearchParams({
    main_id: String(mainId),
    from_date: params.fromDate || '2025-10-01',
    search: params.search || '',
  });

  const request = requestJson(`${API_BASE_URL}/daily-call-monitoring/master-list?${query.toString()}`)
    .then((payload) => {
      const data = payload?.data || {};
      const meta = data?.meta || {};
      const rawPending = Array.isArray(data?.pending_duplicate_prospects) ? data.pending_duplicate_prospects : [];
      const result = {
        items: Array.isArray(data?.items) ? data.items.map(mapDailyCallMasterCustomerRow) : [],
        pendingDuplicateProspects: rawPending.map((r: Record<string, unknown>): PendingDuplicateProspect => ({
          requestId: String(r?.request_id ?? ''),
          contactId: String(r?.contact_id ?? ''),
          submittedAt: String(r?.submitted_at ?? ''),
          submittedBy: Number(r?.submitted_by ?? 0),
          submittedByName: String(r?.submitted_by_name ?? ''),
          company: String(r?.company ?? ''),
          mobile: String(r?.mobile ?? ''),
          phone: String(r?.phone ?? ''),
          address: String(r?.address ?? ''),
          referBy: String(r?.refer_by ?? ''),
          salesPersonId: String(r?.sales_person_id ?? ''),
          duplicateOverrideReason: String(r?.duplicate_override_reason ?? ''),
          conflictingCustomers: Array.isArray(r?.conflicting_customers)
            ? (r.conflicting_customers as Record<string, unknown>[]).map((c): PendingDuplicateConflict => ({
                sessionId: String(c?.session_id ?? ''),
                company: String(c?.company ?? ''),
                mobile: String(c?.mobile ?? ''),
                phone: String(c?.phone ?? ''),
                address: String(c?.address ?? ''),
                verification: String(c?.verification ?? ''),
                profileType: String(c?.profile_type ?? ''),
                matchedFields: Array.isArray(c?.matched_fields) ? c.matched_fields.map(String) : [],
              }))
            : [],
        })),
        meta: {
          fromDate: String(meta?.from_date || params.fromDate || '2025-10-01'),
          toDate: String(meta?.to_date || ''),
          count: Number(meta?.count || 0),
        },
      };
      masterListCache.set(cacheKey, {
        expiresAt: Date.now() + MASTER_LIST_CACHE_TTL_MS,
        result,
      });
      return result;
    })
    .finally(() => {
      masterListRequests.delete(cacheKey);
    });

  masterListRequests.set(cacheKey, request);
  return request;
};

export const fetchAgentSnapshotForDailyCall = async (
  viewerUserId: string | number,
  options?: { signal?: AbortSignal }
): Promise<DailyCallAgentSnapshot> => {
  const mainId = resolveMainId();
  const params = new URLSearchParams({
    main_id: String(mainId),
    viewer_user_id: String(viewerUserId),
  });
  try {
    const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/agent-snapshot?${params.toString()}`, { signal: options?.signal });
    const data = payload?.data || {};
    const masterList = Array.isArray(data?.master_list)
      ? data.master_list.map(mapDailyCallMasterCustomerRow)
      : (await fetchDailyCallMasterList()).items;

    return {
      contacts: Array.isArray(data?.contacts) ? data.contacts.map(mapDailyCallCustomerRow) : [],
      masterList,
      doNotContactCustomers: Array.isArray(data?.do_not_contact_customers)
        ? data.do_not_contact_customers.map(mapDailyCallDoNotContactCustomer)
        : await fetchCompanyDoNotContactCustomers(options?.signal),
      callLogs: Array.isArray(data?.call_logs) ? data.call_logs.map(mapCallLog) : [],
      inquiries: Array.isArray(data?.inquiries) ? data.inquiries.map(mapInquiry) : [],
      purchases: Array.isArray(data?.purchases) ? data.purchases.map(mapPurchase) : [],
      teamMessages: Array.isArray(data?.team_messages) ? data.team_messages.map(mapTeamMessage) : [],
      bookmarkedContactId: data?.bookmarked_contact_id ? String(data.bookmarked_contact_id) : null,
    };
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;

    // Older deployment API versions may not have the aggregate snapshot yet.
    // Fall back to the established customer endpoint so the agent still gets
    // an actionable customer list instead of an empty error dashboard.
    const fallbackParams = new URLSearchParams({
      main_id: String(mainId),
      status: 'all',
      search: '',
      viewer_user_id: String(viewerUserId),
    });
    try {
      const fallbackPayload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/excel?${fallbackParams.toString()}`, { signal: options?.signal });
      const fallbackData = Array.isArray(fallbackPayload?.data) ? fallbackPayload.data : [];
      let masterList: DailyCallMasterCustomerRow[] = [];
      try {
        masterList = (await fetchDailyCallMasterList()).items;
      } catch {
        // Keep the established customer-list fallback usable when this older
        // deployment also lacks the master-list endpoint.
      }
      const doNotContactRows = await fetchCompanyDoNotContactCustomers(options?.signal);
      return {
        contacts: fallbackData.map(mapDailyCallCustomerRow),
        masterList,
        doNotContactCustomers: doNotContactRows,
        callLogs: [],
        inquiries: [],
        purchases: [],
        teamMessages: [],
        bookmarkedContactId: null,
      };
    } catch {
      throw error;
    }
  }
};

export const fetchContactCallLogsForDailyCall = async (
  contactId: string,
  dateRange?: DailyActivityDateRange
): Promise<CallLogEntry[]> => {
  const mainId = resolveMainId();
  const params = new URLSearchParams({ main_id: String(mainId) });
  if (dateRange?.from) params.set('from_date', dateRange.from);
  if (dateRange?.to) params.set('to_date', dateRange.to);
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/customers/${contactId}/call-logs?${params.toString()}`);
  const data = Array.isArray(payload?.data) ? payload.data : [];
  return data.map(mapCallLog);
};

export const fetchContactPurchasesForDailyCall = async (contactId: string): Promise<Purchase[]> => {
  const mainId = resolveMainId();
  const params = new URLSearchParams({ main_id: String(mainId) });
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/customers/${contactId}/purchase-history?${params.toString()}`);
  const data = Array.isArray(payload?.data) ? payload.data : [];
  return data.map((row: any) => mapPurchase({ ...row, status: row?.payment_status || 'paid', purchased_at: row?.purchase_date }));
};

export const fetchContactSalesReportsForDailyCall = async (contactId: string): Promise<Inquiry[]> => {
  const mainId = resolveMainId();
  const params = new URLSearchParams({ main_id: String(mainId) });
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/customers/${contactId}/sales-reports?${params.toString()}`);
  const data = Array.isArray(payload?.data) ? payload.data : [];
  return data.map((row: any) => mapInquiry({ ...row, title: row?.id || 'Sales Report', occurred_at: row?.date, notes: row?.notes }));
};

export const fetchContactCustomerLogsForDailyCall = async (contactId: string): Promise<CustomerLogEntry[]> => {
  const mainId = resolveMainId();
  const params = new URLSearchParams({ main_id: String(mainId) });
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/customers/${contactId}/customer-logs?${params.toString()}`);
  const data = Array.isArray(payload?.data) ? payload.data : [];
  return data.map(mapCustomerLog);
};

export interface ManagementInstruction {
  id: string;
  contact_id: string;
  author_id: string;
  author_name: string;
  author_avatar?: string;
  text: string;
  timestamp: string;
}

export const fetchManagementInstructions = async (contactId: string): Promise<ManagementInstruction[]> => {
  const logs = await fetchContactCustomerLogsForDailyCall(contactId);
  return logs
    .filter((log) => log.entry_type === 'Note' && log.topic === 'Comment' && log.status === 'Management Instruction')
    .map((log) => ({
      id: log.id,
      contact_id: log.contact_id,
      author_id: log.created_by,
      author_name: log.created_by_name || 'Management',
      text: log.note || log.comments || '',
      timestamp: log.occurred_at,
    }));
};

export const createManagementInstruction = async (
  contactId: string,
  authorName: string,
  text: string
): Promise<ManagementInstruction> => {
  const log = await createCustomerLogForDailyCall({
    contact_id: contactId,
    entry_type: 'Note',
    topic: 'Comment',
    status: 'Management Instruction',
    note: text,
  });
  return {
    id: log.id,
    contact_id: log.contact_id,
    author_id: log.created_by,
    author_name: log.created_by_name || authorName,
    text: log.note || log.comments || text,
    timestamp: log.occurred_at,
  };
};

export const createCallLogForDailyCall = async (
  input: Omit<CallLogEntry, 'id'>
): Promise<CallLogEntry> => {
  const mainId = resolveMainId();
  const session = getLocalAuthSession();
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/call-logs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      main_id: mainId,
      user_id: session?.userProfile?.id || null,
      contact_id: input.contact_id,
      agent_name: input.agent_name,
      channel: input.channel,
      outcome: input.outcome,
      notes: input.notes || '',
      occurred_at: input.occurred_at,
      duration_seconds: input.duration_seconds ?? 0,
      concern: input.concern || '',
      action: input.action || '',
    }),
  });

  return mapCallLog(payload?.data || {});
};

export interface CreateCustomerLogForDailyCallInput {
  contact_id: string;
  entry_type: CustomerLogEntry['entry_type'];
  topic?: CustomerLogEntry['topic'];
  status: string;
  note?: string;
  promise_to_pay?: string;
  comments?: string;
  attachment?: string | null;
  occurred_at?: string;
}

export const createCustomerLogForDailyCall = async (
  input: CreateCustomerLogForDailyCallInput
): Promise<CustomerLogEntry> => {
  const mainId = resolveMainId();
  const session = getLocalAuthSession();
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/customer-logs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      main_id: mainId,
      user_id: session?.userProfile?.id || null,
      contact_id: input.contact_id,
      entry_type: input.entry_type,
      topic: input.topic,
      status: input.status,
      note: input.note || '',
      promise_to_pay: input.promise_to_pay || '',
      comments: input.comments || '',
      attachment: input.attachment || '',
      occurred_at: input.occurred_at || new Date().toISOString(),
    }),
  });

  return mapCustomerLog(payload?.data || {});
};

const mapCallReportMessage = (row: any): CallReportMessage => ({
  id: String(row?.id || ''),
  thread_id: String(row?.thread_id || ''),
  sender_user_id: String(row?.sender_user_id || ''),
  sender_name: String(row?.sender_name || ''),
  sender_role: row?.sender_role === 'master' ? 'master' : 'agent',
  body: String(row?.body || ''),
  created_at: String(row?.created_at || ''),
  is_from_current_user: Boolean(row?.is_from_current_user),
  is_from_master: Boolean(row?.is_from_master ?? row?.sender_role === 'master'),
  attachment_url: row?.attachment_url ? String(row.attachment_url) : null,
  attachment_mime: row?.attachment_mime ? String(row.attachment_mime) : null,
});

const mapSalesReportConversationMessage = (row: any): SalesReportConversationMessage => {
  const kindRaw = String(row?.kind || 'reply');
  const kind: SalesReportConversationMessage['kind'] =
    kindRaw === 'agent_report' ||
    kindRaw === 'management_instruction' ||
    kindRaw === 'staff_comment'
      ? kindRaw
      : 'reply';

  return {
    id: String(row?.id || ''),
    thread_id: row?.thread_id ? String(row.thread_id) : undefined,
    contact_id: String(row?.contact_id || ''),
    kind,
    sender_user_id: String(row?.sender_user_id || ''),
    sender_name: String(row?.sender_name || ''),
    sender_role: row?.sender_role === 'master' ? 'master' : 'agent',
    body: String(row?.body || ''),
    attachment_url: row?.attachment_url ? String(row.attachment_url) : null,
    attachment_mime: row?.attachment_mime ? String(row.attachment_mime) : null,
    created_at: String(row?.created_at || ''),
    is_from_current_user: Boolean(row?.is_from_current_user),
    is_from_master: Boolean(row?.is_from_master ?? row?.sender_role === 'master'),
    outcome: row?.outcome || undefined,
    call_started_at: row?.call_started_at ? String(row.call_started_at) : undefined,
    call_ended_at: row?.call_ended_at ? String(row.call_ended_at) : undefined,
    duration_seconds: row?.duration_seconds !== undefined ? Number(row.duration_seconds) : undefined,
    replyable: row?.replyable !== false,
    is_edited: Boolean(row?.is_edited),
  };
};

const mapCallReportThread = (row: any): CallReportThread => ({
  id: String(row?.id || ''),
  contact_id: String(row?.contact_id || ''),
  call_log_entry_id: String(row?.call_log_entry_id || ''),
  call_log_refno: String(row?.call_log_refno || ''),
  agent_user_id: String(row?.agent_user_id || ''),
  agent_name: String(row?.agent_name || ''),
  outcome: (row?.outcome || 'note') as CallReportThread['outcome'],
  report_body: String(row?.report_body || ''),
  call_started_at: row?.call_started_at ? String(row.call_started_at) : undefined,
  call_ended_at: row?.call_ended_at ? String(row.call_ended_at) : undefined,
  duration_seconds: Number(row?.duration_seconds || 0),
  created_at: String(row?.created_at || ''),
  last_activity_at: String(row?.last_activity_at || row?.created_at || ''),
  unread_count: Number(row?.unread_count || 0),
  messages: Array.isArray(row?.messages) ? row.messages.map(mapCallReportMessage) : [],
  replyable: row?.replyable !== false,
});

export const fetchCallReportThreads = async (contactId: string): Promise<CallReportThread[]> => {
  const mainId = resolveMainId();
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/call-report-threads?main_id=${mainId}`
  );
  const data = payload?.data;
  return Array.isArray(data) ? data.map(mapCallReportThread) : [];
};

export const fetchSalesReportConversation = async (contactId: string): Promise<SalesReportConversation> => {
  const mainId = resolveMainId();
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/sales-report-conversation?main_id=${mainId}`
  );
  const data = payload?.data || {};
  return {
    contact_id: String(data.contact_id || contactId),
    messages: Array.isArray(data.messages) ? data.messages.map(mapSalesReportConversationMessage) : [],
    unread_count: Number(data.unread_count || 0),
  };
};

export const sendSalesReportMessage = async (input: {
  contactId: string;
  body?: string;
  senderName: string;
  statusNote?: boolean;
  attachmentUrl?: string | null;
  attachmentMime?: string | null;
}): Promise<SalesReportConversationMessage> => {
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(input.contactId)}/sales-report-messages`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        main_id: resolveMainId(),
        body: input.body || '',
        sender_name: input.senderName,
        status_note: input.statusNote || undefined,
        attachment_url: input.attachmentUrl || undefined,
        attachment_mime: input.attachmentMime || undefined,
      }),
    }
  );
  return mapSalesReportConversationMessage(payload?.data || {});
};

export const deleteSalesReportMessage = async (contactId: string, messageId: string, reason: string): Promise<void> => {
  await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/sales-report-messages/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId(), reason }),
    }
  );
};

export const updateSalesReportMessage = async (
  contactId: string,
  messageId: string,
  body: string
): Promise<SalesReportConversationMessage> => {
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/sales-report-messages/${encodeURIComponent(messageId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId(), body }),
    }
  );
  return mapSalesReportConversationMessage(payload?.data || {});
};

export const fetchSalesReportMessageEditHistory = async (
  contactId: string,
  messageId: string
): Promise<SalesReportMessageEditHistoryEntry[]> => {
  const mainId = resolveMainId();
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/sales-report-messages/${encodeURIComponent(messageId)}/edit-history?main_id=${mainId}`
  );
  const history = payload?.data?.history || payload?.history;
  return Array.isArray(history) ? history.map((entry: any) => ({
    body: String(entry?.body || ''),
    actor_user_id: String(entry?.actor_user_id || ''),
    actor_name: String(entry?.actor_name || ''),
    edited_at: String(entry?.edited_at || ''),
  })) : [];
};

export const uploadSalesReportAttachment = async (
  contactId: string,
  imageData: string
): Promise<{ url: string; mime: string }> => {
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/sales-report-attachments/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      main_id: resolveMainId(),
      contact_id: contactId,
      image_data: imageData,
    }),
  });
  return {
    url: String(payload?.data?.url || payload?.url || ''),
    mime: String(payload?.data?.mime || payload?.mime || 'image/jpeg'),
  };
};


export const fetchSalesReportUnreadCounts = async (
  contactIds: string[]
): Promise<Record<string, number>> => {
  const uniqueIds = Array.from(new Set(contactIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return {};
  }
  const params = new URLSearchParams({
    main_id: String(resolveMainId()),
    contact_ids: uniqueIds.join(','),
  });
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/sales-report-unread-counts?${params.toString()}`
  );
  const counts = payload?.data?.counts || payload?.counts || {};
  const result: Record<string, number> = {};
  Object.entries(counts).forEach(([contactId, value]) => {
    result[String(contactId)] = Number(value) || 0;
  });
  return result;
};

/** Every unread Call Report count for the signed-in viewer (contact id => count). */
export const fetchSalesReportUnreadSummary = async (): Promise<Record<string, number>> => {
  const params = new URLSearchParams({ main_id: String(resolveMainId()) });
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/sales-report-unread-summary?${params.toString()}`
  );
  const counts = payload?.data?.counts || payload?.counts || {};
  const result: Record<string, number> = {};
  Object.entries(counts).forEach(([contactId, value]) => {
    const count = Number(value) || 0;
    if (count > 0) result[String(contactId)] = count;
  });
  return result;
};

/** Mark every unread Call Report the signed-in viewer can see as read. */
export const markAllSalesReportConversationsRead = async (): Promise<number> => {
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/sales-report-conversations/read-all`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId() }),
    }
  );
  return Number(payload?.data?.marked ?? payload?.marked ?? 0) || 0;
};

export type IncidentReportUnreadPeriod = 'today' | 'week' | 'month' | 'all';

export interface IncidentReportUnreadCounts {
  total: number;
  today: number;
  week: number;
  month: number;
  latestAt: string;
}

export interface IncidentReportUnreadSummary {
  byContact: Record<string, IncidentReportUnreadCounts>;
  totals: Record<IncidentReportUnreadPeriod, number>;
}

/** Unread incident reports for the signed-in viewer, per customer and per period (case 192). */
export const fetchIncidentReportUnreadSummary = async (): Promise<IncidentReportUnreadSummary> => {
  const params = new URLSearchParams({ main_id: String(resolveMainId()) });
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/incident-report-unread-summary?${params.toString()}`
  );
  const data = payload?.data || payload || {};
  const byContact: Record<string, IncidentReportUnreadCounts> = {};
  Object.entries((data.contacts || {}) as Record<string, any>).forEach(([contactId, value]) => {
    const total = Number(value?.total) || 0;
    if (total <= 0) return;
    byContact[String(contactId)] = {
      total,
      today: Number(value?.today) || 0,
      week: Number(value?.week) || 0,
      month: Number(value?.month) || 0,
      latestAt: String(value?.latest_at || ''),
    };
  });
  const totals = data.totals || {};
  return {
    byContact,
    totals: {
      today: Number(totals.today) || 0,
      week: Number(totals.week) || 0,
      month: Number(totals.month) || 0,
      all: Number(totals.all) || 0,
    },
  };
};

/** Fired on window after a customer's incident reports are marked read (detail: { contactId }). */
export const INCIDENT_REPORTS_READ_EVENT = 'incident-reports-read';

/** Mark one customer's incident reports as read for the signed-in viewer. */
export const markContactIncidentReportsRead = async (contactId: string): Promise<number> => {
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/incident-reports/read`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId() }),
    }
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(INCIDENT_REPORTS_READ_EVENT, { detail: { contactId } }));
  }
  return Number(payload?.data?.marked ?? payload?.marked ?? 0) || 0;
};

/** Mark every unread incident report the viewer can see as read, optionally only one period. */
export const markAllIncidentReportsRead = async (period: IncidentReportUnreadPeriod = 'all'): Promise<number> => {
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/incident-reports/read-all`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId(), period }),
    }
  );
  return Number(payload?.data?.marked ?? payload?.marked ?? 0) || 0;
};

export const fetchSalesReportDirectoryState = async (
  contactIds: string[]
): Promise<{ unreadByContact: Record<string, number>; reportedContactIds: Set<string> }> => {
  const uniqueIds = Array.from(new Set(contactIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { unreadByContact: {}, reportedContactIds: new Set() };
  }
  const params = new URLSearchParams({
    main_id: String(resolveMainId()),
    contact_ids: uniqueIds.join(','),
  });
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/sales-report-unread-counts?${params.toString()}`
  );
  const unreadByContact: Record<string, number> = {};
  Object.entries(payload?.data?.counts || payload?.counts || {}).forEach(([contactId, value]) => {
    unreadByContact[String(contactId)] = Number(value) || 0;
  });
  const reportedContactIds = new Set<string>(
    (payload?.data?.reported_contact_ids || payload?.reported_contact_ids || [])
      .map((contactId: unknown) => String(contactId || '').trim())
      .filter(Boolean)
  );
  return { unreadByContact, reportedContactIds };
};

export const fetchDailySubmittedSalesReportContactIds = async (
  contactIds: string[],
  date: string,
): Promise<Set<string>> => {
  const uniqueIds = Array.from(new Set(contactIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return new Set();
  const params = new URLSearchParams({
    main_id: String(resolveMainId()),
    date,
    contact_ids: uniqueIds.join(','),
  });
  const payload = await requestJson(`${API_BASE_URL}/daily-call-monitoring/sales-report-submissions?${params.toString()}`);
  return new Set((payload?.data?.contact_ids || payload?.contact_ids || [])
    .map((contactId: unknown) => String(contactId || '').trim())
    .filter(Boolean));
};

/** Resolve a sales-report attachment URL to a browser-usable blob URL (auth required for API paths). */
export const resolveSalesReportAttachmentDisplayUrl = async (attachmentUrl: string): Promise<string> => {
  const trimmed = String(attachmentUrl || '').trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }

  const isApiAttachment = trimmed.includes('/sales-report-attachments/');
  if (!isApiAttachment) {
    // Legacy public /uploads/... URLs remain directly loadable.
    return trimmed;
  }

  let absoluteUrl = trimmed;
  if (!trimmed.startsWith('http')) {
    if (API_BASE_URL.startsWith('http')) {
      const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
      absoluteUrl = `${origin}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
    } else {
      absoluteUrl = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    }
  }

  const session = getLocalAuthSession();
  const headers = new Headers();
  if (session?.token) {
    headers.set('Authorization', `Bearer ${session.token}`);
  }
  const separator = absoluteUrl.includes('?') ? '&' : '?';
  const withMainId = absoluteUrl.includes('main_id=')
    ? absoluteUrl
    : `${absoluteUrl}${separator}main_id=${resolveMainId()}`;
  const response = await fetch(withMainId, { headers });
  if (!response.ok) {
    throw new Error(`Unable to load picture (${response.status})`);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
};

export const markSalesReportConversationRead = async (contactId: string): Promise<void> => {
  await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/sales-report-conversation/read`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId() }),
    }
  );
};

export const sendCallReportReply = async (input: {
  threadId: string;
  body: string;
  senderName: string;
  attachmentUrl?: string | null;
  attachmentMime?: string | null;
}): Promise<CallReportMessage> => {
  const payload = await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/call-report-threads/${encodeURIComponent(input.threadId)}/messages`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        main_id: resolveMainId(),
        body: input.body,
        sender_name: input.senderName,
        attachment_url: input.attachmentUrl || undefined,
        attachment_mime: input.attachmentMime || undefined,
      }),
    }
  );
  return mapCallReportMessage(payload?.data || {});
};

export const markCallReportThreadRead = async (threadId: string): Promise<void> => {
  await requestJson(
    `${API_BASE_URL}/daily-call-monitoring/call-report-threads/${encodeURIComponent(threadId)}/read`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main_id: resolveMainId() }),
    }
  );
};

export const subscribeToDailyCallMonitoringUpdates = (
  callbacks: DailyCallRealtimeCallbacks
): (() => void) => {
  const intervalId = window.setInterval(() => {
    try {
      callbacks.onUpdate?.();
    } catch (error) {
      callbacks.onError?.(error as Error);
    }
  }, 45000);

  return () => {
    window.clearInterval(intervalId);
  };
};
