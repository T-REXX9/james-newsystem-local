import { getLocalAuthSession } from './localAuthService';
import { CreateIncidentReportInput, IncidentOrder, IncidentOrderLine, IncidentOrderSelection, IncidentReport, IncidentReportSubject } from '../types';
import type { CustomerLedgerResponse } from './customerLedgerService';
import { ledgerRowsToContactTransactions } from './customerLedgerService';
import type { LocalCustomerMetrics } from './customerDatabaseLocalApiService';

import { parseApiErrorMessage } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

const resolveMainId = (): number => {
  const session = getLocalAuthSession();
  const dynamicMainId = Number(
    session?.context?.main_userid || session?.context?.user?.main_userid || session?.userProfile?.main_userid || 0
  );
  if (Number.isFinite(dynamicMainId) && dynamicMainId > 0) return dynamicMainId;
  return API_MAIN_ID || 1;
};

const getAuthHeaders = (): HeadersInit => {
  const session = getLocalAuthSession();
  return session?.token ? { Authorization: `Bearer ${session.token}` } : {};
};

const buildUrl = (path: string) => {
  const params = new URLSearchParams({ main_id: String(resolveMainId()) });
  return `${API_BASE_URL}${path}?${params.toString()}`;
};

const fetchList = async <T>(path: string): Promise<T[]> => {
  try {
    const response = await fetch(buildUrl(path), { headers: getAuthHeaders() });
    if (!response.ok) throw new Error(await parseApiErrorMessage(response));
    const payload = await response.json();
    const data = payload?.data;
    return Array.isArray(data) ? (data as T[]) : [];
  } catch (error) {
    console.error('Daily call detail API error:', error);
    throw error;
  }
};

export const fetchDailyCallCustomerMetrics = async (contactId: string): Promise<LocalCustomerMetrics> => {
  const response = await fetch(
    buildUrl(`/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/metrics`),
    { headers: getAuthHeaders() }
  );
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  const ledger = payload?.data as CustomerLedgerResponse | undefined;
  if (!ledger?.metrics || !Array.isArray(ledger.rows)) {
    throw new Error('Customer metrics are unavailable.');
  }
  const transactions = ledgerRowsToContactTransactions(ledger.rows);
  const total = Number(ledger.metrics.dealership_sales || 0);
  return {
    contact_id: contactId,
    total_purchases: total,
    average_order_value: transactions.length > 0 ? total / transactions.length : 0,
    last_purchase_date: transactions[0]?.date || null,
    outstanding_balance: Number(ledger.metrics.balance || 0),
    credit_limit: Number(ledger.metrics.credit_limit || 0),
    currency: 'PHP',
  };
};

export const fetchDailyCallPurchaseHistory = async (contactId: string) =>
  fetchList<any>(`/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/purchase-history`);

export const fetchDailyCallSalesReports = async (contactId: string) =>
  fetchList<any>(`/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/sales-reports`);

export const fetchDailyCallIncidentReports = async (contactId: string) =>
  fetchList<any>(`/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/incident-reports`);

/** Case 189: the customer's DR / Invoice orders an incident report can be filed against. */
export const fetchIncidentOrders = async (contactId: string, search = ''): Promise<IncidentOrder[]> => {
  const params = new URLSearchParams({ main_id: String(resolveMainId()) });
  if (search.trim()) params.set('search', search.trim());
  const response = await fetch(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/incident-orders?${params.toString()}`,
    { headers: getAuthHeaders() }
  );
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  const orders = payload?.data?.orders;
  return Array.isArray(orders) ? (orders as IncidentOrder[]) : [];
};

export const fetchIncidentOrderLines = async (
  contactId: string,
  orderType: IncidentOrder['type'],
  orderRefno: string
): Promise<IncidentOrderLine[]> => {
  const response = await fetch(
    buildUrl(
      `/daily-call-monitoring/customers/${encodeURIComponent(contactId)}/incident-orders/${encodeURIComponent(orderType)}/${encodeURIComponent(orderRefno)}/lines`
    ),
    { headers: getAuthHeaders() }
  );
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  const lines = payload?.data?.lines;
  return Array.isArray(lines) ? (lines as IncidentOrderLine[]) : [];
};

/** Case 189: set (or correct) the order ref # and parts of a pending incident report. */
export const setDailyCallIncidentReportOrder = async (
  reportId: string,
  selection: IncidentOrderSelection
): Promise<IncidentReport> => {
  const session = getLocalAuthSession();
  if (!session?.token) {
    throw new Error('Your session has expired. Please sign in again before editing this incident report.');
  }
  const response = await fetch(`${API_BASE_URL}/daily-call-monitoring/incident-reports/${encodeURIComponent(reportId)}/order`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ main_id: resolveMainId(), ...selection }),
  });
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  if (!payload?.ok || !payload?.data?.id) {
    throw new Error(payload?.error || 'The order ref # could not be saved.');
  }
  return payload.data as IncidentReport;
};

const sendIncidentReportWrite = async (
  reportId: string,
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  fallbackError: string
): Promise<IncidentReport> => {
  const session = getLocalAuthSession();
  if (!session?.token) {
    throw new Error('Your session has expired. Please sign in again before editing this incident report.');
  }
  const response = await fetch(
    `${API_BASE_URL}/daily-call-monitoring/incident-reports/${encodeURIComponent(reportId)}/${path}`,
    {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ main_id: resolveMainId(), ...body }),
    }
  );
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  if (!payload?.ok || !payload?.data?.id) {
    throw new Error(payload?.error || fallbackError);
  }
  return payload.data as IncidentReport;
};

/** Add a dated "Explain the Incident" entry (new info or evidence) to an existing report. */
export const addDailyCallIncidentReportExplanation = (
  reportId: string,
  input: { explanation: string; attachments?: string[] }
): Promise<IncidentReport> =>
  sendIncidentReportWrite(
    reportId,
    'explanations',
    'POST',
    { explanation: input.explanation, attachments: input.attachments ?? [] },
    'The explanation could not be saved.'
  );

/** Change an added explanation: staff their own within 24 hours, the Master User any. */
export const updateDailyCallIncidentReportExplanation = (
  reportId: string,
  explanationId: number,
  explanation: string
): Promise<IncidentReport> =>
  sendIncidentReportWrite(
    reportId,
    `explanations/${encodeURIComponent(String(explanationId))}`,
    'PATCH',
    { explanation },
    'The explanation could not be saved.'
  );

/** Set the subject. Allowed while pending, or on older reviewed reports that have none yet. */
export const setDailyCallIncidentReportSubject = (
  reportId: string,
  subject: IncidentReportSubject
): Promise<IncidentReport> =>
  sendIncidentReportWrite(reportId, 'subject', 'PATCH', { subject }, 'The subject could not be saved.');

export const createDailyCallIncidentReport = async (input: CreateIncidentReportInput): Promise<IncidentReport> => {
  const session = getLocalAuthSession();
  if (!session?.token) {
    throw new Error('Your session has expired. Please sign in again before saving the incident report.');
  }

  const response = await fetch(`${API_BASE_URL}/daily-call-monitoring/incident-reports`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ ...input, main_id: resolveMainId() }),
  });
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }

  const payload = await response.json();
  if (!payload?.ok || !payload?.data?.id) {
    throw new Error(payload?.error || 'The incident report could not be saved.');
  }
  return payload.data as IncidentReport;
};

/** Correct an incident report's first explanation. Staff: pending and within 24 hours of filing; Master User: any time. */
export const updateDailyCallIncidentReportMessage = async (
  reportId: string,
  input: { description: string; notes?: string }
): Promise<IncidentReport> => {
  const session = getLocalAuthSession();
  if (!session?.token) {
    throw new Error('Your session has expired. Please sign in again before editing this incident report.');
  }

  const response = await fetch(`${API_BASE_URL}/daily-call-monitoring/incident-reports/${encodeURIComponent(reportId)}/message`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({
      main_id: resolveMainId(),
      description: input.description,
      notes: input.notes ?? '',
    }),
  });
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }
  const payload = await response.json();
  if (!payload?.ok || !payload?.data?.id) {
    throw new Error(payload?.error || 'The incident report message could not be saved.');
  }
  return payload.data as IncidentReport;
};

export const reviewDailyCallIncidentReport = async (
  reportId: string,
  input: {
    decision: 'approved' | 'rejected';
    disposition?: 'return_to_stock' | 'return_to_factory';
    reviewerName: string;
    note?: string;
  }
): Promise<IncidentReport> => {
  const session = getLocalAuthSession();
  if (!session?.token) {
    throw new Error('Your session has expired. Please sign in again before reviewing this incident.');
  }

  const response = await fetch(`${API_BASE_URL}/daily-call-monitoring/incident-reports/${encodeURIComponent(reportId)}/decision`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({
      main_id: resolveMainId(),
      decision: input.decision,
      disposition: input.disposition,
      reviewer_name: input.reviewerName,
      note: input.note?.trim() || undefined,
    }),
  });
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }
  const payload = await response.json();
  if (!payload?.ok || !payload?.data?.id) {
    throw new Error(payload?.error || 'The incident decision could not be saved.');
  }
  return payload.data as IncidentReport;
};
