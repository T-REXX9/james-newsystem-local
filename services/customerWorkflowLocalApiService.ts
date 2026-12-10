import { CUSTOMER_UPDATED_EVENT } from '../utils/customerWorkflowEvents';
import type { Contact } from '../types';
import { getLocalAuthSession } from './localAuthService';
import { requestLocalApi } from './localApiClient';
import { mapContactPayloadToApi, mapContactUpdatesToApi, mapContactPersonPayloadToApi } from './customerDatabaseLocalApiService';

export interface CustomerHistoryRecord {
  id: string;
  number: string;
  date: string;
  status: string;
  amount: number;
  notes: string;
}
export interface CustomerRequest {
  id: string;
  contact_id: string;
  kind: 'customer_update' | 'discount' | 'duplicate_prospect';
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  submitted_by?: string | number;
  submitted_by_name: string;
  submitted_at: string;
  reviewed_at: string | null;
  review_note: string;
}
const pathFor = (id: string) => `/customer-workflows/${encodeURIComponent(id)}`;
const requireSession = () => {
  if (!getLocalAuthSession()?.token) {
    throw new Error('Please sign in to continue.');
  }
};
async function history(id: string, kind: 'inquiries' | 'returns'): Promise<CustomerHistoryRecord[]> {
  requireSession();
  const rows: CustomerHistoryRecord[] = [];
  for (let page = 1; ; page++) {
    const result = await requestLocalApi<{ items: Record<string, unknown>[]; meta: { total_pages: number } }>(`${pathFor(id)}/${kind}?page=${page}`);
    if (!Array.isArray(result?.items)) throw new Error('Invalid customer history response');
    rows.push(...result.items.map(row => kind === 'returns' ? {
      id: String(row.lrefno), number: String(row.lcredit_no || row.lrefno), date: String(row.ldate || ''),
      status: String(row.lstatus || 'Pending'), amount: Number(row.total_amount || 0), notes: String(row.lremark || ''),
    } : {
      id: String(row.inquiry_refno || ''), number: String(row.inquiry_no || '').trim() || 'Inquiry number unavailable', date: String(row.sales_date || ''),
      status: Number(row.is_cancelled) ? 'Cancelled' : row.so_refno ? 'Converted' : String(row.status || 'Pending'),
      amount: Number(row.grand_total || 0), notes: String(row.remarks || ''),
    }));
    if (page >= Number(result.meta?.total_pages || 1)) return rows;
  }
}
export const fetchCustomerInquiries = (id: string) => history(id, 'inquiries');
export const fetchCustomerReturns = (id: string) => history(id, 'returns');
export const fetchCustomerRequests = (id: string): Promise<CustomerRequest[]> => {
  requireSession();
  return requestLocalApi(`${pathFor(id)}/requests`);
};

/**
 * Fetch every customer request across all customers in one call.
 *
 * Tries the dedicated global endpoint first; if the backend hasn't been
 * updated yet, it transparently falls back to per-customer aggregation so the
 * UI keeps working on existing deployments.
 */
export const fetchAllCustomerRequests = async (): Promise<CustomerRequest[]> => {
  requireSession();
  try {
    const rows = await requestLocalApi('/customer-workflows/requests');
    if (Array.isArray(rows)) return rows;
    return [];
  } catch (err) {
    if (err instanceof Error && /404|not found/i.test(err.message)) {
      return aggregateAllCustomerRequests();
    }
    throw err;
  }
};

const aggregateAllCustomerRequests = async (): Promise<CustomerRequest[]> => {
  // Best-effort fallback: iterate the customer list and merge requests.
  // This is slower than a dedicated endpoint but works without backend changes.
  const { fetchContacts } = await import('./customerDatabaseLocalApiService');
  const contacts = await fetchContacts();
  const batchSize = 8;
  const all: CustomerRequest[] = [];
  for (let i = 0; i < contacts.length; i += batchSize) {
    const batch = contacts.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map((c) => fetchCustomerRequests(String(c.id)))
    );
    results.forEach((res) => {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        all.push(...res.value);
      }
    });
  }
  return all;
};
export interface DuplicateProspectMatch {
  sessionId: string;
  company: string;
  matchedFields: string[];
}

/** Existing customers a pending duplicate-prospect request may duplicate (Master User only). */
export const fetchDuplicateProspectMatches = async (requestId: string): Promise<DuplicateProspectMatch[]> => {
  requireSession();
  const rows = await requestLocalApi<Record<string, unknown>[]>(`/customer-workflows/requests/${encodeURIComponent(requestId)}/duplicate-matches`);
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    sessionId: String(row?.session_id ?? ''),
    company: String(row?.company ?? ''),
    matchedFields: Array.isArray(row?.matched_fields) ? row.matched_fields.map(String) : [],
  })).filter((row) => row.sessionId);
};
export const createDiscountRequest = (request: { contact_id: string; discount_percentage: number; reason: string }) => {
  requireSession();
  return requestLocalApi(`${pathFor(request.contact_id)}/requests`, 'POST', {
    kind: 'discount', payload: { discount_percentage: request.discount_percentage, reason: request.reason },
  });
};
export const requestCustomerUpdate = (id: string, changes: Partial<Contact>) => {
  requireSession();
  const payload: Record<string, unknown> = mapContactUpdatesToApi(changes);
  if (changes.contactPersons) payload.contacts = changes.contactPersons
    .filter(person => person.name.trim())
    .map(person => ({ ...mapContactPersonPayloadToApi(person), ...(/^\d+$/.test(person.id) ? { id: person.id } : {}) }));
  if (!Object.keys(payload).length) throw new Error('No supported customer fields were changed.');
  return requestLocalApi(`${pathFor(id)}/requests`, 'POST', { kind: 'customer_update', payload });
};
export const createDuplicateProspectRequest = (contactId: string, contact: Omit<Contact, 'id'>) => {
  requireSession();
  const payload: Record<string, unknown> = mapContactPayloadToApi(contact);
  if (contact.contactPersons) payload.contacts = contact.contactPersons
    .filter((cp: any) => String(cp?.name || '').trim() !== '')
    .map((cp: any) => mapContactPersonPayloadToApi(cp));
  return requestLocalApi(`${pathFor(contactId)}/requests`, 'POST', { kind: 'duplicate_prospect', payload });
};

export const reviewCustomerRequest = async (contactId: string, id: string, decision: 'approved' | 'rejected', note: string) => {
  requireSession();
  const result = await requestLocalApi<{ id: string; status: string; contact_id?: string }>(`${pathFor(contactId)}/requests/${encodeURIComponent(id)}/review`, 'POST', { decision, note });
  if (decision === 'approved' && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CUSTOMER_UPDATED_EVENT, { detail: { contactId: result.contact_id || contactId } }));
  return result;
};
