import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ExternalLink, Loader2, User, XCircle } from 'lucide-react';
import type { CustomerRequest } from '../services/customerWorkflowLocalApiService';
import { fetchDuplicateProspectMatches } from '../services/customerWorkflowLocalApiService';
import { fetchContactById, mapApiCustomerToContact } from '../services/customerDatabaseLocalApiService';
import type { Contact, DailyCallCustomerRow } from '../types';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';
import { formatCurrency, formatDateTime } from '../utils/formatUtils';
import { RequestDetails, type RequestDetailRow } from './approvalRequestDetails';
import DuplicateMatchComparison, { type DuplicateMatchCandidate } from './DuplicateMatchComparison';

const KIND_TITLES: Record<CustomerRequest['kind'], { eyebrow: string; title: string; question: string }> = {
    customer_update: {
        eyebrow: 'Customer detail update',
        title: 'What will change',
        question: 'Approving applies the requested values to this customer record.',
    },
    discount: {
        eyebrow: 'Discount request',
        title: 'Requested discount',
        question: 'Approving records the discount authorization for this customer.',
    },
    duplicate_prospect: {
        eyebrow: 'Possible duplicate prospect',
        title: 'Existing customers this prospect matches',
        question: 'Approving creates this prospect as a new record even though it resembles the customers below.',
    },
};

interface ApprovalRequestReviewModalProps {
    request: CustomerRequest;
    customerLabel: string;
    details: RequestDetailRow[];
    /** Current customer record (customer updates and discounts). */
    contact?: Contact;
    /** Sales and balance snapshot; null while loading or unavailable. */
    customerRow?: DailyCallCustomerRow | null;
    loadingCustomerRow?: boolean;
    onClose: () => void;
    onViewProfile?: () => void;
    /** Review note + Approve/Reject; `ready` is false until the decision data has loaded. */
    renderActions?: (ready: boolean) => React.ReactNode;
}

interface DuplicateState {
    loading: boolean;
    submitted: Contact | null;
    candidates: DuplicateMatchCandidate[];
    customers: Array<Contact | null>;
    error: string;
}

const EMPTY_DUPLICATE_STATE: DuplicateState = { loading: false, submitted: null, candidates: [], customers: [], error: '' };

function SnapshotItem({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
            <dd className="mt-0.5 break-words text-sm font-semibold text-slate-900 dark:text-white">{value || '—'}</dd>
        </div>
    );
}

function CustomerSnapshot({ contact, row, loading }: { contact?: Contact; row?: DailyCallCustomerRow | null; loading?: boolean }) {
    if (!contact && !row) {
        return loading ? (
            <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading customer snapshot…</p>
        ) : null;
    }
    const money = (value?: number) => (typeof value === 'number' ? formatCurrency(value) : '—');
    return (
        <section aria-labelledby="approval-review-snapshot" className="space-y-2">
            <h3 id="approval-review-snapshot" className="text-sm font-bold text-slate-900 dark:text-white">Customer today</h3>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <SnapshotItem label="Status" value={contact?.status || row?.status} />
                <SnapshotItem label="Assigned agent" value={contact?.salesman || contact?.assignedAgent || row?.assignedTo} />
                <SnapshotItem label="Customer since" value={contact?.customerSince || row?.clientSince} />
                <SnapshotItem label="Price group / discount" value={[contact?.priceGroup, contact?.discountCode].filter(Boolean).join(' · ')} />
                {row ? (
                    <>
                        <SnapshotItem label="This month sales" value={money(row.monthlyOrder)} />
                        <SnapshotItem label="Last month sales" value={money(row.lastMonthOrder)} />
                        <SnapshotItem label="Avg. monthly order" value={money(row.averageMonthlyOrder)} />
                        <SnapshotItem label="Outstanding balance" value={money(row.outstandingBalance)} />
                        <SnapshotItem label="Last purchase" value={row.lastPurchaseDate || 'No purchases yet'} />
                    </>
                ) : loading ? (
                    <p className="flex items-center gap-2 text-sm text-slate-500 sm:col-span-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading sales history…</p>
                ) : null}
                {contact && <SnapshotItem label="Credit limit" value={contact.creditLimit ? formatCurrency(Number(contact.creditLimit)) : ''} />}
                {contact && <SnapshotItem label="Terms" value={contact.terms} />}
            </dl>
        </section>
    );
}

/**
 * Everything a Master User needs to decide on one approval request:
 * what is being asked, why, and the customer context that the decision affects.
 */
export default function ApprovalRequestReviewModal({
    request,
    customerLabel,
    details,
    contact,
    customerRow,
    loadingCustomerRow,
    onClose,
    onViewProfile,
    renderActions,
}: ApprovalRequestReviewModalProps) {
    const { dialogRef, handleKeyDown } = useDialogAccessibility(true, onClose);
    const isDuplicate = request.kind === 'duplicate_prospect';
    const [duplicate, setDuplicate] = useState<DuplicateState>(EMPTY_DUPLICATE_STATE);

    useEffect(() => {
        if (!isDuplicate) return;
        let active = true;
        const submitted = mapApiCustomerToContact({ ...request.payload, id: request.contact_id, session_id: request.contact_id } as never) as Contact;
        setDuplicate({ ...EMPTY_DUPLICATE_STATE, loading: true, submitted });
        (async () => {
            try {
                const matches = await fetchDuplicateProspectMatches(String(request.id));
                const loads = await Promise.allSettled(matches.map((match) => fetchContactById(match.sessionId)));
                if (!active) return;
                // Keep profiles aligned with the match list even when one load fails.
                const customers = loads.map((result) => (result.status === 'fulfilled' ? result.value : null));
                const error = !matches.length
                    ? 'No existing customer matches this prospect anymore. It may be safe to approve.'
                    : customers.every((customer) => !customer)
                        ? 'The possible matches were found, but their full customer profiles could not be loaded.'
                        : customers.some((customer) => !customer)
                            ? 'Some possible match profiles could not be loaded. Refresh before deciding.'
                            : '';
                setDuplicate({ loading: false, submitted, candidates: matches, customers, error });
            } catch (err) {
                if (!active) return;
                setDuplicate({ ...EMPTY_DUPLICATE_STATE, submitted, error: err instanceof Error ? err.message : 'Unable to load the possible matches.' });
            }
        })();
        return () => { active = false; };
    }, [isDuplicate, request.id, request.contact_id, request.payload]);

    const reasonRows = details.filter((detail) => detail.highlight);
    const changeRows = details.filter((detail) => !detail.highlight);
    const titles = KIND_TITLES[request.kind] || KIND_TITLES.customer_update;
    const duplicateReady = !duplicate.loading
        && Boolean(duplicate.submitted)
        && duplicate.customers.length === duplicate.candidates.length
        && duplicate.customers.every(Boolean);
    const ready = isDuplicate ? duplicateReady : true;

    return createPortal(
        <div
            className="fixed inset-0 z-[2200] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
            onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="approval-review-title"
                tabIndex={-1}
                onKeyDown={handleKeyDown}
                className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            >
                <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
                    <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">{titles.eyebrow}</p>
                        <h2 id="approval-review-title" className="mt-1 break-words text-lg font-bold text-slate-950 dark:text-white">{customerLabel}</h2>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-600 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1"><User className="h-3.5 w-3.5" />{request.submitted_by_name || 'Unknown submitter'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{request.submitted_at ? formatDateTime(new Date(request.submitted_at)) : '—'}</span>
                        </p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close review" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800">
                        <XCircle className="h-5 w-5" />
                    </button>
                </header>

                <div className="min-h-0 space-y-5 overflow-y-auto p-4 sm:p-5">
                    {reasonRows.length > 0 && (
                        <dl className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-900/20">
                            {reasonRows.map((row) => (
                                <div key={row.key}>
                                    <dt className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">Why the agent is asking · {row.label}</dt>
                                    <dd className="mt-0.5 whitespace-pre-line break-words text-sm font-medium text-amber-950 dark:text-amber-100">{row.value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}

                    <section aria-labelledby="approval-review-main" className="space-y-2">
                        <div>
                            <h3 id="approval-review-main" className="text-sm font-bold text-slate-900 dark:text-white">{titles.title}</h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{titles.question}</p>
                        </div>
                        {isDuplicate ? (
                            duplicate.loading ? (
                                <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 p-8 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Finding matching customers…</div>
                            ) : (
                                <>
                                    {duplicate.error && (
                                        <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{duplicate.error}
                                        </p>
                                    )}
                                    {duplicate.submitted && duplicate.candidates.length > 0 && (
                                        <DuplicateMatchComparison
                                            submitted={duplicate.submitted}
                                            candidates={duplicate.candidates}
                                            customers={duplicate.customers}
                                            error={duplicate.error}
                                        />
                                    )}
                                </>
                            )
                        ) : (
                            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                                <RequestDetails details={changeRows} />
                            </div>
                        )}
                    </section>

                    {isDuplicate ? (
                        <details className="rounded-lg border border-slate-200 dark:border-slate-700">
                            <summary className="cursor-pointer px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200">Submitted prospect details</summary>
                            <RequestDetails details={changeRows} />
                        </details>
                    ) : (
                        <CustomerSnapshot contact={contact} row={customerRow} loading={loadingCustomerRow} />
                    )}

                    {request.review_note && (
                        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200"><span className="font-bold">Review note: </span>{request.review_note}</p>
                    )}
                </div>

                <footer className="flex flex-col gap-3 border-t border-slate-200 px-5 py-3 dark:border-slate-700 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0 flex-1">{renderActions?.(ready)}</div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                        {onViewProfile && (
                            <button type="button" onClick={onViewProfile} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
                                <ExternalLink className="h-4 w-4" />
                                Full customer profile
                            </button>
                        )}
                        <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
                            Close
                        </button>
                    </div>
                </footer>
            </div>
        </div>,
        document.body,
    );
}
