import { Contact, Invoice, InvoiceStatus, OrderSlip, OrderSlipStatus, SalesOrder, SalesOrderItem, SalesOrderStatus } from '../types';
import { getLocalAuthSession } from './localAuthService';
import { canPerformAction } from '../utils/actionPermissions';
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

const normalizeOldSystemStatus = (status: unknown): string => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === 'submitted') return 'Submitted';
  if (normalized === 'approved') return 'Approved';
  if (normalized === 'posted') return 'Posted';
  if (normalized === 'cancelled' || normalized === 'canceled') return 'Cancelled';
  return 'Pending';
};

const mapApiItem = (item: any, orderId: string): SalesOrderItem => ({
  id: String(item?.id ?? ''),
  order_id: orderId,
  item_id: String(item?.item_refno || item?.item_id || ''),
  qty: toNumber(item?.qty, 0),
  part_no: String(item?.part_no || ''),
  item_code: String(item?.item_code || ''),
  location: String(item?.location || ''),
  description: String(item?.description || ''),
  brand: String(item?.brand || ''),
  unit_price: toNumber(item?.unit_price, 0),
  amount: toNumber(item?.amount, toNumber(item?.qty, 0) * toNumber(item?.unit_price, 0)),
  remark: String(item?.remark || ''),
});

const mapApiOrderSummary = (raw: any): SalesOrder => {
  const orderId = String(raw?.sales_refno || raw?.id || '');
  return {
    id: orderId,
    order_no: String(raw?.sales_no || ''),
    inquiry_id: String(raw?.inquiry_refno || ''),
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
    inquiry_type: '',
    urgency: '',
    urgency_date: '',
    grand_total: toNumber(raw?.grand_total, 0),
    ...readPersistedVip(raw),
    status: normalizeOldSystemStatus(raw?.status || raw?.transaction_status) as SalesOrderStatus,
    can_approve: canPerformAction('can_approve', 'Sales Order'),
    approved_by: '',
    approved_at: '',
    created_by: String(raw?.created_by || ''),
    submitter_profile_id: String(raw?.submitter_profile_id || raw?.created_by_profile_id || '') || undefined,
    submitter_legacy_user_id: String(raw?.created_by_id || raw?.user_id || '') || undefined,
    created_at: String(raw?.sales_date || ''),
    updated_at: '',
    items: [],
    is_deleted: toNumber(raw?.is_cancelled, 0) > 0,
    inquiry_no: String(raw?.inquiry_no || ''),
    order_slip_no: String(raw?.order_slip_no || ''),
    invoice_no: String(raw?.invoice_no || ''),
    is_editable: toNumber(raw?.is_editable, 1) === 1,
  };
};

const mapApiOrderDetail = (payload: any): SalesOrder => {
  const order = payload?.order || {};
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const summary = payload?.summary || {};
  const mapped = mapApiOrderSummary({
    ...order,
    grand_total: summary?.grand_total,
  });
  return {
    ...mapped,
    items: items.map((item: any) => mapApiItem(item, mapped.id)),
    grand_total: toNumber(summary?.grand_total, mapped.grand_total),
    ...readPersistedVip({ ...mapped, ...summary, ...order }),
  };
};

export interface SalesOrdersPageFilters {
  month?: number;
  year?: number;
  status?: string;
  search?: string;
  page?: number;
  perPage?: number;
  dateField?: 'created' | 'sales';
}

export interface SalesOrdersPageResult {
  items: SalesOrder[];
  meta: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

export const getSalesOrdersPage = async (filters: SalesOrdersPageFilters): Promise<SalesOrdersPageResult> => {
  const userContext = getUserContext();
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

  const dateField = filters.dateField || 'created';

  const query = new URLSearchParams({
    main_id: String(API_MAIN_ID),
    viewer_user_id: String(userContext.userId),
    status,
    page: String(page),
    per_page: String(perPage),
    date_field: dateField,
  });
  if (month !== undefined) query.set('month', String(month));
  if (year !== undefined) query.set('year', String(year));
  if (search) query.set('search', search);

  const list = await requestApi(`${API_BASE_URL}/sales-orders?${query.toString()}`);
  const rows = Array.isArray(list?.items) ? list.items : [];
  return {
    items: rows.map(mapApiOrderSummary),
    meta: {
      page: toNumber(list?.meta?.page, page),
      per_page: toNumber(list?.meta?.per_page, perPage),
      total: toNumber(list?.meta?.total, rows.length),
      total_pages: toNumber(list?.meta?.total_pages, 1),
    },
  };
};

export const getAllSalesOrders = async (filters: SalesOrdersPageFilters = {}): Promise<SalesOrder[]> => {
  const result = await getSalesOrdersPage({
    ...filters,
    status: filters.status || 'all',
    page: 1,
    perPage: filters.perPage || 200,
  });
  return result.items;
};

export const getSalesOrder = async (id: string): Promise<SalesOrder | null> => {
  try {
    const userContext = getUserContext();
    const data = await requestApi(
      `${API_BASE_URL}/sales-orders/${encodeURIComponent(id)}?main_id=${encodeURIComponent(String(API_MAIN_ID))}&viewer_user_id=${encodeURIComponent(String(userContext.userId))}`
    );
    return mapApiOrderDetail(data);
  } catch {
    return null;
  }
};

export const getSalesOrderByInquiry = async (inquiryRefno: string): Promise<SalesOrder | null> => {
  try {
    const flow = await requestApi(
      `${API_BASE_URL}/sales/flow/inquiry/${encodeURIComponent(inquiryRefno)}?main_id=${encodeURIComponent(String(API_MAIN_ID))}`
    );
    const salesRefno = String(flow?.sales_order?.lrefno || '');
    if (!salesRefno) return null;
    return await getSalesOrder(salesRefno);
  } catch {
    return null;
  }
};

export const updateSalesOrder = async (
  id: string,
  updates: Record<string, unknown>
): Promise<SalesOrder | null> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
    ...updates,
  };
  const data = await requestApi(`${API_BASE_URL}/sales-orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapApiOrderDetail(data);
};

export const confirmSalesOrder = async (id: string): Promise<SalesOrder | null> => {
  const existing = await getSalesOrder(id);
  if (!existing) throw new Error('Sales order not found');
  const current = String(existing.status || '').toLowerCase();
  const action = current === 'pending' ? 'submit' : 'approve';

  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
  };
  const data = await requestApi(`${API_BASE_URL}/sales-orders/${encodeURIComponent(id)}/actions/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapApiOrderDetail(data);
};

export const unpostSalesOrder = async (id: string): Promise<SalesOrder | null> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
  };
  const data = await requestApi(`${API_BASE_URL}/sales-orders/${encodeURIComponent(id)}/actions/unpost`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapApiOrderDetail(data);
};

export const recalculateSalesOrderVipDiscount = async (id: string): Promise<SalesOrder> => {
  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
  };
  const data = await requestApi(`${API_BASE_URL}/sales-orders/${encodeURIComponent(id)}/actions/recalculate-vip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return mapApiOrderDetail(data);
};

const mapConvertedOrderSlip = (payload: any): OrderSlip => {
  const doc = payload?.order_slip || {};
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const summary = payload?.summary || {};
  const id = String(doc?.order_slip_refno || '');
  return {
    id,
    slip_no: String(doc?.slip_no || ''),
    order_id: String(doc?.order_id || ''),
    contact_id: String(doc?.contact_id || ''),
    sales_date: String(doc?.sales_date || ''),
    sales_person: String(doc?.sales_person || ''),
    delivery_address: String(doc?.delivery_address || ''),
    reference_no: String(doc?.reference_no || ''),
    customer_reference: String(doc?.customer_reference || ''),
    send_by: String(doc?.send_by || ''),
    price_group: String(doc?.price_group || ''),
    credit_limit: toNumber(doc?.credit_limit, 0),
    terms: String(doc?.terms || ''),
    promise_to_pay: String(doc?.promise_to_pay || ''),
    po_number: String(doc?.po_number || ''),
    remarks: String(doc?.remarks || ''),
    discount_remarks: String(doc?.discount_remarks || ''),
    inquiry_type: '',
    urgency: '',
    urgency_date: '',
    grand_total: toNumber(summary?.grand_total, 0),
    status: OrderSlipStatus.FINALIZED,
    created_by: String(doc?.created_by || ''),
    created_at: String(doc?.created_at || ''),
    items: items.map((item: any) => ({
      id: String(item?.id || ''),
      order_slip_id: id,
      item_id: String(item?.item_refno || item?.item_id || ''),
      qty: toNumber(item?.qty, 0),
      part_no: String(item?.part_no || ''),
      item_code: String(item?.item_code || ''),
      location: String(item?.location || ''),
      description: String(item?.description || ''),
      unit_price: toNumber(item?.unit_price, 0),
      amount: toNumber(item?.amount, toNumber(item?.qty, 0) * toNumber(item?.unit_price, 0)),
      remark: String(item?.remark || ''),
    })),
    is_deleted: false,
  };
};

const mapConvertedInvoice = (payload: any): Invoice => {
  const doc = payload?.invoice || {};
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const summary = payload?.summary || {};
  const id = String(doc?.invoice_refno || '');
  return {
    id,
    invoice_no: String(doc?.invoice_no || ''),
    order_id: String(doc?.order_id || ''),
    contact_id: String(doc?.contact_id || ''),
    sales_date: String(doc?.sales_date || ''),
    sales_person: String(doc?.sales_person || ''),
    delivery_address: String(doc?.delivery_address || ''),
    reference_no: String(doc?.reference_no || ''),
    customer_reference: String(doc?.customer_reference || ''),
    send_by: String(doc?.send_by || ''),
    price_group: String(doc?.price_group || ''),
    credit_limit: toNumber(doc?.credit_limit, 0),
    terms: String(doc?.terms || ''),
    promise_to_pay: String(doc?.promise_to_pay || ''),
    po_number: String(doc?.po_number || ''),
    remarks: String(doc?.remarks || ''),
    discount_remarks: String(doc?.discount_remarks || ''),
    inquiry_type: '',
    urgency: '',
    urgency_date: '',
    grand_total: toNumber(summary?.grand_total, 0),
    status: InvoiceStatus.SENT,
    created_by: String(doc?.created_by || ''),
    created_at: String(doc?.created_at || ''),
    items: items.map((item: any) => ({
      id: String(item?.id || ''),
      invoice_id: id,
      item_id: String(item?.item_refno || item?.item_id || ''),
      qty: toNumber(item?.qty, 0),
      part_no: String(item?.part_no || ''),
      item_code: String(item?.item_code || ''),
      description: String(item?.description || ''),
      unit_price: toNumber(item?.unit_price, 0),
      amount: toNumber(item?.amount, toNumber(item?.qty, 0) * toNumber(item?.unit_price, 0)),
      vat_rate: 0,
    })),
    is_deleted: false,
  };
};

export const convertToDocument = async (orderId: string): Promise<OrderSlip | Invoice | null> => {
  const order = await getSalesOrder(orderId);
  if (!order) throw new Error('Order not found');

  const transactionType = readDocumentPolicyFromStorage();
  const suggestedType = getDocumentTypeForTransaction(transactionType);
  const documentType = suggestedType === 'orderslip' ? 'orderslip' : 'invoice';

  const payload = {
    main_id: API_MAIN_ID,
    user_id: getUserContext().userId,
  };

  const result = await requestApi(`${API_BASE_URL}/sales-orders/${encodeURIComponent(orderId)}/convert/${documentType}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const convertedType = String(result?.type || documentType).toLowerCase();
  const docPayload = result?.document || {};
  if (convertedType === 'orderslip') {
    return mapConvertedOrderSlip(docPayload);
  }
  return mapConvertedInvoice(docPayload);
};

export const readDocumentPolicyFromStorage = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(DOCUMENT_POLICY_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const DOCUMENT_POLICY_STORAGE_KEY = 'document:selectedTransactionType';

export const syncDocumentPolicyState = (transactionType?: string | null): void => {
  if (typeof window === 'undefined') return;
  try {
    if (transactionType) {
      window.sessionStorage.setItem(DOCUMENT_POLICY_STORAGE_KEY, transactionType);
    } else {
      window.sessionStorage.removeItem(DOCUMENT_POLICY_STORAGE_KEY);
    }
  } catch {
    // no-op
  }

  try {
    window.dispatchEvent(
      new CustomEvent('documentPolicy:update', {
        detail: { transactionType: transactionType || null },
      })
    );
  } catch {
    // no-op
  }
};

export const isOrderSlipAllowedForTransactionType = (transactionType?: string | null): boolean => {
  if (!transactionType) return true;
  const normalized = String(transactionType).toLowerCase();
  return !(normalized.includes('invoice') || normalized.includes('sales invoice'));
};

export const isInvoiceAllowedForTransactionType = (transactionType?: string | null): boolean => {
  if (!transactionType) return true;
  const normalized = String(transactionType).toLowerCase();
  return !(normalized.includes('order slip') || normalized === 'po');
};

export const getDocumentTypeForTransaction = (
  transactionType?: string | null
): 'orderslip' | 'invoice' | null => {
  if (!transactionType) return null;
  if (isOrderSlipAllowedForTransactionType(transactionType) && !isInvoiceAllowedForTransactionType(transactionType)) {
    return 'orderslip';
  }
  if (isInvoiceAllowedForTransactionType(transactionType) && !isOrderSlipAllowedForTransactionType(transactionType)) {
    return 'invoice';
  }
  return null;
};

export const getSalesOrdersByCustomer = async (customerId: string): Promise<SalesOrder[]> => {
  const all = await getAllSalesOrders();
  return all.filter((row) => row.contact_id === customerId);
};

export const buildCustomerLabel = (order: SalesOrder, customer?: Contact | null): string => {
  return customer?.company || order.contact_id || '';
};
