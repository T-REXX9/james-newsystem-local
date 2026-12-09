import { getLocalAuthSession } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const PLAYBOOK_URL = `${API_BASE_URL}/daily-call-monitoring/call-playbook`;

/** Must match DailyCallQaRepository limits in the API. */
export const DAILY_CALL_QA_LIMITS = { folderName: 120, question: 500, answer: 4000 } as const;

export interface DailyCallQaSubject {
  id: number;
  folderId: number;
  question: string;
  answer: string;
  version: number;
  updatedAt: string;
  updatedByName: string;
  /** When the viewer read the current version; '' when unread or edited since. */
  readAt: string;
}

export interface DailyCallQaFolder {
  id: number;
  name: string;
  subjects: DailyCallQaSubject[];
}

export interface DailyCallQaStaffProgress {
  userId: number;
  name: string;
  /** Subject id → when this staff member read its current version. */
  reads: Record<number, string>;
}

export type DailyCallQaMoveDirection = 'up' | 'down';

type RawRecord = Record<string, unknown>;

const asRecord = (value: unknown): RawRecord => (value && typeof value === 'object' ? value as RawRecord : {});

const request = async (url: string, init?: RequestInit): Promise<unknown> => {
  const token = getLocalAuthSession()?.token;
  const headers: Record<string, string> = { ...(init?.body ? { 'Content-Type': 'application/json' } : {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) throw new Error(await parseApiErrorMessage(response));
  const payload = asRecord(await response.json());
  if (!payload.ok) throw new Error(String(payload.error || 'API request failed'));
  return payload.data;
};

const send = (url: string, method: string, body?: unknown) =>
  request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const mapDailyCallQaSubject = (value: unknown): DailyCallQaSubject => {
  const raw = asRecord(value);
  return {
    id: Number(raw.id ?? 0),
    folderId: Number(raw.folder_id ?? 0),
    question: String(raw.question ?? ''),
    answer: String(raw.answer ?? ''),
    version: Number(raw.version ?? 1),
    updatedAt: String(raw.updated_at ?? ''),
    updatedByName: String(raw.updated_by_name ?? ''),
    readAt: String(raw.read_at ?? ''),
  };
};

export async function fetchDailyCallQaPlaybook(): Promise<DailyCallQaFolder[]> {
  const data = asRecord(await request(PLAYBOOK_URL));
  const folders = Array.isArray(data.folders) ? data.folders : [];
  return folders.map((value) => {
    const raw = asRecord(value);
    return {
      id: Number(raw.id ?? 0),
      name: String(raw.name ?? ''),
      subjects: (Array.isArray(raw.subjects) ? raw.subjects : []).map(mapDailyCallQaSubject),
    };
  });
}

export async function fetchDailyCallQaProgress(): Promise<DailyCallQaStaffProgress[]> {
  const data = asRecord(await request(`${PLAYBOOK_URL}/progress`));
  const staff = Array.isArray(data.staff) ? data.staff : [];
  return staff.map((value) => {
    const raw = asRecord(value);
    const reads: Record<number, string> = {};
    for (const read of Array.isArray(raw.reads) ? raw.reads : []) {
      const entry = asRecord(read);
      reads[Number(entry.subject_id ?? 0)] = String(entry.read_at ?? '');
    }
    return { userId: Number(raw.user_id ?? 0), name: String(raw.name ?? ''), reads };
  });
}

export const markDailyCallQaSubjectRead = async (subjectId: number) =>
  mapDailyCallQaSubject(await send(`${PLAYBOOK_URL}/subjects/${subjectId}/read`, 'POST'));

export const createDailyCallQaFolder = async (name: string): Promise<DailyCallQaFolder> => {
  const raw = asRecord(await send(`${PLAYBOOK_URL}/folders`, 'POST', { name }));
  return { id: Number(raw.id ?? 0), name: String(raw.name ?? name), subjects: [] };
};

export const renameDailyCallQaFolder = (folderId: number, name: string) =>
  send(`${PLAYBOOK_URL}/folders/${folderId}`, 'PATCH', { name });

export const deleteDailyCallQaFolder = (folderId: number) =>
  send(`${PLAYBOOK_URL}/folders/${folderId}`, 'DELETE');

export const moveDailyCallQaFolder = (folderId: number, direction: DailyCallQaMoveDirection) =>
  send(`${PLAYBOOK_URL}/folders/${folderId}/move`, 'POST', { direction });

export const createDailyCallQaSubject = async (folderId: number, question: string, answer: string) =>
  mapDailyCallQaSubject(await send(`${PLAYBOOK_URL}/subjects`, 'POST', { folder_id: folderId, question, answer }));

export const updateDailyCallQaSubject = async (subjectId: number, question: string, answer: string) =>
  mapDailyCallQaSubject(await send(`${PLAYBOOK_URL}/subjects/${subjectId}`, 'PATCH', { question, answer }));

export const deleteDailyCallQaSubject = (subjectId: number) =>
  send(`${PLAYBOOK_URL}/subjects/${subjectId}`, 'DELETE');

export const moveDailyCallQaSubject = (subjectId: number, direction: DailyCallQaMoveDirection) =>
  send(`${PLAYBOOK_URL}/subjects/${subjectId}/move`, 'POST', { direction });
