import { getLocalAuthSession } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const PLAYBOOK_URL = `${API_BASE_URL}/daily-call-monitoring/call-playbook`;

/** Must match DailyCallQaRepository limits in the API. */
export const DAILY_CALL_QA_LIMITS = { folderName: 120, question: 500, answer: 4000 } as const;

/** Must match DailyCallQaAttachmentStore::MAX_BYTES and DailyCallQaRepository::MAX_ATTACHMENTS. */
export const DAILY_CALL_QA_ATTACHMENT_MAX_BYTES = 100 * 1024 * 1024;
export const DAILY_CALL_QA_ATTACHMENT_MAX_FILES = 10;
export const DAILY_CALL_QA_ATTACHMENT_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif,video/mp4,video/quicktime,video/webm,video/3gpp,.mov,.m4v,.3gp,application/pdf,.pdf';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm', '3gp']);

export type DailyCallQaAttachmentKind = 'image' | 'video' | 'pdf' | 'other';

export interface DailyCallQaAttachment {
  /** Stored file name on the API; what a save sends back. */
  filename: string;
  /** Original name shown to staff. */
  name: string;
  mime: string;
  bytes: number;
  url: string;
}

export interface DailyCallQaSubject {
  id: number;
  folderId: number;
  question: string;
  answer: string;
  attachments: DailyCallQaAttachment[];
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

const mapAttachment = (value: unknown): DailyCallQaAttachment => {
  const raw = asRecord(value);
  const filename = String(raw.filename ?? '');
  return {
    filename,
    name: String(raw.name ?? '') || filename,
    mime: String(raw.mime ?? ''),
    bytes: Number(raw.bytes ?? 0),
    url: String(raw.url ?? ''),
  };
};

export const mapDailyCallQaSubject = (value: unknown): DailyCallQaSubject => {
  const raw = asRecord(value);
  return {
    id: Number(raw.id ?? 0),
    folderId: Number(raw.folder_id ?? 0),
    question: String(raw.question ?? ''),
    answer: String(raw.answer ?? ''),
    attachments: (Array.isArray(raw.attachments) ? raw.attachments : []).map(mapAttachment).filter((item) => item.filename),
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

const attachmentPayload = (attachments: DailyCallQaAttachment[]) =>
  attachments.map(({ filename, name }) => ({ filename, name }));

export const createDailyCallQaSubject = async (folderId: number, question: string, answer: string, attachments: DailyCallQaAttachment[] = []) =>
  mapDailyCallQaSubject(await send(`${PLAYBOOK_URL}/subjects`, 'POST', { folder_id: folderId, question, answer, attachments: attachmentPayload(attachments) }));

export const updateDailyCallQaSubject = async (subjectId: number, question: string, answer: string, attachments: DailyCallQaAttachment[] = []) =>
  mapDailyCallQaSubject(await send(`${PLAYBOOK_URL}/subjects/${subjectId}`, 'PATCH', { question, answer, attachments: attachmentPayload(attachments) }));

export const deleteDailyCallQaSubject = (subjectId: number) =>
  send(`${PLAYBOOK_URL}/subjects/${subjectId}`, 'DELETE');

export const moveDailyCallQaSubject = (subjectId: number, direction: DailyCallQaMoveDirection) =>
  send(`${PLAYBOOK_URL}/subjects/${subjectId}/move`, 'POST', { direction });

const extensionOf = (name: string): string => {
  const clean = String(name || '').split(/[?#]/)[0];
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
};

export const getDailyCallQaAttachmentKind = (name: string, mime = ''): DailyCallQaAttachmentKind => {
  const type = mime.toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type === 'application/pdf') return 'pdf';
  const ext = extensionOf(name);
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (ext === 'pdf') return 'pdf';
  return 'other';
};

/** Returns a user-facing reason when the file cannot be attached, otherwise null. */
export const validateDailyCallQaAttachmentFile = (file: File): string | null => {
  const label = file.name || 'This file';
  if (getDailyCallQaAttachmentKind(file.name, file.type) === 'other') return `${label} is not a picture, video or PDF.`;
  if (file.size <= 0) return `${label} is empty.`;
  if (file.size > DAILY_CALL_QA_ATTACHMENT_MAX_BYTES) return `${label} is larger than 100 MB.`;
  return null;
};

const authHeaders = (extra?: Record<string, string>): Headers => {
  const headers = new Headers(extra);
  const token = getLocalAuthSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
};

/** Chunked upload so large videos are not limited by the server's PHP upload size. */
export const uploadDailyCallQaAttachment = async (
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {}
): Promise<DailyCallQaAttachment> => {
  const createResponse = await fetch(`${PLAYBOOK_URL}/attachment-uploads`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ filename: file.name, mime: file.type, bytes: file.size }),
    signal: options.signal,
  });
  if (!createResponse.ok) throw new Error(await parseApiErrorMessage(createResponse));
  const session = asRecord(asRecord(await createResponse.json()).data);
  const uploadId = String(session.upload_id || '');
  const chunkBytes = Number(session.chunk_bytes) || 1024 * 1024;
  if (!uploadId) throw new Error('The upload could not be started.');

  try {
    for (let offset = 0; offset < file.size; offset += chunkBytes) {
      const response = await fetch(`${PLAYBOOK_URL}/attachment-uploads/${uploadId}/chunks`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
        body: file.slice(offset, Math.min(offset + chunkBytes, file.size)),
        signal: options.signal,
      });
      if (!response.ok) throw new Error(await parseApiErrorMessage(response));
      const payload = asRecord(asRecord(await response.json()).data);
      options.onProgress?.(Math.min(1, Number(payload.bytes_received || 0) / file.size));
      if (payload.complete) return mapAttachment(payload);
    }
  } catch (error) {
    // Free the partial file on the server; ignore failures here.
    void fetch(`${PLAYBOOK_URL}/attachment-uploads/${uploadId}`, { method: 'DELETE', headers: authHeaders() }).catch(() => undefined);
    throw error;
  }
  throw new Error('The upload did not finish. Please attach the file again.');
};

/** Loads a saved attachment as a blob URL (the API needs the bearer token). Caller revokes it. */
export const loadDailyCallQaAttachmentBlobUrl = async (attachmentUrl: string, signal?: AbortSignal): Promise<string> => {
  const trimmed = String(attachmentUrl || '').trim();
  let absoluteUrl = trimmed;
  if (!trimmed.startsWith('http') && API_BASE_URL.startsWith('http')) {
    absoluteUrl = `${API_BASE_URL.replace(/\/api\/v1\/?$/, '')}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
  }
  const response = await fetch(absoluteUrl, { headers: authHeaders(), signal });
  if (!response.ok) throw new Error(`Unable to load attachment (${response.status})`);
  return URL.createObjectURL(await response.blob());
};
