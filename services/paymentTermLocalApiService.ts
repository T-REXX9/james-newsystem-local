import { getLocalAuthToken } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

export interface PaymentTermRecord {
  id: number;
  name: string;
}

const requestJson = async (url: string, init?: RequestInit): Promise<any> => {
  const headers = new Headers(init?.headers);
  const token = getLocalAuthToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }
  return response.json();
};

export const fetchPaymentTerms = async (search = ''): Promise<PaymentTermRecord[]> => {
  const query = new URLSearchParams({ main_id: String(API_MAIN_ID), search });
  const payload = await requestJson(`${API_BASE_URL}/payment-terms?${query.toString()}`);
  return payload?.data?.items || [];
};

export const createPaymentTerm = async (name: string): Promise<PaymentTermRecord> => {
  const payload = await requestJson(`${API_BASE_URL}/payment-terms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: API_MAIN_ID, name }),
  });
  return payload?.data;
};

export const updatePaymentTerm = async (termId: number, name: string): Promise<PaymentTermRecord> => {
  const payload = await requestJson(`${API_BASE_URL}/payment-terms/${termId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ main_id: API_MAIN_ID, name }),
  });
  return payload?.data;
};

export const deletePaymentTerm = async (termId: number): Promise<void> => {
  const query = new URLSearchParams({ main_id: String(API_MAIN_ID) });
  await requestJson(`${API_BASE_URL}/payment-terms/${termId}?${query.toString()}`, { method: 'DELETE' });
};
