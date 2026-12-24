import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Plus,
  Trash2,
  AlertCircle,
  Copy,
  Download,
  RefreshCcw,
  Sun,
  Moon,
  Printer,
  MessageSquareText,
} from 'lucide-react';
import {
  Contact,
  SalesInquiry,
  SalesInquiryDTO,
  SalesInquiryItem,
  SalesInquiryStatus,
  VipTierConfig,
} from '../types';
import ModuleRecordLink from './ModuleRecordLink';
import ModuleRecordAction from './ModuleRecordAction';
import { navigateWorkflow } from '../utils/workflowNavigate';
import { fetchContactById, fetchContacts } from '../services/customerDatabaseLocalApiService';
import { fetchDailyCallMasterList } from '../services/dailyCallMonitoringService';
import { resolveDailyCallMonitorBucket } from '../utils/dailyCallListCategory';
import { customerLedgerService } from '../services/customerLedgerService';
import { getLocalAuthSession } from '../services/localAuthService';
import { getVipTierConfig } from '../services/vipTierSettingsService';
import {
  approveInquiry,
  convertToOrder,
  createSalesInquiry,
  replaceSalesInquiry,
  deleteSalesInquiry,
  getSalesInquiry,
  getAllSalesInquiries,
  confirmSalesInquiry,
  updateSalesInquiry,
  recheckSalesInquiryVipDiscount,
} from '../services/salesInquiryLocalApiService';
import { getProductPrice, fetchSalesInquiryProductById } from '../services/productLocalApiService';
import { getSalesOrderByInquiry, getSalesOrder } from '../services/salesOrderLocalApiService';

import ProductSearchModal from './ProductSearchModal';
import InquiryItemImageExportButton from './InquiryItemImageExportButton';
import NotListedItemModal, { NotListedItemDraft } from './NotListedItemModal';
import CustomerAutocomplete from './CustomerAutocomplete';
import SearchableSelect from './SearchableSelect';
import DiscountRemarks from './DiscountRemarks';
import SalesInquiryPrintPreview from './SalesInquiryPrintPreview';
import StatusBadge from './StatusBadge';
import SalesInquiryNoSaleReasonField from './SalesInquiryNoSaleReasonField';
import { formatNoSaleReason } from '../utils/salesInquiryNoSaleReason';
import CallCustomerButton from './CallCustomerButton';
import { useToast } from './ToastProvider';
import ValidationSummary from './ValidationSummary';
import { validateNumeric, validateRequired } from '../utils/formValidation';
import { parseSupabaseError } from '../utils/errorHandler';
import { exportPrintSheetAsJpeg } from '../utils/exportPrintSheetJpeg';
import {
  normalizePriceGroup,
  normalizeToWritablePriceCode,
  WRITABLE_PRICING_GROUP_OPTIONS,
} from '../constants/pricingGroups';
import { formatPreferredBrand } from '../constants/customerPreferredBrand';
import { formatDate as formatDisplayDate } from '../utils/formatUtils';
import { isMasterUserAccount } from '../constants';
import { DEFAULT_VIP_TIER_CONFIG } from '../utils/vipTierConfig';
import { buildSalesInquiryCustomerSummary } from '../utils/salesInquirySummary';
import {
  benefitMonthKey,
  resolveLastMonthSpendForVipDocument,
  resolveDocumentVipDiscount,
  computeVipDocumentDiscount,
  toVipSavePayload,
  withReferralDiscount,
  type VipDealDocument,
} from '../utils/vipDocumentDiscount';
import VipDocumentTotals from './VipDocumentTotals';
import SalesInquiryReferralPanel from './SalesInquiryReferralPanel';
import {
  addCustomerReferral,
  deleteCustomerReferral,
  listCustomerReferrals,
  type CustomerReferral,
  type ReferralDiscountSettings,
} from '../services/referralDiscountService';
import VipStandingBadge from './VipStandingBadge';
import { fetchCouriers, CourierRecord } from '../services/courierLocalApiService';
import { fetchRemarkTemplates, RemarkTemplateRecord } from '../services/remarkTemplateLocalApiService';
import {
  dispatchWorkflowNotification,
  markNotificationsAsReadByEntityKey,
  resolveNotificationUserId,
} from '../services/notificationLocalApiService';
import { PageHeader, RecordTrustStrip, WorkflowGuidance } from './common/PageScaffold';
import { canBackdatePosting, canPerformAction } from '../utils/actionPermissions';
import { canMutateDocumentDateField, localTodayYmd, validateDocumentDateWrite } from '../utils/backdatedPosting';

import { shouldSuppressAuthError } from '../services/localApiAuth';
import { canExportProductImages } from '../utils/productImageExportAccess';
interface InquiryItemRow extends Omit<SalesInquiryItem, 'id' | 'inquiry_id' | 'qty' | 'unit_price'> {
  qty: number | '';
  unit_price: number | '';
  brand?: string;
  tempId?: string;
  isNew?: boolean; // Flag to indicate if the row is new and editable via autocomplete
  isManual?: boolean;
  available_stock?: number;
}

type LoadedFormSnapshot = {
  inquiryId: string;
  contactId: string;
  salesDate: string;
  salesTime: string;
  salesPerson: string;
  deliveryAddress: string;
  referenceNo: string;
  customerReference: string;
  sendBy: string;
  poNumber: string;
  priceGroup: string;
  creditLimit: number;
  terms: string;
  promiseToPay: string;
  remarks: string;
  inquiryType: string;
  showNewInquiryType: boolean;
  newInquiryType: string;
  urgency: string;
  urgencyDate: string;
  vipDisabled: boolean;
  selectedReferralId: number | null;
  items: InquiryItemRow[];
};

const INVOICE_ENTRY_LIMIT = 16;

interface SalesInquiryViewProps {
  initialContactId?: string;
  initialInquiryId?: string;
  initialPrefillToken?: string;
  initialFilterDay?: string;
  initialFilterMonth?: string;
  initialFilterYear?: string;
  initialDateFilterApplied?: boolean;
  today?: Date;
}

export const canGenerateSalesOrderFromInquiry = (
  inquiry: Pick<SalesInquiry, 'so_refno' | 'status'> | null | undefined,
  canAdd: boolean,
  isCreatingNew: boolean,
  isConversionLocked: boolean,
  canApprove = true,
): boolean => Boolean(
  canAdd
  && inquiry
  && !isCreatingNew
  && !inquiry.so_refno
  && !isConversionLocked
  && (
    (inquiry.status === SalesInquiryStatus.DRAFT && canApprove)
    || inquiry.status === SalesInquiryStatus.APPROVED
  )
);

const inquiryListColumnWidths = [
  '11%',
  '18%',
  '12%',
  '10%',
  '12%',
  '13%',
  '14%',
  '10%',
];
const SALES_INQUIRY_TAB_ID = 'sales-transaction-sales-inquiry';

const getLocalDateInputValue = (date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getLocalTimeInputValue = (date = new Date()): string => {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

const SalesInquiryView: React.FC<SalesInquiryViewProps> = ({
  initialContactId,
  initialInquiryId,
  initialPrefillToken,
  initialFilterDay,
  initialFilterMonth,
  initialFilterYear,
  initialDateFilterApplied,
  today,
}) => {
  const { addToast } = useToast();
  const authSession = getLocalAuthSession();
  const currentUser = authSession?.userProfile || null;
  const canAdd = canPerformAction('can_add');
  const canEdit = canPerformAction('can_edit');
  const canDelete = canPerformAction('can_delete');
  const canApprove = canPerformAction('can_approve');
  const canEditUnitPrice = canPerformAction('can_edit_unit_price', 'Sales Inquiry');
  const canBackdate = canBackdatePosting();
  const lastAppliedPrefillRef = React.useRef<string | null>(null);
  const salesInquiryExportRef = React.useRef<HTMLElement | null>(null);
  const customerSelectionDirtyRef = React.useRef(false);
  // Data
  const [loading, setLoading] = useState(false);
  const submitInFlightRef = useRef(false);
  const [exportingJpeg, setExportingJpeg] = useState(false);
  const [jpegCaptureMode, setJpegCaptureMode] = useState(false);
  const [selectedInquiry, setSelectedInquiry] = useState<SalesInquiry | null>(null);
  const [vipRecheckResult, setVipRecheckResult] = useState<{
    inquiryId: string;
    customerId: string;
    salesDate: string;
    applied: boolean;
    tier: 'regular' | 'silver' | 'gold';
    percentage: number;
  } | null>(null);
  const rememberVipResult = (inquiry: SalesInquiry) => {
    setVipDisabled(Boolean(inquiry.vip_disabled));
    setSelectedReferralId(inquiry.referral_id ?? null);
    if (inquiry.vip_disabled) {
      // Keep the eligible discount known so staff can switch it back on.
      setVipRecheckResult(null);
      return;
    }
    setVipRecheckResult({
      inquiryId: inquiry.id,
      customerId: inquiry.contact_id,
      salesDate: inquiry.sales_date,
      applied: Boolean(inquiry.vip_applied),
      tier: inquiry.vip_tier || 'regular',
      percentage: Number(inquiry.vip_percentage || 0),
    });
  };
  const [pendingCreateConfirmationId, setPendingCreateConfirmationId] = useState<string | null>(null);
  const previousInquiryRouteRef = useRef(initialInquiryId || '');
  const [statusFilter, setStatusFilter] = useState<'all' | SalesInquiryStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [customerFilterId, setCustomerFilterId] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterDay, setFilterDay] = useState(initialFilterDay || '');
  const [filterMonth, setFilterMonth] = useState(initialFilterMonth || String(new Date().getMonth() + 1));
  const [filterYear, setFilterYear] = useState(initialFilterYear || String(new Date().getFullYear()));
  const [dateFilterApplied, setDateFilterApplied] = useState(Boolean(initialDateFilterApplied));
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [replacementSourceId, setReplacementSourceId] = useState<string | null>(null);
  const [clearedRouteInquiryId, setClearedRouteInquiryId] = useState<string | null>(null);
  const [loadedSnapshot, setLoadedSnapshot] = useState<LoadedFormSnapshot | null>(null);

  useEffect(() => {
    if (!initialFilterDay && !initialFilterMonth && !initialFilterYear && initialDateFilterApplied === undefined) return;
    const today = new Date();
    setFilterDay(initialFilterDay || '');
    setFilterMonth(initialFilterMonth || String(today.getMonth() + 1));
    setFilterYear(initialFilterYear || String(today.getFullYear()));
    setDateFilterApplied(Boolean(initialDateFilterApplied));
  }, [initialDateFilterApplied, initialFilterDay, initialFilterMonth, initialFilterYear]);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window === 'undefined') return true;
    const savedTheme = window.localStorage?.getItem('theme');
    if (savedTheme === 'light') return false;
    if (savedTheme === 'dark') return true;
    return document.documentElement.classList.contains('dark');
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    if (isDarkMode) {
      html.classList.add('dark');
      window.localStorage?.setItem('theme', 'dark');
    } else {
      html.classList.remove('dark');
      window.localStorage?.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  // Debounce search term changes to prevent lag
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmedSearch = searchTerm.trim();
      // Only update if search value actually changed
      if (trimmedSearch !== debouncedSearch) {
        setDebouncedSearch(trimmedSearch);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [searchTerm, debouncedSearch]);

  const toggleTheme = () => setIsDarkMode((prev) => !prev);

  // Customers that can be picked for a new inquiry (Daily Call eligible).
  const [customers, setCustomers] = useState<Contact[]>([]);
  // Every customer, so saved inquiries still show their customer after it stops being eligible.
  const [allCustomers, setAllCustomers] = useState<Contact[]>([]);
  const [inquiries, setInquiries] = useState<SalesInquiry[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);

  const getInquirySortTime = (inquiry: SalesInquiry) => {
    const value = inquiry.sales_date ? `${inquiry.sales_date}T${(inquiry.sales_time || '00:00').slice(0, 5)}` : inquiry.created_at || '';
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? 0 : time;
  };

  const sortByLatestInquiry = (a: SalesInquiry, b: SalesInquiry) => {
    const dateDiff = getInquirySortTime(b) - getInquirySortTime(a);
    if (dateDiff !== 0) return dateDiff;
    return (b.inquiry_no || '').localeCompare(a.inquiry_no || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  };

  const loadCustomers = useCallback(async () => {
    try {
      const [rows, dailyCallMasterList] = await Promise.all([
        fetchContacts({ lightweight: true }),
        fetchDailyCallMasterList({ forceRefresh: true }).catch((error) => {
          console.error('Failed loading Daily Call customer eligibility:', error);
          return null;
        }),
      ]);
      setAllCustomers(rows);
      if (!dailyCallMasterList) {
        setCustomers(rows);
        return;
      }

      const eligibleCustomerIds = new Set(
        dailyCallMasterList.items.filter((row) => {
          const bucket = resolveDailyCallMonitorBucket(row);
          if (bucket === 'blocked') return false;
          const isProspect = Number(row.customerStatus) === 3 || row.profileType?.trim().toLowerCase() === 'prospect';
          const isVerifiedProspect = isProspect && row.verification?.trim().toLowerCase() === 'verified';
          return bucket === 'priority' || bucket === 'recovery' || bucket === 'verified' || isVerifiedProspect;
        }).map((row) => row.id),
      );
      setCustomers(rows.filter((customer) => eligibleCustomerIds.has(customer.id)));
    } catch (error) {
      console.error('Failed loading customers:', error);
      setCustomers([]);
      setAllCustomers([]);
    }
  }, []);

  // Server-side range for the applied date filter; the unfiltered list only holds the latest page.
  const appliedDateRange = useMemo(() => {
    if (!dateFilterApplied || !/^\d{4}$/.test(filterYear)) return null;
    const year = Number(filterYear);
    const month = Number(filterMonth);
    const day = Number(filterDay);
    const pad = (value: number) => String(value).padStart(2, '0');
    if (!month || month < 1 || month > 12) return { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31` };
    const lastDay = new Date(year, month, 0).getDate();
    if (day >= 1 && day <= lastDay) {
      const date = `${year}-${pad(month)}-${pad(day)}`;
      return { dateFrom: date, dateTo: date };
    }
    return { dateFrom: `${year}-${pad(month)}-01`, dateTo: `${year}-${pad(month)}-${pad(lastDay)}` };
  }, [dateFilterApplied, filterDay, filterMonth, filterYear]);
  const appliedDateFrom = appliedDateRange?.dateFrom || '';
  const appliedDateTo = appliedDateRange?.dateTo || '';
  const inquiryRequestIdRef = useRef(0);

  const refetchInquiries = useCallback(async () => {
    const requestId = ++inquiryRequestIdRef.current;
    setListLoading(true);
    try {
      const rows = await getAllSalesInquiries(
        appliedDateFrom ? { dateFrom: appliedDateFrom, dateTo: appliedDateTo } : null,
        customerFilterId
      );
      if (requestId !== inquiryRequestIdRef.current) return;
      // Legacy data has a few inquiries stored twice under one ref no.; duplicate row keys leave stale rows on screen.
      const uniqueRows = Array.from(new Map((rows || []).map((row) => [row.id, row])).values());
      setInquiries(uniqueRows.sort(sortByLatestInquiry));
    } catch (error) {
      if (requestId !== inquiryRequestIdRef.current) return;
      console.error('Failed loading inquiries:', error);
      setInquiries([]);
    } finally {
      if (requestId === inquiryRequestIdRef.current) setListLoading(false);
    }
  }, [appliedDateFrom, appliedDateTo, customerFilterId]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  useEffect(() => {
    void refetchInquiries();
  }, [refetchInquiries]);

  // Form State
  const [selectedCustomer, setSelectedCustomer] = useState<Contact | null>(null);
  const canExportInquiryItemImages = canExportProductImages(currentUser, selectedCustomer?.assignedAgentId);
  const [vipConfig, setVipConfig] = useState<VipTierConfig>(DEFAULT_VIP_TIER_CONFIG);
  const [postedSales, setPostedSales] = useState<{
    ishinomotoSales: number | null;
    currentMonthSales: number | null;
    lastMonthSales: number | null;
    vipSilverDiscountRedeemedMonths: string[];
    summaryRows: Array<{ year: number; month: number; debit: number }>;
  }>({
    ishinomotoSales: null,
    currentMonthSales: null,
    lastMonthSales: null,
    vipSilverDiscountRedeemedMonths: [],
    summaryRows: [],
  });
  const [vipRechecking, setVipRechecking] = useState(false);
  const selectedCustomerIdRef = useRef<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submitCount, setSubmitCount] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [inquiryNo, setInquiryNo] = useState('');
  const [salesDate, setSalesDate] = useState(getLocalDateInputValue());
  // Case 195: VIP discount on/off for this inquiry; saving syncs the linked Sales Order.
  const [vipDisabled, setVipDisabled] = useState(false);
  // Case 195: referral discount chosen on this inquiry (one-time, after VIP).
  const [selectedReferralId, setSelectedReferralId] = useState<number | null>(null);
  const [referralData, setReferralData] = useState<{
    customerId: string;
    settings: ReferralDiscountSettings;
    referrals: CustomerReferral[];
  } | null>(null);
  const referralRequestRef = useRef(0);
  const [salesTime, setSalesTime] = useState(getLocalTimeInputValue());
  const [salesPerson, setSalesPerson] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryAddressMenuOpen, setDeliveryAddressMenuOpen] = useState(false);
  const [referenceNo, setReferenceNo] = useState('');
  const [customerReference, setCustomerReference] = useState('');
  const [sendBy, setSendBy] = useState('');
  const [priceGroup, setPriceGroup] = useState('');
  const [creditLimit, setCreditLimit] = useState<number>(0);
  const [terms, setTerms] = useState('');
  const [promiseToPay, setPromiseToPay] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [inquiryType, setInquiryType] = useState('General');
  const [showNewInquiryType, setShowNewInquiryType] = useState(false);
  const [newInquiryType, setNewInquiryType] = useState('');
  const [urgency, setUrgency] = useState('N/A');
  const [urgencyDate, setUrgencyDate] = useState('');

  // Courier & Remark Template options (loaded from database)
  const [courierOptions, setCourierOptions] = useState<CourierRecord[]>([]);
  const [remarkTemplateOptions, setRemarkTemplateOptions] = useState<RemarkTemplateRecord[]>([]);

  useEffect(() => {
    let active = true;
    const loadDropdownData = async () => {
      const [courierResult, remarkResult] = await Promise.allSettled([
        fetchCouriers(),
        fetchRemarkTemplates(),
      ]);
      if (!active) return;

      if (courierResult.status === 'fulfilled') {
        setCourierOptions(courierResult.value.items || []);
      } else {
        console.error('Failed to load courier options:', courierResult.reason);
      }

      if (remarkResult.status === 'fulfilled') {
        setRemarkTemplateOptions(remarkResult.value.items || []);
      } else {
        console.error('Failed to load remark options:', remarkResult.reason);
      }
    };
    void loadDropdownData();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void getVipTierConfig().then(setVipConfig).catch(() => setVipConfig(DEFAULT_VIP_TIER_CONFIG));
  }, []);

  useEffect(() => {
    selectedCustomerIdRef.current = selectedCustomer?.id || null;
  }, [selectedCustomer?.id]);

  useEffect(() => {
    const customerId = selectedCustomer?.id;
    if (!customerId) {
      setPostedSales({ ishinomotoSales: null, currentMonthSales: null, lastMonthSales: null, vipSilverDiscountRedeemedMonths: [], summaryRows: [] });
      return;
    }

    let cancelled = false;
    setPostedSales({ ishinomotoSales: null, currentMonthSales: null, lastMonthSales: null, vipSilverDiscountRedeemedMonths: [], summaryRows: [] });
    void customerLedgerService
      .getLedger(customerId, { reportType: 'summary', dateType: 'all' }, { cache: 'no-store' })
      .then((ledger) => {
        if (cancelled) return;
        setPostedSales({
          ishinomotoSales: ledger.metrics.ishinomoto_sales,
          currentMonthSales: ledger.metrics.monthly_vip_spend ?? ledger.metrics.monthly_sales,
          lastMonthSales: ledger.metrics.last_month_sales,
          vipSilverDiscountRedeemedMonths: ledger.metrics.vip_silver_discount_redeemed_months || [],
          summaryRows: (ledger.summary_rows || []).map((row) => ({
            year: Number(row.year || 0),
            month: Number(row.month || 0),
            debit: Number(row.debit || 0),
          })),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setPostedSales({ ishinomotoSales: null, currentMonthSales: null, lastMonthSales: null, vipSilverDiscountRedeemedMonths: [], summaryRows: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCustomer?.id, selectedInquiry?.id]);

  // Only the list row changes; updating selectedInquiry would re-hydrate the form and mark it dirty.
  const handleNoSaleReasonSaved = useCallback((inquiry: SalesInquiry) => {
    setInquiries((previous) => previous.map((entry) => entry.id === inquiry.id
      ? { ...entry, no_sale_reason: inquiry.no_sale_reason, no_sale_reason_note: inquiry.no_sale_reason_note }
      : entry));
  }, []);

  const handleRecheckVipDiscount = async () => {
    const customerId = selectedCustomer?.id;
    const inquiryId = selectedInquiry?.id;
    if (!customerId || !inquiryId || isCreatingNew || vipRechecking) return;

    setVipRechecking(true);
    try {
      const inquiry = await recheckSalesInquiryVipDiscount(inquiryId);
      if (selectedCustomerIdRef.current !== customerId || inquiry.id !== selectedInquiry?.id) return;

      setSelectedInquiry(inquiry);
      rememberVipResult(inquiry);
      setInquiries((previous) => previous.map((entry) => entry.id === inquiry.id ? inquiry : entry));

      // Update the summary metrics as well. The API's saved VIP result above is
      // authoritative even if this secondary ledger refresh is unavailable.
      void customerLedgerService.getLedger(
        customerId,
        { reportType: 'summary', dateType: 'all' },
        { cache: 'no-store' }
      ).then((ledger) => {
        if (selectedCustomerIdRef.current !== customerId) return;
        setPostedSales({
          ishinomotoSales: ledger.metrics.ishinomoto_sales,
          currentMonthSales: ledger.metrics.monthly_vip_spend ?? ledger.metrics.monthly_sales,
          lastMonthSales: ledger.metrics.last_month_sales,
          vipSilverDiscountRedeemedMonths: ledger.metrics.vip_silver_discount_redeemed_months || [],
          summaryRows: (ledger.summary_rows || []).map((row) => ({
            year: Number(row.year || 0),
            month: Number(row.month || 0),
            debit: Number(row.debit || 0),
          })),
        });
      }).catch(() => undefined);
      addToast({
        type: 'success',
        title: 'VIP discount rechecked',
        description: inquiry.vip_applied
          ? `${inquiry.vip_tier.toUpperCase()} discount eligibility was recalculated and saved for ${inquiry.inquiry_no}.`
          : `The discount was removed from ${inquiry.inquiry_no}; its number and items were kept.`,
      });
    } catch (error) {
      if (selectedCustomerIdRef.current === customerId) {
        addToast({
          type: 'error',
          title: 'Unable to recheck VIP discount',
          description: error instanceof Error ? error.message : 'Please try again.',
        });
      }
    } finally {
      setVipRechecking(false);
    }
  };

  // Items Table
  const [items, setItems] = useState<InquiryItemRow[]>([]);
  const isInvoiceSaleCustomer = selectedCustomer?.transactionType?.trim().toLowerCase() === 'invoice';
  const invoiceEntryLimitReached = isInvoiceSaleCustomer && items.length >= INVOICE_ENTRY_LIMIT;

  // Modals
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirming, setDeleteConfirming] = useState(false);
  const [showProductModal, setShowProductModal] = useState(false);
  const [showNotListedItemModal, setShowNotListedItemModal] = useState(false);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const getNextLegacyInquiryCounter = useCallback(() => {
    const counters = inquiries
      .map((inquiry) => {
        const match = /(\d+)$/.exec(String(inquiry.inquiry_no || '').trim());
        return match ? Number.parseInt(match[1], 10) : 0;
      })
      .filter((value) => Number.isFinite(value) && value > 0);

    return (counters.length > 0 ? Math.max(...counters) : 0) + 1;
  }, [inquiries]);

  const generateInquiryNumber = useCallback(() => {
    const date = new Date();
    const nextCounter = getNextLegacyInquiryCounter();
    return `INQ${String(date.getFullYear()).slice(-2)}-${nextCounter}`;
  }, [getNextLegacyInquiryCounter]);

  const formatInquiryDisplayNo = useCallback((value: string | undefined | null): string => {
    const raw = String(value || '').trim().toUpperCase();
    if (!raw) return '';

    if (!raw.startsWith('INQ')) {
      return raw;
    }

    const suffix = raw.slice(3).trim();
    if (!suffix) return 'INQ';

    if (suffix.includes('-')) {
      return `INQ${suffix}`;
    }

    const compact = suffix.replace(/[^A-Z0-9]/g, '');
    if (compact.length <= 2) {
      return `INQ${compact}`;
    }

    return `INQ${compact.slice(0, 2)}-${compact.slice(2)}`;
  }, []);

  const handleOpenProductModal = (rowTempId: string) => {
    setActiveRowId(rowTempId);
    setShowProductModal(true);
  };

  const handleCloseProductModal = () => {
    setShowProductModal(false);
    setActiveRowId(null);
  };

  const handleProductSelect = (product: any) => {
    if (!activeRowId) return;

    // Use writable VIP 1/2/3 codes — not silver/gold — so lookup matches Product Database columns.
    const price = getProductPrice(product, normalizeToWritablePriceCode(priceGroup));
    const availableStock = Number(product.total_stock ?? 0);
    setItems(prev => prev.map(item => {
      if (item.tempId === activeRowId) {
        return {
          ...item,
          item_id: product.id,
          part_no: product.part_no,
          item_code: product.item_code,
          location: product.location || '',
          brand: product.brand || '',
          description: product.description,
          unit_price: price,
          amount: (item.qty || 1) * price,
          available_stock: availableStock,
          remark: availableStock <= 0
            ? 'OutStock'
            : Number(item.qty || 1) > availableStock ? 'Insufficient Stock' : 'OnStock',
          isNew: false,
          isManual: false,
        };
      }
      return item;
    }));
  };

  const repriceItemsForGroup = useCallback(async (targetGroup: string) => {
    const effectiveGroup = normalizeToWritablePriceCode(targetGroup);
    const itemsWithProduct = items.filter((item) => item.item_id);
    if (itemsWithProduct.length === 0) return;

    const productResults = await Promise.all(
      itemsWithProduct.map((item) => fetchSalesInquiryProductById(item.item_id).catch(() => null))
    );

    const priceMap = new Map<string, number>();
    itemsWithProduct.forEach((item, idx) => {
      const product = productResults[idx];
      if (product) {
        priceMap.set(item.item_id, getProductPrice(product, effectiveGroup));
      }
    });

    if (priceMap.size === 0) return;

    setItems((prev) =>
      prev.map((item) => {
        const newPrice = priceMap.get(item.item_id);
        if (newPrice === undefined) {
          return item;
        }

        return {
          ...item,
          unit_price: newPrice,
          amount: (Number(item.qty) || 0) * newPrice,
        };
      })
    );
  }, [items]);

  const handlePriceGroupChange = useCallback(async (newGroup: string) => {
    setPriceGroup(newGroup);
    await repriceItemsForGroup(newGroup);
  }, [repriceItemsForGroup]);

  const formatCurrency = useCallback((value: number) => {
    const normalized = Number.isFinite(value) ? value : 0;
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      maximumFractionDigits: 2,
    }).format(normalized);
  }, []);
  const formatDate = (value?: string | null) => {
    if (!value) return '-';
    const formatted = formatDisplayDate(value);
    return formatted === '—' ? value : formatted;
  };

  const notifyInquiryEvent = useCallback(async (
    title: string,
    message: string,
    action: string,
    status: string,
    entityId: string,
    recipients: { targetRoles?: string[]; targetUserIds?: string[] } = {},
    type: 'success' | 'error' | 'warning' | 'info' = 'success'
  ) => {
    const session = getLocalAuthSession();
    await dispatchWorkflowNotification({
      title,
      message,
      type,
      action,
      status,
      entityType: 'sales_inquiry',
      entityId,
      actionUrl: SALES_INQUIRY_TAB_ID,
      actorId: String(session?.userProfile?.id || '').trim(),
      actorRole: session?.userProfile?.role || 'Unknown',
      targetRoles: recipients.targetRoles,
      targetUserIds: recipients.targetUserIds,
      includeActor: false,
      metadata: {
        refno: `sales_inquiry:${entityId}`,
        inquiry_id: entityId,
        action_url: SALES_INQUIRY_TAB_ID,
      },
    });
  }, []);

  const customerMap = useMemo(
    () => new Map([...allCustomers, ...customers].map((customer) => [customer.id, customer])),
    [allCustomers, customers],
  );
  const oldSystemInquiryStatuses = useMemo(
    () => [SalesInquiryStatus.DRAFT, SalesInquiryStatus.APPROVED, SalesInquiryStatus.CANCELLED],
    []
  );
  const customerReferenceOptions = useMemo(() => {
    const contactOptions = (selectedCustomer?.contactPersons || [])
      .map((contact) => String(contact?.name || '').trim())
      .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index);

    const currentReference = String(customerReference || '').trim();
    if (currentReference && !contactOptions.includes(currentReference)) {
      return [currentReference, ...contactOptions];
    }

    return contactOptions;
  }, [customerReference, selectedCustomer]);

  const deliveryAddressOptions = useMemo(() => {
    const addresses = selectedCustomer?.deliveryAddresses?.length
      ? [...selectedCustomer.deliveryAddresses]
      : [selectedCustomer?.deliveryAddress || selectedCustomer?.address || ''];
    if (deliveryAddress && !addresses.includes(deliveryAddress)) addresses.push(deliveryAddress);
    return Array.from(new Set(addresses.map((address) => String(address || '').trim()).filter(Boolean)));
  }, [deliveryAddress, selectedCustomer]);

  const filteredInquiries = useMemo(() => {
    const query = debouncedSearch.toLowerCase();

    // Detect search type: inquiry_no/reference (usually contains numbers/patterns) vs customer name
    const isRefNoLike = /[\d-]/g.test(query);

    return inquiries.filter((inquiry) => {
      const matchesStatus = statusFilter === 'all' || inquiry.status === statusFilter;
      if (customerFilterId && inquiry.contact_id !== customerFilterId) return false;
      const customerName = customerMap.get(inquiry.contact_id)?.company?.toLowerCase() || '';

      // Smart search matching
      let matchesQuery = !query;
      if (query) {
        // Always search inquiry_no, reference_no, and sales_person
        matchesQuery =
          inquiry.inquiry_no.toLowerCase().includes(query) ||
          (inquiry.reference_no || '').toLowerCase().includes(query) ||
          (inquiry.sales_person || '').toLowerCase().includes(query);

        // For text-based searches, also match customer names
        if (!matchesQuery && !isRefNoLike) {
          matchesQuery = customerName.includes(query);
        }
      }

      const inquiryCreatedDate = inquiry.confirmed_at?.slice(0, 10) || inquiry.sales_date;
      const parsedDate = inquiryCreatedDate ? new Date(inquiryCreatedDate) : null;
      const dayValue = parsedDate ? String(parsedDate.getDate()) : '';
      const monthValue = parsedDate ? String(parsedDate.getMonth() + 1) : '';
      const yearValue = parsedDate ? String(parsedDate.getFullYear()) : '';
      const matchesDay = !dateFilterApplied || !filterDay || dayValue === String(Number(filterDay));
      const matchesMonth = !dateFilterApplied || !filterMonth || monthValue === String(Number(filterMonth));
      const matchesYear = !dateFilterApplied || !filterYear || yearValue === filterYear;
      return matchesStatus && matchesQuery && matchesDay && matchesMonth && matchesYear;
    }).slice().sort(sortByLatestInquiry);
  }, [customerFilterId, customerMap, dateFilterApplied, filterDay, filterMonth, filterYear, inquiries, debouncedSearch, statusFilter]);

  // Generate initial inquiry number and preload data. A list update (e.g. after a
  // VIP recheck or a no-sale reason save) must not overwrite the open saved inquiry's
  // number, or leaving the page sees a fake change and re-saves it.
  const viewingSavedInquiryRef = useRef(false);
  viewingSavedInquiryRef.current = Boolean(selectedInquiry && !isCreatingNew);
  useEffect(() => {
    if (viewingSavedInquiryRef.current) return;
    const newInquiryNo = generateInquiryNumber();
    setInquiryNo(newInquiryNo);
    setReferenceNo(newInquiryNo);
  }, [generateInquiryNumber]);

  const resetFormForNew = useCallback(() => {
    const newInquiryNo = generateInquiryNumber();

    setInquiryNo(newInquiryNo);
    setSelectedCustomer(null);
    setSalesDate(getLocalDateInputValue());
    setVipDisabled(false);
    setSelectedReferralId(null);
    setSalesTime(getLocalTimeInputValue());
    setSalesPerson('');
    setDeliveryAddress('');
    setReferenceNo(newInquiryNo);
    setCustomerReference('');
    setSendBy('');
    setPriceGroup('');
    setCreditLimit(0);
    setTerms('');
    setPromiseToPay('');
    setPoNumber('');
    setRemarks('');
    setInquiryType('General');
    setShowNewInquiryType(false);
    setNewInquiryType('');
    setUrgency('N/A');
    setUrgencyDate('');
    setItems([]);
    setValidationErrors({});
    setSubmitError('');
    setSubmitCount(0);
    setLoadedSnapshot(null);
  }, [generateInquiryNumber]);

  const loadInquiryIntoForm = useCallback((inquiry: SalesInquiry) => {
    customerSelectionDirtyRef.current = false;
    const customer = customerMap.get(inquiry.contact_id) || null;
    const normalizedSalesDate = (inquiry.sales_date || '').split('T')[0];
    const normalizedSalesTime = String(inquiry.sales_time || '').slice(0, 5);
    const rawPriceGroup = normalizeToWritablePriceCode(inquiry.price_group || customer?.priceCode || customer?.priceGroup || '');
    setInquiryNo((prev) => inquiry.inquiry_no || prev);

    const mappedItems: InquiryItemRow[] = (inquiry.items || []).map((item) => {
      const { id: _id, inquiry_id: _inquiryId, ...rest } = item as SalesInquiryItem;
      return {
        ...rest,
        tempId: (item as SalesInquiryItem).id,
        isNew: false,
        isManual: item.remark === 'NotListed',
      };
    });

    const formSalesDate = normalizedSalesDate || getLocalDateInputValue();
    const formSalesTime = normalizedSalesTime || getLocalTimeInputValue();
    const formDeliveryAddress = inquiry.delivery_address || customer?.deliveryAddress || customer?.address || '';
    const formCreditLimit = Number.isFinite(inquiry.credit_limit) ? inquiry.credit_limit : (customer?.creditLimit || 0);
    const formTerms = inquiry.terms || customer?.terms || '';

    setSelectedCustomer(customer);
    setSalesDate(formSalesDate);
    setVipDisabled(Boolean(inquiry.vip_disabled));
    setSelectedReferralId(inquiry.referral_id ?? null);
    setSalesTime(formSalesTime);
    setSalesPerson(inquiry.sales_person || '');
    setDeliveryAddress(formDeliveryAddress);
    setReferenceNo(inquiry.inquiry_no || '');
    setCustomerReference(inquiry.customer_reference || '');
    setSendBy(inquiry.send_by || '');
    setPoNumber(inquiry.po_number || '');
    setPriceGroup(rawPriceGroup);
    setCreditLimit(formCreditLimit);
    setTerms(formTerms);
    setPromiseToPay(inquiry.promise_to_pay || '');
    setRemarks(inquiry.remarks || '');
    setInquiryType(inquiry.inquiry_type || 'General');
    setShowNewInquiryType(false);
    setNewInquiryType('');
    setUrgency(inquiry.urgency || 'N/A');
    setUrgencyDate(inquiry.urgency_date || '');
    setItems(mappedItems);
    setValidationErrors({});
    setSubmitError('');
    setSubmitCount(0);

    // Same values as the form above (including customer defaults), so only real edits count as unsaved.
    setLoadedSnapshot({
      inquiryId: inquiry.id,
      contactId: customer?.id || '',
      salesDate: formSalesDate,
      salesTime: formSalesTime,
      salesPerson: inquiry.sales_person || '',
      deliveryAddress: formDeliveryAddress,
      referenceNo: inquiry.inquiry_no || '',
      customerReference: inquiry.customer_reference || '',
      sendBy: inquiry.send_by || '',
      poNumber: inquiry.po_number || '',
      priceGroup: rawPriceGroup,
      creditLimit: formCreditLimit,
      terms: formTerms,
      promiseToPay: inquiry.promise_to_pay || '',
      remarks: inquiry.remarks || '',
      inquiryType: inquiry.inquiry_type || 'General',
      showNewInquiryType: false,
      newInquiryType: '',
      urgency: inquiry.urgency || 'N/A',
      urgencyDate: inquiry.urgency_date || '',
      vipDisabled: Boolean(inquiry.vip_disabled),
      selectedReferralId: inquiry.referral_id ?? null,
      items: mappedItems,
    });
  }, [customerMap]);

  const startNewInquiry = useCallback(() => {
    if (!canAdd || pendingCreateConfirmationId) return;
    setReplacementSourceId(null);
    setIsCreatingNew(true);
    setClearedRouteInquiryId(initialInquiryId || null);
    setSelectedInquiry(null);
    resetFormForNew();
    navigateWorkflow(SALES_INQUIRY_TAB_ID);
  }, [canAdd, initialInquiryId, pendingCreateConfirmationId, resetFormForNew]);

  useEffect(() => {
    const previousRouteId = previousInquiryRouteRef.current;
    previousInquiryRouteRef.current = initialInquiryId || '';
    if (previousRouteId && !initialInquiryId && !isCreatingNew) {
      setClearedRouteInquiryId(null);
      setSelectedInquiry(null);
      resetFormForNew();
    }
  }, [initialInquiryId, isCreatingNew, resetFormForNew]);

  const selectInquiry = useCallback(async (inquiry: SalesInquiry) => {
    setReplacementSourceId(null);
    setIsCreatingNew(false);
    setClearedRouteInquiryId(null);
    const detailed = await getSalesInquiry(inquiry.id);
    const selected = detailed || inquiry;
    setSelectedInquiry(selected);
    loadInquiryIntoForm(selected);
  }, [loadInquiryIntoForm]);

  const handleStartReplacement = useCallback(async (inquiry: SalesInquiry) => {
    if (!canAdd || !inquiry.confirmed_at || inquiry.status === SalesInquiryStatus.CANCELLED || inquiry.so_refno || inquiry.replaced_by_refno) return;
    try {
      const source = await getSalesInquiry(inquiry.id);
      if (!source) throw new Error('Unable to load the inquiry to repeat.');
      setIsCreatingNew(true);
      setReplacementSourceId(source.id);
      setSelectedInquiry(null);
      setClearedRouteInquiryId(initialInquiryId || null);
      loadInquiryIntoForm({ ...source, sales_date: getLocalDateInputValue(), sales_time: getLocalTimeInputValue() });
      navigateWorkflow(SALES_INQUIRY_TAB_ID);
      addToast({ type: 'info', title: 'Linked inquiry copy', description: 'Review the copied details, then confirm to create the linked inquiry. The original will remain active.' });
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to copy inquiry', description: error instanceof Error ? error.message : 'Please try again.' });
    }
  }, [addToast, canAdd, initialInquiryId, loadInquiryIntoForm]);

  const selectInquiryAndSync = useCallback((inquiry: SalesInquiry) => {
    void selectInquiry(inquiry);
    navigateWorkflow(SALES_INQUIRY_TAB_ID, { inquiryId: inquiry.id });
  }, [selectInquiry]);

  // Removed auto-select of first inquiry to prevent pre-filling forms with test data
  // useEffect(() => {
  //   if (isCreatingNew) return;
  //   if (selectedInquiry) return;
  //   if (inquiries.length === 0) return;
  //   void selectInquiry(inquiries[0]);
  // }, [inquiries, isCreatingNew, selectInquiry, selectedInquiry]);

  useEffect(() => {
    if (!selectedInquiry || isCreatingNew) return;
    if (customerMap.size === 0) return;
    if (customerSelectionDirtyRef.current) return;
    if (selectedCustomer?.id === selectedInquiry.contact_id) return;
    // Hydrate the form when the inquiry or customer list loads. Do not rerun this
    // when the user deliberately changes the customer: selectedInquiry still
    // contains the persisted customer until the edit is saved, so doing so would
    // overwrite the user's new selection with the old persisted customer.
    loadInquiryIntoForm(selectedInquiry);
  }, [customerMap, isCreatingNew, loadInquiryIntoForm, selectedInquiry]);

  useEffect(() => {
    const userId = String(getLocalAuthSession()?.userProfile?.id || '').trim();
    if (!selectedInquiry?.id || isCreatingNew || !userId) return;
    void markNotificationsAsReadByEntityKey(userId, {
      entityType: 'sales_inquiry',
      entityId: selectedInquiry.id,
    });
  }, [isCreatingNew, selectedInquiry?.id]);

  const applySelectedCustomer = useCallback((customer: Contact) => {
    const normalizedGroup = normalizeToWritablePriceCode(customer.priceCode || customer.priceGroup);
    const defaultReference = String(customer.contactPersons?.[0]?.name || '').trim();
    setSelectedCustomer(customer);
    setDeliveryAddress(customer.deliveryAddress || customer.address || '');
    setSalesPerson(customer.salesman || '');
    setPriceGroup(normalizedGroup);
    setCreditLimit(Number(customer.creditLimit || 0));
    setTerms(customer.terms || '');
    setRemarks(customer.comment || '');
    setPromiseToPay('');
    setCustomerReference(defaultReference);
    return normalizedGroup;
  }, []);

  // When customer is selected, populate metrics and delivery address
  const handleCustomerSelect = useCallback(async (selected: string | Contact) => {
    customerSelectionDirtyRef.current = true;
    setSelectedReferralId(null);
    const customerId = typeof selected === 'string' ? selected : selected.id;
    const fallbackCustomer = typeof selected === 'string'
      ? (customers.find((customer) => customer.id === customerId) || null)
      : selected;

    let fallbackGroup = '';
    if (fallbackCustomer) {
      fallbackGroup = applySelectedCustomer(fallbackCustomer);
    }

    const latestCustomer = await fetchContactById(customerId);
    const customer = latestCustomer || fallbackCustomer;
    if (!customer) {
      return;
    }

    if (latestCustomer) {
      setCustomers((prev) => {
        const next = prev.slice();
        const existingIndex = next.findIndex((entry) => entry.id === latestCustomer.id);
        if (existingIndex >= 0) {
          next[existingIndex] = latestCustomer;
        } else {
          next.push(latestCustomer);
        }
        return next;
      });
    }

    const appliedGroup = applySelectedCustomer(customer);
    await repriceItemsForGroup(appliedGroup || fallbackGroup);
  }, [applySelectedCustomer, customers, repriceItemsForGroup]);

  useEffect(() => {
    if (!initialContactId) return;
    if (initialInquiryId) return;

    const prefillKey = `${initialPrefillToken || 'default'}:${initialContactId}`;
    if (lastAppliedPrefillRef.current === prefillKey) return;

    const customer = customers.find((entry) => entry.id === initialContactId);
    if (!customer) return;

    setIsCreatingNew(true);
    setSelectedInquiry(null);
    resetFormForNew();
    handleCustomerSelect(customer);
    lastAppliedPrefillRef.current = prefillKey;
  }, [customers, handleCustomerSelect, initialContactId, initialInquiryId, initialPrefillToken, resetFormForNew]);

  useEffect(() => {
    if (!initialInquiryId) return;
    if (initialInquiryId === clearedRouteInquiryId) return;
    if (selectedInquiry?.id === initialInquiryId && !isCreatingNew) return;

    const inquiryInList = inquiries.find((entry) => entry.id === initialInquiryId);
    if (inquiryInList) {
      const salesDate = inquiryInList.sales_date ? new Date(inquiryInList.sales_date) : null;
      if (salesDate && !Number.isNaN(salesDate.getTime())) {
        setFilterDay('');
        setFilterMonth(String(salesDate.getMonth() + 1));
        setFilterYear(String(salesDate.getFullYear()));
      }
      void selectInquiry(inquiryInList);
      return;
    }

    let active = true;
    getSalesInquiry(initialInquiryId)
      .then((detail) => {
        if (!active || !detail) return;

        const salesDate = detail.sales_date ? new Date(detail.sales_date) : null;
        if (salesDate && !Number.isNaN(salesDate.getTime())) {
          setFilterDay('');
          setFilterMonth(String(salesDate.getMonth() + 1));
          setFilterYear(String(salesDate.getFullYear()));
        }

        setSelectedInquiry(detail);
        setIsCreatingNew(false);
        loadInquiryIntoForm(detail);
        setInquiries((prev) => (prev.some((entry) => entry.id === detail.id) ? prev : [detail, ...prev].sort(sortByLatestInquiry)));
      })
      .catch((err) => {
        console.error('Failed loading initial sales inquiry detail:', err);
      });

    return () => {
      active = false;
    };
  }, [clearedRouteInquiryId, initialInquiryId, inquiries, isCreatingNew, loadInquiryIntoForm, selectInquiry, selectedInquiry?.id]);

  // Add new item row
  const addItemRow = () => {
    if (!canAddInquiryItem) return;
    const tempId = `temp-${Date.now()}`;
    setItems((prev) => [
      ...prev,
      {
        qty: 1,
        part_no: '',
        item_code: '',
        location: '',
        brand: '',
        description: '',
        unit_price: 0,
        amount: 0,
        remark: '',
        approval_status: 'approved',
        tempId,
        isNew: true,
        isManual: false,
      },
    ]);
    handleOpenProductModal(tempId);
  };

  const addManualItemRow = () => {
    if ((isCreatingNew ? !canAdd : !canEdit) || invoiceEntryLimitReached) return;
    setShowNotListedItemModal(true);
  };

  const handleConfirmNotListedItem = (draft: NotListedItemDraft) => {
    if (isReadOnly || (isCreatingNew ? !canAdd : !canEdit) || invoiceEntryLimitReached) {
      setShowNotListedItemModal(false);
      return;
    }

    setItems([
      ...items,
      {
        qty: Number(draft.qty),
        part_no: draft.part_no.toUpperCase(),
        item_code: '',
        location: '',
        description: draft.description.toUpperCase(),
        unit_price: 0,
        amount: 0,
        remark: 'NotListed',
        approval_status: 'approved',
        tempId: `manual-${Date.now()}`,
        isNew: false,
        isManual: true,
      },
    ]);
    setShowNotListedItemModal(false);
  };

  // Update item row
  const updateItemRow = (tempId: string | undefined, field: string, value: any) => {
    setItems(items.map(item => {
      if (item.tempId === tempId) {
        const updated = { ...item, [field]: value };
        // Auto-calculate amount
        if (field === 'qty' || field === 'unit_price') {
          updated.amount = (Number(updated.qty) || 0) * (Number(updated.unit_price) || 0);
        }
        if (field === 'qty' && updated.item_id && typeof updated.available_stock === 'number') {
          updated.remark = updated.available_stock <= 0
            ? 'OutStock'
            : Number(updated.qty || 0) > updated.available_stock ? 'Insufficient Stock' : 'OnStock';
        }
        return updated;
      }
      return item;
    }));
  };

  // Remove item row
  const removeItemRow = (tempId: string | undefined) => {
    if (isCreatingNew ? !canAdd : !canEdit) return;
    setItems(items.filter(item => item.tempId !== tempId));
  };

  // Calculate grand total
  const grandTotal = items.reduce((sum, item) => sum + (item.amount || 0), 0);
  const vipEligibleDiscount = useMemo(() => {
    const current: VipDealDocument = {
      id: selectedInquiry?.id || 'new-inquiry',
      kind: 'sales_inquiry',
      salesDate,
      cancelled: selectedInquiry?.status === SalesInquiryStatus.CANCELLED || Boolean(selectedInquiry?.replaced_by_refno),
      deleted: Boolean(selectedInquiry?.is_deleted),
    };
    const monthKey = benefitMonthKey(salesDate);
    const lastMonthSpend = resolveLastMonthSpendForVipDocument({
      salesDate,
      lastMonthSales: postedSales.lastMonthSales,
      summaryRows: postedSales.summaryRows,
      today,
    });

    const rechecked = vipRecheckResult
      && vipRecheckResult.inquiryId === selectedInquiry?.id
      && vipRecheckResult.customerId === selectedCustomer?.id
      && vipRecheckResult.salesDate === salesDate;

    if (rechecked) {
      return computeVipDocumentDiscount({
        grandTotal,
        standing: vipRecheckResult.tier,
        percentage: vipRecheckResult.percentage,
        apply: vipRecheckResult.applied,
      });
    }

    return resolveDocumentVipDiscount({
      grandTotal,
      lastMonthSpend,
      vipConfig,
      current,
      silverDiscountRedeemed: postedSales.vipSilverDiscountRedeemedMonths.includes(monthKey),
    });
  }, [
    grandTotal,
    postedSales.lastMonthSales,
    postedSales.vipSilverDiscountRedeemedMonths,
    postedSales.summaryRows,
    salesDate,
    selectedCustomer?.id,
    selectedInquiry?.id,
    selectedInquiry?.is_deleted,
    selectedInquiry?.status,
    today,
    vipConfig,
    vipRecheckResult,
  ]);
  const vipOnlyDiscount = useMemo(() => (
    vipDisabled
      ? computeVipDocumentDiscount({
        grandTotal,
        standing: vipEligibleDiscount.tier,
        percentage: vipEligibleDiscount.percentage,
        apply: false,
      })
      : vipEligibleDiscount
  ), [grandTotal, vipDisabled, vipEligibleDiscount]);
  const referralCustomerId = selectedCustomer?.id || '';
  const referralInquiryRefno = !isCreatingNew ? selectedInquiry?.id || '' : '';
  const referralDataReady = Boolean(referralCustomerId) && referralData?.customerId === referralCustomerId;
  const loadReferrals = useCallback(async () => {
    const requestId = ++referralRequestRef.current;
    if (!referralCustomerId) {
      setReferralData(null);
      return;
    }
    try {
      const data = await listCustomerReferrals(referralCustomerId, referralInquiryRefno || undefined);
      if (requestId !== referralRequestRef.current) return;
      setReferralData({ customerId: referralCustomerId, ...data });
    } catch (error) {
      if (requestId !== referralRequestRef.current) return;
      console.error('Failed loading referrals:', error);
      setReferralData(null);
    }
  }, [referralCustomerId, referralInquiryRefno]);
  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);
  const selectedReferralChoice = useMemo(() => {
    if (selectedReferralId === null) return null;
    // A saved referral keeps the name/percent it was applied with.
    if (selectedInquiry?.referral_id === selectedReferralId && Number(selectedInquiry?.referral_percentage) > 0) {
      return { name: String(selectedInquiry.referral_name || ''), percentage: Number(selectedInquiry.referral_percentage) };
    }
    if (!referralDataReady || !referralData) return null;
    return { name: referralData.settings.name, percentage: referralData.settings.percentage };
  }, [referralData, referralDataReady, selectedInquiry?.referral_id, selectedInquiry?.referral_name, selectedInquiry?.referral_percentage, selectedReferralId]);
  const vipDiscount = useMemo(
    () => withReferralDiscount(vipOnlyDiscount, selectedReferralChoice),
    [selectedReferralChoice, vipOnlyDiscount]
  );
  const referralCustomerOptions = useMemo(
    () => allCustomers
      .filter((customer) => customer.id && customer.id !== referralCustomerId && customer.company)
      .map((customer) => ({ value: customer.id, label: customer.company })),
    [allCustomers, referralCustomerId]
  );
  const handleAddReferral = useCallback(async (referredCustomerId: string) => {
    if (!referralCustomerId) return;
    try {
      await addCustomerReferral(referralCustomerId, referredCustomerId);
      addToast({ type: 'success', title: 'Referral noted', description: 'The referral discount becomes available after their first Order Slip or Invoice.' });
      await loadReferrals();
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to note referral', description: error instanceof Error ? error.message : 'Please try again.' });
    }
  }, [addToast, loadReferrals, referralCustomerId]);
  const handleRemoveReferral = useCallback(async (referralId: number) => {
    try {
      await deleteCustomerReferral(referralId);
      await loadReferrals();
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to remove referral', description: error instanceof Error ? error.message : 'Please try again.' });
    }
  }, [addToast, loadReferrals]);
  const showVipToggle = Boolean(selectedCustomer?.id) && (vipDisabled || vipEligibleDiscount.applied);
  const activeInquiryNumber = !isCreatingNew && selectedInquiry?.inquiry_no ? selectedInquiry.inquiry_no : inquiryNo;
  const activeInquiryNumberDisplay = formatInquiryDisplayNo(activeInquiryNumber);
  const activeInquiryReferenceNo = activeInquiryNumber;

  const printableInquiry = useMemo<SalesInquiry | null>(() => {
    if (!selectedInquiry || isCreatingNew) return null;

    const printableItems: SalesInquiryItem[] = items.map((item, index) => ({
      id: item.tempId || `${selectedInquiry.id}-print-${index}`,
      inquiry_id: selectedInquiry.id,
      item_id: item.item_id || '',
      qty: Number(item.qty || 0),
      part_no: item.part_no || '',
      item_code: item.item_code || '',
      location: item.location || '',
      brand: item.brand || '',
      description: item.description || '',
      unit_price: Number(item.unit_price || 0),
      amount: Number(item.amount || 0),
      approval_status: item.approval_status || 'approved',
    }));

    return {
      ...selectedInquiry,
      // Saved inquiries must print their persisted number, never the local
      // draft counter that was shown before the server assigned the number.
      inquiry_no: selectedInquiry.inquiry_no || inquiryNo,
      sales_date: salesDate || selectedInquiry.sales_date,
      sales_time: salesTime || selectedInquiry.sales_time,
      sales_person: salesPerson || selectedInquiry.sales_person,
      delivery_address: deliveryAddress || selectedInquiry.delivery_address,
      reference_no: activeInquiryReferenceNo,
      customer_reference: customerReference || selectedInquiry.customer_reference,
      send_by: sendBy || selectedInquiry.send_by,
      price_group: priceGroup || selectedInquiry.price_group,
      credit_limit: creditLimit,
      terms: terms || selectedInquiry.terms,
      promise_to_pay: promiseToPay || selectedInquiry.promise_to_pay,
      po_number: poNumber || selectedInquiry.po_number,
      remarks: remarks || selectedInquiry.remarks,
      inquiry_type: showNewInquiryType ? (newInquiryType.trim() || inquiryType) : inquiryType,
      urgency: urgency || selectedInquiry.urgency,
      urgency_date: urgencyDate || selectedInquiry.urgency_date,
      grand_total: grandTotal,
      vip_applied: vipDiscount.applied,
      vip_tier: vipDiscount.tier,
      vip_percentage: vipDiscount.percentage,
      vip_discount_amount: vipDiscount.discountAmount,
      total_to_pay: vipDiscount.totalToPay,
      referral_name: vipDiscount.referralName,
      referral_percentage: vipDiscount.referralPercentage,
      referral_discount_amount: vipDiscount.referralAmount,
      items: printableItems,
    };
  }, [
    creditLimit,
    customerReference,
    deliveryAddress,
    grandTotal,
    activeInquiryReferenceNo,
    inquiryNo,
    inquiryType,
    isCreatingNew,
    items,
    newInquiryType,
    poNumber,
    priceGroup,
    promiseToPay,
    remarks,
    salesDate,
    salesTime,
    salesPerson,
    selectedInquiry,
    sendBy,
    showNewInquiryType,
    terms,
    urgency,
    urgencyDate,
    vipDiscount,
  ]);

  // Handle submit
  const handleSubmit = async (e: React.FormEvent, options?: { keepalive?: boolean }): Promise<boolean> => {
    e.preventDefault();
    if (loading || submitInFlightRef.current) return false;

    if (isCreatingNew ? !canAdd : !canEdit) return false;
    if (!isCreatingNew && selectedInquiry && selectedInquiry.is_editable === false) {
      addToast({
        type: 'warning',
        title: 'Inquiry locked',
        description: 'This inquiry can no longer be edited because it has already been converted to an invoice or order slip.',
      });
      return false;
    }

    const isPendingCreateConfirmationRetry = Boolean(
      selectedInquiry?.id && pendingCreateConfirmationId === selectedInquiry.id
    );
    if (!isPendingCreateConfirmationRetry && !validateInquiryForm()) {
      setSubmitCount((prev) => prev + 1);
      addToast({ type: 'warning', title: 'Fix validation issues', description: 'Review the highlighted fields and try again.' });
      return false;
    }

    submitInFlightRef.current = true;
    setLoading(true);
    setSubmitError('');
    try {
      if (!selectedCustomer?.id) {
        addToast({ type: 'warning', title: 'Missing customer', description: 'Please select a customer before saving.' });
        return false;
      }

      // Prepare inquiry type
      let finalInquiryType = inquiryType;
      if (showNewInquiryType && newInquiryType) {
        finalInquiryType = newInquiryType;
      }

      const inquiryData: SalesInquiryDTO = {
        contact_id: selectedCustomer.id,
        sales_date: salesDate,
        sales_time: salesTime,
        sales_person: selectedCustomer.salesman || '',
        sales_person_id: selectedCustomer.assignedAgentId || '',
        delivery_address: deliveryAddress,
        reference_no: activeInquiryReferenceNo,
        customer_reference: customerReference,
        send_by: sendBy,
        price_group: priceGroup,
        credit_limit: creditLimit,
        terms: terms,
        promise_to_pay: promiseToPay,
        po_number: poNumber,
        remarks: remarks,
        inquiry_type: finalInquiryType,
        urgency: urgency,
        urgency_date: urgency !== 'N/A' ? urgencyDate : undefined,
        status: selectedInquiry && !isCreatingNew ? selectedInquiry.status : SalesInquiryStatus.DRAFT,
        ...(replacementSourceId ? { replacement_of_refno: replacementSourceId } : {}),
        ...toVipSavePayload(vipDiscount),
        vip_disabled: vipDisabled,
        ...(referralDataReady ? { referral_id: selectedReferralId } : {}),
        items: items.map(({ tempId, isManual, isNew, ...rest }) => ({
          ...rest,
          // Keep the persisted inquiry-line ID so the API can distinguish
          // duplicate products that have different negotiated prices.
          ...(!isNew && /^\d+$/.test(String(tempId || '')) ? { id: String(tempId) } : {}),
          qty: rest.qty === '' ? 1 : Number(rest.qty) || 1,
          unit_price: Number(rest.unit_price) || 0,
        })),
      };

      if (selectedInquiry?.id) {
        const isPendingCreateConfirmation = pendingCreateConfirmationId === selectedInquiry.id;
        const updated = isPendingCreateConfirmation
          ? selectedInquiry
          : await updateSalesInquiry(selectedInquiry.id, inquiryData, options);
        const confirmation = await confirmSalesInquiry(updated.id, {
          permissionAction: isPendingCreateConfirmation ? 'add' : 'edit',
          keepalive: options?.keepalive,
        });
        const confirmedInquiry = await getSalesInquiry(updated.id);
        const finalInquiry = { ...(confirmedInquiry || updated), confirmed_at: confirmation.confirmed_at, created_at: confirmation.confirmed_at };
        await refetchInquiries();
        addToast({ type: 'success', message: 'Inquiry confirmed successfully.' });

        if (isPendingCreateConfirmation) {
          await notifyInquiryEvent(
            'Sales Inquiry Created',
            `Sales inquiry ${updated.inquiry_no || activeInquiryReferenceNo} has been created.`,
            'create',
            'pending',
            updated.id,
            { targetRoles: ['Owner', 'Manager', 'Approver'] }
          );
          setPendingCreateConfirmationId(null);
          setIsCreatingNew(false);
        } else {
          // Dispatch event to notify other views (e.g., sales order) to refresh
          window.dispatchEvent(new CustomEvent('inquiry:updated', {
            detail: {
              inquiryId: updated.id,
              inquiryNo: updated.inquiry_no,
              salesOrderId: updated.so_refno || undefined,
            }
          }));
        }

        setSelectedInquiry(finalInquiry);
        rememberVipResult(finalInquiry);
        loadInquiryIntoForm(finalInquiry);
        return true;
      }

      if (replacementSourceId) {
        const replacement = await replaceSalesInquiry(replacementSourceId, inquiryData);
        await refetchInquiries();
        setReplacementSourceId(null);
        setIsCreatingNew(false);
        setSelectedInquiry(replacement);
        rememberVipResult(replacement);
        loadInquiryIntoForm(replacement);
        addToast({ type: 'success', title: 'Linked inquiry copy created', description: `${replacement.inquiry_no} is linked to ${replacementSourceId}. The original remains active.` });
        return true;
      }

      const created = await createSalesInquiry(inquiryData, options);
      if (created?.id) {
        setSelectedInquiry({ ...(created as SalesInquiry), status: SalesInquiryStatus.DRAFT });
        setPendingCreateConfirmationId(created.id);
      }
      const confirmation = await confirmSalesInquiry(created.id, {
        permissionAction: 'add',
        keepalive: options?.keepalive,
      });
      const confirmedInquiry = await getSalesInquiry(created.id);
      await refetchInquiries();
      addToast({ type: 'success', message: 'Sales Inquiry confirmed successfully.' });

      if (created?.id && (created as SalesInquiry).contact_id) {
        await notifyInquiryEvent(
          'Sales Inquiry Created',
          `Sales inquiry ${(created as SalesInquiry).inquiry_no || activeInquiryReferenceNo} has been created.`,
          'create',
          'pending',
          created.id,
          { targetRoles: ['Owner', 'Manager', 'Approver'] }
        );
        setIsCreatingNew(false);
        setPendingCreateConfirmationId(null);
        const createdInquiry = {
          ...((confirmedInquiry || created) as SalesInquiry),
          confirmed_at: confirmation.confirmed_at,
          created_at: confirmation.confirmed_at,
          status: SalesInquiryStatus.DRAFT,
        };
        setSelectedInquiry(createdInquiry);
        rememberVipResult(createdInquiry);
        loadInquiryIntoForm(createdInquiry);
      } else {
        startNewInquiry();
      }
      return true;
    } catch (error) {
      console.error('Error creating inquiry:', error);
      const friendlyMessage = parseSupabaseError(error, 'sales inquiry');
      setSubmitError(friendlyMessage);
      addToast({ type: 'error', title: 'Unable to create inquiry', description: friendlyMessage, durationMs: 6000 });
      return false;
    } finally {
      submitInFlightRef.current = false;
      setLoading(false);
    }
  };

  const validateInquiryForm = () => {
    const errors: Record<string, string> = {};
    const customerCheck = validateRequired(selectedCustomer?.id, 'a customer');
    if (!customerCheck.isValid) errors.customer = customerCheck.message;
    const dateCheck = validateRequired(salesDate, 'a sales date');
    if (!dateCheck.isValid) errors.salesDate = dateCheck.message;
    else {
      const previousSalesDate = selectedInquiry?.sales_date ? String(selectedInquiry.sales_date).slice(0, 10) : null;
      const backdateCheck = validateDocumentDateWrite({
        hasBackdatedPosting: canBackdate,
        proposedYmd: salesDate,
        previousYmd: isCreatingNew ? null : previousSalesDate,
        todayYmd: salesDateMax,
      });
      if (backdateCheck.ok === false) errors.salesDate = backdateCheck.reason;
    }
    const timeCheck = validateRequired(salesTime, 'a sales time');
    if (!timeCheck.isValid) errors.salesTime = timeCheck.message;
    if (items.length === 0) {
      errors.items = 'Please add at least one item to the inquiry.';
    }
    if (isInvoiceSaleCustomer && items.length > INVOICE_ENTRY_LIMIT) {
      errors.items = 'Invoice-sale customers are limited to 16 entries per Sales Inquiry.';
    }
    const invalidItems = items.filter(item => !item.item_id && !item.isManual);
    if (invalidItems.length > 0) {
      errors.itemSelection = `Please select valid products for all items. ${invalidItems.length} item(s) are missing product details.`;
    }
    items.forEach((item) => {
      if (item.qty !== '') {
        const qtyCheck = validateNumeric(item.qty, 'quantity', 1);
        if (!qtyCheck.isValid) errors[`item-${item.tempId}-qty`] = qtyCheck.message;
      }
      const priceCheck = validateNumeric(item.unit_price, 'unit price', 0);
      if (!priceCheck.isValid) errors[`item-${item.tempId}-unit_price`] = priceCheck.message;
      if (item.isManual) {
        const descriptionCheck = validateRequired(item.description, 'a description');
        if (!descriptionCheck.isValid) errors[`item-${item.tempId}-description`] = descriptionCheck.message;
      }
    });
    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Handle delete
  const handleDeleteClick = () => {
    if (isCreatingNew ? !canAdd : !canDelete) return;
    if (!isCreatingNew && selectedInquiry && selectedInquiry.is_editable === false) {
      addToast({
        type: 'warning',
        title: 'Inquiry locked',
        description: 'This inquiry is locked because its sales order already has an invoice or order slip.',
      });
      return;
    }
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async () => {
    if (selectedInquiry && !isCreatingNew ? !canDelete : !canAdd) return;
    setDeleteConfirming(true);
    try {
      if (selectedInquiry && !isCreatingNew) {
        const ok = await deleteSalesInquiry(selectedInquiry.id);
        if (!ok) throw new Error('Delete failed');
        await refetchInquiries();
        addToast({ type: 'success', message: 'Inquiry deleted successfully!' });
        setSelectedInquiry(null);
        setLoadedSnapshot(null);
        setShowDeleteModal(false);
        return;
      }

      addToast({ type: 'success', message: 'Draft cleared.' });
      setShowDeleteModal(false);
      startNewInquiry();
    } catch (error) {
      console.error('Error deleting inquiry:', error);
      addToast({ type: 'error', message: 'Failed to delete inquiry' });
    } finally {
      setDeleteConfirming(false);
    }
  };

  const handleFinalizeInquiry = async () => {
    if (!canAdd && !canApprove) return;
    if (
      !selectedInquiry ||
      isCreatingNew ||
      (selectedInquiry.status !== SalesInquiryStatus.DRAFT && selectedInquiry.status !== SalesInquiryStatus.APPROVED)
    ) {
      return;
    }
    if (selectedInquiry.status === SalesInquiryStatus.DRAFT && !canApprove) {
      addToast({ type: 'error', message: 'You do not have Approve permission for Sales Inquiry.' });
      return;
    }
    // The Sales Order is created from the saved inquiry, so save what is on screen first.
    if (hasUnsavedSavedInquiryChanges && !(await handleSubmit({ preventDefault: () => undefined } as React.FormEvent))) return;

    setLoading(true);
    try {
      const creatorUserId = await resolveNotificationUserId(selectedInquiry.created_by, selectedInquiry.sales_person);
      if (selectedInquiry.status === SalesInquiryStatus.DRAFT) {
        const approvedInquiry = await approveInquiry(selectedInquiry.id);
        if (approvedInquiry?.id) {
          setSelectedInquiry(approvedInquiry);
          loadInquiryIntoForm(approvedInquiry);
        }
      }
      const order = await convertToOrder(selectedInquiry.id);

      let verifiedOrder = await getSalesOrder(order.id);
      if (!verifiedOrder) {
        addToast({ type: 'info', message: 'Verifying order creation...', durationMs: 3000 });
        for (let attempt = 0; attempt < 3 && !verifiedOrder; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          verifiedOrder = await getSalesOrder(order.id);
        }
      }

      if (!verifiedOrder) {
        addToast({ type: 'error', title: 'Order created but not accessible', description: 'The order was created but could not be verified. Please refresh and try again.', durationMs: 6000 });
        await refetchInquiries();
        return;
      }

      await refetchInquiries();
      addToast({ type: 'success', message: `Converted to Sales Order ${order.order_no || ''}`.trim() });
      await notifyInquiryEvent(
        'Sales Inquiry Converted',
        `Sales inquiry ${selectedInquiry.inquiry_no} has been converted to Sales Order ${order.order_no || ''}.`.trim(),
        'convert_to_so',
        'converted',
        selectedInquiry.id,
        {
          targetRoles: ['Owner', 'Manager'],
          targetUserIds: creatorUserId ? [creatorUserId] : [],
        }
      );

      window.dispatchEvent(new CustomEvent('salesorder:created', {
        detail: { orderId: order.id, orderNo: order.order_no }
      }));

      navigateToSalesOrder(order.id);
    } catch (error) {
      console.error('Error generating sales order:', error);
      const friendlyMessage = parseSupabaseError(error, 'sales order');
      addToast({ type: 'error', title: 'Unable to generate sales order', description: friendlyMessage, durationMs: 6000 });
    } finally {
      setLoading(false);
    }
  };

  const navigateToSalesOrder = (orderId: string) => {
    navigateWorkflow('sales-transaction-sales-order', { orderId });
  };

  const handleOpenConvertedOrder = async () => {
    if (!selectedInquiry || isCreatingNew) return;

    setLoading(true);
    try {
      // The inquiry stores the linked order reference directly. Use it first so
      // opening the order does not depend on a second, potentially stale link
      // lookup through the sales flow endpoint.
      const existingOrder = (selectedInquiry.so_refno
        ? await getSalesOrder(selectedInquiry.so_refno)
        : null) || await getSalesOrderByInquiry(selectedInquiry.id);
      if (!existingOrder?.id) {
        addToast({ type: 'warning', message: 'No linked sales order found for this inquiry yet.' });
        return;
      }

      navigateToSalesOrder(existingOrder.id);
    } catch (error) {
      console.error('Error opening linked sales order:', error);
      addToast({ type: 'error', message: 'Unable to open linked sales order.' });
    } finally {
      setLoading(false);
    }
  };

  const handleDiscardChanges = () => {
    if (isCreatingNew || !selectedInquiry || !loadedSnapshot) {
      startNewInquiry();
      return;
    }

    const snapshotCustomer = customerMap.get(loadedSnapshot.contactId) || null;
    setSelectedCustomer(snapshotCustomer);
    setSalesDate(loadedSnapshot.salesDate || getLocalDateInputValue());
    setSalesTime(loadedSnapshot.salesTime || getLocalTimeInputValue());
    setSalesPerson(loadedSnapshot.salesPerson);
    setDeliveryAddress(loadedSnapshot.deliveryAddress);
    setReferenceNo(loadedSnapshot.referenceNo);
    setCustomerReference(loadedSnapshot.customerReference);
    setSendBy(loadedSnapshot.sendBy);
    setPoNumber(loadedSnapshot.poNumber);
    setPriceGroup(loadedSnapshot.priceGroup);
    setCreditLimit(loadedSnapshot.creditLimit);
    setTerms(loadedSnapshot.terms);
    setPromiseToPay(loadedSnapshot.promiseToPay);
    setRemarks(loadedSnapshot.remarks);
    setInquiryType(loadedSnapshot.inquiryType);
    setShowNewInquiryType(loadedSnapshot.showNewInquiryType);
    setNewInquiryType(loadedSnapshot.newInquiryType);
    setUrgency(loadedSnapshot.urgency);
    setUrgencyDate(loadedSnapshot.urgencyDate);
    setVipDisabled(loadedSnapshot.vipDisabled);
    setSelectedReferralId(loadedSnapshot.selectedReferralId);
    setItems(loadedSnapshot.items);
    setValidationErrors({});
    setSubmitError('');
    setSubmitCount(0);
  };
  const isConversionLocked = Boolean(selectedInquiry && !isCreatingNew && selectedInquiry.is_editable === false);
  const isInquiryConfirmed = Boolean(selectedInquiry?.confirmed_at) && !isCreatingNew;
  const confirmedActionLabel = isInquiryConfirmed ? 'Save Changes' : 'Confirm';
  const isPendingCreateConfirmation = Boolean(selectedInquiry?.id && pendingCreateConfirmationId === selectedInquiry.id);
  const isReadOnly = selectedInquiry?.status === SalesInquiryStatus.CANCELLED || isConversionLocked || (isCreatingNew ? !canAdd : !canEdit) || isPendingCreateConfirmation;
  const canAddInquiryItem = !isReadOnly && Boolean(selectedCustomer?.id) && !invoiceEntryLimitReached;
  const canWriteInquiry = isCreatingNew ? canAdd : canEdit;
  const hasUnsavedSavedInquiryChanges = Boolean(
    selectedInquiry
    && !isCreatingNew
    && loadedSnapshot?.inquiryId === selectedInquiry.id
    && (
      (selectedCustomer?.id || '') !== loadedSnapshot.contactId
      || salesDate !== loadedSnapshot.salesDate
      || salesTime !== loadedSnapshot.salesTime
      || salesPerson !== loadedSnapshot.salesPerson
      || deliveryAddress !== loadedSnapshot.deliveryAddress
      || referenceNo !== loadedSnapshot.referenceNo
      || customerReference !== loadedSnapshot.customerReference
      || sendBy !== loadedSnapshot.sendBy
      || poNumber !== loadedSnapshot.poNumber
      || priceGroup !== loadedSnapshot.priceGroup
      || creditLimit !== loadedSnapshot.creditLimit
      || terms !== loadedSnapshot.terms
      || promiseToPay !== loadedSnapshot.promiseToPay
      || remarks !== loadedSnapshot.remarks
      || inquiryType !== loadedSnapshot.inquiryType
      || showNewInquiryType !== loadedSnapshot.showNewInquiryType
      || newInquiryType !== loadedSnapshot.newInquiryType
      || urgency !== loadedSnapshot.urgency
      || urgencyDate !== loadedSnapshot.urgencyDate
      || vipDisabled !== loadedSnapshot.vipDisabled
      || selectedReferralId !== loadedSnapshot.selectedReferralId
      || JSON.stringify(items) !== JSON.stringify(loadedSnapshot.items)
    )
  );
  const isInquiryPostedLike = Boolean(
    selectedInquiry
    && (
      selectedInquiry.status === SalesInquiryStatus.CONVERTED_TO_ORDER
      || selectedInquiry.status === SalesInquiryStatus.CANCELLED
      || isConversionLocked
    )
  );
  const canEditSalesDate = canMutateDocumentDateField({
    canEdit: canWriteInquiry && !isReadOnly,
    hasBackdatedPosting: canBackdate,
    isPosted: isInquiryPostedLike,
  });
  const salesDateMax = localTodayYmd();
  useEffect(() => {
    const confirmBeforeLeaving = async (keepalive = false): Promise<boolean> => {
      const hasSavedInquiry = Boolean(selectedInquiry?.id && !isCreatingNew);
      if (hasSavedInquiry && selectedInquiry?.confirmed_at && !hasUnsavedSavedInquiryChanges) return true;
      // A cancelled inquiry is closed: there is nothing to confirm or save, so leaving is always allowed.
      if (hasSavedInquiry && selectedInquiry?.status === SalesInquiryStatus.CANCELLED) return true;
      const hasDraftData = Boolean(
        selectedCustomer?.id || items.length || customerReference.trim() || sendBy.trim()
        || poNumber.trim() || remarks.trim() || promiseToPay.trim() || deliveryAddress.trim() || newInquiryType.trim()
        || urgencyDate.trim() || salesPerson.trim() || priceGroup.trim() || terms.trim() || creditLimit > 0
      );
      const untouchedNewDraft = !hasSavedInquiry && !hasDraftData;
      if (untouchedNewDraft) return true;
      if (hasSavedInquiry && (!canWriteInquiry || isReadOnly)) {
        if (!canAdd && !canEdit) return true;
        try {
          const confirmation = await confirmSalesInquiry(selectedInquiry!.id, {
            permissionAction: canEdit ? 'edit' : 'add',
            keepalive,
          });
          setSelectedInquiry((current) => current?.id === selectedInquiry?.id
            ? { ...current, confirmed_at: confirmation.confirmed_at, created_at: confirmation.confirmed_at }
            : current);
          return true;
        } catch (error) {
          addToast({ type: 'error', title: 'Unable to confirm inquiry', description: error instanceof Error ? error.message : 'Please try again.' });
          return false;
        }
      }
      return handleSubmit({ preventDefault: () => undefined } as React.FormEvent, { keepalive });
    };
    const handleBeforeAppNavigation = (event: Event) => {
      const customEvent = event as CustomEvent<{ targetTab?: string; waitUntil: (promise: Promise<boolean>) => void }>;
      if (!customEvent.detail?.targetTab || customEvent.detail.targetTab === SALES_INQUIRY_TAB_ID) return;
      customEvent.detail?.waitUntil(confirmBeforeLeaving());
    };
    window.addEventListener('sales-inquiry:before-navigation', handleBeforeAppNavigation);
    return () => {
      window.removeEventListener('sales-inquiry:before-navigation', handleBeforeAppNavigation);
    };
  }, [addToast, canAdd, canEdit, canWriteInquiry, creditLimit, customerReference, deliveryAddress, handleSubmit, hasUnsavedSavedInquiryChanges, isCreatingNew, isReadOnly, items.length, newInquiryType, poNumber, priceGroup, promiseToPay, referenceNo, remarks, salesDate, salesPerson, salesTime, selectedCustomer?.id, selectedInquiry?.confirmed_at, selectedInquiry?.id, selectedInquiry?.status, sendBy, terms, urgency, urgencyDate]);
  const handlePrint = async () => {
    if (!printableInquiry) return;
    setJpegCaptureMode(false);
    setShowPrintPreview(true);
  };
  const handlePrintNow = async () => {
    window.print();
    setShowPrintPreview(false);
    setJpegCaptureMode(false);
  };
  const handleExportJpeg = async () => {
    if (!printableInquiry) {
      addToast({
        type: 'warning',
        title: 'Nothing to export',
        description: 'Select a saved sales inquiry first.',
      });
      return;
    }
    if (exportingJpeg) return;
    try {
      setExportingJpeg(true);
      setJpegCaptureMode(true);
      setShowPrintPreview(true);
    } catch (error) {
      addToast({ type: 'error', title: 'Unable to prepare export', description: error instanceof Error ? error.message : 'Please try again.' });
    }
  };
  const handlePrintSheetReady = useCallback(async (sheet: HTMLElement) => {
    if (!jpegCaptureMode) return;
    try {
      const safeInquiryNo = (activeInquiryNumberDisplay || 'sales-inquiry').replace(/[^a-z0-9-]+/gi, '-');
      await exportPrintSheetAsJpeg({
        element: sheet,
        filename: `${safeInquiryNo}-sales-inquiry.jpg`,
      });
      addToast({ type: 'success', message: 'Sales inquiry JPEG exported.' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      console.error('Error exporting sales inquiry JPEG:', error);
      addToast({
        type: 'error',
        title: 'Unable to export JPEG',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setShowPrintPreview(false);
      setJpegCaptureMode(false);
      setExportingJpeg(false);
    }
  }, [activeInquiryNumberDisplay, addToast, jpegCaptureMode]);
  const priceGroupDisplay = priceGroup || normalizePriceGroup(priceGroup);
  const canGenerateSO = canGenerateSalesOrderFromInquiry(selectedInquiry, canAdd, isCreatingNew, isConversionLocked, canApprove);
  const inquiryGuidance = (() => {
    if (isCreatingNew) {
      return {
        title: 'Create a clear inquiry',
        description: 'Select the customer, add requested items, and save the inquiry before generating a sales order.',
        tone: 'info' as const,
      };
    }
    if (!selectedInquiry) {
      return {
        title: 'Select an inquiry',
        description: 'Choose an inquiry from the list to review details, update follow-up information, or generate a sales order.',
        tone: 'default' as const,
      };
    }
    if (isConversionLocked) {
      return {
        title: 'Inquiry converted',
        description: 'This inquiry is locked because it already has downstream sales documents.',
        tone: 'success' as const,
      };
    }
    if (selectedInquiry.status === SalesInquiryStatus.CANCELLED) {
      return {
        title: 'Cancelled inquiry',
        description: 'This record is preserved for reference. Create a new inquiry for fresh work.',
        tone: 'danger' as const,
      };
    }
    if (canGenerateSO) {
      return {
        title: 'Next step: generate sales order',
        description: 'Review customer terms and items, then generate the sales order when ready.',
        tone: 'success' as const,
      };
    }
    return {
      title: 'Review inquiry',
      description: 'Keep customer request details clear so the sales order handoff is clean.',
      tone: 'info' as const,
    };
  })();
  const convertedOrderId = String(selectedInquiry?.so_refno || '').trim();
  const canOpenConvertedOrder = Boolean(!isCreatingNew && selectedInquiry && convertedOrderId);
  const currentMonthLabel = new Date(salesDate || Date.now()).toLocaleDateString('en-PH', { month: 'long' });
  const summaryCustomer = selectedCustomer as (Contact & {
    since?: string;
  }) | null;
  const selectedCustomerCreditLimit = Number(creditLimit || summaryCustomer?.creditLimit || 0);
  const selectedCustomerBalance = Number(summaryCustomer?.balance || 0);
  const exceedsCreditLimit = selectedCustomerCreditLimit > 0 && selectedCustomerBalance > selectedCustomerCreditLimit;
  const summaryCells = useMemo(
    () =>
      buildSalesInquiryCustomerSummary({
        selected: Boolean(selectedCustomer),
        ishinomotoSales: postedSales.ishinomotoSales,
        currentMonthSales: postedSales.currentMonthSales,
        customerSince: summaryCustomer?.since || summaryCustomer?.customerSince || null,
        creditLimit,
        terms,
        balance: selectedCustomer ? selectedCustomerBalance : null,
        priceCode: selectedCustomer ? (summaryCustomer?.priceCode || summaryCustomer?.priceGroup || null) : null,
        discountCode: selectedCustomer ? (summaryCustomer?.discountCode || 'regular') : null,
        preferredBrand: selectedCustomer ? formatPreferredBrand(summaryCustomer?.preferredBrand) : null,
        monthLabel: currentMonthLabel,
        vipConfig,
      }),
    [
      creditLimit,
      currentMonthLabel,
      postedSales.currentMonthSales,
      postedSales.ishinomotoSales,
      selectedCustomer,
      selectedCustomerBalance,
      summaryCustomer?.customerSince,
      summaryCustomer?.discountCode,
      summaryCustomer?.priceCode,
      summaryCustomer?.priceGroup,
      summaryCustomer?.preferredBrand,
      summaryCustomer?.since,
      terms,
      vipConfig,
    ]
  );
  const displayMetricValue = (value: number | string | undefined | null, isCurrency = false) => {
    if (value === '' || value === null || value === undefined) return '—';
    if (typeof value === 'number') return isCurrency ? formatCurrency(value) : String(value);
    const numericValue = Number(value);
    if (isCurrency && Number.isFinite(numericValue)) {
      return formatCurrency(numericValue);
    }
    return String(value).trim() || '—';
  };
  const monthOptions = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  const remarkClassName = (remark?: string) => {
    if (remark === 'OutStock' || remark === 'Insufficient Stock') return 'text-green-600 underline';
    if (remark === 'NotListed') return 'text-red-600';
    return 'text-slate-900 dark:text-slate-100';
  };
  const displayInquiryItemRemark = (remark?: string) => {
    if (remark === 'OnStock') return 'On Stock';
    if (remark === 'OutStock' || remark === 'Insufficient Stock') return 'Out of Stock';
    if (remark === 'NotListed') return 'Not Listed';
    return '';
  };
  const isManualItem = (item: InquiryItemRow) => Boolean(item.isManual);
  const canEditItemUnitPrice = (_item: InquiryItemRow) =>
    !isReadOnly && canEditUnitPrice;

  const legacyInputClass = 'h-[34px] w-full rounded-[4px] border border-[#c9c9c9] bg-white px-3 text-[13px] text-[#333] outline-none focus:border-[#7a9ab5] disabled:bg-[#f2f2f2] disabled:text-[#777]';
  const legacyLabelClass = 'whitespace-nowrap text-right text-[16px] font-semibold text-[#29475f]';
  const formatLegacyListDate = (value?: string | null) => {
    if (!value) return '';
    return formatDisplayDate(value);
  };
  const formatLegacyListDateTime = (dateValue?: string | null, timeValue?: string | null) => {
    const dateLabel = formatLegacyListDate(dateValue);
    const timeLabel = String(timeValue || '').slice(0, 5);
    return [dateLabel, timeLabel].filter(Boolean).join(' ');
  };
  const formatInquiryCreatedAt = (inquiry?: SalesInquiry | null) => {
    if (inquiry?.confirmed_at) {
      return formatLegacyListDateTime(inquiry.confirmed_at.slice(0, 10), inquiry.confirmed_at.slice(11, 16));
    }
    return formatLegacyListDateTime(inquiry?.sales_date, inquiry?.sales_time);
  };
  const formatInquiryPreparedTime = (inquiry: SalesInquiry) =>
    (inquiry.confirmed_at ? inquiry.confirmed_at.slice(11) : inquiry.sales_time || '').slice(0, 5);
  const clearInquiryFilters = () => {
    const today = new Date();
    setSearchTerm('');
    setCustomerFilterId('');
    setStatusFilter('all');
    setFilterDay('');
    setFilterMonth(String(today.getMonth() + 1));
    setFilterYear(String(today.getFullYear()));
    setDateFilterApplied(false);
    void refetchInquiries();
  };
  const customerFilterName = customerFilterId ? customerMap.get(customerFilterId)?.company || '' : '';
  const filteredByLabel = `${customerFilterName ? `Customer: ${customerFilterName}, ` : ''}Year: ${filterYear || 'All'} Month: ${filterMonth ? monthOptions[Number(filterMonth) - 1]?.slice(0, 3) : 'All'},${filterDay ? ` Day: ${filterDay}` : ''}`;
  const customerFilterOptions = useMemo(
    () => allCustomers
      .filter((customer) => customer.id && customer.company)
      .map((customer) => ({ value: customer.id, label: customer.company }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [allCustomers]
  );

  const legacyLayout = (
    <div className="min-h-full overflow-y-auto bg-[#f4f4f4] px-5 py-10 text-[#202020] dark:bg-[#f4f4f4] dark:text-[#202020]" style={{ fontFamily: 'Arial, sans-serif' }}>
      <div className="mx-auto w-full max-w-[1680px] space-y-[26px]">
        <section className="overflow-hidden rounded-[5px] border border-[#d7d7d7] bg-white">
          <div className="flex min-h-[83px] flex-col gap-5 border-b border-[#d7d7d7] px-[35px] py-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-[5px]">
              <button type="button" onClick={() => setShowSearchModal(true)} className="rounded-[4px] bg-[#5d82a2] px-[13px] py-[9px] text-[14px] text-white hover:bg-[#50738f]">Search</button>
              <button type="button" onClick={clearInquiryFilters} className="rounded-[4px] bg-[#4caf50] px-[13px] py-[9px] text-[14px] text-white hover:bg-[#43a047]">Refresh</button>
              {canAdd && <button type="button" onClick={startNewInquiry} disabled={isPendingCreateConfirmation} className="rounded-[4px] bg-[#4caf50] px-[13px] py-[9px] text-[14px] text-white hover:bg-[#43a047] disabled:cursor-not-allowed disabled:opacity-50">Create New</button>}
              <ModuleRecordAction
                tab="maintenance-customer-customer-database"
                payload={{ action: 'create', status: 'Prospective' }}
                className="rounded-[4px] bg-[#5d82a2] px-[13px] py-[9px] text-[14px] text-white hover:bg-[#50738f]"
                newWindowLabel="Open Prospective customer in new window"
              >
                Prospective
              </ModuleRecordAction>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-0">
              <span className="mr-[30px] text-[20px] font-semibold text-[#29475f]">By Month:</span>
              <input type="number" min="1" max="31" value={filterDay} onChange={(event) => setFilterDay(event.target.value)} className="h-[34px] w-[44px] rounded-l-[3px] border border-[#cfcfcf] bg-white px-2 text-[13px] outline-none" aria-label="Filter day" />
              <select value={filterMonth} onChange={(event) => setFilterMonth(event.target.value)} className="h-[34px] w-[174px] border-y border-[#cfcfcf] bg-white px-4 text-[13px] outline-none" aria-label="Filter month">
                {monthOptions.map((month, index) => <option key={month} value={String(index + 1)}>{month}</option>)}
              </select>
              <input type="number" value={filterYear} onChange={(event) => setFilterYear(event.target.value)} className="h-[34px] w-[87px] border border-[#cfcfcf] bg-white px-3 text-[13px] outline-none" aria-label="Filter year" />
              <button type="button" onClick={() => setDateFilterApplied(true)} className="ml-0 h-[34px] rounded-r-[4px] bg-[#4caf50] px-[13px] text-[14px] text-white hover:bg-[#43a047]">Filter</button>
            </div>
          </div>

          <div className="h-[207px] px-[25px] py-[25px]">
            <div className="mb-[10px] text-[13px]"><strong>Filtered By:</strong> {filteredByLabel}</div>
            <div data-testid="sales-inquiry-list" className="max-h-[132px] overflow-x-auto overflow-y-auto lg:overflow-x-hidden">
              <table className="w-full min-w-[1100px] table-fixed border-collapse text-[13px] lg:min-w-0">
                <colgroup>{inquiryListColumnWidths.map((width, index) => <col key={`${width}-${index}`} style={{ width }} />)}</colgroup>
                <thead className="sticky top-0 z-10 bg-white"><tr className="border-b-2 border-[#d5d5d5] text-left text-[14px] font-semibold">
                  <th className="px-2 pb-2">Created At</th><th className="px-2 pb-2">Customer</th><th className="px-2 pb-2">SI No.</th><th className="px-2 pb-2">SO No.</th><th className="px-2 pb-2">Transaction No.</th><th className="px-2 pb-2">Sales Agent</th><th className="px-2 pb-2">Prepared By</th><th className="px-2 pb-2">Status</th>
                </tr></thead>
                <tbody>
                  {listLoading ? <tr><td colSpan={8} className="border border-[#d7d7d7] px-2 py-4 text-center text-[#777]">Loading inquiries...</td></tr> : filteredInquiries.length === 0 ? <tr><td colSpan={8} className="border border-[#d7d7d7] px-2 py-4 text-center text-[#777]">No inquiries found.</td></tr> : filteredInquiries.map((inquiry) => {
                    const customer = customerMap.get(inquiry.contact_id);
                    const isActive = selectedInquiry?.id === inquiry.id && !isCreatingNew;
                    const rowColor = inquiry.status === SalesInquiryStatus.CANCELLED ? 'text-[#d33]' : isActive ? 'text-[#245d91]' : 'text-[#202020]';
                    const preparedTime = formatInquiryPreparedTime(inquiry);
                    return <tr key={inquiry.id} onClick={() => selectInquiryAndSync(inquiry)} className={`cursor-pointer hover:bg-[#f7f7f7] ${rowColor}`}>
                      <td className="border border-[#d7d7d7] px-2 py-[9px]">{formatInquiryCreatedAt(inquiry)}</td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px] truncate" title={customer?.company || ''}>{customer?.company || ''}</td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px]"><ModuleRecordLink tab="sales-transaction-sales-inquiry" payload={{ inquiryId: inquiry.id }} mode="push" onOpen={() => void selectInquiry(inquiry)} className="underline">{formatInquiryDisplayNo(inquiry.inquiry_no)}</ModuleRecordLink>{canAdd && inquiry.confirmed_at && inquiry.status !== SalesInquiryStatus.CANCELLED && !inquiry.so_refno && !inquiry.replaced_by_refno && <button type="button" aria-label={`Copy inquiry ${formatInquiryDisplayNo(inquiry.inquiry_no)}`} title="Repeat SI (linked copy)" onClick={(event) => { event.stopPropagation(); void handleStartReplacement(inquiry); }} className="ml-1 inline-flex rounded p-1 text-[#337ab7] hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"><Copy aria-hidden="true" className="h-3.5 w-3.5" /></button>}</td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px] underline">{inquiry.so_refno ? <ModuleRecordAction tab="sales-transaction-sales-order" payload={{ orderId: inquiry.so_refno }} className="underline" newWindowLabel="Open sales order in new window">{inquiry.so_no || inquiry.so_refno}</ModuleRecordAction> : (inquiry.so_no || '')}</td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px] underline">{inquiry.invoice_no || inquiry.dr_no || ''}</td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px] truncate">{inquiry.sales_person || ''}</td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px] [overflow-wrap:anywhere]">
                        {inquiry.created_by_name?.trim() || '—'}
                        {preparedTime && <div className="text-[11px] text-[#666]">{preparedTime}</div>}
                      </td>
                      <td className="border border-[#d7d7d7] px-2 py-[9px] [overflow-wrap:anywhere]">{inquiry.status}{formatNoSaleReason(inquiry.no_sale_reason, inquiry.no_sale_reason_note) && <div className="text-[11px] font-semibold text-[#b06b00]">Reason: {formatNoSaleReason(inquiry.no_sale_reason, inquiry.no_sale_reason_note)}</div>}{inquiry.replacement_of_inquiry_no && <div className="text-[11px] text-[#666]" title={`Copied from ${inquiry.replacement_of_inquiry_no}`}>Copy of {inquiry.replacement_of_inquiry_no}</div>}{inquiry.replaced_by_inquiry_no && <div className="text-[11px] text-[#666]" title={`Copied as ${inquiry.replaced_by_inquiry_no}`}>Copied as {inquiry.replaced_by_inquiry_no}</div>}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section ref={salesInquiryExportRef} className="min-h-[695px] overflow-visible rounded-[5px] border border-[#d7d7d7] bg-white">
          <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-3 border-b border-[#d7d7d7] px-5 py-3">
            <div className="flex items-center gap-3">
              <div className="relative flex h-full items-center text-[18px] font-semibold text-[#29475f] after:absolute after:bottom-[-1px] after:left-0 after:h-px after:w-[135px] after:bg-[#6a92b3]">SALES INQUIRY</div>
              <VipStandingBadge tier={vipDiscount.tier} />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3 lg:gap-[28px]">
              <button
                type="button"
                onClick={handleExportJpeg}
                disabled={exportingJpeg}
                data-jpeg-export-ignore
                className="inline-flex h-[35px] items-center gap-2 rounded-[4px] bg-[#5d82a2] px-3 text-[13px] font-semibold text-white hover:bg-[#50738f] disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {exportingJpeg ? 'Exporting...' : 'Export JPEG'}
              </button>
              <span className="text-[23px] font-semibold text-[#29475f]">INQ No. :</span>
              <input readOnly value={activeInquiryNumberDisplay} className="h-[35px] w-[116px] rounded-[4px] border border-[#c9c9c9] bg-[#f2f2f2] px-3 text-[12px] text-[#444]" />
            </div>
          </div>

          <form id="salesInquiryLegacyForm" onSubmit={handleSubmit} className="px-[25px] pb-[30px] pt-[38px]">
            <ValidationSummary errors={validationErrors} summaryKey={submitCount} />
            {selectedInquiry?.confirmed_at && <p className="mb-3 text-xs text-slate-500">Confirmed at: <time dateTime={selectedInquiry.confirmed_at}>{selectedInquiry.confirmed_at}</time></p>}
            {submitError && <div className="mb-3 rounded border border-[#e8b5b5] bg-[#fff3f3] px-3 py-2 text-[12px] text-[#a33]">{submitError}</div>}
            {isConversionLocked && <div className="mb-3 rounded border border-[#e1c57b] bg-[#fff9e9] px-3 py-2 text-[12px] text-[#725b1b]">This inquiry is locked because it already has a sales document.</div>}

            <div className="mb-[35px] overflow-x-auto">
              <table className="w-full min-w-[900px] table-fixed border-collapse text-center text-[13px]">
                <thead>
                  <tr>
                    {summaryCells.map((cell) => (
                      <th key={cell.label} className="border border-[#d7d7d7] px-2 py-[10px] font-normal">{cell.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {summaryCells.map((cell) => (
                      <td key={cell.label} className="border border-[#d7d7d7] px-2 py-2">{displayMetricValue(cell.value, cell.isCurrency)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
              {selectedCustomer?.id && selectedInquiry?.id && !isCreatingNew && selectedInquiry.is_editable !== false && !selectedInquiry.so_refno && !selectedInquiry.invoice_no && !selectedInquiry.dr_no && <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleRecheckVipDiscount()}
                  disabled={vipRechecking}
                  aria-busy={vipRechecking}
                  data-jpeg-export-ignore
                  className="inline-flex min-h-[34px] items-center rounded-[4px] bg-[#5d82a2] px-3 text-[12px] font-semibold text-white hover:bg-[#50738f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315574] disabled:cursor-wait disabled:opacity-60"
                >
                  {vipRechecking ? 'Rechecking VIP Discount…' : 'Recheck VIP Discount'}
                </button>
              </div>}
            </div>

            {exceedsCreditLimit && <div className="mb-3 text-center text-[12px] text-[#b06b00]">Balance exceeds credit limit. The old system treats this as informational only, so inquiry creation can still proceed.</div>}

            <table className="w-full border-separate border-spacing-y-[9px] text-[13px]">
              <tbody>
                <tr><td><div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-y-2 xl:grid-cols-[15%_31%_9%_10%_9%_9%_8%_9%]"><label className={legacyLabelClass}>Sold to :</label><div className="pl-3"><CustomerAutocomplete contacts={customers} selectedCustomer={selectedCustomer} disabled={isReadOnly} onSelect={(customer) => handleCustomerSelect(customer)} placeholder="Select Customer" inputClassName={`h-[34px] rounded-[4px] border-[#c9c9c9] bg-white text-center text-[13px] ${validationErrors.customer ? 'border-red-400' : ''}`} /></div><label className={legacyLabelClass}>Date :</label><div className="pl-2"><input type="date" required disabled={isReadOnly || !canEditSalesDate} max={salesDateMax} value={salesDate} onChange={(event) => setSalesDate(event.target.value)} className={legacyInputClass} /></div><label className={legacyLabelClass}>Time :</label><div className="pl-2"><input type="time" required disabled={isReadOnly} value={salesTime} onChange={(event) => setSalesTime(event.target.value)} className={legacyInputClass} /></div><label className={legacyLabelClass}>Sales Agent:</label><div className="pl-2"><input type="text" readOnly value={salesPerson} className={legacyInputClass} /></div></div></td></tr>
                <tr><td><div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-y-2 xl:grid-cols-[17%_40%_10.5%_10.5%_9.5%_12.5%]"><label className={legacyLabelClass}>Delivery Address :</label><div className="relative flex gap-1 pl-3"><input type="text" disabled={isReadOnly || !selectedCustomer} value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} className={legacyInputClass} /><button type="button" disabled={isReadOnly || !selectedCustomer || deliveryAddressOptions.length === 0} onClick={() => setDeliveryAddressMenuOpen((open) => !open)} className="rounded border border-[#c9c9c9] px-2 text-[11px] disabled:bg-[#f2f2f2] disabled:text-[#777]">Select</button>{deliveryAddressMenuOpen && <div className="absolute left-3 right-0 top-full z-20 mt-1 max-h-40 overflow-y-auto rounded border border-slate-200 bg-white p-1 shadow-lg">{deliveryAddressOptions.map((address) => <button key={address} type="button" onClick={() => { setDeliveryAddress(address); setDeliveryAddressMenuOpen(false); }} className="block w-full rounded px-2 py-1.5 text-left text-[12px] hover:bg-slate-100">{address}</button>)}</div>}</div><label className={legacyLabelClass}>Our Reference:</label><div className="pl-2"><input type="text" readOnly value={activeInquiryReferenceNo} className={legacyInputClass} /></div><label className={legacyLabelClass}>Your Reference:</label><div className="pl-2"><select disabled={isReadOnly || !selectedCustomer} value={customerReference} onChange={(event) => setCustomerReference(event.target.value)} className={legacyInputClass}><option value="">Select reference</option>{customerReferenceOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></div></div></td></tr>
                <tr><td><div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-y-2 xl:grid-cols-[12%_20%_10%_19%_10%_11%_9%_9%]"><label className={legacyLabelClass}>Send By:</label><div className="pl-3"><SearchableSelect value={sendBy} options={courierOptions.map((option) => ({ value: option.name, label: option.name }))} onChange={setSendBy} placeholder="Select..." searchPlaceholder="Search courier..." disabled={isReadOnly} /></div><label className={legacyLabelClass}>Price Code:</label><div className="pl-2"><select disabled={isReadOnly || !selectedCustomer} value={priceGroup} onChange={(event) => void handlePriceGroupChange(event.target.value)} className={legacyInputClass}>{!selectedCustomer && <option value="">Select</option>}{WRITABLE_PRICING_GROUP_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div><label className={legacyLabelClass}>Credit Limit:</label><div className="pl-2"><input type="text" readOnly value={creditLimit ? creditLimit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''} className={legacyInputClass} /></div><label className={legacyLabelClass}>Terms Strictly:</label><div className="pl-2"><input type="text" readOnly value={terms} className={legacyInputClass} /></div></div></td></tr>
                <tr><td><div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-y-2 xl:grid-cols-[17%_63%_10%_10%]"><label className={legacyLabelClass}>Promise to Pay:</label><div className="pl-3"><input type="text" disabled={isReadOnly} value={promiseToPay} onChange={(event) => setPromiseToPay(event.target.value)} placeholder="if applicable" className={legacyInputClass} /></div><label className={legacyLabelClass}>PO No.:</label><div className="pl-2"><input type="text" disabled={isReadOnly} value={poNumber} onChange={(event) => setPoNumber(event.target.value)} placeholder="if applicable" className={legacyInputClass} /></div></div></td></tr>
                <tr><td><div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-y-2 xl:grid-cols-[17%_63%_10%_10%]"><label className={legacyLabelClass}>Remarks:</label><div className="pl-3"><SearchableSelect value={remarks} options={remarkTemplateOptions.map((option) => ({ value: option.name, label: option.name }))} onChange={setRemarks} placeholder="No Remark" searchPlaceholder="Search remarks..." disabled={isReadOnly} /></div><label className={legacyLabelClass}>Inquiry Type:</label><div className="pl-2"><select disabled={isReadOnly} value={showNewInquiryType ? 'AddNew' : inquiryType} onChange={(event) => { if (event.target.value === 'AddNew') { setShowNewInquiryType(true); setInquiryType('General'); } else { setInquiryType(event.target.value); setShowNewInquiryType(false); } }} className={legacyInputClass}><option value="General">Phone Call</option><option value="Bulk Order">Bulk Order</option><option value="AddNew">Add New Type</option></select></div></div></td></tr>
                {showNewInquiryType && <tr><td><div className="ml-[17%] w-[40%] pl-3"><input type="text" disabled={isReadOnly} value={newInquiryType} onChange={(event) => setNewInquiryType(event.target.value)} placeholder="Input Inquiry Type" className={legacyInputClass} /></div></td></tr>}
                <tr><td><div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-y-2 xl:grid-cols-[15%_45%_10%_11%_19%]"><label className={legacyLabelClass}>Urgency/Type:</label><div className="pl-3"><select disabled={isReadOnly} value={urgency} onChange={(event) => setUrgency(event.target.value)} className={legacyInputClass}><option value="N/A">N/A</option><option value="Urgent">Urgent</option><option value="By Schedule">By Schedule</option></select></div><label className={legacyLabelClass}>Urgency/Date:</label><div className="pl-2"><input type="date" disabled={isReadOnly || urgency === 'N/A'} value={urgencyDate} onChange={(event) => setUrgencyDate(event.target.value)} className={legacyInputClass} /></div><div></div></div></td></tr>
                {selectedInquiry && !isCreatingNew && <tr><td><DiscountRemarks value={selectedInquiry.discount_remarks} labelClassName={legacyLabelClass} /></td></tr>}
                {selectedInquiry && !isCreatingNew && !selectedInquiry.so_refno && <tr><td><SalesInquiryNoSaleReasonField key={selectedInquiry.id} inquiry={selectedInquiry} canEdit={canEdit} labelClassName={legacyLabelClass} inputClassName={legacyInputClass} onSaved={handleNoSaleReasonSaved} /></td></tr>}
              </tbody>
            </table>

            <button type="button" aria-label="Add Item" onClick={addItemRow} disabled={!canAddInquiryItem} aria-describedby={!isReadOnly && !selectedCustomer?.id ? 'sales-inquiry-customer-required' : undefined} data-jpeg-export-ignore className="mt-[9px] sm:ml-[190px] rounded-[3px] bg-[#91a9bd] px-[12px] py-[8px] text-[12px] text-white hover:bg-[#7e99b0] disabled:opacity-50">Add Inquiry</button>
            {!isReadOnly && !selectedCustomer?.id && (
              <p id="sales-inquiry-customer-required" data-jpeg-export-ignore className="mt-2 text-[12px] text-[#555] sm:ml-[190px]">
                Select a customer before adding inquiry items.
              </p>
            )}
            {isInvoiceSaleCustomer && <p className="ml-[190px] mt-2 text-[12px] text-[#6b7280]">Invoice-sale customers can have up to {INVOICE_ENTRY_LIMIT} entries ({items.length}/{INVOICE_ENTRY_LIMIT}).</p>}
            <button type="submit" aria-label="Create Inquiry" className="sr-only">Create Inquiry</button>

            <div className="mt-[24px] overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-[12px]">
                <thead><tr className="border-b-2 border-[#d5d5d5] text-center text-[14px] font-semibold">
                  <th className="w-[70px] px-2 pb-2">Qty.</th><th className="w-[140px] px-2 pb-2">Part No.</th><th className="w-[140px] px-2 pb-2">Item Code</th><th className="w-[120px] px-2 pb-2">Location</th><th className="w-[120px] px-2 pb-2">Brand</th><th className="px-2 pb-2">Description</th><th className="w-[105px] px-2 pb-2">Unit price</th><th className="w-[105px] px-2 pb-2">Amount</th><th className="w-[120px] px-2 pb-2">Remark</th><th className="w-[175px] px-2 pb-2">Actions</th>
                </tr></thead>
                <tbody>{items.map((item) => <tr key={item.tempId} className="border-b border-[#e1e1e1]">
                  <td className="px-1 py-2"><input type="number" min="1" disabled={isReadOnly} value={item.qty} onChange={(event) => updateItemRow(item.tempId, 'qty', event.target.value === '' ? '' : Number(event.target.value))} className="w-full border border-[#ccc] px-1 py-1 text-center" /></td>
                  <td className="px-2 py-2 text-center">{isManualItem(item) ? <input value={item.part_no || ''} onChange={(event) => updateItemRow(item.tempId, 'part_no', event.target.value.toUpperCase())} className="w-full border border-[#ccc] px-1 py-1" /> : item.part_no || ''}</td>
                  <td className="px-2 py-2 text-center">{isManualItem(item) ? <input value={item.item_code || ''} onChange={(event) => updateItemRow(item.tempId, 'item_code', event.target.value.toUpperCase())} className="w-full border border-[#ccc] px-1 py-1" /> : item.item_code || ''}</td>
                  <td className="px-2 py-2 text-center">{item.location || ''}</td>
                  <td className="px-2 py-2 text-center">{item.brand || ''}</td>
                  <td className="px-2 py-2">{!item.item_id && !isManualItem(item) ? <button type="button" onClick={() => handleOpenProductModal(item.tempId!)} className="text-[#337ab7] underline">Click to search product</button> : isManualItem(item) ? <input value={item.description || ''} onChange={(event) => updateItemRow(item.tempId, 'description', event.target.value.toUpperCase())} className="w-full border border-[#ccc] px-1 py-1" /> : item.description || ''}</td>
                  <td className="px-2 py-2 text-right"><input type="number" readOnly={!canEditItemUnitPrice(item)} value={item.unit_price} onChange={(event) => updateItemRow(item.tempId, 'unit_price', Number(event.target.value))} className="w-full border border-[#ccc] bg-white px-1 py-1 text-right read-only:bg-[#f5f5f5]" aria-label={`Unit price for ${item.part_no || item.item_code || 'item'}`} /></td>
                  <td className="px-2 py-2 text-right">{Number(item.amount || 0).toFixed(2)}</td>
                  <td className={`px-2 py-2 text-center ${remarkClassName(item.remark)}`}>{displayInquiryItemRemark(item.remark)}</td>
                  <td className="px-2 py-2 text-center"><div className="flex flex-wrap items-center justify-center gap-2">
                    {canExportInquiryItemImages && item.item_id && !isManualItem(item) && <InquiryItemImageExportButton productId={item.item_id} productLabel={item.description || item.part_no || item.item_code || 'product'} />}
                    <button type="button" onClick={() => removeItemRow(item.tempId)} disabled={isReadOnly} className="text-[#c84848] underline disabled:opacity-40">Remove</button>
                  </div></td>
                </tr>)}</tbody>
                <tfoot>
                  <tr>
                    <td colSpan={7} className="px-2 py-3 text-right font-bold">Grand Total:</td>
                    <td className="px-2 py-3">
                      <span data-jpeg-export-plain-value className="inline-flex min-h-[24px] items-center rounded-full bg-[#6f91af] px-3 py-1 font-bold leading-tight text-white">{grandTotal.toFixed(2)}</span>
                    </td>
                    <td colSpan={2}></td>
                  </tr>
                  <VipDocumentTotals
                    discount={vipDiscount}
                    formatMoney={(value) => value.toFixed(2)}
                    grandTotalColSpan={9}
                  />
                </tfoot>
              </table>
            </div>

            {showVipToggle && <div data-jpeg-export-ignore className="mt-3 flex flex-wrap items-center justify-end gap-2 text-[13px] text-[#29475f]">
              <span id="vip-discount-toggle-label">VIP Discount</span>
              <button
                type="button"
                role="switch"
                aria-checked={!vipDisabled}
                aria-labelledby="vip-discount-toggle-label"
                disabled={isReadOnly}
                onClick={() => setVipDisabled((value) => !value)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5d82a2] disabled:cursor-not-allowed disabled:opacity-50 ${vipDisabled ? 'bg-[#c9c9c9]' : 'bg-[#4caf50]'}`}
              >
                <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${vipDisabled ? 'translate-x-0.5' : 'translate-x-[22px]'}`} />
              </button>
              <span className="min-w-[28px] font-semibold">{vipDisabled ? 'OFF' : 'ON'}</span>
            </div>}
            {referralDataReady && referralData && <SalesInquiryReferralPanel
              settings={referralData.settings}
              referrals={referralData.referrals}
              customerOptions={referralCustomerOptions}
              selectedReferralId={selectedReferralId}
              onSelectReferral={setSelectedReferralId}
              onAddReferral={handleAddReferral}
              onRemoveReferral={handleRemoveReferral}
              toggleDisabled={isReadOnly}
              canNote={canWriteInquiry}
            />}
            {(items.length > 0 || (!isCreatingNew && selectedInquiry)) && <div data-jpeg-export-ignore className="mt-3 flex flex-wrap items-center gap-[5px] border-t border-[#e3e3e3] pt-4">
              {(isCreatingNew ? canAdd : canDelete) && !isPendingCreateConfirmation && <button type="button" onClick={handleDeleteClick} className="rounded-[4px] bg-[#d64b47] px-[20px] py-[9px] text-[13px] text-white">{isCreatingNew ? 'Clear' : 'Cancel'}</button>}
              {printableInquiry && <button type="button" onClick={() => void handlePrint()} className="rounded-[4px] bg-[#4caf50] px-[20px] py-[9px] text-[13px] text-white">Print</button>}
              {canWriteInquiry && <button type="submit" disabled={loading || (isReadOnly && !isPendingCreateConfirmation)} className="rounded-[4px] bg-[#4caf50] px-[20px] py-[9px] text-[13px] text-white disabled:cursor-not-allowed disabled:opacity-50">{loading ? (isInquiryConfirmed ? 'Saving...' : 'Confirming...') : confirmedActionLabel}</button>}
              {canGenerateSO && <button type="button" onClick={handleFinalizeInquiry} disabled={loading} className="ml-auto rounded-[4px] bg-[#4caf50] px-[20px] py-[9px] text-[13px] text-white disabled:opacity-50">Generate SO</button>}
              {canOpenConvertedOrder && (
                <ModuleRecordAction
                  tab="sales-transaction-sales-order"
                  payload={{ orderId: convertedOrderId }}
                  onOpen={() => void handleOpenConvertedOrder()}
                  className="rounded-[4px] border border-[#ccc] px-[16px] py-[9px] text-[13px]"
                  newWindowLabel="Open sales order in new window"
                >
                  Open Sales Order
                </ModuleRecordAction>
              )}
              {canWriteInquiry && <button type="button" onClick={addManualItemRow} disabled={isReadOnly || invoiceEntryLimitReached} className="rounded-[4px] bg-[#5d82a2] px-[16px] py-[9px] text-[13px] text-white disabled:opacity-50">Not Listed Product</button>}
            </div>}
          </form>
        </section>
      </div>

      {showSearchModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
        <div className="w-full max-w-[560px] rounded-[5px] bg-white shadow-xl">
          <div className="border-b border-[#ddd] px-5 py-4 text-[20px] font-semibold text-[#333]">Search Options</div>
          <div className="space-y-4 px-6 py-5">
            <div className="grid grid-cols-[130px_minmax(0,1fr)] items-center gap-3 text-[14px]"><span id="sales-inquiry-customer-filter-label" className="text-right">Customer</span><SearchableSelect value={customerFilterId} options={[{ value: '', label: 'All Customers' }, ...customerFilterOptions]} onChange={setCustomerFilterId} placeholder="All Customers" searchPlaceholder="Search customer..." ariaLabelledBy="sales-inquiry-customer-filter-label" /></div>
            <label className="grid grid-cols-[130px_1fr] items-center gap-3 text-[14px]"><span className="text-right">Ref No.</span><input autoFocus value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Input Ref No." className={legacyInputClass} /></label>
            <label className="grid grid-cols-[130px_1fr] items-center gap-3 text-[14px]"><span className="text-right">Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | SalesInquiryStatus)} className={legacyInputClass}><option value="all">All Statuses</option>{oldSystemInquiryStatuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
          </div>
          <div className="flex justify-end gap-2 border-t border-[#ddd] px-5 py-4"><button type="button" onClick={() => setShowSearchModal(false)} className="rounded-[4px] border border-[#ccc] px-4 py-2 text-[13px]">Close</button><button type="button" onClick={() => setShowSearchModal(false)} className="rounded-[4px] bg-[#4caf50] px-4 py-2 text-[13px] text-white">Submit</button></div>
        </div>
      </div>}

      {showPrintPreview && printableInquiry && (
        <SalesInquiryPrintPreview
          inquiry={printableInquiry}
          customer={selectedCustomer}
          inquiryNumberLabel={activeInquiryNumberDisplay}
          preparedBy={String(printableInquiry.created_by_name || getLocalAuthSession()?.userProfile?.full_name || '').trim()}
          vipConfig={vipConfig}
          currentMonthSales={postedSales.currentMonthSales}
          canEditWarranty={isMasterUserAccount(currentUser)}
          captureMode={jpegCaptureMode}
          onSheetReady={handlePrintSheetReady}
          onPrint={handlePrintNow}
          onClose={() => {
            setShowPrintPreview(false);
            setJpegCaptureMode(false);
            setExportingJpeg(false);
          }}
        />
      )}
      {showDeleteModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"><div className="w-full max-w-sm rounded-[5px] bg-white p-5 shadow-xl"><h3 className="mb-3 text-[18px] font-semibold">{selectedInquiry && !isCreatingNew ? 'Cancel Sales Inquiry' : 'Clear Sales Inquiry'}</h3><p className="mb-5 text-[14px] text-[#555]">{selectedInquiry && !isCreatingNew ? 'Are you sure you want to cancel this Sales Inquiry?' : 'Are you sure you want to clear this draft?'}</p><div className="flex justify-end gap-2"><button type="button" onClick={() => setShowDeleteModal(false)} className="rounded border border-[#ccc] px-4 py-2 text-[13px]">Close</button><button type="button" onClick={handleDeleteConfirm} disabled={deleteConfirming} className="rounded bg-[#337ab7] px-4 py-2 text-[13px] text-white">{deleteConfirming ? 'Working...' : 'Proceed'}</button></div></div></div>}
      <ProductSearchModal
        isOpen={showProductModal}
        onClose={handleCloseProductModal}
        onSelect={handleProductSelect}
        customerName={selectedCustomer?.company || ''}
        assignedAgentId={selectedCustomer?.assignedAgentId}
        currentUser={getLocalAuthSession()?.userProfile || null}
      />
      <NotListedItemModal
        isOpen={showNotListedItemModal}
        onClose={() => setShowNotListedItemModal(false)}
        onConfirm={handleConfirmNotListedItem}
      />
    </div>
  );

  return legacyLayout;

  return (
    <div className="w-full flex flex-col bg-slate-50 dark:bg-slate-950 p-3 gap-4">
      <PageHeader
        eyebrow="Sales Transaction"
        title="Sales Inquiry"
        subtitle="Capture customer requests, validate item details, and move clean inquiries into sales orders."
        icon={<MessageSquareText className="h-6 w-6 text-brand-blue" />}
        meta={
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {inquiries.length.toLocaleString()} inquiries on page
            </span>
            {!isCreatingNew && selectedInquiry?.status && (
              <span className="rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">
                Selected: {selectedInquiry.status}
              </span>
            )}
          </div>
        }
        actions={
          <button
            type="button"
            onClick={startNewInquiry}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-blue px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            New Inquiry
          </button>
        }
      />
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 mb-4">
        <div className="flex flex-col gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startNewInquiry}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-brand-blue text-white text-sm font-semibold hover:bg-blue-700 transition-colors"
              >
                <Plus className="w-4 h-4" />
                New Inquiry
              </button>
              <button
                type="button"
                onClick={() => void refetchInquiries()}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <RefreshCcw className="w-4 h-4" />
                Refresh
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | SalesInquiryStatus)}
                className="px-2 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                {oldSystemInquiryStatuses.map((status) => (
                  <option key={status} value={status}>
                    {status.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search inquiry or customer"
                className="w-56 px-2 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200"
              />
              <input
                type="number"
                min="1"
                max="31"
                value={filterDay}
                onChange={(e) => setFilterDay(e.target.value)}
                placeholder="Day"
                className="w-20 px-2 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200"
              />
              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="w-36 px-2 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200"
              >
                <option value="">Month</option>
                {monthOptions.map((month, index) => (
                  <option key={month} value={String(index + 1)}>
                    {month}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                placeholder="Year"
                className="w-24 px-2 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200"
              />
              <button
                type="button"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold"
              >
                Filter
              </button>
            </div>
          </div>
        </div>
        <div className="px-4 py-3">
          {listLoading && <div className="py-6 text-sm text-slate-500 dark:text-slate-400">Loading inquiries...</div>}
          {!listLoading && filteredInquiries.length === 0 && (
            <div className="py-6 text-sm text-slate-500 dark:text-slate-400">No inquiries found.</div>
          )}
          {!listLoading && filteredInquiries.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  {inquiryListColumnWidths.map((width) => (
                    <col key={width} style={{ width }} />
                  ))}
                </colgroup>
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr className="text-left text-slate-700 dark:text-slate-200">
                    <th className="px-3 py-2 font-semibold">Created At</th>
                    <th className="px-3 py-2 font-semibold">Customer</th>
                    <th className="px-3 py-2 font-semibold">SI No.</th>
                    <th className="px-3 py-2 font-semibold">SO No.</th>
                    <th className="px-3 py-2 font-semibold">Transaction No.</th>
                    <th className="px-3 py-2 font-semibold">Sales Agent</th>
                    <th className="px-3 py-2 font-semibold">Prepared By</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
              </table>
              <div className="max-h-[160px] overflow-y-auto border border-t-0 border-slate-200 dark:border-slate-800">
                <table className="w-full table-fixed text-sm">
                  <colgroup>
                    {inquiryListColumnWidths.map((width) => (
                      <col key={width} style={{ width }} />
                    ))}
                  </colgroup>
                  <tbody>
                    {filteredInquiries.map((inquiry) => {
                      const customer = customerMap.get(inquiry.contact_id);
                      const isActive = selectedInquiry?.id === inquiry.id && !isCreatingNew;
                      const rowTone =
                        inquiry.status === SalesInquiryStatus.CANCELLED
                          ? 'text-red-600'
                          : isActive
                            ? 'text-brand-blue'
                            : 'text-slate-700 dark:text-slate-200';
                      const preparedTime = formatInquiryPreparedTime(inquiry);
                      return (
                        <tr
                          key={inquiry.id}
                          onClick={() => void selectInquiry(inquiry)}
                          className={`cursor-pointer border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 ${rowTone}`}
                        >
                          <td className="px-3 py-2">{formatInquiryCreatedAt(inquiry) || '—'}</td>
                          <td className="px-3 py-2">
                            <div className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={customer?.company || '—'}>
                              {customer?.company || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex min-w-0 items-start gap-2">
                              <span className="min-w-0 break-all leading-5" title={formatInquiryDisplayNo(inquiry.inquiry_no) || '—'}>
                                {formatInquiryDisplayNo(inquiry.inquiry_no) || '—'}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startNewInquiry();
                                }}
                                className="shrink-0 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                                aria-label="Repeat inquiry"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="min-w-0 break-all leading-5" title={inquiry.so_no || '—'}>
                              {inquiry.so_no || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="min-w-0 break-all leading-5" title={inquiry.invoice_no || inquiry.dr_no || '—'}>
                              {inquiry.invoice_no || inquiry.dr_no || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={inquiry.sales_person || '—'}>
                              {inquiry.sales_person || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2 [overflow-wrap:anywhere]">
                            {inquiry.created_by_name?.trim() || '—'}
                            {preparedTime && <div className="text-xs text-slate-500 dark:text-slate-400">{preparedTime}</div>}
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={inquiry.status} className="text-[10px] px-2 py-0.5" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      <div ref={salesInquiryExportRef as React.RefObject<HTMLDivElement>} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h4 className="font-bold text-base uppercase text-slate-900 dark:text-slate-100">SALES INQUIRY</h4>
          <div className="flex items-center gap-2">
            <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">INQ No.:</label>
            <input
              readOnly
              value={activeInquiryNumberDisplay}
              className="w-40 inline-block px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200"
            />
            {!isCreatingNew && selectedInquiry?.status && (
              <StatusBadge status={selectedInquiry.status} className="text-[10px] px-2 py-0.5" />
            )}
          </div>
        </div>

        <div className="p-4">
          <div className="overflow-x-auto">
            <ValidationSummary errors={validationErrors} summaryKey={submitCount} />
            {selectedInquiry?.confirmed_at && <p className="mb-3 text-xs text-slate-500">Confirmed at: <time dateTime={selectedInquiry.confirmed_at}>{selectedInquiry.confirmed_at}</time></p>}
            {submitError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 mb-4">{submitError}</div>
            )}
            {isConversionLocked && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 mb-4">
                This inquiry is locked. Old-system behavior stops inquiry editing once the linked sales order has already been converted to an invoice or order slip.
              </div>
            )}
            <div className="mb-4 space-y-3">
              <WorkflowGuidance
                title={inquiryGuidance.title}
                description={inquiryGuidance.description}
                tone={inquiryGuidance.tone}
              />
              <RecordTrustStrip
                items={[
                  { label: 'Document No.', value: activeInquiryNumberDisplay },
                  { label: 'Status', value: !isCreatingNew && selectedInquiry?.status ? <StatusBadge status={selectedInquiry.status} /> : 'Draft' },
                  { label: 'Created By', value: selectedInquiry?.created_by_name || selectedInquiry?.created_by || '-' },
                  { label: 'Created Date/Time', value: formatInquiryCreatedAt(selectedInquiry) || formatLegacyListDateTime(salesDate, salesTime) || '-' },
                ]}
              />
            </div>

            <form id="salesInquiryForm" onSubmit={handleSubmit} className="space-y-4">
              <table className="w-full table-fixed border border-slate-200 dark:border-slate-800 text-sm text-center mb-4">
                <thead>
                  <tr>
                    {summaryCells.map((cell) => (
                      <th key={cell.label} className="bg-slate-50 dark:bg-slate-800 font-semibold py-2 px-2 border border-slate-200 dark:border-slate-800">{cell.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="text-slate-700 dark:text-slate-200">
                    {summaryCells.map((cell) => (
                      <td key={cell.label} className="py-2 px-2 border border-slate-200 dark:border-slate-800">{displayMetricValue(cell.value, cell.isCurrency)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>

              {exceedsCreditLimit && (
                <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  Balance exceeds credit limit. The old system treats this as informational only, so inquiry creation can still proceed.
                </div>
              )}

              <table width="100%" cellPadding="8" className="tlbcustom text-sm text-slate-700 dark:text-slate-200">
                <colgroup>
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '22%' }} />
                </colgroup>
                <tbody>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Sold to:</td>
                    <td>
                      <CustomerAutocomplete
                        contacts={customers}
                        selectedCustomer={selectedCustomer}
                        disabled={isReadOnly}
                        onSelect={(customer) => handleCustomerSelect(customer)}
                        inputClassName={validationErrors.customer ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'}
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <CallCustomerButton
                          phoneNumber={selectedCustomer?.phone || selectedCustomer?.mobile}
                          customerId={selectedCustomer?.id}
                          label="Call"
                        />
                        {selectedCustomer && !selectedCustomer.phone && !selectedCustomer.mobile && (
                          <span className="text-[11px] text-slate-500">No phone number on file</span>
                        )}
                      </div>
                      {validationErrors.customer && <p className="mt-1 text-[11px] text-rose-600">{validationErrors.customer}</p>}
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Date:</td>
                    <td>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          required
                          disabled={isReadOnly || !canEditSalesDate}
                          max={salesDateMax}
                          value={salesDate}
                          onChange={(e) => setSalesDate(e.target.value)}
                          className={`w-full px-2 py-1.5 border rounded bg-white dark:bg-slate-800 text-sm ${validationErrors.salesDate ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'} ${isReadOnly || !canEditSalesDate ? 'opacity-60 cursor-not-allowed' : ''}`}
                        />
                        <input
                          type="time"
                          required
                          disabled={isReadOnly}
                          value={salesTime}
                          onChange={(e) => setSalesTime(e.target.value)}
                          className={`w-full px-2 py-1.5 border rounded bg-white dark:bg-slate-800 text-sm ${validationErrors.salesTime ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'} ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                        />
                      </div>
                      {validationErrors.salesDate && <p className="mt-1 text-[11px] text-rose-600">{validationErrors.salesDate}</p>}
                      {validationErrors.salesTime && <p className="mt-1 text-[11px] text-rose-600">{validationErrors.salesTime}</p>}
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Sales Agent:</td>
                    <td>
                      <input type="text" readOnly value={salesPerson} className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 text-sm" />
                    </td>
                  </tr>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Delivery Address:</td>
                    <td>
                      <input type="text" disabled={isReadOnly} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`} />
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Our Reference:</td>
                    <td>
                      <input type="text" readOnly value={activeInquiryReferenceNo} className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 text-sm" />
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Your Reference:</td>
                    <td>
                      <select
                        disabled={isReadOnly || !selectedCustomer}
                        value={customerReference}
                        onChange={(e) => setCustomerReference(e.target.value)}
                        className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly || !selectedCustomer ? 'opacity-60 cursor-not-allowed' : ''}`}
                      >
                        <option value="">{selectedCustomer ? 'Select reference…' : 'Select a customer first'}</option>
                        {customerReferenceOptions.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Price Code:</td>
                    <td>
                      {isReadOnly ? (
                        <input
                          type="text"
                          readOnly
                          value={priceGroupDisplay}
                          className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 text-sm"
                        />
                      ) : (
                        <select
                          disabled={isReadOnly || !selectedCustomer}
                          value={priceGroup}
                          onChange={(e) => handlePriceGroupChange(e.target.value)}
                          className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly || !selectedCustomer ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          {!selectedCustomer && <option value="">Select a customer first</option>}
                          {WRITABLE_PRICING_GROUP_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Credit Limit:</td>
                    <td>
                      {isReadOnly ? (
                        <input type="text" readOnly value={formatCurrency(creditLimit || 0)} className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 text-sm opacity-60 cursor-not-allowed" />
                      ) : (
                        <input
                          type="text"
                          value={creditLimit || ''}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.]/g, '');
                            setCreditLimit(parseFloat(raw) || 0);
                          }}
                          className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm"
                        />
                      )}
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Terms Strictly:</td>
                    <td>
                      <input type="text" readOnly value={terms} className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 text-sm" />
                    </td>
                  </tr>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Preferred Brand:</td>
                    <td>
                      <input
                        type="text"
                        readOnly
                        value={selectedCustomer ? formatPreferredBrand(summaryCustomer?.preferredBrand) : ''}
                        className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 text-sm"
                      />
                    </td>
                    <td colSpan={4}></td>
                  </tr>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Promise to Pay:</td>
                    <td colSpan={3}>
                      <input type="text" disabled={isReadOnly} value={promiseToPay} onChange={(e) => setPromiseToPay(e.target.value)} placeholder="if applicable" className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`} />
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">PO No.:</td>
                    <td>
                      <input type="text" disabled={isReadOnly} value={poNumber} onChange={(e) => setPoNumber(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`} />
                    </td>
                  </tr>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Remark:</td>
                    <td colSpan={3}>
                      <SearchableSelect
                        value={remarks}
                        options={remarkTemplateOptions.map(r => ({
                          value: r.name,
                          label: r.name,
                        }))}
                        onChange={(val) => setRemarks(val)}
                        placeholder="Select remark…"
                        searchPlaceholder="Search remarks..."
                        disabled={isReadOnly}
                      />
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Inquiry Type:</td>
                    <td>
                      <div className="space-y-2">
                        <select
                          disabled={isReadOnly}
                          value={showNewInquiryType ? 'AddNew' : inquiryType}
                          onChange={(e) => {
                            if (e.target.value === 'AddNew') {
                              setShowNewInquiryType(true);
                              setInquiryType('General');
                            } else {
                              setInquiryType(e.target.value);
                              setShowNewInquiryType(false);
                            }
                          }}
                          className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          <option value="General">General Inquiry</option>
                          <option value="Bulk Order">Bulk Order</option>
                          <option value="AddNew">+ Add New</option>
                        </select>
                        {showNewInquiryType && (
                          <input type="text" disabled={isReadOnly} value={newInquiryType} onChange={(e) => setNewInquiryType(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`} placeholder="New inquiry type" />
                        )}
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap">Send By:</td>
                    <td>
                      <SearchableSelect
                        value={sendBy}
                        options={courierOptions.map(c => ({
                          value: c.name,
                          label: c.name,
                        }))}
                        onChange={(val) => setSendBy(val)}
                        placeholder="Select…"
                        searchPlaceholder="Search courier..."
                        disabled={isReadOnly}
                      />
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap text-red-600">Urgency/Type:</td>
                    <td>
                      <select disabled={isReadOnly} value={urgency} onChange={(e) => setUrgency(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}>
                        <option value="N/A">Normal</option>
                        <option value="Low">Low</option>
                        <option value="High">High</option>
                      </select>
                    </td>
                    <td className="text-right font-semibold text-sm pr-2 whitespace-nowrap text-red-600">Urgency/Date:</td>
                    <td>
                      <input type="date" disabled={isReadOnly || urgency === 'N/A'} value={urgencyDate} onChange={(e) => setUrgencyDate(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${(isReadOnly || urgency === 'N/A') ? 'opacity-60 cursor-not-allowed' : ''}`} />
                    </td>
                  </tr>
                </tbody>
              </table>

              <hr className="border-slate-200 dark:border-slate-800" />

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">Inquiry Items</div>
                  <button
                    type="button"
                    onClick={addItemRow}
                    disabled={!canAddInquiryItem}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-brand-blue font-semibold text-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors ${isReadOnly ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    <Plus className="w-4 h-4" />
                    ADD ITEM
                  </button>
                </div>

                {validationErrors.items && <div className="px-3 pt-2 text-sm text-rose-600">{validationErrors.items}</div>}
                {validationErrors.itemSelection && <div className="px-3 pt-2 text-sm text-rose-600">{validationErrors.itemSelection}</div>}

                <div className="overflow-x-auto">
                  <table className="w-full table-auto border-collapse text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-800">
                      <tr className="text-left text-slate-700 dark:text-slate-200">
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">#</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Qty</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Part No.</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Item Code</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Location</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Brand</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Description</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Unit Price</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Amount</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">Remark</th>
                        <th className="px-3 py-2 border-b border-slate-200 dark:border-slate-800"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.length === 0 && (
                        <tr>
                          <td colSpan={11} className="px-3 py-10 text-center text-slate-500 dark:text-slate-400">
                            No items added.
                          </td>
                        </tr>
                      )}
                      {items.map((item, idx) => (
                        <tr key={item.tempId} className="odd:bg-white even:bg-slate-50 dark:odd:bg-slate-900 dark:even:bg-slate-800/30">
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">{idx + 1}</td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            <input
                              type="number"
                              disabled={isReadOnly || invoiceEntryLimitReached}
                              value={item.qty}
                              onChange={(e) =>
                                updateItemRow(
                                  item.tempId,
                                  'qty',
                                  e.target.value === '' ? '' : parseInt(e.target.value, 10) || ''
                                )
                              }
                              className={`w-20 px-2 py-1.5 border rounded bg-white dark:bg-slate-800 text-sm text-right ${validationErrors[`item-${item.tempId}-qty`] ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'} ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                            />
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            {isManualItem(item) ? (
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-slate-500 dark:text-slate-400">P-</span>
                                <input
                                  type="text"
                                  disabled={isReadOnly}
                                  value={item.part_no || ''}
                                  onChange={(e) => updateItemRow(item.tempId, 'part_no', e.target.value.toUpperCase())}
                                  placeholder="Part no."
                                  className={`w-full min-w-[110px] px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                                />
                              </div>
                            ) : (
                              item.part_no || '—'
                            )}
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            {isManualItem(item) ? (
                              <input
                                type="text"
                                disabled={isReadOnly}
                                value={item.item_code || ''}
                                onChange={(e) => updateItemRow(item.tempId, 'item_code', e.target.value.toUpperCase())}
                                placeholder="Item code"
                                className={`w-full min-w-[110px] px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                              />
                            ) : (
                              item.item_code || '—'
                            )}
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            {isManualItem(item) ? (
                              <input
                                type="text"
                                disabled={isReadOnly}
                                value={item.location || ''}
                                onChange={(e) => updateItemRow(item.tempId, 'location', e.target.value)}
                                placeholder="Application / location"
                                className={`w-full min-w-[130px] px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                              />
                            ) : (
                              item.location || '—'
                            )}
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            {isManualItem(item) ? (
                              <input
                                type="text"
                                disabled={isReadOnly}
                                value={item.brand || ''}
                                onChange={(e) => updateItemRow(item.tempId, 'brand', e.target.value.toUpperCase())}
                                placeholder="Brand"
                                className={`w-full min-w-[110px] px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                              />
                            ) : (
                              item.brand || '—'
                            )}
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            {isManualItem(item) ? (
                              <div className="space-y-1">
                                <input
                                  type="text"
                                  disabled={isReadOnly}
                                  value={item.description || ''}
                                  onChange={(e) => updateItemRow(item.tempId, 'description', e.target.value.toUpperCase())}
                                  placeholder="Description"
                                  className={`w-full min-w-[220px] px-2 py-1.5 border rounded bg-white dark:bg-slate-800 text-sm ${validationErrors[`item-${item.tempId}-description`] ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'} ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                                />
                                {validationErrors[`item-${item.tempId}-description`] && (
                                  <p className="text-[11px] text-rose-600">{validationErrors[`item-${item.tempId}-description`]}</p>
                                )}
                              </div>
                            ) : !item.item_id ? (
                              <button
                                type="button"
                                disabled={isReadOnly}
                                onClick={() => handleOpenProductModal(item.tempId!)}
                                className={`text-brand-blue hover:underline ${isReadOnly ? 'opacity-60 cursor-not-allowed no-underline' : ''}`}
                              >
                                Click to search product
                              </button>
                            ) : (
                              item.description || '—'
                            )}
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            <input
                              type="number"
                              disabled={!canEditItemUnitPrice(item)}
                              value={item.unit_price}
                              onChange={(e) =>
                                updateItemRow(
                                  item.tempId,
                                  'unit_price',
                                  e.target.value === '' ? '' : parseFloat(e.target.value) || ''
                                )
                              }
                              aria-label={`Unit price for ${item.part_no || item.item_code || 'item'}`}
                              className={`w-28 px-2 py-1.5 border rounded bg-white dark:bg-slate-800 text-sm text-right ${validationErrors[`item-${item.tempId}-unit_price`] ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'} ${!canEditItemUnitPrice(item) ? 'opacity-60 cursor-not-allowed' : ''}`}
                            />
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 text-right">{formatCurrency(item.amount || 0)}</td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            <div className="space-y-1">
                              <input
                                type="text"
                                disabled={isReadOnly}
                                value={item.remark || ''}
                                onChange={(e) => updateItemRow(item.tempId, 'remark', e.target.value)}
                                className={`w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-sm ${remarkClassName(item.remark)} ${isReadOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
                              />
                            </div>
                          </td>
                          <td className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-2">
                              {canExportInquiryItemImages && item.item_id && !isManualItem(item) && (
                                <InquiryItemImageExportButton
                                  productId={item.item_id}
                                  productLabel={item.description || item.part_no || item.item_code || 'product'}
                                />
                              )}
                              <button
                                type="button"
                                disabled={isReadOnly}
                                onClick={() => removeItemRow(item.tempId)}
                                className={`p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors ${isReadOnly ? 'opacity-60 cursor-not-allowed hover:bg-transparent' : ''}`}
                                aria-label="Remove item"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                              {!item.item_id && !isManualItem(item) && (
                                <button
                                  type="button"
                                  disabled={isReadOnly}
                                  onClick={() => handleOpenProductModal(item.tempId!)}
                                  className={`text-xs text-brand-blue hover:underline ${isReadOnly ? 'opacity-60 cursor-not-allowed no-underline' : ''}`}
                                >
                                  Click to search product
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={7} className="px-3 py-3 border-t border-slate-200 dark:border-slate-800"></td>
                        <td className="px-3 py-3 text-right font-bold border-t border-slate-200 dark:border-slate-800">Grand Total</td>
                        <td className="px-3 py-3 border-t border-slate-200 dark:border-slate-800">
                          <span data-jpeg-export-plain-value className="inline-flex min-h-[24px] items-center rounded-full bg-brand-blue/10 px-3 py-1 font-bold leading-tight text-brand-blue">{formatCurrency(grandTotal)}</span>
                        </td>
                        <td colSpan={2} className="border-t border-slate-200 dark:border-slate-800"></td>
                      </tr>
                      <VipDocumentTotals
                        discount={vipDiscount}
                        formatMoney={formatCurrency}
                        grandTotalColSpan={8}
                      />
                      <tr>
                        <td colSpan={6} className="px-3 py-3 border-t border-slate-200 dark:border-slate-800">
                          <div className="flex flex-wrap items-center gap-2">
                            {canGenerateSO && (
                              <button
                                type="button"
                                onClick={handleFinalizeInquiry}
                                disabled={loading}
                                className="px-4 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                              >
                                {loading ? 'WORKING…' : 'Generate SO'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={addManualItemRow}
                              disabled={isReadOnly}
                              className={`px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors ${isReadOnly ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                              Not Listed Product
                            </button>
                          </div>
                        </td>
                        <td colSpan={2} className="border-t border-slate-200 dark:border-slate-800"></td>
                        <td className="px-3 py-3 text-right font-semibold border-t border-slate-200 dark:border-slate-800">Transaction Type</td>
                        <td className="px-3 py-3 border-t border-slate-200 dark:border-slate-800">
                          <span className="inline-flex rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                            {selectedCustomer?.transactionType || '—'}
                          </span>
                        </td>
                        <td className="border-t border-slate-200 dark:border-slate-800"></td>
                      </tr>
                      {canOpenConvertedOrder && (
                        <tr>
                          <td colSpan={8} className="border-t border-slate-200 dark:border-slate-800"></td>
                          <td className="px-3 py-3 text-right font-semibold border-t border-slate-200 dark:border-slate-800">SO No.</td>
                          <td className="px-3 py-3 border-t border-slate-200 dark:border-slate-800">
                            <ModuleRecordAction
                              tab="sales-transaction-sales-order"
                              payload={{ orderId: convertedOrderId }}
                              onOpen={() => void handleOpenConvertedOrder()}
                              className="text-brand-blue font-semibold hover:underline"
                              newWindowLabel="Open sales order in new window"
                            >
                              Open Sales Order
                            </ModuleRecordAction>
                          </td>
                          <td className="border-t border-slate-200 dark:border-slate-800"></td>
                        </tr>
                      )}
                    </tfoot>
                  </table>
                </div>
              </div>
            </form>
          </div>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={handleDeleteClick}
            data-jpeg-export-ignore
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors font-semibold"
          >
            <Trash2 className="w-4 h-4" />
            Delete Current
          </button>

          <div className="flex items-center gap-2">
            {printableInquiry && (
              <button type="button" onClick={() => void handlePrint()} data-jpeg-export-ignore className="px-4 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100 transition-colors inline-flex items-center gap-2">
                <Printer className="w-4 h-4" />
                Print
              </button>
            )}
            <button
              type="button"
              onClick={handleExportJpeg}
              disabled={exportingJpeg}
              data-jpeg-export-ignore
              className="px-4 py-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              {exportingJpeg ? 'EXPORTING...' : 'EXPORT JPEG'}
            </button>
            <button
              type="button"
              onClick={handleDiscardChanges}
              data-jpeg-export-ignore
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
            >
              DISCARD CHANGES
            </button>
            <button
              type="submit"
              form="salesInquiryForm"
              disabled={loading || isReadOnly}
              data-jpeg-export-ignore
              className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? (isInquiryConfirmed ? 'SAVING…' : 'CONFIRMING…') : confirmedActionLabel.toUpperCase()}
            </button>
          </div>
        </div>
      </div>

      {/* Delete Modal */}
      {showPrintPreview && printableInquiry && (
        <SalesInquiryPrintPreview
          inquiry={printableInquiry}
          customer={selectedCustomer}
          inquiryNumberLabel={activeInquiryNumberDisplay}
          preparedBy={String(printableInquiry.created_by_name || getLocalAuthSession()?.userProfile?.full_name || '').trim()}
          vipConfig={vipConfig}
          currentMonthSales={postedSales.currentMonthSales}
          canEditWarranty={isMasterUserAccount(currentUser)}
          onClose={() => setShowPrintPreview(false)}
          onPrint={handlePrintNow}
        />
      )}

      {/* Delete Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-lg max-w-sm w-full p-4 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-3">
              <AlertCircle className="w-5 h-5 text-red-600" />
              <h3 className="font-semibold text-slate-900 dark:text-white">
                {selectedInquiry && !isCreatingNew ? 'Delete inquiry?' : 'Clear draft?'}
              </h3>
            </div>
            <p className="text-slate-600 dark:text-slate-400 text-sm mb-4">
              {selectedInquiry && !isCreatingNew
                ? 'This will move the inquiry to the recycle bin.'
                : 'This will reset the form and remove all unsaved changes.'}
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowDeleteModal(false)} className="px-3 py-1 bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white rounded text-sm hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors">
                Cancel
              </button>
              <button onClick={handleDeleteConfirm} disabled={deleteConfirming} className="px-3 py-1 bg-red-600 text-white rounded text-sm hover:bg-red-700 disabled:bg-red-400 transition-colors">
                {deleteConfirming ? 'Working…' : selectedInquiry && !isCreatingNew ? 'Delete' : 'Clear'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Product Search Modal */}
      <ProductSearchModal
        isOpen={showProductModal}
        onClose={handleCloseProductModal}
        onSelect={handleProductSelect}
        customerName={selectedCustomer?.company || ''}
        assignedAgentId={selectedCustomer?.assignedAgentId}
        currentUser={getLocalAuthSession()?.userProfile || null}
      />
    </div>
  );
};

export default SalesInquiryView;
