import { getLocalAuthSession } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

export const DAILY_CALL_LIST_NOTE_KEYS = ['priority', 'recovery', 'verified', 'unverified'] as const;
export type DailyCallListNoteKey = (typeof DAILY_CALL_LIST_NOTE_KEYS)[number];
export const DAILY_CALL_LIST_NOTE_MAX_LENGTH = 2000;

export interface DailyCallListNote {
  listKey: DailyCallListNoteKey;
  note: string;
  updatedAt: string;
  updatedByName: string;
}

export const isDailyCallListNoteKey = (value: string): value is DailyCallListNoteKey =>
  (DAILY_CALL_LIST_NOTE_KEYS as readonly string[]).includes(value);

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

const mapNote = (raw: any): DailyCallListNote | null => {
  const listKey = String(raw?.list_key ?? '');
  if (!isDailyCallListNoteKey(listKey)) return null;
  return {
    listKey,
    note: String(raw?.note ?? ''),
    updatedAt: String(raw?.updated_at ?? ''),
    updatedByName: String(raw?.updated_by_name ?? ''),
  };
};

export async function fetchDailyCallListNotes(): Promise<Partial<Record<DailyCallListNoteKey, DailyCallListNote>>> {
  const payload = await request(`${API_BASE_URL}/daily-call-monitoring/list-notes`, { headers: authHeaders() });
  const notes: Partial<Record<DailyCallListNoteKey, DailyCallListNote>> = {};
  for (const raw of Array.isArray(payload?.notes) ? payload.notes : []) {
    const note = mapNote(raw);
    if (note) notes[note.listKey] = note;
  }
  return notes;
}

export async function saveDailyCallListNote(listKey: DailyCallListNoteKey, note: string): Promise<DailyCallListNote> {
  const payload = await request(`${API_BASE_URL}/daily-call-monitoring/list-notes`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ list_key: listKey, note }),
  });
  const saved = mapNote(payload);
  if (!saved) throw new Error('The saved note was not returned by the server.');
  return saved;
}
