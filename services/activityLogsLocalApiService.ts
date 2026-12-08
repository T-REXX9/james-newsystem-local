import { getLocalAuthSession } from './localAuthService';

import { parseApiError } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

export type ActivityLogRecord = {
  lid: number;
  lmain_id: string;
  luser_id: string;
  lpage: string;
  laction: string;
  lrefno: string;
  display_refno: string;
  lreason: string;
  lold_status: string;
  lnew_status: string;
  ldatetime: string;
  userfname: string;
  userlname: string;
  deletion_audit_id: number;
  deletion_contact_id: string;
  deletion_customer_name: string;
  deletion_thread_id: string;
  deletion_message_id: string;
  deletion_record_type: string;
  deletion_actor_user_id: string;
  deletion_actor_name: string;
  deletion_actor_role: string;
  deletion_reason: string;
  deletion_original_payload: string;
  deletion_deleted_at: string;
};

export type ActivityLogUser = {
  user_id: string;
  first_name: string;
  last_name: string;
};

export type ActivityLogJobType = {
  page: string;
  module: string;
};

export type ActivityLogListResponse = {
  items: ActivityLogRecord[];
  meta: {
    page: number;
    per_page: number;
    total: number | null;
    total_pages: number | null;
    has_more: boolean;
    filters: Record<string, string>;
  };
};

const requestApi = async (url: string, init?: RequestInit): Promise<any> => {
  const session = getLocalAuthSession();
  const headers = new Headers(init?.headers);
  if (session?.token) headers.set('Authorization', `Bearer ${session.token}`);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }
  const payload = await response.json();
  if (!payload?.ok) {
    throw new Error(payload?.error || 'API request failed');
  }
  return payload.data;
};

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const getMainId = (): number => {
  const session = getLocalAuthSession();
  const mainId = Number(session?.context?.user?.main_id || API_MAIN_ID || 1);
  return Number.isFinite(mainId) && mainId > 0 ? mainId : 1;
};

const mapRecord = (row: any): ActivityLogRecord => ({
  lid: toNumber(row?.lid),
  lmain_id: String(row?.lmain_id || ''),
  luser_id: String(row?.luser_id || ''),
  lpage: String(row?.lpage || ''),
  laction: String(row?.laction || ''),
  lrefno: String(row?.lrefno || ''),
  // The API owns reference resolution. Never fall back to the internal
  // database key when talking to an older or partially updated server.
  display_refno: String(row?.display_refno ?? '-'),
  lreason: String(row?.lreason || ''),
  lold_status: String(row?.lold_status || ''),
  lnew_status: String(row?.lnew_status || ''),
  ldatetime: String(row?.ldatetime || ''),
  userfname: String(row?.userfname || ''),
  userlname: String(row?.userlname || ''),
  deletion_audit_id: toNumber(row?.deletion_audit_id),
  deletion_contact_id: String(row?.deletion_contact_id || ''),
  deletion_customer_name: String(row?.deletion_customer_name || ''),
  deletion_thread_id: String(row?.deletion_thread_id || ''),
  deletion_message_id: String(row?.deletion_message_id || ''),
  deletion_record_type: String(row?.deletion_record_type || ''),
  deletion_actor_user_id: String(row?.deletion_actor_user_id || ''),
  deletion_actor_name: String(row?.deletion_actor_name || ''),
  deletion_actor_role: String(row?.deletion_actor_role || ''),
  deletion_reason: String(row?.deletion_reason || ''),
  deletion_original_payload: String(row?.deletion_original_payload || ''),
  deletion_deleted_at: String(row?.deletion_deleted_at || ''),
});

export const activityLogsLocalApiService = {
  async list(params?: {
    search?: string;
    userId?: string;
    action?: string;
    module?: string;
    pageName?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    perPage?: number;
  }): Promise<ActivityLogListResponse> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
      page: String(params?.page || 1),
      per_page: String(params?.perPage || 100),
      include_total: '0',
    });

    if (params?.search) query.set('search', params.search);
    if (params?.userId) query.set('user_id', params.userId);
    if (params?.action) query.set('action', params.action);
    if (params?.module) query.set('module', params.module);
    if (params?.pageName) query.set('page_name', params.pageName);
    if (params?.dateFrom) query.set('date_from', params.dateFrom);
    if (params?.dateTo) query.set('date_to', params.dateTo);

    const data = await requestApi(`${API_BASE_URL}/activity-logs?${query.toString()}`);

    return {
      items: Array.isArray(data?.items) ? data.items.map(mapRecord) : [],
      meta: {
        page: toNumber(data?.meta?.page, 1),
        per_page: toNumber(data?.meta?.per_page, 100),
        total: data?.meta?.total === null || data?.meta?.total === undefined ? null : toNumber(data?.meta?.total, 0),
        total_pages: data?.meta?.total_pages === null || data?.meta?.total_pages === undefined ? null : toNumber(data?.meta?.total_pages, 1),
        has_more: Boolean(data?.meta?.has_more),
        filters: (data?.meta?.filters || {}) as Record<string, string>,
      },
    };
  },

  async users(): Promise<ActivityLogUser[]> {
    const data = await requestApi(`${API_BASE_URL}/activity-logs/users?main_id=${encodeURIComponent(String(getMainId()))}`);
    const rows = Array.isArray(data?.items) ? data.items : [];
    return rows.map((row: any) => ({
      user_id: String(row?.user_id || ''),
      first_name: String(row?.first_name || ''),
      last_name: String(row?.last_name || ''),
    })).filter((row: ActivityLogUser) => row.user_id !== '');
  },

  async modules(): Promise<string[]> {
    const data = await requestApi(`${API_BASE_URL}/activity-logs/modules?main_id=${encodeURIComponent(String(getMainId()))}`);
    return Array.isArray(data?.items) ? data.items.map((module: unknown) => String(module || '')).filter(Boolean) : [];
  },

  async filterOptions(): Promise<{ modules: string[]; jobTypes: ActivityLogJobType[] }> {
    const data = await requestApi(`${API_BASE_URL}/activity-logs/modules?main_id=${encodeURIComponent(String(getMainId()))}`);
    const modules = Array.isArray(data?.items) ? data.items.map((module: unknown) => String(module || '')).filter(Boolean) : [];
    const jobTypes = Array.isArray(data?.pages)
      ? data.pages
        .map((row: any): ActivityLogJobType => ({ page: String(row?.page || ''), module: String(row?.module || '') }))
        .filter((row: ActivityLogJobType) => row.page !== '')
      : [];
    return { modules, jobTypes };
  },

  async deletionDetail(auditId: number): Promise<ActivityLogRecord> {
    const data = await requestApi(`${API_BASE_URL}/activity-logs/deletions/${encodeURIComponent(String(auditId))}?main_id=${encodeURIComponent(String(getMainId()))}`);
    return mapRecord(data);
  },
};
