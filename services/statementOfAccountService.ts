import { getLocalAuthSession } from './localAuthService';

import { parseApiError } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

export type SoaDateType = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
export type SoaReportType = 'detailed' | 'summary';

export type SoaCustomer = {
  sessionId: string;
  customerCode: string;
  company: string;
};

export type SoaDetailedRow = {
  id: number;
  terms: string;
  date: string | null;
  datetime: string;
  created_at: string;
  reference: string;
  amount: number;
  amount_paid: number;
  balance: number;
  remarks: string;
};

export type SoaSummaryRow = {
  year: number;
  month: number;
  month_name: string;
  total_debit: number;
  total_credit: number;
  balance: number;
};

export type SoaYearlyRow = {
  id: number;
  date: string | null;
  posted_date: string | null;
  description: string;
  reference: string;
  charge: number;
  credit: number;
  balance: number;
};

export type SoaYearlyResponse = {
  customer: { session_id: string; customer_code: string; company: string };
  year: number;
  period_from: string;
  period_to: string;
  statement_date: string;
  rows: SoaYearlyRow[];
  totals: {
    previous_balance: number;
    charges: number;
    payments: number;
    discounts: number;
    other_credits: number;
    credits: number;
    year_balance: number;
    outstanding: number;
    row_count: number;
  };
};

export type SoaYearTotals = {
  charges: number;
  payments: number;
  discounts: number;
  other_credits: number;
};

export type SoaYearSummaryRow = SoaYearTotals & {
  year: number;
  previous_balance: number;
  year_balance: number;
  outstanding: number;
};

export type SoaYearlySummaryResponse = {
  customer: { session_id: string; customer_code: string; company: string };
  statement_date: string;
  rows: SoaYearSummaryRow[];
  totals: SoaYearTotals & { outstanding: number; row_count: number };
};

export type SoaYearDetailEntry = {
  id: number;
  date: string | null;
  description: string;
  reference: string;
  order_ref: string;
  amount: number;
};

export type SoaYearDetailPayment = {
  id: number;
  posted_date: string | null;
  dcr: string;
  check_detail: string;
  check_date: string | null;
  amount: number;
};

export type SoaYearDetailResponse = {
  customer: { session_id: string; customer_code: string; company: string };
  year: number;
  statement_date: string;
  sales: SoaYearDetailEntry[];
  payments: SoaYearDetailPayment[];
  discounts: SoaYearDetailEntry[];
  returns: SoaYearDetailEntry[];
  other_credits: SoaYearDetailEntry[];
  totals: { sales: number; payments: number; discounts: number; returns: number; other_credits: number; balance: number };
};

export type SoaResponse = {
  customer: {
    session_id: string;
    customer_code: string;
    company: string;
    terms: string;
    credit_limit: number;
  };
  report_type: SoaReportType;
  date_type: SoaDateType;
  date_from: string | null;
  date_to: string | null;
  rows: SoaDetailedRow[];
  summary_rows: SoaSummaryRow[];
  totals: {
    amount: number;
    amount_paid: number;
    balance: number;
    row_count: number;
  };
};

const getMainId = (): number => {
  const session = getLocalAuthSession();
  const mainId = Number(session?.context?.user?.main_id || API_MAIN_ID || 1);
  return Number.isFinite(mainId) && mainId > 0 ? mainId : 1;
};

const getUserType = (): string => {
  const session = getLocalAuthSession();
  const raw = String(session?.context?.user_type || '').trim();
  return raw !== '' ? raw : '2';
};

const requestApi = async (url: string, init?: RequestInit): Promise<any> => {
  const headers = new Headers(init?.headers);
  const token = getLocalAuthSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (!response.ok) throw new Error(await parseApiError(response));
  const payload = await response.json();
  if (!payload?.ok) throw new Error(payload?.error || 'API request failed');
  return payload.data;
};

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export const statementOfAccountService = {
  async getCustomers(search = ''): Promise<SoaCustomer[]> {
    const query = new URLSearchParams({
      main_id: String(getMainId()),
      user_type: getUserType(),
      search: search.trim(),
      limit: search.trim() === '' ? '0' : '60',
    });

    const data = await requestApi(`${API_BASE_URL}/statements/customers?${query.toString()}`);
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .map((row: any) => ({
        sessionId: String(row?.session_id || ''),
        customerCode: String(row?.customer_code || ''),
        company: String(row?.company || ''),
      }))
      .filter((row: SoaCustomer) => row.sessionId !== '')
      .sort((a, b) => a.company.localeCompare(b.company));
  },

  async getStatement(params: {
    customerId: string;
    reportType: SoaReportType;
    dateType: SoaDateType;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<SoaResponse> {
    const query = new URLSearchParams({
      customer_id: params.customerId,
      report_type: params.reportType,
      date_type: params.dateType,
    });

    if (params.dateFrom) query.set('date_from', params.dateFrom);
    if (params.dateTo) query.set('date_to', params.dateTo);

    const data = await requestApi(`${API_BASE_URL}/statements/of-account?${query.toString()}`);

    return {
      customer: {
        session_id: String(data?.customer?.session_id || ''),
        customer_code: String(data?.customer?.customer_code || ''),
        company: String(data?.customer?.company || ''),
        terms: String(data?.customer?.terms || ''),
        credit_limit: toNumber(data?.customer?.credit_limit),
      },
      report_type: data?.report_type === 'summary' ? 'summary' : 'detailed',
      date_type: (data?.date_type || 'all') as SoaDateType,
      date_from: data?.date_from || null,
      date_to: data?.date_to || null,
      rows: (Array.isArray(data?.rows) ? data.rows : []).map((row: any) => ({
        id: toNumber(row?.id),
        terms: String(row?.terms || ''),
        date: row?.date || null,
        datetime: String(row?.datetime || ''),
        created_at: String(row?.created_at || ''),
        reference: String(row?.reference || ''),
        amount: toNumber(row?.amount),
        amount_paid: toNumber(row?.amount_paid),
        balance: toNumber(row?.balance),
        remarks: String(row?.remarks || ''),
      })),
      summary_rows: (Array.isArray(data?.summary_rows) ? data.summary_rows : []).map((row: any) => ({
        year: toNumber(row?.year),
        month: toNumber(row?.month),
        month_name: String(row?.month_name || ''),
        total_debit: toNumber(row?.total_debit),
        total_credit: toNumber(row?.total_credit),
        balance: toNumber(row?.balance),
      })),
      totals: {
        amount: toNumber(data?.totals?.amount),
        amount_paid: toNumber(data?.totals?.amount_paid),
        balance: toNumber(data?.totals?.balance),
        row_count: toNumber(data?.totals?.row_count),
      },
    };
  },

  async getYearlyStatement(params: { customerId: string; year: number }): Promise<SoaYearlyResponse> {
    const query = new URLSearchParams({
      customer_id: params.customerId,
      report_type: 'yearly',
      year: String(params.year),
    });
    const data = await requestApi(`${API_BASE_URL}/statements/of-account?${query.toString()}`);
    const totals = data?.totals || {};

    return {
      customer: {
        session_id: String(data?.customer?.session_id || ''),
        customer_code: String(data?.customer?.customer_code || ''),
        company: String(data?.customer?.company || ''),
      },
      year: toNumber(data?.year, params.year),
      period_from: String(data?.period_from || ''),
      period_to: String(data?.period_to || ''),
      statement_date: String(data?.statement_date || ''),
      rows: (Array.isArray(data?.rows) ? data.rows : []).map((row: any) => ({
        id: toNumber(row?.id),
        date: row?.date || null,
        posted_date: row?.posted_date || null,
        description: String(row?.description || ''),
        reference: String(row?.reference || ''),
        charge: toNumber(row?.charge),
        credit: toNumber(row?.credit),
        balance: toNumber(row?.balance),
      })),
      totals: {
        previous_balance: toNumber(totals.previous_balance),
        charges: toNumber(totals.charges),
        payments: toNumber(totals.payments),
        discounts: toNumber(totals.discounts),
        other_credits: toNumber(totals.other_credits),
        credits: toNumber(totals.credits),
        year_balance: toNumber(totals.year_balance),
        outstanding: toNumber(totals.outstanding),
        row_count: toNumber(totals.row_count),
      },
    };
  },

  async getYearlySummary(params: { customerId: string }): Promise<SoaYearlySummaryResponse> {
    const query = new URLSearchParams({ customer_id: params.customerId, report_type: 'yearly_summary' });
    const data = await requestApi(`${API_BASE_URL}/statements/of-account?${query.toString()}`);
    const totals = data?.totals || {};

    return {
      customer: {
        session_id: String(data?.customer?.session_id || ''),
        customer_code: String(data?.customer?.customer_code || ''),
        company: String(data?.customer?.company || ''),
      },
      statement_date: String(data?.statement_date || ''),
      rows: (Array.isArray(data?.rows) ? data.rows : []).map((row: any) => ({
        year: toNumber(row?.year),
        previous_balance: toNumber(row?.previous_balance),
        charges: toNumber(row?.charges),
        payments: toNumber(row?.payments),
        discounts: toNumber(row?.discounts),
        other_credits: toNumber(row?.other_credits),
        year_balance: toNumber(row?.year_balance),
        outstanding: toNumber(row?.outstanding),
      })),
      totals: {
        charges: toNumber(totals.charges),
        payments: toNumber(totals.payments),
        discounts: toNumber(totals.discounts),
        other_credits: toNumber(totals.other_credits),
        outstanding: toNumber(totals.outstanding),
        row_count: toNumber(totals.row_count),
      },
    };
  },

  async getYearDetail(params: { customerId: string; year: number }): Promise<SoaYearDetailResponse> {
    const query = new URLSearchParams({
      customer_id: params.customerId,
      report_type: 'year_detail',
      year: String(params.year),
    });
    const data = await requestApi(`${API_BASE_URL}/statements/of-account?${query.toString()}`);
    const totals = data?.totals || {};
    const mapEntries = (rows: unknown): SoaYearDetailEntry[] =>
      (Array.isArray(rows) ? rows : []).map((row: any) => ({
        id: toNumber(row?.id),
        date: row?.date || null,
        description: String(row?.description || ''),
        reference: String(row?.reference || ''),
        order_ref: String(row?.order_ref || ''),
        amount: toNumber(row?.amount),
      }));

    return {
      customer: {
        session_id: String(data?.customer?.session_id || ''),
        customer_code: String(data?.customer?.customer_code || ''),
        company: String(data?.customer?.company || ''),
      },
      year: toNumber(data?.year, params.year),
      statement_date: String(data?.statement_date || ''),
      sales: mapEntries(data?.sales),
      payments: (Array.isArray(data?.payments) ? data.payments : []).map((row: any) => ({
        id: toNumber(row?.id),
        posted_date: row?.posted_date || null,
        dcr: String(row?.dcr || ''),
        check_detail: String(row?.check_detail || ''),
        check_date: row?.check_date || null,
        amount: toNumber(row?.amount),
      })),
      discounts: mapEntries(data?.discounts),
      returns: mapEntries(data?.returns),
      other_credits: mapEntries(data?.other_credits),
      totals: {
        sales: toNumber(totals.sales),
        payments: toNumber(totals.payments),
        discounts: toNumber(totals.discounts),
        returns: toNumber(totals.returns),
        other_credits: toNumber(totals.other_credits),
        balance: toNumber(totals.balance),
      },
    };
  },
};
