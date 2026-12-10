import { getLocalAuthSession } from './localAuthService';
import { throwLocalApiError } from './localApiAuth';

const API_BASE_URL = (import.meta as any)?.env?.VITE_API_BASE_URL || '/api/v1';

export type CorporateDumpImportInfo = {
  supported_extensions: string[];
  max_bytes: number;
  chunk_max_bytes: number;
  safety: string;
};

export type FreightChargesBackupInfo = CorporateDumpImportInfo & { supported_extension: string };

export type ServerMaintenanceStatus = {
  database_name: string;
  backup_available: boolean;
  format: string;
  description: string;
  automatic_backup?: AutomaticBackupSettings;
  system_storage_path?: string;
  google_drive?: GoogleDriveBackupStatus | null;
  scheduler?: AutomaticBackupSchedulerStatus | null;
  corporate_dump_import?: CorporateDumpImportInfo;
  freight_charges_backup?: FreightChargesBackupInfo;
};

export type AutomaticBackupFrequency = 'daily' | 'weekly';

export type AutomaticBackupTarget = 'system_storage' | 'secondary_disk' | 'google_drive';

export type AutomaticBackupTargetStatus = {
  last_success_at?: string | null;
  last_failure_at?: string | null;
  last_failure_message?: string | null;
  last_location?: string | null;
};

export type AutomaticBackupSchedulerStatus = {
  installed: boolean;
  last_seen_at: string | null;
  run_requested_at: string | null;
  running_since: string | null;
};

export type GoogleDriveBackupStatus = {
  connected: boolean;
  client_id: string;
  has_client_secret: boolean;
  account_email: string | null;
  folder_name: string;
  connected_at: string | null;
  pending: {
    user_code: string;
    verification_url: string;
    expires_at: number;
    interval: number;
  } | null;
};

export type GoogleDriveConnectPoll = {
  state: 'pending' | 'connected' | 'denied' | 'expired' | 'idle';
  message?: string;
  google_drive: GoogleDriveBackupStatus;
};

export type AutomaticBackupSettings = {
  enabled: boolean;
  frequency: AutomaticBackupFrequency;
  weekly_days: number[];
  time: string;
  timezone: string;
  destination_path: string;
  system_storage_enabled: boolean;
  /** null on settings saved before case 191: a saved destination_path meant the disk was on. */
  secondary_disk_enabled: boolean | null;
  google_drive_enabled: boolean;
  target_status: Partial<Record<AutomaticBackupTarget, AutomaticBackupTargetStatus>>;
  retention_count: number;
  last_success_at: string | null;
  last_failure_at: string | null;
  last_failure_message: string | null;
  last_run_key: string | null;
};

export type BackupDestination = {
  id: string;
  label: string;
  path: string;
  /** false = drive is mounted but the server user cannot write to it yet */
  writable?: boolean;
};

export type CorporateDumpImportReport = {
  filename: string;
  bytes: number;
  import: {
    staging_database?: string;
    tables_merged: number;
    tables_skipped_missing: string[];
    tables_skipped_keyless: string[];
    tables_skipped_no_shared_columns: string[];
    affected_rows: number;
    rows_not_inserted: number;
    tables_with_uninserted_rows: string[];
    details: string[];
  };
};

export type FreightChargesRestoreReport = {
  filename: string;
  bytes: number;
  restore: {
    headers_inserted: number;
    headers_already_present: number;
    headers_conflicted: number;
    duplicate_source_headers: number;
    items_inserted: number;
    items_already_present: number;
    items_without_parent: number;
    items_skipped_conflict: number;
    row_ids_regenerated: boolean;
  };
};

const authHeaders = (): HeadersInit => {
  const session = getLocalAuthSession();
  return {
    ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
  };
};

const throwApiError = async (response: Response): Promise<never> => {
  let message = `API request failed (${response.status})`;
  try {
    const payload = await response.json();
    message = payload.error || payload.message || message;
  } catch {
    // ignore parse errors
  }
  throwLocalApiError(response.status, String(message));
};

const unwrapData = async <T,>(response: Response): Promise<T> => {
  if (!response.ok) {
    await throwApiError(response);
  }
  const payload = await response.json();
  if (payload.ok === false) {
    throw new Error(payload.error || payload.message || 'Request failed');
  }
  return payload.data as T;
};

type CorporateDumpImportStage = 'creating upload session' | 'uploading chunk' | 'starting import';

const logCorporateDumpImportResponse = async (
  stage: CorporateDumpImportStage,
  response: Response,
  context: Record<string, unknown>
): Promise<void> => {
  let responseBody: unknown = null;
  try {
    const rawBody = await response.clone().text();
    if (rawBody) {
      try {
        responseBody = JSON.parse(rawBody);
      } catch {
        responseBody = rawBody;
      }
    }
  } catch (error) {
    responseBody = error instanceof Error ? error.message : String(error);
  }

  const diagnostic = {
    stage,
    url: response.url,
    status: response.status,
    statusText: response.statusText,
    responseBody,
    ...context,
  };
  console.error(`[Server Maintenance] Corporate dump import request failed: ${JSON.stringify(diagnostic)}`);
};

const unwrapCorporateDumpImportData = async <T,>(
  stage: CorporateDumpImportStage,
  response: Response,
  context: Record<string, unknown>
): Promise<T> => {
  if (!response.ok) {
    await logCorporateDumpImportResponse(stage, response, context);
    return unwrapData<T>(response);
  }

  const payload = await response.json();
  if (payload.ok === false) {
    const diagnostic = {
      stage,
      url: response.url,
      payload,
      ...context,
    };
    console.error(`[Server Maintenance] Corporate dump import returned an error payload: ${JSON.stringify(diagnostic)}`);
    throw new Error(payload.error || payload.message || 'Request failed');
  }
  return payload.data as T;
};

export async function fetchServerMaintenanceStatus(): Promise<ServerMaintenanceStatus> {
  const response = await fetch(`${API_BASE_URL}/server-maintenance/status`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...authHeaders(),
    },
  });
  return unwrapData<ServerMaintenanceStatus>(response);
}

export async function fetchAutomaticBackupSettings(): Promise<AutomaticBackupSettings> {
  const response = await fetch(`${API_BASE_URL}/server-maintenance/automatic-backup`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...authHeaders(),
    },
  });
  return unwrapData<AutomaticBackupSettings>(response);
}

export async function saveAutomaticBackupSettings(
  settings: Partial<AutomaticBackupSettings> & {
    enabled: boolean;
    frequency: AutomaticBackupFrequency;
    time: string;
    destination_path: string;
    retention_count: number;
    weekly_days?: number[];
  }
): Promise<AutomaticBackupSettings> {
  const response = await fetch(`${API_BASE_URL}/server-maintenance/automatic-backup`, {
    method: 'PATCH',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(settings),
  });
  return unwrapData<AutomaticBackupSettings>(response);
}

export async function fetchBackupDestinations(): Promise<BackupDestination[]> {
  const response = await fetch(`${API_BASE_URL}/server-maintenance/backup-destinations`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...authHeaders(),
    },
  });
  const payload = await unwrapData<{ items: BackupDestination[] }>(response);
  return Array.isArray(payload.items) ? payload.items : [];
}

const postJson = async <T,>(path: string, method: 'POST' | 'DELETE', body?: unknown): Promise<T> => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return unwrapData<T>(response);
};

/** Queues a backup for the server's scheduler (runs within a minute, avoids request timeouts). */
export function queueAutomaticBackupRun(): Promise<{ status: 'queued'; scheduler: AutomaticBackupSchedulerStatus }> {
  return postJson('/server-maintenance/automatic-backup/run', 'POST', { queue: true });
}

export function startGoogleDriveConnect(clientId: string, clientSecret: string): Promise<GoogleDriveBackupStatus> {
  return postJson('/server-maintenance/google-drive/connect', 'POST', {
    client_id: clientId,
    client_secret: clientSecret,
  });
}

export function pollGoogleDriveConnect(): Promise<GoogleDriveConnectPoll> {
  return postJson('/server-maintenance/google-drive/connect/poll', 'POST', {});
}

export function disconnectGoogleDrive(): Promise<{
  google_drive: GoogleDriveBackupStatus;
  automatic_backup: AutomaticBackupSettings;
}> {
  return postJson('/server-maintenance/google-drive', 'DELETE');
}

const filenameFromDisposition = (value: string | null): string | null => {
  if (!value) return null;
  const utfMatch = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim());
    } catch {
      return utfMatch[1].trim();
    }
  }
  const plainMatch = value.match(/filename="?([^";]+)"?/i);
  return plainMatch?.[1]?.trim() || null;
};

export async function downloadFullDatabaseBackup(): Promise<{ filename: string; bytes: number }> {
  const response = await fetch(`${API_BASE_URL}/server-maintenance/database-backup`, {
    method: 'GET',
    headers: {
      Accept: 'application/gzip, application/json',
      ...authHeaders(),
    },
  });

  const contentType = String(response.headers.get('Content-Type') || '').toLowerCase();
  if (!response.ok || contentType.includes('application/json')) {
    await throwApiError(response);
  }

  const blob = await response.blob();
  if (!blob.size) {
    throw new Error('Database backup download was empty');
  }

  const filename =
    filenameFromDisposition(response.headers.get('Content-Disposition')) ||
    `database_full_${new Date().toISOString().replace(/[:.]/g, '-')}.sql.gz`;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return { filename, bytes: blob.size };
}

export async function downloadFreightChargesBackup(): Promise<{ filename: string; bytes: number }> {
  const response = await fetch(`${API_BASE_URL}/server-maintenance/freight-charges-backup`, {
    method: 'GET',
    headers: { Accept: 'application/gzip, application/json', ...authHeaders() },
  });
  const contentType = String(response.headers.get('Content-Type') || '').toLowerCase();
  if (!response.ok || contentType.includes('application/json')) await throwApiError(response);
  const blob = await response.blob();
  if (!blob.size) throw new Error('Freight Charges backup download was empty');
  const filename = filenameFromDisposition(response.headers.get('Content-Disposition')) || 'freight_charges.jsonl.gz';
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  return { filename, bytes: blob.size };
}

export async function restoreFreightChargesDumpFile(
  file: File,
  onProgress?: (progress: { uploadedBytes: number; totalBytes: number; phase: 'upload' | 'restore' }) => void
): Promise<FreightChargesRestoreReport> {
  if (!file.size) throw new Error('Selected Freight Charges dump is empty');
  if (!/\.jsonl\.gz$/i.test(file.name)) throw new Error('Only .jsonl.gz Freight Charges dumps are supported');
  const totalBytes = file.size;
  const base = `${API_BASE_URL}/server-maintenance/freight-charges-backup/uploads`;
  const createResponse = await fetch(base, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ filename: file.name, bytes: totalBytes }),
  });
  const session = await unwrapData<{ upload_id: string }>(createResponse);
  try {
    const chunkSize = 1024 * 1024;
    let uploadedBytes = 0;
    onProgress?.({ uploadedBytes, totalBytes, phase: 'upload' });
    while (uploadedBytes < totalBytes) {
      const buffer = await file.slice(uploadedBytes, uploadedBytes + chunkSize).arrayBuffer();
      const response = await fetch(`${base}/${encodeURIComponent(session.upload_id)}/chunks`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream', ...authHeaders() },
        body: buffer,
      });
      const progress = await unwrapData<{ bytes_received: number; bytes_expected: number; complete: boolean }>(response);
      if (progress.bytes_received <= uploadedBytes || progress.bytes_received > totalBytes) {
        throw new Error('Freight Charges dump upload returned invalid progress');
      }
      uploadedBytes = progress.bytes_received;
      onProgress?.({ uploadedBytes, totalBytes, phase: 'upload' });
    }
    onProgress?.({ uploadedBytes: totalBytes, totalBytes, phase: 'restore' });
    const restoreResponse = await fetch(`${base}/${encodeURIComponent(session.upload_id)}/restore`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({}),
    });
    return await unwrapData<FreightChargesRestoreReport>(restoreResponse);
  } catch (error) {
    try {
      await fetch(`${base}/${encodeURIComponent(session.upload_id)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json', ...authHeaders() },
      });
    } catch {
      // Preserve the restore error; the upload can be cleaned up server-side later.
    }
    throw error;
  }
}

export async function importCorporateDumpFile(
  file: File,
  options?: {
    chunkSize?: number;
    overwriteProductPrices?: boolean;
    onProgress?: (progress: { uploadedBytes: number; totalBytes: number; phase: 'upload' | 'import' }) => void;
  }
): Promise<CorporateDumpImportReport> {
  const totalBytes = file.size;
  if (!totalBytes) {
    throw new Error('Selected dump file is empty');
  }
  if (!/\.(sql|sql\.gz)$/i.test(file.name)) {
    throw new Error('Only .sql or .sql.gz dumps are supported');
  }

  console.info(`[Server Maintenance] Corporate dump import started: ${JSON.stringify({
    filename: file.name,
    bytes: totalBytes,
    apiBaseUrl: API_BASE_URL,
  })}`);

  const createResponse = await fetch(`${API_BASE_URL}/server-maintenance/corporate-dump/uploads`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify({
      filename: file.name,
      bytes: totalBytes,
    }),
  });
  const session = await unwrapCorporateDumpImportData<{
    upload_id: string;
    filename: string;
    bytes_expected: number;
  }>('creating upload session', createResponse, { filename: file.name, bytes: totalBytes });

  console.info(`[Server Maintenance] Corporate dump upload session created: ${JSON.stringify({
    filename: file.name,
    bytes: totalBytes,
    uploadId: session.upload_id,
  })}`);

  const chunkSize = Math.max(64 * 1024, Math.min(options?.chunkSize ?? 1024 * 1024, 2 * 1024 * 1024));
  let uploadedBytes = 0;
  options?.onProgress?.({ uploadedBytes, totalBytes, phase: 'upload' });

  while (uploadedBytes < totalBytes) {
    const chunk = file.slice(uploadedBytes, uploadedBytes + chunkSize);
    const buffer = await chunk.arrayBuffer();
    const response = await fetch(
      `${API_BASE_URL}/server-maintenance/corporate-dump/uploads/${encodeURIComponent(session.upload_id)}/chunks`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/octet-stream',
          ...authHeaders(),
        },
        body: buffer,
      }
    );
    const progress = await unwrapCorporateDumpImportData<{
      bytes_received: number;
      bytes_expected: number;
      complete: boolean;
    }>('uploading chunk', response, {
      filename: file.name,
      uploadId: session.upload_id,
      uploadedBytes,
      chunkBytes: buffer.byteLength,
    });
    uploadedBytes = progress.bytes_received;
    options?.onProgress?.({ uploadedBytes, totalBytes, phase: 'upload' });
  }

  options?.onProgress?.({ uploadedBytes: totalBytes, totalBytes, phase: 'import' });
  const importResponse = await fetch(
    `${API_BASE_URL}/server-maintenance/corporate-dump/uploads/${encodeURIComponent(session.upload_id)}/import`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ overwrite_product_prices: options?.overwriteProductPrices === true }),
    }
  );
  return unwrapCorporateDumpImportData<CorporateDumpImportReport>('starting import', importResponse, {
    filename: file.name,
    bytes: totalBytes,
    uploadId: session.upload_id,
  });
}
