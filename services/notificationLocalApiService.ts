import {
  CreateNotificationInput,
  Notification,
  NotificationCategory,
  NotificationType,
  StandardNotificationPayload,
  UserProfile,
} from '../types';
import { getLocalAuthSession } from './localAuthService';

import { isAuthSessionEndedError, parseApiErrorMessage } from './localApiAuth';
const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const PROFILES_CACHE_TTL_MS = 60 * 1000;
const DEFAULT_NOTIFICATION_MAX_AGE_DAYS = 10;
const NOTIFICATION_API_RETRY_BACKOFF_MS = 2 * 60 * 1000;
const IS_DEV = Boolean((import.meta as any)?.env?.DEV);

let profilesCache: UserProfile[] | null = null;
let profilesCachedAt = 0;
let notificationApiRetryAt = 0;
let notificationApiLastFailureAt = 0;

export interface NotificationReadMetadataKey {
  entityType?: string;
  entityId?: string;
  refno?: string;
}

export interface NotificationBatchReadResult {
  success: boolean;
  updatedCount: number;
  updatedIds: string[];
  readAt?: string;
}

export interface NotifyWorkflowEventInput {
  title: string;
  message: string;
  type: NotificationType;
  action: string;
  status: string;
  entityType: string;
  entityId: string;
  actionUrl?: string;
  includeActor?: boolean;
  actorId?: string;
  actorRole?: string;
  targetRoles?: string[];
  targetUserIds?: string[];
  metadata?: Record<string, unknown>;
}

export interface NotificationRequestOptions {
  signal?: AbortSignal;
}

/** Narrow the bell list to one tab, job types (case 70) and the bell search. */
export interface NotificationListFilter {
  jobType?: string;
  /** Any of these job types (OR). */
  jobTypes?: string[];
  category?: NotificationCategory;
  /** Text in the title or message. */
  q?: string;
  /** Staff: actor ids, or names found in the message (OR together). */
  actorIds?: string[];
  actorNames?: string[];
  /** YYYY-MM-DD; a date also searches past the usual 10-day window. */
  dateFrom?: string;
  dateTo?: string;
}

/** Same filter in the API's parameter names. */
const filterToApi = (filter?: NotificationListFilter): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!filter) return out;
  const jobTypes = [...(filter.jobType ? [filter.jobType] : []), ...(filter.jobTypes || [])];
  if (jobTypes.length) out.job_type = jobTypes.join(',');
  if (filter.category) out.category = filter.category;
  if (filter.q?.trim()) out.q = filter.q.trim();
  if (filter.actorIds?.length) out.actor_id = filter.actorIds.join(',');
  if (filter.actorNames?.length) out.actor_name = filter.actorNames.join(',');
  if (filter.dateFrom) out.date_from = filter.dateFrom;
  if (filter.dateTo) out.date_to = filter.dateTo;
  return out;
};

export interface NotificationJobTypeSummary {
  category: NotificationCategory;
  job_type: string;
  total: number;
  unread: number;
  latest_at: string;
}

export interface NotificationApiAvailability {
  isReachable: boolean;
  retryAt: number | null;
  lastFailureAt: number | null;
}

const getUserContext = () => {
  const session = getLocalAuthSession();
  const userId = String(session?.userProfile?.id || session?.context?.user?.id || '').trim();
  const mainId = Number(session?.context?.main_userid || session?.context?.user?.main_userid || 0);

  return {
    session,
    userId,
    mainId: Number.isFinite(mainId) ? mainId : 0,
  };
};

const getAuthHeaders = (): HeadersInit => {
  const { session } = getUserContext();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  };

  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }

  return headers;
};

const getEffectiveUserId = (userId?: string): string => {
  const effectiveUserId = String(userId || getUserContext().userId || '').trim();
  if (!effectiveUserId) {
    throw new Error('A notification user context is required.');
  }
  return effectiveUserId;
};

const resolveErrorMessage = (error: unknown): string => {
  if (typeof error === 'string') {
    return error;
  }

  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message || '');
  }

  return '';
};

const isNotificationApiTransportError = (error: unknown): boolean => {
  const message = resolveErrorMessage(error);
  return /ECONNREFUSED|ERR_CONNECTION_REFUSED|Failed to fetch|fetch failed|Load failed|NetworkError/i.test(message);
};

const markNotificationApiReachable = (): void => {
  notificationApiRetryAt = 0;
  notificationApiLastFailureAt = 0;
};

const markNotificationApiTransportFailure = (error: unknown): boolean => {
  if (!IS_DEV || !isNotificationApiTransportError(error)) {
    return false;
  }

  const now = Date.now();
  notificationApiLastFailureAt = now;
  notificationApiRetryAt = now + NOTIFICATION_API_RETRY_BACKOFF_MS;
  return true;
};

export const getNotificationApiAvailability = (): NotificationApiAvailability => {
  const retryAt = notificationApiRetryAt > 0 ? notificationApiRetryAt : null;
  return {
    isReachable: retryAt === null || Date.now() >= retryAt,
    retryAt,
    lastFailureAt: notificationApiLastFailureAt > 0 ? notificationApiLastFailureAt : null,
  };
};

const extractApiData = <T>(result: unknown): T | undefined => {
  if (!result || typeof result !== 'object') {
    return undefined;
  }

  const outerData = (result as { data?: unknown }).data;
  if (outerData && typeof outerData === 'object' && 'data' in (outerData as Record<string, unknown>)) {
    return (outerData as { data?: T }).data;
  }

  return outerData as T | undefined;
};

export async function fetchNotifications(
  userId?: string,
  limit = 50,
  maxAgeDays = DEFAULT_NOTIFICATION_MAX_AGE_DAYS,
  options?: NotificationRequestOptions,
  filter?: NotificationListFilter
): Promise<Notification[]> {
  try {
    const effectiveUserId = getEffectiveUserId(userId);
    const params = new URLSearchParams({
      user_id: effectiveUserId,
      limit: String(limit),
      max_age_days: String(maxAgeDays),
    });
    Object.entries(filterToApi(filter)).forEach(([key, value]) => params.set(key, value));

    const response = await fetch(`${API_BASE_URL}/notifications?${params.toString()}`, {
      headers: getAuthHeaders(),
      signal: options?.signal,
    });
    markNotificationApiReachable();

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    const notifications = extractApiData<Notification[]>(result);
    return Array.isArray(notifications) ? notifications : [];
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      return [];
    }
    markNotificationApiTransportFailure(error);
    if (!isAuthSessionEndedError(error)) {
      console.error('Error fetching notifications:', error);
    }
    return [];
  }
}

export async function fetchNotificationJobTypes(
  userId?: string,
  maxAgeDays = DEFAULT_NOTIFICATION_MAX_AGE_DAYS,
  options?: NotificationRequestOptions
): Promise<NotificationJobTypeSummary[]> {
  try {
    const effectiveUserId = getEffectiveUserId(userId);
    const params = new URLSearchParams({
      user_id: effectiveUserId,
      max_age_days: String(maxAgeDays),
    });

    const response = await fetch(`${API_BASE_URL}/notifications/job-types?${params.toString()}`, {
      headers: getAuthHeaders(),
      signal: options?.signal,
    });
    markNotificationApiReachable();

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    const rows = extractApiData<NotificationJobTypeSummary[]>(result);
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      return [];
    }
    markNotificationApiTransportFailure(error);
    if (!isAuthSessionEndedError(error)) {
      console.error('Error fetching notification job types:', error);
    }
    return [];
  }
}

/** Unread count for each saved bell filter, in order; zeros when the API is unreachable. */
export async function fetchNotificationFilterCounts(
  userId: string | undefined,
  filters: NotificationListFilter[],
  options?: NotificationRequestOptions
): Promise<number[]> {
  if (filters.length === 0) return [];
  try {
    const response = await fetch(`${API_BASE_URL}/notifications/filter-counts`, {
      method: 'POST',
      headers: getAuthHeaders(),
      signal: options?.signal,
      body: JSON.stringify({ user_id: getEffectiveUserId(userId), filters: filters.map(filterToApi) }),
    });
    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }
    const counts = extractApiData<number[]>(await response.json());
    return filters.map((_, index) => Number(Array.isArray(counts) ? counts[index] : 0) || 0);
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError' && !isAuthSessionEndedError(error)) {
      console.error('Error fetching notification filter counts:', error);
    }
    return filters.map(() => 0);
  }
}

/** The signed-in user's saved bell searches (stored on the account). */
export async function fetchNotificationFavorites<T>(options?: NotificationRequestOptions): Promise<T[] | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/notifications/favorites`, {
      headers: getAuthHeaders(),
      signal: options?.signal,
    });
    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }
    const rows = extractApiData<T[]>(await response.json());
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError' && !isAuthSessionEndedError(error)) {
      console.error('Error fetching notification favourites:', error);
    }
    return null;
  }
}

/** Company accounts (owner and staff) the bell can search by; empty when unavailable. */
export async function fetchNotificationPeople(options?: NotificationRequestOptions): Promise<Array<{ id: string; name: string }>> {
  try {
    const response = await fetch(`${API_BASE_URL}/notifications/people`, {
      headers: getAuthHeaders(),
      signal: options?.signal,
    });
    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }
    const rows = extractApiData<Array<{ id: unknown; name: unknown }>>(await response.json());
    return Array.isArray(rows)
      ? rows.map((row) => ({ id: String(row.id ?? ''), name: String(row.name ?? '').trim() })).filter((row) => row.id && row.name)
      : [];
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError' && !isAuthSessionEndedError(error)) {
      console.error('Error fetching notification people:', error);
    }
    return [];
  }
}

/** Replaces the user's favourites; resolves to the saved list, or throws the API's message. */
export async function saveNotificationFavorites<T>(favorites: T[]): Promise<T[]> {
  const response = await fetch(`${API_BASE_URL}/notifications/favorites`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ favorites }),
  });
  if (!response.ok) {
    throw new Error(await parseApiErrorMessage(response));
  }
  const rows = extractApiData<T[]>(await response.json());
  return Array.isArray(rows) ? rows : favorites;
}

export async function createNotification(input: CreateNotificationInput): Promise<Notification | null> {
  try {
    const { mainId } = getUserContext();
    const response = await fetch(`${API_BASE_URL}/notifications`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        ...input,
        main_id: mainId > 0 ? mainId : undefined,
      }),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    return (result.data || result) as Notification;
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error creating notification:', error);
    }
    return null;
  }
}

export async function getUnreadCount(
  userId?: string,
  maxAgeDays = DEFAULT_NOTIFICATION_MAX_AGE_DAYS,
  options?: NotificationRequestOptions
): Promise<number> {
  try {
    const effectiveUserId = getEffectiveUserId(userId);
    const params = new URLSearchParams({
      user_id: effectiveUserId,
      max_age_days: String(maxAgeDays),
    });
    const response = await fetch(`${API_BASE_URL}/notifications/unread-count?${params.toString()}`, {
      headers: getAuthHeaders(),
      signal: options?.signal,
    });
    markNotificationApiReachable();

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    const payload = extractApiData<{ count?: unknown }>(result);
    return Number(payload?.count ?? 0);
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      return 0;
    }
    markNotificationApiTransportFailure(error);
    if (!isAuthSessionEndedError(error)) {
      console.error('Error fetching unread notification count:', error);
    }
    return 0;
  }
}

export async function markAsRead(notificationId: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    return true;
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error marking notification as read:', error);
    }
    return false;
  }
}

export async function markNotificationsAsReadByEntityKey(
  userId: string | undefined,
  key: NotificationReadMetadataKey
): Promise<NotificationBatchReadResult> {
  try {
    const effectiveUserId = getEffectiveUserId(userId);
    const response = await fetch(`${API_BASE_URL}/notifications/mark-by-entity-read`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        user_id: effectiveUserId,
        entity_type: key.entityType,
        entity_id: key.entityId,
        refno: key.refno,
      }),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    return (result.data || result) as NotificationBatchReadResult;
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error marking notifications as read by entity key:', error);
    }
    return {
      success: false,
      updatedCount: 0,
      updatedIds: [],
    };
  }
}

export async function markAllAsRead(userId?: string, filter?: NotificationListFilter): Promise<boolean> {
  try {
    const effectiveUserId = getEffectiveUserId(userId);
    const response = await fetch(`${API_BASE_URL}/notifications/mark-all-read`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        user_id: effectiveUserId,
        ...filterToApi(filter),
      }),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    return true;
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error marking all notifications as read:', error);
    }
    return false;
  }
}

export async function deleteNotification(notificationId: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/notifications/${encodeURIComponent(notificationId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    return true;
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error deleting notification:', error);
    }
    return false;
  }
}

export async function dispatchWorkflowNotification(input: NotifyWorkflowEventInput): Promise<Notification[]> {
  try {
    const session = getLocalAuthSession();
    const actorId = String(input.actorId || session?.userProfile?.id || session?.context?.user?.id || '').trim();
    const actorRole = String(
      input.actorRole ||
      session?.userProfile?.role ||
      session?.context?.user?.role_name ||
      session?.context?.user_type ||
      'Unknown'
    ).trim();

    const response = await fetch(`${API_BASE_URL}/notifications/workflow-dispatch`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        ...input,
        actorId,
        actorRole,
      }),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    return (result.data || result || []) as Notification[];
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error dispatching workflow notification:', error);
    }
    return [];
  }
}

export async function fetchNotificationProfiles(force = false): Promise<UserProfile[]> {
  if (!force && profilesCache && Date.now() - profilesCachedAt < PROFILES_CACHE_TTL_MS) {
    return profilesCache;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/profiles?page=1&per_page=500`, {
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    const result = await response.json();
    const profiles = ((result?.data?.data || result?.data || []) as UserProfile[]).map((profile) => ({
      ...profile,
      id: String(profile.id || ''),
      role: String(profile.role || ''),
    }));

    profilesCache = profiles;
    profilesCachedAt = Date.now();
    return profiles;
  } catch (error) {
    if (!isAuthSessionEndedError(error)) {
      console.error('Error fetching notification profiles:', error);
    }
    return [];
  }
}

const normalizeLookupValue = (value: unknown): string => String(value || '').trim().toLowerCase();

export async function resolveNotificationUserId(...candidates: Array<unknown>): Promise<string | null> {
  const directCandidate = candidates
    .map((value) => String(value || '').trim())
    .find((value) => /^\d+$/.test(value));

  if (directCandidate) {
    return directCandidate;
  }

  const lookups = candidates.map(normalizeLookupValue).filter(Boolean);
  if (lookups.length === 0) {
    return null;
  }

  const profiles = await fetchNotificationProfiles();
  const matched = profiles.find((profile) => {
    const role = normalizeLookupValue(profile.role);
    const email = normalizeLookupValue(profile.email);
    const fullName = normalizeLookupValue((profile as any).fullName || profile.full_name);

    return lookups.some((lookup) => lookup === email || lookup === fullName || lookup === role);
  });

  return matched?.id ? String(matched.id) : null;
}

export async function triggerInventoryAlertScan(): Promise<Notification[]> {
  try {
    const { mainId } = getUserContext();
    const response = await fetch(`${API_BASE_URL}/notifications/inventory-alerts/scan`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        main_id: mainId > 0 ? mainId : undefined,
      }),
    });
    markNotificationApiReachable();

    if (!response.ok) {
      throw new Error(await parseApiErrorMessage(response));
    }

    // Check if response is JSON before parsing
    const contentType = response.headers.get('content-type');
    if (!contentType?.includes('application/json')) {
      console.warn('Inventory alert scan returned non-JSON response:', contentType);
      return [];
    }

    const result = await response.json();
    return (result.data || result || []) as Notification[];
  } catch (error) {
    markNotificationApiTransportFailure(error);
    if (!isAuthSessionEndedError(error)) {
      console.error('Error scanning inventory alerts:', error);
    }
    return [];
  }
}

export const buildWorkflowNotificationMetadata = (
  payload: Partial<StandardNotificationPayload> & Record<string, unknown>
): Record<string, unknown> => payload;
