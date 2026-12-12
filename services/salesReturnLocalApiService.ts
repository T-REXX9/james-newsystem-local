import { getLocalAuthSession } from './localAuthService';

import { parseApiError } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

export interface SalesReturnRecord {
  lrefno: string;
  lcredit_no: string;
  linvoice_no: string;
  linvoice_refno: string;
  ldate: string;
  ldaterec: string;
  lmy_refno: string;
  lsales_address: string;
  created_at: string;
  lstatus: string;
  ltype: string;
  customer_name: string;
  customer_id: string;
  sales_person: string;
  tracking_no: string;
  ship_via: string;
  lremark: string;
  salesman: string;
  lnote: string;
  lcomplaintnote: string;
  ltransaction_refno: string;
  ldiscount_amt: number;
  ltax_type: string;
  internal_remarks: string;
  total_qty: number;
  total_amount: number;
  incident_report_id: string;
  incident_report_number: string;
  /** Case 189: the linked incident report's decision (pending / approved / rejected). */
  incident_approval_status: string;
  incident_disposition: string;
  incident_decision_note: string;
  /** Case 190: Remark / Comment / Customer Complaint can still be corrected today. */
  remarks_editable: boolean;
}

/** Case 189: an incident report the customer can still use for a sales return. */
export interface SalesReturnIncidentReport {
  id: string;
  contact_id: string;
  customer_name: string;
  reported_by: string;
  /** Approver's action: return_to_stock, return_to_factory, or '' while awaiting approval. */
  return_disposition: string;
  ir_number: string;
  report_date: string;
  issue_type: string;
  description: string;
  approval_status: string;
  part_no: string;
  item_code: string;
  item_description: string;
  transaction_numbers: string[];
  /** Orders the incident report was filed against, with their dates. */
  orders: Array<{ number: string; date: string }>;
}

export interface SalesReturnItem {
  id: number;
  created_at: string;
  item_code: string;
  part_no: string;
  brand: string;
  location: string;
  description: string;
  qty: number;
  original_qty: number;
  unit_price: number;
  amount: number;
  remark: string;
}

interface SalesReturnListResponse {
  items: SalesReturnRecord[];
  meta: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

export interface SourceItem {
  source_item_id: number;
  is_catalog_item?: boolean;
  linv_refno: string;
  location?: string;
  remark?: string;
  item_code: string;
  part_no: string;
  brand: string;
  description: string;
  unit_price: number;
  original_qty: number;
  remaining_qty: number;
  unit: string;
  discount: number;
}

export interface SalesReturnSourceDocument {
  id: string;
  doc_no: string;
  type: 'Invoice' | 'OR';
  contact_id: string;
  customer_name: string;
  sales_person: string;
  sales_date: string;
  status: string;
  grand_total: number;
  item_count: number;
}

interface SalesReturnListParams {
  search?: string;
  status?: string;
  month?: string;
  year?: string;
  page?: number;
  perPage?: number;
}

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const getMainId = (): number => {
  const session = getLocalAuthSession();
  const mainId = Number(session?.context?.user?.main_userid || API_MAIN_ID || 1);
  return Number.isFinite(mainId) && mainId > 0 ? mainId : 1;
};

const requestApi = async <T>(url: string): Promise<T> => {
  const token = getLocalAuthSession()?.token;
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) throw new Error(await parseApiError(response));

  const payload = await response.json();
  if (!payload?.ok) throw new Error(payload?.error || 'API request failed');
  return payload.data as T;
};

const mutateApi = async <T>(url: string, method: string, body?: Record<string, unknown>): Promise<T> => {
  const token = getLocalAuthSession()?.token;
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(await parseApiError(response));

  const payload = await response.json();
  if (!payload?.ok) throw new Error(payload?.error || 'API request failed');
  return payload.data as T;
};

export const mapSalesReturnRecord = (row: any): SalesReturnRecord => ({
  lrefno: String(row?.lrefno || ''),
  lcredit_no: String(row?.lcredit_no || ''),
  linvoice_no: String(row?.linvoice_no || ''),
  linvoice_refno: String(row?.linvoice_refno || ''),
  ldate: String(row?.ldate || ''),
  ldaterec: String(row?.ldaterec || ''),
  lmy_refno: String(row?.lmy_refno || ''),
  lsales_address: String(row?.lsales_address || ''),
  created_at: String(row?.created_at || ''),
  lstatus: String(row?.lstatus || 'Pending'),
  ltype: String(row?.ltype || ''),
  customer_name: String(row?.customer_name || 'Unknown Customer'),
  customer_id: String(row?.lcustomer || row?.customer_id || ''),
  sales_person: String(row?.sales_person || ''),
  tracking_no: String(row?.tracking_no || ''),
  ship_via: String(row?.ship_via || ''),
  lremark: String(row?.lremark || ''),
  salesman: String(row?.salesman || ''),
  lnote: String(row?.lnote || ''),
  lcomplaintnote: String(row?.lcomplaintnote || ''),
  ltransaction_refno: String(row?.ltransaction_refno || ''),
  ldiscount_amt: toNumber(row?.ldiscount_amt),
  ltax_type: String(row?.ltax_type || 'Exclusive'),
  internal_remarks: String(row?.internal_remarks || ''),
  total_qty: toNumber(row?.total_qty),
  total_amount: toNumber(row?.total_amount),
  incident_report_id: String(row?.incident_report_id || ''),
  incident_report_number: String(row?.incident_report_number || ''),
  incident_approval_status: String(row?.incident_approval_status || ''),
  incident_disposition: String(row?.incident_disposition || ''),
  incident_decision_note: String(row?.incident_decision_note || ''),
  remarks_editable: row?.remarks_editable === true,
});

const mapIncidentReport = (row: any): SalesReturnIncidentReport => ({
  id: String(row?.id || ''),
  contact_id: String(row?.contact_id || ''),
  customer_name: String(row?.customer_name || ''),
  reported_by: String(row?.reported_by || ''),
  return_disposition: String(row?.return_disposition || ''),
  ir_number: String(row?.ir_number || ''),
  report_date: String(row?.report_date || ''),
  issue_type: String(row?.issue_type || ''),
  description: String(row?.description || ''),
  approval_status: String(row?.approval_status || 'pending'),
  part_no: String(row?.part_no || ''),
  item_code: String(row?.item_code || ''),
  item_description: String(row?.item_description || ''),
  transaction_numbers: Array.isArray(row?.transaction_numbers) ? row.transaction_numbers.map(String) : [],
  orders: Array.isArray(row?.orders)
    ? row.orders.map((order: any) => ({ number: String(order?.number || ''), date: String(order?.date || '') }))
    : [],
});

const mapItem = (row: any): SalesReturnItem => ({
  id: toNumber(row?.id),
  created_at: String(row?.created_at || ''),
  item_code: String(row?.item_code || ''),
  part_no: String(row?.part_no || ''),
  brand: String(row?.brand || ''),
  location: String(row?.location || ''),
  description: String(row?.description || ''),
  qty: toNumber(row?.qty),
  original_qty: toNumber(row?.original_qty, toNumber(row?.qty)),
  unit_price: toNumber(row?.unit_price),
  amount: toNumber(row?.amount),
  remark: String(row?.remark || ''),
});

const mapSourceDocument = (row: any): SalesReturnSourceDocument => ({
  id: String(row?.id || ''),
  doc_no: String(row?.doc_no || ''),
  type: String(row?.type || '').toUpperCase() === 'OR' ? 'OR' : 'Invoice',
  contact_id: String(row?.contact_id || ''),
  customer_name: String(row?.customer_name || ''),
  sales_person: String(row?.sales_person || ''),
  sales_date: String(row?.sales_date || ''),
  status: String(row?.status || ''),
  grand_total: toNumber(row?.grand_total),
  item_count: toNumber(row?.item_count),
});

export const salesReturnService = {
  async sourceDocuments(search = '', limit = 50): Promise<SalesReturnSourceDocument[]> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
      limit: String(Math.max(1, Math.min(100, limit))),
    });
    if (search.trim()) query.set('search', search.trim());

    const data = await requestApi<any>(
      `${API_BASE_URL}/sales-returns/source-documents?${query.toString()}`
    );
    return Array.isArray(data?.items) ? data.items.map(mapSourceDocument) : [];
  },

  async incidentReports(customerId: string, refno = ''): Promise<SalesReturnIncidentReport[]> {
    if (!customerId.trim()) return [];
    const query = new URLSearchParams({
      main_id: String(getMainId()),
      customer_id: customerId.trim(),
    });
    if (refno.trim()) query.set('refno', refno.trim());

    const data = await requestApi<any>(`${API_BASE_URL}/sales-returns/incident-reports?${query.toString()}`);
    return Array.isArray(data) ? data.map(mapIncidentReport) : [];
  },

  /** Case 189: every customer's incident reports still waiting for a sales return. */
  async pendingIncidentReports(limit = 300): Promise<SalesReturnIncidentReport[]> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
      scope: 'all',
      limit: String(limit),
    });
    const data = await requestApi<any>(`${API_BASE_URL}/sales-returns/incident-reports?${query.toString()}`);
    return Array.isArray(data) ? data.map(mapIncidentReport) : [];
  },

  async list(params: SalesReturnListParams = {}): Promise<SalesReturnListResponse> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
      page: String(params.page ?? 1),
      per_page: String(params.perPage ?? 50),
    });

    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    if (params.status && params.status.trim()) query.set('status', params.status.trim());
    if (params.month && params.month.trim()) query.set('month', params.month.trim());
    if (params.year && params.year.trim()) query.set('year', params.year.trim());

    const data = await requestApi<any>(`${API_BASE_URL}/sales-returns?${query.toString()}`);
    return {
      items: Array.isArray(data?.items) ? data.items.map(mapSalesReturnRecord) : [],
      meta: {
        page: toNumber(data?.meta?.page, 1),
        per_page: toNumber(data?.meta?.per_page, 50),
        total: toNumber(data?.meta?.total, 0),
        total_pages: toNumber(data?.meta?.total_pages, 1),
      },
    };
  },

  async show(refno: string): Promise<SalesReturnRecord> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
    });
    const data = await requestApi<any>(`${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}?${query.toString()}`);
    return mapSalesReturnRecord(data);
  },

  async items(refno: string): Promise<SalesReturnItem[]> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
    });
    const data = await requestApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}/items?${query.toString()}`
    );
    const rows = Array.isArray(data?.items) ? data.items : [];
    return rows.map(mapItem);
  },

  async create(payload: Record<string, unknown>): Promise<SalesReturnRecord> {
    const session = getLocalAuthSession();
    const userId = Number(session?.context?.user?.id || 0);
    const data = await mutateApi<any>(`${API_BASE_URL}/sales-returns`, 'POST', {
      ...payload,
      main_id: getMainId(),
      user_id: userId,
    });
    return mapSalesReturnRecord(data);
  },

  async update(refno: string, payload: Record<string, unknown>): Promise<SalesReturnRecord> {
    const data = await mutateApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}`,
      'PATCH',
      { ...payload, main_id: getMainId() }
    );
    return mapSalesReturnRecord(data);
  },

  /** Case 190: same-day correction of the message fields, even after posting. */
  async updateMessage(
    refno: string,
    payload: { remark: string; note: string; complaint_note: string }
  ): Promise<SalesReturnRecord> {
    const data = await mutateApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}/message`,
      'PATCH',
      { ...payload, main_id: getMainId() }
    );
    return mapSalesReturnRecord(data);
  },

  async sourceItems(refno: string): Promise<SourceItem[]> {
    const query = new URLSearchParams({ main_id: String(getMainId()) });
    const data = await requestApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}/source-items?${query.toString()}`
    );
    return Array.isArray(data?.items) ? data.items : [];
  },

  async addItem(refno: string, payload: Record<string, unknown>): Promise<any> {
    const session = getLocalAuthSession();
    const userId = Number(session?.context?.user?.id || 0);
    return mutateApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}/items`,
      'POST',
      { ...payload, main_id: getMainId(), user_id: userId }
    );
  },

  async deleteItem(itemId: number): Promise<void> {
    const query = new URLSearchParams({ main_id: String(getMainId()) });
    await mutateApi<any>(
      `${API_BASE_URL}/sales-return-items/${itemId}?${query.toString()}`,
      'DELETE'
    );
  },

  async delete(refno: string): Promise<void> {
    const query = new URLSearchParams({ main_id: String(getMainId()) });
    await mutateApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}?${query.toString()}`,
      'DELETE'
    );
  },

  async post(refno: string): Promise<SalesReturnRecord> {
    const session = getLocalAuthSession();
    const userId = Number(session?.context?.user?.id || 0);
    const data = await mutateApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}/actions/post`,
      'POST',
      { main_id: getMainId(), user_id: userId }
    );
    return mapSalesReturnRecord(data);
  },

  async unpost(refno: string): Promise<SalesReturnRecord> {
    const session = getLocalAuthSession();
    const userId = Number(session?.context?.user?.id || 0);
    const data = await mutateApi<any>(
      `${API_BASE_URL}/sales-returns/${encodeURIComponent(refno)}/actions/unpost`,
      'POST',
      { main_id: getMainId(), user_id: userId }
    );
    return mapSalesReturnRecord(data);
  },
};
