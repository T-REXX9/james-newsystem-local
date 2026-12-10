import { CUSTOMER_UPDATED_EVENT } from '../utils/customerWorkflowEvents';
import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bookmark,
  ClipboardList,
  Crown,
  Eye,
  FileWarning,
  Info,
  Loader2,
  Mail,
  MailOpen,
  Phone,
  Pencil,
  RefreshCw,
  Search,
  Star,
  UserX,
  UserRoundCheck,
  Users,
  XCircle,
} from 'lucide-react';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import EditIcon from '@mui/icons-material/Edit';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import VisibilityIcon from '@mui/icons-material/Visibility';
import BlockIcon from '@mui/icons-material/Block';
import CallIcon from '@mui/icons-material/Call';
import { createCustomerLogForDailyCall, fetchCustomersForDailyCall, fetchDailyCallBookmark, fetchDailyCallMasterList, fetchIncidentReportUnreadSummary, fetchSalesReportUnreadSummary, getCachedDailyCallMasterList, INCIDENT_REPORTS_READ_EVENT, invalidateDailyCallMasterListCache, markAllIncidentReportsRead, markAllSalesReportConversationsRead, sendSalesReportMessage, setDailyCallBookmark, setDailyCallDoNotContactFlag, setDailyCallDoNotContactFlagsBulk } from '../services/dailyCallMonitoringService';
import { bulkUpdateContacts, createContact, fetchContactById, fetchSalesAgents, getAssignmentHistory, isPendingDuplicateProspectApproval, mapApiCustomerToContact, setCustomerStarred, updateContact } from '../services/customerDatabaseLocalApiService';
import { createDuplicateProspectRequest, fetchAllCustomerRequests, requestCustomerUpdate, reviewCustomerRequest } from '../services/customerWorkflowLocalApiService';
import type { CustomerRequest } from '../services/customerWorkflowLocalApiService';
import { fetchTeams, TeamRecord } from '../services/teamLocalApiService';
import { getVipTierConfig } from '../services/vipTierSettingsService';
import { Contact, CustomerStatus, DailyCallCustomerRow, DailyCallMasterCustomerRow, DailyCallMasterListMeta, PendingDuplicateProspect, UserProfile, VipTierConfig } from '../types';
import { DEFAULT_VIP_TIER_CONFIG } from '../utils/vipTierConfig';
import { resolveVipDiscountLevel } from '../utils/vipStanding';
import { DO_NOT_CONTACT_LABEL, DO_NOT_CONTACT_REASON_OPTIONS as BLACKLIST_REASON_OPTIONS, isBlockedDailyCallMasterRow } from '../utils/dailyCallBlockedCustomer';
import { matchesDailyCallMonitorBucket, resolveDailyCallListCategory } from '../utils/dailyCallListCategory';
import { resolveDailyCallPurchaseHighlightColor } from '../utils/dailyCallPurchaseHighlight';
import { hasActionPermission, isMasterUserAccount, isMasterUserType, isSalesStaffAccount } from '../constants';
import { VERIFIED_PROSPECT_POTENTIAL } from '../utils/dailyCallPotentialSales';
import CustomerStarIndicator from './CustomerStarIndicator';
import { getUserFacingErrorMessage } from '../services/localApiAuth';
import AddContactModal from './AddContactModal';
import ModuleRecordAction from './ModuleRecordAction';
import DailyCallCustomerDetailModal from './DailyCallCustomerDetailModal';
import { DailyCallScript, dailyCallScriptSlotKey, fetchDailyCallScripts } from '../services/dailyCallScriptService';
import { resolveDailyCallScriptSlot } from '../utils/dailyCallScriptSlot';
import { DailyCallQaFolder, fetchDailyCallQaPlaybook } from '../services/dailyCallQaService';
import DailyCallSalesColorBreakdown from './DailyCallSalesColorBreakdown';
import CustomerSalesReportChat from './CustomerSalesReportChat';
import ConfirmModal from './ConfirmModal';
import SearchableSelect from './SearchableSelect';
import DailyCallInlineAgentSelect, { formatAssignmentDateLabel } from './DailyCallInlineAgentSelect';
import { useToast } from './ToastProvider';
import type { IncidentReportUnreadCounts, IncidentReportUnreadPeriod } from '../services/dailyCallMonitoringService';
import DailyCallListNotePanel, { useDailyCallListNotes } from './DailyCallListNotePanel';
import { isDailyCallListNoteKey } from '../services/dailyCallListNoteService';
import type { DetailTabId } from './DailyCallCustomerDetailExpansion';
import { formatDate as formatSystemDate } from '../utils/formatUtils';

const fromDate = '2025-10-01';
const INITIAL_VISIBLE_ROWS = 30;
const INCIDENT_PERIODS: IncidentReportUnreadPeriod[] = ['today', 'week', 'month', 'all'];
const INCIDENT_PERIOD_LABELS: Record<IncidentReportUnreadPeriod, string> = {
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  all: 'All',
};
const VISIBLE_ROWS_STEP = 30;
const DO_NOT_CONTACT_CUSTOMER_STATUS = 4;
const DAILY_CALL_BATCH_DNC_HISTORY_KEY = '__jamesDailyCallBatchDoNotContact';
const VIP_SUMMARY_HISTORY_KEY = '__jamesDailyCallVipSummary';
const DO_NOT_CONTACT_REASON_OPTIONS = [
  'Contact number can’t be reached',
  'Do not sell diesel parts',
  'Shop is closed',
  'Other',
] as const;

const sendDoNotContactSalesReportEntry = (
  contactId: string,
  reason: string,
  currentUser: UserProfile | null | undefined,
  isRequest = false,
  isStatusNote = false
) => sendSalesReportMessage({
  contactId,
  body: `${isRequest ? 'Do Not Contact request' : 'Do Not Contact'}\nReason: ${reason}`,
  senderName: currentUser?.full_name || currentUser?.email || 'Staff',
  statusNote: isStatusNote,
});

const sendDoNotCallSalesReportEntry = (
  contactId: string,
  reason: string,
  currentUser: UserProfile | null | undefined,
) => sendSalesReportMessage({
  contactId,
  body: `Do Not Call\nReason: ${reason}`,
  senderName: currentUser?.full_name || currentUser?.email || 'Staff',
});

const sendPriorityListOverrideSalesReportEntry = (
  contactId: string,
  enabled: boolean,
  reason: string,
  currentUser: UserProfile | null | undefined,
) => sendSalesReportMessage({
  contactId,
  body: enabled
    ? `Priority List Override: Enabled\nReason: ${reason}`
    : 'Priority List Override: Removed',
  senderName: currentUser?.full_name || currentUser?.email || 'Master User',
});

const peso = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0,
});

const compactPeso = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 2,
});

type CategoryId = 'priority' | 'recovery' | 'verified' | 'unverified' | 'blocked' | 'all';
type UnverifiedListTab = 'customers' | 'submissions';
const DAILY_CALL_MASTER_LIST_HISTORY_KEY = '__jamesDailyCallMasterList';

type DailyCallMasterListHistorySnapshot = {
  activeCategoryId?: CategoryId;
  unverifiedListTab?: UnverifiedListTab;
  visibleLimit?: number;
  search?: DailyCallMasterSearch;
  currentVipFilter?: string;
  nextVipFilter?: string;
  lastPurchaseFilter?: string;
  colorFilter?: string;
  unreadReportsOnly?: boolean;
  unreadIncidentsOnly?: boolean;
  incidentPeriod?: IncidentReportUnreadPeriod;
  masterListScrollTop?: number;
  tableScrollTop?: number;
};

const readDailyCallMasterListHistorySnapshot = (): DailyCallMasterListHistorySnapshot | null => {
  if (typeof window === 'undefined') return null;
  const state = window.history.state && typeof window.history.state === 'object'
    ? window.history.state as Record<string, unknown>
    : {};
  const snapshot = state[DAILY_CALL_MASTER_LIST_HISTORY_KEY];
  return snapshot && typeof snapshot === 'object' ? snapshot as DailyCallMasterListHistorySnapshot : null;
};

interface CategoryDefinition {
  id: CategoryId;
  label: string;
  note: string;
  state: string;
  accent: string;
  iconBg: string;
  border: string;
  softBg: string;
  dot: string;
  matches: (row: DailyCallMasterCustomerRow) => boolean;
}

const categories: CategoryDefinition[] = [
  {
    id: 'priority',
    label: 'Priority List',
    note: 'Any ledger activity since October 2025 onwards',
    state: 'Active Buyers',
    accent: 'text-emerald-700',
    iconBg: 'bg-emerald-600',
    border: 'border-emerald-200',
    softBg: 'bg-emerald-50/60',
    dot: 'bg-emerald-500',
    matches: (row) => !row.isOverridden && matchesDailyCallMonitorBucket(row, 'priority'),
  },
  {
    id: 'recovery',
    label: 'Recovery List',
    note: 'Ledger history before October 2025, with no activity since',
    state: 'Recovery',
    accent: 'text-rose-700',
    iconBg: 'bg-rose-600',
    border: 'border-rose-200',
    softBg: 'bg-rose-50/60',
    dot: 'bg-rose-500',
    matches: (row) => !isBlockedDailyCallMasterRow(row)
      && (Boolean(row.isOverridden) || matchesDailyCallMonitorBucket(row, 'recovery')),
  },
  {
    id: 'verified',
    label: 'Verified Prospects',
    note: 'Verified, awaiting first purchase',
    state: 'Verified',
    accent: 'text-blue-700',
    iconBg: 'bg-blue-600',
    border: 'border-blue-200',
    softBg: 'bg-blue-50/60',
    dot: 'bg-blue-500',
    matches: (row) => matchesDailyCallMonitorBucket(row, 'verified'),
  },
  {
    id: 'unverified',
    label: 'Unverified Prospects',
    note: 'No purchases yet',
    state: 'Need Verification',
    accent: 'text-orange-600',
    iconBg: 'bg-orange-500',
    border: 'border-orange-200',
    softBg: 'bg-orange-50/60',
    dot: 'bg-orange-400',
    matches: (row) => matchesDailyCallMonitorBucket(row, 'unverified'),
  },
  {
    id: 'blocked',
    label: DO_NOT_CONTACT_LABEL,
    note: 'View only — no contact or sales inquiry',
    state: 'Do Not Contact',
    accent: 'text-red-700',
    iconBg: 'bg-[#f94449]',
    border: 'border-red-200',
    softBg: 'bg-red-50/60',
    dot: 'bg-[#f94449]',
    matches: (row) => matchesDailyCallMonitorBucket(row, 'blocked'),
  },
  {
    id: 'all',
    label: 'All Customers',
    note: 'Complete master list',
    state: 'All Customers',
    accent: 'text-slate-800',
    iconBg: 'bg-slate-600',
    border: 'border-slate-200',
    softBg: 'bg-slate-50',
    dot: 'bg-slate-500',
    matches: () => true,
  },
];

const isProspectRow = (row: DailyCallMasterCustomerRow) => {
  const profileType = String(row.profileType || '').trim().toLowerCase();
  return profileType.includes('prospect');
};

const isVerifiedByWorkflow = (row: { verification?: string; verifiedInSystem?: boolean }) =>
  String(row.verification || '').trim().toLowerCase() === 'verified' && row.verifiedInSystem === true;

const canDirectlyEditUnverifiedProspect = (
  user: UserProfile | null | undefined,
  row: DailyCallMasterCustomerRow
) => {
  if (isMasterUserAccount(user)) return true;
  const role = String(user?.role || '').trim().toLowerCase();
  const userId = String(user?.id || '');
  return role.includes('agent')
    && Boolean(user?.action_permissions)
    && hasActionPermission(user, 'can_edit', 'Daily Call Monitoring Dashboard')
    && userId !== ''
    && (userId === String(row.prospectCreatorId || '') || userId === String(row.assignedAgentId || ''));
};

const canUseMasterDailyCallActions = (user?: UserProfile | null) => {
  const role = String(user?.role || '').trim().toLowerCase();
  const userType = String(user?.user_type || '').trim();
  return role === 'master user' || role === 'company owner' || role === 'owner' || role === 'main' || role === 'developer' || userType === '1';
};

const getCurrentMonthVipSpend = (row: DailyCallMasterCustomerRow) => row.currentMonthVipSpend ?? row.currentMonthSales ?? 0;

const sumBy = (rows: DailyCallMasterCustomerRow[], field: 'totalSales' | 'currentMonthSales' | 'purchaseCount' | 'averageMonthlySales') =>
  rows.reduce((sum, row) => sum + row[field], 0);

const normalizePhoneDigits = (value: string) => value.replace(/\D/g, '');

type DailyCallMasterSearch = { customer: string; phone: string; contact: string; agent: string };

/** Each board field filters its matching customer data instantly on the loaded master list. */
const matchesDailyCallMasterSearch = (row: DailyCallMasterCustomerRow, search: DailyCallMasterSearch) => {
  const matches = (query: string, values: Array<string | undefined>) => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const haystack = values.join(' ').toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  };

  const phoneSearch = search.phone.trim();
  const phoneQuery = normalizePhoneDigits(phoneSearch);
  const phoneMatches = !phoneSearch || (Boolean(phoneQuery) && String(row.contactNumber || '')
    .split(/[\/;,|\r\n]+/)
    .some((phone) => normalizePhoneDigits(phone).includes(phoneQuery)));

  return matches(search.customer, [row.shopName, row.pastName, row.city, row.province])
    && phoneMatches
    && matches(search.contact, [row.contactPersonName])
    && matches(search.agent, [row.assignedTo, row.assignedTeam, row.assignedAgentTeam]);
};

const ageLabel = (row: DailyCallMasterCustomerRow) => {
  if (!row.lastPurchaseDateRaw || (row.ledgerTransactionCount ?? row.purchaseCount) === 0) return 'No purchase yet';
  return row.daysSinceLastPurchase === 1 ? '1 day ago' : `${row.daysSinceLastPurchase} days ago`;
};

// Format the latest Call Report timestamp as e.g. "Sep 25, 2026 · 3:42 PM".
const formatSalesReportTimestamp = (raw?: string): string | null => {
  if (!raw) return null;
  // Backend sends DATETIME as "YYYY-MM-DD HH:MM:SS"; normalize for Safari/JS Date parsing.
  const parsed = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) return null;
  const datePart = formatSystemDate(parsed);
  const timePart = parsed.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${datePart} · ${timePart}`;
};

const purchaseHighlight = (row: DailyCallMasterCustomerRow) => {
  const color = resolveDailyCallPurchaseHighlightColor({
    isBlocked: isBlockedDailyCallMasterRow(row),
    lastPurchaseDateRaw: row.lastPurchaseDateRaw,
    monthsSinceLastPurchase: row.monthsSinceLastPurchase,
    currentMonthSales: row.currentMonthSales,
    purchaseAgeGroup: row.purchaseAgeGroup,
    purchaseCount: row.purchaseCount,
    ledgerTransactionCount: row.ledgerTransactionCount,
  });

  if (color === 'red') {
    return {
      color,
      row: 'bg-[#f94449]/20 text-red-950 backdrop-blur-sm hover:bg-[#f94449]/30',
      muted: 'text-red-800',
      label: DO_NOT_CONTACT_LABEL,
    };
  }
  if (color === 'green') {
    return { color, row: 'bg-green-100 hover:bg-green-200', muted: 'text-green-800', label: 'Bought this month' };
  }
  if (color === 'purple') {
    return { color, row: 'bg-purple-100 hover:bg-purple-200', muted: 'text-purple-800', label: 'No purchase for 2 months' };
  }
  if (color === 'yellow') {
    return { color, row: 'bg-yellow-100 hover:bg-yellow-200', muted: 'text-yellow-800', label: 'No purchase for 1 month' };
  }
  return { color: 'white' as const, row: 'bg-white hover:bg-slate-50', muted: 'text-slate-500', label: 'No purchase for 3+ months' };
};

const masterRowFallback = (row: DailyCallMasterCustomerRow): DailyCallCustomerRow => ({
  id: row.id,
  source: 'Master List',
  assignedTo: row.assignedTo,
  assignedAgentId: row.assignedAgentId,
  assignedDate: row.assignedDate,
  clientSince: row.firstPurchaseDate || '—',
  province: row.province,
  city: row.city,
  shopName: row.shopName,
  pastName: row.pastName,
  contactNumber: row.contactNumber,
  contactPersonName: row.contactPersonName,
  codeDate: '—',
  ishinomotoDealerSince: '—',
  ishinomotoSignageSince: '—',
  preferredBrand: '',
  quota: 0,
  modeOfPayment: '—',
  courier: [row.city, row.province].filter((value) => value && value !== '—').join(', ') || '—',
  status: isBlockedDailyCallMasterRow(row)
    ? CustomerStatus.BLACKLISTED
    : ((row.purchaseAgeGroup === 'no_purchase' ? 'Prospective' : row.purchaseAgeGroup === 'over_one_month' ? 'Inactive' : 'Active') as DailyCallCustomerRow['status']),
  statusDate: row.lastPurchaseDate,
  outstandingBalance: 0,
  averageMonthlyOrder: row.purchaseCount ? row.totalSales / row.purchaseCount : 0,
  monthlyOrder: row.currentMonthSales,
  lastMonthOrder: row.lastMonthSales || 0,
  weeklyRangeTotals: [],
  dailyActivity: [],
});

/** Plain words for why a submitted prospect looks like an existing customer. */
const DUPLICATE_MATCH_LABELS: Record<string, string> = {
  company_exact: 'Same name',
  company_similar: 'Similar name',
  phone: 'Same phone',
  address: 'Same address',
  contact_person: 'Same contact person',
  tin: 'Same TIN',
};
const duplicateMatchLabel = (field: string): string => DUPLICATE_MATCH_LABELS[field] || field.replace(/_/g, ' ');
/** Lists where management can review duplicate submissions. */
const DUPLICATE_SUBMISSION_CATEGORIES = new Set<string>(['unverified', 'priority', 'recovery']);

const duplicateComparisonFields: Array<[string, (contact: Contact) => unknown]> = [
  ['Company name', contact => contact.company],
  ['Previous company name', contact => contact.pastName],
  ['Customer since', contact => contact.customerSince],
  ['Team', contact => contact.team],
  ['Sales assignment', contact => contact.salesman || contact.assignedAgent],
  ['Referred by', contact => contact.referBy],
  ['Contact persons', contact => contact.contactPersons?.map(person => [person.name, person.position, person.telephone, person.mobile, person.email].filter(Boolean).join(' · ')).join('\n')],
  ['Email', contact => contact.email],
  ['Phone', contact => [contact.phone, contact.mobile].filter(Boolean).join(' · ')],
  ['Address', contact => [contact.address, contact.city, contact.province].filter(Boolean).join(', ')],
  ['Area', contact => contact.area],
  ['Delivery addresses', contact => [contact.deliveryAddress, ...(contact.deliveryAddresses || [])].filter(Boolean).join('\n')],
  ['TIN', contact => contact.tin],
  ['Business line', contact => contact.businessLine],
  ['Payment terms', contact => contact.terms],
  ['Transaction type', contact => contact.transactionType],
  ['VAT type', contact => contact.vatType],
  ['VAT percentage', contact => contact.vatPercentage],
  ['Price group', contact => contact.priceGroup],
  ['Price code', contact => contact.priceCode],
  ['Discount code', contact => contact.discountCode],
  ['Credit limit', contact => contact.creditLimit],
  ['Dealership terms', contact => contact.dealershipTerms],
  ['Dealership since', contact => contact.dealershipSince],
  ['Dealership quota', contact => contact.dealershipQuota],
  ['Preferred brand', contact => contact.preferredBrand],
  ['Ishinomoto dealer since', contact => contact.ishinomotoDealerSince],
  ['Ishinomoto signage since', contact => contact.ishinomotoSignageSince],
  ['Signage since', contact => contact.signageSince],
  ['Customer code', contact => contact.codeText],
  ['Customer code date', contact => contact.codeDate],
  ['Status', contact => contact.status],
  ['Verification', contact => contact.verification],
  ['Customer status', contact => contact.customerStatus],
  ['Debt type', contact => contact.debtType],
  ['Hidden from lists', contact => contact.isHidden ? 'Yes' : 'No'],
  ['Customer note', contact => contact.comment],
  ['Recorded comments', contact => contact.comments?.map(comment => comment.text).join('\n')],
  ['Duplicate override reason', contact => contact.duplicateOverrideReason],
];

const comparisonText = (value: unknown): string => {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  return String(value);
};

const vipDetails = (row: DailyCallMasterCustomerRow, config: VipTierConfig) => {
  const level = resolveVipDiscountLevel(row.lastMonthSales || 0, config);
  if (level === 'gold') {
    return {
      label: 'VIP Gold',
      sublabel: `(${config.discount_percentage}% Unlimited)`,
      Icon: Crown,
      className: 'border-amber-200 bg-amber-50 text-amber-700',
    };
  }
  if (level === 'silver') {
    return {
      label: 'VIP Silver',
      sublabel: `(${config.discount_percentage}% One-Time)`,
      Icon: Star,
      className: 'border-slate-200 bg-slate-50 text-slate-600',
    };
  }
  return {
    label: 'Regular',
    sublabel: '(No Discount)',
    Icon: null,
    className: 'border-slate-200 bg-white text-slate-600',
  };
};

const trendDetails = (row: DailyCallMasterCustomerRow) => {
  const trend = row.salesTrendPercent || 0;
  if (Math.abs(trend) < 1) {
    return { Icon: ArrowRight, label: 'Stable', className: 'text-orange-500' };
  }
  if (trend > 0) {
    return { Icon: ArrowUp, label: `${Math.round(Math.abs(trend))}% vs last 3 months`, className: 'text-emerald-600' };
  }
  return { Icon: ArrowDown, label: `${Math.round(Math.abs(trend))}% vs last 3 months`, className: 'text-rose-600' };
};

type RowActionTone = 'primary' | 'neutral' | 'success' | 'warning' | 'danger' | 'dangerActive';

const ROW_ACTION_TONE_CLASSES: Record<RowActionTone, string> = {
  primary: 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-500',
  neutral: 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-blue-500',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 focus-visible:ring-emerald-500',
  warning: 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 focus-visible:ring-amber-500',
  danger: 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50 focus-visible:ring-rose-500',
  dangerActive: 'border-red-700 bg-red-700 text-white hover:bg-red-800 focus-visible:ring-red-500',
};

interface RowActionButtonProps {
  label: string;
  ariaLabel: string;
  title: string;
  icon: React.ReactNode;
  tone: RowActionTone;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  pressed?: boolean;
}

/** Labeled row action so each table action reads clearly without relying on hover titles. */
const RowActionButton: React.FC<RowActionButtonProps> = ({ label, ariaLabel, title, icon, tone, onClick, disabled, busy, pressed }) => (
  <button
    type="button"
    aria-label={ariaLabel}
    aria-pressed={pressed}
    title={title}
    onClick={onClick}
    disabled={disabled}
    className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] font-semibold leading-none transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${ROW_ACTION_TONE_CLASSES[tone]}`}
  >
    {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : icon}
    <span>{label}</span>
  </button>
);

interface DailyCallMasterListViewProps {
  currentUser?: UserProfile | null;
  initialContactId?: string;
  initialActivityRef?: string;
}

const DailyCallMasterListView: React.FC<DailyCallMasterListViewProps> = ({ currentUser, initialContactId, initialActivityRef }) => {
  const { addToast } = useToast();
  const { notes: listNotes, saveNote: saveListNote } = useDailyCallListNotes();
  const [callScripts, setCallScripts] = useState<Record<string, DailyCallScript>>({});
  const [qaFolders, setQaFolders] = useState<DailyCallQaFolder[]>([]);
  const bookmarkAgentId = isSalesStaffAccount(currentUser) ? currentUser?.id : undefined;
  const [bookmark, setBookmark] = useState<{ agentId: string; contactId: string | null }>();
  const [savingBookmark, setSavingBookmark] = useState(false);
  const bookmarkReady = Boolean(bookmarkAgentId && bookmark?.agentId === bookmarkAgentId);
  const bookmarkedContactId = bookmarkReady ? bookmark?.contactId : null;
  const [initialHistorySnapshot] = useState(readDailyCallMasterListHistorySnapshot);
  const initialCachedResult = useMemo(() => getCachedDailyCallMasterList({ fromDate }), []);
  const [rows, setRows] = useState<DailyCallMasterCustomerRow[]>(() => initialCachedResult?.items || []);
  const [pendingDuplicateProspects, setPendingDuplicateProspects] = useState<PendingDuplicateProspect[]>(() => initialCachedResult?.pendingDuplicateProspects || []);
  const [selectedDuplicateSubmission, setSelectedDuplicateSubmission] = useState<PendingDuplicateProspect | null>(null);
  const [duplicateComparisonSubmitted, setDuplicateComparisonSubmitted] = useState<Contact | null>(null);
  const [duplicateComparisonCustomers, setDuplicateComparisonCustomers] = useState<Array<Contact | null>>([]);
  const [loadingDuplicateComparison, setLoadingDuplicateComparison] = useState(false);
  const [duplicateComparisonError, setDuplicateComparisonError] = useState('');
  const reviewingDuplicateRef = useRef(false);
  const [reviewingDuplicate, setReviewingDuplicate] = useState(false);
  const reviewedDuplicateIds = useRef(new Set<string>());
  const loadSequence = useRef(0);
  const [meta, setMeta] = useState<DailyCallMasterListMeta>(() => initialCachedResult?.meta || { fromDate, toDate: '', count: 0 });
  const rowsRef = useRef<DailyCallMasterCustomerRow[]>(initialCachedResult?.items || []);
  const [search, setSearch] = useState<DailyCallMasterSearch>(initialHistorySnapshot?.search || { customer: '', phone: '', contact: '', agent: '' });
  const [loading, setLoading] = useState(!initialCachedResult);
  const [error, setError] = useState<string | null>(null);
  const dashboardRef = useRef<HTMLDivElement>(null);
  const masterListScrollRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const fullCustomerRowsRef = useRef<DailyCallCustomerRow[] | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<DailyCallCustomerRow | null>(null);
  const [selectedVipSummary, setSelectedVipSummary] = useState<{ label: string; tier: 'silver' | 'gold'; rows: DailyCallMasterCustomerRow[] } | null>(null);
  const selectedVipSummaryRef = useRef(selectedVipSummary);
  const vipSummaryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const vipSummaryCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const vipSummaryDialogRef = useRef<HTMLElement | null>(null);
  const ownsVipSummaryHistoryEntry = useRef(false);
  const [selectedMasterRow, setSelectedMasterRow] = useState<DailyCallMasterCustomerRow | null>(null);
  const [showAddProspectModal, setShowAddProspectModal] = useState(false);
  const [editingProspect, setEditingProspect] = useState<Contact | null>(null);
  const [loadingProspectEdit, setLoadingProspectEdit] = useState(false);
  const [detailInitialTab, setDetailInitialTab] = useState<DetailTabId>('overview');
  const [detailViewOnly, setDetailViewOnly] = useState(false);
  const [loadingCustomerId, setLoadingCustomerId] = useState<string | null>(null);
  const [savingStarId, setSavingStarId] = useState<string | null>(null);
  const [pendingDoNotContactRow, setPendingDoNotContactRow] = useState<DailyCallMasterCustomerRow | null>(null);
  const [pendingDoNotContactAction, setPendingDoNotContactAction] = useState<'blacklist' | 'override'>('blacklist');
  const [doNotContactReasonOption, setDoNotContactReasonOption] = useState('');
  const [doNotContactCustomReason, setDoNotContactCustomReason] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [pendingRemoveBlacklistRow, setPendingRemoveBlacklistRow] = useState<DailyCallMasterCustomerRow | null>(null);
  const [pendingDoNotCallRow, setPendingDoNotCallRow] = useState<DailyCallMasterCustomerRow | null>(null);
  const [doNotCallReason, setDoNotCallReason] = useState('');
  const [doNotCallReasonOption, setDoNotCallReasonOption] = useState('');
  const [doNotCallCustomReason, setDoNotCallCustomReason] = useState('');
  const [savingDoNotCallId, setSavingDoNotCallId] = useState<string | null>(null);
  const [selectedDoNotCallIds, setSelectedDoNotCallIds] = useState<Set<string>>(() => new Set());
  const [showBulkDoNotCallModal, setShowBulkDoNotCallModal] = useState(false);
  const [showBulkOverrideModal, setShowBulkOverrideModal] = useState(false);
  const [bulkOverrideReason, setBulkOverrideReason] = useState('');
  const [savingBulkOverride, setSavingBulkOverride] = useState(false);
  const [showBulkVerifyModal, setShowBulkVerifyModal] = useState(false);
  const [savingBulkVerify, setSavingBulkVerify] = useState(false);
  const [bulkDoNotCallReason, setBulkDoNotCallReason] = useState('');
  const [bulkDoNotCallReasonOption, setBulkDoNotCallReasonOption] = useState('');
  const [bulkDoNotCallCustomReason, setBulkDoNotCallCustomReason] = useState('');
  const [savingBulkDoNotCall, setSavingBulkDoNotCall] = useState(false);
  const [selectedUnverifiedIds, setSelectedUnverifiedIds] = useState<Set<string>>(() => new Set());
  const [showBatchDoNotContactModal, setShowBatchDoNotContactModal] = useState(false);
  const [batchDoNotContactReasonOption, setBatchDoNotContactReasonOption] = useState<string>('');
  const [batchDoNotContactCustomReason, setBatchDoNotContactCustomReason] = useState('');
  const [savingBatchDoNotContact, setSavingBatchDoNotContact] = useState(false);
  const batchDoNotContactOwnsHistoryEntry = useRef(false);
  const [activeCategoryId, setActiveCategoryId] = useState<CategoryId>(initialHistorySnapshot?.activeCategoryId || 'priority');
  const [unverifiedListTab, setUnverifiedListTab] = useState<UnverifiedListTab>(initialHistorySnapshot?.unverifiedListTab || 'customers');
  const [visibleLimit, setVisibleLimit] = useState(initialHistorySnapshot?.visibleLimit || INITIAL_VISIBLE_ROWS);
  const [currentVipFilter, setCurrentVipFilter] = useState(initialHistorySnapshot?.currentVipFilter || 'all');
  const [nextVipFilter, setNextVipFilter] = useState(initialHistorySnapshot?.nextVipFilter || 'all');
  const [lastPurchaseFilter, setLastPurchaseFilter] = useState(initialHistorySnapshot?.lastPurchaseFilter || 'all');
  const [colorFilter, setColorFilter] = useState(initialHistorySnapshot?.colorFilter || 'all');
  const [vipConfig, setVipConfig] = useState<VipTierConfig>(DEFAULT_VIP_TIER_CONFIG);
  const [salesAgents, setSalesAgents] = useState<UserProfile[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [selectedAssignmentAgentId, setSelectedAssignmentAgentId] = useState('');
  const [selectedAssignmentTeamId, setSelectedAssignmentTeamId] = useState('');
  const [loadingSalesAgents, setLoadingSalesAgents] = useState(true);
  const [loadingTeams, setLoadingTeams] = useState(true);
  const [assigningCustomerId, setAssigningCustomerId] = useState<string | null>(null);
  const [replyModalRow, setReplyModalRow] = useState<DailyCallMasterCustomerRow | null>(null);
  const [unreadReportsByContact, setUnreadReportsByContact] = useState<Record<string, number>>({});
  const [showUnreadReportsOnly, setShowUnreadReportsOnly] = useState(Boolean(initialHistorySnapshot?.unreadReportsOnly));
  const [confirmMarkAllRead, setConfirmMarkAllRead] = useState(false);
  const [unreadIncidentsByContact, setUnreadIncidentsByContact] = useState<Record<string, IncidentReportUnreadCounts>>({});
  const [showUnreadIncidentsOnly, setShowUnreadIncidentsOnly] = useState(Boolean(initialHistorySnapshot?.unreadIncidentsOnly) && !initialHistorySnapshot?.unreadReportsOnly);
  const [incidentPeriod, setIncidentPeriod] = useState<IncidentReportUnreadPeriod>(initialHistorySnapshot?.incidentPeriod || 'all');
  const [confirmMarkAllIncidentsRead, setConfirmMarkAllIncidentsRead] = useState(false);

  const closeVipSummary = useCallback(() => {
    const historyState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    if (ownsVipSummaryHistoryEntry.current && historyState[VIP_SUMMARY_HISTORY_KEY] === true) {
      window.history.back();
      return;
    }
    ownsVipSummaryHistoryEntry.current = false;
    setSelectedVipSummary(null);
  }, []);

  const openVipSummary = useCallback((summary: NonNullable<typeof selectedVipSummary>, trigger: HTMLButtonElement) => {
    vipSummaryTriggerRef.current = trigger;
    selectedVipSummaryRef.current = summary;
    setSelectedVipSummary(summary);
  }, []);

  useEffect(() => {
    if (!selectedVipSummary) return;
    const currentState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    if (currentState[VIP_SUMMARY_HISTORY_KEY] !== true) {
      window.history.pushState({ ...currentState, [VIP_SUMMARY_HISTORY_KEY]: true }, '', window.location.href);
    }
    ownsVipSummaryHistoryEntry.current = true;
  }, [selectedVipSummary]);

  useEffect(() => {
    const syncVipSummaryWithHistory = (event: PopStateEvent) => {
      const historyState = event.state && typeof event.state === 'object'
        ? event.state as Record<string, unknown>
        : {};
      const isSummaryOpen = historyState[VIP_SUMMARY_HISTORY_KEY] === true;
      const wasSummaryOpen = ownsVipSummaryHistoryEntry.current;
      ownsVipSummaryHistoryEntry.current = isSummaryOpen;
      if (isSummaryOpen) {
        if (selectedVipSummaryRef.current) setSelectedVipSummary(selectedVipSummaryRef.current);
      } else if (wasSummaryOpen) {
        setSelectedVipSummary(null);
      }
    };
    window.addEventListener('popstate', syncVipSummaryWithHistory);
    return () => window.removeEventListener('popstate', syncVipSummaryWithHistory);
  }, []);

  useEffect(() => {
    if (!selectedVipSummary) return;

    const trigger = vipSummaryTriggerRef.current;
    const dialog = vipSummaryDialogRef.current;
    const closeButton = vipSummaryCloseButtonRef.current;
    closeButton?.focus();

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeVipSummary();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const focusableElements: HTMLElement[] = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusableElements.length === 0) {
        event.preventDefault();
        closeButton?.focus();
        return;
      }

      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDialogKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown);
      if (trigger?.isConnected) trigger.focus();
    };
  }, [closeVipSummary, selectedVipSummary]);
  const duplicateComparisonSequence = useRef(0);
  const filterResetKey = JSON.stringify([
    activeCategoryId,
    showUnreadReportsOnly,
    showUnreadIncidentsOnly,
    incidentPeriod,
    colorFilter,
    currentVipFilter,
    lastPurchaseFilter,
    nextVipFilter,
    search.customer,
    search.phone,
    search.contact,
    search.agent,
  ]);
  const previousFilterResetKey = useRef(filterResetKey);

  const saveHistorySnapshotBeforeCustomerNavigation = useCallback(() => {
    const currentState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    window.history.replaceState({
      ...currentState,
      [DAILY_CALL_MASTER_LIST_HISTORY_KEY]: {
        activeCategoryId,
        unverifiedListTab,
        visibleLimit,
        search,
        currentVipFilter,
        nextVipFilter,
        lastPurchaseFilter,
        colorFilter,
        unreadReportsOnly: showUnreadReportsOnly,
        unreadIncidentsOnly: showUnreadIncidentsOnly,
        incidentPeriod,
        masterListScrollTop: masterListScrollRef.current?.scrollTop || 0,
        tableScrollTop: tableScrollRef.current?.scrollTop || 0,
      } satisfies DailyCallMasterListHistorySnapshot,
    }, '', window.location.href);
  }, [activeCategoryId, colorFilter, currentVipFilter, incidentPeriod, lastPurchaseFilter, nextVipFilter, search, showUnreadIncidentsOnly, showUnreadReportsOnly, unverifiedListTab, visibleLimit]);

  const handleSelectCategory = useCallback((categoryId: CategoryId) => {
    setActiveCategoryId(categoryId);
    setShowUnreadReportsOnly(false);
    setShowUnreadIncidentsOnly(false);
    setUnverifiedListTab('customers');
    setVisibleLimit(INITIAL_VISIBLE_ROWS);
    setSelectedUnverifiedIds(new Set());
    setSelectedDoNotCallIds(new Set());
  }, []);

  const unreadReportsSequence = useRef(0);
  const loadUnreadReports = useCallback(async () => {
    const sequence = ++unreadReportsSequence.current;
    try {
      const counts = await fetchSalesReportUnreadSummary();
      if (sequence === unreadReportsSequence.current) setUnreadReportsByContact(counts);
    } catch {
      // Unread badges are a convenience; keep the last known counts on failure.
    }
  }, []);

  const markContactReportsRead = useCallback((contactId: string) => {
    unreadReportsSequence.current += 1;
    setUnreadReportsByContact((current) => {
      if (!current[contactId]) return current;
      const next = { ...current };
      delete next[contactId];
      return next;
    });
  }, []);

  const handleMarkAllReportsRead = useCallback(async () => {
    try {
      await markAllSalesReportConversationsRead();
      unreadReportsSequence.current += 1;
      setUnreadReportsByContact({});
      addToast({ type: 'success', title: 'All Call Reports marked as read' });
      void loadUnreadReports();
    } catch (error) {
      addToast({ type: 'error', title: 'Could not mark Call Reports as read', description: getUserFacingErrorMessage(error, 'Please try again.') });
      throw error;
    }
  }, [addToast, loadUnreadReports]);

  // Case 192: unread incident reports, per customer and per period, for this user.
  const unreadIncidentsSequence = useRef(0);
  const loadUnreadIncidents = useCallback(async () => {
    const sequence = ++unreadIncidentsSequence.current;
    try {
      const summary = await fetchIncidentReportUnreadSummary();
      if (sequence === unreadIncidentsSequence.current) setUnreadIncidentsByContact(summary.byContact);
    } catch {
      // Unread badges are a convenience; keep the last known counts on failure.
    }
  }, []);

  useEffect(() => {
    const handleIncidentsRead = (event: Event) => {
      const contactId = String((event as CustomEvent<{ contactId?: string }>).detail?.contactId || '');
      if (!contactId) return;
      unreadIncidentsSequence.current += 1;
      setUnreadIncidentsByContact((current) => {
        if (!current[contactId]) return current;
        const next = { ...current };
        delete next[contactId];
        return next;
      });
    };
    window.addEventListener(INCIDENT_REPORTS_READ_EVENT, handleIncidentsRead);
    return () => window.removeEventListener(INCIDENT_REPORTS_READ_EVENT, handleIncidentsRead);
  }, []);

  const handleMarkAllIncidentsRead = useCallback(async () => {
    try {
      await markAllIncidentReportsRead(incidentPeriod);
      addToast({ type: 'success', title: 'Incident Reports marked as read' });
      await loadUnreadIncidents();
    } catch (error) {
      addToast({ type: 'error', title: 'Could not mark Incident Reports as read', description: getUserFacingErrorMessage(error, 'Please try again.') });
      throw error;
    }
  }, [addToast, incidentPeriod, loadUnreadIncidents]);

  const loadRows = useCallback(async (withLoading = true, forceRefresh = false) => {
    const sequence = ++loadSequence.current;
    void loadUnreadReports();
    void loadUnreadIncidents();
    if (withLoading && (forceRefresh || rowsRef.current.length === 0)) setLoading(true);
    setError(null);
    try {
      // Always fetch the full master list; search filters client-side so typing stays instant.
      const result = await fetchDailyCallMasterList({ fromDate, search: '', forceRefresh });
      if (sequence !== loadSequence.current) return;
      setRows(result.items);
      setPendingDuplicateProspects((result.pendingDuplicateProspects || []).filter(row => !reviewedDuplicateIds.current.has(row.requestId)));
      setMeta(result.meta);
    } catch {
      if (sequence === loadSequence.current) setError('Unable to load master list.');
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [loadUnreadIncidents, loadUnreadReports]);

  useEffect(() => {
    if (!bookmarkAgentId) return;
    let active = true;
    fetchDailyCallBookmark().then((contactId) => {
      if (active) setBookmark({ agentId: bookmarkAgentId, contactId });
    }).catch((error: unknown) => {
      if (!active) return;
      setBookmark({ agentId: bookmarkAgentId, contactId: null });
      addToast({
        type: 'error',
        title: 'Could not load calling stop',
        description: getUserFacingErrorMessage(error, 'Refresh to load your saved calling stop.'),
      });
    });
    return () => { active = false; };
  }, [addToast, bookmarkAgentId]);

  const handleSetCallBookmark = async (contactId: string | null) => {
    if (!bookmarkAgentId || !bookmarkReady || savingBookmark) return;
    setSavingBookmark(true);
    try {
      const savedContactId = await setDailyCallBookmark(contactId);
      setBookmark({ agentId: bookmarkAgentId, contactId: savedContactId });
      addToast({ type: 'success', title: savedContactId ? 'Calling stop saved' : 'Calling stop cleared' });
    } catch (error) {
      addToast({
        type: 'error',
        title: 'Could not save calling stop',
        description: getUserFacingErrorMessage(error, 'Please try again.'),
      });
    } finally {
      setSavingBookmark(false);
    }
  };

  const bookmarkedCustomer = bookmarkedContactId
    ? rows.find(row => row.id === bookmarkedContactId && !isBlockedDailyCallMasterRow(row) && !row.doNotContact && !row.dataIntegrityException)
    : undefined;

  const handleToggleCustomerStar = useCallback(async (row: DailyCallMasterCustomerRow) => {
    if (!isMasterUserAccount(currentUser) || savingStarId) return;
    const isStarred = !row.isStarred;
    setSavingStarId(row.id);
    try {
      await setCustomerStarred(row.id, isStarred);
      setRows((current) => current.map((item) => item.id === row.id ? { ...item, isStarred } : item));
      addToast({
        type: 'success',
        title: isStarred ? 'Customer starred' : 'Customer star removed',
        description: `${row.shopName} was updated.`,
      });
    } catch (error) {
      addToast({
        type: 'error',
        title: 'Unable to update customer star',
        description: getUserFacingErrorMessage(error, 'Please try again.'),
      });
    } finally {
      setSavingStarId(null);
    }
  }, [addToast, currentUser, savingStarId]);

  const handleToggleDoNotCall = useCallback(async (row: DailyCallMasterCustomerRow, reason?: string, reasonOption?: string) => {
    if (!isMasterUserType(currentUser) || savingDoNotCallId) return;
    if (row.doNotContact) {
      setSavingDoNotCallId(row.id);
      try {
        await setDailyCallDoNotContactFlag(row.id, false);
        setRows((current) => current.map((item) => item.id === row.id
          ? { ...item, doNotContact: false, doNotContactReason: '' }
          : item));
        addToast({ type: 'success', title: 'Do Not Call removed', description: `${row.shopName} was updated.` });
      } catch (error) {
        addToast({ type: 'error', title: 'Unable to update Do Not Call', description: getUserFacingErrorMessage(error, 'Please try again.') });
      } finally {
        setSavingDoNotCallId(null);
      }
      return;
    }
    const cleanReason = reason?.trim() || '';
    if (!cleanReason) {
      setDoNotCallReason('');
      setDoNotCallReasonOption('');
      setDoNotCallCustomReason('');
      setPendingDoNotCallRow(row);
      return;
    }
    setSavingDoNotCallId(row.id);
    try {
      await setDailyCallDoNotContactFlag(row.id, true, cleanReason, reasonOption);
      setRows((current) => current.map((item) => item.id === row.id
        ? { ...item, doNotContact: true, doNotContactReason: cleanReason }
        : item));
      setPendingDoNotCallRow(null);
      setDoNotCallReason('');
      let reportEntryFailed = false;
      try {
        await sendDoNotCallSalesReportEntry(row.id, cleanReason, currentUser);
      } catch {
        reportEntryFailed = true;
      }
      invalidateDailyCallMasterListCache();
      await loadRows(false, true);
      addToast({
        type: reportEntryFailed ? 'warning' : 'success',
        title: reportEntryFailed ? 'Do Not Call marked; report entry missing' : 'Do Not Call marked',
        description: reportEntryFailed
          ? `${row.shopName} was marked, but its reason could not be added to Call Report.`
          : `${row.shopName} was updated and the reason was added to Call Report.`,
      });
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to update Do Not Call', description: getUserFacingErrorMessage(error, 'Please try again.') });
    } finally {
      setSavingDoNotCallId(null);
    }
  }, [addToast, currentUser, loadRows, savingDoNotCallId]);

  const handleConfirmDoNotCall = useCallback(() => {
    const reason = doNotCallReasonOption === 'Other reasons' ? doNotCallCustomReason.trim() : doNotCallReasonOption;
    if (!pendingDoNotCallRow || !reason.trim()) return;
    void handleToggleDoNotCall(pendingDoNotCallRow, reason, doNotCallReasonOption);
  }, [doNotCallCustomReason, doNotCallReasonOption, handleToggleDoNotCall, pendingDoNotCallRow]);

  const handleConfirmBulkDoNotCall = useCallback(async () => {
    const reason = bulkDoNotCallReasonOption === 'Other reasons' ? bulkDoNotCallCustomReason.trim() : bulkDoNotCallReasonOption;
    const selectedRows = rows.filter((row) => selectedDoNotCallIds.has(row.id) && !row.dataIntegrityException);
    if (!isMasterUserType(currentUser) || savingBulkDoNotCall || !reason || selectedRows.length === 0) return;
    setSavingBulkDoNotCall(true);
    try {
      const markedCount = await setDailyCallDoNotContactFlagsBulk(selectedRows.map((row) => row.id), reason, bulkDoNotCallReasonOption);
      const reportResults = await Promise.allSettled(selectedRows.map((row) =>
        sendDoNotCallSalesReportEntry(row.id, reason, currentUser)));
      const reportFailureCount = reportResults.filter((result) => result.status === 'rejected').length;
      const selectedIds = new Set(selectedRows.map((row) => row.id));
      setRows((current) => current.map((row) => selectedIds.has(row.id)
        ? { ...row, doNotContact: true, doNotContactReason: reason }
        : row));
      setSelectedDoNotCallIds(new Set());
      setShowBulkDoNotCallModal(false);
      setBulkDoNotCallReason('');
      setBulkDoNotCallReasonOption('');
      setBulkDoNotCallCustomReason('');
      invalidateDailyCallMasterListCache();
      await loadRows(false, true);
      addToast({
        type: reportFailureCount ? 'warning' : 'success',
        title: reportFailureCount ? 'Do Not Call applied; some report entries are missing' : 'Do Not Call applied',
        description: reportFailureCount
          ? `${markedCount} customer${markedCount === 1 ? '' : 's'} were marked; ${reportFailureCount} reason${reportFailureCount === 1 ? '' : 's'} could not be added to Call Report.`
          : `${markedCount} customer${markedCount === 1 ? '' : 's'} were marked and the shared reason was added to Call Report.`,
      });
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to mark selected customers', description: getUserFacingErrorMessage(error, 'No customers were changed. Please try again.') });
    } finally {
      setSavingBulkDoNotCall(false);
    }
  }, [addToast, bulkDoNotCallCustomReason, bulkDoNotCallReasonOption, currentUser, loadRows, rows, savingBulkDoNotCall, selectedDoNotCallIds]);

  const handleConfirmBulkOverride = useCallback(async () => {
    const reason = bulkOverrideReason.trim();
    const selectedRows = rows.filter((row) => selectedDoNotCallIds.has(row.id)
      && !row.dataIntegrityException && !isBlockedDailyCallMasterRow(row));
    if (!isMasterUserType(currentUser) || savingBulkOverride || !reason || selectedRows.length === 0) return;
    setSavingBulkOverride(true);
    try {
      const results = await Promise.allSettled(selectedRows.map((row) =>
        sendPriorityListOverrideSalesReportEntry(row.id, true, reason, currentUser)));
      const succeededRows = selectedRows.filter((_, index) => results[index].status === 'fulfilled');
      const failedCount = selectedRows.length - succeededRows.length;
      const ids = new Set(succeededRows.map((row) => row.id));
      if (ids.size === 0) throw new Error('No customer overrides were saved. Please try again.');
      setRows((current) => current.map((row) => ids.has(row.id)
        ? { ...row, isOverridden: true, overrideReason: reason }
        : row));
      setSelectedDoNotCallIds((current) => {
        const next = new Set(current);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      if (failedCount === 0) {
        setShowBulkOverrideModal(false);
        setBulkOverrideReason('');
        setActiveCategoryId('recovery');
      }
      setVisibleLimit(INITIAL_VISIBLE_ROWS);
      invalidateDailyCallMasterListCache();
      addToast({
        type: failedCount ? 'warning' : 'success',
        title: failedCount ? 'Some overrides could not be saved' : 'Moved to Recovery List',
        description: failedCount
          ? `${succeededRows.length} customers were moved; ${failedCount} failed and remain selected.`
          : `${succeededRows.length} customers now have a Priority List override.`,
      });
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to override selected customers', description: getUserFacingErrorMessage(error, 'Please refresh and check the list before retrying.') });
    } finally {
      setSavingBulkOverride(false);
    }
  }, [addToast, bulkOverrideReason, currentUser, rows, savingBulkOverride, selectedDoNotCallIds]);

  const openCustomerDetails = useCallback(async (row: DailyCallMasterCustomerRow, initialTab: DetailTabId = 'overview') => {
    setDetailInitialTab(initialTab);
    setDetailViewOnly(isBlockedDailyCallMasterRow(row) || Boolean(row.dataIntegrityException));
    setSelectedMasterRow(row);
    setSelectedCustomer(masterRowFallback(row));

    // Open from the row already in memory. Hydrate the richer customer profile
    // in the background so the detail view does not wait for the full directory.
    try {
      if (!fullCustomerRowsRef.current) {
        fullCustomerRowsRef.current = await fetchCustomersForDailyCall({});
      }
      const detailRow = fullCustomerRowsRef.current.find((customer) => customer.id === row.id);
      if (detailRow) setSelectedCustomer(current => current?.id === row.id ? detailRow : current);
    } catch {
      // Keep the master-list row usable when profile hydration is unavailable.
    }
  }, []);

  const linkedCustomer = initialContactId ? rows.find(row => row.id === initialContactId) : undefined;
  const linkedDetailKey = linkedCustomer ? JSON.stringify([linkedCustomer.id, initialActivityRef]) : undefined;
  const [dismissedLinkedDetail, setDismissedLinkedDetail] = useState<string>();
  useEffect(() => {
    setDismissedLinkedDetail(undefined);
  }, [linkedDetailKey]);
  const activeLinkedCustomer = linkedDetailKey !== dismissedLinkedDetail ? linkedCustomer : undefined;
  const linkedDetailCustomer = useMemo(() => activeLinkedCustomer && masterRowFallback(activeLinkedCustomer), [activeLinkedCustomer]);
  const detailMasterRow = activeLinkedCustomer || selectedMasterRow;
  const detailMasterRowId = detailMasterRow?.id;

  useEffect(() => {
    if (!detailMasterRowId) return;
    let isMounted = true;
    // Reload on each open so staff see the owner's latest script without a page refresh.
    fetchDailyCallScripts()
      .then((loaded) => { if (isMounted) setCallScripts(loaded); })
      .catch(() => { /* Scripts are supplementary; the customer detail still works without them. */ });
    fetchDailyCallQaPlaybook()
      .then((loaded) => { if (isMounted) setQaFolders(loaded); })
      .catch(() => { /* Same for the Q&A answers. */ });
    return () => { isMounted = false; };
  }, [detailMasterRowId]);

  const detailCallScript = useMemo(() => {
    const slot = detailMasterRow ? resolveDailyCallScriptSlot(detailMasterRow) : null;
    return slot ? callScripts[dailyCallScriptSlotKey(slot.listKey, slot.colorKey)] ?? null : null;
  }, [callScripts, detailMasterRow]);

  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const openDuplicateComparison = async (pending: PendingDuplicateProspect) => {
    const sequence = ++duplicateComparisonSequence.current;
    setSelectedDuplicateSubmission(pending);
    setDuplicateComparisonSubmitted(null);
    setDuplicateComparisonCustomers([]);
    setDuplicateComparisonError('');
    setLoadingDuplicateComparison(true);
    try {
      const [requests, masterList] = await Promise.all([
        fetchAllCustomerRequests(),
        fetchDailyCallMasterList({ fromDate, search: '', forceRefresh: true }),
      ]);
      if (sequence !== duplicateComparisonSequence.current) return;

      const request = requests.find((item: CustomerRequest) => item.id === pending.requestId && item.kind === 'duplicate_prospect');
      if (!request || !request.payload) throw new Error('The submitted customer details could not be loaded. Refresh the list and try again.');
      const submitted = mapApiCustomerToContact({ ...request.payload, id: request.contact_id, session_id: request.contact_id });
      const currentRequest = masterList.pendingDuplicateProspects.find(item => item.requestId === pending.requestId) || pending;
      setSelectedDuplicateSubmission(currentRequest);
      const candidateLoads = await Promise.allSettled(currentRequest.conflictingCustomers.map(candidate => fetchContactById(candidate.sessionId)));
      if (sequence !== duplicateComparisonSequence.current) return;
      // Keep profile results aligned with the match list even when one request fails.
      const candidates = candidateLoads.map(result => result.status === 'fulfilled' ? result.value : null);
      setDuplicateComparisonSubmitted(submitted);
      setDuplicateComparisonCustomers(candidates);
      if (currentRequest.conflictingCustomers.length === 0) {
        setDuplicateComparisonError('No matching customer records were returned. Refresh and review the duplicate submission again.');
      } else if (candidates.every(candidate => !candidate)) {
        setDuplicateComparisonError('The possible matches were found, but their full customer profiles could not be loaded.');
      } else if (candidates.some(candidate => !candidate)) {
        setDuplicateComparisonError('Some possible match profiles could not be loaded. Review the available comparisons and refresh before deciding about the missing profile.');
      }
    } catch (err) {
      if (sequence === duplicateComparisonSequence.current) {
        setDuplicateComparisonError(err instanceof Error ? err.message : 'Unable to load the customer comparison.');
      }
    } finally {
      if (sequence === duplicateComparisonSequence.current) setLoadingDuplicateComparison(false);
    }
  };

  useEffect(() => {
    let active = true;
    const refreshCustomer = (event: Event) => {
      const contactId = (event as CustomEvent<{ contactId: string }>).detail.contactId;
      fullCustomerRowsRef.current = null;
      void loadRows(false, true);
      if (selectedCustomer?.id === contactId) {
        void fetchCustomersForDailyCall({}).then(customers => {
          if (!active) return;
          fullCustomerRowsRef.current = customers;
          setSelectedCustomer(current => current?.id === contactId ? customers.find(row => row.id === contactId) || current : current);
        }).catch(() => setError('The request was saved, but customer details could not be refreshed.'));
      }
    };
    window.addEventListener(CUSTOMER_UPDATED_EVENT, refreshCustomer);
    return () => { active = false; window.removeEventListener(CUSTOMER_UPDATED_EVENT, refreshCustomer); };
  }, [loadRows, selectedCustomer?.id]);

  const reviewDuplicate = async (pending: PendingDuplicateProspect, decision: 'approved' | 'rejected'): Promise<boolean> => {
    if (reviewingDuplicateRef.current || !canUseMasterDailyCallActions(currentUser)) return false;
    reviewingDuplicateRef.current = true;
    setReviewingDuplicate(true);
    let succeeded = false;
    try {
      await reviewCustomerRequest(pending.contactId, pending.requestId, decision, '');
      succeeded = true;
      reviewedDuplicateIds.current.add(pending.requestId);
      setPendingDuplicateProspects(current => current.filter(row => row.requestId !== pending.requestId));
      addToast({ type: 'success', title: decision === 'approved' ? 'Approved' : 'Rejected', description: decision === 'approved' ? `${pending.company} has been added as a prospect.` : `${pending.company} duplicate request rejected.` });
    } catch (err) {
      const message = getUserFacingErrorMessage(err, 'Review failed');
      if (message) addToast({ type: 'error', title: 'Review failed', description: message });
    } finally {
      await loadRows(false, true);
      reviewingDuplicateRef.current = false;
      setReviewingDuplicate(false);
    }
    return succeeded;
  };

  const duplicateReviewUnavailable = !duplicateComparisonSubmitted
    || loadingDuplicateComparison
    || (Boolean(selectedDuplicateSubmission?.conflictingCustomers.length)
      && (duplicateComparisonCustomers.length !== selectedDuplicateSubmission?.conflictingCustomers.length
        || duplicateComparisonCustomers.some(customer => !customer)));

  const handleSubmitProspect = useCallback(async (data: Omit<Contact, 'id'>) => {
    const created = await createContact({
      ...data,
      status: CustomerStatus.PROSPECTIVE,
      verification: 'Unverified',
    });
    if (isPendingDuplicateProspectApproval(created)) {
      setShowAddProspectModal(false);
      addToast({ type: 'success', title: 'Duplicate prospect submitted', description: 'It is waiting for Master User approval.' });
      void loadRows(false, true);
      return created;
    }
    setShowAddProspectModal(false);
    // Do not keep the modal open while the analytics-heavy master list refreshes.
    // The background refresh updates the dashboard once it completes.
    void loadRows(false, true);
    return created;
  }, [loadRows]);

  const handleEditUnverifiedProspect = useCallback(async (row: DailyCallMasterCustomerRow) => {
    if (!canDirectlyEditUnverifiedProspect(currentUser, row)) return;
    setSelectedCustomer(null);
    setLoadingProspectEdit(true);
    try {
      const contact = await fetchContactById(row.id);
      if (!contact) throw new Error('Customer details could not be loaded.');
      const isUnverifiedProspect = String(contact.profileType || '').toLowerCase().includes('prospect')
        && !isVerifiedByWorkflow(contact)
        && (contact.status === CustomerStatus.PROSPECTIVE || String(contact.status).toLowerCase() === 'prospective');
      if (!isUnverifiedProspect) throw new Error('Only unverified prospective customers can be edited directly.');
      setEditingProspect(contact);
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to edit prospect', description: getUserFacingErrorMessage(error, 'Please refresh the list and try again.') });
    } finally {
      setLoadingProspectEdit(false);
    }
  }, [addToast, currentUser]);

  const handleSubmitProspectEdit = useCallback(async (data: Omit<Contact, 'id'>) => {
    if (!editingProspect) return;
    const isMaster = isMasterUserAccount(currentUser);
    const updates = isMaster
      ? data
      : Object.fromEntries(Object.entries(data).filter(([key]) =>
          !['salesman', 'assignedAgent', 'assignedAgentId', '__salesTeamId', 'team'].includes(key)
        )) as Omit<Contact, 'id'>;
    await updateContact(editingProspect.id, updates, currentUser?.id, { preserveExistingContactPersons: !isMaster });
    setEditingProspect(null);
    addToast({ type: 'success', title: 'Prospect updated', description: 'Customer information has been updated.' });
    void loadRows(false, true);
  }, [addToast, currentUser?.id, editingProspect, loadRows]);

  const handleVerifyExistingProspect = useCallback(async (row: DailyCallMasterCustomerRow) => {
    setLoadingCustomerId(row.id);
    try {
      await updateContact(row.id, { verification: 'Verified' }, currentUser?.id);
      setRows((prev) => prev.map((item) =>
        item.id === row.id ? { ...item, verification: 'Verified', verifiedInSystem: true } : item
      ));
      await loadRows(false, true);
      addToast({
        type: 'success',
        title: 'Prospect verified',
        description: `${row.shopName} moved to Verified Prospects.`,
      });
    } catch (error) {
      addToast({
        type: 'error',
        title: 'Unable to verify prospect',
        description: getUserFacingErrorMessage(error, 'Please refresh the list and try again.'),
      });
    } finally {
      setLoadingCustomerId(null);
    }
  }, [addToast, currentUser?.id, loadRows]);

  const handleConfirmDoNotContact = useCallback(async () => {
    const row = pendingDoNotContactRow;
    if (!row) return;
    if (pendingDoNotContactAction === 'override') {
      const reason = overrideReason.trim();
      if (!isMasterUserType(currentUser) || !reason) {
        addToast({ type: 'error', title: 'Reason required', description: 'Enter a reason before overriding the Priority List filter.' });
        return;
      }
      setLoadingCustomerId(row.id);
      try {
        await sendPriorityListOverrideSalesReportEntry(row.id, true, reason, currentUser);
        setRows((current) => current.map((item) => item.id === row.id
          ? { ...item, isOverridden: true, overrideReason: reason }
          : item));
        setActiveCategoryId('recovery');
        setVisibleLimit(INITIAL_VISIBLE_ROWS);
        invalidateDailyCallMasterListCache();
        setPendingDoNotContactRow(null);
        setOverrideReason('');
        await loadRows(false, true);
        addToast({ type: 'success', title: 'Moved to Recovery List', description: `${row.shopName} now has a Priority List override.` });
      } catch (error) {
        addToast({ type: 'error', title: 'Unable to override Priority List filtering', description: getUserFacingErrorMessage(error, 'Please try again.') });
      } finally {
        setLoadingCustomerId(null);
      }
      return;
    }
    const reason = doNotContactReasonOption === 'Other'
      ? doNotContactCustomReason.trim()
      : doNotContactReasonOption.trim();
    if (!reason) {
      addToast({
        type: 'error',
        title: 'Reason required',
        description: 'Enter a reason before marking the customer as Do Not Contact.',
      });
      return;
    }
    const shouldRejectProspect = isProspectRow(row) && !isVerifiedByWorkflow(row);
    const updates = {
      status: CustomerStatus.BLACKLISTED,
      debtType: 'Bad' as const,
      ...(shouldRejectProspect ? { verification: 'Rejected' } : {}),
    };

    setLoadingCustomerId(row.id);
    try {
      // Changing a customer status is a protected action. Staff may edit the
      // allowed prospect details directly, but blacklist/rejection must go
      // through the approval workflow enforced by the API.
      if (!isMasterUserAccount(currentUser)) {
        await requestCustomerUpdate(row.id, { ...updates, comment: reason });
        try {
          await sendDoNotContactSalesReportEntry(row.id, reason, currentUser, true);
        } catch {
          addToast({
            type: 'warning',
            title: 'Request submitted; report entry missing',
            description: 'The Do Not Contact request was submitted, but its reason could not be added to Call Report.',
          });
        }
        addToast({
          type: 'success',
          title: 'Change request submitted',
          description: 'The Do Not Contact change is waiting for Master User approval.',
        });
        setDoNotContactReasonOption('');
        setDoNotContactCustomReason('');
        setPendingDoNotContactRow(null);
        return;
      }
      await updateContact(row.id, updates, currentUser?.id);
      await createCustomerLogForDailyCall({
        contact_id: row.id,
        entry_type: 'Status',
        topic: 'Status',
        status: 'Do Not Contact',
        note: reason,
      });
      try {
        await sendDoNotContactSalesReportEntry(row.id, reason, currentUser, false, true);
      } catch {
        addToast({
          type: 'warning',
          title: 'Customer updated; report entry missing',
          description: 'The customer was marked Do Not Contact, but the reason could not be added to Call Report.',
        });
      }
      setRows((prev) => prev.map((item) =>
        item.id === row.id
          ? {
              ...item,
              customerStatus: DO_NOT_CONTACT_CUSTOMER_STATUS,
              debtType: 'Bad',
              ...(shouldRejectProspect ? { verification: 'Rejected' } : {}),
            }
          : item
      ));
      await loadRows(false, true);
      setDoNotContactReasonOption('');
      setDoNotContactCustomReason('');
      setPendingDoNotContactRow(null);
    } catch {
      addToast({
        type: 'error',
        title: 'Unable to update customer',
        description: 'Please try again or update Status from Customer Database.',
      });
    } finally {
      setLoadingCustomerId(null);
    }
  }, [addToast, currentUser, doNotContactCustomReason, doNotContactReasonOption, loadRows, overrideReason, pendingDoNotContactAction, pendingDoNotContactRow]);

  const handleRemovePriorityListOverride = useCallback(async (row: DailyCallMasterCustomerRow) => {
    if (!isMasterUserType(currentUser) || !row.isOverridden || loadingCustomerId) return;
    setLoadingCustomerId(row.id);
    try {
      await sendPriorityListOverrideSalesReportEntry(row.id, false, '', currentUser);
      setRows((current) => current.map((item) => item.id === row.id
        ? { ...item, isOverridden: false, overrideReason: '' }
        : item));
      invalidateDailyCallMasterListCache();
      await loadRows(false, true);
      addToast({ type: 'success', title: 'Override removed', description: `${row.shopName} will follow the normal list filtering again.` });
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to remove override', description: getUserFacingErrorMessage(error, 'Please try again.') });
    } finally {
      setLoadingCustomerId(null);
    }
  }, [addToast, currentUser, loadRows, loadingCustomerId]);

  const handleConfirmRemoveBlacklist = useCallback(async () => {
    const row = pendingRemoveBlacklistRow;
    if (!row || loadingCustomerId) return;
    // Reverse what blacklisting changed: Bad debt back to Good, and rejected or
    // blocked prospects back to their prospect status. Regular customers only
    // get their debt type restored so their profile type is not overwritten.
    const updates: Partial<Contact> = isProspectRow(row)
      ? { status: isVerifiedByWorkflow(row) ? CustomerStatus.VERIFIED_PROSPECT : CustomerStatus.PROSPECTIVE, debtType: 'Good' }
      : { debtType: 'Good', ...(Number(row.customerStatus) === DO_NOT_CONTACT_CUSTOMER_STATUS ? { status: CustomerStatus.ACTIVE } : {}) };
    const note = `Removed from ${DO_NOT_CONTACT_LABEL}`;

    setLoadingCustomerId(row.id);
    try {
      if (!isMasterUserAccount(currentUser)) {
        await requestCustomerUpdate(row.id, { ...updates, comment: note });
        addToast({ type: 'success', title: 'Change request submitted', description: `Removing ${row.shopName} from ${DO_NOT_CONTACT_LABEL} is waiting for Master User approval.` });
        setPendingRemoveBlacklistRow(null);
        return;
      }
      await updateContact(row.id, updates, currentUser?.id);
      try {
        await createCustomerLogForDailyCall({ contact_id: row.id, entry_type: 'Status', topic: 'Status', status: 'Blacklist Removed', note });
        await sendSalesReportMessage({
          contactId: row.id,
          body: note,
          senderName: currentUser?.full_name || currentUser?.email || 'Staff',
        });
      } catch {
        addToast({ type: 'warning', title: 'Customer updated; history entry missing', description: 'The blacklist was removed, but the change could not be added to Call Report.' });
      }
      setRows((prev) => prev.map((item) => item.id === row.id
        ? {
            ...item,
            debtType: 'Good',
            ...(updates.status ? { customerStatus: isProspectRow(row) ? 3 : 1 } : {}),
            ...(isProspectRow(row) && !isVerifiedByWorkflow(row) ? { verification: 'Unverified' } : {}),
          }
        : item));
      invalidateDailyCallMasterListCache();
      setPendingRemoveBlacklistRow(null);
      addToast({ type: 'success', title: 'Blacklist removed', description: `${row.shopName} can be contacted again.` });
      await loadRows(false, true);
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to remove blacklist', description: getUserFacingErrorMessage(error, 'Please try again.') });
    } finally {
      setLoadingCustomerId(null);
    }
  }, [addToast, currentUser, loadRows, loadingCustomerId, pendingRemoveBlacklistRow]);

  useEffect(() => {
    if (!pendingRemoveBlacklistRow) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loadingCustomerId) setPendingRemoveBlacklistRow(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loadingCustomerId, pendingRemoveBlacklistRow]);

  useEffect(() => {
    // Sales totals must not be rendered from an in-memory list from a
    // previous visit. Fetch the latest posted documents when this dashboard opens.
    loadRows(true, true);
  }, [loadRows]);

  useEffect(() => {
    void getVipTierConfig().then(setVipConfig);
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingSalesAgents(true);
    void fetchSalesAgents()
      .then((agents) => {
        if (active) setSalesAgents(agents);
      })
      .catch(() => {
        if (active) {
          addToast({
            type: 'error',
            title: 'Unable to load sales agents',
            description: 'Agent assignment dropdown may be unavailable until you refresh.',
          });
        }
      })
      .finally(() => {
        if (active) setLoadingSalesAgents(false);
      });

    return () => {
      active = false;
    };
  }, [addToast]);

  useEffect(() => {
    let active = true;
    setLoadingTeams(true);
    void fetchTeams()
      .then((response) => {
        if (active) setTeams(response.items || []);
      })
      .catch(() => {
        if (active) addToast({ type: 'error', title: 'Unable to load teams', description: 'Team assignment may be unavailable until you refresh.' });
      })
      .finally(() => {
        if (active) setLoadingTeams(false);
      });
    return () => { active = false; };
  }, [addToast]);

  const handleAssignAgent = useCallback(async (customerId: string, agent: UserProfile | null) => {
    if (!isMasterUserAccount(currentUser)) {
      addToast({
        type: 'error',
        title: 'Assignment restricted',
        description: 'Only the Master User can assign a sales agent.',
      });
      return;
    }
    const previousRows = rowsRef.current;
    const assignedTo = agent?.full_name?.trim() || 'Unassigned';
    const assignedAgentId = agent?.id || '';
    const assignedDate = agent ? formatAssignmentDateLabel() : undefined;

    setAssigningCustomerId(customerId);
    setRows((prev) =>
      prev.map((row) =>
        row.id === customerId
          ? {
              ...row,
              assignedTo,
              assignedAgentId,
              assignedDate,
            }
          : row
      )
    );

    if (fullCustomerRowsRef.current) {
      fullCustomerRowsRef.current = fullCustomerRowsRef.current.map((row) =>
        row.id === customerId ? { ...row, assignedTo, assignedDate } : row
      );
    }

    try {
      await updateContact(
        customerId,
        {
          __salesPersonId: assignedAgentId,
          salesman: assignedTo === 'Unassigned' ? '' : assignedTo,
          assignedAgent: assignedTo === 'Unassigned' ? '' : assignedTo,
        },
        currentUser?.id
      );
      addToast({
        type: 'success',
        title: agent ? 'Agent assigned' : 'Agent cleared',
        description: agent
          ? `${assignedTo} is now assigned to this customer.`
          : 'This customer is now unassigned.',
      });
    } catch (error) {
      setRows(previousRows);
      addToast({
        type: 'error',
        title: 'Unable to update agent',
        description: getUserFacingErrorMessage(error, 'Please try again.') || 'Please try again.',
      });
    } finally {
      setAssigningCustomerId(null);
    }
  }, [addToast, currentUser]);

  const getCurrentVip = (row: DailyCallMasterCustomerRow) => {
    return resolveVipDiscountLevel(row.lastMonthSales || 0, vipConfig);
  };

  const getNextVip = (row: DailyCallMasterCustomerRow) => {
    const current = resolveVipDiscountLevel(getCurrentMonthVipSpend(row), vipConfig);
    return current === 'regular' ? 'silver' : current === 'silver' ? 'gold' : 'top';
  };

  const filteredRows = useMemo(() => rows.filter((row) => {
    if (!matchesDailyCallMasterSearch(row, search)) return false;
    if (currentVipFilter !== 'all' && getCurrentVip(row) !== currentVipFilter) return false;
    if (nextVipFilter !== 'all' && getNextVip(row) !== nextVipFilter) return false;
    if (lastPurchaseFilter === 'none' && row.purchaseAgeGroup !== 'no_purchase') return false;
    if (lastPurchaseFilter === '7' && (row.daysSinceLastPurchase < 0 || row.daysSinceLastPurchase > 7)) return false;
    if (lastPurchaseFilter === '30' && (row.daysSinceLastPurchase < 8 || row.daysSinceLastPurchase > 30)) return false;
    if (lastPurchaseFilter === 'older' && row.daysSinceLastPurchase <= 30) return false;
    if (colorFilter !== 'all' && purchaseHighlight(row).color !== colorFilter) return false;
    return true;
  }), [colorFilter, currentVipFilter, lastPurchaseFilter, nextVipFilter, rows, search, vipConfig]);

  const categoryData = useMemo(() => categories.map((category) => {
    const categoryRows = filteredRows.filter(category.matches);
    const currentSales = sumBy(categoryRows, 'currentMonthSales');
    const potentialSales = category.id === 'verified'
      ? categoryRows.length * VERIFIED_PROSPECT_POTENTIAL
      : category.id === 'unverified'
        ? 0
        : category.id === 'priority' || category.id === 'recovery' || category.id === 'blocked'
          ? sumBy(categoryRows, 'averageMonthlySales')
          : 0;
    // Card counts use this month's VIP spend, the same basis as the Next VIP filter.
    const vipRows = categoryRows.filter((row) => {
      const tier = resolveVipDiscountLevel(getCurrentMonthVipSpend(row), vipConfig);
      return tier === 'silver' || tier === 'gold';
    });
    return {
      ...category,
      rows: categoryRows,
      currentSales,
      potentialSales,
      vipSilverRows: vipRows.filter((row) => resolveVipDiscountLevel(getCurrentMonthVipSpend(row), vipConfig) === 'silver'),
      vipGoldRows: vipRows.filter((row) => resolveVipDiscountLevel(getCurrentMonthVipSpend(row), vipConfig) === 'gold'),
    };
  }), [filteredRows, vipConfig]);
  const summaryCategoryData = categoryData.filter((category) => category.id !== 'all');
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const daysSinceMonday = (now.getDay() + 6) % 7;
  const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday).getTime();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const unverifiedRows = categoryData.find((category) => category.id === 'unverified')?.rows || [];
  const unverifiedCreatedCounts = {
    today: unverifiedRows.filter((row) => row.createdAt && new Date(row.createdAt).getTime() >= startOfToday).length,
    week: unverifiedRows.filter((row) => row.createdAt && new Date(row.createdAt).getTime() >= startOfWeek).length,
    month: unverifiedRows.filter((row) => row.createdAt && new Date(row.createdAt).getTime() >= startOfMonth).length,
  };
  const totalPotentialSales = summaryCategoryData
    .filter((category) => category.id === 'priority' || category.id === 'recovery' || category.id === 'verified')
    .reduce((sum, category) => sum + category.potentialSales, 0);

  const amountToNextVip = (row: DailyCallMasterCustomerRow) => {
    const vipSpend = row.currentMonthVipSpend ?? row.currentMonthSales ?? 0;
    const current = resolveVipDiscountLevel(vipSpend, vipConfig);
    if (current === 'gold') return 0;
    const threshold = current === 'silver'
      ? vipConfig.unlimited_discount_threshold
      : vipConfig.one_time_discount_threshold;
    return Math.max(0, threshold - vipSpend);
  };

  const selectedCategory = categoryData.find((category) => category.id === activeCategoryId) || categoryData[0];
  const hasActiveSearch = Object.values(search).some((value) => value.trim().length > 0);
  const allCategory = categoryData.find((category) => category.id === 'all');
  const unreadReportRows = useMemo(() => (allCategory?.rows || [])
    .filter((row) => (unreadReportsByContact[row.id] || 0) > 0)
    .sort((left, right) => String(right.latestSalesReportAt || '').localeCompare(String(left.latestSalesReportAt || ''))), [allCategory, unreadReportsByContact]);
  const unreadReportCustomerCount = unreadReportRows.length;
  const unreadIncidentCount = (row: DailyCallMasterCustomerRow, period: IncidentReportUnreadPeriod = incidentPeriod) => {
    const counts = unreadIncidentsByContact[row.id];
    if (!counts) return 0;
    return period === 'all' ? counts.total : counts[period];
  };
  const unreadIncidentTotals = useMemo(() => {
    const totals: Record<IncidentReportUnreadPeriod, number> = { today: 0, week: 0, month: 0, all: 0 };
    (allCategory?.rows || []).forEach((row) => {
      const counts = unreadIncidentsByContact[row.id];
      if (!counts) return;
      totals.today += counts.today;
      totals.week += counts.week;
      totals.month += counts.month;
      totals.all += counts.total;
    });
    return totals;
  }, [allCategory, unreadIncidentsByContact]);
  const unreadIncidentRows = useMemo(() => (allCategory?.rows || [])
    .filter((row) => {
      const counts = unreadIncidentsByContact[row.id];
      return Boolean(counts) && (incidentPeriod === 'all' ? counts.total : counts[incidentPeriod]) > 0;
    })
    .sort((left, right) => String(unreadIncidentsByContact[right.id]?.latestAt || '').localeCompare(String(unreadIncidentsByContact[left.id]?.latestAt || ''))), [allCategory, incidentPeriod, unreadIncidentsByContact]);
  const activeCategory = showUnreadIncidentsOnly && allCategory
    ? { ...allCategory, label: 'Unread Incident Reports', note: `${INCIDENT_PERIOD_LABELS[incidentPeriod]}, newest first`, state: 'Unread', rows: unreadIncidentRows }
    : showUnreadReportsOnly && allCategory
    ? { ...allCategory, label: 'Unread Call Reports', note: 'Newest first', state: 'Unread', rows: unreadReportRows }
    : hasActiveSearch && isMasterUserAccount(currentUser)
      ? allCategory || selectedCategory
      : selectedCategory;
  const actionableCategoryRows = activeCategory.rows.filter((row) => !row.dataIntegrityException);
  const showsDuplicateSubmissions = DUPLICATE_SUBMISSION_CATEGORIES.has(activeCategory.id);
  // Unverified shows every submission; Priority and Recovery show the ones
  // that look like a customer already in that list.
  const categoryDuplicateSubmissions = activeCategory.id === 'unverified'
    ? pendingDuplicateProspects
    : showsDuplicateSubmissions
      ? (() => {
        const ids = new Set(activeCategory.rows.map((row) => String(row.id)));
        return pendingDuplicateProspects.filter((pending) => pending.conflictingCustomers.some((customer) => ids.has(customer.sessionId)));
      })()
      : [];
  const showingUnverifiedSubmissions = showsDuplicateSubmissions && unverifiedListTab === 'submissions';
  const visibleRows = showingUnverifiedSubmissions ? [] : activeCategory.rows.slice(0, visibleLimit);
  const hasMoreRows = !showingUnverifiedSubmissions && visibleRows.length < activeCategory.rows.length;
  const isUnverifiedCustomerList = activeCategory.id === 'unverified' && !showingUnverifiedSubmissions;
  // Duplicate submissions are rendered in their separate tab and never enter
  // the customer selection scope.
  const showMasterActions = canUseMasterDailyCallActions(currentUser);
  const selectableDoNotCallRows = showMasterActions && !showingUnverifiedSubmissions
    ? activeCategory.rows.filter((row) => !row.dataIntegrityException && !isBlockedDailyCallMasterRow(row))
    : [];
  const selectedMasterRows = rows.filter((row) => selectedDoNotCallIds.has(row.id) || selectedUnverifiedIds.has(row.id));
  const selectedDoNotCallRows = rows.filter((row) => selectedDoNotCallIds.has(row.id) && !row.dataIntegrityException);
  const selectedVerifiableRows = isUnverifiedCustomerList
    ? rows.filter((row) => selectedUnverifiedIds.has(row.id) && isProspectRow(row) && !isVerifiedByWorkflow(row))
    : [];
  const allSelectableDoNotCallRowsSelected = selectableDoNotCallRows.length > 0
    && selectableDoNotCallRows.every((row) => selectedDoNotCallIds.has(row.id));
  // Keep the master-user access and either supported customer database page grant,
  // but do not treat missing action metadata as permission.
  const customerActionPages = (currentUser?.action_permissions as {
    pages?: Record<string, { can_edit?: boolean }>;
  } | undefined)?.pages;
  const canEditCustomerDatabase = showMasterActions || Boolean(currentUser?.action_permissions)
    && (hasActionPermission(currentUser, 'can_edit', 'Customer Data')
      || hasActionPermission(currentUser, 'can_edit', 'Customer Database')
      || customerActionPages?.['Customer Data']?.can_edit === true
      || customerActionPages?.['Customer Database']?.can_edit === true);

  const handleToggleAllDoNotCall = useCallback(() => {
    const allSelected = selectableDoNotCallRows.length > 0
      && selectableDoNotCallRows.every((row) => selectedDoNotCallIds.has(row.id));
    startTransition(() => {
      setSelectedDoNotCallIds((current) => {
        const next = new Set(current);
        for (const row of selectableDoNotCallRows) {
          if (allSelected) next.delete(row.id);
          else next.add(row.id);
        }
        return next;
      });
      setSelectedUnverifiedIds((current) => {
        const next = new Set(current);
        for (const row of selectableDoNotCallRows) {
          if (allSelected) next.delete(row.id);
          else if (isProspectRow(row) && String(row.verification || '').trim().toLowerCase() !== 'verified') next.add(row.id);
        }
        return next;
      });
    });
  }, [selectableDoNotCallRows, selectedDoNotCallIds]);

  const handleToggleMasterSelection = useCallback((row: DailyCallMasterCustomerRow) => {
    const isSelected = selectedDoNotCallIds.has(row.id) || selectedUnverifiedIds.has(row.id);
    setSelectedDoNotCallIds((current) => {
      const next = new Set(current);
      if (isSelected || row.dataIntegrityException) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
    setSelectedUnverifiedIds((current) => {
      const next = new Set(current);
      if (isSelected) next.delete(row.id);
      else if (isProspectRow(row) && String(row.verification || '').trim().toLowerCase() !== 'verified') next.add(row.id);
      return next;
    });
  }, [selectedDoNotCallIds, selectedUnverifiedIds]);

  const closeBatchDoNotContactModal = useCallback(() => {
    if (savingBatchDoNotContact) return;
    const historyState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    if (batchDoNotContactOwnsHistoryEntry.current && historyState[DAILY_CALL_BATCH_DNC_HISTORY_KEY] === true) {
      window.history.back();
      return;
    }
    batchDoNotContactOwnsHistoryEntry.current = false;
    setShowBatchDoNotContactModal(false);
    setBatchDoNotContactReasonOption('');
    setBatchDoNotContactCustomReason('');
  }, [savingBatchDoNotContact]);

  useEffect(() => {
    if (!showBatchDoNotContactModal) return;
    const currentState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    if (currentState[DAILY_CALL_BATCH_DNC_HISTORY_KEY] !== true) {
      window.history.pushState({ ...currentState, [DAILY_CALL_BATCH_DNC_HISTORY_KEY]: true }, '');
      batchDoNotContactOwnsHistoryEntry.current = true;
    }
  }, [showBatchDoNotContactModal]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state && typeof event.state === 'object'
        ? event.state as Record<string, unknown>
        : {};
      const shouldShowModal = state[DAILY_CALL_BATCH_DNC_HISTORY_KEY] === true;
      batchDoNotContactOwnsHistoryEntry.current = shouldShowModal;
      setShowBatchDoNotContactModal(shouldShowModal);
      if (!shouldShowModal) {
        setBatchDoNotContactReasonOption('');
        setBatchDoNotContactCustomReason('');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!showBatchDoNotContactModal) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeBatchDoNotContactModal();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [closeBatchDoNotContactModal, showBatchDoNotContactModal]);

  const handleConfirmBulkVerify = useCallback(async () => {
    const rowsToVerify = selectedVerifiableRows;
    if (rowsToVerify.length === 0 || savingBulkVerify) return;
    setSavingBulkVerify(true);
    const results: PromiseSettledResult<void>[] = [];
    for (let start = 0; start < rowsToVerify.length; start += 10) {
      const batch = rowsToVerify.slice(start, start + 10);
      results.push(...await Promise.allSettled(batch.map(async (row) => {
        await updateContact(row.id, { verification: 'Verified' }, currentUser?.id);
      })));
    }
    const verifiedIds = new Set(rowsToVerify.filter((_, index) => results[index].status === 'fulfilled').map((row) => row.id));
    const failedIds = rowsToVerify.filter((row) => !verifiedIds.has(row.id)).map((row) => row.id);
    setRows((prev) => prev.map((item) =>
      verifiedIds.has(item.id) ? { ...item, verification: 'Verified', verifiedInSystem: true } : item
    ));
    setSelectedUnverifiedIds(new Set(failedIds));
    setSelectedDoNotCallIds(new Set(failedIds));
    setSavingBulkVerify(false);
    setShowBulkVerifyModal(false);
    await loadRows(false, true);
    if (failedIds.length === 0) {
      addToast({
        type: 'success',
        title: 'Prospects verified',
        description: `${verifiedIds.size} prospect${verifiedIds.size === 1 ? '' : 's'} moved to Verified Prospects.`,
      });
    } else {
      addToast({
        type: 'error',
        title: verifiedIds.size ? 'Some prospects were not verified' : 'Unable to verify prospects',
        description: `${verifiedIds.size} verified, ${failedIds.length} failed. The failed prospects are still selected; please try again.`,
      });
    }
  }, [addToast, currentUser?.id, loadRows, savingBulkVerify, selectedVerifiableRows]);

  const handleConfirmBatchBlacklist = useCallback(async () => {
    const rowsToBlacklist = selectedMasterRows;
    const selectedIds = rowsToBlacklist.map((row) => row.id);
    const reason = batchDoNotContactReasonOption === 'Other'
      ? batchDoNotContactCustomReason.trim()
      : batchDoNotContactReasonOption.trim();
    if (selectedIds.length === 0 || !reason || savingBatchDoNotContact) return;

    setSavingBatchDoNotContact(true);
    const salesReportEntryFailures: string[] = [];
    const results: PromiseSettledResult<void>[] = [];
    for (let start = 0; start < rowsToBlacklist.length; start += 10) {
      const batch = rowsToBlacklist.slice(start, start + 10);
      results.push(...await Promise.allSettled(batch.map(async (row) => {
        const shouldRejectProspect = isProspectRow(row) && !isVerifiedByWorkflow(row);
        const updates = {
          status: CustomerStatus.BLACKLISTED,
          debtType: 'Bad' as const,
          ...(shouldRejectProspect ? { verification: 'Rejected' } : {}),
        };
        // Protected status changes continue through the existing approval path
        // for staff; Master Users can apply the update directly.
        if (!isMasterUserAccount(currentUser)) {
          await requestCustomerUpdate(row.id, { ...updates, comment: reason });
          try {
            await sendDoNotContactSalesReportEntry(row.id, reason, currentUser, true);
          } catch {
            salesReportEntryFailures.push(row.shopName);
          }
          return;
        }
        await updateContact(row.id, updates, currentUser?.id);
        await createCustomerLogForDailyCall({
          contact_id: row.id,
          entry_type: 'Status',
          topic: 'Status',
          status: 'Do Not Contact',
          note: reason,
        });
        try {
          await sendDoNotContactSalesReportEntry(row.id, reason, currentUser, false, true);
        } catch {
          salesReportEntryFailures.push(row.shopName);
        }
      })));
    }
    const succeededIds = selectedIds.filter((_, index) => results[index].status === 'fulfilled');
    const failedRows = rowsToBlacklist.filter((_, index) => results[index].status === 'rejected');
    setSelectedUnverifiedIds(new Set(failedRows
      .filter((row) => isProspectRow(row) && !isVerifiedByWorkflow(row))
      .map((row) => row.id)));
    setSelectedDoNotCallIds(new Set(failedRows.filter((row) => !row.dataIntegrityException).map((row) => row.id)));
    setSavingBatchDoNotContact(false);
    setBatchDoNotContactReasonOption('');
    setBatchDoNotContactCustomReason('');
    const historyState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    if (batchDoNotContactOwnsHistoryEntry.current && historyState[DAILY_CALL_BATCH_DNC_HISTORY_KEY] === true) {
      const completedState = { ...historyState };
      delete completedState[DAILY_CALL_BATCH_DNC_HISTORY_KEY];
      window.history.replaceState(completedState, '');
      batchDoNotContactOwnsHistoryEntry.current = false;
      window.history.back();
    } else {
      batchDoNotContactOwnsHistoryEntry.current = false;
      setShowBatchDoNotContactModal(false);
    }
    await loadRows(false, true);
    if (failedRows.length === 0) {
      addToast(isMasterUserAccount(currentUser)
        ? {
            type: 'success',
            title: 'Customers moved to Blacklisted/Rejected',
            description: `${succeededIds.length} customer${succeededIds.length === 1 ? '' : 's'} updated successfully.`,
          }
        : {
            type: 'success',
            title: 'Change requests submitted',
            description: `${succeededIds.length} customer change request${succeededIds.length === 1 ? '' : 's'} are waiting for Master User approval.`,
          });
    } else {
      addToast({
        type: succeededIds.length > 0 ? 'warning' : 'error',
        title: succeededIds.length > 0 ? 'Some customers were not updated' : 'Unable to update selected customers',
        description: `${succeededIds.length} succeeded; ${failedRows.length} failed. Failed customers remain selected so you can retry.`,
        durationMs: 7000,
      });
    }
    if (salesReportEntryFailures.length > 0) {
      addToast({
        type: 'warning',
        title: 'Some Call Report entries were not added',
        description: `Do Not Contact was processed, but the reason could not be added for: ${salesReportEntryFailures.join(', ')}.`,
        durationMs: 7000,
      });
    }
  }, [addToast, batchDoNotContactCustomReason, batchDoNotContactReasonOption, currentUser, loadRows, savingBatchDoNotContact, selectedMasterRows]);

  const handleAssignTeamToCategory = useCallback(async () => {
    if (!selectedAssignmentTeamId || actionableCategoryRows.length === 0) return;
    const team = teams.find((item) => String(item.id) === selectedAssignmentTeamId);
    if (!team) return;
    const ids = actionableCategoryRows.map((row) => row.id);
    const previousRows = rowsRef.current;
    setRows((prev) => prev.map((row) => ids.includes(row.id)
      ? { ...row, assignedTeamId: selectedAssignmentTeamId, assignedTeam: team.name }
      : row));
    setAssigningCustomerId('__team__');
    try {
      await bulkUpdateContacts(ids, { __salesTeamId: selectedAssignmentTeamId } as any);
      if (fullCustomerRowsRef.current) {
        fullCustomerRowsRef.current = fullCustomerRowsRef.current.map((row) => ids.includes(row.id)
          ? { ...row, assignedTeam: team.name }
          : row);
      }
      addToast({ type: 'success', title: 'Team assigned', description: `${team.name} is now assigned to ${activeCategory.label}.` });
      setSelectedAssignmentTeamId('');
      await loadRows(false, true);
    } catch {
      setRows(previousRows);
      addToast({ type: 'error', title: 'Unable to assign team', description: 'Please try again.' });
    } finally {
      setAssigningCustomerId(null);
    }
  }, [actionableCategoryRows, activeCategory, addToast, loadRows, selectedAssignmentTeamId, teams]);

  const handleAssignAgentToCategory = useCallback(async () => {
    if (!selectedAssignmentAgentId || actionableCategoryRows.length === 0) return;
    const shouldClearAssignment = selectedAssignmentAgentId === '__unassigned__';
    const agent = shouldClearAssignment
      ? null
      : salesAgents.find((item) => String(item.id) === selectedAssignmentAgentId);
    if (!agent && !shouldClearAssignment) return;

    const ids = actionableCategoryRows.map((row) => row.id);
    const previousRows = rowsRef.current;
    const assignedTo = agent?.full_name?.trim() || 'Unassigned';
    const assignedAgentId = agent?.id || '';
    const assignedDate = agent ? formatAssignmentDateLabel() : undefined;
    setRows((prev) => prev.map((row) => ids.includes(row.id)
      ? { ...row, assignedTo, assignedAgentId, assignedDate }
      : row));
    setAssigningCustomerId('__agent__');

    try {
      await bulkUpdateContacts(ids, {
        __salesPersonId: assignedAgentId,
        salesman: assignedTo === 'Unassigned' ? '' : assignedTo,
        assignedAgent: assignedTo === 'Unassigned' ? '' : assignedTo,
      } as any);
      if (fullCustomerRowsRef.current) {
        fullCustomerRowsRef.current = fullCustomerRowsRef.current.map((row) => ids.includes(row.id)
          ? { ...row, assignedTo, assignedDate }
          : row);
      }
      addToast({
        type: 'success',
        title: agent ? 'Agent assigned' : 'Agent assignment cleared',
        description: agent
          ? `${agent.full_name} is now assigned to ${activeCategory.label}.`
          : `Agent assignment cleared for ${activeCategory.label}.`,
      });
      setSelectedAssignmentAgentId('');
      await loadRows(false, true);
    } catch {
      setRows(previousRows);
      addToast({ type: 'error', title: 'Unable to assign agent', description: 'Please try again.' });
    } finally {
      setAssigningCustomerId(null);
    }
  }, [actionableCategoryRows, activeCategory, addToast, loadRows, salesAgents, selectedAssignmentAgentId]);

  useEffect(() => {
    if (previousFilterResetKey.current === filterResetKey) return;
    previousFilterResetKey.current = filterResetKey;
    setVisibleLimit(INITIAL_VISIBLE_ROWS);
    setSelectedUnverifiedIds(new Set());
    setSelectedDoNotCallIds(new Set());
  }, [filterResetKey]);

  useEffect(() => {
    if (loading || !initialHistorySnapshot) return;
    const frame = window.requestAnimationFrame(() => {
      if (masterListScrollRef.current) {
        masterListScrollRef.current.scrollTop = initialHistorySnapshot.masterListScrollTop || 0;
      }
      if (tableScrollRef.current) {
        tableScrollRef.current.scrollTop = initialHistorySnapshot.tableScrollTop || 0;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialHistorySnapshot, loading]);

  const loadMoreRows = useCallback(() => {
    setVisibleLimit((currentLimit) => Math.min(activeCategory.rows.length, currentLimit + VISIBLE_ROWS_STEP));
  }, [activeCategory.rows.length]);

  const loadMoreOnScrollEnd = useCallback((container: HTMLElement) => {
    if (hasMoreRows && container.scrollTop + container.clientHeight >= container.scrollHeight - 160) {
      loadMoreRows();
    }
  }, [hasMoreRows, loadMoreRows]);

  const handleTableScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    loadMoreOnScrollEnd(event.currentTarget);
  }, [loadMoreOnScrollEnd]);

  const handleMasterListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    loadMoreOnScrollEnd(event.currentTarget);
  }, [loadMoreOnScrollEnd]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading master list...
        </div>
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={masterListScrollRef}
      className="h-full min-h-0 overflow-auto"
      data-testid="master-list-scroll-region"
      onScroll={handleMasterListScroll}
    >
    <div
      ref={dashboardRef}
      tabIndex={-1}
      className="w-full min-w-0 space-y-3 bg-white text-[#0f1f46] outline-none"
      data-testid="master-list-dashboard"
    >
      <AddContactModal
        isOpen={showAddProspectModal}
        onClose={() => setShowAddProspectModal(false)}
        onSubmit={handleSubmitProspect}
        mode="create"
        defaultVerification="Unverified"
        title="Add Prospect"
        submitLabel="Save Prospect"
      />
      <header className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Management & Agent View</p>
          <h2 className="mt-1 flex items-center gap-2 text-2xl font-bold">
            <ClipboardList className="h-6 w-6 text-blue-700" /> Daily Call Monitoring Dashboard
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setShowAddProspectModal(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700"
        >
          <UserRoundCheck className="h-4 w-4" /> Add Prospect
        </button>
      </header>

      <section className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-4" aria-label="Monitoring filters">
        <label className="text-xs font-bold text-slate-600">Current VIP Status
          <select value={currentVipFilter} onChange={(event) => setCurrentVipFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
            <option value="all">All current VIP levels</option><option value="regular">Regular</option><option value="silver">VIP Silver</option><option value="gold">VIP Gold</option>
          </select>
        </label>
        <label className="text-xs font-bold text-slate-600">Next VIP Status
          <select value={nextVipFilter} onChange={(event) => setNextVipFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
            <option value="all">All next VIP levels</option><option value="silver">Next: VIP Silver</option><option value="gold">Next: VIP Gold</option><option value="top">Highest tier reached</option>
          </select>
        </label>
        <label className="text-xs font-bold text-slate-600">Last Purchase
          <select value={lastPurchaseFilter} onChange={(event) => setLastPurchaseFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
            <option value="all">Any date</option><option value="7">Within 7 days</option><option value="30">8–30 days ago</option><option value="older">More than 30 days</option><option value="none">No purchase yet</option>
          </select>
        </label>
        <label className="text-xs font-bold text-slate-600">Color status
          <select value={colorFilter} onChange={(event) => setColorFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
            <option value="all">All color statuses</option>
            <option value="green">Green — bought this month</option>
            <option value="yellow">Yellow — 1 month no purchase</option>
            <option value="purple">Purple — 2 months no purchase</option>
            <option value="white">White — 3+ months / no purchase</option>
            <option value="red">Red — blacklisted/rejected -do not contact</option>
          </select>
        </label>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs text-slate-600">
        <p data-testid="potential-sales-formula">
          Total Potential Sales = Priority monthly sales potential + Recovery monthly sales potential + Verified prospect monthly sales potential.
        </p>
        <p className="font-bold text-blue-900" data-testid="total-potential-sales">
          Total Potential Sales: {compactPeso.format(totalPotentialSales)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 px-1 text-xs font-semibold text-slate-600" aria-label="Automatic purchase highlight legend">
        <span><i className="mr-1 inline-block h-3 w-3 rounded bg-green-500 align-middle" />Bought this month</span>
        <span><i className="mr-1 inline-block h-3 w-3 rounded bg-yellow-400 align-middle" />1 month no purchase</span>
        <span><i className="mr-1 inline-block h-3 w-3 rounded bg-purple-500 align-middle" />2 months no purchase</span>
        <span><i className="mr-1 inline-block h-3 w-3 rounded border border-slate-300 bg-white align-middle" />3+ months / no purchase</span>
        <span><i className="mr-1 inline-block h-3 w-3 rounded bg-[#f94449] align-middle" />blacklisted/rejected -do not contact</span>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />{error}</span>
          <button type="button" onClick={() => loadRows()} className="flex items-center gap-1 font-bold">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 2xl:gap-4" aria-label="Customer category summaries">
        {summaryCategoryData.map((category) => (
          <article key={category.id} className={`rounded-xl border ${category.border} ${category.softBg} p-3 shadow-sm 2xl:p-4`}>
            <h3 className={`text-sm font-bold uppercase ${category.accent}`}>
              {category.label} <span className="text-xs normal-case">({category.note})</span>
            </h3>
            <div className="mt-2 grid grid-cols-[2.75rem_1fr_1.2fr] items-center gap-3">
              <div className={`grid h-10 w-10 place-items-center rounded-full text-white ${category.iconBg}`}>
                <Users className="h-5 w-5" />
              </div>
              <div className="border-r border-slate-200 pr-3">
                <p className="text-xl font-bold">{category.rows.length}</p>
                <p className="text-xs">Customers</p>
              </div>
              <div className="space-y-2 text-right text-xs">
                <div>
                  <p>Current Month Sales</p>
                  <p className={`text-base font-bold ${category.accent}`}>{peso.format(category.currentSales)}</p>
                </div>
                <div className="space-y-0.5 border-t border-slate-200/80 pt-2 text-left">
                  <button type="button" onClick={(event) => openVipSummary({ label: category.label, tier: 'silver', rows: category.vipSilverRows }, event.currentTarget)} className="block w-full rounded text-left font-semibold text-amber-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500" aria-label={`Show ${category.vipSilverRows.length} VIP Silver customers in ${category.label}`}>
                    VIP Silver: {category.vipSilverRows.length}
                  </button>
                  <button type="button" onClick={(event) => openVipSummary({ label: category.label, tier: 'gold', rows: category.vipGoldRows }, event.currentTarget)} className="block w-full rounded text-left font-semibold text-yellow-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500" aria-label={`Show ${category.vipGoldRows.length} VIP Gold customers in ${category.label}`}>
                    VIP Gold: {category.vipGoldRows.length}
                  </button>
                </div>
                {category.id === 'priority' && (
                  <div>
                    <p>Monthly Sales Potential</p>
                    <p className={`text-base font-bold ${category.accent}`}>{compactPeso.format(category.potentialSales)}</p>
                  </div>
                )}
                {category.id === 'recovery' && (
                  <div>
                    <p>Monthly Sales Potential</p>
                    <p className={`text-base font-bold ${category.accent}`}>{compactPeso.format(category.potentialSales)}</p>
                  </div>
                )}
                {(category.id === 'verified' || category.id === 'blocked') && (
                  <div>
                    <p>Monthly Potential Sales</p>
                    <p className={`text-base font-bold ${category.accent}`}>{compactPeso.format(category.potentialSales)}</p>
                  </div>
                )}
                {category.id === 'unverified' && (
                  <div>
                    <p>Potential Sales</p>
                    <p className={`text-base font-bold ${category.accent}`}>{compactPeso.format(category.potentialSales)}</p>
                  </div>
                )}
              </div>
            </div>
            {category.id === 'blocked' && !isSalesStaffAccount(currentUser) && (
              <DailyCallSalesColorBreakdown compact minimal refreshKey={rows} />
            )}
            {category.id === 'unverified' && (
              <p className="mt-2 border-t border-orange-200 pt-2 text-xs font-semibold text-orange-700">Found: {unverifiedCreatedCounts.today} today · {unverifiedCreatedCounts.week} this week · {unverifiedCreatedCounts.month} this month</p>
            )}
          </article>
        ))}
      </section>

      <nav className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm" aria-label="Quick Go To">
        <strong className="block text-xs font-bold uppercase text-slate-500">Quick Go To:</strong>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {categoryData.map((category) => {
            const isActive = !showUnreadReportsOnly && !showUnreadIncidentsOnly && category.id === activeCategory.id;
            return (
              <button
                key={category.id}
                type="button"
                aria-label={`${category.label} (${category.id === 'unverified' ? category.rows.length + pendingDuplicateProspects.length : category.rows.length})`}
                aria-pressed={isActive}
                onClick={() => handleSelectCategory(category.id)}
                className={`inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-bold transition ${
                  isActive
                    ? `${category.border} ${category.softBg} ${category.accent} shadow-sm ring-2 ring-blue-100`
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{category.label}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs text-white ${isActive ? category.iconBg : 'bg-slate-500'}`}>
                  {category.id === 'unverified' ? category.rows.length + pendingDuplicateProspects.length : category.rows.length}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={showUnreadReportsOnly}
            aria-label={`Unread Call Reports (${unreadReportCustomerCount})`}
            title="Show customers with unread Call Reports"
            onClick={() => {
              setShowUnreadReportsOnly((current) => !current);
              setShowUnreadIncidentsOnly(false);
              setVisibleLimit(INITIAL_VISIBLE_ROWS);
            }}
            className={`inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              showUnreadReportsOnly
                ? 'border-blue-300 bg-blue-50 text-blue-800 shadow-sm ring-2 ring-blue-100'
                : unreadReportCustomerCount > 0
                  ? 'border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Unread Call Reports</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs text-white ${unreadReportCustomerCount > 0 ? 'bg-blue-600' : 'bg-slate-500'}`}>
              {unreadReportCustomerCount}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={showUnreadIncidentsOnly}
            aria-label={`Unread Incident Reports (${unreadIncidentTotals.all})`}
            title="Show customers with unread Incident Reports"
            onClick={() => {
              setShowUnreadIncidentsOnly((current) => !current);
              setShowUnreadReportsOnly(false);
              setVisibleLimit(INITIAL_VISIBLE_ROWS);
            }}
            className={`inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              showUnreadIncidentsOnly
                ? 'border-amber-300 bg-amber-50 text-amber-900 shadow-sm ring-2 ring-amber-100'
                : unreadIncidentTotals.all > 0
                  ? 'border-amber-200 bg-white text-amber-900 hover:bg-amber-50'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Unread Incident Reports</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs text-white ${unreadIncidentTotals.all > 0 ? 'bg-amber-600' : 'bg-slate-500'}`}>
              {unreadIncidentTotals.all}
            </span>
          </button>
        </div>
      </nav>

      {bookmarkedContactId && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span role="status" className="flex min-w-0 items-center gap-2">
            <Bookmark className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
            <span className="min-w-0 break-words">{bookmarkedCustomer ? `Stop after ${bookmarkedCustomer.shopName}` : 'Calling stop saved'}</span>
          </span>
          <button
            type="button"
            onClick={() => void handleSetCallBookmark(null)}
            disabled={savingBookmark}
            aria-label="Clear calling stop"
            className="shrink-0 rounded px-2 py-1 font-bold hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
          >
            Clear
          </button>
        </div>
      )}

      <section aria-label="Customer category table">
        {activeCategory && (
          <article
            tabIndex={-1}
            data-testid={`category-table-${activeCategory.id}`}
            className="flex min-h-[430px] scroll-mt-4 flex-col overflow-visible rounded-xl border border-slate-200 bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500 2xl:min-h-[500px]"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
              <h3 className={`text-xl font-bold uppercase ${activeCategory.accent}`}>
                {activeCategory.label} <span className="ml-2 text-sm normal-case">({activeCategory.note})</span>
              </h3>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <span className="flex items-center gap-2 text-sm"><i className={`h-3 w-3 rounded-full ${activeCategory.dot}`} />{activeCategory.state}</span>
                {showUnreadReportsOnly && (
                  <button
                    type="button"
                    onClick={() => setConfirmMarkAllRead(true)}
                    disabled={Object.keys(unreadReportsByContact).length === 0}
                    className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-sm font-bold text-blue-800 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <MailOpen className="h-4 w-4" aria-hidden="true" /> Mark all read
                  </button>
                )}
                {showUnreadIncidentsOnly && (
                  <>
                    <div role="group" aria-label="Incident Reports filed" className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                      {INCIDENT_PERIODS.map((period) => {
                        const selected = incidentPeriod === period;
                        return (
                          <button
                            key={period}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              setIncidentPeriod(period);
                              setVisibleLimit(INITIAL_VISIBLE_ROWS);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                              selected ? 'bg-white text-amber-900 shadow-sm ring-1 ring-amber-200' : 'text-slate-600 hover:bg-white'
                            }`}
                          >
                            {INCIDENT_PERIOD_LABELS[period]}
                            <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${unreadIncidentTotals[period] > 0 ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                              {unreadIncidentTotals[period]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmMarkAllIncidentsRead(true)}
                      disabled={unreadIncidentTotals[incidentPeriod] === 0}
                      className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-sm font-bold text-amber-900 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <MailOpen className="h-4 w-4" aria-hidden="true" /> Mark all read
                    </button>
                  </>
                )}
                {showMasterActions && !showingUnverifiedSubmissions && !showUnreadReportsOnly && !showUnreadIncidentsOnly && (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Assign sales agent to ${activeCategory.label}`}
                      value={selectedAssignmentAgentId}
                      onChange={(event) => setSelectedAssignmentAgentId(event.target.value)}
                      disabled={loadingSalesAgents || assigningCustomerId === '__agent__' || assigningCustomerId === '__team__'}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                    >
                      <option value="">Assign sales agent to list...</option>
                      <option value="__unassigned__">Clear sales agent from list</option>
                      {salesAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.full_name}</option>)}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAssignAgentToCategory()}
                      disabled={!selectedAssignmentAgentId || actionableCategoryRows.length === 0 || assigningCustomerId === '__agent__' || assigningCustomerId === '__team__'}
                      className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Assign agent
                    </button>
                    <select
                      aria-label={`Assign team to ${activeCategory.label}`}
                      value={selectedAssignmentTeamId}
                      onChange={(event) => setSelectedAssignmentTeamId(event.target.value)}
                      disabled={loadingTeams || assigningCustomerId === '__agent__' || assigningCustomerId === '__team__'}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                    >
                      <option value="">Assign team to list...</option>
                      {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAssignTeamToCategory()}
                      disabled={!selectedAssignmentTeamId || actionableCategoryRows.length === 0 || assigningCustomerId === '__agent__' || assigningCustomerId === '__team__'}
                      className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Assign {activeCategory.label}
                    </button>
                  </div>
                )}
                <button type="button" onClick={() => loadRows(false, true)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-bold hover:bg-slate-50">
                  <RefreshCw className="h-4 w-4" /> Refresh
                </button>
              </div>
            </div>
            {isDailyCallListNoteKey(activeCategory.id) && (
              <DailyCallListNotePanel
                listKey={activeCategory.id}
                listLabel={activeCategory.label}
                note={listNotes[activeCategory.id]}
                canEdit={isMasterUserType(currentUser)}
                toneClassName={`${activeCategory.border} ${activeCategory.softBg}`}
                onSave={saveListNote}
              />
            )}
            <div className="grid grid-cols-1 gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3 sm:grid-cols-2 2xl:grid-cols-4">
              {([
                ['customer', 'Search customer, city, contact...'],
                ['phone', 'Phone number'],
                ['contact', 'Contact person'],
                ['agent', 'Sales agent'],
              ] as const).map(([field, placeholder]) => (
                <SearchableSelect
                  key={field}
                  value=""
                  options={[]}
                  onChange={() => undefined}
                  inputOnly
                  inputValue={search[field]}
                  onInputChange={(value) => setSearch((current) => ({ ...current, [field]: value }))}
                  inputAriaLabel={`Search by ${field === 'customer' ? 'customer name' : field === 'contact' ? 'contact person' : field === 'agent' ? 'sales agent' : 'phone number'}`}
                  searchPlaceholder={placeholder}
                  searchInputClassName="rounded-lg border-slate-300 py-2.5"
                />
              ))}
            </div>
            {showsDuplicateSubmissions && (
              <div className="flex flex-wrap gap-2 border-b border-slate-200 bg-white px-4 py-3" role="group" aria-label={`${activeCategory.id === 'unverified' ? 'Unverified prospective' : activeCategory.label} list views`}>
                <button
                  type="button"
                  aria-pressed={unverifiedListTab === 'customers'}
                  onClick={() => { setUnverifiedListTab('customers'); setVisibleLimit(INITIAL_VISIBLE_ROWS); }}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${unverifiedListTab === 'customers' ? 'border-orange-300 bg-orange-50 text-orange-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                  {activeCategory.id === 'unverified' ? 'Unverified customers' : 'Customers'} <span className="ml-1 rounded-full bg-white/80 px-2 py-0.5 text-xs">{activeCategory.rows.length}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={unverifiedListTab === 'submissions'}
                  onClick={() => {
                    setUnverifiedListTab('submissions');
                    setSelectedDoNotCallIds(new Set());
                    setSelectedUnverifiedIds(new Set());
                  }}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${unverifiedListTab === 'submissions' ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                  Duplicate submissions <span className="ml-1 rounded-full bg-white/80 px-2 py-0.5 text-xs">{categoryDuplicateSubmissions.length}</span>
                </button>
              </div>
            )}
            {showMasterActions && !showingUnverifiedSubmissions && (
              <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 ${isUnverifiedCustomerList ? 'border-orange-100 bg-orange-50/60' : 'border-red-100 bg-red-50/60'}`}>
                <label className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    aria-label="Select all customers in this list"
                    checked={allSelectableDoNotCallRowsSelected}
                    disabled={selectableDoNotCallRows.length === 0 || savingBulkDoNotCall || savingBatchDoNotContact}
                    onChange={handleToggleAllDoNotCall}
                    className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  Select all in list ({selectableDoNotCallRows.length})
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-semibold text-slate-600" aria-live="polite">{selectedMasterRows.length} selected</span>
                  {selectedMasterRows.length > 0 && <button
                    type="button"
                    onClick={() => {
                      setSelectedDoNotCallIds(new Set());
                      setSelectedUnverifiedIds(new Set());
                    }}
                    disabled={savingBulkDoNotCall || savingBatchDoNotContact}
                    className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Clear selection
                  </button>}
                  {selectedMasterRows.length > 0 && <button
                    type="button"
                    onClick={() => {
                      setBatchDoNotContactReasonOption('');
                      setBatchDoNotContactCustomReason('');
                      setShowBatchDoNotContactModal(true);
                    }}
                    disabled={savingBatchDoNotContact || savingBulkDoNotCall}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Blacklist / Reject selected
                  </button>}
                  {selectedVerifiableRows.length > 0 && showMasterActions && <button
                    type="button"
                    onClick={() => setShowBulkVerifyModal(true)}
                    disabled={savingBulkVerify || savingBatchDoNotContact || savingBulkDoNotCall}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <VerifiedUserIcon className="h-4 w-4" aria-hidden="true" />
                    Verify selected
                  </button>}
                {selectedDoNotCallRows.length > 0 && isMasterUserType(currentUser) && <button
                    type="button"
                    onClick={() => { setBulkDoNotCallReason(''); setShowBulkDoNotCallModal(true); }}
                    disabled={selectedDoNotCallRows.length === 0 || savingBulkDoNotCall}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <UserX className="h-4 w-4" aria-hidden="true" />
                    Do Not Call
                  </button>}
                  {!isUnverifiedCustomerList && selectedDoNotCallRows.some((row) => !isBlockedDailyCallMasterRow(row)) && isMasterUserType(currentUser) && <button
                    type="button"
                    onClick={() => { setBulkOverrideReason(''); setShowBulkOverrideModal(true); }}
                    disabled={savingBulkOverride || savingBulkDoNotCall || savingBatchDoNotContact}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >Override to Recovery List</button>}
                </div>
              </div>
            )}
            <div
              ref={tableScrollRef}
              className="min-h-0 flex-1"
              data-testid="daily-call-table-scroll"
              onScroll={handleTableScroll}
            >
              <table className="min-w-[1450px] w-full table-fixed border-separate border-spacing-0 text-left text-sm">
                <thead className="sticky top-0 z-20 bg-slate-50 text-xs text-slate-600 shadow-sm [&_th]:sticky [&_th]:top-0 [&_th]:z-20 [&_th]:border-b [&_th]:border-slate-200 [&_th]:bg-slate-50">
                  <tr>
                    {showMasterActions && !showingUnverifiedSubmissions && <th className="w-10 px-2 py-2.5 text-center" aria-label="Select customer" />}
                    <th className="w-12 px-3 py-2.5">#</th>
                    <th className="w-[200px] px-2 py-2.5">Customer / Mobile</th>
                    <th className="w-[125px] px-2 py-2.5 text-center">VIP Status</th>
                    <th className="w-[175px] px-2 py-2.5">
                      <span className="inline-flex items-center gap-2">
                        Avg. Purchase per Month (Ledger)
                        <Info className="h-4 w-4 text-slate-400" />
                      </span>
                    </th>
                    <th className="w-[120px] px-2 py-2.5 text-center">
                      <span className="inline-flex items-center justify-center gap-2">
                        Sales (Current Month)
                        <Info className="h-4 w-4 text-slate-400" />
                      </span>
                    </th>
                    <th className="w-[120px] px-2 py-2.5">Last Purchase</th>
                    <th className="w-[130px] px-2 py-2.5">Agent</th>
                    <th className="w-[200px] px-2 py-2.5">Latest Call Report</th>
                    <th className="w-[140px] px-2 py-2.5">Source</th>
                    <th className="w-[110px] px-2 py-2.5">Verified By</th>
                    <th className="w-[240px] px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {showingUnverifiedSubmissions && categoryDuplicateSubmissions.map((pending) => (
                    <React.Fragment key={`pending-dup-${pending.requestId}`}>
                      <tr className="border-t border-amber-200 bg-amber-50 align-top">
                        <td className="px-3 py-2.5 text-sm font-bold text-amber-700">—</td>
                        <td className="break-words px-2 py-2.5">
                          <button
                            type="button"
                            onClick={() => void openDuplicateComparison(pending)}
                            aria-label={`Compare ${pending.company} with possible duplicate customers`}
                            className="text-left focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                          >
                            <span className="block font-semibold text-amber-900 underline decoration-amber-400 underline-offset-2">{pending.company}</span>
                            {pending.mobile && <span className="block text-xs text-slate-500">{pending.mobile}</span>}
                            <span className="mt-1 block text-[11px] font-semibold text-amber-700">Open side-by-side comparison</span>
                          </button>
                          <div className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Duplicate Approval Pending
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center text-slate-400">—</td>
                        <td className="px-2 py-2.5 text-slate-400">—</td>
                        <td className="px-2 py-2.5 text-center text-slate-400">—</td>
                        <td className="px-2 py-2.5 text-slate-400">—</td>
                        <td className="break-words px-2 py-2.5 text-xs text-slate-500">{salesAgents.find((agent) => agent.id === pending.salesPersonId)?.full_name || '—'}</td>
                        <td className="px-2 py-2.5 text-slate-400">—</td>
                        <td className="break-words px-2 py-2.5 text-xs text-slate-500">{pending.referBy || '—'}</td>
                        <td className="px-2 py-2.5 text-slate-400">—</td>
                        <td className="w-[240px] px-2 py-2.5 text-center">
                          <div className="flex justify-center gap-1">
                            <button
                              type="button"
                              title="Approve"
                              disabled={reviewingDuplicate || !canUseMasterDailyCallActions(currentUser)}
                              onClick={() => void reviewDuplicate(pending, 'approved')}
                              className="rounded-full bg-green-100 p-1.5 text-green-700 hover:bg-green-200 disabled:opacity-50"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                            </button>
                            <button
                              type="button"
                              title="Reject"
                              disabled={reviewingDuplicate || !canUseMasterDailyCallActions(currentUser)}
                              onClick={() => void reviewDuplicate(pending, 'rejected')}
                              className="rounded-full bg-red-100 p-1.5 text-red-700 hover:bg-red-200 disabled:opacity-50"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                      <tr className="bg-amber-50">
                        <td colSpan={11} className="border-b border-amber-200 px-3 pb-3">
                          <div className="space-y-2">
                            {pending.submittedByName && <div className="text-xs text-slate-500">Submitted by: {pending.submittedByName}</div>}
                            {pending.duplicateOverrideReason && (
                              <div className="break-words text-xs text-amber-700">Reason: &ldquo;{pending.duplicateOverrideReason}&rdquo;</div>
                            )}
                            {pending.conflictingCustomers.some((customer) => customer.matchedFields?.includes('company_exact')) && (
                              <p className="break-words text-xs font-semibold text-red-700">
                                A customer with this exact name is already in the system. Approving will be refused; reject this submission and use the existing customer.
                              </p>
                            )}
                            {pending.conflictingCustomers.length > 0 && (
                              <div className="space-y-1">
                                <div className="text-xs font-semibold text-slate-500">Conflicts with:</div>
                                <div className="grid grid-cols-3 gap-2">
                                  {pending.conflictingCustomers.map((customer) => (
                                    <ModuleRecordAction
                                      key={customer.sessionId}
                                      tab="sales-database-customer-database"
                                      payload={{ contactId: customer.sessionId }}
                                      mode="push"
                                      onOpen={saveHistorySnapshotBeforeCustomerNavigation}
                                      aria-label={`Open ${customer.company} in customer database`}
                                      wrapperClassName="flex min-w-0 items-center gap-1 rounded border border-amber-200 bg-white px-2 py-1"
                                      className="min-w-0 flex-1 rounded text-xs text-slate-700 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                      newWindowLabel={`Open ${customer.company} in a new window`}
                                    >
                                      <span className="block break-words font-semibold underline decoration-slate-300 underline-offset-2">{customer.company}</span>
                                      <span className="flex flex-wrap items-center gap-2 text-slate-500">
                                        {(customer.mobile || customer.phone) && <span>{customer.mobile || customer.phone}</span>}
                                        {customer.verification && <span className="rounded bg-slate-100 px-1">{customer.verification}</span>}
                                      </span>
                                      {customer.matchedFields?.length ? (
                                        <span className="mt-1 flex flex-wrap gap-1" aria-label="What matched">
                                          {customer.matchedFields.map((field) => (
                                            <span key={field} className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">{duplicateMatchLabel(field)}</span>
                                          ))}
                                        </span>
                                      ) : null}
                                    </ModuleRecordAction>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    </React.Fragment>
                  ))}
                  {!showingUnverifiedSubmissions && visibleRows.map((row, index) => {
                    const rowBlocked = isBlockedDailyCallMasterRow(row);
                    const viewOnlyRow = activeCategory.id === 'blocked' || rowBlocked || Boolean(row.dataIntegrityException);
                    const rowBusy = loadingCustomerId === row.id;
                    const canToggleDoNotCall = isMasterUserType(currentUser) && !row.dataIntegrityException;
                    const canEditProspect = activeCategory.id === 'unverified' && canDirectlyEditUnverifiedProspect(currentUser, row)
                      && isProspectRow(row) && !isVerifiedByWorkflow(row) && !viewOnlyRow;
                    const canVerifyProspect = activeCategory.id === 'unverified' && showMasterActions && isProspectRow(row) && !isVerifiedByWorkflow(row);
                    const canUndoOverride = !viewOnlyRow && canEditCustomerDatabase && isMasterUserType(currentUser)
                      && activeCategory.id === 'recovery' && Boolean(row.isOverridden);
                    const canBlacklist = !viewOnlyRow && canEditCustomerDatabase;
                    const canRemoveBlacklist = rowBlocked && !row.dataIntegrityException && canEditCustomerDatabase;
                    const isBookmarked = row.id === bookmarkedContactId;
                    const unreadReportCount = unreadReportsByContact[row.id] || 0;
                    const rowUnreadIncidents = showUnreadIncidentsOnly ? unreadIncidentCount(row) : 0;
                    const highlight = purchaseHighlight(row);
                    const vip = vipDetails(row, vipConfig);
                    const trend = trendDetails(row);
                    const VipIcon = vip.Icon;
                    const TrendIcon = trend.Icon;
                    return (
                      <tr key={row.id} title={highlight.label} data-unread-call-report={unreadReportCount > 0 || undefined} data-unread-incident-report={rowUnreadIncidents > 0 || undefined} className={`border-t border-slate-100 align-top transition-colors ${highlight.row} ${rowUnreadIncidents > 0 ? 'shadow-[inset_4px_0_0_#d97706]' : unreadReportCount > 0 ? 'shadow-[inset_4px_0_0_#2563eb]' : ''}`}>
                        {showMasterActions && !showingUnverifiedSubmissions && <td className="px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.shopName}`}
                            checked={selectedDoNotCallIds.has(row.id) || selectedUnverifiedIds.has(row.id)}
                            disabled={isBlockedDailyCallMasterRow(row) || (row.dataIntegrityException && !(isProspectRow(row) && String(row.verification || '').trim().toLowerCase() !== 'verified')) || savingBulkDoNotCall || savingBatchDoNotContact}
                            onChange={() => handleToggleMasterSelection(row)}
                            className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                        </td>}
                        <td className="px-3 py-2.5 text-sm font-bold">{index + 1}</td>
                        <td className="px-2 py-2.5">
                          <button
                            type="button"
                            onClick={() => openCustomerDetails(row, rowUnreadIncidents > 0 ? 'incident' : 'overview')}
                            disabled={loadingCustomerId === row.id}
                            aria-label={`View details for ${row.shopName}`}
                            className="line-clamp-2 text-left text-sm font-bold leading-tight text-blue-950 underline-offset-2 hover:text-blue-700 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60"
                          >
                            {loadingCustomerId === row.id && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />}
                            {row.shopName}
                          </button>
                          {rowUnreadIncidents > 0 && (
                            <button
                              type="button"
                              onClick={() => openCustomerDetails(row, 'incident')}
                              aria-label={`Open ${rowUnreadIncidents} unread Incident Report${rowUnreadIncidents === 1 ? '' : 's'} for ${row.shopName}`}
                              className="mt-1 flex items-center gap-1 rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                            >
                              <FileWarning className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {rowUnreadIncidents > 99 ? '99+' : rowUnreadIncidents} unread IR
                            </button>
                          )}
                          {bookmarkAgentId && !viewOnlyRow && !row.doNotContact && (
                            <button
                              type="button"
                              onClick={() => void handleSetCallBookmark(isBookmarked ? null : row.id)}
                              disabled={!bookmarkReady || savingBookmark}
                              aria-pressed={isBookmarked}
                              aria-label={isBookmarked ? `Remove calling stop at ${row.shopName}` : `Set calling stop at ${row.shopName}`}
                              title={isBookmarked ? 'Stop here' : 'Set as calling stop'}
                              className={`ml-1 inline-flex h-6 w-6 items-center justify-center rounded border align-middle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${isBookmarked ? 'border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200' : 'border-slate-200 bg-white text-slate-600 hover:bg-amber-50'}`}
                            >
                              <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} aria-hidden="true" />
                            </button>
                          )}
                          {isMasterUserAccount(currentUser) ? (
                            <>
                              <button
                                type="button"
                                onClick={(event) => { event.stopPropagation(); void handleToggleCustomerStar(row); }}
                                disabled={savingStarId !== null}
                                aria-label={`${row.isStarred ? 'Remove star from' : 'Star'} ${row.shopName}`}
                                aria-pressed={Boolean(row.isStarred)}
                                title={row.isStarred ? 'Remove customer star' : 'Star customer'}
                                className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded align-middle hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50"
                              >
                                <Star aria-hidden="true" className={`h-3.5 w-3.5 ${row.isStarred ? 'fill-amber-500 text-amber-500' : 'text-slate-400'}`} />
                              </button>
                              <CustomerStarIndicator customerId={row.id} isStarred={row.isStarred} className="ml-1 inline h-3.5 w-3.5" showStar={false} />
                            </>
                          ) : (
                            <CustomerStarIndicator customerId={row.id} isStarred={row.isStarred} className="ml-1 inline h-3.5 w-3.5" />
                          )}
                          {row.isOverridden && <span role="status" aria-label={`${row.shopName} override to Recovery List`} title={row.overrideReason ? `Override reason: ${row.overrideReason}` : 'Priority List filtering overridden'} className="ml-1 inline-flex rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[9px] font-extrabold uppercase text-amber-900">Override</span>}
                          {row.dataIntegrityException && (
                            <p className="mt-1 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800" title={row.dataIntegrityMessage || 'Missing active customer record'}>
                              Data repair needed
                            </p>
                          )}
                          {row.pastName && <p className="mt-0.5 truncate text-[10px] font-medium text-slate-500">Old: {row.pastName}</p>}
                          <p className={`mt-0.5 truncate text-xs font-semibold ${highlight.muted}`}>
                            {row.contactNumber}
                            {row.contactPersonName && <span className="font-normal"> · {row.contactPersonName}</span>}
                          </p>
                          {Number(row.duplicateExistingProspectId ?? 0) > 0 && (
                            <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 p-2">
                              <p className="text-[10px] font-bold text-amber-800 uppercase">Duplicate Approval Pending</p>
                              <p className="mt-0.5 text-xs font-medium text-amber-900">
                                Matches: <span className="font-bold">{row.duplicateExistingCompany}</span>
                              </p>
                              {row.duplicateExistingContactPerson && (
                                <p className="text-xs text-amber-900">Contact: {row.duplicateExistingContactPerson}</p>
                              )}
                              {row.duplicateExistingPhone && (
                                <p className="text-xs text-amber-900">Phone: {row.duplicateExistingPhone}</p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <div className={`mx-auto inline-flex min-w-24 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12px] font-bold uppercase ${vip.className}`}>
                            {VipIcon && <VipIcon className="h-3.5 w-3.5" />}
                            {vip.label}
                          </div>
                            <p className="mt-1 text-xs text-slate-500">{vip.sublabel}</p>
                          {(activeCategory.id === 'priority' || activeCategory.id === 'recovery') && (
                            <p className="mt-1 text-xs font-semibold text-blue-700">{amountToNextVip(row) > 0 ? `${peso.format(amountToNextVip(row))} to next VIP` : 'Highest VIP reached'}</p>
                          )}
                        </td>
                        <td className="px-2 py-2.5">
                          <p className="text-base font-bold text-blue-950">{peso.format(row.averageMonthlySales)} <span className="text-[12px] font-medium text-slate-500">/ month</span></p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {isBlockedDailyCallMasterRow(row) || resolveDailyCallListCategory(row) === 'recovery'
                              ? `(Based on ${row.averageMonthlySalesMonthCount} of the last 12 active months)`
                              : `(Based on ${row.averageMonthlySalesMonthCount} months in the last 12 months)`}
                          </p>
                            <p className={`mt-0.5 inline-flex items-center gap-1 text-xs font-bold ${trend.className}`}>
                            <TrendIcon className="h-3.5 w-3.5 fill-current" />
                            {trend.label}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-center text-base font-bold text-emerald-700">{peso.format(row.currentMonthSales)}</td>
                        <td className="px-2 py-2.5">
                          <p className="text-sm font-medium">{row.lastPurchaseDate}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{ageLabel(row)}</p>
                        </td>
                        <td className="break-words px-2 py-2.5 text-sm">
                          <DailyCallInlineAgentSelect
                            customerId={row.id}
                            shopName={row.shopName}
                            assignedTo={row.assignedTo}
                            assignedAgentId={row.assignedAgentId}
                            assignedDate={row.assignedDate}
                            agents={salesAgents}
                            loadingAgents={loadingSalesAgents}
                            saving={assigningCustomerId === row.id}
                            disabled={viewOnlyRow || !isMasterUserAccount(currentUser)}
                            onAssign={handleAssignAgent}
                            fetchHistory={getAssignmentHistory}
                          />
                          {row.assignedTeam && <p className="mt-1 text-[10px] font-bold text-indigo-700">Team: {row.assignedTeam}</p>}
                          {row.assignedAgentTeam && <p className="mt-1 text-[10px] font-bold text-indigo-700">Agent team: {row.assignedAgentTeam}</p>}
                        </td>
                        <td className="max-w-[200px] break-words px-2 py-2.5 text-sm">
                          {row.latestSalesReportMessage || unreadReportCount > 0 ? (
                            <>
                              {unreadReportCount > 0 && (
                                <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  <i className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
                                  {unreadReportCount > 99 ? '99+' : unreadReportCount} unread
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setReplyModalRow(row)}
                                aria-label={`${unreadReportCount > 0 ? `${unreadReportCount} unread. ` : ''}Reply to latest Call Report for ${row.shopName}`}
                                className={`block w-full whitespace-pre-wrap text-left underline-offset-2 transition hover:text-blue-700 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${unreadReportCount > 0 ? 'font-bold text-slate-950' : 'text-slate-700'}`}
                                title="Reply to latest Call Report"
                              >
                                {row.latestSalesReportMessage || 'Open Call Report'}
                              </button>
                              {formatSalesReportTimestamp(row.latestSalesReportAt) && (
                                <p className={`mt-1 text-[10px] ${unreadReportCount > 0 ? 'font-bold text-blue-700' : 'font-medium text-slate-400'}`}>
                                  {formatSalesReportTimestamp(row.latestSalesReportAt)}
                                </p>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="w-[140px] break-words px-2 py-2.5 text-sm">
                          {(() => {
                            const createdBy = (row.prospectCreatedBy || '').trim();
                            const rawSource = (row.prospectSource || '').trim();
                            // Show the SOURCE only (no staff name). New prospects store lrefer_by as
                            // "<staff> - <source>"; strip a leading "<creator> - " prefix when present.
                            let source = rawSource;
                            const sep = rawSource.indexOf(' - ');
                            if (sep >= 0) {
                              const prefix = rawSource.slice(0, sep).trim();
                              const rest = rawSource.slice(sep + 3).trim();
                              if (rest && (!createdBy || prefix.toLowerCase() === createdBy.toLowerCase())) {
                                source = rest;
                              }
                            }
                            if (!source) return <span className="text-slate-400">—</span>;
                            return <span className="block font-medium text-slate-700">{source}</span>;
                          })()}
                        </td>
                        <td className="whitespace-normal break-normal px-2 py-2.5 text-sm font-semibold text-slate-600">
                          {isVerifiedByWorkflow(row) ? (row.verifiedBy || 'Verification recorded') : '—'}
                        </td>
                        <td className="w-[240px] px-2 py-2.5">
                          <div className="flex w-full flex-col items-center gap-1">
                            <div className="flex flex-wrap items-center justify-center gap-1" role="group" aria-label={`Main actions for ${row.shopName}`}>
                              {viewOnlyRow ? (
                                <RowActionButton
                                  label="View"
                                  ariaLabel={`View ${row.shopName}`}
                                  title={`View-only record for ${row.shopName}`}
                                  icon={<VisibilityIcon className="!h-3 !w-3" aria-hidden="true" />}
                                  tone="neutral"
                                  onClick={() => openCustomerDetails(row, 'overview')}
                                  disabled={rowBusy}
                                />
                              ) : (
                                <RowActionButton
                                  label="Call"
                                  ariaLabel={`Call ${row.shopName}`}
                                  title={`Open call details for ${row.shopName}`}
                                  icon={<CallIcon className="!h-3 !w-3" aria-hidden="true" />}
                                  tone="primary"
                                  onClick={() => openCustomerDetails(row, 'overview')}
                                  disabled={rowBusy}
                                />
                              )}
                              {canEditProspect && (
                                <RowActionButton
                                  label="Edit"
                                  ariaLabel={`Edit ${row.shopName}`}
                                  title={`Edit ${row.shopName}`}
                                  icon={<EditIcon className="!h-3 !w-3" aria-hidden="true" />}
                                  tone="neutral"
                                  onClick={() => void handleEditUnverifiedProspect(row)}
                                  disabled={rowBusy || loadingProspectEdit}
                                  busy={loadingProspectEdit}
                                />
                              )}
                              {canVerifyProspect && (
                                <RowActionButton
                                  label="Verify"
                                  ariaLabel={`Verify prospect for ${row.shopName}`}
                                  title={`Verify ${row.shopName} prospect`}
                                  icon={<VerifiedUserIcon className="!h-3 !w-3" aria-hidden="true" />}
                                  tone="success"
                                  onClick={() => void handleVerifyExistingProspect(row)}
                                  disabled={rowBusy}
                                  busy={rowBusy}
                                />
                              )}
                              {canUndoOverride && (
                                <RowActionButton
                                  label="Undo override"
                                  ariaLabel={`Remove Recovery List override for ${row.shopName}`}
                                  title={`Remove override for ${row.shopName}`}
                                  icon={<RefreshCw className="h-3 w-3" aria-hidden="true" />}
                                  tone="warning"
                                  onClick={() => void handleRemovePriorityListOverride(row)}
                                  disabled={rowBusy}
                                  busy={rowBusy}
                                />
                              )}
                            </div>
                            {(canToggleDoNotCall || canBlacklist || canRemoveBlacklist) && (
                              <div className="flex flex-wrap items-center justify-center gap-1" role="group" aria-label={`Contact restrictions for ${row.shopName}`}>
                                {canRemoveBlacklist && (
                                  <RowActionButton
                                    label="Remove blacklist"
                                    ariaLabel={`Remove ${row.shopName} from ${DO_NOT_CONTACT_LABEL}`}
                                    title={`Remove ${row.shopName} from ${DO_NOT_CONTACT_LABEL} so it can be contacted again`}
                                    icon={<UserRoundCheck className="h-3 w-3" aria-hidden="true" />}
                                    tone="success"
                                    onClick={() => setPendingRemoveBlacklistRow(row)}
                                    disabled={rowBusy}
                                  />
                                )}
                                {canToggleDoNotCall && (
                                  <RowActionButton
                                    label={row.doNotContact ? 'Undo Do Not Call' : 'Do Not Call'}
                                    ariaLabel={`${row.doNotContact ? 'Remove' : 'Mark'} ${row.shopName} Do Not Call`}
                                    title={row.doNotContact ? 'Remove Do Not Call mark' : 'Mark Do Not Call (stays in its list)'}
                                    icon={<PersonOffIcon className="!h-3 !w-3" aria-hidden="true" />}
                                    tone={row.doNotContact ? 'dangerActive' : 'danger'}
                                    pressed={Boolean(row.doNotContact)}
                                    onClick={() => void handleToggleDoNotCall(row)}
                                    disabled={savingDoNotCallId === row.id}
                                    busy={savingDoNotCallId === row.id}
                                  />
                                )}
                                {canBlacklist && (
                                  <RowActionButton
                                    label="Blacklist"
                                    ariaLabel={`Blacklist or reject ${row.shopName}`}
                                    title={activeCategory.id === 'priority' && isMasterUserType(currentUser)
                                      ? `Blacklist / Reject or Override to Recovery List: ${row.shopName}`
                                      : `Blacklist / Reject ${row.shopName}`}
                                    icon={<BlockIcon className="!h-3 !w-3" aria-hidden="true" />}
                                    tone="danger"
                                    onClick={() => {
                                      setPendingDoNotContactAction('blacklist');
                                      setDoNotContactReasonOption('');
                                      setDoNotContactCustomReason('');
                                      setOverrideReason('');
                                      setPendingDoNotContactRow(row);
                                    }}
                                    disabled={rowBusy}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {((showingUnverifiedSubmissions && categoryDuplicateSubmissions.length === 0)
                    || (activeCategory.id === 'unverified' && !showingUnverifiedSubmissions && activeCategory.rows.length === 0)
                    || (activeCategory.id !== 'unverified' && activeCategory.rows.length === 0)) && (
                    <tr><td colSpan={showMasterActions && !showingUnverifiedSubmissions ? 12 : 11} className="px-3 py-12 text-center text-xs text-slate-400">
                      {showingUnverifiedSubmissions ? 'No duplicate prospect submissions from sales agents awaiting review.' : 'No customers in this category.'}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        )}
      </section>

      <footer className="flex items-center justify-between px-2 pb-2 text-[11px] text-slate-500">
        <span>© 2026 TND-OPC. All rights reserved.</span><span>Version 1.0.0</span>
      </footer>

      {selectedVipSummary ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeVipSummary(); }}>
          <section ref={vipSummaryDialogRef} role="dialog" aria-modal="true" aria-labelledby="vip-summary-title" tabIndex={-1} className="flex max-h-[min(80vh,42rem)] w-full max-w-xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="vip-summary-title" className="text-base font-bold text-slate-900">{selectedVipSummary.tier === 'silver' ? 'VIP Silver' : 'VIP Gold'} customers</h2>
                <p className="mt-1 text-xs text-slate-500">{selectedVipSummary.label} · current month sales</p>
              </div>
              <button ref={vipSummaryCloseButtonRef} type="button" onClick={closeVipSummary} className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" aria-label="Close VIP customer list"><XCircle className="h-5 w-5" /></button>
            </header>
            <div className="overflow-y-auto p-4">
              {selectedVipSummary.rows.length ? <ul className="space-y-2">{selectedVipSummary.rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2.5">
                  <span className="min-w-0 break-words text-sm font-semibold text-slate-800">{row.shopName}</span>
                  <span className="shrink-0 text-sm font-bold text-slate-700">{peso.format(getCurrentMonthVipSpend(row))}</span>
                </li>
              ))}</ul> : <p className="py-8 text-center text-sm text-slate-500">No {selectedVipSummary.tier === 'silver' ? 'VIP Silver' : 'VIP Gold'} customers in this category.</p>}
            </div>
          </section>
        </div>
      ) : null}

      {pendingDoNotContactRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="do-not-contact-confirm-title"
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-full bg-rose-50 p-2 text-rose-600">
                <XCircle className="h-5 w-5" />
              </div>
              <div>
                <h2 id="do-not-contact-confirm-title" className="text-base font-bold text-slate-950">{pendingDoNotContactAction === 'override' ? 'Override Priority List filtering' : 'Move to Blacklisted/Rejected List'}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {pendingDoNotContactAction === 'override'
                    ? <>Move <span className="font-semibold text-slate-900">{pendingDoNotContactRow.shopName}</span> to the Recovery List regardless of its normal list category.</>
                    : <>Confirm that <span className="font-semibold text-slate-900">{pendingDoNotContactRow.shopName}</span> should be moved to Do Not Contact.</>}
                </p>
                {activeCategoryId === 'priority' && isMasterUserType(currentUser) && (
                  <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="daily-call-customer-action">
                    Action
                    <select
                      id="daily-call-customer-action"
                      aria-label="Customer action"
                      value={pendingDoNotContactAction}
                      onChange={(event) => setPendingDoNotContactAction(event.target.value as 'blacklist' | 'override')}
                      className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                    >
                      <option value="blacklist">Blacklist / Reject</option>
                      <option value="override">Override to Recovery List</option>
                    </select>
                  </label>
                )}
                {pendingDoNotContactAction === 'override' && (
                  <p className="mt-2 text-xs leading-5 text-slate-500">The reason will be added to this customer’s Call Report history.</p>
                )}
                {pendingDoNotContactAction === 'override' ? (
                  <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="priority-list-override-reason">
                    Reason for override <span className="text-rose-600">*</span>
                    <textarea
                      id="priority-list-override-reason"
                      aria-label="Reason for override"
                      value={overrideReason}
                      onChange={(event) => setOverrideReason(event.target.value)}
                      maxLength={500}
                      rows={3}
                      placeholder="Why should normal list filtering be bypassed?"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100"
                    />
                  </label>
                ) : (
                  <>
                    <p className="mt-2 text-xs leading-5 text-slate-500">This sets the customer status to Blacklisted and debt type to Bad. Unverified prospects will also be marked Rejected.</p>
                    <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="do-not-contact-reason">
                      Reason for Do Not Contact <span className="text-rose-600">*</span>
                      <select
                        id="do-not-contact-reason"
                        aria-label="Reason for Do Not Contact"
                        value={doNotContactReasonOption}
                        onChange={(event) => setDoNotContactReasonOption(event.target.value)}
                        className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                      >
                        <option value="">Choose a reason</option>
                        {DO_NOT_CONTACT_REASON_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </label>
                    {doNotContactReasonOption === 'Other' && (
                      <label className="mt-3 block text-xs font-semibold text-slate-700" htmlFor="do-not-contact-custom-reason">
                        Your reason <span className="text-rose-600">*</span>
                        <textarea
                          id="do-not-contact-custom-reason"
                          aria-label="Other Do Not Contact reason"
                          value={doNotContactCustomReason}
                          onChange={(event) => setDoNotContactCustomReason(event.target.value)}
                          maxLength={2000}
                          rows={3}
                          placeholder="State your reason"
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                        />
                      </label>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setPendingDoNotContactRow(null); setOverrideReason(''); }}
                disabled={loadingCustomerId === pendingDoNotContactRow.id}
                className="rounded-md border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDoNotContact}
                disabled={loadingCustomerId === pendingDoNotContactRow.id || (pendingDoNotContactAction === 'override' ? !overrideReason.trim() : (!doNotContactReasonOption || (doNotContactReasonOption === 'Other' && !doNotContactCustomReason.trim())))}
                className={`inline-flex items-center rounded-md px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-60 ${pendingDoNotContactAction === 'override' ? 'bg-amber-700 hover:bg-amber-800' : 'bg-rose-600 hover:bg-rose-700'}`}
              >
                {loadingCustomerId === pendingDoNotContactRow.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {pendingDoNotContactAction === 'override' ? 'Move to Recovery List' : 'Mark Do Not Contact'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingRemoveBlacklistRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4 py-6"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !loadingCustomerId) setPendingRemoveBlacklistRow(null); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="remove-blacklist-title" className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-full bg-emerald-50 p-2 text-emerald-700">
                <UserRoundCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 id="remove-blacklist-title" className="text-base font-bold text-slate-950">Remove from {DO_NOT_CONTACT_LABEL}?</h2>
                <p className="mt-2 break-words text-sm leading-6 text-slate-600">
                  <span className="font-semibold text-slate-900">{pendingRemoveBlacklistRow.shopName}</span> will go back to its normal list and can be contacted again.
                  {!isMasterUserAccount(currentUser) && ' This change needs Master User approval.'}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRemoveBlacklistRow(null)}
                disabled={loadingCustomerId === pendingRemoveBlacklistRow.id}
                className="rounded-md border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => void handleConfirmRemoveBlacklist()}
                disabled={loadingCustomerId === pendingRemoveBlacklistRow.id}
                className="inline-flex items-center rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60"
              >
                {loadingCustomerId === pendingRemoveBlacklistRow.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                {isMasterUserAccount(currentUser) ? 'Remove blacklist' : 'Request removal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showBulkDoNotCallModal && isMasterUserType(currentUser) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-do-not-call-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
            onSubmit={(event) => { event.preventDefault(); void handleConfirmBulkDoNotCall(); }}
          >
            <h2 id="bulk-do-not-call-title" className="text-base font-bold text-slate-950">Apply Do Not Call to {selectedDoNotCallRows.length} customers</h2>
            <p className="mt-1 text-sm text-slate-600">This shared reason will appear on each customer profile.</p>
            <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="bulk-do-not-call-reason">Shared reason</label>
            <select
              id="bulk-do-not-call-reason"
              value={bulkDoNotCallReasonOption}
              onChange={(event) => { setBulkDoNotCallReasonOption(event.target.value); setBulkDoNotCallReason(''); setBulkDoNotCallCustomReason(''); }}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100"
            >
              <option value="">Select a reason</option>
              {BLACKLIST_REASON_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            {bulkDoNotCallReasonOption === 'Other reasons' && <>
              <label className="mt-3 block text-xs font-semibold text-slate-700" htmlFor="bulk-do-not-call-custom-reason">Custom reason</label>
              <textarea id="bulk-do-not-call-custom-reason" value={bulkDoNotCallCustomReason} onChange={(event) => setBulkDoNotCallCustomReason(event.target.value)} maxLength={500} required rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100" />
            </>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setShowBulkDoNotCallModal(false); setBulkDoNotCallReason(''); setBulkDoNotCallReasonOption(''); setBulkDoNotCallCustomReason(''); }}
                disabled={savingBulkDoNotCall}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >Cancel</button>
              <button
                type="submit"
                disabled={!bulkDoNotCallReasonOption || (bulkDoNotCallReasonOption === 'Other reasons' && !bulkDoNotCallCustomReason.trim()) || savingBulkDoNotCall || selectedDoNotCallRows.length === 0}
                className="rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >{savingBulkDoNotCall ? 'Saving…' : `Apply to ${selectedDoNotCallRows.length} customers`}</button>
            </div>
          </form>
        </div>
      )}

      {showBulkVerifyModal && showMasterActions && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation">
          <form role="dialog" aria-modal="true" aria-labelledby="bulk-verify-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
            onSubmit={(event) => { event.preventDefault(); void handleConfirmBulkVerify(); }}
            onKeyDown={(event) => { if (event.key === 'Escape' && !savingBulkVerify) setShowBulkVerifyModal(false); }}>
            <h2 id="bulk-verify-title" className="text-base font-bold text-slate-950">Verify {selectedVerifiableRows.length} prospect{selectedVerifiableRows.length === 1 ? '' : 's'}</h2>
            <p className="mt-1 text-sm text-slate-600">The selected unverified prospects will move to Verified Prospects.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setShowBulkVerifyModal(false)} disabled={savingBulkVerify}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">Cancel</button>
              <button type="submit" disabled={savingBulkVerify || selectedVerifiableRows.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
                {savingBulkVerify && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {savingBulkVerify ? 'Verifying…' : `Verify ${selectedVerifiableRows.length} prospect${selectedVerifiableRows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {showBulkOverrideModal && isMasterUserType(currentUser) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation">
          <form role="dialog" aria-modal="true" aria-labelledby="bulk-override-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
            onSubmit={(event) => { event.preventDefault(); void handleConfirmBulkOverride(); }}>
            <h2 id="bulk-override-title" className="text-base font-bold text-slate-950">Override {selectedDoNotCallRows.filter((row) => !isBlockedDailyCallMasterRow(row)).length} customers to Recovery List</h2>
            <p className="mt-1 text-sm text-slate-600">This bypasses normal list filtering for each selected customer. A reason is required.</p>
            <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="bulk-override-reason">Shared override reason</label>
            <textarea id="bulk-override-reason" aria-label="Shared override reason" value={bulkOverrideReason}
              onChange={(event) => setBulkOverrideReason(event.target.value)} maxLength={2000} required rows={3}
              disabled={savingBulkOverride}
              className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 disabled:opacity-60" />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => { setShowBulkOverrideModal(false); setBulkOverrideReason(''); }} disabled={savingBulkOverride}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" disabled={!bulkOverrideReason.trim() || savingBulkOverride}
                className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-bold text-white hover:bg-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
                {savingBulkOverride ? 'Saving…' : `Move ${selectedDoNotCallRows.filter((row) => !isBlockedDailyCallMasterRow(row)).length} customers to Recovery List`}
              </button>
            </div>
          </form>
        </div>
      )}

      {pendingDoNotCallRow && isMasterUserType(currentUser) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="do-not-call-reason-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
            onSubmit={(event) => { event.preventDefault(); handleConfirmDoNotCall(); }}
          >
            <h2 id="do-not-call-reason-title" className="text-base font-bold text-slate-950">Mark {pendingDoNotCallRow.shopName} as Do Not Call</h2>
            <p className="mt-1 text-sm text-slate-600">Add a reason. Sales agents will see it on the customer profile.</p>
            <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="do-not-call-reason">Reason</label>
            <select
              id="do-not-call-reason"
              value={doNotCallReasonOption}
              onChange={(event) => { setDoNotCallReasonOption(event.target.value); setDoNotCallReason(''); setDoNotCallCustomReason(''); }}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100"
            >
              <option value="">Select a reason</option>
              {BLACKLIST_REASON_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            {doNotCallReasonOption === 'Other reasons' && <>
              <label className="mt-3 block text-xs font-semibold text-slate-700" htmlFor="do-not-call-custom-reason">Custom reason</label>
              <textarea id="do-not-call-custom-reason" value={doNotCallCustomReason} onChange={(event) => setDoNotCallCustomReason(event.target.value)} maxLength={500} required rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100" />
            </>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setPendingDoNotCallRow(null); setDoNotCallReason(''); setDoNotCallReasonOption(''); setDoNotCallCustomReason(''); }}
                disabled={savingDoNotCallId === pendingDoNotCallRow.id}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >Cancel</button>
              <button
                type="submit"
                disabled={!doNotCallReasonOption || (doNotCallReasonOption === 'Other reasons' && !doNotCallCustomReason.trim()) || savingDoNotCallId !== null}
                className="rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >{savingDoNotCallId === pendingDoNotCallRow.id ? 'Saving…' : 'Mark Do Not Call'}</button>
            </div>
          </form>
        </div>
      )}

      {showBatchDoNotContactModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-do-not-contact-title"
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-full bg-rose-50 p-2 text-rose-600"><XCircle className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <h2 id="batch-do-not-contact-title" className="text-base font-bold text-slate-950">Move selected customers to Blacklisted/Rejected</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">This will apply one reason to {selectedMasterRows.length} selected customer{selectedMasterRows.length === 1 ? '' : 's'}. Customers will be marked Blacklisted with Bad debt; unverified prospects will also be marked Rejected.</p>
                <label className="mt-4 block text-xs font-semibold text-slate-700" htmlFor="batch-do-not-contact-reason">
                  Reason for selected customers <span className="text-rose-600">*</span>
                  <select
                    id="batch-do-not-contact-reason"
                    aria-label="Reason for selected customers"
                    value={batchDoNotContactReasonOption}
                    onChange={(event) => setBatchDoNotContactReasonOption(event.target.value)}
                    disabled={savingBatchDoNotContact}
                    className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100 disabled:opacity-60"
                  >
                    <option value="">Choose a reason</option>
                    {DO_NOT_CONTACT_REASON_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
                {batchDoNotContactReasonOption === 'Other' && (
                  <label className="mt-3 block text-xs font-semibold text-slate-700" htmlFor="batch-do-not-contact-custom-reason">
                    Your reason <span className="text-rose-600">*</span>
                    <textarea
                      id="batch-do-not-contact-custom-reason"
                      aria-label="Other Do Not Contact reason"
                      value={batchDoNotContactCustomReason}
                      onChange={(event) => setBatchDoNotContactCustomReason(event.target.value)}
                      maxLength={2000}
                      rows={3}
                      placeholder="State your reason"
                      disabled={savingBatchDoNotContact}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100 disabled:opacity-60"
                    />
                  </label>
                )}
                <p className="mt-2 text-xs text-slate-500">Each customer is processed separately. If any update fails, those customers stay selected for retry.</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeBatchDoNotContactModal}
                disabled={savingBatchDoNotContact}
                className="min-h-9 rounded-md border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >Cancel</button>
              <button
                type="button"
                onClick={() => void handleConfirmBatchBlacklist()}
                disabled={savingBatchDoNotContact || selectedMasterRows.length === 0 || !batchDoNotContactReasonOption || (batchDoNotContactReasonOption === 'Other' && !batchDoNotContactCustomReason.trim())}
                className="inline-flex min-h-9 items-center rounded-md bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingBatchDoNotContact && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {savingBatchDoNotContact ? 'Updating customers…' : `Move ${selectedMasterRows.length} to Blacklisted/Rejected`}
              </button>
            </div>
          </section>
        </div>
      )}

      <DailyCallCustomerDetailModal
        isOpen={Boolean(linkedDetailCustomer || selectedCustomer)}
        customer={linkedDetailCustomer || selectedCustomer}
        currentUser={currentUser || null}
        callScript={detailCallScript}
        qaFolders={qaFolders}
        initialTab={activeLinkedCustomer ? 'sales-report' : detailInitialTab}
        initialActivityRef={activeLinkedCustomer ? initialActivityRef : undefined}
        viewOnlyDoNotContact={activeLinkedCustomer
          ? isBlockedDailyCallMasterRow(activeLinkedCustomer) || Boolean(activeLinkedCustomer.dataIntegrityException)
          : detailViewOnly}
        footerActions={!activeLinkedCustomer && selectedMasterRow && canDirectlyEditUnverifiedProspect(currentUser, selectedMasterRow) && isProspectRow(selectedMasterRow)
          && !isVerifiedByWorkflow(selectedMasterRow)
          && !isBlockedDailyCallMasterRow(selectedMasterRow) && !selectedMasterRow.dataIntegrityException ? (
          <button
            type="button"
            onClick={() => void handleEditUnverifiedProspect(selectedMasterRow)}
            disabled={loadingProspectEdit}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60"
          >
            {loadingProspectEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
            Edit prospect
          </button>
        ) : null}
        onClose={() => {
          if (activeLinkedCustomer) setDismissedLinkedDetail(linkedDetailKey);
          setSelectedCustomer(null);
          setSelectedMasterRow(null);
          setDetailViewOnly(false);
          void loadUnreadReports();
          void loadUnreadIncidents();
        }}
      />
      <AddContactModal
        isOpen={Boolean(editingProspect)}
        onClose={() => setEditingProspect(null)}
        onSubmit={handleSubmitProspectEdit}
        mode="edit"
        initialData={editingProspect || undefined}
        title="Edit Unverified Prospect"
        submitLabel="Save changes"
        preventContactPersonRemoval={!isMasterUserAccount(currentUser)}
        restrictProspectStatus={!isMasterUserAccount(currentUser)}
      />
      {selectedDuplicateSubmission && createPortal(
        <div
          className="fixed inset-0 z-[2200] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
          onClick={(event) => {
            if (event.target === event.currentTarget && !reviewingDuplicate) {
              duplicateComparisonSequence.current += 1;
              setSelectedDuplicateSubmission(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="duplicate-submission-comparison-title"
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-amber-700">Duplicate submission review</p>
                <h2 id="duplicate-submission-comparison-title" className="mt-1 text-lg font-bold text-slate-950">Compare customer records</h2>
                <p className="mt-1 text-sm text-slate-600">Review the submitted prospect beside each possible match before deciding.</p>
              </div>
              <button type="button" onClick={() => { duplicateComparisonSequence.current += 1; setSelectedDuplicateSubmission(null); }} aria-label="Close comparison" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                <XCircle className="h-5 w-5" />
              </button>
            </header>
            <div className="min-h-0 space-y-5 overflow-y-auto p-4 sm:p-5">
              {loadingDuplicateComparison ? (
                <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 p-8 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading submitted and matching customer records…</div>
              ) : duplicateComparisonSubmitted ? selectedDuplicateSubmission.conflictingCustomers.map((conflict, index) => {
                const customer = duplicateComparisonCustomers[index] || null;
                if (!customer) return (
                  <p key={conflict.sessionId || index} className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Customer profile {index + 1} could not be loaded. {duplicateComparisonError}</p>
                );
                const normalized = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
                return (
                  <section key={conflict.sessionId || `${conflict.company}-${index}`} className="overflow-hidden rounded-lg border border-slate-200">
                    <div className="grid min-w-[760px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] border-b border-slate-200 bg-slate-50 text-sm font-bold text-slate-800">
                      <div className="border-r border-slate-200 px-3 py-3">Customer A · {duplicateComparisonSubmitted.company || 'Submitted prospect'}</div>
                      <div className="px-3 py-3">Customer B · {customer.company || `Possible match ${index + 1}`}</div>
                    </div>
                    <div className="overflow-x-auto">
                    <div className="min-w-[760px]">
                      {duplicateComparisonFields.map(([label, getValue]) => {
                        const submitted = comparisonText(getValue(duplicateComparisonSubmitted));
                        const existing = comparisonText(getValue(customer));
                        const submittedMissing = submitted === '—';
                        const existingMissing = existing === '—';
                        const matches = !submittedMissing && !existingMissing && normalized(submitted) === normalized(existing);
                        const comparisonLabel = submittedMissing && existingMissing
                          ? 'Missing on both'
                          : submittedMissing || existingMissing
                            ? 'Missing on one side'
                            : matches ? 'Same' : 'Different';
                        return (
                          <React.Fragment key={label}>
                            <div className="grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] border-b border-slate-100 text-sm last:border-b-0">
                              <div className="border-r border-slate-100 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-600">{label}</div>
                              <div className={`border-r border-slate-100 px-3 py-2.5 break-words ${matches ? 'font-semibold text-emerald-800' : 'text-slate-900'}`}>{submitted}</div>
                              <div className={`px-3 py-2.5 break-words ${matches ? 'font-semibold text-emerald-800' : 'text-slate-900'}`}>
                                <span>{existing}</span>
                                <span className={`ml-2 inline-flex rounded px-1.5 py-0.5 align-middle text-[10px] font-bold ${matches ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{comparisonLabel}</span>
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div></div>
                    <p className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">Matched on: {conflict.matchedFields?.length ? conflict.matchedFields.map(duplicateMatchLabel).join(', ') : 'duplicate review rules'}.</p>
                  </section>
                );
              }) : duplicateComparisonError ? (
                <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{duplicateComparisonError}</p>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Customer details are unavailable for comparison. You can still review this submission below.</p>
              )}
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {selectedDuplicateSubmission.submittedByName && <span>Submitted by {selectedDuplicateSubmission.submittedByName}. </span>}
                {selectedDuplicateSubmission.duplicateOverrideReason && <span>Reason: “{selectedDuplicateSubmission.duplicateOverrideReason}”</span>}
              </div>
            </div>
            <footer className="flex flex-wrap justify-between gap-2 border-t border-slate-200 px-5 py-3">
              <div className="flex gap-2">
                <button type="button" disabled={reviewingDuplicate || duplicateReviewUnavailable || !canUseMasterDailyCallActions(currentUser)} onClick={async () => { if (await reviewDuplicate(selectedDuplicateSubmission, 'rejected')) { duplicateComparisonSequence.current += 1; setSelectedDuplicateSubmission(null); } }} className="rounded-lg border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">{reviewingDuplicate ? 'Saving…' : 'Reject submission'}</button>
                <button type="button" disabled={reviewingDuplicate || duplicateReviewUnavailable || !canUseMasterDailyCallActions(currentUser)} onClick={async () => { if (await reviewDuplicate(selectedDuplicateSubmission, 'approved')) { duplicateComparisonSequence.current += 1; setSelectedDuplicateSubmission(null); } }} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{reviewingDuplicate ? 'Saving…' : 'Approve submission'}</button>
              </div>
              <button type="button" onClick={() => { duplicateComparisonSequence.current += 1; setSelectedDuplicateSubmission(null); }} disabled={reviewingDuplicate} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">Close</button>
            </footer>
          </section>
        </div>,
        document.body
      )}
      <ConfirmModal
        isOpen={confirmMarkAllIncidentsRead}
        onClose={() => setConfirmMarkAllIncidentsRead(false)}
        onConfirm={handleMarkAllIncidentsRead}
        title="Mark Incident Reports as read?"
        message={`This marks ${unreadIncidentTotals[incidentPeriod]} unread Incident Report${unreadIncidentTotals[incidentPeriod] === 1 ? '' : 's'} (${INCIDENT_PERIOD_LABELS[incidentPeriod]}) as read for your account only. Other users keep their own unread list.`}
        confirmLabel="Mark all read"
        variant="info"
      />
      <ConfirmModal
        isOpen={confirmMarkAllRead}
        onClose={() => setConfirmMarkAllRead(false)}
        onConfirm={handleMarkAllReportsRead}
        title="Mark all Call Reports as read?"
        message={`This clears all ${unreadReportCustomerCount} unread Call Reports for your account only. Other users keep their own unread counts.`}
        confirmLabel="Mark all read"
        variant="info"
      />
      {replyModalRow && createPortal(
        <div
          className="fixed inset-0 z-[2100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget) setReplyModalRow(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="agent-sales-report-reply-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <h2 id="agent-sales-report-reply-title" className="truncate text-base font-bold text-slate-900">
                Call Report · {replyModalRow.shopName}
              </h2>
              <button
                type="button"
                onClick={() => setReplyModalRow(null)}
                aria-label="Close Call Report reply"
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </header>
            <div className="min-h-0 overflow-y-auto p-4">
              <CustomerSalesReportChat
                contactId={replyModalRow.id}
                currentUser={currentUser || null}
                viewOnly={isBlockedDailyCallMasterRow(replyModalRow) || Boolean(replyModalRow.dataIntegrityException)}
                onConversationRead={(contactId) => {
                  markContactReportsRead(contactId);
                  void loadRows(false, true);
                }}
                autoScroll={false}
                animateMessages={false}
              />
            </div>
          </section>
        </div>,
        document.body
      )}
    </div>
    </div>
  );
};

export default DailyCallMasterListView;
