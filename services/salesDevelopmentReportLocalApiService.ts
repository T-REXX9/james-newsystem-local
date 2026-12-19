import { getLocalAuthSession } from './localAuthService';

import { parseApiError } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const getMainId = (): number => {
  const session = getLocalAuthSession();
  const mainId = Number(session?.context?.user?.main_userid || API_MAIN_ID || 1);
  return Number.isFinite(mainId) && mainId > 0 ? mainId : 1;
};

const requestApi = async (url: string): Promise<any> => {
  const session = getLocalAuthSession();
  const response = await fetch(url, { headers: session?.token ? { Authorization: `Bearer ${session.token}` } : undefined });
  if (!response.ok) throw new Error(await parseApiError(response));

  const payload = await response.json();
  if (!payload?.ok) throw new Error(payload?.error || 'API request failed');
  return payload.data;
};

const buildQuery = (
  dateFrom: string,
  dateTo: string,
  category: 'not_purchase' | 'no_stock',
  page: number,
  perPage: number
): string => {
  const q = new URLSearchParams({
    main_id: String(getMainId()),
    date_from: dateFrom,
    date_to: dateTo,
    category,
    page: String(page),
    per_page: String(perPage),
  });

  return q.toString();
};

// Case 198: the report searches and totals in the browser, so it needs every row,
// not just the first page (the API caps per_page at 300).
const PAGE_SIZE = 300;

const fetchAllPages = async (
  path: string,
  dateFrom: string,
  dateTo: string,
  category: 'not_purchase' | 'no_stock'
): Promise<any[]> => {
  const fetchPage = async (page: number) =>
    requestApi(`${API_BASE_URL}${path}?${buildQuery(dateFrom, dateTo, category, page, PAGE_SIZE)}`);

  const first = await fetchPage(1);
  const rows: any[] = Array.isArray(first?.items) ? [...first.items] : [];
  const totalPages = Math.max(1, toNumber(first?.meta?.total_pages, 1));
  if (totalPages <= 1) return rows;

  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) => fetchPage(index + 2))
  );
  rest.forEach((data) => {
    if (Array.isArray(data?.items)) rows.push(...data.items);
  });
  return rows;
};

export const getSalesDevelopmentReportDataLocal = async (
  dateFrom: string,
  dateTo: string,
  category: 'not_purchase' | 'no_stock'
): Promise<any[]> => {
  try {
    const rows = await fetchAllPages('/sales-development-report', dateFrom, dateTo, category);

    return rows.map((row: any) => ({
      id: String(row?.id || ''),
      inquiry_id: String(row?.inquiry_id || ''),
      inquiry_no: String(row?.inquiry_no || ''),
      customer_company: String(row?.customer_company || 'N/A'),
      sales_person: String(row?.sales_person || ''),
      sales_date: String(row?.sales_date || ''),
      part_no: String(row?.part_no || ''),
      item_code: String(row?.item_code || ''),
      description: String(row?.description || ''),
      qty: toNumber(row?.qty),
      unit_price: toNumber(row?.unit_price),
      amount: toNumber(row?.amount),
      remark: String(row?.remark || ''),
      no_sale_reason: String(row?.no_sale_reason || ''),
      no_sale_reason_note: String(row?.no_sale_reason_note || ''),
    }));
  } catch (err) {
    console.error('Error fetching sales development report data (local API):', err);
    return [];
  }
};

export const getSalesDevelopmentDemandSummaryLocal = async (
  dateFrom: string,
  dateTo: string,
  category: 'not_purchase' | 'no_stock'
): Promise<any[]> => {
  try {
    const rows = await fetchAllPages('/sales-development-report/summary', dateFrom, dateTo, category);

    return rows.map((row: any) => ({
      part_no: String(row?.part_no || ''),
      item_code: String(row?.item_code || ''),
      description: String(row?.description || ''),
      total_quantity: toNumber(row?.total_quantity),
      inquiry_count: toNumber(row?.inquiry_count),
      customer_count: toNumber(row?.customer_count),
      average_price: toNumber(row?.average_price),
    }));
  } catch (err) {
    console.error('Error fetching sales development demand summary (local API):', err);
    return [];
  }
};
