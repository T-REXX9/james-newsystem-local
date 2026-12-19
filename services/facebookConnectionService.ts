import { getLocalAuthSession } from './localAuthService';
import { throwLocalApiError } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

export type FacebookSecretStatus = {
  saved: boolean;
  last4: string | null;
};

/** Browser-safe view: secrets are never returned, only whether they are saved. */
export type FacebookConnectionView = {
  app_id: string;
  page_id: string;
  app_secret: FacebookSecretStatus;
  page_access_token: FacebookSecretStatus;
  verify_token: FacebookSecretStatus;
  updated_at: string | null;
};

/** Secrets left out of the payload keep their saved value on the server. */
export type FacebookConnectionUpdate = {
  app_id: string;
  page_id: string;
  app_secret?: string;
  page_access_token?: string;
  verify_token?: string;
};

const authHeaders = (): HeadersInit => {
  const session = getLocalAuthSession();
  return session?.token ? { Authorization: `Bearer ${session.token}` } : {};
};

const unwrapData = async <T,>(response: Response): Promise<T> => {
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || payload?.ok === false) {
    const error = payload?.error;
    const message = (typeof error === 'string' ? error : error?.message) || payload?.message || `API request failed (${response.status})`;
    throwLocalApiError(response.status, String(message));
  }
  return payload?.data as T;
};

export async function fetchFacebookConnection(): Promise<FacebookConnectionView> {
  const response = await fetch(`${API_BASE_URL}/facebook-connection`, {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  return unwrapData<FacebookConnectionView>(response);
}

export async function saveFacebookConnection(update: FacebookConnectionUpdate): Promise<FacebookConnectionView> {
  const response = await fetch(`${API_BASE_URL}/facebook-connection`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(update),
  });
  return unwrapData<FacebookConnectionView>(response);
}

/** Callback URL to paste into Meta → Messenger → Webhooks. */
export const messengerWebhookCallbackUrl = (origin: string): string => {
  const base = /^https?:\/\//i.test(API_BASE_URL) ? API_BASE_URL : `${origin}${API_BASE_URL}`;
  return `${base.replace(/\/+$/, '')}/webhooks/messenger`;
};
