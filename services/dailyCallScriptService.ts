import { getLocalAuthSession } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';
import { DailyCallListNoteKey } from './dailyCallListNoteService';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

export type DailyCallScriptColorKey = 'green' | 'yellow' | 'purple' | 'white' | 'all';
export type DailyCallScriptListKey = DailyCallListNoteKey;

/** Script slots per Daily Call list. Prospects have no purchases, so they get one script. Must match the API. */
export const DAILY_CALL_SCRIPT_SLOTS: Record<DailyCallScriptListKey, readonly DailyCallScriptColorKey[]> = {
  priority: ['green', 'yellow', 'purple', 'white'],
  recovery: ['green', 'yellow', 'purple', 'white'],
  verified: ['all'],
  unverified: ['all'],
};
export const DAILY_CALL_SCRIPT_MAX_LENGTH = 4000;

export interface DailyCallScript {
  listKey: DailyCallScriptListKey;
  colorKey: DailyCallScriptColorKey;
  script: string;
  updatedAt: string;
  updatedByName: string;
}

export const dailyCallScriptSlotKey = (listKey: DailyCallScriptListKey, colorKey: DailyCallScriptColorKey) =>
  `${listKey}:${colorKey}`;

const isValidSlot = (listKey: string, colorKey: string): boolean =>
  Object.prototype.hasOwnProperty.call(DAILY_CALL_SCRIPT_SLOTS, listKey)
  && (DAILY_CALL_SCRIPT_SLOTS[listKey as DailyCallScriptListKey] as readonly string[]).includes(colorKey);

const request = async (url: string, init?: RequestInit): Promise<any> => {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = await response.json();
  if (!payload?.ok) throw new Error(payload?.error || 'API request failed');
  return payload.data;
};

const authHeaders = (): Record<string, string> => {
  const token = getLocalAuthSession()?.token;
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const mapScript = (raw: any): DailyCallScript | null => {
  const listKey = String(raw?.list_key ?? '');
  const colorKey = String(raw?.color_key ?? '');
  if (!isValidSlot(listKey, colorKey)) return null;
  return {
    listKey: listKey as DailyCallScriptListKey,
    colorKey: colorKey as DailyCallScriptColorKey,
    script: String(raw?.script ?? ''),
    updatedAt: String(raw?.updated_at ?? ''),
    updatedByName: String(raw?.updated_by_name ?? ''),
  };
};

/** Latest script per slot, keyed by `dailyCallScriptSlotKey`. */
export async function fetchDailyCallScripts(): Promise<Record<string, DailyCallScript>> {
  const payload = await request(`${API_BASE_URL}/daily-call-monitoring/call-scripts`, { headers: authHeaders() });
  const scripts: Record<string, DailyCallScript> = {};
  for (const raw of Array.isArray(payload?.scripts) ? payload.scripts : []) {
    const script = mapScript(raw);
    if (script) scripts[dailyCallScriptSlotKey(script.listKey, script.colorKey)] = script;
  }
  return scripts;
}

export async function saveDailyCallScript(
  listKey: DailyCallScriptListKey,
  colorKey: DailyCallScriptColorKey,
  script: string,
): Promise<DailyCallScript> {
  const payload = await request(`${API_BASE_URL}/daily-call-monitoring/call-scripts`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ list_key: listKey, color_key: colorKey, script }),
  });
  const saved = mapScript(payload);
  if (!saved) throw new Error('The saved script was not returned by the server.');
  return saved;
}
