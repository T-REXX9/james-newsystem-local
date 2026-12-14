import type { Product } from '../types';
import { normalizePriceCode } from '../constants/pricingGroups';
import { getLocalAuthSession } from './localAuthService';

import { parseApiErrorMessage } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

const fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const headers = new Headers(init?.headers);
  const token = getLocalAuthSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return globalThis.fetch(input, { ...init, headers });
};

const toNumber = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toProductStatus = (value: unknown): Product['status'] => {
  const text = String(value ?? '').toLowerCase();
  if (text === 'inactive') return 'Inactive';
  if (text === 'discontinued') return 'Discontinued';
  return 'Active';
};

const toSalesByYear = (value: unknown): Record<string, number> => {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([year, qty]) => [String(year), toNumber(qty)])
      .filter(([year]) => year.trim() !== '')
      .sort(([a], [b]) => Number(b) - Number(a))
  );
};

const normalizeApiProduct = (raw: any): Product => ({
  id: String(raw?.id ?? ''),
  part_no: String(raw?.part_no ?? ''),
  oem_no: String(raw?.oem_no ?? ''),
  brand: String(raw?.brand ?? ''),
  barcode: String(raw?.barcode ?? ''),
  no_of_pieces_per_box: toNumber(raw?.no_of_pieces_per_box),
  item_code: String(raw?.item_code ?? ''),
  description: String(raw?.description ?? ''),
  packing: String(raw?.packing ?? ''),
  specifications: String(raw?.specifications ?? ''),
  size: String(raw?.size ?? ''),
  reorder_quantity: toNumber(raw?.reorder_quantity),
  status: toProductStatus(raw?.status),
  category: String(raw?.category ?? ''),
  descriptive_inquiry: String(raw?.descriptive_inquiry ?? ''),
  no_of_holes: String(raw?.no_of_holes ?? ''),
  replenish_quantity: toNumber(raw?.replenish_quantity),
  original_pn_no: String(raw?.original_pn_no ?? ''),
  application: String(raw?.application ?? ''),
  location: String(raw?.location ?? raw?.warehouse_location ?? raw?.storage_location ?? ''),
  no_of_cylinder: String(raw?.no_of_cylinder ?? ''),
  cost: toNumber(raw?.cost),
  price_aa: toNumber(raw?.price_aa),
  price_bb: toNumber(raw?.price_bb),
  price_cc: toNumber(raw?.price_cc),
  price_dd: toNumber(raw?.price_dd),
  price_vip1: toNumber(raw?.price_vip1),
  price_vip2: toNumber(raw?.price_vip2),
  price_vip3: toNumber(raw?.price_vip3),
  price_vip1_old: raw?.price_vip1_old === null || raw?.price_vip1_old === undefined
    ? null
    : toNumber(raw.price_vip1_old),
  price_vip2_old: raw?.price_vip2_old === null || raw?.price_vip2_old === undefined
    ? null
    : toNumber(raw.price_vip2_old),
  price_vip3_old: raw?.price_vip3_old === null || raw?.price_vip3_old === undefined
    ? null
    : toNumber(raw.price_vip3_old),
  price_baa: toNumber(raw?.price_baa),
  price_bbb: toNumber(raw?.price_bbb),
  price_bcc: toNumber(raw?.price_bcc),
  price_bdd: toNumber(raw?.price_bdd),
  stock_wh1: toNumber(raw?.stock_wh1),
  stock_wh2: toNumber(raw?.stock_wh2),
  stock_wh3: toNumber(raw?.stock_wh3),
  stock_wh4: toNumber(raw?.stock_wh4),
  stock_wh5: toNumber(raw?.stock_wh5),
  stock_wh6: toNumber(raw?.stock_wh6),
  total_stock: raw?.total_stock === undefined || raw?.total_stock === null
    ? undefined
    : toNumber(raw.total_stock),
  sales_by_year: toSalesByYear(raw?.sales_by_year),
  supplier_costs: Array.isArray(raw?.supplier_costs)
    ? raw.supplier_costs.map((row: any) => ({
        supplier_id: String(row?.supplier_id ?? ''),
        supplier_code: String(row?.supplier_code ?? ''),
        supplier_name: String(row?.supplier_name ?? ''),
        cost: toNumber(row?.cost),
        rank: toNumber(row?.rank),
        status: String(row?.status ?? ''),
        is_blacklisted: Boolean(row?.is_blacklisted),
        cost_updated_at: String(row?.cost_updated_at ?? ''),
      }))
    : [],
  last_receive_quantity: toNumber(raw?.last_receive_quantity),
  last_receive_date: String(raw?.last_receive_date ?? ''),
  last_receive_reference: String(raw?.last_receive_reference ?? ''),
  last_receive_reference_id: String(raw?.last_receive_reference_id ?? ''),
  last_receive_created_at: String(raw?.last_receive_created_at ?? ''),
  last_receive_created_at_source: String(raw?.last_receive_created_at_source ?? ''),
  last_receive_is_backdated: raw?.last_receive_is_backdated === null || raw?.last_receive_is_backdated === undefined
    ? null
    : toNumber(raw.last_receive_is_backdated),
  last_receive_status: String(raw?.last_receive_status ?? ''),
  incident_report_count: toNumber(raw?.incident_report_count),
  factory_defect_count: toNumber(raw?.factory_defect_count),
  return_report_count: toNumber(raw?.return_report_count),
  last_price_update: String(raw?.last_price_update ?? ''),
  transaction_count: toNumber(raw?.transaction_count),
  recordImage: String(raw?.record_image ?? ''),
  recordImagePosition: String(raw?.record_image_position ?? '50,50'),
  is_deleted: toNumber(raw?.is_deleted) === 1,
});

const getLocalProductContext = () => {
  const session = getLocalAuthSession();
  const userId = Number(session?.context?.user?.id || 1);
  const mainId = Number(
    session?.context?.user?.main_id
    || session?.context?.user?.main_userid
    || API_MAIN_ID
    || 1
  );
  return {
    mainId: Number.isFinite(mainId) && mainId > 0 ? mainId : 1,
    userId: Number.isFinite(userId) && userId > 0 ? userId : 1,
  };
};

const compactObject = (payload: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));

const toProductWritePayload = (payload: Record<string, unknown>) => {
  const { recordImage, recordImagePosition, ...legacyFields } = payload;
  return compactObject({
    ...legacyFields,
    ...(recordImage !== undefined ? { record_image: recordImage } : {}),
    ...(recordImagePosition !== undefined ? { record_image_position: recordImagePosition } : {}),
  });
};

export type ProductListStatus = 'all' | 'active' | 'inactive';

export interface FetchProductsPageParams {
  search?: string;
  partNo?: string;
  itemCode?: string;
  description?: string;
  application?: string;
  originalPn?: string;
  category?: string;
  oemNo?: string;
  descriptiveInquiry?: string;
  brand?: string;
  size?: string;
  holes?: string;
  cylinder?: string;
  barcode?: string;
  status?: ProductListStatus;
  reorderOnly?: boolean;
  page?: number;
  perPage?: number;
}

export interface FetchProductsPageResult {
  items: Product[];
  meta: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
    warehouse_labels?: {
      wh1: string;
      wh2: string;
      wh3: string;
      wh4: string;
      wh5: string;
      wh6: string;
    };
  };
}

export interface ProductCodePrefix {
  id: number;
  name: string;
  nextItemCode: string;
}

export interface ProductPriceGroup {
  name: string;
  type: string;
}

export const fetchProductCreateOptions = async (): Promise<{ codePrefixes: ProductCodePrefix[]; priceGroups: ProductPriceGroup[] }> => {
  const { mainId } = getLocalProductContext();
  const params = new URLSearchParams({ main_id: String(mainId) });
  const response = await fetch(`${API_BASE_URL}/products/create-options?${params.toString()}`);
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  const data = payload?.data ?? {};
  const codePrefixes = Array.isArray(data.code_prefixes) ? data.code_prefixes : [];
  const priceGroups = Array.isArray(data.price_groups) ? data.price_groups : [];
  return {
    codePrefixes: codePrefixes.map((row: any) => ({
      id: Number(row.id),
      name: String(row.name ?? ''),
      nextItemCode: String(row.next_item_code ?? ''),
    })),
    priceGroups: priceGroups.map((row: any) => ({ name: String(row.name ?? ''), type: String(row.type ?? 'Regular') })),
  };
};

export const fetchProducts = async (
  status: ProductListStatus = 'all',
): Promise<Product[]> => {
  const { mainId } = getLocalProductContext();
  const perPage = 500;
  let page = 1;
  let totalPages = 1;
  const merged: Product[] = [];

  while (page <= totalPages) {
    const query = new URLSearchParams({
      main_id: String(mainId),
      page: String(page),
      per_page: String(perPage),
      status,
    });

    const response = await fetch(`${API_BASE_URL}/products?${query.toString()}`);
    if (!response.ok) throw new Error(await parseApiErrorMessage(response));

    const payload = await response.json();
    const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
    merged.push(...rows.map(normalizeApiProduct));
    totalPages = Number(payload?.data?.meta?.total_pages || 1);
    page += 1;
  }

  return merged;
};

export const fetchProductsPage = async (params: FetchProductsPageParams = {}): Promise<FetchProductsPageResult> => {
  const { mainId } = getLocalProductContext();
  const {
    search = '',
    partNo = '',
    itemCode = '',
    description = '',
    application = '',
    originalPn = '',
    category = '',
    oemNo = '',
    descriptiveInquiry = '',
    brand = '',
    size = '',
    holes = '',
    cylinder = '',
    barcode = '',
    status = 'all',
    reorderOnly = false,
    page = 1,
    perPage = 100,
  } = params;

  const query = new URLSearchParams({
    main_id: String(mainId),
    search,
    part_no: partNo,
    item_code: itemCode,
    description,
    application,
    original_pn: originalPn,
    category,
    oem_no: oemNo,
    descriptive_inquiry: descriptiveInquiry,
    brand,
    size,
    holes,
    cylinder,
    barcode,
    status,
    page: String(Math.max(1, page)),
    per_page: String(Math.min(500, Math.max(1, perPage))),
  });
  if (reorderOnly) query.set('reorder_only', '1');

  const response = await fetch(`${API_BASE_URL}/products?${query.toString()}`);
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));

  const payload = await response.json();
  const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  const meta = payload?.data?.meta || {};

  return {
    items: rows.map(normalizeApiProduct),
    meta: {
      page: Number(meta.page || page),
      per_page: Number(meta.per_page || perPage),
      total: Number(meta.total || 0),
      total_pages: Number(meta.total_pages || 1),
      warehouse_labels: meta.warehouse_labels || undefined,
    },
  };
};

export const searchProducts = async (
  query: string,
  status: ProductListStatus = 'active',
  options: { reorderOnly?: boolean } = {},
): Promise<Product[]> => {
  const page = await fetchProductsPage({
    search: query,
    status,
    reorderOnly: options.reorderOnly,
    page: 1,
    perPage: 50,
  });
  return page.items;
};

export const searchSalesInquiryProducts = async (
  query: string,
  filters: { part_no?: string; item_code?: string; description?: string; application?: string; original_pn?: string } = {},
): Promise<Product[]> => {
  const { mainId } = getLocalProductContext();
  const params = new URLSearchParams({
    main_id: String(mainId),
    search: query,
    status: 'active',
    page: '1',
    per_page: '50',
  });
  Object.entries(filters).forEach(([key, value]) => {
    if (value?.trim()) params.set(key, value.trim());
  });
  const response = await fetch(`${API_BASE_URL}/sales-inquiry-products?${params.toString()}`);
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));

  const payload = await response.json();
  const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return rows.map(normalizeApiProduct);
};

export const createProduct = async (product: Omit<Product, 'id'> & {
  product_code_prefix?: string;
  create_product_code_prefix?: boolean;
  suggested_inquiry_item_id?: string;
  suggested_part_no?: string;
  price_group_amounts?: Record<string, number>;
}): Promise<void> => {
  const { mainId, userId } = getLocalProductContext();
  const response = await fetch(`${API_BASE_URL}/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...toProductWritePayload(product as unknown as Record<string, unknown>),
      main_id: mainId,
      user_id: userId,
    }),
  });
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
};

export const updateProduct = async (id: string, updates: Partial<Product>): Promise<void> => {
  const { mainId, userId } = getLocalProductContext();
  const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...toProductWritePayload(updates as Record<string, unknown>),
      main_id: mainId,
      user_id: userId,
    }),
  });
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
};

export const regenerateProductItemCode = async (
  id: string,
  productCodePrefix: string,
): Promise<{ item_code: string; product_code_prefix: string }> => {
  const { mainId, userId } = getLocalProductContext();
  const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(id)}/regenerate-item-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      main_id: mainId,
      user_id: userId,
      product_code_prefix: productCodePrefix,
    }),
  });
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  return {
    item_code: String(payload?.data?.item_code ?? ''),
    product_code_prefix: String(payload?.data?.product_code_prefix ?? productCodePrefix),
  };
};

export const fetchProductById = async (id: string): Promise<Product | null> => {
  const query = new URLSearchParams({ main_id: String(getLocalProductContext().mainId) });
  const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(id)}?${query.toString()}`);
  if (!response.ok) return null;
  const payload = await response.json();
  const raw = payload?.data ?? payload;
  if (!raw?.id) return null;
  return normalizeApiProduct(raw);
};

export const fetchSalesInquiryProductById = async (id: string): Promise<Product | null> => {
  const query = new URLSearchParams({ main_id: String(getLocalProductContext().mainId) });
  const response = await fetch(`${API_BASE_URL}/sales-inquiry-products/${encodeURIComponent(id)}?${query.toString()}`);
  if (!response.ok) return null;
  const payload = await response.json();
  const raw = payload?.data ?? payload;
  if (!raw?.id) return null;
  return normalizeApiProduct(raw);
};

export const deleteProduct = async (id: string): Promise<void> => {
  const query = new URLSearchParams({ main_id: String(getLocalProductContext().mainId) });
  const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(id)}?${query.toString()}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
};

/**
 * Get product price for a customer price code.
 *
 * Price codes are only vip1 / vip2 / vip3.
 * Database columns used:
 *   vip1 → price_vip1 ("VIP 1"), fallback price_aa (AAA)
 *   vip2 → price_vip2 ("VIP2"), fallback price_aa (AAA)
 *   vip3 → price_vip3 ("VIP3"); empty (0) until set in the new system — no AA fallback
 */
export const getProductPrice = (product: Product, priceGroup?: string): number => {
  if (!product) return 0;

  const aa = Number(product.price_aa) || 0;
  if (!priceGroup?.trim()) return aa;

  const withAaFallback = (amount: number): number => (amount > 0 ? amount : aa);
  const code = normalizePriceCode(priceGroup);

  if (code === 'vip1') {
    return withAaFallback(Number(product.price_vip1) || 0);
  }

  if (code === 'vip2') {
    return withAaFallback(Number(product.price_vip2) || 0);
  }

  // vip3: new-system VIP3 row only; never inherit legacy AA/AAA.
  return Number(product.price_vip3) || 0;
};
