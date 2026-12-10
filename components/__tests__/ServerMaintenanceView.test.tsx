import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ServerMaintenanceView from '../ServerMaintenanceView';

const fetchStatus = vi.fn();
const downloadBackup = vi.fn();
const fetchDestinations = vi.fn();
const saveAutomaticBackup = vi.fn();
const importCorporateDump = vi.fn();
const downloadFreightBackup = vi.fn();
const restoreFreightDump = vi.fn();
const addToast = vi.fn();
const queueRun = vi.fn();
const startDriveConnect = vi.fn();
const pollDriveConnect = vi.fn();
const disconnectDrive = vi.fn();

vi.mock('../../services/serverMaintenanceService', () => ({
  fetchServerMaintenanceStatus: (...args: unknown[]) => fetchStatus(...args),
  downloadFullDatabaseBackup: (...args: unknown[]) => downloadBackup(...args),
  fetchBackupDestinations: (...args: unknown[]) => fetchDestinations(...args),
  saveAutomaticBackupSettings: (...args: unknown[]) => saveAutomaticBackup(...args),
  importCorporateDumpFile: (...args: unknown[]) => importCorporateDump(...args),
  downloadFreightChargesBackup: (...args: unknown[]) => downloadFreightBackup(...args),
  restoreFreightChargesDumpFile: (...args: unknown[]) => restoreFreightDump(...args),
  queueAutomaticBackupRun: (...args: unknown[]) => queueRun(...args),
  startGoogleDriveConnect: (...args: unknown[]) => startDriveConnect(...args),
  pollGoogleDriveConnect: (...args: unknown[]) => pollDriveConnect(...args),
  disconnectGoogleDrive: (...args: unknown[]) => disconnectDrive(...args),
}));

vi.mock('../ToastProvider', () => ({
  useToast: () => ({ addToast }),
}));

describe('ServerMaintenanceView', () => {
  beforeEach(() => {
    fetchStatus.mockReset();
    downloadBackup.mockReset();
    fetchDestinations.mockReset();
    saveAutomaticBackup.mockReset();
    importCorporateDump.mockReset();
    downloadFreightBackup.mockReset();
    restoreFreightDump.mockReset();
    addToast.mockReset();
    queueRun.mockReset();
    startDriveConnect.mockReset();
    pollDriveConnect.mockReset();
    disconnectDrive.mockReset();
    fetchStatus.mockResolvedValue({
      database_name: 'topnotch_migrate',
      backup_available: true,
      format: 'sql.gz',
      description: 'Full logical dump of the application database.',
      corporate_dump_import: {
        supported_extensions: ['.sql', '.sql.gz'],
        max_bytes: 2147483648,
        chunk_max_bytes: 2097152,
        safety: 'Never drops or truncates live tables.',
      },
      automatic_backup: {
        enabled: false,
        frequency: 'daily',
        weekly_days: [],
        time: '02:00',
        timezone: 'Asia/Manila',
        destination_path: '',
        retention_count: 14,
        last_success_at: null,
        last_failure_at: null,
        last_failure_message: null,
        last_run_key: null,
      },
    });
    fetchDestinations.mockResolvedValue([
      { id: '/Volumes/USB', label: 'USB', path: '/Volumes/USB' },
    ]);
  });

  afterEach(cleanup);

  it('blocks non-master users', () => {
    render(<ServerMaintenanceView currentUser={{ id: '2', email: 'a@b.c', role: 'Company Owner', user_type: '2' } as any} />);
    expect(screen.getByRole('heading', { name: 'Master User access required' })).toBeInTheDocument();
  });

  it('lets the Master User download a full dump', async () => {
    const user = userEvent.setup();
    downloadBackup.mockResolvedValue({ filename: 'topnotch_migrate_full_20260101_120000.sql.gz', bytes: 2048 });

    render(
      <ServerMaintenanceView
        currentUser={{ id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any}
      />
    );

    expect(await screen.findByText('topnotch_migrate')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download full dump' }));

    await waitFor(() => {
      expect(downloadBackup).toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    });
  });

  it('lets the Master User download a Freight Charges dump', async () => {
    const user = userEvent.setup();
    downloadFreightBackup.mockResolvedValue({ filename: 'freight_charges.jsonl.gz', bytes: 2048 });
    render(<ServerMaintenanceView currentUser={{ id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any} />);
    await user.click(await screen.findByRole('button', { name: 'Download Freight Charges dump' }));
    await waitFor(() => {
      expect(downloadFreightBackup).toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    });
  });

  it('restores a Freight Charges dump and shows inserted row counts', async () => {
    const user = userEvent.setup();
    restoreFreightDump.mockResolvedValue({
      filename: 'freight.jsonl.gz',
      bytes: 1024,
      restore: {
        headers_inserted: 3,
        headers_already_present: 2,
        headers_conflicted: 1,
        duplicate_source_headers: 0,
        items_inserted: 4,
        items_already_present: 5,
        items_without_parent: 0,
        items_skipped_conflict: 0,
        row_ids_regenerated: true,
      },
    });
    render(<ServerMaintenanceView currentUser={{ id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any} />);
    expect(await screen.findByRole('heading', { name: 'Freight Charges backup and restore' })).toBeInTheDocument();
    const input = document.querySelector('input[accept=".jsonl.gz,application/gzip"]') as HTMLInputElement;
    const file = new File(['dump'], 'freight.jsonl.gz', { type: 'application/gzip' });
    await user.upload(input, file);
    await waitFor(() => expect(restoreFreightDump).toHaveBeenCalledWith(file, expect.any(Function)));
    expect(await screen.findByText(/Added 3 records and 4 item rows/)).toBeInTheDocument();
    expect(await screen.findByText(/Conflicts: 1 records/)).toBeInTheDocument();
  });

  it('blocks enabling Automatic Backup without a Backup Destination', async () => {
    const user = userEvent.setup();

    render(
      <ServerMaintenanceView
        currentUser={{ id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any}
      />
    );

    expect(await screen.findByText('Automatic Backup')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Enable Automatic Backup/i }));

    const saveButton = screen.getByRole('button', { name: 'Save Automatic Backup' });
    expect(saveButton).toBeDisabled();
    expect(saveAutomaticBackup).not.toHaveBeenCalled();
  });

  it('shows Automatic Backup failure banner', async () => {
    fetchStatus.mockResolvedValue({
      database_name: 'topnotch_migrate',
      backup_available: true,
      format: 'sql.gz',
      description: 'Full logical dump of the application database.',
      automatic_backup: {
        enabled: true,
        frequency: 'daily',
        weekly_days: [],
        time: '02:00',
        timezone: 'Asia/Manila',
        destination_path: '/Volumes/USB',
        retention_count: 14,
        last_success_at: null,
        last_failure_at: '2026-09-09T02:00:00+08:00',
        last_failure_message: 'Backup Destination is missing, unmounted, or not writable.',
        last_run_key: '2026-09-09T02:00',
      },
    });

    render(
      <ServerMaintenanceView
        currentUser={{ id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any}
      />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Backup Destination is missing, unmounted, or not writable.'
    );
  });

  it('shows corporate dump import and runs it for Master User', async () => {
    const user = userEvent.setup();
    importCorporateDump.mockResolvedValue({
      filename: 'corp.sql.gz',
      bytes: 1024,
      import: {
        tables_merged: 10,
        tables_skipped_missing: [],
        tables_skipped_keyless: [],
        tables_skipped_no_shared_columns: [],
        affected_rows: 42,
        rows_not_inserted: 0,
        tables_with_uninserted_rows: [],
        details: [],
      },
    });

    render(
      <ServerMaintenanceView
        currentUser={{ id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any}
      />
    );

    expect(await screen.findByRole('heading', { name: 'Merge database dump' })).toBeInTheDocument();
    expect(screen.getByText(/Never drops or truncates live tables/i)).toBeInTheDocument();
    const overwritePrices = screen.getByRole('checkbox', { name: 'Overwrite existing product prices from the dump' });
    expect(overwritePrices).not.toBeChecked();
    await user.click(overwritePrices);

    const fileInput = document.querySelector('input[accept=".sql,.gz,application/sql,application/gzip"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    const file = new File(['dump'], 'corp.sql.gz', { type: 'application/gzip' });
    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(importCorporateDump).toHaveBeenCalledWith(
        file,
        expect.objectContaining({ overwriteProductPrices: true })
      );
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    });
    expect(await screen.findByText(/Merged 10 tables/i)).toBeInTheDocument();
  });
  const master = { id: '1', email: 'owner@example.com', role: 'Master User', user_type: '1' } as any;
  const legacySettings = {
    enabled: false,
    frequency: 'daily',
    weekly_days: [],
    time: '02:00',
    timezone: 'Asia/Manila',
    destination_path: '',
    retention_count: 14,
    last_success_at: null,
    last_failure_at: null,
    last_failure_message: null,
    last_run_key: null,
  };
  const driveIdle = {
    connected: false,
    client_id: '',
    has_client_secret: false,
    account_email: null,
    folder_name: 'James System Backups',
    connected_at: null,
    pending: null,
  };

  it('case 191: saves backups to system storage, secondary disk, and shows per-location status', async () => {
    const user = userEvent.setup();
    fetchStatus.mockResolvedValue({
      database_name: 'topnotch_migrate',
      backup_available: true,
      format: 'sql.gz',
      description: 'Full dump.',
      system_storage_path: '/var/www/james-newsystem/api/storage/automatic-backups',
      google_drive: driveIdle,
      scheduler: { installed: true, last_seen_at: '2026-12-10T14:00:00+08:00', run_requested_at: null, running_since: null },
      automatic_backup: {
        ...legacySettings,
        destination_path: '/media/owner/BACKUP',
        target_status: {
          secondary_disk: { last_failure_at: '2026-12-10T02:00:00+08:00', last_failure_message: 'Backup Destination is missing, unmounted, or not writable.' },
        },
      },
    });
    fetchDestinations.mockResolvedValue([
      { id: '/media/owner/BACKUP', label: 'BACKUP', path: '/media/owner/BACKUP', writable: true },
      { id: '/media/owner/LOCKED', label: 'LOCKED', path: '/media/owner/LOCKED', writable: false },
    ]);
    saveAutomaticBackup.mockImplementation(async (settings) => ({ ...legacySettings, ...settings, target_status: {} }));

    render(<ServerMaintenanceView currentUser={master} />);

    expect(await screen.findByText('/var/www/james-newsystem/api/storage/automatic-backups')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /System storage/i })).toBeChecked();
    // Legacy saved destination_path keeps the secondary disk on.
    expect(screen.getByRole('checkbox', { name: /Secondary hard disk/i })).toBeChecked();
    expect(screen.getByRole('option', { name: /LOCKED .*server cannot write here/i })).toBeDisabled();
    expect(screen.getAllByText(/Backup Destination is missing, unmounted, or not writable/i).length).toBeGreaterThan(0);
    // Drive cannot be turned on until connected.
    expect(screen.getByRole('checkbox', { name: /Google Drive/i })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: /Enable Automatic Backup/i }));
    await user.click(screen.getByRole('button', { name: 'Save Automatic Backup' }));

    await waitFor(() => {
      expect(saveAutomaticBackup).toHaveBeenCalledWith(
        expect.objectContaining({
          enabled: true,
          system_storage_enabled: true,
          secondary_disk_enabled: true,
          google_drive_enabled: false,
          destination_path: '/media/owner/BACKUP',
        })
      );
    });
  });

  it('case 191: warns when the server scheduler is not installed and blocks Back up now', async () => {
    fetchStatus.mockResolvedValue({
      database_name: 'topnotch_migrate',
      backup_available: true,
      format: 'sql.gz',
      description: 'Full dump.',
      system_storage_path: '/srv/api/storage/automatic-backups',
      google_drive: driveIdle,
      scheduler: { installed: false, last_seen_at: null, run_requested_at: null, running_since: null },
      automatic_backup: legacySettings,
    });

    render(<ServerMaintenanceView currentUser={master} />);

    expect(await screen.findByText(/backup scheduler is not running on the server/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back up now/i })).toBeDisabled();
  });

  it('case 191: queues Back up now for the scheduler', async () => {
    const user = userEvent.setup();
    fetchStatus.mockResolvedValue({
      database_name: 'topnotch_migrate',
      backup_available: true,
      format: 'sql.gz',
      description: 'Full dump.',
      system_storage_path: '/srv/api/storage/automatic-backups',
      google_drive: driveIdle,
      scheduler: { installed: true, last_seen_at: '2026-12-10T14:00:00+08:00', run_requested_at: null, running_since: null },
      automatic_backup: legacySettings,
    });
    queueRun.mockResolvedValue({ status: 'queued', scheduler: { installed: true } });

    render(<ServerMaintenanceView currentUser={master} />);
    await user.click(await screen.findByRole('button', { name: /Back up now/i }));

    expect(queueRun).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: /Backing up/i })).toBeDisabled();
  });

  it('case 191: connects Google Drive with a device code', async () => {
    const user = userEvent.setup();
    fetchStatus.mockResolvedValue({
      database_name: 'topnotch_migrate',
      backup_available: true,
      format: 'sql.gz',
      description: 'Full dump.',
      system_storage_path: '/srv/api/storage/automatic-backups',
      google_drive: driveIdle,
      scheduler: { installed: true, last_seen_at: null, run_requested_at: null, running_since: null },
      automatic_backup: legacySettings,
    });
    startDriveConnect.mockResolvedValue({
      ...driveIdle,
      client_id: 'abc.apps.googleusercontent.com',
      has_client_secret: true,
      pending: { user_code: 'WXYZ-1234', verification_url: 'https://www.google.com/device', expires_at: 9999999999, interval: 5 },
    });

    render(<ServerMaintenanceView currentUser={master} />);
    await user.type(await screen.findByLabelText('OAuth Client ID'), 'abc.apps.googleusercontent.com');
    await user.type(screen.getByLabelText('Client secret'), 'shh');
    await user.click(screen.getByRole('button', { name: /Connect Google Drive/i }));

    expect(startDriveConnect).toHaveBeenCalledWith('abc.apps.googleusercontent.com', 'shh');
    expect(await screen.findByText('WXYZ-1234')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /google.com\/device/i })).toHaveAttribute('href', 'https://www.google.com/device');
  });
});
