import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Printer, Search, X } from 'lucide-react';
import {
  dailyCollectionService,
  DailyCollectionApproverLog,
  DailyCollectionHeader,
  DailyCollectionItem,
  CollectionCustomer,
  CollectionPaymentTransaction,
  CollectionUnpaidRow,
  LEGACY_COLLECTION_ITEM_STATUSES,
  REVERSING_COLLECTION_ITEM_STATUSES,
  isReversingCollectionItemStatus,
  CollectionPaymentLineUpdate,
} from '../services/dailyCollectionService';
import { formatAccountingTimestamp } from '../utils/formatUtils';
import { getLocalAuthSession, restoreLocalAuthSession } from '../services/localAuthService';
import {
  dispatchWorkflowNotification,
  markNotificationsAsReadByEntityKey,
} from '../services/notificationLocalApiService';
import DeleteCollectionReportModal from './DeleteCollectionReportModal';
import ConfirmModal from './ConfirmModal';
import CustomerAutocomplete from './CustomerAutocomplete';
import { BUTTON_BASE, BUTTON_PRIMARY, BUTTON_SUCCESS } from '../utils/uiConstants';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';
import { canBackdatePosting, canPerformAction } from '../utils/actionPermissions';
import { canMutateDocumentDateField, localTodayYmd, validateDocumentDateWrite } from '../utils/backdatedPosting';

import { shouldSuppressAuthError } from '../services/localApiAuth';
import { focusWhenReady } from '../utils/focusTarget';
const COLLECTION_TAB_ID = 'accounting-transactions-daily-collection-entry';

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

const toDateInput = (value?: string): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const toDisplayDate = (value?: string): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const getStatusBadgeClasses = (status?: string): string => {
  switch ((status || '').toLowerCase()) {
    case 'approved':
    case 'posted':
    case 'received':
    case 'deposited':
      return 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300';
    case 'rejected':
    case 'cancelled':
    case 'disapproved':
      return 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300';
    case 'submitted':
      return 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300';
    default:
      return 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300';
  }
};

const INPUT_CLASS = 'w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
const SELECT_CLASS = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';

const DailyCollectionEntryView: React.FC<{
  initialCollectionRefNo?: string;
  /** Deep link (Staff Activity): payment line (lid) to bring into view once the report loads. */
  initialFocusId?: string;
}> = ({ initialCollectionRefNo, initialFocusId }) => {
  const [permissionRevision, setPermissionRevision] = useState(0);
  const [headers, setHeaders] = useState<DailyCollectionHeader[]>([]);
  const [selectedRefno, setSelectedRefno] = useState<string>(initialCollectionRefNo || '');
  // A new deep link while the page is open switches to the linked report.
  useEffect(() => {
    if (initialCollectionRefNo) setSelectedRefno(initialCollectionRefNo);
  }, [initialCollectionRefNo]);
  const [selectedHeader, setSelectedHeader] = useState<DailyCollectionHeader | null>(null);
  const [editingHeader, setEditingHeader] = useState(false);
  const [headerDraft, setHeaderDraft] = useState({ collectionNo: '', date: '' });
  const [items, setItems] = useState<DailyCollectionItem[]>([]);
  const [approverLogs, setApproverLogs] = useState<DailyCollectionApproverLog[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);
  // Case 59: per-user "stop here" bookmark on a payment line of the open report.
  const [bookmark, setBookmark] = useState<{ refno: string; itemId: number | null } | null>(null);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const itemRowRefs = useRef(new Map<number, HTMLTableRowElement>());

  const [customers, setCustomers] = useState<CollectionCustomer[]>([]);
  const [unpaidRows, setUnpaidRows] = useState<CollectionUnpaidRow[]>([]);
  const [selectedTransactions, setSelectedTransactions] = useState<Record<string, boolean>>({});
  const [customerSearch, setCustomerSearch] = useState('');
  const [transactionSearch, setTransactionSearch] = useState('');
  const [showTransactionCombo, setShowTransactionCombo] = useState(false);
  const [transactionComboMode, setTransactionComboMode] = useState<'add' | 'edit'>('add');
  const [editingUnpaidRows, setEditingUnpaidRows] = useState<CollectionUnpaidRow[]>([]);
  const [editingSelectedTransactions, setEditingSelectedTransactions] = useState<Record<string, boolean>>({});
  const [loadingEditingTransactions, setLoadingEditingTransactions] = useState(false);
  const [transactionComboPosition, setTransactionComboPosition] = useState({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 280,
  });
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter] = useState('All');
  const [filterMonth, setFilterMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [filterYear, setFilterYear] = useState(String(new Date().getFullYear()));
  const [listLoading, setListLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [savingItemId, setSavingItemId] = useState<number | null>(null);
  const [editingItem, setEditingItem] = useState<CollectionPaymentLineUpdate | null>(null);
  const [workingAction, setWorkingAction] = useState('');
  const [showDeleteReportModal, setShowDeleteReportModal] = useState(false);
  const [lineDeleteConfirm, setLineDeleteConfirm] = useState<{
    isOpen: boolean;
    itemId: number | null;
    mode: 'single' | 'bulk';
  }>({ isOpen: false, itemId: null, mode: 'single' });
  const [error, setError] = useState('');
  const [showApproverLogsModal, setShowApproverLogsModal] = useState(false);
  const closeApproverLogsModal = useCallback(() => setShowApproverLogsModal(false), []);
  const { dialogRef: approverLogsDialogRef, handleKeyDown: approverLogsKeyDown } =
    useDialogAccessibility(showApproverLogsModal, closeApproverLogsModal);

  const [form, setForm] = useState({
    customerId: '',
    customerCompany: '',
    type: 'Cash',
    bank: '',
    checkNo: '',
    checkDate: toDateInput(new Date().toISOString()),
    amount: '',
    status: 'Received',
    collectDate: toDateInput(new Date().toISOString()),
    remarks: '',
  });
  const session = useMemo(() => getLocalAuthSession(), [permissionRevision]);
  const actorId = session?.userProfile?.id;
  const actorRole = session?.userProfile?.role || 'Unknown';
  const canAdd = canPerformAction('can_add');
  const canEdit = canPerformAction('can_edit');
  const canDelete = canPerformAction('can_delete');
  const canPost = canPerformAction('can_post');
  const canApprove = canPerformAction('can_approve');
  const hasBackdatedPosting = canBackdatePosting();
  const canMutateCollectionDates = canMutateDocumentDateField({
    canEdit: canAdd || canEdit,
    hasBackdatedPosting,
    isPosted: false,
  });
  const collectionDateMax = localTodayYmd();

  useEffect(() => {
    let active = true;
    const refreshPermissions = () => {
      void restoreLocalAuthSession()
        .then(() => {
          if (active) setPermissionRevision((current) => current + 1);
        })
        .catch(() => {
          // Keep the existing session state if the refresh is temporarily unavailable.
        });
    };

    refreshPermissions();
    window.addEventListener('focus', refreshPermissions);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshPermissions);
    };
  }, []);

  const selectedAmount = useMemo(() => {
    return unpaidRows
      .filter((row) => selectedTransactions[`${row.transactionType}:${row.lrefno}`])
      .reduce((sum, row) => sum + Number(row.totalAmount || 0), 0);
  }, [unpaidRows, selectedTransactions]);

  const selectedTransactionKeys = useMemo(() => (
    Object.entries(selectedTransactions)
      .filter(([, value]) => value)
      .map(([key]) => key)
  ), [selectedTransactions]);

  const filteredUnpaidRows = useMemo(() => {
    const needle = transactionSearch.trim().toLowerCase();
    if (!needle) return unpaidRows;
    return unpaidRows.filter((row) => (
      row.linvoice_no.toLowerCase().includes(needle)
      || row.transactionType.toLowerCase().includes(needle)
      || String(row.totalAmount || 0).includes(needle)
    ));
  }, [transactionSearch, unpaidRows]);

  const editingSelectedTransactionKeys = useMemo(() => (
    Object.entries(editingSelectedTransactions)
      .filter(([, value]) => value)
      .map(([key]) => key)
  ), [editingSelectedTransactions]);

  const filteredEditingUnpaidRows = useMemo(() => {
    const needle = transactionSearch.trim().toLowerCase();
    if (!needle) return editingUnpaidRows;
    return editingUnpaidRows.filter((row) => (
      row.linvoice_no.toLowerCase().includes(needle)
      || row.transactionType.toLowerCase().includes(needle)
      || String(row.totalAmount || 0).includes(needle)
    ));
  }, [editingUnpaidRows, transactionSearch]);

  const selectedTransactionsLabel = useMemo(() => {
    if (selectedTransactionKeys.length === 0) return 'Select transaction no.';
    if (selectedTransactionKeys.length === 1) {
      const [transactionType, refno] = selectedTransactionKeys[0].split(':');
      const selectedRow = unpaidRows.find(
        (row) => row.transactionType === transactionType && row.lrefno === refno,
      );
      return selectedRow?.linvoice_no || selectedTransactionKeys[0];
    }
    return `${selectedTransactionKeys.length} transactions selected`;
  }, [selectedTransactionKeys, unpaidRows]);

  const editingTransactionsLabel = useMemo(() => {
    if (editingSelectedTransactionKeys.length === 0) return 'Select transaction no.';
    if (editingSelectedTransactionKeys.length === 1) {
      const [transactionType, refno] = editingSelectedTransactionKeys[0].split(':');
      const selectedRow = editingUnpaidRows.find(
        (row) => row.transactionType === transactionType && row.lrefno === refno,
      );
      return selectedRow?.linvoice_no || editingSelectedTransactionKeys[0];
    }
    return `${editingSelectedTransactionKeys.length} transactions selected`;
  }, [editingSelectedTransactionKeys, editingUnpaidRows]);

  const customerOptions = useMemo(() => {
    const selectedCustomer = customers.find((customer) => customer.id === form.customerId);
    if (selectedCustomer) return customers;
    if (!form.customerId) return customers;

    return [
      {
        id: form.customerId,
        code: '',
        company: form.customerCompany || form.customerId,
      },
      ...customers,
    ];
  }, [customers, form.customerCompany, form.customerId]);

  const notifyCollectionEvent = useCallback(async (input: {
    title: string;
    message: string;
    type: 'success' | 'error' | 'warning' | 'info';
    action: string;
    status: string;
    entityId: string;
    targetRoles?: string[];
    targetUserIds?: string[];
    metadata?: Record<string, unknown>;
  }) => {
    await dispatchWorkflowNotification({
      title: input.title,
      message: input.message,
      type: input.type,
      action: input.action,
      status: input.status,
      entityType: 'daily_collection',
      entityId: input.entityId,
      actionUrl: COLLECTION_TAB_ID,
      actorId,
      actorRole,
      targetRoles: input.targetRoles,
      targetUserIds: input.targetUserIds,
      includeActor: false,
      metadata: {
        collection_refno: input.entityId,
        action_url: COLLECTION_TAB_ID,
        ...input.metadata,
      },
    });
  }, [actorId, actorRole]);

  const totalCheck = useMemo(() => items.filter((i) => i.ltype === 'Check').reduce((s, i) => s + Number(i.lamt || 0), 0), [items]);
  const totalTT = useMemo(() => items.filter((i) => i.ltype === 'TT').reduce((s, i) => s + Number(i.lamt || 0), 0), [items]);
  const totalCash = useMemo(() => items.filter((i) => i.ltype === 'Cash').reduce((s, i) => s + Number(i.lamt || 0), 0), [items]);
  const grandTotal = useMemo(() => items.reduce((s, i) => s + Number(i.lamt || 0), 0), [items]);

  const postableItems = useMemo(
    () => items.filter((item) => item.lpost !== 1 && item.lcollection_status !== 'Posted'),
    [items],
  );
  // Delete works on any line (posted ones too, e.g. a double-posted payment); posting only on unposted lines.
  const selectableItems = canDelete ? items : postableItems;
  const allSelectableChecked = selectableItems.length > 0 && selectedItemIds.length === selectableItems.length;
  const selectedPostableIds = useMemo(
    () => postableItems.filter((item) => selectedItemIds.includes(item.lid)).map((item) => item.lid),
    [postableItems, selectedItemIds],
  );
  const selectedPostedCount = useMemo(
    () => items.filter((item) => selectedItemIds.includes(item.lid) && (item.lpost === 1 || item.lcollection_status === 'Posted')).length,
    [items, selectedItemIds],
  );

  const fetchList = async () => {
    setListLoading(true);
    setError('');
    try {
      let dateFrom = '';
      let dateTo = '';
      // A DCR no / refno search looks across all dates, not just the filtered month.
      if (filterMonth !== 'All' && search.trim() === '') {
        const year = parseInt(filterYear, 10);
        const month = parseInt(filterMonth, 10);
        if (!Number.isNaN(year) && year >= 2000 && year <= 2099) {
          dateFrom = `${year}-${filterMonth}-01`;
          const lastDay = new Date(year, month, 0).getDate();
          dateTo = `${year}-${filterMonth}-${String(lastDay).padStart(2, '0')}`;
        }
      }
      const rows = await dailyCollectionService.listCollections({
        search,
        status: statusFilter,
        dateFrom,
        dateTo,
      });
      setHeaders(rows);
      if (initialCollectionRefNo) {
        if (!rows.some((row) => row.lrefno === initialCollectionRefNo)) {
          setSelectedRefno(initialCollectionRefNo);
        }
      } else if (!selectedRefno || !rows.some((row) => row.lrefno === selectedRefno)) {
        setSelectedRefno(rows[0]?.lrefno || '');
      }
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to load collections');
    } finally {
      setListLoading(false);
    }
  };

  const fetchDetail = async (refno: string) => {
    if (!refno) return;
    setDetailLoading(true);
    setError('');
    setSelectedTransactions({});
    setSelectedItemIds([]);
    try {
      const [header, collectionItems, logs] = await Promise.all([
        dailyCollectionService.getCollection(refno),
        dailyCollectionService.getCollectionItems(refno),
        dailyCollectionService.getApproverLogs(refno),
      ]);
      setSelectedHeader(header);
      setItems(collectionItems);
      setApproverLogs(logs);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to load collection detail');
    } finally {
      setDetailLoading(false);
    }
  };

  const fetchBookmark = async (refno: string) => {
    try {
      const itemId = await dailyCollectionService.getBookmark(refno);
      setBookmark({ refno, itemId });
    } catch {
      // A missing bookmark must never block the collection report itself.
      setBookmark({ refno, itemId: null });
    }
  };

  const bookmarkedItemId = bookmark?.refno === selectedRefno ? bookmark.itemId : null;
  const bookmarkedItem = bookmarkedItemId ? items.find((item) => item.lid === bookmarkedItemId) || null : null;

  const handleToggleBookmark = async (itemId: number) => {
    if (!selectedRefno || savingBookmark) return;
    const refno = selectedRefno;
    setSavingBookmark(true);
    setError('');
    try {
      const saved = await dailyCollectionService.setBookmark(refno, bookmarkedItemId === itemId ? null : itemId);
      setBookmark({ refno, itemId: saved });
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to save the stop point');
    } finally {
      setSavingBookmark(false);
    }
  };

  // Deep link: once the linked report's lines load, bring the linked payment line into view.
  const focusedLineRef = useRef('');
  useEffect(() => {
    const lineId = Number(initialFocusId);
    if (!initialFocusId || !Number.isFinite(lineId) || detailLoading || selectedRefno !== initialCollectionRefNo) return undefined;
    if (focusedLineRef.current === `${selectedRefno}:${initialFocusId}`) return undefined;
    if (!items.some((item) => item.lid === lineId)) return undefined;
    focusedLineRef.current = `${selectedRefno}:${initialFocusId}`;
    return focusWhenReady(() => itemRowRefs.current.get(lineId));
  }, [detailLoading, initialCollectionRefNo, initialFocusId, items, selectedRefno]);

  const scrollToBookmark = () => {
    if (!bookmarkedItemId) return;
    itemRowRefs.current.get(bookmarkedItemId)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const fetchCustomers = useCallback(async (searchText = '') => {
    setLoadingCustomers(true);
    try {
      const rows = await dailyCollectionService.getCustomers(searchText);
      setCustomers(rows);
    } catch {
      setCustomers([]);
    } finally {
      setLoadingCustomers(false);
    }
  }, []);

  useEffect(() => {
    fetchList();
  }, []);

  useEffect(() => {
    fetchList();
  }, [statusFilter, filterMonth, filterYear]);

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transactionComboRef = useRef<HTMLDivElement | null>(null);
  const editTransactionComboRef = useRef<HTMLDivElement | null>(null);
  const transactionComboTriggerRef = useRef<HTMLButtonElement | null>(null);
  const editTransactionComboTriggerRef = useRef<HTMLButtonElement | null>(null);
  const transactionComboPanelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }
    searchDebounceRef.current = setTimeout(() => {
      fetchList();
    }, 400);
    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
      }
    };
  }, [search]);

  useEffect(() => {
    setEditingHeader(false);
    if (!selectedRefno) {
      setSelectedHeader(null);
      setItems([]);
      setApproverLogs([]);
      return;
    }
    fetchDetail(selectedRefno);
    void fetchBookmark(selectedRefno);
  }, [selectedRefno]);

  useEffect(() => {
    if (!selectedRefno || !actorId) return;
    void markNotificationsAsReadByEntityKey(String(actorId), {
      entityType: 'daily_collection',
      entityId: selectedRefno,
    });
  }, [actorId, selectedRefno]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchCustomers(customerSearch.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [customerSearch, fetchCustomers]);

  useEffect(() => {
    if (!form.customerId) {
      setUnpaidRows([]);
      setSelectedTransactions({});
      setTransactionSearch('');
      setShowTransactionCombo(false);
      return;
    }
    setSelectedTransactions({});
    setTransactionSearch('');
    setShowTransactionCombo(false);
    dailyCollectionService
      .getUnpaidTransactions(form.customerId)
      .then(setUnpaidRows)
      .catch(() => setUnpaidRows([]));
  }, [form.customerId]);

  useEffect(() => {
    if (!showTransactionCombo) return;

    const updateTransactionComboPosition = () => {
      const triggerRef = transactionComboMode === 'edit'
        ? editTransactionComboTriggerRef
        : transactionComboTriggerRef;
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const viewportPadding = 8;
      const maxHeight = 280;
      const desiredHeight = Math.min(
        transactionComboPanelRef.current?.scrollHeight || maxHeight,
        maxHeight,
      );
      const spaceAbove = Math.max(0, rect.top - viewportPadding);
      const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - viewportPadding);
      const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
      const availableHeight = openAbove ? spaceAbove : spaceBelow;
      const width = Math.min(
        Math.max(rect.width, 220),
        Math.max(window.innerWidth - viewportPadding * 2, 0),
      );

      setTransactionComboPosition({
        top: openAbove ? rect.top - 4 - Math.min(desiredHeight, availableHeight) : rect.bottom + 4,
        left: Math.min(
          Math.max(rect.left, viewportPadding),
          Math.max(window.innerWidth - width - viewportPadding, viewportPadding),
        ),
        width,
        maxHeight: Math.min(desiredHeight, availableHeight),
      });
    };

    updateTransactionComboPosition();

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !(transactionComboMode === 'edit'
          ? editTransactionComboRef.current?.contains(target)
          : transactionComboRef.current?.contains(target))
        && !transactionComboPanelRef.current?.contains(target)
      ) {
        setShowTransactionCombo(false);
      }
    };

    window.addEventListener('resize', updateTransactionComboPosition);
    window.addEventListener('scroll', updateTransactionComboPosition, true);
    document.addEventListener('mousedown', onPointerDown);

    return () => {
      window.removeEventListener('resize', updateTransactionComboPosition);
      window.removeEventListener('scroll', updateTransactionComboPosition, true);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [showTransactionCombo, transactionComboMode, editingUnpaidRows.length, unpaidRows.length]);

  useEffect(() => {
    if (selectedAmount > 0) {
      setForm((prev) => ({ ...prev, amount: selectedAmount.toFixed(2) }));
    }
  }, [selectedAmount]);

  const handleCreate = async () => {
    if (!canAdd) return;
    setWorkingAction('create');
    setError('');
    try {
      const created = await dailyCollectionService.createCollection();
      await fetchList();
      setSelectedRefno(created.lrefno);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to create DCR');
    } finally {
      setWorkingAction('');
    }
  };

  const handleAction = async (
    action: 'submitrecord' | 'approverecord' | 'disapproverecord' | 'cancelrecord' | 'postrecord' | 'posttoledger',
  ) => {
    if (!selectedRefno) return;
    if (action === 'submitrecord' && !canEdit) return;
    if ((action === 'postrecord' || action === 'posttoledger') && !canPost) return;
    if (action === 'cancelrecord' && !canDelete) return;
    let remarks = '';
    if (action === 'disapproverecord') {
      remarks = window.prompt('Reason for disapproval', '') || '';
    }
    setWorkingAction(action);
    setError('');
    try {
      const result = await dailyCollectionService.runAction(selectedRefno, action, remarks);
      await Promise.all([fetchList(), fetchDetail(selectedRefno)]);

      const referenceNo = selectedHeader?.lcolection_no || selectedRefno;
      const submitterUserIds = selectedHeader?.created_by ? [selectedHeader.created_by] : [];
      const nextApprovers = result?.next_approvers || [];
      const hasNextApprovers = nextApprovers.length > 0;

      if (action === 'submitrecord') {
        await notifyCollectionEvent({
          title: 'Collection Submitted',
          message: `Collection ${referenceNo} is submitted and waiting for your approval.`,
          type: 'info',
          action: 'submit_collection',
          status: 'submitted',
          entityId: selectedRefno,
          targetRoles: ['Owner'],
        });
      }
      if (action === 'approverecord') {
        if (hasNextApprovers) {
          await notifyCollectionEvent({
            title: 'Collection',
            message: `Collection ${referenceNo} is waiting for your approval.`,
            type: 'info',
            action: 'waiting_next_approver',
            status: 'pending_approval',
            entityId: selectedRefno,
            targetUserIds: nextApprovers.map(String),
          });
        } else {
          await notifyCollectionEvent({
            title: 'Collection Approved',
            message: `Collection ${referenceNo} has been approved.`,
            type: 'success',
            action: 'approve_collection',
            status: 'approved',
            entityId: selectedRefno,
            targetUserIds: submitterUserIds,
          });
        }
      }
      if (action === 'disapproverecord') {
        if (hasNextApprovers) {
          await notifyCollectionEvent({
            title: 'Collection',
            message: `Collection ${referenceNo} is waiting for your approval.`,
            type: 'info',
            action: 'waiting_next_approver',
            status: 'pending_approval',
            entityId: selectedRefno,
            targetUserIds: nextApprovers.map(String),
          });
        } else {
          await notifyCollectionEvent({
            title: 'Collection Disapproved',
            message: `Collection ${referenceNo} was disapproved.${remarks ? ` Reason: ${remarks}` : ''}`,
            type: 'error',
            action: 'disapprove_collection',
            status: 'disapproved',
            entityId: selectedRefno,
            targetUserIds: submitterUserIds,
            metadata: remarks ? { disapproval_reason: remarks } : undefined,
          });
        }
      }
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || `Failed to run ${action}`);
    } finally {
      setWorkingAction('');
    }
  };

  const handleDeleteCollectionReport = async () => {
    if (!canDelete || !selectedRefno) return;
    setWorkingAction('delete-report');
    setError('');
    try {
      await dailyCollectionService.deleteCollection(selectedRefno);
      setSelectedRefno('');
      setSelectedHeader(null);
      setItems([]);
      setApproverLogs([]);
      await fetchList();
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to delete collection report');
      throw err;
    } finally {
      setWorkingAction('');
    }
  };

  const startEditingHeader = () => {
    if (!canEdit || !selectedHeader) return;
    setHeaderDraft({
      collectionNo: selectedHeader.lcolection_no || '',
      date: toDateInput(selectedHeader.ldatetime),
    });
    setEditingHeader(true);
  };

  const saveEditedHeader = async () => {
    if (!canEdit || !selectedRefno || !selectedHeader || !headerDraft.collectionNo.trim() || !headerDraft.date) return;
    const dateCheck = validateDocumentDateWrite({
      hasBackdatedPosting,
      proposedYmd: headerDraft.date,
      previousYmd: toDateInput(selectedHeader.ldatetime) || null,
      todayYmd: collectionDateMax,
    });
    if (!dateCheck.ok) {
      setError(dateCheck.reason);
      return;
    }
    setWorkingAction('update-header');
    setError('');
    try {
      await dailyCollectionService.updateCollectionHeader(selectedRefno, headerDraft.collectionNo.trim(), headerDraft.date);
      setEditingHeader(false);
      await Promise.all([fetchDetail(selectedRefno), fetchList()]);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to update collection report');
    } finally {
      setWorkingAction('');
    }
  };

  const handlePostSelectedItems = async () => {
    if (!canPost || !selectedRefno || selectedPostableIds.length === 0) return;
    setWorkingAction('post-items');
    setError('');
    try {
      await dailyCollectionService.postItems(selectedRefno, selectedPostableIds);
      await fetchDetail(selectedRefno);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to post selected lines');
    } finally {
      setWorkingAction('');
    }
  };

  const performDeleteItem = async (itemId: number) => {
    if (!canDelete || !selectedRefno) return;
    setWorkingAction(`delete-${itemId}`);
    setError('');
    try {
      await dailyCollectionService.deleteItem(itemId);
      await fetchDetail(selectedRefno);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to delete payment line');
    } finally {
      setWorkingAction('');
    }
  };

  const lineDeleteItemPosted = useMemo(() => {
    const target = items.find((item) => item.lid === lineDeleteConfirm.itemId);
    return !!target && (target.lpost === 1 || target.lcollection_status === 'Posted');
  }, [items, lineDeleteConfirm.itemId]);

  const handleDeleteItem = (itemId: number) => {
    if (!canDelete || !selectedRefno) return;
    setLineDeleteConfirm({ isOpen: true, itemId, mode: 'single' });
  };

  const performDeleteSelectedItems = async () => {
    if (!canDelete || !selectedRefno || selectedItemIds.length === 0) return;
    setWorkingAction('delete-selected');
    setError('');
    try {
      for (const itemId of selectedItemIds) {
        await dailyCollectionService.deleteItem(itemId);
      }
      await fetchDetail(selectedRefno);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to delete selected lines');
    } finally {
      setWorkingAction('');
    }
  };

  const handleDeleteSelectedItems = () => {
    if (!canDelete || !selectedRefno || selectedItemIds.length === 0) return;
    setLineDeleteConfirm({ isOpen: true, itemId: null, mode: 'bulk' });
  };

  const handleConfirmLineDelete = async () => {
    if (lineDeleteConfirm.mode === 'single' && lineDeleteConfirm.itemId) {
      await performDeleteItem(lineDeleteConfirm.itemId);
      return;
    }
    await performDeleteSelectedItems();
  };

  const handleTypeChange = (newType: string) => {
    let autoStatus = 'Received';
    if (newType === 'Check') autoStatus = 'Pending';
    else if (newType === 'TT') autoStatus = 'Deposited';
    else if (newType === 'Cash') autoStatus = 'Received';
    setForm((prev) => ({ ...prev, type: newType, status: autoStatus }));
  };

  const toggleTransactionSelection = (key: string) => {
    if (transactionComboMode === 'edit') {
      const nextSelections = {
        ...editingSelectedTransactions,
        [key]: !editingSelectedTransactions[key],
      };
      setEditingSelectedTransactions(nextSelections);
      const transactions: CollectionPaymentTransaction[] = editingUnpaidRows
        .filter((row) => nextSelections[`${row.transactionType}:${row.lrefno}`])
        .map((row) => ({
          transaction_type: row.transactionType,
          transaction_refno: row.lrefno,
          transaction_no: row.linvoice_no,
          transaction_amount: row.totalAmount,
        }));
      setEditingItem((current) => current ? { ...current, transactions } : current);
      return;
    }

    setSelectedTransactions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleEditCustomerSelect = async (item: DailyCollectionItem, customer: CollectionCustomer) => {
    const customerChanged = customer.id !== item.lcustomer;
    setEditingItem((current) => current ? {
      ...current,
      customerId: customer.id,
      transactions: customerChanged ? [] : undefined,
    } : current);
    setEditingSelectedTransactions({});
    setEditingUnpaidRows([]);
    setTransactionSearch('');
    setError('');
    if (!customerChanged) return;

    setLoadingEditingTransactions(true);
    try {
      const rows = await dailyCollectionService.getUnpaidTransactions(customer.id);
      setEditingUnpaidRows(rows);
    } catch (err: any) {
      if (!shouldSuppressAuthError(err)) setError(err?.message || 'Failed to load customer transactions');
    } finally {
      setLoadingEditingTransactions(false);
    }
  };

  const startEditingItem = (item: DailyCollectionItem) => {
    if (!canEdit) return;
    setEditingItemId(item.lid);
    setEditingUnpaidRows([]);
    setEditingSelectedTransactions({});
    setEditingItem({
      customerId: item.lcustomer || '',
      type: item.ltype || 'Cash',
      bank: item.lbank || '',
      checkNo: item.lchk_no || '',
      checkDate: toDateInput(item.lchk_date),
      amount: Number(item.lamt || 0),
      status: item.lstatus || 'Pending',
      remarks: item.lremarks || '',
    });
  };

  const cancelEditingItem = () => {
    setEditingItemId(null);
    setEditingItem(null);
    setEditingUnpaidRows([]);
    setEditingSelectedTransactions({});
    setShowTransactionCombo(false);
    setTransactionComboMode('add');
  };

  const handleEditItemTypeChange = (type: string) => {
    setEditingItem((current) => {
      if (!current) return current;
      const status = type === 'Check' ? 'Pending' : type === 'TT' ? 'Deposited' : 'Received';
      return { ...current, type, status };
    });
  };

  const saveEditedItem = async (item: DailyCollectionItem) => {
    if (!canEdit || !selectedRefno || !editingItem || editingItemId !== item.lid) return;
    if (!(Number(editingItem.amount) > 0)) {
      setError('Amount must be greater than 0');
      return;
    }
    if (!editingItem.customerId) {
      setError('Customer is required');
      return;
    }
    if (
      editingItem.customerId !== item.lcustomer
      && item.ltransaction_no
      && (editingItem.transactions?.length || 0) === 0
    ) {
      setError('Select a transaction for the new customer');
      return;
    }
    setSavingItemId(item.lid);
    setError('');
    try {
      const savedItem = await dailyCollectionService.updateItem(item, editingItem);
      if (savedItem) {
        setItems((current) => current.map((currentItem) => (
          currentItem.lid === savedItem.lid ? savedItem : currentItem
        )));
      } else {
        await fetchDetail(selectedRefno);
      }
      cancelEditingItem();
      void fetchList();
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to update payment line');
    } finally {
      setSavingItemId(null);
    }
  };

  const handleSavePayment = async () => {
    if (!canAdd || !selectedRefno) return;
    if (!form.customerId) {
      setError('Customer is required');
      return;
    }
    const amount = Number(form.amount || 0);
    if (!(amount > 0)) {
      setError('Amount must be greater than 0');
      return;
    }
    if (!form.collectDate) {
      setError('Collection date is required');
      return;
    }
    const collectCheck = validateDocumentDateWrite({
      hasBackdatedPosting,
      proposedYmd: form.collectDate,
      previousYmd: null,
      todayYmd: collectionDateMax,
    });
    if (!collectCheck.ok) {
      setError(collectCheck.reason);
      return;
    }
    const transactions = unpaidRows
      .filter((row) => selectedTransactions[`${row.transactionType}:${row.lrefno}`])
      .map((row) => ({
        transaction_type: row.transactionType,
        transaction_refno: row.lrefno,
        transaction_no: row.linvoice_no,
        transaction_amount: Number(row.totalAmount || 0),
      }));

    setSavingPayment(true);
    setError('');
    try {
      const resolvedCollectDate = canMutateCollectionDates ? form.collectDate : collectionDateMax;
      await dailyCollectionService.addPayment(selectedRefno, {
        customerId: form.customerId,
        type: form.type,
        bank: form.bank,
        checkNo: form.checkNo,
        checkDate: form.checkDate,
        amount,
        status: form.status,
        remarks: form.remarks,
        collectDate: resolvedCollectDate,
        transactions,
      });
      setForm((prev) => ({
        ...prev,
        customerId: '',
        customerCompany: '',
        bank: '',
        checkNo: '',
        amount: '',
        remarks: '',
      }));
      setSelectedTransactions({});
      await Promise.all([fetchDetail(selectedRefno), fetchList()]);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to add payment line');
    } finally {
      setSavingPayment(false);
    }
  };

  const canAddPayment = canAdd && (selectedHeader?.lstatus === 'Pending' || selectedHeader?.lstatus === 'Submitted' || selectedHeader?.lstatus === 'Posted');

  const renderStatusButtons = () => {
    const status = selectedHeader?.lstatus;
    const primary: React.ReactNode[] = [];
    const secondary: React.ReactNode[] = [];

    if (status === 'Pending' && canEdit) {
      primary.push(
        <button
          key="submit"
          className={`${BUTTON_PRIMARY} min-w-[110px] disabled:opacity-50 disabled:cursor-not-allowed`}
          onClick={() => handleAction('submitrecord')}
          disabled={!!workingAction}
        >
          For Approval
        </button>,
      );
    }
    if (status === 'Submitted' && canApprove) {
      primary.push(
        <button
          key="approve"
          className={`${BUTTON_SUCCESS} min-w-[110px]`}
          onClick={() => handleAction('approverecord')}
          disabled={!!workingAction}
        >
          Approve
        </button>,
        <button
          key="disapprove"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500 text-white text-xs font-semibold min-w-[110px] hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          onClick={() => handleAction('disapproverecord')}
          disabled={!!workingAction}
        >
          Disapprove
        </button>,
      );
    }
    if (status === 'Approved' && canPost) {
      primary.push(
        <button
          key="post"
          className={`${BUTTON_PRIMARY} min-w-[110px] disabled:opacity-50 disabled:cursor-not-allowed`}
          onClick={() => handleAction('postrecord')}
          disabled={!!workingAction}
        >
          Post
        </button>,
      );
    }
    if (selectedRefno) {
      if (status === 'Approved' || status === 'Posted') {
      secondary.push(
        <button
          key="print"
          type="button"
          title="Print approved DCR"
          className={BUTTON_BASE}
          onClick={() => window.print()}
        >
          <Printer className="h-4 w-4" />
          Print DCR
        </button>,
      );
      }
      secondary.push(
        <button
          key="logs"
          className={BUTTON_BASE}
          onClick={() => setShowApproverLogsModal(true)}
        >
          Approver Logs
        </button>,
      );
      if (canDelete) {
        secondary.push(
          <button
            key="delete-report"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500 text-white text-xs font-semibold hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            onClick={() => setShowDeleteReportModal(true)}
            disabled={!!workingAction}
          >
            Delete Collection Report
          </button>,
        );
      }
    }

    return { primary, secondary };
  };

  const statusButtons = renderStatusButtons();

  const isEditingTransactionCombo = transactionComboMode === 'edit';
  const transactionComboCustomerId = isEditingTransactionCombo
    ? editingItem?.customerId
    : form.customerId;
  const transactionComboRows = isEditingTransactionCombo ? filteredEditingUnpaidRows : filteredUnpaidRows;
  const transactionComboSelections = isEditingTransactionCombo ? editingSelectedTransactions : selectedTransactions;

  const transactionComboDropdown = showTransactionCombo && transactionComboCustomerId
    ? createPortal(
      <div
        ref={transactionComboPanelRef}
        className="fixed z-[200] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl"
        data-testid="daily-collection-transaction-picker"
        style={{
          top: transactionComboPosition.top,
          left: transactionComboPosition.left,
          width: transactionComboPosition.width,
          maxHeight: transactionComboPosition.maxHeight,
        }}
      >
        <div className="p-2 border-b border-slate-200 dark:border-slate-800">
          <input
            className={INPUT_CLASS}
            value={transactionSearch}
            onChange={(e) => setTransactionSearch(e.target.value)}
            placeholder="Search transaction no."
          />
        </div>

        <div className="max-h-56 overflow-y-auto p-1" role="listbox" aria-multiselectable="true">
          {(isEditingTransactionCombo ? editingUnpaidRows : unpaidRows).length === 0 && (
            <p className="px-2 py-2 text-sm text-slate-500 dark:text-slate-400">No unpaid items</p>
          )}

          {(isEditingTransactionCombo ? editingUnpaidRows : unpaidRows).length > 0 && transactionComboRows.length === 0 && (
            <p className="px-2 py-2 text-sm text-slate-500 dark:text-slate-400">No matching transaction</p>
          )}

          {transactionComboRows.map((row) => {
            const key = `${row.transactionType}:${row.lrefno}`;
            const checked = !!transactionComboSelections[key];
            return (
              <label
                key={key}
                className="flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
              >
                <input
                  type="checkbox"
                  className="accent-brand-blue"
                  checked={checked}
                  onChange={() => toggleTransactionSelection(key)}
                />
                <span className="flex-1 min-w-0 truncate">{row.linvoice_no || row.lrefno}</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">{peso.format(row.totalAmount || 0)}</span>
              </label>
            );
          })}
        </div>
      </div>,
      document.body,
    )
    : null;

  return (
    <>
      <div
        data-testid="daily-collection-scroll-container"
        className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-[#f4f4f4] px-3 py-4 text-[13px] text-[#263f52] sm:px-5 sm:py-6 lg:px-6"
      >
        <div className="mx-auto flex w-full max-w-none flex-col gap-4 sm:gap-5">
        {/* Old-system collection list */}
        <div className="flex max-h-[300px] w-full shrink-0 flex-col overflow-hidden rounded-lg border border-[#d3dde6] bg-white shadow-sm">
          <div className="flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-[#dce5ec] bg-[#f8fafc] px-4 py-4 sm:px-5">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <button
                type="button"
                className="rounded-md bg-[#315574] px-4 py-2 font-medium text-white transition-colors hover:bg-[#263f52] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5d82a2] focus-visible:ring-offset-2"
                onClick={() => {
                  const field = document.getElementById('daily-collection-search');
                  field?.focus();
                }}
              >
                Search Check
              </button>
              {canAdd && <button
                className="rounded-md bg-[#51b957] px-4 py-2 font-medium text-white transition-colors hover:bg-[#379c42] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#51b957] focus-visible:ring-offset-2 disabled:opacity-50"
                onClick={handleCreate}
                disabled={workingAction === 'create'}
              >
                Create New
              </button>}
              <div className="relative min-w-[210px] flex-1 sm:ml-1 sm:max-w-[280px]">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="daily-collection-search"
                  className="h-10 w-full rounded-md border border-[#cbd5df] bg-white pl-9 pr-3 text-sm text-[#263f52] placeholder:text-slate-400 focus:border-[#315574] focus:outline-none focus:ring-2 focus:ring-[#315574]/20"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search DCR no / refno"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#5d7284]">Filter by Month</span>
                <select
                  className="h-10 w-[150px] rounded-md border border-[#cbd5df] bg-white px-3 text-sm text-[#263f52] focus:border-[#315574] focus:outline-none focus:ring-2 focus:ring-[#315574]/20 sm:w-[170px]"
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                >
                  <option value="All">All</option>
                  {MONTH_NAMES.map((name, idx) => {
                    const value = String(idx + 1).padStart(2, '0');
                    return (
                      <option key={value} value={value}>
                        {name.substring(0, 3)}
                      </option>
                    );
                  })}
                </select>
                <input
                  type="number"
                  className="h-10 w-[88px] rounded-md border border-[#cbd5df] bg-white px-3 text-sm text-[#263f52] focus:border-[#315574] focus:outline-none focus:ring-2 focus:ring-[#315574]/20"
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  min={2000}
                  max={2099}
                />
            </div>
          </div>
          <div data-testid="daily-collection-list-scroll" className="flex-1 overflow-y-auto px-4 py-3 sm:px-5">
            <div className="grid grid-cols-[100px_minmax(150px,1fr)_minmax(130px,0.8fr)] border-b border-[#cbd8e2] px-2 py-2 font-semibold text-xs uppercase tracking-wide text-[#5d7284] sm:grid-cols-[120px_minmax(160px,1fr)_minmax(140px,0.8fr)]">
              <span>Date</span>
              <span>DCR No.</span>
              <span>Agent / Account</span>
            </div>

            {listLoading && <p className="p-3 text-sm text-slate-500 dark:text-slate-400">Loading collections...</p>}
            {!listLoading && headers.length === 0 && (
              <p className="p-3 text-sm text-slate-500 dark:text-slate-400">No collection record found.</p>
            )}

            {headers.map((row) => {
              const active = selectedRefno === row.lrefno;
              return (
                <div
                  key={row.lrefno}
                  onClick={() => setSelectedRefno(row.lrefno)}
                  className={`grid cursor-pointer grid-cols-[100px_minmax(150px,1fr)_minmax(130px,0.8fr)] border-b border-[#e7edf2] px-2 py-3 transition-colors hover:bg-[#f1f6fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5d82a2] sm:grid-cols-[120px_minmax(160px,1fr)_minmax(140px,0.8fr)] ${active ? 'bg-[#edf4f9] font-medium text-[#315574]' : ''}`}
                >
                  <span>
                    {toDisplayDate(row.ldatetime) || '-'}
                  </span>
                  <span className="underline">
                    {row.lcolection_no || row.lrefno}
                  </span>
                  <span className="truncate" title={row.created_by || 'Not available'}>
                    {row.created_by || '-'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Old-system daily collection report */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-[#d3dde6] bg-white shadow-sm">
          {!selectedRefno && (
            <div className="h-full grid place-items-center text-slate-500 dark:text-slate-400">
              <p>Select or create a DCR record</p>
            </div>
          )}

          {selectedRefno && (
            <>
              {/* Action bar */}
              <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-3 border-b border-[#dce5ec] bg-[#f8fafc] px-4 py-3 sm:px-5">
                <div className="flex flex-wrap gap-2">
                  {statusButtons.primary}
                </div>
                <div className="flex flex-wrap gap-2">
                  {statusButtons.secondary}
                </div>
              </div>

              {/* DCR header info */}
              <div className="border-b border-[#dce5ec] px-4 py-4 sm:px-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <h2 className="border-b border-[#dce5ec] pb-3 font-['Oswald'] text-lg font-semibold text-[#315574]">Daily Collection Entry</h2>
                    {editingHeader ? (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
                        <label className="flex flex-col gap-1 text-xs text-slate-600">
                          DCR No.
                          <input
                            className={`${INPUT_CLASS} min-w-40`}
                            value={headerDraft.collectionNo}
                            onChange={(event) => setHeaderDraft((current) => ({ ...current, collectionNo: event.target.value }))}
                            disabled={workingAction === 'update-header'}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-slate-600">
                          Collection Date
                          <input
                            type="date"
                            className={INPUT_CLASS}
                            value={headerDraft.date}
                            max={collectionDateMax}
                            onChange={(event) => setHeaderDraft((current) => ({ ...current, date: event.target.value }))}
                            disabled={workingAction === 'update-header' || !canMutateCollectionDates}
                          />
                        </label>
                        <div className="flex gap-2">
                          <button className={BUTTON_PRIMARY} onClick={() => void saveEditedHeader()} disabled={!!workingAction || !headerDraft.collectionNo.trim() || !headerDraft.date}>
                            {workingAction === 'update-header' ? 'Saving...' : 'Save Changes'}
                          </button>
                          <button className={BUTTON_BASE} onClick={() => setEditingHeader(false)} disabled={!!workingAction}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="mt-3 font-['Oswald'] text-xl font-semibold text-[#263f52]">
                          {selectedHeader?.lcolection_no || selectedRefno}
                        </p>
                        <p>Date: {toDisplayDate(selectedHeader?.ldatetime) || '-'}</p>
                        {canEdit && <button type="button" className={`${BUTTON_BASE} mt-2`} onClick={startEditingHeader}>Edit Report Details</button>}
                      </>
                    )}
                    <p>Created Timestamp: {formatAccountingTimestamp(selectedHeader?.created_at)}</p>
                    <p>
                      Ref No.: {selectedRefno}
                    </p>
                    <p>Agent / Account: {selectedHeader?.created_by || '-'}</p>
                  </div>
                  <div className={`inline-flex w-fit items-center rounded-full px-3 py-1.5 text-sm font-semibold ${getStatusBadgeClasses(selectedHeader?.lstatus || 'Pending')}`}>Status: {selectedHeader?.lstatus || 'Pending'}</div>
                </div>
                {error && (
                  <div className="mt-2 p-2 rounded bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
                    {error}
                  </div>
                )}
              </div>

              {/* Content area */}
              <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overflow-x-hidden px-3 py-4 sm:px-5 sm:py-5">
                {!detailLoading && canAddPayment && (
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                    <div className="flex gap-2">
                      {canDelete && <button
                        className={`${BUTTON_BASE} text-red-600 border-red-300 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20 disabled:opacity-50 disabled:cursor-not-allowed`}
                        onClick={handleDeleteSelectedItems}
                        disabled={selectedItemIds.length === 0 || !!workingAction}
                      >
                        Delete Selected
                      </button>}
                      {canPost && <button
                        className={`${BUTTON_SUCCESS} disabled:opacity-50 disabled:cursor-not-allowed`}
                        onClick={handlePostSelectedItems}
                        disabled={selectedPostableIds.length === 0 || !!workingAction}
                      >
                        Post Selected
                      </button>}
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="flex flex-col">
                        <label className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Collection Date</label>
                        <input
                          type="date"
                          className={INPUT_CLASS}
                          value={form.collectDate}
                          max={collectionDateMax}
                          disabled={!canMutateCollectionDates}
                          onChange={(e) => setForm((prev) => ({ ...prev, collectDate: e.target.value }))}
                        />
                      </div>
                      <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${getStatusBadgeClasses(form.status)}`}>
                        {form.status}
                      </span>
                    </div>
                  </div>
                )}

                {!detailLoading && bookmarkedItemId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <Bookmark className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
                      <span className="min-w-0 break-words">
                        {bookmarkedItem
                          ? `Stopped at ${bookmarkedItem.lcustomer_fname || bookmarkedItem.lcustomer || 'payment line'} · ${peso.format(bookmarkedItem.lamt || 0)}`
                          : 'Stop point saved (that payment line was removed)'}
                      </span>
                    </span>
                    <span className="flex shrink-0 gap-1">
                      {bookmarkedItem && (
                        <button type="button" onClick={scrollToBookmark} className="rounded px-2 py-1 font-bold hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:hover:bg-amber-900">
                          Go to
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleToggleBookmark(bookmarkedItemId)}
                        disabled={savingBookmark}
                        className="rounded px-2 py-1 font-bold hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:hover:bg-amber-900"
                      >
                        Clear
                      </button>
                    </span>
                  </div>
                )}

                {/* Payment lines table */}
                <div data-testid="daily-collection-detail-scroll" className="max-h-[480px] min-w-0 overflow-x-auto overflow-y-auto rounded-md border border-[#dce5ec]">
                  <table className="w-full min-w-[1450px] table-fixed text-sm">
                    <colgroup>
                      <col className="w-[5%]" />
                      <col className="w-[12%]" />
                      <col className="w-[10%]" />
                      <col className="w-[7%]" />
                      <col className="w-[6%]" />
                      <col className="w-[10%]" />
                      <col className="w-[8%]" />
                      <col className="w-[12%]" />
                      <col className="w-[9%]" />
                      <col className="w-[7%]" />
                      <col className="w-[6%]" />
                      <col className="w-[8%]" />
                    </colgroup>
                    <thead className="sticky top-0 z-10 border-b border-[#cbd8e2] bg-[#eaf1f7] font-['Oswald'] text-[#274764] shadow-sm">
                      <tr>
                        <th className="px-2 py-2 text-left font-bold">
                          <input
                            type="checkbox"
                            className="accent-brand-blue"
                            checked={allSelectableChecked}
                            ref={(el) => {
                              if (el) el.indeterminate = selectedItemIds.length > 0 && !allSelectableChecked;
                            }}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedItemIds(selectableItems.map((item) => item.lid));
                              } else {
                                setSelectedItemIds([]);
                              }
                            }}
                          />
                        </th>
                        <th className="px-2 py-2 text-left font-bold">Customer</th>
                        <th className="px-2 py-2 text-left font-bold">Transaction No.</th>
                        <th className="px-2 py-2 text-left font-bold">Check/Cash</th>
                        <th className="px-2 py-2 text-left font-bold">Bank</th>
                        <th className="px-2 py-2 text-left font-bold">Check Number</th>
                        <th className="px-2 py-2 text-left font-bold">Check Date</th>
                        <th className="px-2 py-2 text-left font-bold">Timestamp</th>
                        <th className="px-2 py-2 text-right font-bold">Amount</th>
                        <th className="px-2 py-2 text-left font-bold">Status</th>
                        <th className="px-2 py-2 text-left font-bold">Remarks</th>
                        <th className="px-2 py-2 text-left font-bold">Approval</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e3eaf0]">
                      {detailLoading && (
                        <tr>
                          <td colSpan={12} className="px-3 py-4 text-center text-slate-500 dark:text-slate-400">
                            Loading payment lines...
                          </td>
                        </tr>
                      )}
                      {!detailLoading && items.length === 0 && !canAddPayment && (
                        <tr>
                          <td colSpan={12} className="px-3 py-4 text-center text-slate-500 dark:text-slate-400">
                            No payment lines yet.
                          </td>
                        </tr>
                      )}
                      {!detailLoading && items.map((item, index) => {
                        const posted = item.lpost === 1 || item.lcollection_status === 'Posted';
                        const canEditLine = canEdit;
                        const isEditing = editingItemId === item.lid && editingItem !== null;
                        const isBookmarked = bookmarkedItemId === item.lid;
                        return (
                          <tr
                            key={item.lid}
                            ref={(el) => {
                              if (el) itemRowRefs.current.set(item.lid, el);
                              else itemRowRefs.current.delete(item.lid);
                            }}
                            className={`${isEditing ? 'bg-[#edf4f9]' : isBookmarked ? 'bg-amber-50 shadow-[inset_3px_0_0_#f59e0b]' : index % 2 === 0 ? 'bg-white' : 'bg-[#f8fafc]'} transition-colors hover:bg-[#f1f6fa]`}
                          >
                            <td className="px-2 py-2">
                              <div className="flex items-center gap-1.5">
                              {(canDelete || (canPost && !posted)) && (
                                <input
                                  type="checkbox"
                                  className="accent-brand-blue"
                                  checked={selectedItemIds.includes(item.lid)}
                                  onChange={(e) => {
                                    setSelectedItemIds((prev) => (
                                      e.target.checked ? [...prev, item.lid] : prev.filter((id) => id !== item.lid)
                                    ));
                                  }}
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => void handleToggleBookmark(item.lid)}
                                disabled={savingBookmark}
                                aria-pressed={isBookmarked}
                                aria-label={isBookmarked ? 'Remove stop point' : 'Mark as stop point'}
                                title={isBookmarked ? 'Stopped here — click to remove' : 'Mark where you stopped'}
                                className={`ml-auto inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 ${isBookmarked ? 'border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200' : 'border-slate-200 bg-white text-slate-500 hover:bg-amber-50 hover:text-amber-700'}`}
                              >
                                <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} aria-hidden="true" />
                              </button>
                              </div>
                            </td>
                            <td className="break-words px-2 py-2">
                              {isEditing ? (
                                <CustomerAutocomplete
                                  contacts={customerOptions}
                                  selectedCustomer={customerOptions.find((customer) => customer.id === editingItem.customerId) || {
                                    id: editingItem.customerId,
                                    code: item.lcustomer_lname || '',
                                    company: item.lcustomer_fname || item.lcustomer || '',
                                  }}
                                  onSearch={setCustomerSearch}
                                  isLoading={loadingCustomers}
                                  disabled={savingItemId === item.lid}
                                  onSelect={(customer) => void handleEditCustomerSelect(item, customer)}
                                  placeholder="Search customer"
                                  inputClassName="h-[38px] rounded-[3px] border-[#ccc] bg-white text-[13px] text-[#555]"
                                />
                              ) : (item.lcustomer_fname || item.lcustomer || '-')}
                            </td>
                            <td className="break-words px-2 py-2">
                              {isEditing && editingItem.customerId !== item.lcustomer ? (
                                <div className="relative" ref={editTransactionComboRef}>
                                  <button
                                    type="button"
                                    ref={editTransactionComboTriggerRef}
                                    className={`${SELECT_CLASS} flex w-full items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60`}
                                    onClick={() => {
                                      setTransactionComboMode('edit');
                                      setTransactionSearch('');
                                      setShowTransactionCombo((previous) => (
                                        transactionComboMode === 'edit' ? !previous : true
                                      ));
                                    }}
                                    disabled={savingItemId === item.lid || loadingEditingTransactions}
                                    aria-haspopup="listbox"
                                    aria-expanded={showTransactionCombo && transactionComboMode === 'edit'}
                                  >
                                    <span className="truncate">
                                      {loadingEditingTransactions ? 'Loading transactions...' : editingTransactionsLabel}
                                    </span>
                                    <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                                      {showTransactionCombo && transactionComboMode === 'edit' ? '^' : 'v'}
                                    </span>
                                  </button>
                                </div>
                              ) : (item.ltransaction_no || '-')}
                            </td>
                            <td className="px-2 py-2">
                              {isEditing ? (
                                <select
                                  className={`${SELECT_CLASS} w-full`}
                                  value={editingItem.type}
                                  onChange={(e) => handleEditItemTypeChange(e.target.value)}
                                  disabled={savingItemId === item.lid}
                                >
                                  <option value="Cash">Cash</option>
                                  <option value="Check">Check</option>
                                  <option value="TT">TT</option>
                                </select>
                              ) : (item.ltype || '-')}
                            </td>
                            <td className="break-words px-2 py-2">
                              {isEditing ? (
                                <input
                                  className={INPUT_CLASS}
                                  value={editingItem.bank}
                                  onChange={(e) => setEditingItem((current) => current ? { ...current, bank: e.target.value } : current)}
                                  disabled={savingItemId === item.lid}
                                  placeholder="Bank"
                                />
                              ) : (item.lbank || '-')}
                            </td>
                            <td className="break-all px-2 py-2">
                              {isEditing ? (
                                <input
                                  className={INPUT_CLASS}
                                  value={editingItem.checkNo}
                                  onChange={(e) => setEditingItem((current) => current ? { ...current, checkNo: e.target.value } : current)}
                                  disabled={savingItemId === item.lid}
                                  placeholder="Check Number"
                                />
                              ) : (item.lchk_no || '-')}
                            </td>
                            <td className="px-2 py-2">
                              {isEditing ? (
                                <input
                                  type="date"
                                  className={INPUT_CLASS}
                                  value={editingItem.checkDate}
                                  onChange={(e) => setEditingItem((current) => current ? { ...current, checkDate: e.target.value } : current)}
                                  disabled={savingItemId === item.lid}
                                />
                              ) : (item.lchk_date ? toDisplayDate(item.lchk_date) : '-')}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2">{formatAccountingTimestamp(item.created_at)}</td>
                            <td className="px-2 py-2 text-right">
                              {isEditing ? (
                                <input
                                  type="number"
                                  className={INPUT_CLASS}
                                  value={editingItem.amount}
                                  onChange={(e) => setEditingItem((current) => current ? { ...current, amount: Number(e.target.value) } : current)}
                                  disabled={savingItemId === item.lid}
                                  step="0.01"
                                  min="0"
                                />
                              ) : peso.format(item.lamt || 0)}
                            </td>
                            <td className="break-words px-2 py-2">
                              <span>{item.lstatus || item.lcollection_status || 'Pending'}</span>
                              {isEditing && (
                                <select
                                  className={`${SELECT_CLASS} w-full mt-2`}
                                  value={editingItem.status}
                                  onChange={(e) => setEditingItem((current) => current ? { ...current, status: e.target.value } : current)}
                                  disabled={savingItemId === item.lid || (posted && item.lstatus.toLowerCase() === 'cancelled')}
                                >
                                  {/* A bounced posted check is already out of the ledger; it can only move to another bounce or Cancelled. */}
                                  {(posted && isReversingCollectionItemStatus(item.lstatus)
                                    ? REVERSING_COLLECTION_ITEM_STATUSES
                                    : LEGACY_COLLECTION_ITEM_STATUSES
                                  ).map((statusOption) => (
                                    <option key={statusOption} value={statusOption}>
                                      {statusOption}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="break-words px-2 py-2">
                              {isEditing ? (
                                <input
                                  className={INPUT_CLASS}
                                  value={editingItem.remarks}
                                  onChange={(e) => setEditingItem((current) => current ? { ...current, remarks: e.target.value } : current)}
                                  disabled={savingItemId === item.lid}
                                  placeholder="Remarks"
                                />
                              ) : (item.lremarks || '-')}
                            </td>
                            <td className="px-2 py-2">
                              {isEditing ? (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    className={`${BUTTON_PRIMARY} disabled:opacity-50 disabled:cursor-not-allowed`}
                                    onClick={() => saveEditedItem(item)}
                                    disabled={savingItemId === item.lid}
                                  >
                                    {savingItemId === item.lid ? 'Saving...' : 'Save'}
                                  </button>
                                  <button
                                    className={`${BUTTON_BASE} disabled:opacity-50 disabled:cursor-not-allowed`}
                                    onClick={cancelEditingItem}
                                    disabled={savingItemId === item.lid}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  {posted && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300">
                                      Posted
                                    </span>
                                  )}
                                  {canEditLine && (
                                    <button
                                      className={`${BUTTON_BASE} disabled:opacity-50 disabled:cursor-not-allowed`}
                                      onClick={() => startEditingItem(item)}
                                      disabled={!!workingAction || (editingItemId !== null && editingItemId !== item.lid)}
                                    >
                                      Edit
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      className={`${BUTTON_BASE} text-red-600 border-red-300 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20 disabled:opacity-50 disabled:cursor-not-allowed`}
                                      onClick={() => handleDeleteItem(item.lid)}
                                      disabled={!!workingAction || editingItemId !== null}
                                      aria-label={`Delete payment line ${item.lcustomer_fname || item.lcustomer || ''} ${peso.format(item.lamt || 0)}`.trim()}
                                    >
                                      Delete
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {!detailLoading && canAddPayment && (
                        <tr className="bg-[#f3f7fa]">
                          <td className="px-2 py-2">
                            <input
                              type="checkbox"
                              className="accent-brand-blue"
                              checked={allSelectableChecked}
                              ref={(el) => {
                                if (el) el.indeterminate = selectedItemIds.length > 0 && !allSelectableChecked;
                              }}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedItemIds(selectableItems.map((item) => item.lid));
                                } else {
                                  setSelectedItemIds([]);
                                }
                              }}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <CustomerAutocomplete
                              contacts={customerOptions}
                              selectedCustomer={form.customerId ? customerOptions.find((customer) => customer.id === form.customerId) || null : null}
                              onSearch={setCustomerSearch}
                              isLoading={loadingCustomers}
                              onSelect={(customer) => {
                                setForm((prev) => ({
                                  ...prev,
                                  customerId: customer.id,
                                  customerCompany: customer.company,
                                }));
                              }}
                              placeholder="Search customer"
                              inputClassName="h-[38px] rounded-[3px] border-[#ccc] bg-white text-[13px] text-[#555]"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <div className="relative" ref={transactionComboRef}>
                              <button
                                type="button"
                                ref={transactionComboTriggerRef}
                                className={`${SELECT_CLASS} w-full flex items-center justify-between gap-2 text-left`}
                                onClick={() => {
                                  setTransactionComboMode('add');
                                  setShowTransactionCombo((previous) => (
                                    transactionComboMode === 'add' ? !previous : true
                                  ));
                                }}
                                disabled={!form.customerId}
                                aria-haspopup="listbox"
                                aria-expanded={showTransactionCombo}
                              >
                                <span className="truncate">{form.customerId ? selectedTransactionsLabel : 'Pick a customer first'}</span>
                                <span className="text-xs text-slate-500 dark:text-slate-400">{showTransactionCombo ? '^' : 'v'}</span>
                              </button>
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <select
                              className={`${SELECT_CLASS} w-full`}
                              value={form.type}
                              onChange={(e) => handleTypeChange(e.target.value)}
                            >
                              <option value="Cash">Cash</option>
                              <option value="Check">Check</option>
                              <option value="TT">TT</option>
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              className={INPUT_CLASS}
                              value={form.bank}
                              onChange={(e) => setForm((prev) => ({ ...prev, bank: e.target.value }))}
                              placeholder="Bank"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              className={INPUT_CLASS}
                              value={form.checkNo}
                              onChange={(e) => setForm((prev) => ({ ...prev, checkNo: e.target.value }))}
                              placeholder="Check Number"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="date"
                              className={INPUT_CLASS}
                              value={form.checkDate}
                              onChange={(e) => setForm((prev) => ({ ...prev, checkDate: e.target.value }))}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              className={INPUT_CLASS}
                              value={form.amount}
                              onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                              step="0.01"
                              placeholder="0.00"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${getStatusBadgeClasses(form.status)}`}>
                              {form.status}
                            </span>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              className={INPUT_CLASS}
                              value={form.remarks}
                              onChange={(e) => setForm((prev) => ({ ...prev, remarks: e.target.value }))}
                              placeholder="Remarks"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <button
                              className={`${BUTTON_PRIMARY} disabled:opacity-50 disabled:cursor-not-allowed`}
                              onClick={handleSavePayment}
                              disabled={savingPayment}
                            >
                              {savingPayment ? 'Saving...' : 'Add Customer'}
                            </button>
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#cbd8e2] bg-[#f3f7fa] text-sm font-bold">
                        <td className="px-3 py-3" />
                        <td colSpan={2} className="px-3 py-3 text-slate-900 dark:text-slate-100">
                          Total Check: {peso.format(totalCheck)}
                        </td>
                        <td colSpan={2} className="px-3 py-3 text-slate-900 dark:text-slate-100">
                          Total T/T: {peso.format(totalTT)}
                        </td>
                        <td colSpan={2} className="px-3 py-3 text-slate-900 dark:text-slate-100">
                          Total Cash: {peso.format(totalCash)}
                        </td>
                        <td colSpan={3} className="px-3 py-3 text-right text-slate-900 dark:text-slate-100">
                          Grand Total: {peso.format(grandTotal)}
                        </td>
                        <td className="px-3 py-3" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Approver Logs Modal */}
              {showApproverLogsModal && (
                <div
                  className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm"
                  aria-hidden="true"
                  onClick={closeApproverLogsModal}
                >
                  <div
                    ref={approverLogsDialogRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="approver-logs-title"
                    tabIndex={-1}
                    onKeyDown={approverLogsKeyDown}
                    onClick={(e) => e.stopPropagation()}
                    className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden border border-slate-200 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                      <h2 id="approver-logs-title" className="text-base font-bold text-slate-900 dark:text-slate-100">Approver Logs</h2>
                      <button onClick={closeApproverLogsModal} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg">
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="p-4 overflow-auto max-h-[70vh]">
                      <div className="overflow-x-auto border border-slate-300 dark:border-slate-700 rounded-lg">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-800 text-white sticky top-0">
                            <tr>
                              <th className="px-3 py-2 text-left font-bold whitespace-nowrap">ID</th>
                              <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Approver Name</th>
                              <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Date &amp; Time</th>
                              <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Remark</th>
                              <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                            {approverLogs.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-3 py-4 text-center text-slate-500 dark:text-slate-400">
                                  No approver logs yet.
                                </td>
                              </tr>
                            ) : (
                              approverLogs.map((log, index) => (
                                <tr
                                  key={log.lid}
                                  className={`${index % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-slate-50 dark:bg-slate-800/30'} hover:bg-slate-100 dark:hover:bg-slate-800`}
                                >
                                  <td className="px-3 py-2">{log.lid}</td>
                                  <td className="px-3 py-2">
                                    {((log.staff_fName || '') + ' ' + (log.staff_lName || '')).trim() || log.lstaff_id}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2">{formatAccountingTimestamp(log.ldatetime)}</td>
                                  <td className="px-3 py-2">{log.lremarks || '-'}</td>
                                  <td className="px-3 py-2">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${getStatusBadgeClasses(log.lstatus)}`}>
                                      {log.lstatus || 'Pending'}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <div className="flex justify-end px-6 py-4 border-t border-slate-200 dark:border-slate-800">
                      <button onClick={closeApproverLogsModal} className={BUTTON_BASE}>
                        Close
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        </div>
        <DeleteCollectionReportModal
          isOpen={showDeleteReportModal}
          onClose={() => setShowDeleteReportModal(false)}
          onConfirm={handleDeleteCollectionReport}
          refNo={selectedHeader?.lcolection_no || selectedRefno}
          itemCount={items.length}
        />
        <ConfirmModal
          isOpen={lineDeleteConfirm.isOpen}
          onClose={() => setLineDeleteConfirm((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={handleConfirmLineDelete}
          title={lineDeleteConfirm.mode === 'bulk' ? 'Delete selected payment lines?' : 'Delete payment line?'}
          message={
            lineDeleteConfirm.mode === 'bulk'
              ? `This will remove ${selectedItemIds.length} selected payment line(s) from the collection report.${selectedPostedCount > 0 ? ` ${selectedPostedCount} posted line(s) will also be removed from the customer ledger.` : ''}`
              : lineDeleteItemPosted
                ? 'This will remove the selected posted payment line from the collection report and the customer ledger.'
                : 'This will remove the selected payment line from the collection report.'
          }
          confirmLabel="Delete"
          variant="danger"
        />
      </div>
      {transactionComboDropdown}
    </>
  );
};

export default DailyCollectionEntryView;
