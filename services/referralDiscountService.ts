// Case 195: referral discount settings (owner) and customer referrals (Sales Inquiry).
import { getLocalAuthSession } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

export type ReferralDiscountSettings = {
  name: string;
  percentage: number;
  validity_months: number;
  active: boolean;
};

export type ReferralStatus = 'waiting' | 'available' | 'used' | 'expired';

export type CustomerReferral = {
  id: number;
  referred_customer_id: string;
  referred_company: string;
  created_at: string;
  earned_date: string | null;
  expires_date: string | null;
  status: ReferralStatus;
  used_document_type: 'sales_order' | 'order_slip' | 'invoice' | null;
  used_document_no: string | null;
};

export const DEFAULT_REFERRAL_DISCOUNT_SETTINGS: ReferralDiscountSettings = {
  name: 'Referral Discount',
  percentage: 10,
  validity_months: 12,
  active: true,
};

const authHeaders = (json = false): Record<string, string> => {
  const token = getLocalAuthSession()?.token;
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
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
  return payload?.data;
};

const normalizeSettings = (data: any): ReferralDiscountSettings => ({
  name: String(data?.name || DEFAULT_REFERRAL_DISCOUNT_SETTINGS.name),
  percentage: Number(data?.percentage ?? DEFAULT_REFERRAL_DISCOUNT_SETTINGS.percentage),
  validity_months: Number(data?.validity_months ?? DEFAULT_REFERRAL_DISCOUNT_SETTINGS.validity_months),
  active: Boolean(data?.active),
});

export async function getReferralDiscountSettings(): Promise<ReferralDiscountSettings> {
  return normalizeSettings(await requestApi(`${API_BASE_URL}/referral-discount/settings`, { headers: authHeaders() }));
}

export async function updateReferralDiscountSettings(settings: ReferralDiscountSettings): Promise<ReferralDiscountSettings> {
  return normalizeSettings(await requestApi(`${API_BASE_URL}/referral-discount/settings`, {
    method: 'PATCH',
    headers: authHeaders(true),
    body: JSON.stringify(settings),
  }));
}

export async function listCustomerReferrals(
  customerId: string,
  inquiryRefno?: string
): Promise<{ settings: ReferralDiscountSettings; referrals: CustomerReferral[] }> {
  const query = new URLSearchParams({ customer_id: customerId });
  if (inquiryRefno) query.set('inquiry_refno', inquiryRefno);
  const data = await requestApi(`${API_BASE_URL}/customer-referrals?${query.toString()}`, { headers: authHeaders() });
  return {
    settings: normalizeSettings(data?.settings),
    referrals: Array.isArray(data?.referrals) ? data.referrals : [],
  };
}

export async function addCustomerReferral(referrerCustomerId: string, referredCustomerId: string): Promise<CustomerReferral> {
  return requestApi(`${API_BASE_URL}/customer-referrals`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ referrer_customer_id: referrerCustomerId, referred_customer_id: referredCustomerId }),
  });
}

export async function deleteCustomerReferral(referralId: number): Promise<void> {
  await requestApi(`${API_BASE_URL}/customer-referrals/${encodeURIComponent(String(referralId))}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
}
