import { Invoice, InvoiceStatus, InvoiceItem } from '../types';
import { getLocalAuthSession } from './localAuthService';
import { readPersistedVip } from '../utils/vipDocumentDiscount';

import { parseApiErrorMessage } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

const fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const headers = new Headers(init?.headers);
  const token = getLocalAuthSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return globalThis.fetch(input, { ...init, headers });
};

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const requestApi = async (url: string, init?: RequestInit): Promise<any> => {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }
  const payload = await response.json();
  if (!payload?.ok) {
    throw new Error(payload?.error || 'API request failed');
  }
  return payload.data;
};

const getUserContext = () => {
  const session = getLocalAuthSession();
  const userId = Number(session?.context?.user?.id || 1);
  return {
    mainId: API_MAIN_ID,
    userId: Number.isFinite(userId) && userId > 0 ? userId : 1,
  };
};

const mapApiStatusToUi = (status: unknown): InvoiceStatus => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === 'cancelled' || normalized === 'canceled') return InvoiceStatus.CANCELLED;
  if (normalized === 'posted') return InvoiceStatus.SENT;
  return InvoiceStatus.DRAFT;
};

const mapApiItem = (item: any, invoiceId: string): InvoiceItem => ({
  id: String(item?.id ?? ''),
  invoice_id: invoiceId,
  item_id: String(item?.item_refno || item?.item_id || ''),
  qty: toNumber(item?.qty, 0),
  part_no: String(item?.part_no || ''),
  brand: String(item?.brand || ''),
  item_code: String(item?.item_code || ''),
  description: String(item?.description || ''),
  unit_price: toNumber(item?.unit_price, 0),
  amount: toNumber(item?.amount, toNumber(item?.qty, 0) * toNumber(item?.unit_price, 0)),
  location: item?.location != null ? String(item.location) : undefined,
  remark: item?.remark != null ? String(item.remark) : undefined,
  vat_rate: 0,
});

const mapInvoiceSummary = (raw: any): Invoice => {
  const invoiceId = String(raw?.invoice_refno || raw?.id || '');
  return {
    id: invoiceId,
    invoice_no: String(raw?.invoice_no || ''),
    order_id: String(raw?.order_id || ''),
    sales_no: String(raw?.sales_no || ''),
    contact_id: String(raw?.contact_id || ''),
    sales_date: String(raw?.sales_date || new Date().toISOString().slice(0, 10)),
    sales_person: String(raw?.sales_person || ''),
    delivery_address: String(raw?.delivery_address || ''),
    reference_no: String(raw?.reference_no || ''),
    customer_reference: String(raw?.customer_reference || ''),
    send_by: String(raw?.send_by || ''),
    price_group: String(raw?.price_group || ''),
    credit_limit: toNumber(raw?.credit_limit, 0),
    terms: String(raw?.terms || ''),
    promise_to_pay: String(raw?.promise_to_pay || ''),
    po_number: String(raw?.po_number || ''),
    remarks: String(raw?.remarks || ''),
    discount_remarks: String(raw?.discount_remarks || ''),
    debit_memo_no: String(raw?.debit_memo_no || ''),
    tracking_no: String(raw?.tracking_no || ''),
    inquiry_type: '',
    urgency: '',
    urgency_date: '',
    grand_total: toNumber(raw?.grand_total, 0),
    ...readPersistedVip(raw),
    status: mapApiStatusToUi(raw?.status),
    due_date: undefined,
    payment_date: undefined,
    payment_method: undefined,
    printed_at: toNumber(raw?.is_printed, 0) > 0 ? String(raw?.created_at || '') : undefined,
    sent_at: String(raw?.created_at || ''),
    created_by: String(raw?.created_by || ''),
    created_at: String(raw?.created_at || ''),
    updated_at: '',
    items: [],
    is_deleted: toNumber(raw?.is_cancelled, 0) > 0,
  };
};

const mapInvoiceDetail = (payload: any): Invoice => {
  const invoice = payload?.invoice || {};
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const summary = payload?.summary || {};
  const mapped = mapInvoiceSummary({
    ...invoice,
    grand_total: summary?.grand_total,
  });
  return {
    ...mapped,
    items: items.map((row: any) => mapApiItem(row, mapped.id)),
    grand_total: toNumber(summary?.grand_total, mapped.grand_total),
    ...readPersistedVip({ ...mapped, ...summary, ...invoice }),
  };
};

export interface InvoicesPageFilters {
  month?: number;
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  search?: string;
  page?: number;
  perPage?: number;
}

export interface InvoicesPageResult {
  items: Invoice[];
  meta: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

export const getInvoicesPage = async (filters: InvoicesPageFilters): Promise<InvoicesPageResult> => {
  const month = filters.month !== undefined
    ? Math.max(1, Math.min(12, Number(filters.month)))
    : undefined;
  const year = filters.year !== undefined
    ? Math.max(2000, Math.min(2100, Number(filters.year)))
    : undefined;
  const page = Math.max(1, Number(filters.page || 1));
  const perPage = Math.max(1, Math.min(500, Number(filters.perPage || 50)));
  const status = String(filters.status || 'all');
  const search = String(filters.search || '').trim();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();

  const query = new URLSearchParams({
    main_id: String(API_MAIN_ID),
    status,
    page: String(page),
    per_page: String(perPage),
  });
  if (month !== undefined) query.set('month', String(month));
  if (year !== undefined) query.set('year', String(year));
  if (dateFrom) query.set('date_from', dateFrom);
  if (dateTo) query.set('date_to', dateTo);
  if (search) query.set('search', search);

  const list = await requestApi(`${API_BASE_URL}/invoices?${query.toString()}`);
  const rows = Array.isArray(list?.items) ? list.items : [];
  return {
    items: rows.map(mapInvoiceSummary),
    meta: {
      page: toNumber(list?.meta?.page, page),
      per_page: toNumber(list?.meta?.per_page, perPage),
      total: toNumber(list?.meta?.total, rows.length),
      total_pages: toNumber(list?.meta?.total_pages, 1),
    },
  };
};

export const getAllInvoices = async (): Promise<Invoice[]> => {
  const result = await getInvoicesPage({
    status: 'all',
    page: 1,
    perPage: 200,
  });
  return result.items;
};

export const getInvoice = async (id: string): Promise<Invoice | null> => {
  try {
    const data = await requestApi(
      `${API_BASE_URL}/invoices/${encodeURIComponent(id)}?main_id=${encodeURIComponent(String(API_MAIN_ID))}`
    );
    return mapInvoiceDetail(data);
  } catch {
    return null;
  }
};

export const updateInvoice = async (id: string, updates: Record<string, unknown>): Promise<Invoice | null> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
    ...updates,
  };
  const data = await requestApi(`${API_BASE_URL}/invoices/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapInvoiceDetail(data);
};

const runInvoiceAction = async (id: string, action: string): Promise<Invoice | null> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
  };
  const data = await requestApi(`${API_BASE_URL}/invoices/${encodeURIComponent(id)}/actions/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapInvoiceDetail(data);
};

export const sendInvoice = async (id: string): Promise<Invoice | null> => runInvoiceAction(id, 'send');

export const markOverdue = async (id: string): Promise<Invoice | null> => runInvoiceAction(id, 'mark_overdue');

export const recordPayment = async (
  id: string,
  _data: { payment_date: string; payment_method: string }
): Promise<Invoice | null> => runInvoiceAction(id, 'record_payment');

export const printInvoice = async (id: string): Promise<Invoice | null> => runInvoiceAction(id, 'print');

export const cancelInvoice = async (id: string, reason: string): Promise<Invoice | null> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
    reason,
  };
  const data = await requestApi(`${API_BASE_URL}/invoices/${encodeURIComponent(id)}/actions/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapInvoiceDetail(data);
};

export const unpostInvoice = async (id: string): Promise<void> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
  };
  // Unpost deletes the invoice via the linked sales order; response is the
  // sales-order payload, so do not map it as an Invoice.
  await requestApi(`${API_BASE_URL}/invoices/${encodeURIComponent(id)}/actions/unpost`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
};

export const updateInvoiceNumber = async (
  id: string,
  data: { invoice_no: string; sales_date?: string; reason?: string; tracking_no?: string }
): Promise<Invoice | null> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
    invoice_no: data.invoice_no,
    ...(data.sales_date !== undefined ? { sales_date: data.sales_date } : {}),
    ...(data.reason !== undefined ? { reason: data.reason } : {}),
    ...(data.tracking_no !== undefined ? { tracking_no: data.tracking_no } : {}),
  };
  const result = await requestApi(`${API_BASE_URL}/invoices/${encodeURIComponent(id)}/actions/update_number`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapInvoiceDetail(result);
};

export type InvoiceNumberSequence = {
  prefix: string;
  pad_width: number;
  next_number: number;
  next_invoice_no: string;
};

export const getInvoiceNumberSequence = async (): Promise<InvoiceNumberSequence> => {
  const result = await requestApi(`${API_BASE_URL}/invoices/number-sequence?main_id=${encodeURIComponent(String(API_MAIN_ID))}`);
  return mapInvoiceNumberSequence(result, 'T-1');
};

export const setInvoiceNumberSequenceStart = async (startInvoiceNo: string): Promise<InvoiceNumberSequence> => {
  const result = await requestApi(`${API_BASE_URL}/invoices/number-sequence`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      main_id: API_MAIN_ID,
      start_invoice_no: startInvoiceNo,
    }),
  });
  return mapInvoiceNumberSequence(result, startInvoiceNo);
};

const mapInvoiceNumberSequence = (result: any, fallbackNext: string): InvoiceNumberSequence => ({
  prefix: String(result?.prefix ?? 'T-'),
  pad_width: Number(result?.pad_width ?? 0),
  next_number: Number(result?.next_number ?? 1),
  next_invoice_no: String(result?.next_invoice_no ?? fallbackNext),
});
