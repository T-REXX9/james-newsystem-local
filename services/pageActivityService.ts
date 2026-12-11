import { requestLocalApi } from './localApiClient';
import { getLocalAuthSession } from './localAuthService';

export type PageVisitKind = 'open' | 'print';

export const recordPageVisit = async (
  moduleId: string,
  pageLabel: string,
  kind: PageVisitKind = 'open'
): Promise<void> => {
  if (!getLocalAuthSession()?.token) return;
  try {
    await requestLocalApi<unknown>('/page-visits', 'POST', { module_id: moduleId, page_label: pageLabel, kind });
  } catch {
    // Activity tracking must never surface errors to the user.
  }
};

export const recordHeartbeat = async (moduleId: string): Promise<void> => {
  if (!getLocalAuthSession()?.token) return;
  try {
    await requestLocalApi<unknown>('/page-visits/heartbeat', 'POST', { module_id: moduleId });
  } catch {
    // Activity tracking must never surface errors to the user.
  }
};
