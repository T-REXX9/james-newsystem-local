import { DEFAULT_CUSTOMER_VAT_TYPE, isVatApplicableToTransactionType, resolveInvoiceVatType } from '../constants/customerVat';
import { normalizePreferredBrand } from '../constants/customerPreferredBrand';
import { normalizePriceGroup } from '../constants/pricingGroups';
import { Contact, ContactPerson, ContactTransaction, CustomerStatus, CustomerVatType, DealStage, Product, UserProfile } from '../types';
import { fetchDailyCallMasterList, invalidateDailyCallMasterListCache } from './dailyCallMonitoringService';
import { getLocalAuthSession } from './localAuthService';
import { CUSTOMER_STAR_UPDATED_EVENT } from '../utils/customerStarEvents';
import type { CustomerStarUpdatedDetail } from '../utils/customerStarEvents';
import { fetchAssignableStaff } from './staffLocalApiService';
import { customerLedgerService, ledgerRowsToContactTransactions } from './customerLedgerService';

import { parseApiErrorMessage } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

type ApiCustomerStatus = 0 | 1 | 3 | number;
type CustomerDiscountCode = NonNullable<Contact['discountCode']>;
const CUSTOMER_DISCOUNT_CODES: CustomerDiscountCode[] = ['regular', 'vip silver', 'vip gold', 'vip platinum'];

interface ApiContactPersonRow {
  id?: string | number | null;
  lid?: string | number | null;
  lfname?: string | null;
  first_name?: string | null;
  llname?: string | null;
  last_name?: string | null;
  lposition?: string | null;
  position?: string | null;
  lbday?: string | null;
  birthday?: string | null;
  lc_phone?: string | null;
  phone?: string | null;
  lc_mobile?: string | null;
  mobile?: string | null;
  lemail?: string | null;
  email?: string | null;
}

interface ApiCustomerRow {
  is_starred?: boolean | number | string | null;
  /** 1 = customer (not a prospect, or a prospect that already has ledger history). */
  is_customer?: boolean | number | string | null;
  verification?: string | null;
  session_id?: string | number | null;
  lsessionid?: string | number | null;
  id?: string | number | null;
  company?: string | null;
  lcompany?: string | null;
  old_name?: string | null;
  past_name?: string | null;
  email?: string | null;
  lemail?: string | null;
  phone?: string | null;
  lphone?: string | null;
  mobile?: string | null;
  lmobile?: string | null;
  dealer_since?: string | null;
  date_registered?: string | null;
  ldatereg?: string | null;
  since?: string | null;
  customer_since?: string | null;
  lsince?: string | null;
  team?: string | null;
  sales_team_id?: string | number | null;
  assigned_team_id?: string | number | null;
  sales_person_name?: string | null;
  salesman?: string | null;
  assigned_to?: string | null;
  sales_person_id?: string | number | null;
  lsales_person?: string | number | null;
  prospect_creator_id?: string | number | null;
  profile_type?: string | null;
  verified_in_system?: boolean | number | string | null;
  refer_by?: string | null;
  address?: string | null;
  province?: string | null;
  city?: string | null;
  area?: string | null;
  delivery_address?: string | null;
  delivery_addresses?: string[] | null;
  tin?: string | null;
  price_group?: string | null;
  price_code?: string | null;
  discount_code?: string | null;
  pricing_tier?: string | null;
  business_line?: string | null;
  terms?: string | null;
  transaction_type?: string | null;
  vat_type?: string | null;
  vat_percent?: string | number | null;
  dealer_terms?: string | null;
  dealer_quota?: string | number | null;
  credit_limit?: string | number | null;
  latest_balance?: string | number | null;
  status?: ApiCustomerStatus | null;
  debt_type?: string | null;
  preferred_brand?: string | null;
  notes?: string | null;
  duplicate_override_reason?: string | null;
  record_image?: string | null;
  record_image_position?: string | null;
  contacts?: ApiContactPersonRow[] | null;
  contact_persons?: ApiContactPersonRow[] | null;
  terms_history?: ApiCustomerTermsRow[] | null;
}

interface ApiCustomerDatabaseResponse {
  data?: {
    items?: ApiCustomerRow[];
    meta?: {
      total_pages?: number | string | null;
    };
    contacts?: ApiContactPersonRow[];
  };
}

export interface PendingDuplicateProspectApproval {
  pendingApproval: true;
  requestId: string;
}

export type CreateContactResult = Contact | PendingDuplicateProspectApproval;

export const isPendingDuplicateProspectApproval = (result: CreateContactResult): result is PendingDuplicateProspectApproval =>
  'pendingApproval' in result && result.pendingApproval === true;

interface ApiTransactionRow {
  source_type?: string | null;
  lqty?: string | number | null;
  lprice?: string | number | null;
  source_refno?: string | null;
  source_no?: string | null;
  line_id?: string | number | null;
  id?: string | number | null;
  lid?: string | number | null;
  ldate?: string | null;
}

interface ApiPurchaseHistoryResponse {
  data?: {
    items?: ApiTransactionRow[];
  };
}

export interface PurchasedItem {
  item_code: string;
  part_no: string;
  description: string;
  brand: string;
  unit_price: number;
  purchased_qty: number;
  returned_qty: number;
  remaining_qty: number;
}

interface ApiPurchasedItemsResponse {
  data?: {
    items?: Array<Partial<PurchasedItem>>;
  };
}

interface ApiCustomerMetricsRow {
  latest_balance?: string | number | null;
  lcredit?: string | number | null;
}

interface ApiCustomerMetricsResponse {
  data?: ApiCustomerMetricsRow;
}

interface ApiCustomerTermsRow {
  id?: string | number | null;
  lid?: string | number | null;
  since?: string | null;
  lsince?: string | null;
  class_code?: string | null;
  lclasscode?: string | null;
  quota?: string | number | null;
  lquota?: string | number | null;
  terms?: string | number | null;
  lterms?: string | number | null;
  status?: string | null;
  lstatus?: string | null;
}

interface ApiCustomerTermsResponse {
  data?: {
    items?: ApiCustomerTermsRow[];
  };
}

interface ApiCustomerDetailResponse {
  data?: ApiCustomerRow;
}

type ContactPayloadWithSalesPersonId = Partial<Contact> & {
  __salesPersonId?: string;
  __salesTeamId?: string | number;
};

type LocalContact = Contact & {
  __salesPersonId?: string;
};

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const sanitizeLegacyString = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const normalized = String(value).trim();
  if (!normalized) return '';
  if (normalized.toLowerCase() === 'null') return '';
  if (normalized.toLowerCase() === 'undefined') return '';
  return normalized;
};

const EMPTY_DATE_SENTINELS = new Set(['1970-01-01', '0000-00-00', '0000-00-00 00:00:00']);

const sanitizeCustomerDate = (value: unknown): string => {
  const normalized = sanitizeLegacyString(value);
  if (!normalized) return '';
  const dateOnly = normalized.slice(0, 10);
  if (EMPTY_DATE_SENTINELS.has(normalized) || EMPTY_DATE_SENTINELS.has(dateOnly)) return '';
  return normalized;
};

const getUserContext = () => {
  const session = getLocalAuthSession();
  const userId = Number(session?.context?.user?.id || 1);
  return {
    mainId: API_MAIN_ID,
    userId: Number.isFinite(userId) && userId > 0 ? userId : 1,
  };
};

const isApiCustomerRow = (row: ApiCustomerRow): boolean => {
  const flag = row?.is_customer;
  return flag === true || flag === 1 || flag === '1';
};

const mapApiStatusToUi = (row: ApiCustomerRow): CustomerStatus => {
  const debtType = String(row?.debt_type || '').trim().toLowerCase();
  const profileType = String(row?.profile_type || '').trim().toLowerCase();
  const verification = String(row?.verification || '').trim().toLowerCase();
  const status = toNumber(row?.status, 1);
  // A prospect that already has sales is a customer (case 182).
  const isProspect = (profileType === 'prospect' || status === 3) && !isApiCustomerRow(row);

  if (debtType === 'bad') return CustomerStatus.BLACKLISTED;
  if (isProspect && verification === 'verified') return CustomerStatus.VERIFIED_PROSPECT;
  if (isProspect) return CustomerStatus.PROSPECTIVE;
  if (status === 0) return CustomerStatus.INACTIVE;
  return CustomerStatus.ACTIVE;
};

const mapUiStatusToApi = (status: CustomerStatus | string | undefined): number => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === String(CustomerStatus.INACTIVE).toLowerCase()) return 0;
  if (normalized === String(CustomerStatus.VERIFIED_PROSPECT).toLowerCase()) return 3;
  if (normalized === String(CustomerStatus.PROSPECTIVE).toLowerCase()) return 3;
  return 1;
};

const debtTypeForUiStatus = (status: CustomerStatus | string | undefined): 'Bad' | 'Good' => {
  const normalized = String(status || '').trim().toLowerCase();
  return normalized === String(CustomerStatus.BLACKLISTED).toLowerCase() ? 'Bad' : 'Good';
};

const verificationForUiStatus = (status: CustomerStatus | string | undefined): string | undefined => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === String(CustomerStatus.VERIFIED_PROSPECT).toLowerCase()) return 'Verified';
  if (normalized === String(CustomerStatus.PROSPECTIVE).toLowerCase()) return 'Unverified';
  return undefined;
};

const splitName = (fullName: string): { first_name: string; last_name: string } => {
  const trimmed = String(fullName || '').trim();
  if (!trimmed) return { first_name: '', last_name: '' };
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { first_name: parts[0], last_name: '' };
  return {
    first_name: parts.slice(0, -1).join(' '),
    last_name: parts[parts.length - 1],
  };
};

const normalizeVatType = (value: unknown, transactionType?: unknown): CustomerVatType => {
  const normalized = String(value || '').trim().toLowerCase();
  let vatType: CustomerVatType = DEFAULT_CUSTOMER_VAT_TYPE;
  if (normalized === 'exclusive') vatType = 'Exclusive';
  else if (normalized === 'inclusive') vatType = 'Inclusive';
  // Invoice customers are only VAT Inclusive or Exclusive; anything else falls back to Inclusive.
  return isVatApplicableToTransactionType(String(transactionType || ''))
    ? resolveInvoiceVatType(vatType)
    : vatType;
};

const mapApiContactPerson = (row: ApiContactPersonRow, index: number): ContactPerson => {
  const firstName = sanitizeLegacyString(row?.lfname || row?.first_name || '');
  const lastName = sanitizeLegacyString(row?.llname || row?.last_name || '');
  const composedName = `${firstName} ${lastName}`.trim();
  return {
    id: String(row?.id ?? row?.lid ?? `cp-${index}`),
    enabled: true,
    name: composedName || firstName || 'N/A',
    position: sanitizeLegacyString(row?.lposition || row?.position || ''),
    birthday: sanitizeCustomerDate(row?.lbday || row?.birthday || '').slice(0, 10),
    telephone: sanitizeLegacyString(row?.lc_phone || row?.phone || ''),
    mobile: sanitizeLegacyString(row?.lc_mobile || row?.mobile || ''),
    email: sanitizeLegacyString(row?.lemail || row?.email || ''),
  };
};

export const mapApiCustomerToContact = (row: ApiCustomerRow): LocalContact => {
  const contactPersonsRaw = Array.isArray(row?.contacts)
    ? row.contacts
    : Array.isArray(row?.contact_persons)
      ? row.contact_persons
      : [];
  const contactPersons = contactPersonsRaw.map(mapApiContactPerson);
  const primary = contactPersons[0];
  const status = mapApiStatusToUi(row);
  const company = sanitizeLegacyString(row?.company || row?.lcompany || '');
  const salesPersonName = sanitizeLegacyString(row?.sales_person_name || row?.salesman || row?.assigned_to || '');
  const salesPersonId = sanitizeLegacyString(row?.sales_person_id || row?.lsales_person || '');
  const resolvedSalesName = salesPersonName || (/^\d+$/.test(salesPersonId) ? '' : salesPersonId);
  const fallbackEmail = sanitizeLegacyString(row?.email || row?.lemail || '');
  const fallbackPhone = sanitizeLegacyString(row?.phone || row?.lphone || '');
  const fallbackMobile = sanitizeLegacyString(row?.mobile || row?.lmobile || '');
  const priceCode = sanitizeLegacyString(row?.price_code || row?.price_group || row?.pricing_tier || '');
  const rawDiscountCode = sanitizeLegacyString(row?.discount_code || 'regular').toLowerCase();
  const discountCode: CustomerDiscountCode = CUSTOMER_DISCOUNT_CODES.includes(rawDiscountCode as CustomerDiscountCode)
    ? rawDiscountCode as CustomerDiscountCode
    : 'regular';

  return {
    id: String(row?.session_id ?? row?.lsessionid ?? row?.id ?? ''),
    isStarred: row?.is_starred === true || row?.is_starred === 1 || row?.is_starred === '1',
    company,
    pastName: sanitizeLegacyString(row?.old_name || row?.past_name || ''),
    customerSince: sanitizeCustomerDate(row?.since || row?.customer_since || row?.lsince || ''),
    team: sanitizeLegacyString(row?.team || ''),
    teamId: sanitizeLegacyString(row?.sales_team_id ?? row?.assigned_team_id ?? ''),
    salesman: resolvedSalesName,
    assignedAgentId: salesPersonId,
    prospectCreatorId: sanitizeLegacyString(row?.prospect_creator_id || ''),
    profileType: sanitizeLegacyString(row?.profile_type || ''),
    ...(row?.is_customer == null ? {} : { isCustomer: isApiCustomerRow(row) }),
    verifiedInSystem: row?.verified_in_system === true || row?.verified_in_system === 1 || row?.verified_in_system === '1',
    referBy: sanitizeLegacyString(row?.refer_by || ''),
    address: sanitizeLegacyString(row?.address || ''),
    province: sanitizeLegacyString(row?.province || ''),
    city: sanitizeLegacyString(row?.city || ''),
    area: sanitizeLegacyString(row?.area || ''),
    deliveryAddress: sanitizeLegacyString(row?.delivery_address || row?.address || ''),
    deliveryAddresses: Array.from(new Set([
      ...(Array.isArray(row?.delivery_addresses) ? row.delivery_addresses : []),
      sanitizeLegacyString(row?.delivery_address || row?.address || ''),
    ].map(sanitizeLegacyString).filter(Boolean))),
    tin: sanitizeLegacyString(row?.tin || ''),
    priceGroup: priceCode || normalizePriceGroup(sanitizeLegacyString(row?.price_group || '')),
    priceCode,
    discountCode,
    businessLine: sanitizeLegacyString(row?.business_line || ''),
    terms: sanitizeLegacyString(row?.terms || ''),
    transactionType: sanitizeLegacyString(row?.transaction_type || ''),
    vatType: normalizeVatType(row?.vat_type, row?.transaction_type),
    vatPercentage: String(toNumber(row?.vat_percent, 0.12) * 100),
    dealershipTerms: sanitizeLegacyString(row?.dealer_terms || ''),
    dealershipSince: sanitizeCustomerDate(row?.dealer_since || ''),
    dealershipQuota: toNumber(row?.dealer_quota, 0),
    creditLimit: toNumber(row?.credit_limit, 0),
    preferredBrand: normalizePreferredBrand(row?.preferred_brand) || undefined,
    status,
    verification: sanitizeLegacyString(row?.verification || ''),
    isHidden: toNumber(row?.status, 1) === 0,
    debtType: String(row?.debt_type || 'Good').toLowerCase() === 'bad' ? 'Bad' : 'Good',
    comment: sanitizeLegacyString(row?.notes || ''),
    duplicateOverrideReason: sanitizeLegacyString(row?.duplicate_override_reason || ''),
    contactPersons,
    name: primary?.name || company || 'N/A',
    title: primary?.position || '',
    email: primary?.email || fallbackEmail,
    phone: primary?.telephone || primary?.mobile || fallbackPhone || fallbackMobile,
    mobile: primary?.mobile || fallbackMobile,
    avatar: `https://i.pravatar.cc/150?u=${encodeURIComponent(String(row?.session_id ?? row?.id ?? company ?? Date.now()))}`,
    recordImage: sanitizeLegacyString(row?.record_image || ''),
    recordImagePosition: sanitizeLegacyString(row?.record_image_position || '50,50') || '50,50',
    dealValue: 0,
    stage: DealStage.NEW,
    lastContactDate: sanitizeLegacyString(row?.date_registered || ''),
    interactions: [],
    comments: [],
    salesHistory: [],
    topProducts: [],
    assignedAgent: resolvedSalesName,
    balance: toNumber(row?.latest_balance, 0),
    totalSales: 0,
    salesByYear: {},
    is_deleted: false,
    updated_at: '',
    __salesPersonId: salesPersonId,
  };
};

export const setCustomerStarred = async (sessionId: string, isStarred: boolean): Promise<void> => {
  const session = getLocalAuthSession();
  const sessionMainId = Number(
    session?.context?.main_userid || session?.context?.user?.main_userid || session?.userProfile?.main_userid || 0
  );
  const mainId = Number.isFinite(sessionMainId) && sessionMainId > 0 ? sessionMainId : API_MAIN_ID;
  await requestJson(`${API_BASE_URL}/customer-database/${encodeURIComponent(sessionId)}/star`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: mainId, is_starred: isStarred }),
  });
  invalidateDailyCallMasterListCache();
  if (typeof window !== 'undefined') {
    const detail: CustomerStarUpdatedDetail = { customerId: String(sessionId).trim(), isStarred };
    window.dispatchEvent(new CustomEvent(CUSTOMER_STAR_UPDATED_EVENT, { detail }));
  }
};

export const mapContactPayloadToApi = (contact: ContactPayloadWithSalesPersonId) => {
  const status = mapUiStatusToApi(contact?.status as CustomerStatus | undefined);
  const debtType = debtTypeForUiStatus(contact?.status as CustomerStatus | undefined);
  const resolvedSalesPerson = String(contact?.assignedAgentId || contact?.__salesPersonId || contact?.salesman || '').trim();

  return {
    company: String(contact?.company || ''),
    email: String(contact?.email || ''),
    phone: String(contact?.phone || ''),
    mobile: String(contact?.mobile || ''),
    sales_person_id: resolvedSalesPerson,
    ...(Object.prototype.hasOwnProperty.call(contact, '__salesTeamId')
      ? { sales_team_id: contact.__salesTeamId === '' || contact.__salesTeamId == null ? null : Number(contact.__salesTeamId) }
      : {}),
    refer_by: String(contact?.referBy || ''),
    address: String(contact?.address || ''),
    delivery_address: String(contact?.deliveryAddress || contact?.address || ''),
    delivery_addresses: Array.isArray(contact?.deliveryAddresses)
      ? contact.deliveryAddresses.map((address) => String(address || '').trim()).filter(Boolean)
      : [],
    area: String(contact?.area || ''),
    city: String(contact?.city || ''),
    province: String(contact?.province || ''),
    tin: String(contact?.tin || ''),
    price_group: String(contact?.priceCode || contact?.priceGroup || ''),
    discount_code: String(contact?.discountCode || 'regular'),
    business_line: String(contact?.businessLine || ''),
    terms: String(contact?.terms || ''),
    transaction_type: String(contact?.transactionType || 'Order Slip'),
    vat_type: String(contact?.vatType || DEFAULT_CUSTOMER_VAT_TYPE),
    vat_percent: toNumber(contact?.vatPercentage, 12) / 100,
    since: sanitizeCustomerDate(contact?.customerSince || ''),
    dealer_since: sanitizeCustomerDate(contact?.dealershipSince || ''),
    dealer_terms: String(contact?.dealershipTerms || ''),
    dealer_quota: toNumber(contact?.dealershipQuota, 0),
    credit_limit: toNumber(contact?.creditLimit, 0),
    preferred_brand: normalizePreferredBrand(contact?.preferredBrand),
    status,
    notes: String(contact?.comment || ''),
    duplicate_override_reason: String(contact?.duplicateOverrideReason || ''),
    duplicate_override_confirmed: String(contact?.duplicateOverrideReason || '').trim() !== '',
    debt_type: debtType,
    profile_type: status === 3 ? 'Prospect' : 'Old',
    verification: verificationForUiStatus(contact?.status as CustomerStatus | undefined)
      ?? (status === 3 ? String(contact?.verification || 'Unverified') : ''),
    record_image: String(contact?.recordImage || ''),
    record_image_position: String(contact?.recordImagePosition || '50,50'),
  };
};

const hasOwn = <K extends string>(value: object, key: K): boolean => Object.prototype.hasOwnProperty.call(value, key);

export const mapContactUpdatesToApi = (contact: Partial<ContactPayloadWithSalesPersonId>) => {
  const payload: Record<string, unknown> = {};

  if (hasOwn(contact, 'company')) payload.company = String(contact.company || '');
  if (hasOwn(contact, 'email')) payload.email = String(contact.email || '');
  if (hasOwn(contact, 'phone')) payload.phone = String(contact.phone || '');
  if (hasOwn(contact, 'mobile')) payload.mobile = String(contact.mobile || '');

  if (hasOwn(contact, 'assignedAgentId') || hasOwn(contact, '__salesPersonId') || hasOwn(contact, 'salesman') || hasOwn(contact, 'assignedAgent')) {
    payload.sales_person_id = String(contact.assignedAgentId || contact.__salesPersonId || contact.salesman || contact.assignedAgent || '').trim();
  }
  if (hasOwn(contact, '__salesTeamId')) {
    payload.sales_team_id = contact.__salesTeamId === '' || contact.__salesTeamId == null
      ? null
      : Number(contact.__salesTeamId);
  }

  if (hasOwn(contact, 'referBy')) payload.refer_by = String(contact.referBy || '');
  if (hasOwn(contact, 'address')) payload.address = String(contact.address || '');
  if (hasOwn(contact, 'deliveryAddress')) payload.delivery_address = String(contact.deliveryAddress || '');
  if (hasOwn(contact, 'deliveryAddresses')) {
    payload.delivery_addresses = Array.isArray(contact.deliveryAddresses)
      ? contact.deliveryAddresses.map((address) => String(address || '').trim()).filter(Boolean)
      : [];
  }
  if (hasOwn(contact, 'area')) payload.area = String(contact.area || '');
  if (hasOwn(contact, 'city')) payload.city = String(contact.city || '');
  if (hasOwn(contact, 'province')) payload.province = String(contact.province || '');
  if (hasOwn(contact, 'tin')) payload.tin = String(contact.tin || '');
  if (hasOwn(contact, 'priceCode') || hasOwn(contact, 'priceGroup')) payload.price_group = String(contact.priceCode || contact.priceGroup || '');
  if (hasOwn(contact, 'discountCode')) payload.discount_code = String(contact.discountCode || 'regular');
  if (hasOwn(contact, 'businessLine')) payload.business_line = String(contact.businessLine || '');
  if (hasOwn(contact, 'terms')) payload.terms = String(contact.terms || '');
  if (hasOwn(contact, 'transactionType')) payload.transaction_type = String(contact.transactionType || '');
  if (hasOwn(contact, 'vatType')) payload.vat_type = String(contact.vatType || '');
  if (hasOwn(contact, 'vatPercentage')) payload.vat_percent = toNumber(contact.vatPercentage, 12) / 100;
  if (hasOwn(contact, 'customerSince')) payload.since = sanitizeCustomerDate(contact.customerSince || '');
  if (hasOwn(contact, 'dealershipSince')) payload.dealer_since = sanitizeCustomerDate(contact.dealershipSince || '');
  if (hasOwn(contact, 'dealershipTerms')) payload.dealer_terms = String(contact.dealershipTerms || '');
  if (hasOwn(contact, 'dealershipQuota')) payload.dealer_quota = toNumber(contact.dealershipQuota, 0);
  if (hasOwn(contact, 'creditLimit')) payload.credit_limit = toNumber(contact.creditLimit, 0);
  if (hasOwn(contact, 'preferredBrand')) payload.preferred_brand = normalizePreferredBrand(contact.preferredBrand);
  if (hasOwn(contact, 'comment')) payload.notes = String(contact.comment || '');
  if (hasOwn(contact, 'debtType')) payload.debt_type = String(contact.debtType || 'Good');
  if (hasOwn(contact, 'verification')) payload.verification = String(contact.verification || '');
  if (hasOwn(contact, 'recordImage')) payload.record_image = String(contact.recordImage || '');
  if (hasOwn(contact, 'recordImagePosition')) payload.record_image_position = String(contact.recordImagePosition || '50,50');

  if (hasOwn(contact, 'status')) {
    const uiStatus = contact.status as CustomerStatus | undefined;
    const status = contact.isHidden ? 0 : mapUiStatusToApi(uiStatus);
    payload.status = status;
    if (uiStatus !== CustomerStatus.BLACKLISTED) {
      payload.profile_type = mapUiStatusToApi(uiStatus) === 3 ? 'Prospect' : 'Old';
    }
    payload.debt_type = debtTypeForUiStatus(uiStatus);
    const verification = verificationForUiStatus(uiStatus);
    if (verification !== undefined) payload.verification = verification;
  } else if (hasOwn(contact, 'isHidden')) {
    payload.status = contact.isHidden ? 0 : 1;
  }

  return payload;
};

export const mapContactPersonPayloadToApi = (cp: ContactPerson) => {
  const parts = splitName(cp?.name || '');
  return {
    first_name: parts.first_name || String(cp?.name || ''),
    middle_name: '',
    last_name: parts.last_name || '',
    position: String(cp?.position || ''),
    phone: String(cp?.telephone || ''),
    mobile: String(cp?.mobile || ''),
    email: String(cp?.email || ''),
    address: '',
    birthday: String(cp?.birthday || ''),
  };
};

const mergeContactPersons = (existing: ContactPerson[] = [], incoming: ContactPerson[] = []): ContactPerson[] => {
  const merged = [...existing];
  const seen = new Set(existing.map((cp) => String(cp?.id || '').trim()).filter(Boolean));

  incoming.forEach((cp) => {
    const id = String(cp?.id || '').trim();
    if (id && seen.has(id)) return;
    if (id) seen.add(id);
    merged.push(cp);
  });

  return merged;
};

const mergeContactRecords = (base: Contact, next: Contact): Contact => {
  const pick = <T,>(primary: T, fallback: T): T => {
    const value = typeof primary === 'string' ? primary.trim() : primary;
    if (value === '' || value === null || value === undefined) return fallback;
    return primary;
  };

  return {
    ...base,
    ...next,
    company: pick(next.company, base.company),
    name: pick(next.name, base.name),
    email: pick(next.email, base.email),
    phone: pick(next.phone, base.phone),
    mobile: pick(next.mobile, base.mobile),
    city: pick(next.city, base.city),
    area: pick(next.area, base.area),
    province: pick(next.province, base.province),
    address: pick(next.address, base.address),
    contactPersons: mergeContactPersons(base.contactPersons || [], next.contactPersons || []),
  };
};

const requestJson = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const headers = new Headers(init?.headers);
  const token = getLocalAuthSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }
  
  // Parse response, handling both JSON and non-JSON responses (e.g., error pages)
  const contentType = response.headers.get('content-type');
  const isJson = contentType?.includes('application/json');
  
  if (!isJson) {
    const text = await response.text();
    if (text.trim().length === 0) {
      return {} as T;
    }
    // If we got HTML or other non-JSON, treat as an error
    throw new Error(`API returned non-JSON response (${contentType || 'unknown'}): ${text.substring(0, 200)}`);
  }
  
  try {
    return (await response.json()) as T;
  } catch (e) {
    const text = await response.text();
    throw new Error(`Failed to parse API response as JSON: ${text.substring(0, 200)}`);
  }
};

export interface SimilarCustomerNameMatch {
  session_id?: string;
  company: string;
  status?: string;
  profile_type?: string;
  matched_fields?: string[];
  is_blacklisted: boolean;
  is_exact: boolean;
}

export const fetchSimilarCustomerNames = async (
  company: string,
  details: Partial<Contact> = {},
  excludeSessionId?: string,
): Promise<SimilarCustomerNameMatch[]> => {
  const query = new URLSearchParams({
    main_id: String(API_MAIN_ID),
    company: company.trim(),
    tin: String(details.tin || ''),
    phone: String(details.phone || ''),
    mobile: String(details.mobile || ''),
    address: String(details.address || ''),
    delivery_address: String(details.deliveryAddress || ''),
    city: String(details.city || ''),
    province: String(details.province || ''),
  });
  if (excludeSessionId) query.set('exclude_session_id', excludeSessionId);

  const payload = await requestJson<{ data?: { items?: SimilarCustomerNameMatch[] } }>(
    `${API_BASE_URL}/customer-database/name-check?${query.toString()}`
  );
  return Array.isArray(payload?.data?.items) ? payload.data.items : [];
};

/**
 * Daily Call Monitoring is the source of truth for buyer activity. Its Recovery
 * List is the inactive population in Customer Data: activity exists, but only
 * before the Priority cutoff. Keep Blacklisted visible as such; Daily Call
 * places those buyers in its separate blocked bucket.
 */
const fetchDailyCallRecoveryCustomerIds = async (forceRefresh = false): Promise<Set<string>> => {
  try {
    const masterList = await fetchDailyCallMasterList({ forceRefresh });
    return new Set(
      masterList.items
        .filter((customer) => customer.listCategory === 'recovery')
        .map((customer) => String(customer.id || '').trim())
        .filter(Boolean),
    );
  } catch (error) {
    console.error('Error fetching Daily Call customer classifications:', error);
    return new Set();
  }
};

const applyDailyCallRecoveryStatus = (contact: Contact, recoveryIds: Set<string>): void => {
  if (recoveryIds.has(String(contact.id || '').trim()) && contact.status !== CustomerStatus.BLACKLISTED) {
    contact.status = CustomerStatus.INACTIVE;
  }
};

export const fetchContacts = async (
  options: { lightweight?: boolean; throwOnError?: boolean } = {},
): Promise<Contact[]> => {
  try {
    const lightweight = options.lightweight === true;
    const fetchPage = (page: number) => {
      const query = new URLSearchParams({
        main_id: String(API_MAIN_ID),
        status: 'all',
        search: '',
        page: String(page),
        per_page: lightweight ? '0' : '500',
        ...(lightweight ? { mode: 'picker' } : {}),
      });
      return requestJson<ApiCustomerDatabaseResponse>(`${API_BASE_URL}/customer-database?${query.toString()}`);
    };

    const firstPageRequest = fetchPage(1);
    const recoveryIdsRequest = lightweight ? null : fetchDailyCallRecoveryCustomerIds(true);
    const firstPage = await firstPageRequest;
    const firstRows = Array.isArray(firstPage?.data?.items) ? firstPage.data.items : [];
    const merged = firstRows.map(mapApiCustomerToContact);
    const totalPages = lightweight ? 1 : toNumber(firstPage?.data?.meta?.total_pages, 1);
    const pagesPerBatch = 3;
    for (let page = 2; page <= totalPages; page += pagesPerBatch) {
      const batch = await Promise.all(Array.from(
        { length: Math.min(pagesPerBatch, totalPages - page + 1) },
        (_, index) => fetchPage(page + index),
      ));
      for (const payload of batch) {
        const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
        merged.push(...rows.map(mapApiCustomerToContact));
      }
    }

    const dedupedById = new Map<string, Contact>();
    const contactsWithoutId: Contact[] = [];

    merged.forEach((contact) => {
      const id = String(contact?.id || '').trim();
      if (!id) {
        contactsWithoutId.push(contact);
        return;
      }

      const existing = dedupedById.get(id);
      if (!existing) {
        dedupedById.set(id, contact);
        return;
      }

      dedupedById.set(id, mergeContactRecords(existing, contact));
    });

    const contacts = [...dedupedById.values(), ...contactsWithoutId];

    if (recoveryIdsRequest) {
      const recoveryIds = await recoveryIdsRequest;
      for (const contact of contacts) {
        applyDailyCallRecoveryStatus(contact, recoveryIds);
      }
    }

    return contacts.sort((a, b) =>
      (a.company || '').localeCompare(b.company || ''),
    );
  } catch (err) {
    console.error('Error fetching contacts via local API:', err);
    if (options.throwOnError) throw err;
    return [];
  }
};

export const createContact = async (contact: Omit<Contact, 'id'>): Promise<CreateContactResult> => {
  const { mainId, userId } = getUserContext();
  const payload = {
    main_id: mainId,
    user_id: userId,
    ...mapContactPayloadToApi(contact),
    contacts: (contact?.contactPersons || [])
      .filter((cp) => String(cp?.name || '').trim() !== '')
      .map((cp) => mapContactPersonPayloadToApi(cp)),
  };

  const created = await requestJson<{ data?: ApiCustomerRow & { pending_approval?: boolean; request_id?: string } }>(`${API_BASE_URL}/customer-database`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (created?.data?.pending_approval) {
    return { pendingApproval: true, requestId: String(created.data.request_id || '') };
  }
  return mapApiCustomerToContact(created?.data || {});
};

export const deleteCustomer = async (sessionId: string): Promise<void> => {
  const query = new URLSearchParams({ main_id: String(API_MAIN_ID) });
  await requestJson(
    `${API_BASE_URL}/customer-database/${encodeURIComponent(String(sessionId))}?${query.toString()}`,
    { method: 'DELETE' },
  );
};

const syncContactPersons = async (
  sessionId: string,
  contactPersons: ContactPerson[] | undefined,
  preserveExisting = false
): Promise<void> => {
  if (!Array.isArray(contactPersons)) return;

  const detailPayload = preserveExisting
    ? null
    : await requestJson<ApiCustomerDatabaseResponse>(
        `${API_BASE_URL}/customer-database/${encodeURIComponent(String(sessionId))}?main_id=${encodeURIComponent(String(API_MAIN_ID))}`
      );
  const existingRows = Array.isArray(detailPayload?.data?.contacts) ? detailPayload.data.contacts : [];
  const existingById = new Map<string, ApiContactPersonRow>();
  existingRows.forEach((row: ApiContactPersonRow) => {
    const id = String(row?.id ?? row?.lid ?? '');
    if (id) existingById.set(id, row);
  });

  const seenExistingIds = new Set<string>();

  for (const cp of contactPersons) {
    const candidateId = String(cp?.id || '').trim();
    const hasNumericId = candidateId !== '' && /^\d+$/.test(candidateId);
    const isExisting = hasNumericId && (preserveExisting || existingById.has(candidateId));
    const cpPayload = {
      main_id: API_MAIN_ID,
      ...mapContactPersonPayloadToApi(cp),
    };

    if (isExisting) {
      seenExistingIds.add(candidateId);
      await requestJson(`${API_BASE_URL}/customer-database/contacts/${encodeURIComponent(candidateId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cpPayload),
      });
      continue;
    }

    if (String(cp?.name || '').trim() === '') continue;
    await requestJson(`${API_BASE_URL}/customer-database/${encodeURIComponent(String(sessionId))}/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cpPayload),
    });
  }

  for (const existingId of preserveExisting ? [] : existingById.keys()) {
    if (seenExistingIds.has(existingId)) continue;
    await requestJson(
      `${API_BASE_URL}/customer-database/contacts/${encodeURIComponent(existingId)}?main_id=${encodeURIComponent(String(API_MAIN_ID))}`,
      { method: 'DELETE' }
    );
  }
};

export const updateContact = async (
  id: string,
  updates: Partial<ContactPayloadWithSalesPersonId>,
  actorId?: string,
  options: { preserveExistingContactPersons?: boolean } = {}
): Promise<void> => {
  const payload: Record<string, unknown> = {
    main_id: API_MAIN_ID,
    user_id: actorId || String(getUserContext().userId),
    ...mapContactUpdatesToApi(updates),
  };

  // tblpatient.lphone/lmobile are VARCHAR(15). Legacy contact-person phones can be longer
  // (tblcontact_person.lc_mobile is VARCHAR(225)). Never push oversize values into patient columns,
  // and do not clear patient phones just because the contact-person value was too long to copy.
  const contactPersonMobile = String(updates.contactPersons?.[0]?.mobile || '').trim();
  const contactPersonTelephone = String(updates.contactPersons?.[0]?.telephone || '').trim();
  if (typeof payload.mobile === 'string') {
    const mobile = String(payload.mobile).trim();
    if (mobile.length > 15 || (mobile === '' && contactPersonMobile.length > 15)) {
      delete payload.mobile;
    }
  }
  if (typeof payload.phone === 'string') {
    const phone = String(payload.phone).trim();
    if (phone.length > 15 || (phone === '' && contactPersonTelephone.length > 15)) {
      delete payload.phone;
    }
  }

  await requestJson(`${API_BASE_URL}/customer-database/${encodeURIComponent(String(id))}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (updates?.contactPersons) {
    await syncContactPersons(id, updates.contactPersons, options.preserveExistingContactPersons);
  }

  invalidateDailyCallMasterListCache();
};

export const fetchContactById = async (id: string): Promise<Contact | null> => {
  try {
    const payload = await requestJson<ApiCustomerDetailResponse>(
      `${API_BASE_URL}/customer-database/${encodeURIComponent(String(id))}?main_id=${encodeURIComponent(String(API_MAIN_ID))}`
    );
    if (!payload?.data) return null;
    const contact = mapApiCustomerToContact(payload.data);
    // Match list status: recovery buyers must stay Inactive in detail views too,
    // or the Customer Data panel badge (and any onUpdate sync) flickers Active.
    applyDailyCallRecoveryStatus(contact, await fetchDailyCallRecoveryCustomerIds());
    return contact;
  } catch (err) {
    console.error('Error fetching customer detail via local API:', err);
    return null;
  }
};

export const fetchContactForDailyCall = async (id: string): Promise<Contact> => {
  const session = getLocalAuthSession();
  const sessionMainId = Number(
    session?.context?.main_userid || session?.context?.user?.main_userid || session?.userProfile?.main_userid || 0
  );
  const mainId = Number.isFinite(sessionMainId) && sessionMainId > 0 ? sessionMainId : API_MAIN_ID;
  const payload = await requestJson<ApiCustomerDetailResponse>(
    `${API_BASE_URL}/daily-call-monitoring/customers/${encodeURIComponent(String(id))}/profile?main_id=${encodeURIComponent(String(mainId))}`
  );
  if (!payload?.data) {
    throw new Error('Customer details are unavailable.');
  }
  return mapApiCustomerToContact(payload.data);
};

const mapApiTermRow = (row: ApiCustomerTermsRow, index: number) => ({
  id: String(row?.id ?? row?.lid ?? `term-${index}`),
  since: sanitizeLegacyString(row?.since || row?.lsince || ''),
  classCode: sanitizeLegacyString(row?.class_code || row?.lclasscode || ''),
  quota: toNumber(row?.quota ?? row?.lquota, 0),
  terms: sanitizeLegacyString((row as any)?.lname || row?.terms || row?.lterms || ''),
  status: sanitizeLegacyString(row?.status || row?.lstatus || ''),
});

export const bulkUpdateContacts = async (ids: string[], updates: Partial<ContactPayloadWithSalesPersonId>): Promise<void> => {
  if (!Array.isArray(ids) || ids.length === 0) return;

  if (updates?.contactPersons) {
    const results = await Promise.allSettled(ids.map((id) => updateContact(id, updates)));
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length > 0) {
      const firstFailure = failures[0]?.reason;
      throw new Error(firstFailure instanceof Error ? firstFailure.message : 'Bulk update failed');
    }
    return;
  }

  const payload = {
    main_id: API_MAIN_ID,
    session_ids: ids.map((id) => String(id).trim()).filter(Boolean),
    updates: mapContactUpdatesToApi(updates),
  };

  await requestJson(`${API_BASE_URL}/customer-database/bulk`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
};

export const fetchSalesAgents = async (): Promise<UserProfile[]> => {
  return fetchAssignableStaff();
};

export const fetchContactTransactions = async (contactId: string): Promise<ContactTransaction[]> => {
  try {
    const payload = await requestJson<ApiPurchaseHistoryResponse>(
      `${API_BASE_URL}/customers/${encodeURIComponent(String(contactId))}/purchase-history`
    );
    const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
    // Purchase history returns one row per item line; collapse lines into one
    // entry per source document and total their amounts.
    const byDocument = new Map<string, ContactTransaction>();
    rows.forEach((row: ApiTransactionRow, index: number) => {
      const sourceType = String(row?.source_type || '').toUpperCase();
      const txType: ContactTransaction['type'] = sourceType === 'INVOICE' ? 'invoice' : 'order_slip';
      const amount = toNumber(row?.lqty, 0) * toNumber(row?.lprice, 0);
      const sourceRefNo = String(row?.source_refno || '').trim();
      const sourceNo = String(row?.source_no || '').trim();
      const lineId = String(row?.line_id ?? row?.id ?? row?.lid ?? '').trim();
      const documentKey = sourceRefNo || sourceNo;
      const id = documentKey
        ? [sourceType || 'TX', documentKey].join(':')
        : [sourceType || 'TX', 'na', lineId || String(index)].join(':');
      const existing = byDocument.get(id);
      if (existing) {
        existing.amount += amount;
        return;
      }
      byDocument.set(id, {
        id,
        type: txType,
        number: sourceNo,
        date: String(row?.ldate || ''),
        amount,
        label: `${sourceType || 'TRANSACTION'} ${row?.source_no || ''}`.trim(),
      });
    });
    return Array.from(byDocument.values());
  } catch (err) {
    console.error('Error fetching contact transactions via local API:', err);
    return [];
  }
};

export interface AgentAssignmentHistoryEntry {
  agentId: string;
  agentName: string;
  assignedByName: string;
  assignedAt: string;
}

interface ApiAssignmentHistoryRow {
  agent_id?: string;
  agent_name?: string;
  assigned_by_name?: string;
  assigned_at?: string;
}

interface ApiAssignmentHistoryResponse {
  data?: { items?: ApiAssignmentHistoryRow[] };
}

/**
 * Fetch a customer's agent-assignment history, newest first, so the reassign
 * dropdown can show which agents held this customer and when.
 */
export const getAssignmentHistory = async (
  customerId: string,
): Promise<AgentAssignmentHistoryEntry[]> => {
  const id = String(customerId || '').trim();
  if (!id) return [];
  const query = new URLSearchParams({ main_id: String(API_MAIN_ID) });
  try {
    const payload = await requestJson<ApiAssignmentHistoryResponse>(
      `${API_BASE_URL}/customer-database/${encodeURIComponent(id)}/assignment-history?${query.toString()}`
    );
    const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
    return rows.map((row) => ({
      agentId: String(row?.agent_id || ''),
      agentName: String(row?.agent_name || '').trim(),
      assignedByName: String(row?.assigned_by_name || '').trim(),
      assignedAt: String(row?.assigned_at || ''),
    }));
  } catch (err) {
    console.error('Error fetching assignment history via local API:', err);
    return [];
  }
};

export const fetchPurchasedItems = async (
  contactId: string,
  search = '',
  limit = 50,
): Promise<PurchasedItem[]> => {
  const query = new URLSearchParams({
    limit: String(Math.max(1, Math.min(200, limit))),
  });
  if (search.trim()) query.set('search', search.trim());

  const payload = await requestJson<ApiPurchasedItemsResponse>(
    `${API_BASE_URL}/customers/${encodeURIComponent(String(contactId))}/purchased-items?${query.toString()}`
  );
  const rows = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return rows.map((row) => ({
    item_code: String(row?.item_code || ''),
    part_no: String(row?.part_no || ''),
    description: String(row?.description || ''),
    brand: String(row?.brand || ''),
    unit_price: toNumber(row?.unit_price, 0),
    purchased_qty: toNumber(row?.purchased_qty, 0),
    returned_qty: toNumber(row?.returned_qty, 0),
    remaining_qty: toNumber(row?.remaining_qty, 0),
  })).filter((row) => row.item_code || row.part_no);
};

export const purchasedItemToProduct = (item: PurchasedItem): Product => ({
  id: `${item.item_code}:${item.part_no}`,
  part_no: item.part_no,
  oem_no: '',
  brand: item.brand,
  barcode: '',
  no_of_pieces_per_box: 0,
  item_code: item.item_code,
  description: item.description,
  size: '',
  reorder_quantity: 0,
  status: 'Active',
  category: '',
  descriptive_inquiry: '',
  no_of_holes: '',
  replenish_quantity: 0,
  original_pn_no: '',
  application: '',
  no_of_cylinder: '',
  price_aa: item.unit_price,
  price_bb: 0,
  price_cc: 0,
  price_dd: 0,
  price_vip1: 0,
  price_vip2: 0,
  price_vip3: 0,
  stock_wh1: item.remaining_qty,
  stock_wh2: 0,
  stock_wh3: 0,
  stock_wh4: 0,
  stock_wh5: 0,
  stock_wh6: 0,
  total_stock: item.remaining_qty,
});

export interface LocalCustomerMetrics {
  contact_id: string;
  total_purchases: number;
  average_order_value: number;
  last_purchase_date: string | null;
  outstanding_balance: number;
  credit_limit: number;
  currency: string;
  average_monthly_purchase?: number;
  purchase_frequency?: number;
}

export const fetchCustomerMetrics = async (contactId: string): Promise<LocalCustomerMetrics | null> => {
  try {
    const ledger = await customerLedgerService.getLedger(contactId, {
      reportType: 'detailed',
      dateType: 'all',
    });
    const transactions = ledgerRowsToContactTransactions(ledger.rows);
    const total = ledger.metrics.dealership_sales;
    const avg = transactions.length > 0 ? total / transactions.length : 0;

    return {
      contact_id: contactId,
      total_purchases: total,
      average_order_value: avg,
      last_purchase_date: transactions[0]?.date || null,
      outstanding_balance: ledger.metrics.balance,
      credit_limit: ledger.metrics.credit_limit,
      currency: 'PHP',
    };
  } catch (err) {
    console.error('Error fetching customer metrics via local API:', err);
    return null;
  }
};

export const fetchCustomerTerms = async (sessionId: string): Promise<Array<ReturnType<typeof mapApiTermRow>>> => {
  try {
    const payload = await requestJson<ApiCustomerDetailResponse>(
      `${API_BASE_URL}/customer-database/${encodeURIComponent(String(sessionId))}?main_id=${encodeURIComponent(String(API_MAIN_ID))}`
    );
    const rows = Array.isArray(payload?.data?.terms_history) ? payload.data.terms_history : [];
    return rows.map(mapApiTermRow);
  } catch (err) {
    console.error('Error fetching customer terms via local API:', err);
    return [];
  }
};

// ---------------------------------------------------------------------------
// Province Summary (for Sales Map)
// ---------------------------------------------------------------------------

export interface ProvinceSummary {
  province: string;
  customer_count: number;
}

/**
 * Fetch customer counts grouped by province.
 * The API resolves province from `lprovince` first, then falls back to
 * matching the address text against the refprovince table.
 */
export const fetchProvinceSummary = async (): Promise<ProvinceSummary[]> => {
  try {
    const query = new URLSearchParams({ main_id: String(API_MAIN_ID) });
    const payload = await requestJson<{ ok?: boolean; data: { data: ProvinceSummary[] } | ProvinceSummary[] }>(
      `${API_BASE_URL}/customer-database/province-summary?${query.toString()}`
    );
    // The API wraps as { ok, data: { data: [...] } } — unwrap the double nesting
    const inner = payload?.data;
    if (Array.isArray(inner)) return inner;
    if (inner && typeof inner === 'object' && 'data' in inner && Array.isArray((inner as any).data)) {
      return (inner as any).data;
    }
    return [];
  } catch (err) {
    console.error('Error fetching province summary:', err);
    return [];
  }
};
