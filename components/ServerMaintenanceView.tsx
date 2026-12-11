import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, DatabaseBackup, Download, FileUp, HardDrive, PlayCircle, RefreshCw, Save } from 'lucide-react';
import { UserProfile } from '../types';
import { isMasterUserType } from '../constants';
import {
  AutomaticBackupFrequency,
  AutomaticBackupSettings,
  BackupDestination,
  CorporateDumpImportReport,
  FreightChargesRestoreReport,
  GoogleDriveBackupStatus,
  downloadFreightChargesBackup,
  downloadFullDatabaseBackup,
  fetchBackupDestinations,
  fetchServerMaintenanceStatus,
  importCorporateDumpFile,
  queueAutomaticBackupRun,
  restoreFreightChargesDumpFile,
  saveAutomaticBackupSettings,
  ServerMaintenanceStatus,
} from '../services/serverMaintenanceService';
import { useToast } from './ToastProvider';
import AutomaticBackupTargets, { isSecondaryDiskOn } from './AutomaticBackupTargets';

import { shouldSuppressAuthError } from '../services/localApiAuth';
import { focusSelector, focusWhenReady } from '../utils/focusTarget';
interface ServerMaintenanceViewProps {
  currentUser: UserProfile | null;
  /** Deep link (Staff Activity): section to bring into view, e.g. 'automatic-backup'. */
  initialSection?: string;
}

const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
];

const defaultDraft = (): AutomaticBackupSettings => ({
  enabled: false,
  frequency: 'daily',
  weekly_days: [],
  time: '02:00',
  timezone: 'Asia/Manila',
  destination_path: '',
  system_storage_enabled: true,
  secondary_disk_enabled: null,
  google_drive_enabled: false,
  target_status: {},
  retention_count: 14,
  last_success_at: null,
  last_failure_at: null,
  last_failure_message: null,
  last_run_key: null,
});

const formatBytes = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
};

export const ServerMaintenanceView: React.FC<ServerMaintenanceViewProps> = ({ currentUser, initialSection }) => {
  const { addToast } = useToast();
  const [status, setStatus] = useState<ServerMaintenanceStatus | null>(null);
  const [destinations, setDestinations] = useState<BackupDestination[]>([]);
  const [draft, setDraft] = useState<AutomaticBackupSettings>(defaultDraft);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!initialSection || loading) return undefined;
    return focusWhenReady(() => document.querySelector(focusSelector(initialSection)), 3000);
  }, [initialSection, loading]);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [freightBusy, setFreightBusy] = useState(false);
  const [freightProgress, setFreightProgress] = useState('');
  const [freightReport, setFreightReport] = useState<FreightChargesRestoreReport | null>(null);
  const [freightDumpName, setFreightDumpName] = useState('');
  const [freightDragOver, setFreightDragOver] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [importReport, setImportReport] = useState<CorporateDumpImportReport | null>(null);
  const [selectedDumpName, setSelectedDumpName] = useState('');
  const [dumpDragOver, setDumpDragOver] = useState(false);
  const [overwriteProductPrices, setOverwriteProductPrices] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [googleDrive, setGoogleDrive] = useState<GoogleDriveBackupStatus | null | undefined>(undefined);
  const [runQueued, setRunQueued] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isMasterUserType(currentUser)) return;
    setLoading(true);
    setLoadError('');
    try {
      const [nextStatus, nextDestinations] = await Promise.all([
        fetchServerMaintenanceStatus(),
        fetchBackupDestinations(),
      ]);
      setStatus(nextStatus);
      setDestinations(nextDestinations);
      setGoogleDrive(nextStatus.google_drive ?? null);
      setDraft({ ...defaultDraft(), ...(nextStatus.automatic_backup || {}) });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      setLoadError(error instanceof Error ? error.message : 'Unable to load server maintenance status.');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const canEnable = useMemo(
    () =>
      (draft.system_storage_enabled && Boolean(status?.system_storage_path)) ||
      (isSecondaryDiskOn(draft) && draft.destination_path.trim() !== '') ||
      (draft.google_drive_enabled && Boolean(googleDrive?.connected)),
    [draft, status?.system_storage_path, googleDrive?.connected]
  );
  const scheduler = status?.scheduler ?? null;

  // A queued "Back up now" is picked up by the server's scheduler within a minute;
  // watch the status until it finishes, then show the result.
  useEffect(() => {
    if (!runQueued) return undefined;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchServerMaintenanceStatus();
        if (cancelled) return;
        setStatus(next);
        const sched = next.scheduler;
        if (!sched || sched.run_requested_at || sched.running_since) return;
        setRunQueued(false);
        const saved = next.automatic_backup;
        if (saved) setDraft((prev) => ({ ...prev, target_status: saved.target_status, last_success_at: saved.last_success_at, last_failure_at: saved.last_failure_at, last_failure_message: saved.last_failure_message }));
        addToast(
          saved?.last_failure_message
            ? { type: 'error', message: `Backup finished with problems: ${saved.last_failure_message}` }
            : { type: 'success', message: 'Backup finished.' }
        );
      } catch (error) {
        if (cancelled || shouldSuppressAuthError(error)) return;
      }
    }, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [runQueued, addToast]);

  if (!isMasterUserType(currentUser)) {
    return (
      <div className="grid h-full place-items-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-4 text-xl font-bold text-slate-900">Master User access required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Only the Master User can create and download a full database backup.
          </p>
        </div>
      </div>
    );
  }

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const result = await downloadFullDatabaseBackup();
      addToast({
        type: 'success',
        message: `Downloaded ${result.filename} (${formatBytes(result.bytes)}).`,
      });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to download database backup.',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleFreightDumpDownload = async () => {
    setFreightBusy(true);
    try {
      const result = await downloadFreightChargesBackup();
      addToast({ type: 'success', message: `Downloaded ${result.filename} (${formatBytes(result.bytes)}).` });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Unable to download Freight Charges dump.' });
    } finally {
      setFreightBusy(false);
    }
  };

  const handleFreightDumpRestore = async (file: File, input?: HTMLInputElement) => {
    setFreightBusy(true);
    setFreightProgress('Preparing upload…');
    setFreightDumpName(file.name);
    setFreightReport(null);
    try {
      const report = await restoreFreightChargesDumpFile(file, ({ uploadedBytes, totalBytes, phase }) => {
        setFreightProgress(phase === 'upload'
          ? `Uploading dump… ${totalBytes ? Math.round((uploadedBytes / totalBytes) * 100) : 0}%`
          : 'Restoring missing Freight Charges rows…');
      });
      setFreightReport(report);
      const inserted = report.restore.headers_inserted + report.restore.items_inserted;
      addToast({ type: 'success', message: `Restored ${inserted} missing Freight Charges rows from ${report.filename}.` });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Unable to restore Freight Charges dump.' });
    } finally {
      setFreightBusy(false);
      setFreightProgress('');
      if (input) input.value = '';
    }
  };

  const handleCorporateDumpImport = async (file: File, input?: HTMLInputElement) => {
    setSelectedDumpName(file.name);
    setImportReport(null);
    setImporting(true);
    setImportProgress('Preparing upload…');
    try {
      const report = await importCorporateDumpFile(file, {
        overwriteProductPrices,
        onProgress: ({ uploadedBytes, totalBytes, phase }) => {
          if (phase === 'upload') {
            const pct = totalBytes > 0 ? Math.round((uploadedBytes / totalBytes) * 100) : 0;
            setImportProgress(`Uploading dump… ${pct}%`);
            return;
          }
          setImportProgress('Merging rows into the live database…');
        },
      });
      setImportReport(report);
      addToast({
        type: report.import.rows_not_inserted > 0 ? 'warning' : 'success',
        message: `Merged ${report.filename}: ${report.import.affected_rows} rows added or updated; ${report.import.rows_not_inserted} rows not inserted.`,
      });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      const diagnostic = {
        filename: file.name,
        bytes: file.size,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      };
      console.error(`[Server Maintenance] Corporate dump import failed: ${JSON.stringify(diagnostic)}`);
      addToast({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to import corporate dump.',
      });
    } finally {
      setImporting(false);
      setImportProgress('');
      if (input) input.value = '';
    }
  };

  const handleFreightDumpDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setFreightDragOver(false);
    if (freightBusy || loading) return;
    const file = event.dataTransfer.files[0];
    if (file) void handleFreightDumpRestore(file);
  };

  const handleCorporateDumpDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDumpDragOver(false);
    if (importing || loading || freightBusy) return;
    const file = event.dataTransfer.files[0];
    if (file) void handleCorporateDumpImport(file);
  };

  const toggleWeekday = (day: number) => {
    setDraft((prev) => {
      const exists = prev.weekly_days.includes(day);
      const weekly_days = exists
        ? prev.weekly_days.filter((value) => value !== day)
        : [...prev.weekly_days, day].sort((a, b) => a - b);
      return { ...prev, weekly_days };
    });
  };

  const handleSaveAutomaticBackup = async () => {
    if (draft.enabled && !canEnable) {
      addToast({
        type: 'error',
        message: 'Turn on at least one backup location before enabling Automatic Backup.',
      });
      return;
    }
    setSaving(true);
    try {
      const saved = await saveAutomaticBackupSettings({
        enabled: draft.enabled,
        frequency: draft.frequency,
        weekly_days: draft.frequency === 'weekly' ? draft.weekly_days : [],
        time: draft.time,
        destination_path: draft.destination_path,
        system_storage_enabled: draft.system_storage_enabled,
        secondary_disk_enabled: isSecondaryDiskOn(draft),
        google_drive_enabled: draft.google_drive_enabled,
        retention_count: draft.retention_count,
      });
      setDraft({ ...defaultDraft(), ...saved });
      addToast({ type: 'success', message: 'Automatic Backup settings saved.' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to save Automatic Backup settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleBackupNow = async () => {
    try {
      await queueAutomaticBackupRun();
      setRunQueued(true);
      addToast({ type: 'success', message: 'Backup queued. It starts within a minute; you can keep working.' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Unable to start the backup.' });
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-slate-50 p-4 dark:bg-slate-950 md:p-6">
      <div className="mx-auto w-full max-w-4xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Maintenance / Profile</p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              <HardDrive className="h-7 w-7 text-blue-700" /> Server Maintenance
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Export a complete logical dump or merge missing rows from a database dump. Imports preserve existing records and report rows that were not added.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading || downloading || saving || importing || freightBusy}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> Refresh
          </button>
        </header>

        {draft.last_failure_message ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
            <p className="font-bold">Automatic Backup failure</p>
            <p className="mt-1">{draft.last_failure_message}</p>
            {draft.last_failure_at ? (
              <p className="mt-2 text-xs text-rose-700">Last failure: {draft.last_failure_at}</p>
            ) : null}
          </div>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                <DatabaseBackup className="h-5 w-5 text-blue-700" />
                <h2 className="text-lg font-bold">Full database backup</h2>
              </div>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                {status?.description ||
                  'Exports schema, data, routines, triggers, and events as a compressed SQL dump (.sql.gz).'}
              </p>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-semibold text-slate-500">Database</dt>
                  <dd className="mt-1 font-bold text-slate-900 dark:text-white">
                    {loading && !status ? 'Loading…' : status?.database_name || 'Unavailable'}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-500">Download format</dt>
                  <dd className="mt-1 font-bold text-slate-900 dark:text-white">
                    {status?.format || 'sql.gz'}
                  </dd>
                </div>
              </dl>
              {loadError ? (
                <p className="mt-4 text-sm font-medium text-rose-600" role="alert">
                  {loadError}
                </p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={downloading || loading || !status?.backup_available}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className={downloading ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} />
              {downloading ? 'Preparing backup…' : 'Download full dump'}
            </button>
          </div>
          {downloading ? (
            <p className="mt-4 text-sm text-slate-500">
              Building the dump can take a while on large databases. Keep this tab open until the download starts.
            </p>
          ) : null}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                <DatabaseBackup className="h-5 w-5 text-blue-700" />
                <h2 className="text-lg font-bold">Freight Charges backup and restore</h2>
              </div>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Download this file from the source server, then restore it on the destination. It includes Freight Charges records and item rows; restore adds missing rows with new internal IDs and leaves existing rows and customer ledger entries untouched.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleFreightDumpDownload()}
              disabled={freightBusy || loading}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className={freightBusy ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} />
              Download Freight Charges dump
            </button>
          </div>
          <div
            onDragEnter={(event) => {
              event.preventDefault();
              if (!freightBusy && !loading) setFreightDragOver(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFreightDragOver(false);
            }}
            onDrop={handleFreightDumpDrop}
            className={`mt-5 flex min-w-0 flex-col items-start gap-3 rounded-xl border border-dashed p-4 transition-colors sm:flex-row sm:items-center ${freightDragOver ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40' : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950/50'} ${freightBusy || loading ? 'opacity-60' : ''}`}
          >
            <label className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
              <input
                type="file"
                accept=".jsonl.gz,application/gzip"
                className="sr-only"
                disabled={freightBusy || loading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFreightDumpRestore(file, event.currentTarget);
                }}
              />
              <FileUp className="h-4 w-4" />
              Choose Freight Charges dump to restore…
            </label>
            <p className="min-w-0 break-all text-sm text-slate-500 dark:text-slate-400">
              {freightDumpName ? <span className="font-semibold text-slate-700 dark:text-slate-200">{freightDumpName} · </span> : null}
              or drop a .jsonl.gz file here
            </p>
          </div>
          {freightBusy ? <p className="mt-4 text-sm text-slate-500" role="status">{freightProgress || 'Freight Charges operation in progress… Keep this tab open.'}</p> : null}
          {freightReport ? (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-bold">Restore report: {freightReport.filename} ({formatBytes(freightReport.bytes)})</p>
              <p className="mt-1">Added {freightReport.restore.headers_inserted} records and {freightReport.restore.items_inserted} item rows. Internal row IDs were regenerated.</p>
              <p className="mt-1">Already present: {freightReport.restore.headers_already_present} records, {freightReport.restore.items_already_present} item rows. Conflicts: {freightReport.restore.headers_conflicted} records and {freightReport.restore.items_skipped_conflict} related item rows.</p>
              {freightReport.restore.items_without_parent > 0 ? <p className="mt-1">Orphan item rows without a matching Freight Charges record were restored: {freightReport.restore.items_without_parent}.</p> : null}
              {freightReport.restore.duplicate_source_headers > 0 ? <p className="mt-1">Duplicate source record references skipped: {freightReport.restore.duplicate_source_headers}.</p> : null}
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <FileUp className="h-5 w-5 text-blue-700" />
            <h2 className="text-lg font-bold">Merge database dump</h2>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {status?.corporate_dump_import?.safety ||
              'Loads a .sql / .sql.gz dump into temporary staging, then adds missing rows to matching tables. Existing records are preserved unless you choose to overwrite product prices. This is a merge, not a full database replacement; rows blocked by key conflicts are reported. It never drops, truncates, or deletes live data.'}
          </p>

          <label className="mt-4 flex items-start gap-3 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={overwriteProductPrices}
              onChange={(event) => setOverwriteProductPrices(event.target.checked)}
              disabled={importing || loading || freightBusy}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-700"
            />
            <span>Overwrite existing product prices from the dump</span>
          </label>

          <div
            onDragEnter={(event) => {
              event.preventDefault();
              if (!importing && !loading && !freightBusy) setDumpDragOver(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDumpDragOver(false);
            }}
            onDrop={handleCorporateDumpDrop}
            className={`mt-5 flex min-w-0 flex-col items-start gap-3 rounded-xl border border-dashed p-4 transition-colors sm:flex-row sm:items-center ${dumpDragOver ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40' : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950/50'} ${importing || loading || freightBusy ? 'opacity-60' : ''}`}
          >
            <label className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
              <input
                type="file"
                accept=".sql,.gz,application/sql,application/gzip"
                className="sr-only"
                disabled={importing || loading || freightBusy}
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  if (file) void handleCorporateDumpImport(file, input);
                }}
              />
              Choose .sql / .sql.gz…
            </label>
            <p className="min-w-0 break-all text-sm text-slate-500 dark:text-slate-400">
              {selectedDumpName ? <span className="font-semibold text-slate-700 dark:text-slate-200">{selectedDumpName} · </span> : null}
              or drop a .sql / .sql.gz file here
            </p>
          </div>

          {importing ? (
            <p className="mt-4 text-sm text-slate-500" role="status">
              {importProgress || 'Import in progress… Keep this tab open.'}
            </p>
          ) : null}

          {importReport ? (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-bold">
                Last import: {importReport.filename} ({formatBytes(importReport.bytes)})
              </p>
              <p className="mt-1">
                Merged {importReport.import.tables_merged} tables · rows added or updated {importReport.import.affected_rows}
              </p>
              {importReport.import.rows_not_inserted > 0 ? (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950" role="status">
                  <p className="font-bold">{importReport.import.rows_not_inserted} dump rows were not inserted.</p>
                  <p className="mt-1 text-xs">These rows may already exist or may have a key conflict. Review the table counts below before treating this merge as complete.</p>
                  {importReport.import.tables_with_uninserted_rows.length > 0 ? (
                    <p className="mt-1 text-xs">{importReport.import.tables_with_uninserted_rows.join(', ')}</p>
                  ) : null}
                </div>
              ) : null}
              {importReport.import.tables_skipped_missing.length > 0 ? (
                <p className="mt-2 text-xs">
                  Skipped missing tables: {importReport.import.tables_skipped_missing.join(', ')}
                </p>
              ) : null}
              {importReport.import.tables_skipped_keyless.length > 0 ? (
                <p className="mt-1 text-xs">
                  Skipped keyless tables: {importReport.import.tables_skipped_keyless.join(', ')}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section data-focus-id="automatic-backup" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <CalendarClock className="h-5 w-5 text-blue-700" />
            <h2 className="text-lg font-bold">Automatic Backup</h2>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            One recurring Full Database Dump schedule. Times use Philippine Standard Time (Asia/Manila). Files are stored as{' '}
            <code className="break-all rounded bg-slate-100 px-1 text-xs dark:bg-slate-800">
              backups/YYYY/MM/{'{dbname}'}_full_YYYYMMDD_HHMM.sql.gz
            </code>{' '}
            on each backup location. If the server is off at the set time, the backup runs once it is back on that day.
          </p>

          {status && scheduler && !scheduler.installed ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100" role="alert">
              <p className="font-bold">The backup scheduler is not running on the server</p>
              <p className="mt-1 text-xs">
                Scheduled and “Back up now” backups will not run until it is installed. Run{' '}
                <code className="rounded bg-amber-100 px-1 dark:bg-amber-900">./setup.sh -productionupdate</code> on the server.
                {scheduler.last_seen_at ? ` Last seen: ${scheduler.last_seen_at}.` : ''}
              </p>
            </div>
          ) : null}

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="flex items-center gap-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => setDraft((prev) => ({ ...prev, enabled: event.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Enable Automatic Backup
            </label>

            <label className="block text-sm">
              <span className="font-semibold text-slate-500">Frequency</span>
              <select
                value={draft.frequency}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    frequency: event.target.value as AutomaticBackupFrequency,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>

            <label className="block text-sm">
              <span className="font-semibold text-slate-500">Time (PST)</span>
              <input
                type="time"
                value={draft.time}
                onChange={(event) => setDraft((prev) => ({ ...prev, time: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="block text-sm">
              <span className="font-semibold text-slate-500">Keep last N backups</span>
              <input
                type="number"
                min={1}
                max={365}
                value={draft.retention_count}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    retention_count: Number(event.target.value) || 1,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

          </div>

          {draft.frequency === 'weekly' ? (
            <div className="mt-4">
              <p className="text-sm font-semibold text-slate-500">Weekdays</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {WEEKDAY_OPTIONS.map((day) => {
                  const active = draft.weekly_days.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleWeekday(day.value)}
                      className={`rounded-lg px-3 py-1.5 text-sm font-bold ${
                        active
                          ? 'bg-blue-700 text-white'
                          : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <AutomaticBackupTargets
            draft={draft}
            onChange={(changes) => setDraft((prev) => ({ ...prev, ...changes }))}
            destinations={destinations}
            systemStoragePath={status?.system_storage_path}
            googleDrive={googleDrive}
            onGoogleDriveChange={setGoogleDrive}
            onGoogleDriveDisconnected={(nextDrive, saved) => {
              setGoogleDrive(nextDrive);
              setDraft((prev) => ({ ...prev, google_drive_enabled: saved.google_drive_enabled }));
            }}
          />

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {draft.last_success_at ? `Last success: ${draft.last_success_at}` : 'No successful Automatic Backup yet.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleBackupNow()}
                disabled={runQueued || loading || saving || Boolean(scheduler && !scheduler.installed)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <PlayCircle className={runQueued ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} />
                {runQueued ? 'Backing up…' : 'Back up now'}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAutomaticBackup()}
                disabled={saving || loading || (draft.enabled && !canEnable)}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-700 dark:hover:bg-blue-800"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save Automatic Backup'}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default ServerMaintenanceView;
