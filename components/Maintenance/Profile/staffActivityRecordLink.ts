/**
 * Where a Staff Activity row leads: the module and the record it should open.
 * Payload keys match what App.tsx passes to each module's initial-record props.
 */
export interface StaffActivityRecordLink {
  tab: string;
  payload: Record<string, string>;
}

interface LinkableEvent {
  /** Exact place the server found (record, tab, item); preferred over the fallbacks below. False: nothing to open. */
  link?: StaffActivityRecordLink | false;
  page?: string;
  refno?: string;
  detail?: string;
  ref_type?: string;
  record_id?: string;
}

/** Internal record IDs: long digit strings or hex hashes. Never shown as text. */
const LONG_ID = /^(?:\d{10,}|[0-9a-f]{24,})$/i;
const DIGIT_ID = /^\d{10,}$/;
/** Detail text that only carries internal IDs (payment line IDs, merge bookkeeping). */
const INTERNAL_DETAIL = /^(?:payment line \d+|merge=\d+ survivor=\S+.*)$/i;
const PLACEHOLDER_REFS = new Set(['reference unavailable', 'session', '-', 'n/a', 'null']);

export const isInternalId = (value?: string | null): boolean => LONG_ID.test(String(value || '').trim());

const cleanRef = (value?: string | null): string => {
  const ref = String(value || '').trim();
  return ref && !PLACEHOLDER_REFS.has(ref.toLowerCase()) ? ref : '';
};

/** The record's internal ID: the refno when it is one, else an "ID: …" in the detail. */
const recordId = (event: LinkableEvent): string => {
  if (event.record_id && event.record_id.trim()) return event.record_id.trim();
  const ref = cleanRef(event.refno);
  if (DIGIT_ID.test(ref)) return ref;
  return /ID:\s*(\d{10,})/.exec(String(event.detail || ''))?.[1] || '';
};

const CUSTOMER_PAGES = new Set(['customer database', 'customer data', 'customers', 'daily call monitoring dashboard']);

export const resolveStaffActivityRecordLink = (event: LinkableEvent): StaffActivityRecordLink | null => {
  // The server checked the record and it is gone (or this entry deleted it).
  if (event.link === false) return null;
  if (event.link && event.link.tab) return event.link;
  const ref = cleanRef(event.refno);
  const page = String(event.page || '').trim().toLowerCase();
  const id = recordId(event);
  const docNo = ref && !isInternalId(ref) ? ref : '';

  if (event.ref_type === 'customer' && ref) {
    return { tab: 'sales-database-customer-database', payload: { contactId: ref } };
  }
  if (CUSTOMER_PAGES.has(page)) {
    // Only a customer the server recognised (ref_type) is linked; names and other IDs are not.
    return null;
  }

  const byNoOrId = (tab: string, noKey: string, idKey: string): StaffActivityRecordLink | null => {
    if (docNo) return { tab, payload: { [noKey]: docNo } };
    if (id) return { tab, payload: { [idKey]: id } };
    return null;
  };
  const byNo = (tab: string, key: string): StaffActivityRecordLink | null => (ref ? { tab, payload: { [key]: ref } } : null);
  const byId = (tab: string, key: string): StaffActivityRecordLink | null => (id ? { tab, payload: { [key]: id } } : null);

  switch (page) {
    case 'invoice':
      return byNoOrId('sales-transaction-invoice', 'invoiceRefNo', 'invoiceId');
    case 'order slip':
      return byNoOrId('sales-transaction-order-slip', 'orderSlipRefNo', 'orderSlipId');
    case 'purchase order':
      return byNoOrId('warehouse-purchasing-purchase-order', 'poRefNo', 'poId');
    case 'receiving report':
    case 'receiving stock':
      return byNoOrId('warehouse-purchasing-receiving-stock', 'rrRefNo', 'rrId');
    case 'inventory audit':
    case 'stock adjustment':
      return byNoOrId('warehouse-inventory-stock-adjustment', 'adjustmentNo', 'adjustmentId');
    case 'adjustment entry':
      return docNo
        ? { tab: 'accounting-transactions-adjustment-entry', payload: { adjustmentNo: docNo } }
        : byId('accounting-transactions-adjustment-entry', 'adjustmentRefNo');
    case 'sales return entry':
    case 'sales return':
      return byNo('accounting-transactions-sales-return-credit', 'salesReturnRefNo');
    case 'daily collection entry':
      return byNo('accounting-transactions-daily-collection-entry', 'collectionRefNo');
    case 'freight charges':
      return byNo('accounting-transactions-freight-charges-debit', 'freightRefNo');
    case 'sales order':
      return byId('sales-transaction-sales-order', 'orderId');
    case 'sales inquiry':
      return byId('sales-transaction-sales-inquiry', 'inquiryId');
    case 'purchase request':
      return byId('warehouse-purchasing-purchase-request', 'prId');
    default:
      return null;
  }
};

/**
 * Detail text worth showing: drops the audit log's "ID: …" echo, internal IDs
 * and text that repeats the customer name.
 */
export const readableDetail = (detail?: string | null, alsoShown: string[] = []): string => {
  const shown = new Set(alsoShown.filter(Boolean).map((value) => value.trim().toLowerCase()));
  return String(detail || '')
    .split(' - ')
    .map((part) => part.trim())
    .filter((part) => part && !/^ID:\s*\S+$/i.test(part) && !isInternalId(part) && !INTERNAL_DETAIL.test(part)
      && !shown.has(part.toLowerCase()))
    .join(' - ');
};

/** Reference worth showing: the customer name, or a readable document number. */
export const readableRef = (refno?: string | null, refLabel?: string | null): string => {
  const label = String(refLabel || '').trim();
  if (label) return label;
  const ref = cleanRef(refno);
  // Bare numbers are row IDs (playbook subject 13, customer log 3135); document numbers carry letters.
  return ref && !isInternalId(ref) && !/^\d+$/.test(ref) ? ref : '';
};
