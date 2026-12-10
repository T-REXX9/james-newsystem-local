import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ClipboardList, RefreshCw, Search, CheckCircle2, XCircle, Clock3,
    Building2, Tag, FileText, User, ChevronRight,
} from 'lucide-react';
import {
    CustomerRequest, fetchAllCustomerRequests, reviewCustomerRequest,
} from '../services/customerWorkflowLocalApiService';
import { Contact, DailyCallCustomerRow, UserProfile } from '../types';
import { isMasterUserAccount } from '../constants';
import { fetchContacts, fetchSalesAgents } from '../services/customerDatabaseLocalApiService';
import { fetchCustomersForDailyCall } from '../services/dailyCallMonitoringService';
import { toast } from 'sonner';
import { formatDateTime } from '../utils/formatUtils';
import DailyCallCustomerDetailModal from './DailyCallCustomerDetailModal';
import { buildRequestDetails, type RequestDetailRow } from './approvalRequestDetails';
import ApprovalRequestReviewModal from './ApprovalRequestReviewModal';
import { isBlockedDailyCallCustomerRow } from '../utils/dailyCallBlockedCustomer';

import { shouldSuppressAuthError } from '../services/localApiAuth';
type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

const STATUS_STYLES: Record<string, { bg: string; text: string; border: string; icon: React.ComponentType<{ className?: string }>; label: string }> = {
    pending: { bg: 'bg-amber-50 dark:bg-amber-900/20', text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-200 dark:border-amber-800', icon: Clock3, label: 'Pending Review' },
    approved: { bg: 'bg-emerald-50 dark:bg-emerald-900/20', text: 'text-emerald-700 dark:text-emerald-300', border: 'border-emerald-200 dark:border-emerald-800', icon: CheckCircle2, label: 'Approved' },
    rejected: { bg: 'bg-rose-50 dark:bg-rose-900/20', text: 'text-rose-700 dark:text-rose-300', border: 'border-rose-200 dark:border-rose-800', icon: XCircle, label: 'Rejected' },
};

const formatDate = (value?: string | null) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return formatDateTime(date);
};

const APPROVAL_CUSTOMER_DETAIL_HISTORY_KEY = '__jamesApprovalCustomerDetail';
const APPROVAL_REVIEW_HISTORY_KEY = '__jamesApprovalReview';

interface ApprovalHistoryState {
    [APPROVAL_CUSTOMER_DETAIL_HISTORY_KEY]?: { contactId?: string; requestId?: string };
    [APPROVAL_REVIEW_HISTORY_KEY]?: { requestId?: string };
    [key: string]: unknown;
}

const readHistoryState = (): ApprovalHistoryState => (
    window.history.state && typeof window.history.state === 'object' ? window.history.state as ApprovalHistoryState : {}
);

/** One-line "what is this about" for a request card; the review modal has the full picture. */
const cardSummary = (row: CustomerRequest, details: RequestDetailRow[]): string => {
    const asked = details.filter((detail) => !detail.highlight);
    if (row.kind === 'duplicate_prospect') return 'New prospect that resembles existing customers. Review to see the matches and match %.';
    if (row.kind === 'discount') return asked.length ? `Requests ${asked.map((detail) => detail.value).join(' · ')}` : 'Discount request';
    return asked.length ? `Changes: ${asked.map((detail) => detail.label).join(', ')}` : 'Customer update';
};

interface ApprovalRequestsViewProps {
    currentUser: UserProfile | null;
    initialRequestId?: string;
    /** When true, restricts the view to owners/managers only. Default: true. */
    restrictToOwners?: boolean;
}

export default function ApprovalRequestsView({
    currentUser,
    initialRequestId,
    restrictToOwners = true,
}: ApprovalRequestsViewProps) {
    const owner = isMasterUserAccount(currentUser);
    const canApprove = owner;
    const visible = !restrictToOwners || owner;

    const [rows, setRows] = useState<CustomerRequest[]>([]);
    const [contacts, setContacts] = useState<Map<string, Contact>>(new Map());
    const [staffNames, setStaffNames] = useState<Map<string, string>>(new Map());
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
    const [search, setSearch] = useState('');
    const reviewingRef = useRef(false);
    const [busyId, setBusyId] = useState('');
    const [selectedCustomer, setSelectedCustomer] = useState<DailyCallCustomerRow | null>(null);
    const [selectedApprovalRequest, setSelectedApprovalRequest] = useState<CustomerRequest | null>(null);
    const [reviewRequestId, setReviewRequestId] = useState('');
    const [reviewCustomerRow, setReviewCustomerRow] = useState<DailyCallCustomerRow | null>(null);
    const [loadingReviewCustomerRow, setLoadingReviewCustomerRow] = useState(false);
    const dailyCallCustomersRef = useRef<Promise<DailyCallCustomerRow[]> | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [refreshTick, setRefreshTick] = useState(0);
    const initialRequestHandled = useRef(false);

    // Sales and balance figures come from the Daily Call customer list; load it once, on demand.
    const loadDailyCallCustomers = useCallback(() => {
        if (!dailyCallCustomersRef.current) {
            dailyCallCustomersRef.current = fetchCustomersForDailyCall({}).catch((err) => {
                dailyCallCustomersRef.current = null;
                throw err;
            });
        }
        return dailyCallCustomersRef.current;
    }, []);

    const findDailyCallCustomer = useCallback(async (contactId: string) => (
        (await loadDailyCallCustomers()).find((row) => String(row.id) === contactId) || null
    ), [loadDailyCallCustomers]);

    const loadReviewCustomerRow = useCallback((request: CustomerRequest) => {
        setReviewCustomerRow(null);
        if (request.kind === 'duplicate_prospect') return;
        setLoadingReviewCustomerRow(true);
        findDailyCallCustomer(String(request.contact_id))
            .then((row) => setReviewCustomerRow(row))
            .catch(() => setReviewCustomerRow(null))
            .finally(() => setLoadingReviewCustomerRow(false));
    }, [findDailyCallCustomer]);

    const openReview = useCallback((request: CustomerRequest) => {
        const historyState = readHistoryState();
        if (historyState[APPROVAL_REVIEW_HISTORY_KEY]?.requestId !== String(request.id)) {
            window.history.pushState(
                { ...historyState, [APPROVAL_REVIEW_HISTORY_KEY]: { requestId: String(request.id) } },
                '',
                window.location.href,
            );
        }
        setReviewRequestId(String(request.id));
        loadReviewCustomerRow(request);
    }, [loadReviewCustomerRow]);

    const openCustomerDetails = useCallback(async (request: CustomerRequest) => {
        try {
            const customer = await findDailyCallCustomer(String(request.contact_id));
            if (!customer) {
                toast.error('Customer details are unavailable.');
                return;
            }
            const historyState = readHistoryState();
            if (!historyState[APPROVAL_CUSTOMER_DETAIL_HISTORY_KEY]) {
                window.history.pushState(
                    { ...historyState, [APPROVAL_CUSTOMER_DETAIL_HISTORY_KEY]: { contactId: String(request.contact_id), requestId: String(request.id) } },
                    '',
                    window.location.href,
                );
            }
            setSelectedCustomer(customer);
            setSelectedApprovalRequest(request);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Customer details are unavailable.');
        }
    }, [findDailyCallCustomer]);

    /** Closes the top `layers` modals, consuming only history entries this view pushed. */
    const closeModals = useCallback((layers: 'profile' | 'all') => {
        const historyState = readHistoryState();
        const owned = (historyState[APPROVAL_CUSTOMER_DETAIL_HISTORY_KEY] ? 1 : 0)
            + (layers === 'all' && historyState[APPROVAL_REVIEW_HISTORY_KEY] ? 1 : 0);
        if (owned > 0) {
            window.history.go(-owned);
            return;
        }
        setSelectedCustomer(null);
        setSelectedApprovalRequest(null);
        if (layers === 'all') setReviewRequestId('');
    }, []);
    const closeCustomerDetails = useCallback(() => closeModals('profile'), [closeModals]);
    const closeReview = useCallback(() => closeModals('all'), [closeModals]);

    useEffect(() => {
        const syncModalsWithHistory = (event: PopStateEvent) => {
            const historyState = event.state && typeof event.state === 'object'
                ? event.state as ApprovalHistoryState
                : {};
            const reviewId = historyState[APPROVAL_REVIEW_HISTORY_KEY]?.requestId || '';
            setReviewRequestId(reviewId);
            const detail = historyState[APPROVAL_CUSTOMER_DETAIL_HISTORY_KEY];
            if (!detail?.contactId) {
                setSelectedCustomer(null);
                setSelectedApprovalRequest(null);
                return;
            }
            const request = rows.find((row) => String(row.id) === String(detail.requestId));
            if (request) setSelectedApprovalRequest(request);
            void findDailyCallCustomer(detail.contactId).then((customer) => { if (customer) setSelectedCustomer(customer); }).catch(() => undefined);
        };
        window.addEventListener('popstate', syncModalsWithHistory);
        return () => window.removeEventListener('popstate', syncModalsWithHistory);
    }, [rows, findDailyCallCustomer]);

    useEffect(() => {
        if (!initialRequestId || initialRequestHandled.current) return;
        const request = rows.find((row) => String(row.id) === String(initialRequestId));
        if (request) {
            initialRequestHandled.current = true;
            openReview(request);
        }
    }, [initialRequestId, openReview, rows]);

    useEffect(() => {
        if (!visible) return;
        let active = true;
        setLoading(true);
        setError('');
        Promise.allSettled([fetchAllCustomerRequests(), fetchContacts()])
            .then(([reqRes, contactsRes]) => {
                if (!active) return;
                if (reqRes.status === 'fulfilled') {
                    setRows(Array.isArray(reqRes.value) ? reqRes.value : []);
                } else {
                    setError(reqRes.reason instanceof Error ? reqRes.reason.message : 'Failed to load requests');
                }
                if (contactsRes.status === 'fulfilled') {
                    const map = new Map<string, Contact>();
                    (contactsRes.value || []).forEach((c) => {
                        if (c?.id) map.set(String(c.id), c);
                    });
                    setContacts(map);
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => { active = false; };
    }, [visible, refreshTick]);

    useEffect(() => {
        if (!visible) return;
        let active = true;
        // Best-effort: agents with no customers yet can only be named from the staff list.
        Promise.resolve()
            .then(() => fetchSalesAgents())
            .then((staff) => {
                if (!active || !Array.isArray(staff)) return;
                const map = new Map<string, string>();
                staff.forEach((user) => {
                    const name = String(user?.full_name || '').trim();
                    if (user?.id && name) map.set(String(user.id), name);
                });
                setStaffNames(map);
            })
            .catch(() => { /* Fall back to names resolved from customer records. */ });
        return () => { active = false; };
    }, [visible]);

    const refresh = async () => {
        setRefreshing(true);
        try {
            const [next, contactsRes] = await Promise.all([
                fetchAllCustomerRequests(),
                fetchContacts(),
            ]);
            setRows(Array.isArray(next) ? next : []);
            const map = new Map<string, Contact>();
            (contactsRes || []).forEach((c) => { if (c?.id) map.set(String(c.id), c); });
            setContacts(map);
        } catch (err) {
      if (shouldSuppressAuthError(err)) return;
            const msg = err instanceof Error ? err.message : 'Failed to refresh';
            toast.error(msg);
        } finally {
            setRefreshing(false);
        }
    };

    const counts = useMemo(() => ({
        all: rows.length,
        pending: rows.filter((r) => r.status === 'pending').length,
        approved: rows.filter((r) => r.status === 'approved').length,
        rejected: rows.filter((r) => r.status === 'rejected').length,
    }), [rows]);

    // Requests store the agent's account ID; resolve it to the name customers already show.
    const agentNames = useMemo(() => {
        const map = new Map<string, string>(staffNames);
        contacts.forEach((c) => {
            const id = String(c.assignedAgentId || '').trim();
            const name = String(c.salesman || c.assignedAgent || '').trim();
            if (id && name && !map.has(id)) map.set(id, name);
        });
        return map;
    }, [contacts, staffNames]);

    const detailsById = useMemo(() => {
        const map = new Map<string, RequestDetailRow[]>();
        rows.forEach((r) => map.set(String(r.id), buildRequestDetails(r, contacts.get(String(r.contact_id)), agentNames)));
        return map;
    }, [rows, contacts, agentNames]);

    const filteredRows = useMemo(() => {
        const term = search.trim().toLowerCase();
        return rows
            .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
            .filter((r) => {
                if (!term) return true;
                const contact = contacts.get(String(r.contact_id));
                const haystack = [
                    contact?.company,
                    contact?.name,
                    r.submitted_by_name,
                    r.kind,
                    ...(detailsById.get(String(r.id)) || []).map((d) => d.value),
                ].filter(Boolean).join(' ').toLowerCase();
                return haystack.includes(term);
            })
            .sort((a, b) => (b.submitted_at || '').localeCompare(a.submitted_at || ''));
    }, [rows, statusFilter, search, contacts, detailsById]);

    const review = async (row: CustomerRequest, decision: 'approved' | 'rejected') => {
        if (!canApprove || reviewingRef.current || row.status !== 'pending') return;
        reviewingRef.current = true;
        setBusyId(row.id);
        try {
            await reviewCustomerRequest(
                String(row.contact_id),
                String(row.id),
                decision,
                notes[row.id] || '',
            );
            toast.success(`Request ${decision === 'approved' ? 'approved' : 'rejected'}`);
            setRows(current => current.map(item => item.id === row.id ? { ...item, status: decision } : item));
            setRefreshTick((n) => n + 1);
            if (String(reviewRequestId) === String(row.id) || String(selectedApprovalRequest?.id) === String(row.id)) {
                closeReview();
            }
        } catch (err) {
      if (shouldSuppressAuthError(err)) return;
            const msg = err instanceof Error ? err.message : 'Review failed';
            toast.error(msg);
            try { setRows(await fetchAllCustomerRequests()); } catch { /* Keep the last known state when refresh is unavailable. */ }
        } finally {
            reviewingRef.current = false;
            setBusyId('');
        }
    };

    const activeApprovalRequest = selectedApprovalRequest
        ? rows.find((row) => String(row.id) === String(selectedApprovalRequest.id)) || selectedApprovalRequest
        : null;
    const modalFooterActions = canApprove && activeApprovalRequest?.status === 'pending' ? (
        <>
            <button
                type="button"
                disabled={busyId === String(activeApprovalRequest.id)}
                onClick={() => void review(activeApprovalRequest, 'approved')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-50"
            >
                <CheckCircle2 className="h-4 w-4" />
                Approve
            </button>
            <button
                type="button"
                disabled={busyId === String(activeApprovalRequest.id)}
                onClick={() => void review(activeApprovalRequest, 'rejected')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-900/20"
            >
                <XCircle className="h-4 w-4" />
                Reject
            </button>
        </>
    ) : null;

    const reviewRequest = reviewRequestId ? rows.find((row) => String(row.id) === reviewRequestId) || null : null;
    const requestCustomerLabel = (row: CustomerRequest) => {
        const contact = contacts.get(String(row.contact_id));
        return contact?.company || contact?.name || String(row.payload?.company || (row.kind === 'duplicate_prospect' ? 'Duplicate prospect' : `Customer #${row.contact_id}`));
    };

    if (!visible) {
        return (
            <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/30">
                <ClipboardList className="mx-auto mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Approvals restricted</p>
                <p className="mt-1 text-xs text-slate-500">Only owners and managers can view the centralized approval list.</p>
            </div>
        );
    }

    return (
        <div className="space-y-4 p-5">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                        <ClipboardList className="h-4 w-4 text-blue-600" />
                        Customer Approval Requests
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Review pending customer updates and duplicate prospect requests.
                    </p>
                </div>
                <button
                    type="button"
                    disabled={refreshing || loading}
                    onClick={() => void refresh()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing || loading ? 'animate-spin' : ''}`} />
                    Refresh
                </button>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2">
                {([
                    { key: 'pending', label: 'Pending', count: counts.pending, color: 'amber' },
                    { key: 'approved', label: 'Approved', count: counts.approved, color: 'emerald' },
                    { key: 'rejected', label: 'Rejected', count: counts.rejected, color: 'rose' },
                    { key: 'all', label: 'All', count: counts.all, color: 'slate' },
                ] as const).map(({ key, label, count, color }) => {
                    const active = statusFilter === key;
                    const colorClasses: Record<string, string> = {
                        slate: active ? 'bg-slate-900 text-white dark:bg-slate-700' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700',
                        amber: active ? 'bg-amber-500 text-white' : 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50 dark:bg-slate-900 dark:border-amber-800 dark:text-amber-300',
                        emerald: active ? 'bg-emerald-600 text-white' : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50 dark:bg-slate-900 dark:border-emerald-800 dark:text-emerald-300',
                        rose: active ? 'bg-rose-600 text-white' : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50 dark:bg-slate-900 dark:border-rose-800 dark:text-rose-300',
                    };
                    return (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setStatusFilter(key)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${colorClasses[color]}`}
                        >
                            {label}
                            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-800'}`}>
                                {count}
                            </span>
                        </button>
                    );
                })}

                <div className="relative ml-auto min-w-[220px] flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search customer, submitter, or detail…"
                        className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                </div>
            </div>

            {error && (
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* List */}
            {loading ? (
                <div className="flex flex-col items-center gap-3 py-12 text-slate-400">
                    <RefreshCw className="h-6 w-6 animate-spin" />
                    <p className="text-sm">Loading requests…</p>
                </div>
            ) : !filteredRows.length ? (
                <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/30">
                    <ClipboardList className="mx-auto mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
                    <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">No {statusFilter === 'all' ? '' : statusFilter} requests</p>
                    <p className="mt-1 text-xs text-slate-500">Submitted customer updates and duplicate prospects appear here.</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {filteredRows.map((row) => {
                        const status = STATUS_STYLES[row.status] || STATUS_STYLES.pending;
                        const StatusIcon = status.icon;
                        const isDiscount = row.kind === 'discount';
                        const isDuplicateProspect = row.kind === 'duplicate_prospect';
                        const KindIcon = isDiscount ? Tag : FileText;
                        const customerLabel = requestCustomerLabel(row);
                        return (
                            <article
                                key={row.id}
                                className={`overflow-hidden rounded-xl border bg-white shadow-sm transition-shadow dark:bg-slate-900 ${status.border}`}
                            >
                                <button
                                    type="button"
                                    aria-label={`Review request for ${customerLabel}`}
                                    onClick={() => openReview(row)}
                                    className="flex w-full flex-wrap items-start gap-3 p-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:hover:bg-slate-800/60"
                                >
                                    <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${status.bg}`}>
                                        <StatusIcon className={`h-4 w-4 ${status.text}`} />
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="flex items-center gap-1.5 truncate text-sm font-bold text-slate-900 dark:text-white">
                                                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                                                {customerLabel}
                                            </span>
                                            <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                <KindIcon className="h-2.5 w-2.5" />
                                                {isDiscount ? 'Discount' : (isDuplicateProspect ? 'Duplicate Prospect' : 'Customer Update')}
                                            </span>
                                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${status.bg} ${status.text} ${status.border}`}>
                                                <StatusIcon className="h-2.5 w-2.5" />
                                                {status.label}
                                            </span>
                                        </div>

                                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                            <span className="flex items-center gap-1">
                                                <User className="h-3 w-3" />
                                                {row.submitted_by_name || '—'}
                                            </span>
                                            <span>·</span>
                                            <span>{formatDate(row.submitted_at)}</span>
                                        </div>

                                    </div>

                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-300">
                                        Review details
                                        <ChevronRight className="h-3.5 w-3.5" />
                                    </span>
                                </button>

                                <div className="space-y-1 border-t border-slate-100 px-4 py-2.5 text-sm dark:border-slate-800">
                                    {(detailsById.get(String(row.id)) || []).filter((detail) => detail.highlight).map((detail) => (
                                        <p key={detail.key} className="break-words text-amber-900 dark:text-amber-200">
                                            <span className="font-semibold">{detail.label}: </span>{detail.value}
                                        </p>
                                    ))}
                                    <p className="break-words text-slate-600 dark:text-slate-300">{cardSummary(row, detailsById.get(String(row.id)) || [])}</p>
                                </div>

                                {row.review_note && (
                                    <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                                        <span className="font-bold">Review note: </span>{row.review_note}
                                    </p>
                                )}
                                {canApprove && row.status === 'pending' && (
                                            <div className="space-y-2 border-t border-slate-100 p-4 dark:border-slate-800">
                                                <input
                                                    maxLength={2000}
                                                    value={notes[String(row.id)] || ''}
                                                    onChange={(e) => setNotes((prev) => ({ ...prev, [String(row.id)]: e.target.value }))}
                                                    placeholder="Add a review note (optional)…"
                                                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                                />
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={busyId === String(row.id)}
                                                        onClick={() => void review(row, 'approved')}
                                                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-50"
                                                    >
                                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                                        Approve
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={busyId === String(row.id)}
                                                        onClick={() => void review(row, 'rejected')}
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-900/20"
                                                    >
                                                        <XCircle className="h-3.5 w-3.5" />
                                                        Reject
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                            </article>
                        );
                    })}
                </div>
            )}
            {reviewRequest && !selectedCustomer && (
                <ApprovalRequestReviewModal
                    request={reviewRequest}
                    customerLabel={requestCustomerLabel(reviewRequest)}
                    details={detailsById.get(String(reviewRequest.id)) || []}
                    contact={contacts.get(String(reviewRequest.contact_id))}
                    customerRow={reviewCustomerRow}
                    loadingCustomerRow={loadingReviewCustomerRow}
                    onClose={closeReview}
                    onViewProfile={reviewRequest.kind === 'duplicate_prospect' ? undefined : () => void openCustomerDetails(reviewRequest)}
                    renderActions={canApprove && reviewRequest.status === 'pending' ? (ready) => (
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <input
                                maxLength={2000}
                                aria-label="Review note"
                                value={notes[String(reviewRequest.id)] || ''}
                                onChange={(e) => setNotes((prev) => ({ ...prev, [String(reviewRequest.id)]: e.target.value }))}
                                placeholder="Add a review note (optional)…"
                                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                            <div className="flex shrink-0 gap-2">
                                <button
                                    type="button"
                                    disabled={!ready || busyId === String(reviewRequest.id)}
                                    onClick={() => void review(reviewRequest, 'approved')}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-50"
                                >
                                    <CheckCircle2 className="h-4 w-4" />
                                    Approve
                                </button>
                                <button
                                    type="button"
                                    disabled={!ready || busyId === String(reviewRequest.id)}
                                    onClick={() => void review(reviewRequest, 'rejected')}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-900/20"
                                >
                                    <XCircle className="h-4 w-4" />
                                    Reject
                                </button>
                            </div>
                        </div>
                    ) : undefined}
                />
            )}
            <DailyCallCustomerDetailModal
                isOpen={Boolean(selectedCustomer)}
                customer={selectedCustomer}
                currentUser={currentUser}
                viewOnlyDoNotContact={Boolean(selectedCustomer && isBlockedDailyCallCustomerRow(selectedCustomer))}
                footerActions={modalFooterActions}
                onClose={closeCustomerDetails}
            />
        </div>
    );
}
