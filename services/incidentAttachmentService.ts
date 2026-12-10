import { getLocalAuthSession } from './localAuthService';
import { parseApiErrorMessage } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';
const API_MAIN_ID = Number((import.meta as any)?.env?.VITE_MAIN_ID || 1);

/** Must match IncidentAttachmentStore::MAX_BYTES on the API. */
export const INCIDENT_ATTACHMENT_MAX_BYTES = 100 * 1024 * 1024;
export const INCIDENT_ATTACHMENT_MAX_FILES = 10;
export const INCIDENT_ATTACHMENT_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif,video/mp4,video/quicktime,video/webm,video/3gpp,.mov,.m4v,.3gp';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm', '3gp']);

export type IncidentAttachmentKind = 'image' | 'video' | 'other';

const resolveMainId = (): number => {
  const session = getLocalAuthSession();
  const dynamicMainId = Number(
    session?.context?.main_userid || session?.context?.user?.main_userid || session?.userProfile?.main_userid || 0
  );
  if (Number.isFinite(dynamicMainId) && dynamicMainId > 0) return dynamicMainId;
  return API_MAIN_ID || 1;
};

const authHeaders = (extra?: Record<string, string>): Headers => {
  const headers = new Headers(extra);
  const token = getLocalAuthSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
};

const extensionOf = (name: string): string => {
  const clean = String(name || '').split(/[?#]/)[0];
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
};

export const getIncidentAttachmentKind = (nameOrUrl: string, mime = ''): IncidentAttachmentKind => {
  const type = mime.toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  const ext = extensionOf(nameOrUrl);
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  return 'other';
};

/** Returns a user-facing reason when the file cannot be attached, otherwise null. */
export const validateIncidentAttachmentFile = (file: File): string | null => {
  if (getIncidentAttachmentKind(file.name, file.type) === 'other') {
    return `${file.name || 'This file'} is not a picture or video.`;
  }
  if (file.size <= 0) return `${file.name || 'This file'} is empty.`;
  if (file.size > INCIDENT_ATTACHMENT_MAX_BYTES) return `${file.name || 'This file'} is larger than 100 MB.`;
  return null;
};

export const isIncidentApiAttachment = (url: string): boolean => String(url || '').includes('/incident-attachments/');

/** Chunked upload so large phone videos are not limited by the server's PHP upload size. */
export const uploadIncidentAttachment = async (
  contactId: string,
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {}
): Promise<{ url: string; mime: string }> => {
  const mainId = resolveMainId();
  const createResponse = await fetch(`${API_BASE_URL}/daily-call-monitoring/incident-attachments/uploads`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ main_id: mainId, contact_id: contactId, filename: file.name, mime: file.type, bytes: file.size }),
    signal: options.signal,
  });
  if (!createResponse.ok) throw new Error(await parseApiErrorMessage(createResponse));
  const session = (await createResponse.json())?.data || {};
  const uploadId = String(session.upload_id || '');
  const chunkBytes = Number(session.chunk_bytes) || 1024 * 1024;
  if (!uploadId) throw new Error('The upload could not be started.');

  try {
    for (let offset = 0; offset < file.size; offset += chunkBytes) {
      const chunk = file.slice(offset, Math.min(offset + chunkBytes, file.size));
      const response = await fetch(
        `${API_BASE_URL}/daily-call-monitoring/incident-attachments/uploads/${uploadId}/chunks?main_id=${mainId}`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
          body: chunk,
          signal: options.signal,
        }
      );
      if (!response.ok) throw new Error(await parseApiErrorMessage(response));
      const payload = (await response.json())?.data || {};
      options.onProgress?.(Math.min(1, Number(payload.bytes_received || 0) / file.size));
      if (payload.complete) {
        return { url: String(payload.url || ''), mime: String(payload.mime || file.type) };
      }
    }
  } catch (error) {
    // Free the partial file on the server; ignore failures here.
    void fetch(`${API_BASE_URL}/daily-call-monitoring/incident-attachments/uploads/${uploadId}?main_id=${mainId}`, {
      method: 'DELETE',
      headers: authHeaders(),
    }).catch(() => undefined);
    throw error;
  }
  throw new Error('The upload did not finish. Please attach the file again.');
};

/** Loads a saved incident attachment as a blob URL (API files need the bearer token). */
export const resolveIncidentAttachmentDisplayUrl = async (attachmentUrl: string, signal?: AbortSignal): Promise<string> => {
  const trimmed = String(attachmentUrl || '').trim();
  if (!trimmed || !isIncidentApiAttachment(trimmed)) return trimmed;

  let absoluteUrl = trimmed;
  if (!trimmed.startsWith('http') && API_BASE_URL.startsWith('http')) {
    absoluteUrl = `${API_BASE_URL.replace(/\/api\/v1\/?$/, '')}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
  }
  const separator = absoluteUrl.includes('?') ? '&' : '?';
  const response = await fetch(`${absoluteUrl}${separator}main_id=${resolveMainId()}`, { headers: authHeaders(), signal });
  if (!response.ok) throw new Error(`Unable to load attachment (${response.status})`);
  return URL.createObjectURL(await response.blob());
};
