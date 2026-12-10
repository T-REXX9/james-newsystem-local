import React from 'react';
import type { CustomerRequest } from '../services/customerWorkflowLocalApiService';
import type { Contact } from '../types';

/**
 * Turns a customer request payload into readable "what is being asked" rows,
 * with the customer's current value beside each requested change.
 */
export interface RequestDetailRow {
    key: string;
    label: string;
    value: string;
    /** Value on the customer record today; only set for pending customer updates. */
    current?: string;
    highlight?: boolean;
}

// Display order and labels for request payload keys (API field names).
const FIELD_LABELS: ReadonlyArray<readonly [string, string]> = [
    ['company', 'Company'],
    ['status', 'Status'],
    ['contacts', 'Contact persons'],
    ['mobile', 'Mobile'],
    ['phone', 'Telephone'],
    ['email', 'Email'],
    ['sales_person_id', 'Assigned agent'],
    ['address', 'Address'],
    ['delivery_address', 'Delivery address'],
    ['delivery_addresses', 'Delivery addresses'],
    ['area', 'Area'],
    ['city', 'City'],
    ['province', 'Province'],
    ['tin', 'TIN'],
    ['business_line', 'Business line'],
    ['preferred_brand', 'Preferred brand'],
    ['refer_by', 'Referred by'],
    ['price_group', 'Price group'],
    ['discount_code', 'Discount code'],
    ['terms', 'Terms'],
    ['transaction_type', 'Transaction type'],
    ['vat_type', 'VAT type'],
    ['vat_percent', 'VAT %'],
    ['credit_limit', 'Credit limit'],
    ['since', 'Customer since'],
    ['dealer_since', 'Dealer since'],
    ['dealer_terms', 'Dealer terms'],
    ['dealer_quota', 'Dealer quota'],
    ['verification', 'Verification'],
    ['record_image', 'Photo'],
];
const FIELD_ORDER = new Map(FIELD_LABELS.map(([key], index) => [key, index]));
const FIELD_LABEL = new Map(FIELD_LABELS);
// Folded into "Status", internal flags, or shown separately as the reason.
const HIDDEN_FIELDS = new Set(['profile_type', 'debt_type', 'record_image_position', 'duplicate_override_confirmed', 'sales_team_id', 'notes', 'duplicate_override_reason']);
const NUMBER_FIELDS = new Set(['credit_limit', 'dealer_quota']);

const text = (value: unknown) => (value == null ? '' : String(value).trim());

const formatPersons = (value: unknown): string => {
    if (!Array.isArray(value)) return '';
    return value.map((person) => {
        const p = (person || {}) as Record<string, unknown>;
        const name = text(p.name) || [text(p.first_name), text(p.middle_name), text(p.last_name)].filter(Boolean).join(' ');
        const extras = [text(p.position), text(p.mobile), text(p.phone) || text(p.telephone), text(p.email)].filter(Boolean);
        return [name, ...extras].filter(Boolean).join(' · ');
    }).filter(Boolean).join('\n');
};

const requestedStatusLabel = (payload: Record<string, unknown>): string => {
    if (text(payload.debt_type).toLowerCase() === 'bad') return 'Blacklisted (Do Not Contact)';
    if (!('status' in payload)) return '';
    const status = Number(payload.status);
    if (status === 0) return 'Inactive';
    if (status === 3) return text(payload.verification).toLowerCase() === 'verified' ? 'Verified Prospect' : 'Prospective';
    return 'Active';
};

const formatRequestedValue = (key: string, value: unknown, agentNames: Map<string, string>, row: CustomerRequest): string => {
    if (key === 'contacts') return formatPersons(value);
    if (key === 'delivery_addresses') return Array.isArray(value) ? value.map(text).filter(Boolean).join('\n') : '';
    if (key === 'sales_person_id') {
        const id = text(value);
        if (!id) return '';
        // Inactive agents are missing from the staff list; agents usually assign themselves.
        if (agentNames.has(id)) return agentNames.get(id) as string;
        return id === text(row.submitted_by) && text(row.submitted_by_name) ? text(row.submitted_by_name) : `Agent #${id}`;
    }
    if (key === 'vat_percent') return value === '' || value == null ? '' : `${Math.round(Number(value) * 10000) / 100}%`;
    if (key === 'record_image') return text(value) ? 'Photo attached' : '';
    if (NUMBER_FIELDS.has(key)) return Number(value) ? Number(value).toLocaleString() : '';
    return text(value);
};

const formatCurrentValue = (key: string, contact: Contact): string => {
    switch (key) {
        case 'status': return text(contact.status);
        case 'contacts': return (contact.contactPersons || []).map((p) => [p.name, p.position, p.mobile, p.telephone, p.email].map(text).filter(Boolean).join(' · ')).filter(Boolean).join('\n');
        case 'sales_person_id': return text(contact.salesman || contact.assignedAgent);
        case 'vat_percent': return text(contact.vatPercentage) ? `${text(contact.vatPercentage)}%` : '';
        case 'credit_limit': return Number(contact.creditLimit) ? Number(contact.creditLimit).toLocaleString() : '';
        case 'dealer_quota': return Number(contact.dealershipQuota) ? Number(contact.dealershipQuota).toLocaleString() : '';
        case 'delivery_addresses': return (contact.deliveryAddresses || []).map(text).filter(Boolean).join('\n');
        case 'record_image': return text(contact.recordImage) ? 'Photo attached' : '';
        default: {
            const contactKey: Partial<Record<string, keyof Contact>> = {
                delivery_address: 'deliveryAddress', business_line: 'businessLine', preferred_brand: 'preferredBrand',
                refer_by: 'referBy', price_group: 'priceGroup', discount_code: 'discountCode', transaction_type: 'transactionType',
                vat_type: 'vatType', since: 'customerSince', dealer_since: 'dealershipSince', dealer_terms: 'dealershipTerms',
            };
            const value = contact[(contactKey[key] || key) as keyof Contact];
            return typeof value === 'object' ? '' : text(value);
        }
    }
};

export const buildRequestDetails = (
    row: CustomerRequest,
    contact: Contact | undefined,
    agentNames: Map<string, string>,
): RequestDetailRow[] => {
    const payload = row.payload || {};
    if (row.kind === 'discount') {
        const pct = payload.discount_percentage;
        return [
            { key: 'discount_percentage', label: 'Discount', value: pct == null || pct === '' ? '' : `${pct}%` },
            { key: 'reason', label: 'Reason', value: text(payload.reason), highlight: true },
        ].filter((detail) => detail.value);
    }

    const isUpdate = row.kind === 'customer_update';
    const showCurrent = isUpdate && row.status === 'pending' && Boolean(contact);
    const details: RequestDetailRow[] = [];
    const reason = text(payload.duplicate_override_reason) || (isUpdate ? text(payload.notes) : '');
    if (reason) details.push({ key: 'reason', label: isUpdate ? 'Reason / note' : 'Duplicate reason', value: reason, highlight: true });

    const status = requestedStatusLabel(payload);
    const keys = Object.keys(payload)
        .filter((key) => !HIDDEN_FIELDS.has(key) && !(key === 'verification' && status))
        .sort((a, b) => (FIELD_ORDER.get(a) ?? 999) - (FIELD_ORDER.get(b) ?? 999));
    if (status && !keys.includes('status')) keys.unshift('status');

    keys.forEach((key) => {
        const value = key === 'status' ? status : formatRequestedValue(key, payload[key], agentNames, row);
        // Customer updates list only changed fields, so a blank there is an intentional clear.
        if (!value && !isUpdate) return;
        if (!isUpdate && key === 'discount_code' && value.toLowerCase() === 'regular') return;
        // New prospects copy the address into the delivery fields; show it once.
        if (!isUpdate && key === 'delivery_address' && value === text(payload.address)) return;
        if (!isUpdate && key === 'delivery_addresses' && [text(payload.address), text(payload.delivery_address)].includes(value)) return;
        details.push({
            key,
            label: FIELD_LABEL.get(key) || key.replaceAll('_', ' '),
            value: value || '(blank)',
            current: showCurrent && contact ? (formatCurrentValue(key, contact) || '(blank)') : undefined,
        });
    });

    if (!isUpdate && text(payload.notes)) details.push({ key: 'notes', label: 'Comment', value: text(payload.notes) });
    return details;
};

const DETAIL_COLUMNS_3 = 'sm:grid-cols-[minmax(120px,170px)_minmax(0,1fr)_minmax(0,1fr)]';
const DETAIL_COLUMNS_2 = 'sm:grid-cols-[minmax(120px,170px)_minmax(0,1fr)]';

function RequestDetailItem({ detail }: { detail: RequestDetailRow }) {
    const hasCurrent = detail.current !== undefined;
    return (
        <div className={`grid grid-cols-1 gap-1 px-4 py-2 sm:gap-3 ${hasCurrent ? DETAIL_COLUMNS_3 : DETAIL_COLUMNS_2} ${detail.highlight ? 'bg-amber-50/80 dark:bg-amber-900/15' : ''}`}>
            <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">{detail.label}</dt>
            {hasCurrent && (
                <dd className="whitespace-pre-line break-words text-slate-500 dark:text-slate-400">
                    <span className="text-[11px] font-semibold uppercase text-slate-400 sm:hidden">Current: </span>
                    {detail.current}
                </dd>
            )}
            <dd className={`whitespace-pre-line break-words font-medium ${detail.highlight ? 'text-amber-900 dark:text-amber-200' : 'text-slate-900 dark:text-white'}`}>
                {hasCurrent && <span className="text-[11px] font-semibold uppercase text-slate-400 sm:hidden">Requested: </span>}
                {detail.value}
            </dd>
        </div>
    );
}

export function RequestDetails({ details }: { details: RequestDetailRow[] }) {
    if (!details.length) {
        return (
            <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No details were submitted with this request.
            </p>
        );
    }
    const hasCurrent = details.some((d) => d.current !== undefined);
    // Reasons go above the Field/Current/Requested header so they don't read as a "current" value.
    return (
        <dl className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/60 text-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/40">
            {details.filter((d) => d.highlight).map((d) => <RequestDetailItem key={d.key} detail={d} />)}
            {hasCurrent && (
                <div aria-hidden="true" className={`hidden gap-3 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400 sm:grid ${DETAIL_COLUMNS_3}`}>
                    <span>Field</span>
                    <span>Current</span>
                    <span>Requested</span>
                </div>
            )}
            {details.filter((d) => !d.highlight).map((d) => <RequestDetailItem key={d.key} detail={d} />)}
        </dl>
    );
}

