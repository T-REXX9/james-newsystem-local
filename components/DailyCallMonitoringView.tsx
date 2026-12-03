import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Filter,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  PhoneCall,
  PhoneForwarded,
  PhilippinePeso,
  RefreshCw,
  Search,
  ShieldAlert,
  Target,
  FileText,
  TrendingUp,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X
} from 'lucide-react';
import CustomLoadingSpinner from './CustomLoadingSpinner';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import AgentCallActivity from './AgentCallActivity';
import CallAccountabilityPanel from './CallAccountabilityPanel';
import PersonalSalesQuotaEditor from './PersonalSalesQuotaEditor';
import DailyCallSalesColorBreakdown from './DailyCallSalesColorBreakdown';
import ContactDetails from './ContactDetails';
import AddContactModal from './AddContactModal';
import CreateIncidentReportModal from './CreateIncidentReportModal';
import ModuleRecordAction from './ModuleRecordAction';
import CustomerSalesReportChat from './CustomerSalesReportChat';
import CustomerStarIndicator from './CustomerStarIndicator';
import { useToast } from './ToastProvider';
import {
  countCallLogsByChannelInRange,
  countCallLogsInRange,
  countCallOutcomes,
  countUniqueContactsInRange,
  getStartOfMonth,
  getStartOfNextMonth,
  isWithinCurrentMonth
} from './callMetricsUtils';
import {
  createCallLogForDailyCall,
  claimCustomerCallForDailyCall,
  createCustomerLogForDailyCall,
  fetchAgentSnapshotForDailyCall,
  fetchContactCustomerLogsForDailyCall,
  fetchDailySubmittedSalesReportContactIds,
  fetchSalesReportDirectoryState,
  releaseCustomerCallForDailyCall,
  sendSalesReportMessage,
  setDailyCallBookmark,
  setDailyCallDoNotContactFlag,
  setDailyCallDoNotContactFlagsBulk,
  subscribeToDailyCallMonitoringUpdates
} from '../services/dailyCallMonitoringService';
import { createContact, fetchContactById, fetchContactForDailyCall, isPendingDuplicateProspectApproval, updateContact } from '../services/customerDatabaseLocalApiService';
import { queueCallRequest } from '../services/callingSystemService';
import { navigateWorkflow } from '../utils/workflowNavigate';
import {
  CallLogEntry,
  Contact,
  CustomerLogEntry,
  CustomerLogStatus,
  CustomerLogTopic,
  CustomerStatus,
  DailyCallMasterCustomerRow,
  DailyCallDoNotContactCustomer,
  DealStage,
  Inquiry,
  Purchase,
  TeamMessage,
  UserProfile
} from '../types';
import { useVirtualizedList } from '../hooks/useVirtualizedList';
import {
  formatCurrency,
  formatDate,
  formatRelativeTime,
  getDaysSince,
  formatComment,
  getPhoneNumber
} from '../utils/formatUtils';
import { DO_NOT_CONTACT_LABEL, DO_NOT_CONTACT_REASON_OPTIONS, isBlockedContact } from '../utils/dailyCallBlockedCustomer';
import {
  DAILY_CALL_PRIORITY_FROM_DATE,
  resolveDailyCallListCategory,
  resolveDailyCallMonitorBucket,
} from '../utils/dailyCallListCategory';
import {
  DailyCallPurchaseHighlightColor,
  resolveDailyCallPurchaseHighlightColor,
} from '../utils/dailyCallPurchaseHighlight';
import { VERIFIED_PROSPECT_POTENTIAL, averageMonthlyPaidSales } from '../utils/dailyCallPotentialSales';
import { resolveVipDiscountLevel } from '../utils/vipStanding';
import { formatPreferredBrand } from '../constants/customerPreferredBrand';
import { DEFAULT_CUSTOMER_VAT_TYPE } from '../constants/customerVat';
import { DAILY_CALL_PAGE_LABEL, hasActionPermission, isMasterUserAccount, isMasterUserType, isSalesStaffAccount } from '../constants';
import { createWorkflowHistoryState } from '../utils/workflowHistory';
import { canPerformAction } from '../utils/actionPermissions';
import {
  BUTTON_BASE,
  BUTTON_PRIMARY,
  BUTTON_ICON_BASE,
  BUTTON_ICON_CALL,
  BUTTON_ICON_SMS,
  statusBadgeClasses,
  priorityBadgeClasses,
  DIRECTION_BADGE_CLASSES,
  OUTCOME_BADGE_CLASSES,
  INPUT_BASE,
  CARD_BASE,
  FILTER_TAB_ACTIVE,
  FILTER_TAB_INACTIVE
} from '../utils/uiConstants';

import { shouldSuppressAuthError } from '../services/localApiAuth';
interface DailyCallMonitoringViewProps {
  currentUser: UserProfile | null;
  initialSelectedDate?: string;
  initialContactId?: string;
  initialConversationType?: string;
  initialActivityRef?: string;
}

interface ActivityItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  type: 'report' | 'stock';
}

interface ActivityItemWithRead extends ActivityItem {
  read: boolean;
}

interface MasterRow {
  contact: Contact;
  priority: number;
  lastContact?: string;
  lastPurchase?: string;
  dailyCallStatusLastPurchase?: string;
  totalSales: number;
  currentMonthSales: number;
  lastMonthSales: number;
  averageMonthlySales: number;
  totalInteractions: number;
  latestOutcome?: string;
}

type ClientListKey = 'active' | 'inactivePositive' | 'prospectivePositive';
type PurchaseHighlightColor = DailyCallPurchaseHighlightColor;

const PIE_COLORS = ['#2563eb', '#0ea5e9', '#059669', '#f97316'];
const CUSTOMER_LOG_TOPICS: CustomerLogTopic[] = ['Sales', 'Payment'];
const CUSTOMER_LOG_STATUSES: CustomerLogStatus[] = ['Note', 'Call Back', "Can't be Reach", 'No Answer'];

const getCurrentMonthPurchases = (purchases: Purchase[], referenceDate: Date) =>
  purchases.filter((purchase) => isWithinCurrentMonth(purchase.purchased_at, referenceDate) && purchase.status === 'paid');

const priorityListStart = new Date(`${DAILY_CALL_PRIORITY_FROM_DATE}T00:00:00`);

const sumPaidPurchasesInMonth = (purchases: Purchase[], referenceDate: Date) =>
  getCurrentMonthPurchases(purchases, referenceDate).reduce((sum, purchase) => sum + purchase.amount, 0);

const clientsNoPurchaseThisMonth = (contacts: Contact[], purchases: Purchase[], referenceDate: Date) => {
  const currentIds = new Set(
    getCurrentMonthPurchases(purchases, referenceDate).map((purchase) => purchase.contact_id)
  );
  return contacts.filter((contact) => !currentIds.has(contact.id));
};

const calculatePriority = (lastPurchase: string | undefined, daysSinceContact: number, totalSales: number) => {
  const daysSincePurchase = getDaysSince(lastPurchase);
  const hasHistory = Boolean(lastPurchase && !Number.isNaN(Date.parse(lastPurchase)));
  const purchaseCadenceTier = !hasHistory
    ? 2
    : daysSincePurchase >= 15 && daysSincePurchase <= 30
      ? 4
      : daysSincePurchase > 30
        ? 3
        : 1;
  const purchaseAgeScore = Math.min(daysSincePurchase, 999);
  const contactAgeTieBreaker = Math.min(daysSinceContact, 999) / 1_000;
  const salesTieBreaker = Math.min(Math.max(totalSales, 0), 99_999_999) / 100_000_000_000;

  return (purchaseCadenceTier * 1_000) + purchaseAgeScore + contactAgeTieBreaker + salesTieBreaker;
};

const getPurchaseAgeGroup = (lastPurchase?: string): 'priority' | 'recovery' | 'recent' | 'unverified' => {
  if (!lastPurchase || Number.isNaN(Date.parse(lastPurchase))) return 'unverified';
  const daysSincePurchase = getDaysSince(lastPurchase);
  if (daysSincePurchase >= 15 && daysSincePurchase <= 30) return 'priority';
  if (daysSincePurchase > 30) return 'recovery';
  return 'recent';
};

const hasPurchaseHistory = (lastPurchase?: string) =>
  Boolean(lastPurchase && !Number.isNaN(Date.parse(lastPurchase)));

const isPriorityListPurchase = (lastPurchase?: string) => {
  if (!hasPurchaseHistory(lastPurchase)) return false;
  return new Date(lastPurchase as string) >= priorityListStart;
};

const isRecoveryListPurchase = (lastPurchase?: string) => {
  if (!hasPurchaseHistory(lastPurchase)) return false;
  return new Date(lastPurchase as string) < priorityListStart;
};

const isProspectContact = (contact: Contact) =>
  contact.status === CustomerStatus.PROSPECTIVE || contact.status === CustomerStatus.VERIFIED_PROSPECT;

const getStaffPurchaseHighlight = (row: MasterRow, referenceDate: Date) => {
  const color = resolveDailyCallPurchaseHighlightColor({
    isBlocked: isBlockedContact(row.contact),
    lastPurchaseDateRaw: row.dailyCallStatusLastPurchase ?? row.lastPurchase,
    currentMonthSales: row.currentMonthSales,
    referenceDate,
  });

  if (color === 'red') {
    return {
      color,
      className: 'border-[#f94449]/35 bg-[#f94449]/20 text-red-950 hover:bg-[#f94449]/30',
      mutedClassName: 'text-red-800',
      label: DO_NOT_CONTACT_LABEL,
    };
  }
  if (color === 'green') {
    return { color, className: 'border-green-200 bg-green-100 hover:bg-green-200', mutedClassName: 'text-green-800', label: 'Bought this month' };
  }
  if (color === 'yellow') {
    return { color, className: 'border-yellow-200 bg-yellow-100 hover:bg-yellow-200', mutedClassName: 'text-yellow-800', label: 'No purchase for 1 month' };
  }
  if (color === 'purple') {
    return { color, className: 'border-purple-200 bg-purple-100 hover:bg-purple-200', mutedClassName: 'text-purple-800', label: 'No purchase for 2 months' };
  }
  return {
    color: 'white' as PurchaseHighlightColor,
    className: 'border-slate-200 bg-white hover:bg-slate-50',
    mutedClassName: 'text-slate-500',
    label: (row.dailyCallStatusLastPurchase ?? row.lastPurchase) ? 'No purchase for 3+ months' : 'No purchase yet',
  };
};

const formatCompactCurrency = (value: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    notation: 'compact',
    maximumFractionDigits: value >= 100_000 ? 2 : 0,
  }).format(value);

const mapApiStatusToCustomerStatus = (status: string): CustomerStatus => {
  const normalized = (status || '').trim().toLowerCase();
  if (normalized === 'inactive') return CustomerStatus.INACTIVE;
  if (normalized === 'verified_prospect' || normalized === 'verified prospect') return CustomerStatus.VERIFIED_PROSPECT;
  if (normalized === 'prospective') return CustomerStatus.PROSPECTIVE;
  if (normalized === 'blacklisted') return CustomerStatus.BLACKLISTED;
  return CustomerStatus.ACTIVE;
};

const toContactModel = (row: any): Contact => {
  const id = String(row?.id || '');
  const contactPersonName = String(row?.contactPersonName || '').trim();
  const contactNumber = String(row?.contactNumber || '');
  const customerStatus = Number(row?.customerStatus ?? row?.customer_status ?? 1);
  const debtType = String(row?.debtType ?? row?.debt_type ?? 'Good').trim().toLowerCase() === 'bad'
    ? 'Bad'
    : 'Good';
  const status = customerStatus === 4 || debtType === 'Bad'
    ? CustomerStatus.BLACKLISTED
    : mapApiStatusToCustomerStatus(String(row?.status || 'active'));

  return {
  id,
  company: String(row?.shopName || 'Unnamed Shop'),
  pastName: String(row?.pastName || ''),
  customerSince: String(row?.clientSince || ''),
  team: String(row?.assignedTeam ?? row?.assigned_team ?? '').trim(),
  salesman: String(row?.assignedTo || 'Unassigned'),
  assignedAgentId: String(row?.assignedAgentId || ''),
  referBy: String(row?.source || ''),
  address: String(row?.courier || ''),
  province: String(row?.province || ''),
  city: String(row?.city || ''),
  area: '',
  deliveryAddress: String(row?.courier || ''),
  tin: '',
  priceGroup: String(row?.dealerPriceGroup || ''),
  businessLine: '',
  terms: String(row?.terms || row?.modeOfPayment || ''),
  transactionType: '',
  vatType: DEFAULT_CUSTOMER_VAT_TYPE,
  vatPercentage: '',
  dealershipTerms: String(row?.terms || ''),
  dealershipSince: String(row?.ishinomotoDealerSince || ''),
  dealershipQuota: Number(row?.quota || 0),
  creditLimit: 0,
  preferredBrand: String(row?.preferredBrand || ''),
  ishinomotoDealerSince: String(row?.ishinomotoDealerSince || ''),
  ishinomotoSignageSince: String(row?.ishinomotoSignageSince || ''),
  codeText: String(row?.dealerPriceGroup || ''),
  codeDate: String(row?.dealerPriceDate || ''),
  status,
  verification: String(row?.verification || ''),
  isHidden: false,
  customerStatus,
  debtType,
  comment: '',
  contactPersons: contactPersonName ? [{
    id: `${id}-primary-contact`,
    enabled: true,
    name: contactPersonName,
    position: '',
    birthday: '',
    telephone: contactNumber,
    mobile: contactNumber,
    email: '',
  }] : [],
  searchContactNames: String(row?.contactPersonNames || contactPersonName),
  searchPhoneNumbers: String(row?.contactNumbers || contactNumber),
  name: contactPersonName || String(row?.shopName || 'Unnamed Shop'),
  title: '',
  email: '',
  phone: contactNumber,
  mobile: contactNumber,
  avatar: '',
  dealValue: Number(row?.monthlyOrder || 0),
  stage: DealStage.NEW,
  lastContactDate: String(row?.statusDate || ''),
  interactions: [],
  comments: [],
  salesHistory: [],
  topProducts: [],
  assignedAgent: String(row?.assignedTo || 'Unassigned'),
  totalSales: Number(row?.monthlyOrder || 0),
  balance: Number(row?.outstandingBalance || 0),
  };
};

const toLocalDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const splitSearchValues = (value: string) => value.split(/[\/,;|\r\n]+/).map((part) => part.trim()).filter(Boolean);

const phoneSearchVariants = (value: string): string[] => {
  const withoutExtension = value.replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, '');
  let digits = withoutExtension.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('63')) {
    const nationalNumber = digits.slice(2).replace(/^0/, '');
    digits = `0${nationalNumber}`;
  }
  else if (digits.startsWith('9') && digits.length === 10) digits = `0${digits}`;
  if (!digits) return [];
  return digits.startsWith('0') ? [digits, digits.slice(1)] : [digits];
};

const matchesContactNameSearch = (contact: Contact, query: string) => {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const contactNames = [contact.searchContactNames || '', ...(contact.contactPersons || []).map((person) => person.name || '')]
    .join(' ')
    .toLocaleLowerCase();
  return (contact.name || '').toLocaleLowerCase().includes(normalizedQuery) || contactNames.includes(normalizedQuery);
};

const matchesPhoneSearch = (contact: Contact, query: string) => {
  const queryPhoneVariants = phoneSearchVariants(query).filter((candidate) => candidate.length >= 3);
  if (queryPhoneVariants.length === 0) return false;
  const phoneValues = [
    contact.phone,
    contact.mobile || '',
    contact.searchPhoneNumbers || '',
    ...(contact.contactPersons || []).flatMap((person) => [person.mobile || '', person.telephone || '']),
  ];
  const storedNumbers = phoneValues.flatMap(splitSearchValues).flatMap(phoneSearchVariants);
  return queryPhoneVariants.some((queryNumber) => storedNumbers.some((storedNumber) => storedNumber.includes(queryNumber)));
};

type DailyCallSearch = { customer: string; phone: string; contact: string; agent: string };

type DailyCallViewSnapshot = {
  activeTab?: 'master' | 'today' | 'activity';
  colorFilter?: 'all' | PurchaseHighlightColor;
  density?: DensityMode;
  detailsPanelOpen?: boolean;
  expandedCustomerCategory?: 'priority' | 'recovery' | 'verified' | 'unverified' | 'blocked';
  masterScrollTop?: number;
  noPurchaseOnly?: boolean;
  openClientLists?: Record<ClientListKey, boolean>;
  provinceFilter?: string;
  repFilter?: string;
  salesReportFilter?: 'all' | 'reported' | 'unread';
  scrollTop?: number;
  showContactDetails?: boolean;
  searchValue?: DailyCallSearch;
  selectedClientId?: string | null;
  sortDirection?: 'asc' | 'desc';
  sortField?: 'priority' | 'lastContact' | 'lastPurchase' | 'salesValue';
  statusFilters?: string[];
  summaryCollapsed?: boolean;
};

const DAILY_CALL_VIP_SUMMARY_HISTORY_KEY = '__dailyCallVipCustomerSummary';

const dailyCallSnapshotKey = (userId?: string, selectedDate?: string) =>
  `daily-call-view:${userId || 'unknown'}:${selectedDate || 'today'}`;

const matchesDailyCallSearch = (contact: Contact, search: DailyCallSearch): boolean => {
  const customerQuery = search.customer.trim().toLocaleLowerCase();
  const agentQuery = search.agent.trim().toLocaleLowerCase();
  return (!customerQuery || `${contact.company || ''} ${contact.pastName || ''}`.toLocaleLowerCase().includes(customerQuery))
    && (!search.phone.trim() || matchesPhoneSearch(contact, search.phone))
    && (!search.contact.trim() || matchesContactNameSearch(contact, search.contact))
    && (!agentQuery || `${contact.salesman || ''} ${contact.assignedAgent || ''}`.toLocaleLowerCase().includes(agentQuery));
};

const hasDailyCallSearch = (search: DailyCallSearch) => Object.values(search).some((value) => value.trim().length > 0);

type DensityMode = 'comfortable' | 'compact' | 'ultra-compact';

const getDensityConfig = (density: DensityMode) => {
  switch (density) {
    case 'comfortable':
      return {
        rowPadding: 'py-3',
        fontSize: 'text-sm',
        chipSize: 'px-3 py-1',
        iconSize: 'w-5 h-5',
        cellPadding: 'px-3',
        badgePadding: 'px-2 py-0.5'
      };
    case 'compact':
      return {
        rowPadding: 'py-2',
        fontSize: 'text-xs',
        chipSize: 'px-2 py-0.5',
        iconSize: 'w-4 h-4',
        cellPadding: 'px-2',
        badgePadding: 'px-1.5 py-0.5'
      };
    case 'ultra-compact':
      return {
        rowPadding: 'py-1.5',
        fontSize: 'text-[11px]',
        chipSize: 'px-1.5 py-0.5',
        iconSize: 'w-3 h-3',
        cellPadding: 'px-1.5',
        badgePadding: 'px-1 py-0.5'
      };
  }
};

const getRowHeight = (density: DensityMode) => {
  switch (density) {
    case 'comfortable':
      return 56;
    case 'compact':
      return 44;
    case 'ultra-compact':
      return 36;
  }
};

type DensityConfig = ReturnType<typeof getDensityConfig>;

interface MasterTableRowProps {
  row: MasterRow;
  densityConfig: DensityConfig;
  tableRowHeight: number;
  selectedClientId: string | null;
  onSelectClient: (contactId: string) => void;
  onCallContact: (contact: Contact) => void;
  onOpenSMSModal: (contact: Contact) => void;
}

const getContactLocationLabel = (contact: Contact): string => {
  const candidates = [contact.province, contact.city, contact.deliveryAddress, contact.address];
  for (const candidate of candidates) {
    const value = String(candidate || '').trim();
    if (value !== '' && value.toLowerCase() !== 'null' && value.toLowerCase() !== 'undefined') {
      return value;
    }
  }
  return 'No location';
};

const buildProtocolLink = (protocol: 'tel' | 'sms', phoneNumber: string, body?: string): string => {
  const normalizedNumber = String(phoneNumber || '').trim();
  if (!normalizedNumber) {
    return '';
  }

  if (protocol === 'tel') {
    return `tel:${normalizedNumber}`;
  }

  const normalizedBody = String(body || '').trim();
  if (!normalizedBody) {
    return `sms:${normalizedNumber}`;
  }

  return `sms:${normalizedNumber}?body=${encodeURIComponent(normalizedBody)}`;
};

const launchProtocolLink = (target: string) => {
  if (!target) return;
  window.open(target, '_self');
};

const MasterTableRow = React.memo(({
  row,
  densityConfig,
  tableRowHeight,
  selectedClientId,
  onSelectClient,
  onCallContact,
  onOpenSMSModal
}: MasterTableRowProps) => {
  const isSelected = selectedClientId === row.contact.id;
  const locationLabel = getContactLocationLabel(row.contact);

  return (
    <tr
      className={`cursor-pointer border-b border-slate-100 bg-white transition-colors hover:bg-blue-50/35 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70 ${densityConfig.rowPadding} ${isSelected ? 'bg-blue-50/70 dark:bg-brand-blue/10' : ''}`}
      style={{ height: `${tableRowHeight}px` }}
      onClick={() => onSelectClient(row.contact.id)}
    >
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding} overflow-hidden`}>
        <div className="flex min-w-0 items-center gap-2">
          <p className="flex min-w-0 items-center gap-1 truncate text-[12px] font-extrabold uppercase leading-tight text-[#10244c] dark:text-white" title={row.contact.company}>
            {row.contact.company}
            <CustomerStarIndicator customerId={row.contact.id} isStarred={row.contact.isStarred} />
          </p>
          {row.contact.pastName && <p className="mt-0.5 truncate text-[10px] font-medium uppercase leading-tight text-slate-500 dark:text-slate-400">Old: {row.contact.pastName}</p>}
        </div>
        <p className="mt-0.5 truncate text-[11px] font-medium uppercase leading-tight text-slate-500 dark:text-slate-400" title={locationLabel}>
          {locationLabel}
        </p>
      </td>
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding}`}>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusBadgeClasses(row.contact.status)}`}>
          {row.contact.status}
        </span>
      </td>
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding}`}>
        <p className="text-[12px] font-bold text-[#10244c] dark:text-slate-200" title={row.lastContact ? new Date(row.lastContact).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: '2-digit' }).replace(/ /g, '\u2011').replace(',', '').toUpperCase() : 'No activity yet'}>
          {formatRelativeTime(row.lastContact)}
        </p>
      </td>
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding}`}>
        <p className="text-[12px] font-medium text-slate-600 dark:text-slate-300" title={row.lastPurchase ? new Date(row.lastPurchase).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: '2-digit' }).replace(/ /g, '\u2011').replace(',', '').toUpperCase() : 'No purchases'}>
          {formatDate(row.lastPurchase)}
        </p>
      </td>
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding}`}>
        <p className="text-[12px] font-extrabold text-[#10244c] dark:text-white" title={`Total sales: ${formatCurrency(row.totalSales)}`}>
          {formatCurrency(row.totalSales)}
        </p>
      </td>
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding} text-center`}>
        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-extrabold ${priorityBadgeClasses(row.priority)}`}>
          {Math.round(row.priority)}
        </span>
      </td>
      <td className={`${densityConfig.cellPadding} ${densityConfig.rowPadding} align-middle`}>
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onCallContact(row.contact);
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#10244c] transition-all duration-150 hover:bg-brand-blue/15 hover:text-brand-blue active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/40 dark:bg-slate-800/80 dark:text-slate-200"
            title="Call"
            aria-label={`Call ${row.contact.company}`}
          >
            <Phone className="h-4 w-4" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenSMSModal(row.contact);
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#10244c] transition-all duration-150 hover:bg-blue-100 hover:text-brand-blue active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/40 dark:bg-slate-800/80 dark:text-slate-200"
            title="SMS"
            aria-label={`Send SMS to ${row.contact.company}`}
          >
            <MessageSquare className="h-4 w-4" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelectClient(row.contact.id);
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#10244c] transition-all duration-150 hover:bg-blue-100 hover:text-brand-blue active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/40 dark:bg-slate-800/80 dark:text-slate-200"
            title="Details"
            aria-label={`Open details for ${row.contact.company}`}
          >
            <ClipboardList className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}, (previousProps, nextProps) => {
  return (
    previousProps.row.contact.id === nextProps.row.contact.id &&
    previousProps.row.contact.updated_at === nextProps.row.contact.updated_at &&
    previousProps.row.contact.status === nextProps.row.contact.status &&
    previousProps.row.contact.team === nextProps.row.contact.team &&
    previousProps.row.lastContact === nextProps.row.lastContact &&
    previousProps.row.lastPurchase === nextProps.row.lastPurchase &&
    previousProps.row.dailyCallStatusLastPurchase === nextProps.row.dailyCallStatusLastPurchase &&
    previousProps.row.totalSales === nextProps.row.totalSales &&
    previousProps.row.currentMonthSales === nextProps.row.currentMonthSales &&
    previousProps.row.averageMonthlySales === nextProps.row.averageMonthlySales &&
    previousProps.row.priority === nextProps.row.priority &&
    previousProps.tableRowHeight === nextProps.tableRowHeight &&
    previousProps.selectedClientId === nextProps.selectedClientId &&
    previousProps.densityConfig.fontSize === nextProps.densityConfig.fontSize &&
    previousProps.densityConfig.rowPadding === nextProps.densityConfig.rowPadding &&
    previousProps.densityConfig.cellPadding === nextProps.densityConfig.cellPadding &&
    previousProps.densityConfig.badgePadding === nextProps.densityConfig.badgePadding
  );
});

const DailyCallMonitoringView: React.FC<DailyCallMonitoringViewProps> = ({ currentUser, initialSelectedDate, initialContactId, initialConversationType, initialActivityRef }) => {
  const [restoredViewSnapshot] = useState<DailyCallViewSnapshot | null>(() => {
    try {
      const key = dailyCallSnapshotKey(currentUser?.id, initialSelectedDate);
      const rawSnapshot = window.sessionStorage.getItem(key);
      if (!rawSnapshot) return null;
      return JSON.parse(rawSnapshot) as DailyCallViewSnapshot;
    } catch {
      return null;
    }
  });
  const selectedReferenceDate = useMemo(() => {
    if (!initialSelectedDate) return new Date();
    const parsed = new Date(`${initialSelectedDate}T12:00:00`);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [initialSelectedDate]);
  const { addToast } = useToast();
  const canAdd = canPerformAction('can_add');
  const canEdit = canPerformAction('can_edit');
  const canManageDoNotCall = isMasterUserType(currentUser);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [masterListRows, setMasterListRows] = useState<DailyCallMasterCustomerRow[]>([]);
  const [doNotContactCustomers, setDoNotContactCustomers] = useState<DailyCallDoNotContactCustomer[]>([]);
  const [bookmarkedContactId, setBookmarkedContactId] = useState<string | null>(null);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [savingDoNotCallId, setSavingDoNotCallId] = useState<string | null>(null);
  const [pendingDoNotCallContact, setPendingDoNotCallContact] = useState<{ id: string; company: string } | null>(null);
  const [doNotCallReason, setDoNotCallReason] = useState('');
  const [doNotCallCustomReason, setDoNotCallCustomReason] = useState('');
  const [selectedForBlacklist, setSelectedForBlacklist] = useState<Set<string>>(() => new Set());
  const [bulkBlacklistDialogOpen, setBulkBlacklistDialogOpen] = useState(false);
  const [bulkBlacklistReason, setBulkBlacklistReason] = useState('');
  const [bulkBlacklistCustomReason, setBulkBlacklistCustomReason] = useState('');
  const [savingBulkBlacklist, setSavingBulkBlacklist] = useState(false);
  const [activeWorkspacePanel, setActiveWorkspacePanel] = useState<'quota' | 'calls' | 'summaries' | 'filters' | 'actions' | null>(null);
  const [selectedVipSummary, setSelectedVipSummary] = useState<{ label: string; tier: 'silver' | 'gold'; rows: MasterRow[] } | null>(null);
  const selectedVipSummaryRef = useRef(selectedVipSummary);
  const vipSummaryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const vipSummaryCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const vipSummaryDialogRef = useRef<HTMLElement | null>(null);
  const ownsVipSummaryHistoryEntry = useRef(false);
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [teamMessages, setTeamMessages] = useState<TeamMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const [callForwardingEnabled, setCallForwardingEnabled] = useState(false);
  const [showForwardingInput, setShowForwardingInput] = useState(false);
  const [historyTab, setHistoryTab] = useState<'all' | 'calls' | 'sms'>('all');
  const [showSMSModal, setShowSMSModal] = useState(false);
  const [smsRecipient, setSMSRecipient] = useState<Contact | null>(null);
  const [callContact, setCallContact] = useState<Contact | null>(null);
  const [callContactLoading, setCallContactLoading] = useState(false);
  const [callNumberOptions, setCallNumberOptions] = useState<string[] | null>(null);
  const [salesReportUnreadByContact, setSalesReportUnreadByContact] = useState<Record<string, number>>({});
  const [salesReportContactIds, setSalesReportContactIds] = useState<Set<string>>(() => new Set());
  const [dailySalesReportContactIds, setDailySalesReportContactIds] = useState<Set<string>>(() => new Set());
  const [smsMessage, setSMSMessage] = useState('');
  const [sendingSMS, setSendingSMS] = useState(false);
  const [customerLogs, setCustomerLogs] = useState<CustomerLogEntry[]>([]);
  const [customerLogsLoading, setCustomerLogsLoading] = useState(false);
  const [customerLogTopic, setCustomerLogTopic] = useState<CustomerLogTopic>('Sales');
  const [customerLogStatus, setCustomerLogStatus] = useState<CustomerLogStatus>('Note');
  const [customerLogNote, setCustomerLogNote] = useState('');
  const [customerLogPromiseToPay, setCustomerLogPromiseToPay] = useState('');
  const [customerLogComments, setCustomerLogComments] = useState('');
  const [savingCustomerLog, setSavingCustomerLog] = useState(false);
  const [savingStatusLog, setSavingStatusLog] = useState(false);

  const [repFilter, setRepFilter] = useState(() => restoredViewSnapshot?.repFilter || 'All');
  const [provinceFilter, setProvinceFilter] = useState(() => restoredViewSnapshot?.provinceFilter || 'All');
  const [statusFilters, setStatusFilters] = useState<CustomerStatus[]>(() => (restoredViewSnapshot?.statusFilters || []) as CustomerStatus[]);
  const [noPurchaseOnly, setNoPurchaseOnly] = useState(() => restoredViewSnapshot?.noPurchaseOnly || false);
  const [colorFilter, setColorFilter] = useState<'all' | PurchaseHighlightColor>(() => restoredViewSnapshot?.colorFilter || 'all');
  const [salesReportFilter, setSalesReportFilter] = useState<'all' | 'reported' | 'unread'>(() => restoredViewSnapshot?.salesReportFilter || 'all');
  const [expandedCustomerCategory, setExpandedCustomerCategory] = useState<'priority' | 'recovery' | 'verified' | 'unverified' | 'blocked'>(() => restoredViewSnapshot?.expandedCustomerCategory || 'priority');
  const [searchValue, setSearchValue] = useState<DailyCallSearch>(() => restoredViewSnapshot?.searchValue || { customer: '', phone: '', contact: '', agent: '' });
  const [debouncedSearch, setDebouncedSearch] = useState<DailyCallSearch>(() => restoredViewSnapshot?.searchValue || { customer: '', phone: '', contact: '', agent: '' });
  const [sortField, setSortField] = useState<'priority' | 'lastContact' | 'lastPurchase' | 'salesValue'>(() => restoredViewSnapshot?.sortField || 'priority');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(() => restoredViewSnapshot?.sortDirection || 'desc');
  const [readActivityIds, setReadActivityIds] = useState<Set<string>>(() => new Set());
  const [openClientLists, setOpenClientLists] = useState<Record<ClientListKey, boolean>>(() => restoredViewSnapshot?.openClientLists || ({
    active: false,
    inactivePositive: false,
    prospectivePositive: false
  }));
  const [summaryCollapsed, setSummaryCollapsed] = useState(() => restoredViewSnapshot?.summaryCollapsed || false);
  const [density, setDensity] = useState<DensityMode>(() => restoredViewSnapshot?.density || 'compact');
  const [activeTab, setActiveTab] = useState<'master' | 'today' | 'activity'>(() => restoredViewSnapshot?.activeTab || 'master');
  const [detailsPanelOpen, setDetailsPanelOpen] = useState(() => restoredViewSnapshot?.detailsPanelOpen || false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(() => restoredViewSnapshot?.selectedClientId || null);
  const closeVipSummary = useCallback(() => {
    const historyState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    if (ownsVipSummaryHistoryEntry.current && historyState[DAILY_CALL_VIP_SUMMARY_HISTORY_KEY] === true) {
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
    if (currentState[DAILY_CALL_VIP_SUMMARY_HISTORY_KEY] !== true) {
      window.history.pushState({ ...currentState, [DAILY_CALL_VIP_SUMMARY_HISTORY_KEY]: true }, '', window.location.href);
    }
    ownsVipSummaryHistoryEntry.current = true;
  }, [selectedVipSummary]);

  useEffect(() => {
    const syncVipSummaryWithHistory = (event: PopStateEvent) => {
      const historyState = event.state && typeof event.state === 'object'
        ? event.state as Record<string, unknown>
        : {};
      const isSummaryOpen = historyState[DAILY_CALL_VIP_SUMMARY_HISTORY_KEY] === true;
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
      const focusableElements = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusableElements.length) {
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
  const [pendingInitialActivityRef, setPendingInitialActivityRef] = useState<string | undefined>(undefined);
  const [showContactDetails, setShowContactDetails] = useState(() => restoredViewSnapshot?.showContactDetails || false);
  const [fullDetailsContact, setFullDetailsContact] = useState<Contact | null>(null);
  const [fullDetailsLoading, setFullDetailsLoading] = useState(false);
  const [fullDetailsError, setFullDetailsError] = useState<string | null>(null);
  const [showIncidentReportModal, setShowIncidentReportModal] = useState(false);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [addCustomerKind, setAddCustomerKind] = useState<'customer' | 'prospect' | 'verifiedProspect'>('prospect');
  const [isFiltering, setIsFiltering] = useState(false);
  const [masterViewportHeight, setMasterViewportHeight] = useState(420);
  const masterViewportWrapperRef = useRef<HTMLDivElement | null>(null);
  const masterScrollRef = useRef<HTMLDivElement | null>(null);
  const viewScrollRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollAppliedRef = useRef(false);
  const selectionInitializedRef = useRef(false);
  const pendingFilterSnapshotRef = useRef<{ scrollTop: number; selectedClientId: string | null } | null>(null);
  const isFetchingSnapshotRef = useRef(false);
  const snapshotAbortControllerRef = useRef<AbortController | null>(null);
  const mountedRouteHashRef = useRef(typeof window === 'undefined' ? '' : window.location.hash);
  const viewSnapshotRef = useRef<DailyCallViewSnapshot | null>(null);
  viewSnapshotRef.current = {
    activeTab,
    colorFilter,
    density,
    detailsPanelOpen,
    expandedCustomerCategory,
    masterScrollTop: masterScrollRef.current?.scrollTop || restoredViewSnapshot?.masterScrollTop || 0,
    noPurchaseOnly,
    openClientLists,
    provinceFilter,
    repFilter,
    salesReportFilter,
    scrollTop: viewScrollRef.current?.scrollTop || restoredViewSnapshot?.scrollTop || 0,
    showContactDetails,
    searchValue,
    selectedClientId,
    sortDirection,
    sortField,
    statusFilters,
    summaryCollapsed,
  };

  useEffect(() => {
    if (!restoredViewSnapshot) return;
    try {
      window.sessionStorage.removeItem(dailyCallSnapshotKey(currentUser?.id, initialSelectedDate));
    } catch {
      // Ignore unavailable session storage; the in-memory snapshot is enough for this visit.
    }
  }, [currentUser?.id, initialSelectedDate, restoredViewSnapshot]);

  useEffect(() => () => {
    if (window.location.hash === mountedRouteHashRef.current || !viewSnapshotRef.current) return;
    try {
      window.sessionStorage.setItem(
        dailyCallSnapshotKey(currentUser?.id, initialSelectedDate),
        JSON.stringify({
          ...viewSnapshotRef.current,
          scrollTop: viewScrollRef.current?.scrollTop || 0,
          masterScrollTop: masterScrollRef.current?.scrollTop || 0,
        })
      );
    } catch {
      // The board still works when session storage is unavailable.
    }
  }, [currentUser?.id, initialSelectedDate]);

  useEffect(() => {
    if (!restoredViewSnapshot || !hasLoadedData || restoredScrollAppliedRef.current) return;
    restoredScrollAppliedRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      if (viewScrollRef.current) viewScrollRef.current.scrollTop = restoredViewSnapshot.scrollTop || 0;
      if (masterScrollRef.current) masterScrollRef.current.scrollTop = restoredViewSnapshot.masterScrollTop || 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hasLoadedData, restoredViewSnapshot]);

  const buildSalesInquiryPayload = useCallback((contactId?: string) => {
    const targetContactId = contactId || selectedClientId || undefined;
    return {
      ...(targetContactId ? { contactId: targetContactId } : {}),
      prefillToken: Date.now().toString(),
      openMode: 'new'
    };
  }, [selectedClientId]);

  const handleOpenSalesInquiry = useCallback((contactId?: string) => {
    if (!canAdd) return;
    const targetContactId = contactId || selectedClientId || undefined;
    const targetContact = contacts.find((contact) => contact.id === targetContactId);
    if (targetContact && isBlockedContact(targetContact)) {
      addToast({
        type: 'warning',
        title: 'Do not contact',
        description: `${DO_NOT_CONTACT_LABEL}. Sales inquiries cannot be created for this customer.`,
        durationMs: 5000,
      });
      return;
    }
    navigateWorkflow('sales-transaction-sales-inquiry', buildSalesInquiryPayload(contactId));
  }, [addToast, buildSalesInquiryPayload, canAdd, contacts, selectedClientId]);

  const notifyDoNotContact = useCallback((contact: Contact) => {
    addToast({
      type: 'warning',
      title: 'Do not contact',
      description: `${contact.company} is ${DO_NOT_CONTACT_LABEL}. Contact actions are disabled.`,
      durationMs: 5000,
    });
  }, [addToast]);

  const agentDataName = currentUser?.full_name?.trim() || null;
  const agentDisplayName = useMemo(() => {
    if (currentUser?.full_name?.trim()) {
      return currentUser.full_name.trim();
    }
    if (currentUser?.email) {
      const prefix = currentUser.email.split('@')[0];
      if (prefix) return prefix;
    }
    return 'Sales Agent';
  }, [currentUser]);
  const isSalesAgent = Boolean(currentUser?.role && currentUser.role.toLowerCase().includes('agent'));
  const canCreateCustomer = isMasterUserAccount(currentUser);
  const dataUnavailable = !loading && !hasLoadedData;

  const toggleClientList = useCallback((listKey: ClientListKey) => {
    setOpenClientLists((previous) => ({
      ...previous,
      [listKey]: !previous[listKey]
    }));
  }, []);

  const loadAgentData = useCallback(async () => {
    if (!agentDataName || !isSalesAgent) {
      return;
    }
    if (isFetchingSnapshotRef.current) {
      setLoading(true);
      return;
    }
    isFetchingSnapshotRef.current = true;

    snapshotAbortControllerRef.current?.abort();
    const controller = new AbortController();
    snapshotAbortControllerRef.current = controller;

    setLoading(true);
    try {
      const snapshot = await fetchAgentSnapshotForDailyCall(currentUser?.id || '', { signal: controller.signal });
      if (controller.signal.aborted || snapshotAbortControllerRef.current !== controller) {
        return;
      }
      const teamScopedContacts = snapshot.contacts.map(toContactModel);

      setContacts(teamScopedContacts);
      setMasterListRows(snapshot.masterList || []);
      setDoNotContactCustomers(snapshot.doNotContactCustomers || []);
      setBookmarkedContactId(snapshot.bookmarkedContactId || null);
      setCallLogs(snapshot.callLogs.filter((log) => log.agent_name === agentDataName));
      setInquiries(snapshot.inquiries);
      setPurchases(snapshot.purchases);
      setTeamMessages(snapshot.teamMessages.filter((message) => message.is_from_owner));
      setLoadError(null);
      setHasLoadedData(true);
      const contactIds = teamScopedContacts.map((contact) => contact.id);
      void fetchDailySubmittedSalesReportContactIds(contactIds, toLocalDateKey(selectedReferenceDate))
        .then((reportedIds) => {
          if (!controller.signal.aborted) setDailySalesReportContactIds(reportedIds);
        })
        .catch(() => {
          if (!controller.signal.aborted) setDailySalesReportContactIds(new Set());
        });
      void fetchSalesReportDirectoryState(contactIds)
        .then(({ unreadByContact, reportedContactIds }) => {
          // finally clears snapshotAbortControllerRef before this microtask; only honor abort.
          if (controller.signal.aborted) {
            return;
          }
          setSalesReportUnreadByContact(unreadByContact);
          setSalesReportContactIds(reportedContactIds);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSalesReportUnreadByContact({});
            setSalesReportContactIds(new Set());
          }
        });
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        return;
      }
      console.error('Error loading daily call monitoring data', error);
      setLoadError('Call activity could not be loaded. Please try again.');
    } finally {
      const isLatestRequest = snapshotAbortControllerRef.current === controller;
      if (!isLatestRequest) {
        return;
      }
      isFetchingSnapshotRef.current = false;
      snapshotAbortControllerRef.current = null;
      setLoading(false);
    }
  }, [agentDataName, currentUser?.id, isSalesAgent, selectedReferenceDate]);

  // Handle initialContactId from navigation (e.g., notification click)
  useEffect(() => {
    if (!initialContactId || contacts.length === 0) return;
    const contactExists = contacts.some((c) => c.id === initialContactId);
    if (contactExists) {
      setSelectedClientId(initialContactId);
      setDetailsPanelOpen(true);
      if (initialActivityRef) {
        setPendingInitialActivityRef(initialActivityRef);
      }
    }
  }, [initialContactId, contacts, initialActivityRef]);

  useEffect(() => {
    if (!agentDataName || !isSalesAgent) {
      setLoading(false);
      return;
    }
    loadAgentData();
  }, [agentDataName, isSalesAgent, loadAgentData]);

  useEffect(() => {
    return () => {
      const activeController = snapshotAbortControllerRef.current;
      if (activeController) {
        activeController.abort();
      }
      snapshotAbortControllerRef.current = null;
      isFetchingSnapshotRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!agentDataName || !isSalesAgent) return;
    const unsubscribe = subscribeToDailyCallMonitoringUpdates({
      onUpdate: () => { /* polling disabled — snapshot is loaded once on mount */ },
    });
    return () => {
      unsubscribe();
    };
  }, [agentDataName, isSalesAgent, loadAgentData]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch({
        customer: searchValue.customer.trim().toLowerCase(),
        phone: searchValue.phone.trim(),
        contact: searchValue.contact.trim().toLowerCase(),
        agent: searchValue.agent.trim().toLowerCase(),
      });
    }, 600);
    return () => clearTimeout(handler);
  }, [searchValue]);

  const handleOpenCallContact = useCallback(async (contact: Contact) => {
    if (isBlockedContact(contact)) {
      notifyDoNotContact(contact);
      return;
    }
    try {
      await claimCustomerCallForDailyCall(contact.id);
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'This customer is unavailable for calling.' });
      return;
    }
    setCallContact(contact);
    setCallContactLoading(true);

    void fetchContactById(contact.id)
      .then((fullContact) => {
        if (fullContact) setCallContact(fullContact);
      })
      .catch((error) => {
        console.error('Error loading contact details:', error);
        addToast({ type: 'error', message: 'Full contact details could not be loaded.' });
      })
      .finally(() => setCallContactLoading(false));
  }, [addToast, notifyDoNotContact]);

  const handleDialRequest = useCallback(async (phone: string) => {
    if (!phone || !callContact) return;

    // Split numbers and let user pick if there are multiple
    const numbers = phone.split('/').map(n => n.trim()).filter(Boolean);

    if (numbers.length > 1) {
      setCallNumberOptions(numbers);
      return;
    }

    try {
      addToast({ type: 'info', message: `Queueing call to ${numbers[0]}...` });
      const result = await queueCallRequest(numbers[0], callContact.id);
      if (result.queued) {
        addToast({ type: 'success', message: 'Call queued. Check your Android phone.' });
      }
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Failed to queue call.' });
    }
  }, [callContact, addToast]);

  const handleSelectNumberAndDial = useCallback(async (selectedPhone: string) => {
    if (!callContact) return;
    setCallNumberOptions(null);
    try {
      addToast({ type: 'info', message: `Queueing call to ${selectedPhone}...` });
      const result = await queueCallRequest(selectedPhone, callContact.id);
      if (result.queued) {
        addToast({ type: 'success', message: 'Call queued. Check your Android phone.' });
      }
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Failed to queue call.' });
    }
  }, [callContact, addToast]);

  const handleCloseCallContact = useCallback(async () => {
    if (!callContact) return;

    const contactId = callContact.id;
    setCallContact(null);
    try {
      await releaseCustomerCallForDailyCall(contactId);
    } catch (error) {
      console.error('Error releasing customer call claim:', error);
    }
  }, [callContact]);

  useEffect(() => {
    if (!callContact) return;
    const heartbeat = window.setInterval(() => {
      void claimCustomerCallForDailyCall(callContact.id).catch((error) => {
        console.error('Error refreshing customer call claim:', error);
      });
    }, 5 * 60 * 1000);
    return () => window.clearInterval(heartbeat);
  }, [callContact]);

  const handleSMSContact = (contact: Contact) => {
    const phoneNumber = contact.mobile || contact.phone || contact.contactPersons[0]?.mobile || contact.contactPersons[0]?.telephone;
    if (!phoneNumber) {
      addToast({ type: 'error', message: 'No phone number available for this contact' });
      return;
    }
    handleOpenSMSModal(contact);
  };

  const handleSubmitNewCustomer = useCallback(async (data: Omit<Contact, 'id'>) => {
    if (!canAdd || (!canCreateCustomer && addCustomerKind === 'customer')) return;
    const assignedName = currentUser?.full_name?.trim() || currentUser?.email || agentDisplayName;
    const payload = {
      ...data,
      salesman: assignedName,
      assignedAgent: assignedName,
      team: data.team || currentUser?.team || '',
      __salesPersonId: String(currentUser?.id || ''),
    } as Omit<Contact, 'id'> & { __salesPersonId?: string };

    try {
      const created = await createContact(payload);
      if (isPendingDuplicateProspectApproval(created)) {
        setShowAddCustomerModal(false);
        addToast({ type: 'success', title: 'Duplicate prospect submitted', description: 'It is waiting for Master User approval.', durationMs: 4000 });
        return created;
      }
      setContacts((prev) => (prev.some((contact) => contact.id === created.id) ? prev : [...prev, created]));
      await loadAgentData();
      setSelectedClientId(created.id);
      setShowAddCustomerModal(false);
      addToast({
        type: 'success',
        title: 'Customer created',
        description: 'New customer has been added to daily call monitoring.',
        durationMs: 4000,
      });
      return created;
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({
        type: 'error',
        title: 'Unable to create customer',
        description: error instanceof Error ? error.message : 'Please try again.',
        durationMs: 6000,
      });
      throw error;
    }
  }, [addCustomerKind, addToast, agentDisplayName, canAdd, canCreateCustomer, currentUser?.email, currentUser?.full_name, currentUser?.id, currentUser?.team, loadAgentData]);

  const handleEmailContact = (contact: Contact) => {
    if (isBlockedContact(contact)) {
      notifyDoNotContact(contact);
      return;
    }
    const email = contact.email || contact.contactPersons[0]?.email;
    if (!email) {
      addToast({ type: 'error', message: 'No email address available for this contact' });
      return;
    }
    window.location.href = `mailto:${email}`;
  };

  const handleOpenSMSModal = (contact: Contact) => {
    if (isBlockedContact(contact)) {
      notifyDoNotContact(contact);
      return;
    }
    setSMSRecipient(contact);
    setSMSMessage('');
    setShowSMSModal(true);
  };

  const handleSendSMS = async () => {
    if (!smsRecipient || !smsMessage.trim()) return;

    const phoneNumber = getPhoneNumber(smsRecipient);
    if (!phoneNumber) {
      addToast({ type: 'error', message: 'No phone number available for this contact' });
      return;
    }

    setSendingSMS(true);
    try {
      const createdLog = await createCallLogForDailyCall({
        contact_id: smsRecipient.id,
        agent_name: agentDataName || agentDisplayName,
        channel: 'text',
        direction: 'outbound',
        duration_seconds: 0,
        notes: smsMessage.trim(),
        outcome: 'logged' as any,
        occurred_at: new Date().toISOString(),
        next_action: null,
        next_action_due: null,
      });

      setCallLogs((previous) => [createdLog, ...previous]);
      launchProtocolLink(buildProtocolLink('sms', phoneNumber, smsMessage.trim()));
      addToast({ type: 'success', message: 'SMS app opened and activity logged.' });
      setShowSMSModal(false);
      setSMSRecipient(null);
      setSMSMessage('');
    } catch (error) {
      console.error('Error sending SMS:', error);
      addToast({ type: 'error', message: 'Failed to log SMS before opening the message app.' });
    } finally {
      setSendingSMS(false);
    }
  };

  useEffect(() => {
    if (!detailsPanelOpen || !selectedClientId) {
      setCustomerLogs([]);
      return;
    }

    let cancelled = false;
    fetchContactCustomerLogsForDailyCall(selectedClientId)
      .then((rows) => {
        if (!cancelled) {
          setCustomerLogs(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCustomerLogs([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [detailsPanelOpen, selectedClientId]);

  const handleEnableCallForwarding = (forwardingNumber: string) => {
    if (!forwardingNumber) return;

    const formattedNumber = forwardingNumber.replace(/^0/, '63');
    const forwardCode = `*21*${formattedNumber}#`;

    try {
      window.location.href = `tel:${forwardCode}`;
      setCallForwardingEnabled(true);
      setShowForwardingInput(false);
      addToast({ type: 'success', message: `Call forwarding enabled to ${forwardingNumber}` });
    } catch (error) {
      console.error('Error enabling call forwarding:', error);
      addToast({ type: 'error', message: 'Failed to enable call forwarding. Please try again.' });
    }
  };

  const handleDisableCallForwarding = () => {
    try {
      window.location.href = 'tel:#21#';
      setCallForwardingEnabled(false);
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      console.error('Error disabling call forwarding:', error);
      addToast({ type: 'error', message: 'Failed to disable call forwarding. Please try again.' });
    }
  };

  const selectedClient = useMemo(
    () => contacts.find((contact) => contact.id === selectedClientId) || null,
    [contacts, selectedClientId]
  );
  const selectedClientDoNotCall = Boolean(masterListRows.find((row) => row.id === selectedClientId)?.doNotContact);
  const selectedClientDoNotCallReason = masterListRows.find((row) => row.id === selectedClientId)?.doNotContactReason || '';
  const selectedClientBlocked = selectedClient ? isBlockedContact(selectedClient) : false;

  const handleSalesReportConversationRead = useCallback((contactId: string) => {
    setSalesReportUnreadByContact((prev) => {
      if (!prev[contactId]) return prev;
      return { ...prev, [contactId]: 0 };
    });
  }, []);

  const handleOpenFullDetails = useCallback(async (contact: Contact) => {
    setShowContactDetails(true);
    setFullDetailsContact(null);
    setFullDetailsError(null);
    setFullDetailsLoading(true);
    try {
      const profile = await fetchContactForDailyCall(contact.id);
      const fallbackContactPerson = contact.contactPersons?.find((person) => person.enabled !== false)
        || contact.contactPersons?.[0];
      const profileContactPerson = profile.contactPersons?.find((person) => person.enabled !== false)
        || profile.contactPersons?.[0];
      const mergedContactPersons = profile.contactPersons?.length
        ? profile.contactPersons.map((person) => person === profileContactPerson && fallbackContactPerson
          ? {
            ...fallbackContactPerson,
            ...person,
            name: person.name && person.name !== 'N/A' ? person.name : fallbackContactPerson.name,
            mobile: person.mobile || fallbackContactPerson.mobile,
            telephone: person.telephone || fallbackContactPerson.telephone,
            email: person.email || fallbackContactPerson.email,
            position: person.position || fallbackContactPerson.position,
          }
          : person)
        : contact.contactPersons || [];
      setFullDetailsContact({
        ...contact,
        ...profile,
        contactPersons: mergedContactPersons,
        name: profileContactPerson?.name || fallbackContactPerson?.name || profile.name || contact.name,
        mobile: profile.mobile || contact.mobile || fallbackContactPerson?.mobile || '',
        phone: profile.phone || profile.mobile || contact.phone || contact.mobile
          || fallbackContactPerson?.telephone || fallbackContactPerson?.mobile || '',
      });
    } catch (error) {
      if (shouldSuppressAuthError(error)) {
        setFullDetailsError('The full customer profile is unavailable. Showing the contact details from your list.');
        return;
      }
      console.error('Error loading full customer details:', error);
      setFullDetailsError(error instanceof Error ? error.message : 'Customer details could not be loaded.');
    } finally {
      setFullDetailsLoading(false);
    }
  }, []);

  const handleCloseFullDetails = useCallback(() => {
    setShowContactDetails(false);
    setFullDetailsContact(null);
    setFullDetailsError(null);
    setFullDetailsLoading(false);
  }, []);

  useEffect(() => {
    if (!restoredViewSnapshot?.showContactDetails || !selectedClientId || fullDetailsContact || fullDetailsLoading) return;
    const contact = contacts.find((item) => item.id === selectedClientId);
    if (contact) void handleOpenFullDetails(contact);
  }, [contacts, fullDetailsContact, fullDetailsLoading, handleOpenFullDetails, restoredViewSnapshot, selectedClientId]);

  const callContactPerson = useMemo(
    () => callContact?.contactPersons?.find((person) => person.enabled !== false) || callContact?.contactPersons?.[0] || null,
    [callContact]
  );
  const callPhoneNumber = useMemo(() => (callContact ? getPhoneNumber(callContact) : ''), [callContact]);

  const purchasesByContact = useMemo(() => {
    const map = new Map<string, Purchase[]>();
    purchases.forEach((purchase) => {
      if (!map.has(purchase.contact_id)) {
        map.set(purchase.contact_id, []);
      }
      map.get(purchase.contact_id)!.push(purchase);
    });
    map.forEach((value) => value.sort((a, b) => Date.parse(b.purchased_at) - Date.parse(a.purchased_at)));
    return map;
  }, [purchases]);

  const ledgerCurrentMonthSalesByContact = useMemo(() => {
    const map = new Map<string, number>();
    masterListRows.forEach((row) => {
      map.set(row.id, Number(row.currentMonthSales || 0));
    });
    return map;
  }, [masterListRows]);

  const ledgerLastMonthSalesByContact = useMemo(
    () => new Map(masterListRows.map((row) => [row.id, Number(row.lastMonthSales || 0)])),
    [masterListRows]
  );

  const dailyCallPurchaseDateByContact = useMemo(() => {
    const map = new Map<string, string>();
    masterListRows.forEach((row) => map.set(row.id, row.lastPurchaseDateRaw || ''));
    return map;
  }, [masterListRows]);

  const recoveryOverrideContactIds = useMemo(
    () => new Set(masterListRows.filter((row) => row.isOverridden).map((row) => row.id)),
    [masterListRows]
  );

  const ledgerAverageMonthlySalesByContact = useMemo(() => {
    const map = new Map<string, number>();
    masterListRows.forEach((row) => {
      map.set(row.id, Number(row.averageMonthlySales || 0));
    });
    return map;
  }, [masterListRows]);

  const callLogsByContact = useMemo(() => {
    const map = new Map<string, CallLogEntry[]>();
    callLogs.forEach((log) => {
      if (!map.has(log.contact_id)) {
        map.set(log.contact_id, []);
      }
      map.get(log.contact_id)!.push(log);
    });
    map.forEach((value) => value.sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)));
    return map;
  }, [callLogs]);

  const inquiriesByContact = useMemo(() => {
    const map = new Map<string, Inquiry[]>();
    inquiries.forEach((inquiry) => {
      if (!map.has(inquiry.contact_id)) {
        map.set(inquiry.contact_id, []);
      }
      map.get(inquiry.contact_id)!.push(inquiry);
    });
    map.forEach((value) => value.sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)));
    return map;
  }, [inquiries]);

  const lastContactMap = useMemo(() => {
    const map = new Map<string, string>();
    contacts.forEach((contact) => {
      if (contact.lastContactDate) {
        map.set(contact.id, contact.lastContactDate);
      }
    });
    callLogs.forEach((log) => {
      const current = map.get(log.contact_id);
      if (!current || Date.parse(log.occurred_at) > Date.parse(current)) {
        map.set(log.contact_id, log.occurred_at);
      }
    });
    inquiries.forEach((inquiry) => {
      const current = map.get(inquiry.contact_id);
      if (!current || Date.parse(inquiry.occurred_at) > Date.parse(current)) {
        map.set(inquiry.contact_id, inquiry.occurred_at);
      }
    });
    return map;
  }, [contacts, callLogs, inquiries]);

  const currentMonthPurchases = useMemo(() => getCurrentMonthPurchases(purchases, selectedReferenceDate), [purchases, selectedReferenceDate]);
  const quota = Number(currentUser?.monthly_quota || 0);
  const achievements = useMemo(
    () => currentMonthPurchases.reduce((sum, purchase) => sum + (purchase.amount || 0), 0),
    [currentMonthPurchases]
  );
  const achievementsValue = hasLoadedData ? achievements : null;
  const percentAchieved =
    achievementsValue !== null && quota > 0 ? Math.min(100, Math.round((achievementsValue / quota) * 100)) : null;
  const remainingQuota = achievementsValue !== null ? Math.max(0, quota - achievementsValue) : null;

  const noPurchaseContacts = useMemo(
    () => clientsNoPurchaseThisMonth(contacts, purchases, selectedReferenceDate),
    [contacts, purchases, selectedReferenceDate]
  );
  const noPurchaseSet = useMemo(() => new Set(noPurchaseContacts.map((contact) => contact.id)), [noPurchaseContacts]);
  const searchScopedNoPurchase = useMemo(
    () => (hasDailyCallSearch(debouncedSearch) ? noPurchaseContacts.filter((contact) => matchesDailyCallSearch(contact, debouncedSearch)) : noPurchaseContacts),
    [noPurchaseContacts, debouncedSearch]
  );

  const categorizedEntries = useMemo(() => {
    const buildEntry = (contact: Contact) => {
      const lastContact = lastContactMap.get(contact.id);
      const lastPurchase = purchasesByContact.get(contact.id)?.find((purchase) => purchase.status === 'paid')?.purchased_at;
      const totalSales = purchasesByContact
        .get(contact.id)
        ?.filter((purchase) => purchase.status === 'paid')
        .reduce((sum, purchase) => sum + purchase.amount, 0) || 0;
      return {
        contact,
        lastContact,
        lastPurchase,
        priority: calculatePriority(lastPurchase, getDaysSince(lastContact), totalSales)
      };
    };

    const positiveComment = (contact: Contact) => contact.comment?.toLowerCase().includes('positive') || false;

    return {
      active: searchScopedNoPurchase
        .filter((contact) => contact.status === CustomerStatus.ACTIVE)
        .map(buildEntry),
      inactivePositive: searchScopedNoPurchase
        .filter((contact) => contact.status === CustomerStatus.INACTIVE && positiveComment(contact))
        .map(buildEntry),
      prospectivePositive: searchScopedNoPurchase
        .filter((contact) => contact.status === CustomerStatus.PROSPECTIVE && positiveComment(contact))
        .map(buildEntry)
    };
  }, [searchScopedNoPurchase, lastContactMap, purchasesByContact]);

  const activeVirtual = useVirtualizedList(categorizedEntries.active, { viewportHeight: 300, itemHeight: 96 });
  const inactiveVirtual = useVirtualizedList(categorizedEntries.inactivePositive, { viewportHeight: 300, itemHeight: 96 });
  const prospectiveVirtual = useVirtualizedList(categorizedEntries.prospectivePositive, { viewportHeight: 300, itemHeight: 96 });

  const contactLookup = useMemo(() => {
    const map = new Map<string, Contact>();
    contacts.forEach((contact) => map.set(contact.id, contact));
    return map;
  }, [contacts]);

  const activityBase = useMemo<ActivityItem[]>(() => {
    const items: ActivityItem[] = [];
    teamMessages.forEach((message) => {
      items.push({
        id: `msg-${message.id}`,
        title: 'Owner Reply',
        message: message.message,
        timestamp: message.created_at,
        type: 'report'
      });
    });

    purchases.forEach((purchase) => {
      if (purchase.status === 'pending') {
        const company = contactLookup.get(purchase.contact_id)?.company || 'Client';
        items.push({
          id: `stock-${purchase.id}`,
          title: 'Pending Confirmation',
          message: `${company} awaiting confirmation for ₱${Math.round(purchase.amount).toLocaleString()} order`,
          timestamp: purchase.purchased_at,
          type: 'stock'
        });
      }
    });

    return items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [teamMessages, purchases, contactLookup]);

  const activityItems: ActivityItemWithRead[] = useMemo(
    () =>
      activityBase.map((item) => ({
        ...item,
        read: readActivityIds.has(item.id)
      })),
    [activityBase, readActivityIds]
  );

  const unseenActivityCount = useMemo(
    () => activityItems.filter((item) => !item.read).length,
    [activityItems]
  );

  const handleActivityRead = (id: string) => {
    setReadActivityIds((prev) => {
      const updated = new Set(prev);
      updated.add(id);
      return updated;
    });
  };

  const handleActivityReadAll = () => {
    setReadActivityIds(new Set(activityBase.map((item) => item.id)));
  };

  const availableReps = useMemo(() => {
    const reps = Array.from(new Set(contacts.map((contact) => contact.salesman)));
    return ['All', ...reps];
  }, [contacts]);

  const availableProvinces = useMemo(() => {
    const provinces = Array.from(new Set(contacts.map((contact) => contact.province).filter(Boolean)));
    return ['All', ...provinces];
  }, [contacts]);

  const statusOptions: CustomerStatus[] = [
    CustomerStatus.ACTIVE,
    CustomerStatus.INACTIVE,
    CustomerStatus.PROSPECTIVE,
    CustomerStatus.BLACKLISTED
  ];

  const statusMatchesFilter = useCallback(
    (status: CustomerStatus) => !statusFilters.length || statusFilters.includes(status),
    [statusFilters]
  );

  const baseMasterRows = useMemo<MasterRow[]>(() => {
    const rows = contacts.map((contact) => {
      const contactPurchases = purchasesByContact.get(contact.id) || [];
      const lastPaid = contactPurchases.find((purchase) => purchase.status === 'paid');
      const totalSales = contactPurchases
        .filter((purchase) => purchase.status === 'paid')
        .reduce((sum, purchase) => sum + purchase.amount, 0);
      const lastPurchase = lastPaid?.purchased_at;
      // The server master-list row is the shared Daily Call color source.
      // Snapshot transaction history can include linked order dates that do
      // not represent the last purchase date used by the Master List.
      const dailyCallStatusLastPurchase = dailyCallPurchaseDateByContact.has(contact.id)
        ? dailyCallPurchaseDateByContact.get(contact.id) || ''
        : lastPurchase;
      const listMode = isBlockedContact(contact)
        ? 'recovery'
        : isPriorityListPurchase(lastPurchase)
          ? 'priority'
          : isRecoveryListPurchase(lastPurchase)
            ? 'recovery'
            : null;
      const currentMonthSales = ledgerCurrentMonthSalesByContact.has(contact.id)
        ? ledgerCurrentMonthSalesByContact.get(contact.id)!
        : sumPaidPurchasesInMonth(contactPurchases, selectedReferenceDate);
      const lastMonthSales = ledgerLastMonthSalesByContact.has(contact.id)
        ? ledgerLastMonthSalesByContact.get(contact.id)!
        : sumPaidPurchasesInMonth(contactPurchases, new Date(selectedReferenceDate.getFullYear(), selectedReferenceDate.getMonth() - 1, 1));
      const averageMonthlySales = listMode
        ? ledgerAverageMonthlySalesByContact.has(contact.id)
          ? ledgerAverageMonthlySalesByContact.get(contact.id)!
          : averageMonthlyPaidSales(contactPurchases, listMode, selectedReferenceDate)
        : 0;
      const lastContact = lastContactMap.get(contact.id);
      const totalInteractions =
        (callLogsByContact.get(contact.id)?.length || 0) + (inquiriesByContact.get(contact.id)?.length || 0);
      const priority = calculatePriority(lastPaid?.purchased_at, getDaysSince(lastContact), totalSales);
      return {
        contact,
        priority,
        lastContact,
        lastPurchase,
        dailyCallStatusLastPurchase,
        totalSales,
        currentMonthSales,
        lastMonthSales,
        averageMonthlySales,
        totalInteractions,
        latestOutcome: callLogsByContact.get(contact.id)?.[0]?.outcome
      };
    });
    return rows;
  }, [contacts, purchasesByContact, ledgerLastMonthSalesByContact, ledgerCurrentMonthSalesByContact, ledgerAverageMonthlySalesByContact, dailyCallPurchaseDateByContact, lastContactMap, callLogsByContact, inquiriesByContact, selectedReferenceDate]);

  const masterRows = useMemo<MasterRow[]>(() => {
    const filtered = baseMasterRows.filter((row) => {
      if (!matchesDailyCallSearch(row.contact, debouncedSearch)) return false;
      if (salesReportFilter === 'reported' && !salesReportContactIds.has(row.contact.id)) return false;
      if (salesReportFilter === 'unread' && !(salesReportUnreadByContact[row.contact.id] || 0)) return false;
      return colorFilter === 'all' || getStaffPurchaseHighlight(row, selectedReferenceDate).color === colorFilter;
    });

    return filtered.sort((a, b) =>
      (b.priority - a.priority) || a.contact.company.localeCompare(b.contact.company)
    );
  }, [baseMasterRows, colorFilter, debouncedSearch, salesReportContactIds, salesReportFilter, salesReportUnreadByContact, selectedReferenceDate]);

  const customerListSummaries = useMemo(() => {
    const summarize = (
      rows: MasterRow[],
      id: 'priority' | 'recovery' | 'verified' | 'unverified' | 'blocked',
      label: string,
      note: string,
      tone: 'emerald' | 'rose' | 'blue' | 'orange' | 'red'
    ) => {
      const currentMonthSales = rows.reduce((sum, row) => sum + row.currentMonthSales, 0);
      const averageMonthlySales = rows.reduce((sum, row) => sum + row.averageMonthlySales, 0);
      const primaryMetric = id === 'priority' || id === 'recovery'
        ? currentMonthSales
        : id === 'verified' || id === 'unverified'
          ? 0
          : averageMonthlySales;
      const modalMetricLabel = id === 'priority'
        ? 'Current Month Sales'
        : id === 'verified' || id === 'unverified'
          ? 'Average Monthly Purchase'
          : 'Average Monthly Sales';
      const modalMetric = id === 'priority' ? currentMonthSales : id === 'verified' || id === 'unverified' ? 0 : averageMonthlySales;
      const potentialSales = id === 'verified'
        ? rows.length * VERIFIED_PROSPECT_POTENTIAL
        : id === 'unverified'
          ? 0
          : averageMonthlySales;
      const vipSilverRows: MasterRow[] = [];
      const vipGoldRows: MasterRow[] = [];
      for (const row of rows) {
        const tier = resolveVipDiscountLevel(row.lastMonthSales);
        if (tier === 'silver') vipSilverRows.push(row);
        if (tier === 'gold') vipGoldRows.push(row);
      }
      return {
        id,
        label,
        note,
        tone,
        rows,
        primaryMetric,
        modalMetric,
        modalMetricLabel,
        potentialSales,
        vipSilverRows,
        vipGoldRows,
        metricLabel: 'Current Month Sales',
      };
    };

    const classificationById = new Map<string, DailyCallMasterCustomerRow>(
      masterListRows.map((row) => [row.id, row])
    );
    const isMasterBlocked = (row: MasterRow) => {
      const classification = classificationById.get(row.contact.id);
      return classification
        ? classification.customerStatus === 4 || String(classification.debtType || '').trim().toLowerCase() === 'bad'
        : isBlockedContact(row.contact);
    };
    const resolveRowListCategory = (row: MasterRow) => {
      const classification = classificationById.get(row.contact.id);
      if (classification) {
        return resolveDailyCallListCategory(classification);
      }
      if (isPriorityListPurchase(row.lastPurchase)) return 'priority' as const;
      if (isRecoveryListPurchase(row.lastPurchase)) return 'recovery' as const;
      return 'no_purchase' as const;
    };
    const resolveMonitorBucket = (row: MasterRow) => {
      const classification = classificationById.get(row.contact.id);
      if (classification) return resolveDailyCallMonitorBucket(classification);

      // An older API fallback does not supply verification-audit evidence.
      // Keep its prospects actionable as Unverified, never as Verified.
      if (isMasterBlocked(row)) return 'blocked' as const;
      const listCategory = resolveRowListCategory(row);
      if (listCategory === 'priority' || listCategory === 'recovery') return listCategory;
      return isProspectContact(row.contact) ? 'unverified' as const : null;
    };
    const priorityRows = masterRows.filter((row) => resolveMonitorBucket(row) === 'priority');
    const recoveryRows = masterRows.filter((row) => resolveMonitorBucket(row) === 'recovery');
    const verifiedRows = masterRows.filter((row) => resolveMonitorBucket(row) === 'verified');
    const unverifiedRows = masterRows
      .filter((row) => resolveMonitorBucket(row) === 'unverified')
      .sort((a, b) => {
        // Sort duplicate approval prospects to the top
        const aHasDuplicate = Number(a.contact.duplicateExistingProspectId ?? 0) > 0;
        const bHasDuplicate = Number(b.contact.duplicateExistingProspectId ?? 0) > 0;
        if (aHasDuplicate && !bHasDuplicate) return -1;
        if (!aHasDuplicate && bHasDuplicate) return 1;
        // Otherwise use default priority ordering
        return (a.priority ?? 0) - (b.priority ?? 0);
      });
    const assignedBlockedRows = masterRows.filter((row) => resolveMonitorBucket(row) === 'blocked');
    const assignedBlockedIds = new Set(assignedBlockedRows.map((row) => row.contact.id));
    const searchTerm = `${debouncedSearch.customer} ${debouncedSearch.agent}`.trim();
    const companyBlockedRows: MasterRow[] = doNotContactCustomers
      .filter((customer) => !assignedBlockedIds.has(customer.id))
      .filter((customer) => !searchTerm || `${customer.shopName} ${customer.assignedTo} ${customer.assignedTeam}`.toLocaleLowerCase().includes(searchTerm))
      .map((customer) => ({
        contact: {
          id: customer.id,
          company: customer.shopName,
          salesman: customer.assignedTo,
          team: customer.assignedTeam,
          status: CustomerStatus.BLACKLISTED,
          debtType: 'Bad',
        } as Contact,
        priority: 0,
        totalSales: 0,
        currentMonthSales: 0,
        lastMonthSales: 0,
        averageMonthlySales: 0,
        totalInteractions: 0,
      }));
    const blockedRows = [...assignedBlockedRows, ...companyBlockedRows];

    return [
      summarize(priorityRows, 'priority', 'Priority List', 'Any ledger activity since October 2025 onwards', 'emerald'),
      summarize(recoveryRows, 'recovery', 'Recovery List', 'Purchase history before October 2025, with none since', 'rose'),
      summarize(verifiedRows, 'verified', 'Verified Prospects', 'Verified, awaiting first purchase', 'blue'),
      summarize(unverifiedRows, 'unverified', 'Unverified Prospects', 'No purchases yet', 'orange'),
      summarize(blockedRows, 'blocked', DO_NOT_CONTACT_LABEL, 'View only — no contact or sales inquiry', 'red'),
    ];
  }, [debouncedSearch, doNotContactCustomers, masterListRows, masterRows]);

  const totalPotentialSales = useMemo(() => masterListRows.reduce((total, row) => {
    const bucket = resolveDailyCallMonitorBucket(row);
    if (bucket === 'priority' || bucket === 'recovery' || bucket === 'blocked') {
      return total + row.averageMonthlySales;
    }
    if (bucket === 'verified') return total + VERIFIED_PROSPECT_POTENTIAL;
    return total;
  }, 0), [masterListRows]);
  useEffect(() => {
    if (!masterRows.length) {
      if (selectedClientId !== null) {
        setSelectedClientId(null);
      }
      return;
    }
    if (selectedClientId === null) {
      if (!selectionInitializedRef.current) {
        selectionInitializedRef.current = true;
        setSelectedClientId(masterRows[0].contact.id);
      }
      return;
    }
    // Don't reset selection/scroll if selected client still exists in filtered results
    // This prevents the "page reload" feeling when searching
    if (!masterRows.some((row) => row.contact.id === selectedClientId)) {
      setSelectedClientId(null);
      // Only reset scroll if the change wasn't due to search filtering
      // (i.e., if other filters changed)
    }
  }, [masterRows, selectedClientId]);

  useEffect(() => {
    const wrapper = masterViewportWrapperRef.current;
    if (!wrapper) return;

    const updateHeight = () => {
      const measuredHeight = wrapper.clientHeight;
      if (measuredHeight > 0) {
        setMasterViewportHeight(Math.max(320, Math.floor(measuredHeight)));
        return;
      }

      const rect = wrapper.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
      const availableHeight = Math.max(320, Math.floor(viewportHeight - rect.top));
      setMasterViewportHeight(availableHeight);
    };

    updateHeight();
    window.addEventListener('resize', updateHeight);
    const observer = new ResizeObserver(updateHeight);
    observer.observe(wrapper);
    return () => {
      window.removeEventListener('resize', updateHeight);
      observer.disconnect();
    };
  }, []);

  const selectedTimeline = useMemo(() => {
    if (!selectedClientId) return [];
    const calls = (callLogsByContact.get(selectedClientId) || []).map((log) => ({
      id: `call-${log.id}`,
      type: 'call' as const,
      channel: log.channel as 'voice' | 'text',
      direction: log.direction as 'inbound' | 'outbound',
      outcome: log.outcome,
      title: log.channel === 'text' ? 'SMS Touch' : 'Call',
      occurred_at: log.occurred_at,
      detail: log.notes,
      meta: `${log.channel === 'text' ? 'SMS' : 'Voice'} • ${log.direction === 'inbound' ? 'Inbound' : 'Outbound'} • ${log.outcome ? log.outcome.replace('_', ' ') : 'Logged'}`
    }));
    const inquiryEvents = (inquiriesByContact.get(selectedClientId) || []).map((inquiry) => ({
      id: `inq-${inquiry.id}`,
      type: 'inquiry' as const,
      title: 'Inquiry',
      occurred_at: inquiry.occurred_at,
      detail: inquiry.notes || inquiry.title,
      meta: `via ${inquiry.channel}`
    }));

    return [...calls, ...inquiryEvents].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  }, [selectedClientId, callLogsByContact, inquiriesByContact]);

  const filteredTimeline = useMemo(() => {
    if (historyTab === 'all') return selectedTimeline;
    return selectedTimeline.filter((event) => {
      if (historyTab === 'calls') return event.type === 'call' && event.channel === 'voice';
      if (historyTab === 'sms') return event.type === 'call' && event.channel === 'text';
      return true;
    });
  }, [selectedTimeline, historyTab]);

  const statusUpdateLogs = useMemo(
    () => customerLogs.filter((entry) => entry.entry_type === 'Status'),
    [customerLogs]
  );

  const doNotContactStatusLog = useMemo(
    () => statusUpdateLogs.find((entry) => entry.status === 'Do Not Contact' && entry.note?.trim()),
    [statusUpdateLogs]
  );

  const todayStart = useMemo(() => {
    const start = new Date(selectedReferenceDate);
    start.setHours(0, 0, 0, 0);
    return start;
  }, [selectedReferenceDate]);
  const tomorrowStart = useMemo(() => {
    const end = new Date(todayStart);
    end.setDate(end.getDate() + 1);
    return end;
  }, [todayStart]);
  const monthStart = useMemo(() => getStartOfMonth(selectedReferenceDate), [selectedReferenceDate]);
  const nextMonthStart = useMemo(() => getStartOfNextMonth(selectedReferenceDate), [selectedReferenceDate]);

  const callsToday = useMemo(
    () => countCallLogsInRange(callLogs, todayStart, tomorrowStart),
    [callLogs, todayStart, tomorrowStart]
  );

  const smsToday = useMemo(
    () => countCallLogsByChannelInRange(callLogs, 'text', todayStart, tomorrowStart),
    [callLogs, todayStart, tomorrowStart]
  );

  const clientsContactedToday = useMemo(
    () => countUniqueContactsInRange(callLogs, inquiries, todayStart, tomorrowStart),
    [callLogs, inquiries, todayStart, tomorrowStart]
  );

  const callsThisMonth = useMemo(
    () => countCallLogsInRange(callLogs, monthStart, nextMonthStart),
    [callLogs, monthStart, nextMonthStart]
  );

  const contactsThisMonth = useMemo(
    () => countUniqueContactsInRange(callLogs, inquiries, monthStart, nextMonthStart),
    [callLogs, inquiries, monthStart, nextMonthStart]
  );
  const conversionRate = useMemo(
    () => (contactsThisMonth ? Math.round((currentMonthPurchases.length / contactsThisMonth) * 100) : 0),
    [contactsThisMonth, currentMonthPurchases]
  );

  const followUpsDue = useMemo(
    () =>
      callLogs.filter(
        (log) =>
          log.outcome === 'follow_up' &&
          log.next_action_due &&
          Date.parse(log.next_action_due) <= selectedReferenceDate.getTime()
      ).length,
        [callLogs, selectedReferenceDate]
  );
  const callOutcomeBreakdown = useMemo(() => {
    const counts = countCallOutcomes(callLogs);
    return [
      { name: 'Positive', value: counts.positive },
      { name: 'Follow-up', value: counts.follow_up },
      { name: 'Negative', value: counts.negative },
      { name: 'Other', value: counts.other }
    ];
  }, [callLogs]);

  const perClientHistory = useMemo(() => {
    return contacts
      .map((contact) => {
        const logs = callLogsByContact.get(contact.id) || [];
        const followUps = logs.filter((log) => log.outcome === 'follow_up').length;
        const positive = logs.filter((log) => log.outcome === 'positive').length;
        const total = logs.length + (inquiriesByContact.get(contact.id)?.length || 0);
        return {
          contact,
          total,
          positive,
          followUps,
          lastInteraction: lastContactMap.get(contact.id)
        };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 4);
  }, [contacts, callLogsByContact, inquiriesByContact, lastContactMap]);

  const toggleStatusFilter = useCallback((status: CustomerStatus) => {
    pendingFilterSnapshotRef.current = {
      scrollTop: masterScrollRef.current?.scrollTop || 0,
      selectedClientId
    };
    setIsFiltering(true);
    React.startTransition(() => {
      setStatusFilters((prev) => {
        if (prev.includes(status)) {
          return prev.filter((item) => item !== status);
        }
        return [...prev, status];
      });
    });
  }, [selectedClientId]);

  const densityConfig = getDensityConfig(density);
  const tableRowHeight = getRowHeight(density);
  const masterVirtual = useVirtualizedList(masterRows, {
    viewportHeight: masterViewportHeight,
    itemHeight: tableRowHeight,
    overscan: 6
  });

  const handleMasterTableScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    masterVirtual.handleScroll(event);
  }, [masterVirtual]);

  const handleSelectClient = useCallback((contactId: string) => {
    if (!detailsPanelOpen) {
      window.history.pushState(
        { ...createWorkflowHistoryState(window.location.hash), __jamesDailyCallDetail: { contactId, fullDetails: isSalesAgent } },
        '',
        window.location.href
      );
    }
    setSelectedClientId(contactId);
    setDetailsPanelOpen(true);
    const contact = contacts.find((item) => item.id === contactId);
    if (isSalesAgent && contact) {
      void handleOpenFullDetails(contact);
    }
  }, [contacts, detailsPanelOpen, handleOpenFullDetails, isSalesAgent]);

  const closeClientDetails = useCallback(() => {
    const state = window.history.state as { __jamesDailyCallDetail?: { contactId?: string } } | null;
    if (state?.__jamesDailyCallDetail) {
      window.history.back();
      return;
    }
    setDetailsPanelOpen(false);
  }, []);

  useEffect(() => {
    const syncDetailsFromHistory = (event: PopStateEvent) => {
      const state = event.state as { __jamesDailyCallDetail?: { contactId?: string; fullDetails?: boolean } } | null;
      const detail = state?.__jamesDailyCallDetail;
      const contactId = detail?.contactId;
      if (contactId) {
        setSelectedClientId(contactId);
        setDetailsPanelOpen(true);
        if (detail?.fullDetails) {
          const contact = contacts.find((item) => item.id === contactId);
          if (contact && fullDetailsContact?.id !== contactId) void handleOpenFullDetails(contact);
        }
      } else {
        setDetailsPanelOpen(false);
        handleCloseFullDetails();
      }
    };
    window.addEventListener('popstate', syncDetailsFromHistory);
    return () => window.removeEventListener('popstate', syncDetailsFromHistory);
  }, [contacts, fullDetailsContact?.id, handleCloseFullDetails, handleOpenFullDetails]);

  const handleSetCallBookmark = useCallback(async (contactId: string | null) => {
    if (savingBookmark) return;
    setSavingBookmark(true);
    try {
      const savedContactId = await setDailyCallBookmark(contactId);
      setBookmarkedContactId(savedContactId);
      const customerName = masterRows.find((row) => row.contact.id === savedContactId)?.contact.company;
      addToast({
        type: 'success',
        title: savedContactId ? 'Calling stop saved' : 'Calling stop cleared',
        description: savedContactId && customerName ? `Stop after ${customerName}.` : undefined,
        durationMs: 3500,
      });
    } catch (error) {
      addToast({
        type: 'error',
        title: 'Could not save calling stop',
        description: error instanceof Error ? error.message : 'Please try again.',
        durationMs: 5000,
      });
    } finally {
      setSavingBookmark(false);
    }
  }, [addToast, masterRows, savingBookmark]);

  const handleToggleDoNotCall = useCallback(async (contactId: string) => {
    if (!canManageDoNotCall || savingDoNotCallId) return;
    const currentRow = masterListRows.find(row => row.id === contactId);
    if (!currentRow?.doNotContact) {
      setDoNotCallReason('');
      setDoNotCallCustomReason('');
      setPendingDoNotCallContact({ id: contactId, company: currentRow?.shopName || contacts.find(contact => contact.id === contactId)?.company || 'Customer' });
      return;
    }
    setSavingDoNotCallId(contactId);
    try {
      await setDailyCallDoNotContactFlag(contactId, false);
      setMasterListRows(rows => rows.map(row => row.id === contactId ? { ...row, doNotContact: false, doNotContactReason: '' } : row));
      addToast({ type: 'success', title: 'Do Not Call removed', description: 'The customer flag was updated.' });
    } catch {
      addToast({ type: 'error', title: 'Unable to update Do Not Call', description: 'Please try again.' });
    } finally {
      setSavingDoNotCallId(null);
    }
  }, [addToast, canManageDoNotCall, contacts, masterListRows, savingDoNotCallId]);

  const handleConfirmDoNotCall = useCallback(async () => {
    const reason = doNotCallReason === 'Other reasons' ? doNotCallCustomReason.trim() : doNotCallReason;
    if (!canManageDoNotCall || !pendingDoNotCallContact || savingDoNotCallId || !reason.trim()) return;
    const { id, company } = pendingDoNotCallContact;
    setSavingDoNotCallId(id);
    try {
      await setDailyCallDoNotContactFlag(id, true, reason, doNotCallReason);
      setMasterListRows(rows => rows.map(row => row.id === id ? { ...row, doNotContact: true, doNotContactReason: reason } : row));
      setPendingDoNotCallContact(null);
      setDoNotCallReason('');
      setDoNotCallCustomReason('');
      let reportEntryFailed = false;
      try {
        await sendSalesReportMessage({
          contactId: id,
          body: `Do Not Call\nReason: ${reason}`,
          senderName: currentUser?.full_name || currentUser?.email || 'Staff',
        });
      } catch {
        reportEntryFailed = true;
      }
      await loadAgentData();
      addToast({
        type: reportEntryFailed ? 'warning' : 'success',
        title: reportEntryFailed ? 'Do Not Call marked; report entry missing' : 'Do Not Call marked',
        description: reportEntryFailed
          ? `${company} was marked, but its reason could not be added to Agent Sales Report.`
          : `${company} was updated and the reason was added to Agent Sales Report.`,
      });
    } catch {
      addToast({ type: 'error', title: 'Unable to update Do Not Call', description: 'Please try again.' });
    } finally {
      setSavingDoNotCallId(null);
    }
  }, [addToast, canManageDoNotCall, currentUser?.email, currentUser?.full_name, doNotCallCustomReason, doNotCallReason, loadAgentData, pendingDoNotCallContact, savingDoNotCallId]);

  const handleConfirmBulkDoNotCall = useCallback(async () => {
    const reason = bulkBlacklistReason === 'Other reasons' ? bulkBlacklistCustomReason.trim() : bulkBlacklistReason;
    const contactIds = Array.from(selectedForBlacklist);
    if (!canManageDoNotCall || contactIds.length === 0 || !reason.trim() || savingBulkBlacklist) return;
    setSavingBulkBlacklist(true);
    try {
      const markedCount = await setDailyCallDoNotContactFlagsBulk(contactIds, reason, bulkBlacklistReason);
      const reportResults = await Promise.allSettled(contactIds.map((contactId) =>
        sendSalesReportMessage({
          contactId,
          body: `Do Not Call\nReason: ${reason}`,
          senderName: currentUser?.full_name || currentUser?.email || 'Staff',
        })));
      const reportFailureCount = reportResults.filter((result) => result.status === 'rejected').length;
      setMasterListRows(rows => rows.map(row => selectedForBlacklist.has(row.id)
        ? { ...row, doNotContact: true, doNotContactReason: reason }
        : row));
      setSelectedForBlacklist(new Set());
      setBulkBlacklistDialogOpen(false);
      setBulkBlacklistReason('');
      setBulkBlacklistCustomReason('');
      await loadAgentData();
      addToast({
        type: reportFailureCount ? 'warning' : 'success',
        title: reportFailureCount ? 'Do Not Call applied; some report entries are missing' : 'Do Not Call applied',
        description: reportFailureCount
          ? `${markedCount} customer${markedCount === 1 ? '' : 's'} were marked; ${reportFailureCount} reason${reportFailureCount === 1 ? '' : 's'} could not be added to Agent Sales Report.`
          : `${markedCount} customer${markedCount === 1 ? '' : 's'} were marked and the shared reason was added to Agent Sales Report.`,
      });
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to update Do Not Call', description: error instanceof Error ? error.message : 'Please try again.' });
    } finally {
      setSavingBulkBlacklist(false);
    }
  }, [addToast, bulkBlacklistCustomReason, bulkBlacklistReason, canManageDoNotCall, currentUser?.email, currentUser?.full_name, loadAgentData, savingBulkBlacklist, selectedForBlacklist]);

  const handleMasterRowCall = useCallback((contact: Contact) => {
    handleOpenCallContact(contact);
  }, [handleOpenCallContact]);

  const handleMasterRowSMS = useCallback((contact: Contact) => {
    handleOpenSMSModal(contact);
  }, [handleOpenSMSModal]);

  const handleRequestProspectVerification = useCallback(async (contact: Contact) => {
    if (!canEdit) return;
    try {
      await updateContact(contact.id, {
        status: CustomerStatus.PROSPECTIVE,
        verification: 'Pending Verification',
      });
      setContacts((prev) => prev.map((item) =>
        item.id === contact.id
          ? { ...item, status: CustomerStatus.PROSPECTIVE, verification: 'Pending Verification' }
          : item
      ));
      await loadAgentData();
      addToast({
        type: 'success',
        title: 'Verification requested',
        description: `${contact.company} was sent to Master User for verification.`,
        durationMs: 4000,
      });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({
        type: 'error',
        title: 'Unable to request verification',
        description: error instanceof Error ? error.message : 'Please try again.',
        durationMs: 6000,
      });
    }
  }, [addToast, canEdit, loadAgentData]);

  useEffect(() => {
    if (!isFiltering) return;
    const snapshot = pendingFilterSnapshotRef.current;
    if (!snapshot) return;

    const frameId = requestAnimationFrame(() => {
      const selectedStillVisible = snapshot.selectedClientId
        ? masterRows.some((row) => row.contact.id === snapshot.selectedClientId)
        : false;
      const scrollNode = masterScrollRef.current;

      if (selectedStillVisible && scrollNode) {
        const selectedIndex = masterRows.findIndex((row) => row.contact.id === snapshot.selectedClientId);
        const selectedTop = Math.max(0, selectedIndex * tableRowHeight);
        const selectedBottom = selectedTop + tableRowHeight;
        const viewportTop = snapshot.scrollTop;
        const viewportBottom = viewportTop + masterViewportHeight;
        let nextTop = snapshot.scrollTop;

        if (selectedTop < viewportTop || selectedBottom > viewportBottom) {
          nextTop = Math.max(0, selectedTop - Math.max(0, (masterViewportHeight - tableRowHeight) / 2));
        }

        scrollNode.scrollTo({
          top: nextTop,
          behavior: Math.abs(nextTop - snapshot.scrollTop) > tableRowHeight * 2 ? 'smooth' : 'auto'
        });
      } else if (scrollNode) {
        const maxValidScrollTop = Math.max(0, masterRows.length * tableRowHeight - masterViewportHeight);
        scrollNode.scrollTop = maxValidScrollTop;
      }

      pendingFilterSnapshotRef.current = null;
      setIsFiltering(false);
    });

    return () => cancelAnimationFrame(frameId);
  }, [isFiltering, statusFilters, masterRows, masterViewportHeight, tableRowHeight]);

  if (!currentUser) {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center shadow-sm max-w-md">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-800 dark:text-white">Sign in to continue</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Please sign in with your sales agent account to view daily call monitoring insights.
          </p>
        </div>
      </div>
    );
  }

  if (!isSalesAgent) {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center shadow-sm max-w-md">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-800 dark:text-white">Sales agent view</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            The Daily Call Monitoring workspace is tailored for sales agents. Switch to the live owner view to monitor the entire team.
          </p>
        </div>
      </div>
    );
  }

  if (!agentDataName) {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center shadow-sm max-w-md">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-800 dark:text-white">Profile Required</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Please make sure your profile includes your full name so we can match assigned accounts for {agentDisplayName}.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <CustomLoadingSpinner label="Loading" />
      </div>
    );
  }

  const summaryToneClasses = {
    emerald: {
      card: 'border-emerald-200 bg-emerald-50/60',
      title: 'text-emerald-700',
      icon: 'bg-emerald-600',
      value: 'text-emerald-700',
    },
    rose: {
      card: 'border-rose-200 bg-rose-50/60',
      title: 'text-rose-700',
      icon: 'bg-rose-600',
      value: 'text-rose-700',
    },
    blue: {
      card: 'border-blue-200 bg-blue-50/60',
      title: 'text-blue-700',
      icon: 'bg-blue-600',
      value: 'text-blue-700',
    },
    orange: {
      card: 'border-orange-200 bg-orange-50/60',
      title: 'text-orange-600',
      icon: 'bg-orange-500',
      value: 'text-orange-600',
    },
    red: {
      card: 'border-red-200 bg-red-50/60',
      title: 'text-red-700',
      icon: 'bg-[#f94449]',
      value: 'text-red-700',
    },
    slate: {
      card: 'border-slate-200 bg-slate-50/60',
      title: 'text-slate-700',
      icon: 'bg-slate-600',
      value: 'text-slate-700',
    },
  } as const;

  const bookmarkedCustomer = baseMasterRows.find(
    (row) => row.contact.id === bookmarkedContactId && !isBlockedContact(row.contact)
  );

  return (
    <div ref={viewScrollRef} className="h-full min-h-0 overflow-y-auto bg-gradient-to-b from-slate-50 via-white to-slate-100/70 text-[#10244c] dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 dark:text-white">
      <AddContactModal
        isOpen={showAddCustomerModal}
        onClose={() => setShowAddCustomerModal(false)}
        onSubmit={handleSubmitNewCustomer}
        mode="create"
        defaultVerification={addCustomerKind === 'verifiedProspect' ? 'Pending Verification' : 'Unverified'}
        title={addCustomerKind === 'verifiedProspect' ? 'Request Prospect Verification' : addCustomerKind === 'prospect' ? 'Add Prospect' : 'Add New Customer'}
        submitLabel={addCustomerKind === 'verifiedProspect' ? 'Send Verification Request' : undefined}
      />

      <div className="flex min-h-full flex-col gap-5 p-4 lg:p-6">
      <section className="grid grid-cols-2 gap-2 lg:grid-cols-3 2xl:grid-cols-5" aria-label="Daily call workspace tools">
        {([
          { key: 'quota', title: 'Monthly quota', detail: quota > 0 ? `${formatCurrency(quota)} assigned` : 'Set your target', icon: Target },
          { key: 'calls', title: 'Call activity', detail: 'Phone and hardware', icon: PhoneCall },
          { key: 'summaries', title: 'Sales summaries', detail: 'Sales and customer totals', icon: BarChart3 },
          { key: 'filters', title: 'Filters & legend', detail: 'Refine the master list', icon: Filter },
          { key: 'actions', title: 'Board actions', detail: 'Add, verify, or refresh', icon: ClipboardList },
        ] as const).map(({ key, title, detail, icon: Icon }) => (
          <button key={key} type="button" onClick={() => setActiveWorkspacePanel(key)} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-brand-blue dark:bg-blue-950/60"><Icon className="h-4 w-4" aria-hidden="true" /></span>
            <span className="min-w-0"><span className="block truncate text-xs font-bold text-slate-800 dark:text-slate-100">{title}</span><span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{detail}</span></span>
          </button>
        ))}
      </section>

      {!isSalesStaffAccount(currentUser) && (
        <article
          className="flex min-h-[78px] max-w-sm items-center justify-between rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2 text-violet-700"
          aria-label="Total Potential Sales"
          data-testid="sales-agent-total-potential-sales"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold">Total Potential Sales</p>
            <p className="mt-1 truncate text-xl font-extrabold text-slate-950">{formatCurrency(totalPotentialSales)}</p>
          </div>
          <BarChart3 className="h-6 w-6 shrink-0 text-violet-700" aria-hidden="true" />
        </article>
      )}

      {hasLoadedData && <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5" aria-label="Daily call customer category summary cards">
        {customerListSummaries.map((summary) => {
          const tone = summaryToneClasses[summary.tone];
          return (
            <article key={`${summary.id}-summary-card`} data-testid={`daily-call-summary-${summary.id}`} className={`min-w-0 rounded-xl border p-4 shadow-sm ${tone.card}`}>
              <h2 className={`text-sm font-extrabold uppercase leading-snug ${tone.title}`}>
                {summary.label} <span className="text-[11px] font-semibold normal-case">({summary.note})</span>
              </h2>
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="shrink-0 text-2xl font-extrabold tabular-nums text-[#10244c] dark:text-white">
                  {summary.rows.length}<span className="ml-1 text-xs font-semibold">Customers</span>
                </p>
                {summary.id === 'blocked' ? (
                  <div className="min-w-0 border-l border-slate-200 pl-3 text-right text-xs dark:border-slate-700">
                    <p className={`mb-1 font-bold ${tone.value}`}>View only · no contact or sales inquiry</p>
                    <dl className={tone.value}>
                      <div>
                        <dt className="text-slate-600 dark:text-slate-300">Current Month Sales</dt>
                        <dd className="font-extrabold tabular-nums">
                          {formatCurrency(summary.rows.reduce((sum, row) => sum + row.currentMonthSales, 0))}
                        </dd>
                      </div>
                      <div className="mt-1 border-t border-slate-200/80 pt-1 dark:border-slate-700">
                        <button type="button" onClick={(event) => openVipSummary({ label: summary.label, tier: 'silver', rows: summary.vipSilverRows }, event.currentTarget)} className="block w-full rounded text-left font-semibold text-amber-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-300" aria-label={`Show ${summary.vipSilverRows.length} VIP Silver customers in ${summary.label}`}>
                          VIP Silver: {summary.vipSilverRows.length}
                        </button>
                        <button type="button" onClick={(event) => openVipSummary({ label: summary.label, tier: 'gold', rows: summary.vipGoldRows }, event.currentTarget)} className="block w-full rounded text-left font-semibold text-yellow-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 dark:text-yellow-300" aria-label={`Show ${summary.vipGoldRows.length} VIP Gold customers in ${summary.label}`}>
                          VIP Gold: {summary.vipGoldRows.length}
                        </button>
                      </div>
                      <div className="mt-1">
                        <dt className="text-slate-600 dark:text-slate-300">Monthly Potential Sales</dt>
                        <dd className="font-extrabold tabular-nums">{formatCompactCurrency(summary.potentialSales)}</dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <dl className={`min-w-0 border-l border-slate-200 pl-3 text-right text-xs ${tone.value} dark:border-slate-700`}>
                    <div>
                      <dt className="text-slate-600 dark:text-slate-300">{summary.metricLabel}</dt>
                      <dd className="font-extrabold tabular-nums">
                        {summary.metricLabel === 'Current Month Sales'
                          ? formatCurrency(summary.primaryMetric)
                          : formatCompactCurrency(summary.primaryMetric)}
                      </dd>
                    </div>
                    <div className="mt-1 border-t border-slate-200/80 pt-1 dark:border-slate-700">
                      <button type="button" onClick={(event) => openVipSummary({ label: summary.label, tier: 'silver', rows: summary.vipSilverRows }, event.currentTarget)} className="block w-full rounded text-left font-semibold text-amber-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-300" aria-label={`Show ${summary.vipSilverRows.length} VIP Silver customers in ${summary.label}`}>
                        VIP Silver: {summary.vipSilverRows.length}
                      </button>
                      <button type="button" onClick={(event) => openVipSummary({ label: summary.label, tier: 'gold', rows: summary.vipGoldRows }, event.currentTarget)} className="block w-full rounded text-left font-semibold text-yellow-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 dark:text-yellow-300" aria-label={`Show ${summary.vipGoldRows.length} VIP Gold customers in ${summary.label}`}>
                        VIP Gold: {summary.vipGoldRows.length}
                      </button>
                    </div>
                    <div className="mt-1">
                      <dt className="text-slate-600 dark:text-slate-300">Potential Sales</dt>
                      <dd className="font-extrabold tabular-nums">{formatCompactCurrency(summary.potentialSales)}</dd>
                    </div>
                  </dl>
                )}
              </div>
              {summary.id === 'blocked' && <DailyCallSalesColorBreakdown compact />}
            </article>
          );
        })}
      </section>}

      {selectedVipSummary && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 px-4 py-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeVipSummary(); }}>
          <section ref={vipSummaryDialogRef} role="dialog" aria-modal="true" aria-labelledby="agent-vip-summary-title" tabIndex={-1} className="flex max-h-[min(80vh,42rem)] w-full max-w-xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{selectedVipSummary.label}</p>
                <h2 id="agent-vip-summary-title" className="text-base font-bold text-slate-900 dark:text-white">{selectedVipSummary.tier === 'silver' ? 'VIP Silver' : 'VIP Gold'} customers</h2>
              </div>
              <button ref={vipSummaryCloseButtonRef} type="button" onClick={closeVipSummary} className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800" aria-label="Close VIP customer list"><X className="h-5 w-5" /></button>
            </header>
            {selectedVipSummary.rows.length > 0 ? (
              <ul className="min-h-0 divide-y divide-slate-100 overflow-y-auto p-4 dark:divide-slate-800">
                {selectedVipSummary.rows.map((row) => (
                  <li key={row.contact.id} className="flex min-w-0 flex-col gap-1 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <span className="min-w-0 break-words text-sm font-semibold text-slate-900 dark:text-white">{row.contact.company}</span>
                    <span className="shrink-0 text-xs tabular-nums text-slate-600 dark:text-slate-300">Last month sales: {formatCurrency(row.lastMonthSales)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-slate-500">No {selectedVipSummary.tier === 'silver' ? 'VIP Silver' : 'VIP Gold'} customers in this category.</p>
            )}
          </section>
        </div>
      )}

      {activeWorkspacePanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveWorkspacePanel(null); }} onKeyDown={(event) => { if (event.key === 'Escape') setActiveWorkspacePanel(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="daily-call-tools-title" className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div><p className="text-[10px] font-bold uppercase tracking-wider text-brand-blue">Daily Call Monitoring</p><h2 id="daily-call-tools-title" className="text-lg font-extrabold text-slate-900 dark:text-white">{{ quota: 'Monthly quota', calls: 'Call activity', summaries: 'Sales summaries', filters: 'Filters & legend', actions: 'Board actions' }[activeWorkspacePanel]}</h2></div>
              <button type="button" onClick={() => setActiveWorkspacePanel(null)} aria-label="Close workspace tools" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
            </header>
            <div className="overflow-y-auto p-4 sm:p-5">
              {activeWorkspacePanel === 'quota' && <section className="flex flex-col gap-4 rounded-xl border border-blue-200 bg-blue-50/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-blue-900 dark:bg-blue-950/30" aria-label="Your monthly sales quota" data-testid="daily-call-personal-quota"><div><h3 className="mb-1 text-sm font-bold text-blue-950 dark:text-blue-100">Your monthly sales quota</h3><PersonalSalesQuotaEditor quota={quota} /><p className="mt-1 text-xs text-blue-800/80 dark:text-blue-200/80">Visible only in your Daily Call workspace</p></div>{quota > 0 ? <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm tabular-nums"><div><dt className="text-xs text-slate-600 dark:text-slate-300">Assigned quota</dt><dd className="font-bold">{formatCurrency(quota)}</dd></div><div><dt className="text-xs text-slate-600 dark:text-slate-300">Achieved this month</dt><dd className="font-bold">{achievementsValue === null ? 'Loading' : formatCurrency(achievementsValue)}</dd></div>{remainingQuota !== null && <div><dt className="text-xs text-slate-600 dark:text-slate-300">Remaining</dt><dd className="font-bold">{formatCurrency(remainingQuota)}</dd></div>}{percentAchieved !== null && <div><dt className="text-xs text-slate-600 dark:text-slate-300">Progress</dt><dd className="font-bold">{percentAchieved}%</dd></div>}</dl> : <p className="text-sm font-semibold">No monthly quota assigned</p>}</section>}
              {activeWorkspacePanel === 'calls' && <CallAccountabilityPanel
                title="Phone and hardware call activity"
                compact
                agentId={currentUser?.id}
                date={toLocalDateKey(selectedReferenceDate)}
                boardContactIds={contacts.map((contact) => contact.id)}
                reportedContactIds={[...dailySalesReportContactIds]}
              />}
              {activeWorkspacePanel === 'actions' && <div className="flex flex-wrap items-center gap-2">
                {canAdd && <button type="button" onClick={() => { setActiveWorkspacePanel(null); setAddCustomerKind('prospect'); setShowAddCustomerModal(true); }} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:w-auto"><UserPlus className="h-4 w-4" />Add Prospect</button>}
                {canEdit && <button type="button" onClick={() => { setActiveWorkspacePanel(null); setAddCustomerKind('verifiedProspect'); setShowAddCustomerModal(true); }} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 sm:w-auto"><UserCheck className="h-4 w-4" />Request Verification</button>}
                {canAdd && canCreateCustomer && <button type="button" onClick={() => { setActiveWorkspacePanel(null); setAddCustomerKind('customer'); setShowAddCustomerModal(true); }} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-blue px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 sm:w-auto"><UserPlus className="h-4 w-4" />New Customer</button>}
                <button type="button" onClick={() => { setActiveWorkspacePanel(null); void loadAgentData(); }} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh board</button>
              </div>}
              {activeWorkspacePanel === 'summaries' && <div className="space-y-4"><DailyCallSalesColorBreakdown /><section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Customer category summaries">{customerListSummaries.map((summary) => { const tone = summaryToneClasses[summary.tone]; return <article key={summary.id} className={`rounded-lg border p-4 ${tone.card}`}><h3 className={`text-xs font-extrabold uppercase ${tone.title}`}>{summary.label}</h3><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{summary.note}</p><p className="mt-3 text-2xl font-extrabold text-[#10244c] dark:text-white">{summary.rows.length}<span className="ml-1 text-xs font-semibold">customers</span></p>{summary.id === 'blocked' ? <p className={`mt-2 text-sm font-bold ${tone.value}`}>Customer identities only · no contact actions</p> : <><p className={`mt-2 text-sm font-bold ${tone.value}`}>{summary.modalMetricLabel}: {summary.modalMetricLabel === 'Current Month Sales' ? formatCurrency(summary.modalMetric) : formatCompactCurrency(summary.modalMetric)}</p><p className={`text-sm font-bold ${tone.value}`}>Potential sales: {formatCompactCurrency(summary.potentialSales)}</p></>}</article>; })}</section></div>}
              {activeWorkspacePanel === 'filters' && <div className="space-y-5"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600 dark:text-slate-300">Color status<select aria-label="Color status" value={colorFilter} onChange={(event) => setColorFilter(event.target.value as 'all' | PurchaseHighlightColor)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium dark:border-slate-700 dark:bg-slate-950"><option value="all">All color statuses</option><option value="green">Green — bought this month</option><option value="yellow">Yellow — 1 month no purchase</option><option value="purple">Purple — 2 months no purchase</option><option value="white">White — 3+ months / no purchase</option><option value="red">Red — blacklisted/rejected -do not contact</option></select></label><label className="text-xs font-bold text-slate-600 dark:text-slate-300">Agent Sales Report<select aria-label="Agent Sales Report filter" value={salesReportFilter} onChange={(event) => setSalesReportFilter(event.target.value as 'all' | 'reported' | 'unread')} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium dark:border-slate-700 dark:bg-slate-950"><option value="all">All customers</option><option value="reported">Has a sales report</option><option value="unread">Unread sales reports</option></select></label></div><div className="flex flex-wrap gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300" aria-label="Automatic purchase highlight legend"><span><i className="mr-1 inline-block h-3 w-3 rounded bg-green-500" />Bought this month</span><span><i className="mr-1 inline-block h-3 w-3 rounded bg-yellow-400" />1 month no purchase</span><span><i className="mr-1 inline-block h-3 w-3 rounded bg-purple-500" />2 months no purchase</span><span><i className="mr-1 inline-block h-3 w-3 rounded border border-slate-300 bg-white" />3+ months / no purchase</span><span><i className="mr-1 inline-block h-3 w-3 rounded bg-[#f94449]" />blacklisted/rejected -do not contact</span></div></div>}
            </div>
          </section>
        </div>
      )}

      {loadError && (
        <div className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-900 rounded-xl p-4 shadow-sm flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-500 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-rose-600 dark:text-rose-300">Unable to load call activity</p>
              <p className="text-sm text-rose-600/80 dark:text-rose-200/80">
                {loadError}
              </p>
            </div>
          </div>
          <button
            onClick={loadAgentData}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-slate-900 text-sm font-semibold text-rose-600 dark:text-rose-200 border border-rose-200 dark:border-rose-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Retry
          </button>
        </div>
      )}

      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-label="Customer board controls">
        <div className="mr-auto min-w-[150px]"><p className="text-sm font-extrabold text-[#10244c] dark:text-white">Customer board</p><p className="text-[11px] text-slate-500 dark:text-slate-400">Assigned to {agentDisplayName}{initialSelectedDate ? ` · ${new Date(`${initialSelectedDate}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: '2-digit' })}` : ''}</p></div>
        {([
          ['customer', 'Customer name'],
          ['phone', 'Phone number'],
          ['contact', 'Contact person'],
          ['agent', 'Sales agent'],
        ] as const).map(([field, label]) => (
          <label key={field} className="flex min-w-[160px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 dark:border-slate-800 dark:bg-slate-950 dark:focus-within:ring-blue-950">
            {field === 'customer' ? <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /> : null}
            <input aria-label={`Search by ${label.toLowerCase()}`} title={`Filter by ${label.toLowerCase()}`} className="min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-800 outline-none placeholder:text-slate-400 dark:text-slate-200" placeholder={label} value={searchValue[field]} onChange={(event) => setSearchValue((current) => ({ ...current, [field]: event.target.value }))} />
          </label>
        ))}
        <button type="button" onClick={() => setActiveWorkspacePanel('filters')} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"><Filter className="h-4 w-4" />Filters{colorFilter !== 'all' || salesReportFilter !== 'all' ? <span className="h-2 w-2 rounded-full bg-blue-600" aria-label="Filters active" /> : null}</button>
        <button type="button" onClick={() => navigateWorkflow('sales-reports-sales-map')} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-950/70"><MapPin className="h-4 w-4" aria-hidden="true" />Sales Map</button>
        <span className="shrink-0 text-sm font-bold text-slate-500 dark:text-slate-400">{masterRows.length} {masterRows.length === 1 ? 'customer' : 'customers'}</span>
      </section>

      {canManageDoNotCall && selectedForBlacklist.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/30" aria-live="polite">
          <span className="mr-auto text-sm font-semibold text-red-900 dark:text-red-100">{selectedForBlacklist.size} customer{selectedForBlacklist.size === 1 ? '' : 's'} selected</span>
          <button type="button" onClick={() => setSelectedForBlacklist(new Set())} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue dark:border-slate-700 dark:text-slate-200">Clear selection</button>
          <button type="button" onClick={() => setBulkBlacklistDialogOpen(true)} className="rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">Apply Do Not Call</button>
        </div>
      )}

      <section aria-label="Customer categories">
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Customer list categories">
          {customerListSummaries.map((summary) => (
            <button
              key={`${summary.id}-tab`}
              id={`${summary.id}-customer-tab`}
              type="button"
              aria-pressed={expandedCustomerCategory === summary.id}
              onClick={() => setExpandedCustomerCategory(summary.id)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue ${expandedCustomerCategory === summary.id ? 'border-blue-700 bg-blue-700 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'}`}
            >
              <span>{summary.label}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${expandedCustomerCategory === summary.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{summary.rows.length}</span>
            </button>
          ))}
        </div>
        {bookmarkedContactId && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] dark:border-emerald-900 dark:bg-emerald-950/40">
            <span className="flex min-w-0 items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-200">
              <Bookmark className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
              <span className="truncate">{bookmarkedCustomer ? `Stop after ${bookmarkedCustomer.contact.company}` : 'Calling stop saved'}</span>
            </span>
            <button type="button" onClick={() => void handleSetCallBookmark(null)} disabled={savingBookmark} className="shrink-0 rounded px-1.5 py-1 font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:text-emerald-200 dark:hover:bg-emerald-900">
              Clear
            </button>
          </div>
        )}
        <div>
        <section className="grid grid-cols-1 gap-3" aria-label="Customer category table">
        {customerListSummaries.filter((summary) => summary.id === expandedCustomerCategory).map((summary) => {
          const tone = summaryToneClasses[summary.tone];
          return (
            <article key={`${summary.id}-table`} className="flex min-w-0 min-h-[24rem] h-[min(70vh,35rem)] flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/95 motion-safe:animate-[james-fade-up_500ms_cubic-bezier(0.22,1,0.36,1)_both]">
              <h2 className="min-w-0">
                <div className="flex min-h-[58px] items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 text-left dark:border-slate-800" title={`${summary.label} (${summary.note})`}>
                  <span className={`min-w-0 truncate text-sm font-extrabold uppercase leading-tight ${tone.title}`}>
                    {summary.label} <span className="text-[10px] normal-case">({summary.note})</span>
                  </span>
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone.icon}`} aria-hidden="true" />
                </div>
              </h2>

              <div id={`${summary.id}-customer-list`} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-slate-50/50 p-2 dark:bg-slate-950/30">
                {summary.rows.length === 0 ? (
                  <div className="flex h-full min-h-[220px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white px-4 text-center text-sm font-semibold text-slate-400 dark:border-slate-800 dark:bg-slate-900">
                    {dataUnavailable ? 'Client data is unavailable. Retry loading the dashboard.' : 'No customers in this category.'}
                  </div>
                ) : (
                  <table className="w-full table-fixed border-separate border-spacing-y-2">
                    <tbody>
                      {summary.rows.map((row, index) => {
                        const highlight = getStaffPurchaseHighlight(row, selectedReferenceDate);
                        return (
                          <tr
                            key={row.contact.id}
                            className={`group ${summary.id === 'blocked' ? '' : 'cursor-pointer'}`}
                            title={highlight.label}
                            onClick={summary.id === 'blocked' ? undefined : () => handleSelectClient(row.contact.id)}
                            tabIndex={summary.id === 'blocked' ? undefined : 0}
                            onKeyDown={(event) => {
                              if (summary.id !== 'blocked' && (event.key === 'Enter' || event.key === ' ')) {
                                event.preventDefault();
                                handleSelectClient(row.contact.id);
                              }
                            }}
                          >
                            <td className="p-0">
                              {summary.id === 'blocked' ? (
                                <div className="grid w-full grid-cols-[1.25rem_minmax(0,1fr)_1.5rem] items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-left shadow-sm dark:border-red-900/70 dark:bg-red-950/20">
                                  <span className="text-[11px] font-extrabold text-slate-400">{index + 1}</span>
                                  <span className="min-w-0">
                                    <span className="block truncate text-[11px] font-extrabold uppercase leading-tight text-[#10244c] dark:text-white" title={row.contact.company}>{row.contact.company}</span>
                                    <CustomerStarIndicator customerId={row.contact.id} isStarred={row.contact.isStarred} showStar={false} />
                                    <span className="mt-0.5 block truncate text-[10px] font-semibold text-slate-600 dark:text-slate-300">Assigned to {row.contact.salesman || 'Unassigned'}{row.contact.team ? ` · ${row.contact.team}` : ''}</span>
                                    <span className="mt-1 inline-flex rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-red-800 dark:bg-red-900/50 dark:text-red-200">Blacklisted/Rejected</span>
                                  </span>
                                  {canManageDoNotCall && masterListRows.some(item => item.id === row.contact.id) && (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        void handleToggleDoNotCall(row.contact.id);
                                      }}
                                      disabled={savingDoNotCallId === row.contact.id}
                                      aria-pressed={Boolean(masterListRows.find(item => item.id === row.contact.id)?.doNotContact)}
                                      aria-label={`${masterListRows.find(item => item.id === row.contact.id)?.doNotContact ? 'Remove' : 'Mark'} ${row.contact.company} Do Not Call`}
                                      title={masterListRows.find(item => item.id === row.contact.id)?.doNotContact ? 'Remove Do Not Call' : 'Mark Do Not Call'}
                                      className={`grid h-6 w-6 place-items-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1 disabled:opacity-50 ${masterListRows.find(item => item.id === row.contact.id)?.doNotContact ? 'border-red-500 bg-red-700 text-white hover:bg-red-800' : 'border-red-300 bg-red-100 text-red-800 hover:bg-red-200 dark:border-red-700 dark:bg-red-950 dark:text-red-200'}`}
                                    >
                                      {savingDoNotCallId === row.contact.id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <UserX className="h-3 w-3" aria-hidden="true" />}
                                    </button>
                                  )}
                                </div>
                              ) : <div className={`grid w-full grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 rounded-lg border p-2 text-left shadow-sm transition-colors group-hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900 dark:group-hover:bg-slate-800 ${highlight.className} ${selectedClientId === row.contact.id ? 'border-blue-300 ring-1 ring-blue-200 dark:bg-brand-blue/10' : ''}`}>
                              <span className="row-span-3 pt-0.5 text-[11px] font-extrabold text-slate-400">{index + 1}</span>
                              <span className="col-start-2 min-w-0">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="min-w-0 truncate text-[11px] font-extrabold uppercase leading-tight text-[#10244c] dark:text-white" title={row.contact.company}>
                                    {row.contact.company}
                                  </span>
                                  <CustomerStarIndicator customerId={row.contact.id} isStarred={row.contact.isStarred} />
                                  {summary.id !== 'blocked' && bookmarkedContactId === row.contact.id && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                                      <Bookmark className="h-2.5 w-2.5 fill-current" aria-hidden="true" /> Stop here
                                    </span>
                                  )}
                                  {row.contact.pastName && <span className="block truncate text-[9px] font-medium uppercase leading-tight text-slate-500 dark:text-slate-400">Old: {row.contact.pastName}</span>}
                                  {(salesReportUnreadByContact[row.contact.id] || 0) > 0 && (
                                    <span
                                      className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand-blue px-1 text-[9px] font-bold text-white"
                                      aria-label={`${salesReportUnreadByContact[row.contact.id]} unread Agent Sales Report messages`}
                                    >
                                      {salesReportUnreadByContact[row.contact.id] > 9
                                        ? '9+'
                                        : salesReportUnreadByContact[row.contact.id]}
                                    </span>
                                  )}
                                </span>
                                {summary.id === 'recovery' && recoveryOverrideContactIds.has(row.contact.id) && (
                                  <span
                                    className="mt-0.5 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                                    aria-label="Manually overridden into Recovery List"
                                    title="Manually overridden into Recovery List"
                                  >
                                    Recovery override
                                  </span>
                                )}
                                {row.contact.team && (
                                  <span className="mt-0.5 block truncate text-[9px] font-bold uppercase leading-tight text-indigo-700 dark:text-indigo-300" title={`Team: ${row.contact.team}`}>
                                    Team: {row.contact.team}
                                  </span>
                                )}
                                <span className={`mt-0.5 block truncate text-[10px] font-medium leading-tight ${highlight.mutedClassName} dark:text-slate-400`} title={getPhoneNumber(row.contact) || getContactLocationLabel(row.contact)}>
                                  {getPhoneNumber(row.contact) || getContactLocationLabel(row.contact)}
                                </span>
                                <span className="mt-0.5 block truncate text-[10px] leading-tight text-slate-400" title={`${formatDate(row.dailyCallStatusLastPurchase ?? row.lastPurchase)} · ${formatRelativeTime(row.dailyCallStatusLastPurchase ?? row.lastPurchase)}`}>
                                  {formatDate(row.dailyCallStatusLastPurchase ?? row.lastPurchase)} · {formatRelativeTime(row.dailyCallStatusLastPurchase ?? row.lastPurchase)}
                                </span>
                              </span>
                              <span className="col-start-2 flex min-w-0 flex-wrap items-center justify-between gap-x-2 text-left">
                                <span className="min-w-0 truncate text-[11px] font-extrabold text-[#10244c] dark:text-white" title={formatCurrency(row.totalSales)}>
                                  {formatCompactCurrency(row.totalSales)}
                                </span>
                                <span className="min-w-0 truncate text-[9px] font-bold uppercase leading-tight text-slate-500 dark:text-slate-400" title={row.contact.salesman || agentDisplayName}>
                                  {row.contact.salesman || agentDisplayName}
                                </span>
                              </span>
                              <span className="col-start-2 flex flex-wrap items-center gap-1">
                                {canManageDoNotCall && (
                                  <label className="inline-flex h-6 w-6 items-center justify-center" onClick={(event) => event.stopPropagation()}>
                                    <input type="checkbox" aria-label={`Select ${row.contact.company} for bulk Do Not Call`} checked={selectedForBlacklist.has(row.contact.id)} onChange={(event) => setSelectedForBlacklist(current => {
                                      const next = new Set(current);
                                      if (event.target.checked) next.add(row.contact.id); else next.delete(row.contact.id);
                                      return next;
                                    })} className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-500" />
                                  </label>
                                )}
                                {canManageDoNotCall && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleToggleDoNotCall(row.contact.id);
                                    }}
                                    disabled={savingDoNotCallId === row.contact.id}
                                    aria-pressed={Boolean(masterListRows.find(item => item.id === row.contact.id)?.doNotContact)}
                                    aria-label={`${masterListRows.find(item => item.id === row.contact.id)?.doNotContact ? 'Remove' : 'Mark'} ${row.contact.company} Do Not Call`}
                                    title={masterListRows.find(item => item.id === row.contact.id)?.doNotContact ? 'Remove Do Not Call' : 'Mark Do Not Call'}
                                    className={`grid h-6 w-6 place-items-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1 disabled:opacity-50 ${masterListRows.find(item => item.id === row.contact.id)?.doNotContact ? 'border-red-500 bg-red-700 text-white hover:bg-red-800' : 'border-red-300 bg-red-100 text-red-800 hover:bg-red-200 dark:border-red-700 dark:bg-red-950 dark:text-red-200'}`}
                                  >
                                    {savingDoNotCallId === row.contact.id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <UserX className="h-3 w-3" aria-hidden="true" />}
                                  </button>
                                )}
                                {canEdit && summary.id === 'unverified' && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handleRequestProspectVerification(row.contact);
                                    }}
                                    className="grid h-6 w-6 place-items-center rounded-full border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-1"
                                    title={row.contact.verification === 'Pending Verification' ? 'Verification already requested' : 'Request verification'}
                                    aria-label={row.contact.verification === 'Pending Verification' ? `Verification already requested for ${row.contact.company}` : `Request verification for ${row.contact.company}`}
                                    disabled={row.contact.verification === 'Pending Verification'}
                                  >
                                    <UserCheck className="h-3 w-3" />
                                  </button>
                                )}
                                {summary.id !== 'blocked' && !isBlockedContact(row.contact) && (
                                  <>
                                    {summary.id !== 'blocked' && (
                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          void handleSetCallBookmark(bookmarkedContactId === row.contact.id ? null : row.contact.id);
                                        }}
                                        disabled={savingBookmark}
                                        className={`grid h-6 w-6 place-items-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-1 disabled:opacity-50 ${bookmarkedContactId === row.contact.id ? 'border-amber-300 bg-amber-100 text-amber-700 hover:bg-amber-200' : 'border-slate-200 bg-white text-slate-500 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}
                                        title={bookmarkedContactId === row.contact.id ? 'Remove calling stop' : 'Set as calling stop'}
                                        aria-label={bookmarkedContactId === row.contact.id ? `Remove calling stop at ${row.contact.company}` : `Set calling stop at ${row.contact.company}`}
                                      >
                                        <Bookmark className={`h-3 w-3 ${bookmarkedContactId === row.contact.id ? 'fill-current' : ''}`} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handleMasterRowCall(row.contact);
                                      }}
                                      className="grid h-6 w-6 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-1"
                                      title="Call"
                                      aria-label={`Call ${row.contact.company}`}
                                    >
                                      <Phone className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handleMasterRowSMS(row.contact);
                                      }}
                                      className="grid h-6 w-6 place-items-center rounded-full border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-1"
                                      title="SMS"
                                      aria-label={`Send SMS to ${row.contact.company}`}
                                    >
                                      <MessageSquare className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                              </span>
                            </div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              <footer className="mt-auto flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2.5 text-[10px] font-bold dark:border-slate-800">
                <span className="min-w-0 truncate text-[#10244c] dark:text-slate-200">
                  Showing {summary.rows.length ? 1 : 0} to {summary.rows.length} of {summary.rows.length} entries
                </span>
                <button type="button" className={`shrink-0 ${tone.title}`}>
                  View all {summary.rows.length} customers ›
                </button>
              </footer>
            </article>
          );
        })}
      </section>
      </div>
      </section>
      {detailsPanelOpen && selectedClient && (
        <div
          className="fixed inset-x-0 bottom-0 top-auto z-50 flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl animate-in slide-in-from-bottom-10 duration-300 dark:border-slate-800 dark:bg-slate-900 sm:bottom-0 sm:left-auto sm:right-0 sm:top-16 sm:h-auto sm:max-h-none sm:w-full sm:max-w-2xl sm:rounded-none sm:rounded-l-2xl sm:border-l sm:border-t-0 sm:slide-in-from-right-10"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedClient.company} details`}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                <Phone className="w-5 h-5 text-brand-blue" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-800 dark:text-white">{selectedClient.company}</h3>
                  {selectedClientDoNotCall && <span role="status" aria-label={`${selectedClient.company} Do Not Call`} className="inline-flex max-w-full break-words rounded bg-red-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-red-800">Do Not Call{selectedClientDoNotCallReason ? `: ${selectedClientDoNotCallReason}` : ''}</span>}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{selectedClient.province}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenFullDetails(selectedClient)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-brand-blue transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Open Full Details"
                aria-label="Open Full Details"
              >
                <FileText className="h-4 w-4" />
                Full Details
              </button>
              <button
                onClick={closeClientDetails}
                className="p-1 rounded-full text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-white"
                aria-label="Close details panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
            <CustomerSalesReportChat
              contactId={selectedClient.id}
              currentUser={currentUser}
              viewOnly={selectedClientBlocked}
              onConversationRead={handleSalesReportConversationRead}
              initialActivityRef={pendingInitialActivityRef}
            />
            {selectedClientBlocked && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
                {DO_NOT_CONTACT_LABEL} — view only. Contact and sales inquiry actions are disabled.
                {doNotContactStatusLog?.note && (
                  <p className="mt-1 font-normal">Reason: {doNotContactStatusLog.note}</p>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className={`px-2 py-0.5 rounded-full font-semibold ${statusBadgeClasses(selectedClient.status)}`}>
                {selectedClient.status}
              </span>
              <span>Assigned: {selectedClient.salesman}</span>
              <span>Preferred Brand: {formatPreferredBrand(selectedClient.preferredBrand)}</span>
            </div>
            {!selectedClientBlocked && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button
                onClick={() => handleOpenCallContact(selectedClient)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-brand-blue hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 dark:border-slate-800 dark:text-slate-300"
              >
                <Phone className="w-4 h-4" />
                Call
              </button>
              <button
                onClick={() => handleOpenSMSModal(selectedClient)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-emerald-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:border-slate-800 dark:text-slate-300"
              >
                <MessageSquare className="w-4 h-4" />
                SMS
              </button>
              <button
                onClick={() => handleEmailContact(selectedClient)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-blue-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-slate-800 dark:text-slate-300"
              >
                <Mail className="w-4 h-4" />
                Email
              </button>
              {canAdd && <ModuleRecordAction
                tab="sales-transaction-sales-inquiry"
                payload={buildSalesInquiryPayload(selectedClient.id)}
                onOpen={() => handleOpenSalesInquiry(selectedClient.id)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:border-slate-800 dark:text-slate-300"
                newWindowLabel="Open Sales Inquiry in new window"
              >
                <FileText className="w-4 h-4" />
                Sales Inquiry
              </ModuleRecordAction>}
              {canAdd && <button
                type="button"
                onClick={() => setShowIncidentReportModal(true)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
                aria-label="Create Incident Report"
              >
                <AlertTriangle className="h-4 w-4" />
                Incident Report
              </button>}
            </div>
            )}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200 text-xs">Communication History</span>
                <div className="flex items-center gap-1">
                  {(['all', 'calls', 'sms'] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setHistoryTab(tab)}
                      className={`px-3 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors ${
                        historyTab === tab
                          ? 'bg-brand-blue text-white border-brand-blue'
                          : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {tab === 'all' ? 'All' : tab === 'calls' ? 'Calls' : 'SMS'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-3">
                {filteredTimeline.map((event) => (
                  <div
                    key={event.id}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between text-sm font-semibold text-slate-700 dark:text-slate-200">
                      <div className="flex items-center gap-2">
                        {event.type === 'call' ? (
                          event.channel === 'text' ? (
                            <MessageSquare className="w-4 h-4 text-purple-500" />
                          ) : (
                            <PhoneCall className="w-4 h-4 text-brand-blue" />
                          )
                        ) : (
                          <ClipboardList className="w-4 h-4 text-amber-500" />
                        )}
                        <span>{event.title}</span>
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{formatDate(event.occurred_at)}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1.5">
                      {event.type === 'call' && event.direction && (
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          event.direction === 'inbound'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                        }`}>
                          {event.direction === 'inbound' ? 'Inbound' : 'Outbound'}
                        </span>
                      )}
                      {event.type === 'call' && event.outcome && (
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          event.outcome === 'positive'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : event.outcome === 'negative'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                        }`}>
                          {event.outcome.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    {event.detail && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 bg-white dark:bg-slate-800 p-2 rounded border border-slate-100 dark:border-slate-800">
                        {event.detail}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{event.meta}</p>
                  </div>
                ))}
                {filteredTimeline.length === 0 && (
                  <div className="text-sm text-slate-500 dark:text-slate-400 text-center py-6">
                    {historyTab === 'all' ? 'No activity logged yet' : `No ${historyTab === 'calls' ? 'call' : 'SMS'} history`}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {detailsPanelOpen && (
        <div
          className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40"
          onClick={closeClientDetails}
        />
      )}


      {callNumberOptions && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="flex w-full max-w-sm flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-800">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Select phone number</h3>
              <button
                type="button"
                onClick={() => setCallNumberOptions(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-2">
              <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
                Multiple numbers were found for this contact. Which one would you like to dial?
              </p>
              {callNumberOptions.map((num, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectNumberAndDial(num)}
                  className="w-full flex items-center justify-between rounded-lg border border-slate-200 p-3 text-left hover:border-brand-blue hover:bg-blue-50 dark:border-slate-700 dark:hover:border-blue-900 dark:hover:bg-blue-900/20"
                >
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{num}</span>
                  <Phone className="h-4 w-4 text-slate-400" />
                </button>
              ))}
            </div>
            <div className="border-t border-slate-200 p-4 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setCallNumberOptions(null)}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {callContact && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-2 backdrop-blur-sm sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="call-contact-title"
            className="flex max-h-[calc(100dvh-1rem)] w-full flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-2xl motion-safe:animate-[james-modal-in_280ms_cubic-bezier(0.22,1,0.36,1)_both] dark:border-slate-800 dark:bg-slate-900 sm:max-h-[calc(100dvh-2rem)] sm:max-w-4xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 p-3 dark:border-slate-800 sm:p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-brand-blue dark:bg-blue-950/40">
                  <Phone className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="call-contact-title" className="text-lg font-bold text-slate-900 dark:text-white">
                    Contact {callContact.company}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Use the unified Agent Sales Report below to record the conversation.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close contact window"
                onClick={handleCloseCallContact}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div data-testid="call-contact-scroll-area" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-5">
              <CustomerSalesReportChat
                contactId={callContact.id}
                currentUser={currentUser}
                viewOnly={isBlockedContact(callContact)}
                onConversationRead={handleSalesReportConversationRead}
              />
              <div className="grid gap-4 md:grid-cols-2">
              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Customer contact</h4>
                  {callPhoneNumber && (
                    <button
                      type="button"
                      onClick={() => handleDialRequest(callPhoneNumber)}
                      className="flex items-center gap-1.5 rounded-md bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50"
                    >
                      <Phone className="h-3 w-3" />
                      Request call
                    </button>
                  )}
                </div>
                <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
                  <p className="font-semibold text-slate-900 dark:text-white">{callContact.company}</p>
                  <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{callPhoneNumber || 'No phone number on file'}</p>
                  <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" />{callContact.email || 'No email address on file'}</p>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Contact person</h4>
                  {!callContactLoading && callContactPerson && (callContactPerson.mobile || callContactPerson.telephone) && (
                    <button
                      type="button"
                      onClick={() => handleDialRequest(callContactPerson.mobile || callContactPerson.telephone)}
                      className="flex items-center gap-1.5 rounded-md bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50"
                    >
                      <Phone className="h-3 w-3" />
                      Request call
                    </button>
                  )}
                </div>
                {callContactLoading ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading contact person…</div>
                ) : callContactPerson ? (
                  <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
                    <p className="font-semibold text-slate-900 dark:text-white">{callContactPerson.name}</p>
                    <p className="text-slate-500 dark:text-slate-400">{callContactPerson.position || 'Contact person'}</p>
                    <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{callContactPerson.mobile || callContactPerson.telephone || 'No phone number on file'}</p>
                    <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" />{callContactPerson.email || 'No email address on file'}</p>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">No contact person is recorded for this customer.</p>
                )}
              </section>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Closing this window ends the call session. The customer remains on your list, and the Agent Sales Report conversation remains available for follow-up.
              </p>
            </div>
          </div>
        </div>
      )}


      {pendingDoNotCallContact && canManageDoNotCall && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="do-not-call-reason-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onSubmit={(event) => { event.preventDefault(); void handleConfirmDoNotCall(); }}
          >
            <h2 id="do-not-call-reason-title" className="text-base font-bold text-slate-900 dark:text-white">Mark {pendingDoNotCallContact.company} as Do Not Call</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Add a reason. Sales agents will see it on the customer profile.</p>
            <label htmlFor="do-not-call-reason" className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-200">Reason</label>
            <select
              id="do-not-call-reason"
              value={doNotCallReason}
              onChange={(event) => { setDoNotCallReason(event.target.value); setDoNotCallCustomReason(''); }}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:ring-red-950"
            >
              <option value="">Select a reason</option>
              {DO_NOT_CONTACT_REASON_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            {doNotCallReason === 'Other reasons' && <>
              <label htmlFor="do-not-call-custom-reason" className="mt-3 block text-xs font-semibold text-slate-700 dark:text-slate-200">Custom reason</label>
              <textarea id="do-not-call-custom-reason" value={doNotCallCustomReason} onChange={(event) => setDoNotCallCustomReason(event.target.value)} maxLength={500} required rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:ring-red-950" />
            </>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setPendingDoNotCallContact(null); setDoNotCallReason(''); setDoNotCallCustomReason(''); }}
                disabled={savingDoNotCallId === pendingDoNotCallContact.id}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!doNotCallReason.trim() || (doNotCallReason === 'Other reasons' && !doNotCallCustomReason.trim()) || savingDoNotCallId !== null}
                className="rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingDoNotCallId === pendingDoNotCallContact.id ? 'Saving…' : 'Mark Do Not Call'}
              </button>
            </div>
          </form>
        </div>
      )}

      {bulkBlacklistDialogOpen && canManageDoNotCall && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
          <form role="dialog" aria-modal="true" aria-labelledby="bulk-blacklist-title" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900" onSubmit={(event) => { event.preventDefault(); void handleConfirmBulkDoNotCall(); }}>
            <h2 id="bulk-blacklist-title" className="text-base font-bold text-slate-900 dark:text-white">Apply Do Not Call</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Apply one reason to {selectedForBlacklist.size} selected customer{selectedForBlacklist.size === 1 ? '' : 's'}.</p>
            <label htmlFor="bulk-blacklist-reason" className="mt-4 block text-xs font-semibold text-slate-700 dark:text-slate-200">Reason</label>
            <select id="bulk-blacklist-reason" value={bulkBlacklistReason} onChange={(event) => { setBulkBlacklistReason(event.target.value); setBulkBlacklistCustomReason(''); }} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
              <option value="">Select a reason</option>
              {DO_NOT_CONTACT_REASON_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            {bulkBlacklistReason === 'Other reasons' && <>
              <label htmlFor="bulk-blacklist-custom-reason" className="mt-3 block text-xs font-semibold text-slate-700 dark:text-slate-200">Custom reason</label>
              <textarea id="bulk-blacklist-custom-reason" value={bulkBlacklistCustomReason} onChange={(event) => setBulkBlacklistCustomReason(event.target.value)} maxLength={500} required rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            </>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={savingBulkBlacklist} onClick={() => setBulkBlacklistDialogOpen(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">Cancel</button>
              <button type="submit" disabled={!bulkBlacklistReason || (bulkBlacklistReason === 'Other reasons' && !bulkBlacklistCustomReason.trim()) || savingBulkBlacklist} className="rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{savingBulkBlacklist ? 'Saving…' : 'Apply to selected customers'}</button>
            </div>
          </form>
        </div>
      )}

      {showSMSModal && smsRecipient && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl w-full max-w-lg mx-4">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                  <MessageSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800 dark:text-white">Send SMS</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{smsRecipient.company}</p>
                </div>
              </div>
              <button
                onClick={() => setShowSMSModal(false)}
                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4">
              <div className="mb-4">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  To
                </label>
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-600 dark:text-slate-300">
                  <Phone className="w-4 h-4 text-slate-400" />
                  {smsRecipient.mobile || smsRecipient.phone || smsRecipient.contactPersons[0]?.mobile || smsRecipient.contactPersons[0]?.telephone || 'No phone number'}
                </div>
              </div>
              <div className="mb-4">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Message
                </label>
                <textarea
                  value={smsMessage}
                  onChange={(e) => setSMSMessage(e.target.value)}
                  placeholder="Type your message here..."
                  rows={5}
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                  autoFocus
                />
                <div className="flex items-center justify-between mt-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {smsMessage.length} characters
                  </span>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    Max 160 characters recommended
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => setShowSMSModal(false)}
                  className="px-4 py-2 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSendSMS}
                  disabled={!smsMessage.trim() || sendingSMS}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {sendingSMS ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <MessageSquare className="w-4 h-4" />
                  )}
                  {sendingSMS ? 'Sending...' : 'Send SMS'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showContactDetails && selectedClient && (
        <div className="fixed inset-0 z-50 bg-white dark:bg-slate-950">
          {fullDetailsLoading ? (
            <div className="flex h-full items-center justify-center gap-3 text-slate-600 dark:text-slate-300" role="status">
              <Loader2 className="h-5 w-5 animate-spin" />
              Loading customer details...
            </div>
          ) : fullDetailsError ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
              <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 max-w-md text-sm text-rose-700 dark:text-rose-300" role="alert">{fullDetailsError}</div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{selectedClient.company}</h2>
                <div aria-label="Customer contact details" className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Contact Person</p>
                    <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {selectedClient.contactPersons?.find((person) => person.enabled !== false)?.name
                        || selectedClient.contactPersons?.[0]?.name
                        || 'No Contact Person'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Contact Number</p>
                    <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {Array.from(new Set([
                        ...((selectedClient.contactPersons || []).flatMap((person) => [person.mobile, person.telephone])),
                        selectedClient.mobile,
                        selectedClient.phone,
                      ].map((number) => String(number || '').trim()).filter(Boolean))).join(' / ') || 'No Contact Number'}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => void handleOpenFullDetails(selectedClient)}
                  className="rounded-lg bg-brand-blue px-4 py-2 font-semibold text-white"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={handleCloseFullDetails}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Close
                </button>
              </div>
            </div>
          ) : fullDetailsContact ? (
            <ContactDetails
              key={selectedClient.id}
              contact={fullDetailsContact}
              currentUser={currentUser}
              permissionPage={DAILY_CALL_PAGE_LABEL}
              showAgentSalesReportInOverview={isSalesAgent}
              doNotCall={selectedClientDoNotCall}
              doNotCallReason={selectedClientDoNotCallReason}
              viewOnly={selectedClientBlocked}
              allowDirectProspectEdit={Boolean(
                isSalesAgent
                && currentUser?.id
                && currentUser.action_permissions
                && hasActionPermission(currentUser, 'can_edit', DAILY_CALL_PAGE_LABEL)
                && fullDetailsContact.profileType?.trim().toLowerCase().includes('prospect')
                && fullDetailsContact.status === CustomerStatus.PROSPECTIVE
                && fullDetailsContact.verification?.trim().toLowerCase() !== 'verified'
                && !fullDetailsContact.verifiedInSystem
                && (
                  String(fullDetailsContact.prospectCreatorId || '') === String(currentUser.id)
                  || String(fullDetailsContact.assignedAgentId || '') === String(currentUser.id)
                )
              )}
              onSalesReportRead={handleSalesReportConversationRead}
              onClose={handleCloseFullDetails}
              onUpdate={(updated) => {
                setFullDetailsContact(updated);
                setContacts((prev) => prev.map((c) => c.id === updated.id ? updated : c));
              }}
            />
          ) : null}
        </div>
      )}

      {selectedClient && (
        <CreateIncidentReportModal
          contactId={selectedClient.id}
          isOpen={showIncidentReportModal}
          onClose={() => setShowIncidentReportModal(false)}
          onSuccess={() => setShowIncidentReportModal(false)}
          currentUser={currentUser}
        />
      )}
      </div>
    </div>
  );
};

export default DailyCallMonitoringView;
