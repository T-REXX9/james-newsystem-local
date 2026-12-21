import { getLocalAuthSession } from './localAuthService';
import { throwLocalApiError } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

/** Messenger allows up to 2000 characters per text message. */
export const MESSENGER_MAX_TEXT_LENGTH = 2000;

export type MessengerConversation = {
  id: number;
  customer_name: string | null;
  profile_pic: string | null;
  last_message_text: string;
  last_message_at: string | null;
  last_customer_message_at: string | null;
  /** Facebook allows normal replies until this time (24 hours after the customer's last message). */
  reply_window_ends_at: string | null;
  unread_count: number;
};

export type MessengerAttachment = {
  type: string;
  url: string | null;
};

export type MessengerMessage = {
  id: number;
  direction: 'in' | 'out';
  text: string | null;
  attachments: MessengerAttachment[];
  sent_at: string | null;
  sent_by_name: string | null;
};

export type MessengerConversationList = {
  connected: boolean;
  conversations: MessengerConversation[];
};

export type MessengerThread = {
  conversation: MessengerConversation;
  messages: MessengerMessage[];
};

const authHeaders = (): Record<string, string> => {
  const session = getLocalAuthSession();
  return session?.token ? { Authorization: `Bearer ${session.token}` } : {};
};

const unwrapData = async <T,>(response: Response): Promise<T> => {
  let payload: { ok?: boolean; data?: T; error?: string | { message?: string }; message?: string } | null = null;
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

export async function fetchMessengerConversations(search = ''): Promise<MessengerConversationList> {
  const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  const response = await fetch(`${API_BASE_URL}/messenger/conversations${query}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  return unwrapData<MessengerConversationList>(response);
}

export async function fetchMessengerThread(conversationId: number, afterId = 0): Promise<MessengerThread> {
  const query = afterId > 0 ? `?after_id=${afterId}` : '';
  const response = await fetch(`${API_BASE_URL}/messenger/conversations/${conversationId}/messages${query}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  return unwrapData<MessengerThread>(response);
}

export async function sendMessengerReply(conversationId: number, text: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/messenger/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ text }),
  });
  await unwrapData<{ sent: boolean }>(response);
}

export async function markMessengerConversationRead(conversationId: number): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/messenger/conversations/${conversationId}/read`, {
    method: 'POST',
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  await unwrapData<{ read: boolean }>(response);
}

/** True while Facebook still allows a normal reply. */
export const isReplyWindowOpen = (conversation: Pick<MessengerConversation, 'reply_window_ends_at'>, now = Date.now()): boolean => {
  if (!conversation.reply_window_ends_at) return false;
  const endsAt = Date.parse(conversation.reply_window_ends_at);
  return Number.isFinite(endsAt) && endsAt > now;
};
