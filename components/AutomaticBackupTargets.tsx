import React, { useEffect, useRef, useState } from 'react';
import { Cloud, ExternalLink, HardDrive, Server, Unplug } from 'lucide-react';
import {
  AutomaticBackupSettings,
  AutomaticBackupTarget,
  AutomaticBackupTargetStatus,
  BackupDestination,
  GoogleDriveBackupStatus,
  disconnectGoogleDrive,
  pollGoogleDriveConnect,
  startGoogleDriveConnect,
} from '../services/serverMaintenanceService';
import { useToast } from './ToastProvider';
import { shouldSuppressAuthError } from '../services/localApiAuth';

export const isSecondaryDiskOn = (settings: AutomaticBackupSettings): boolean =>
  settings.secondary_disk_enabled ?? settings.destination_path.trim() !== '';

const inputClass =
  'mt-1 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white';

const TargetStatusLine: React.FC<{ status?: AutomaticBackupTargetStatus }> = ({ status }) => {
  if (!status?.last_success_at && !status?.last_failure_message) {
    return <p className="mt-2 text-xs text-slate-500">No backup saved here yet.</p>;
  }
  return (
    <div className="mt-2 space-y-1 text-xs">
      {status.last_success_at ? (
        <p className="break-words text-emerald-700 dark:text-emerald-400">
          Last saved: {status.last_success_at}
          {status.last_location ? <span className="text-slate-500"> · {status.last_location}</span> : null}
        </p>
      ) : null}
      {status.last_failure_message ? (
        <p className="break-words text-rose-700 dark:text-rose-400" role="status">
          Last failure{status.last_failure_at ? ` (${status.last_failure_at})` : ''}: {status.last_failure_message}
        </p>
      ) : null}
    </div>
  );
};

type TargetRowProps = {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  checkboxDisabled?: boolean;
  onToggle: (checked: boolean) => void;
  status?: AutomaticBackupTargetStatus;
  children?: React.ReactNode;
};

const TargetRow: React.FC<TargetRowProps> = ({
  icon,
  title,
  description,
  checked,
  checkboxDisabled,
  onToggle,
  status,
  children,
}) => (
  <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        checked={checked}
        disabled={checkboxDisabled}
        onChange={(event) => onToggle(event.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-700 disabled:opacity-50"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          {icon}
          {title}
        </span>
        <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">{description}</span>
      </span>
    </label>
    <div className="pl-7">
      {children}
      <TargetStatusLine status={status} />
    </div>
  </div>
);

type GoogleDrivePanelProps = {
  status: GoogleDriveBackupStatus | null | undefined;
  onStatusChange: (status: GoogleDriveBackupStatus) => void;
  onDisconnected: (status: GoogleDriveBackupStatus, settings: AutomaticBackupSettings) => void;
};

const GoogleDrivePanel: React.FC<GoogleDrivePanelProps> = ({ status, onStatusChange, onDisconnected }) => {
  const { addToast } = useToast();
  const [clientId, setClientId] = useState(status?.client_id ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    if (status?.client_id) setClientId((current) => current || status.client_id);
  }, [status?.client_id]);

  const pending = status?.pending ?? null;
  const pollSeconds = Math.max(5, pending?.interval ?? 5);

  useEffect(() => {
    if (!pending) return undefined;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const result = await pollGoogleDriveConnect();
        if (cancelled) return;
        if (result.state === 'pending') return;
        onStatusChangeRef.current(result.google_drive);
        if (result.state === 'connected') {
          addToast({ type: 'success', message: 'Google Drive connected.' });
        } else if (result.message) {
          addToast({ type: 'error', message: result.message });
        }
      } catch (error) {
        if (cancelled || shouldSuppressAuthError(error)) return;
        addToast({ type: 'error', message: error instanceof Error ? error.message : 'Google sign-in check failed.' });
      }
    }, pollSeconds * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pending?.user_code, pollSeconds, addToast]);

  if (status === null || status === undefined) {
    return <p className="mt-3 text-xs text-amber-700">Google Drive backup is not available on this server.</p>;
  }

  const handleConnect = async () => {
    setBusy(true);
    try {
      const next = await startGoogleDriveConnect(clientId, clientSecret);
      setClientSecret('');
      onStatusChange(next);
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Unable to start Google sign-in.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Disconnect Google Drive? Backups already in Drive stay there.')) return;
    setBusy(true);
    try {
      const result = await disconnectGoogleDrive();
      onDisconnected(result.google_drive, result.automatic_backup);
      addToast({ type: 'success', message: 'Google Drive disconnected.' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Unable to disconnect Google Drive.' });
    } finally {
      setBusy(false);
    }
  };

  if (status.connected) {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-950">
        <p className="min-w-0 break-words text-slate-700 dark:text-slate-300">
          Connected{status.account_email ? <> as <span className="font-semibold">{status.account_email}</span></> : null}
          {' '}· folder <span className="font-semibold">{status.folder_name}</span>
        </p>
        <button
          type="button"
          onClick={() => void handleDisconnect()}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Unplug className="h-3.5 w-3.5" /> Disconnect
        </button>
      </div>
    );
  }

  if (pending) {
    return (
      <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">
        <p>
          Open{' '}
          <a
            href={pending.verification_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-bold underline"
          >
            {pending.verification_url.replace(/^https?:\/\//, '')} <ExternalLink className="h-3.5 w-3.5" />
          </a>{' '}
          on any device, sign in with the Google account that should hold the backups, and enter this code:
        </p>
        <p className="mt-2 select-all font-mono text-2xl font-extrabold tracking-[0.2em]" aria-live="polite">
          {pending.user_code}
        </p>
        <p className="mt-1 text-xs">Waiting for Google… this page updates on its own.</p>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">
        <span className="font-semibold text-slate-500">OAuth Client ID</span>
        <input
          type="text"
          value={clientId}
          onChange={(event) => setClientId(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        <span className="font-semibold text-slate-500">Client secret</span>
        <input
          type="password"
          value={clientSecret}
          onChange={(event) => setClientSecret(event.target.value)}
          autoComplete="new-password"
          placeholder={status.has_client_secret && clientId === status.client_id ? 'Saved — leave blank to reuse' : ''}
          className={inputClass}
        />
      </label>
      <p className="text-xs text-slate-500 sm:col-span-2">
        In Google Cloud Console → APIs &amp; Services: enable the Google Drive API, create an OAuth client of type
        “TVs and Limited Input devices”, and set the consent screen to “In production” so the connection does not expire
        after 7 days.
      </p>
      <div className="sm:col-span-2">
        <button
          type="button"
          onClick={() => void handleConnect()}
          disabled={busy || clientId.trim() === '' || (clientSecret.trim() === '' && !(status.has_client_secret && clientId === status.client_id))}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Cloud className="h-4 w-4" />
          {busy ? 'Starting…' : 'Connect Google Drive'}
        </button>
      </div>
    </div>
  );
};

type AutomaticBackupTargetsProps = {
  draft: AutomaticBackupSettings;
  onChange: (changes: Partial<AutomaticBackupSettings>) => void;
  destinations: BackupDestination[];
  systemStoragePath?: string;
  googleDrive: GoogleDriveBackupStatus | null | undefined;
  onGoogleDriveChange: (status: GoogleDriveBackupStatus) => void;
  onGoogleDriveDisconnected: (status: GoogleDriveBackupStatus, settings: AutomaticBackupSettings) => void;
};

const statusFor = (draft: AutomaticBackupSettings, target: AutomaticBackupTarget) => draft.target_status?.[target];

export const AutomaticBackupTargets: React.FC<AutomaticBackupTargetsProps> = ({
  draft,
  onChange,
  destinations,
  systemStoragePath,
  googleDrive,
  onGoogleDriveChange,
  onGoogleDriveDisconnected,
}) => {
  const secondaryOn = isSecondaryDiskOn(draft);
  const writableDestinations = destinations.filter((destination) => destination.writable !== false);
  const lockedDestinations = destinations.filter((destination) => destination.writable === false);
  const savedMissing =
    draft.destination_path !== '' && !destinations.some((destination) => destination.path === draft.destination_path);

  return (
    <fieldset className="mt-5 min-w-0 space-y-3">
      <legend className="text-sm font-semibold text-slate-500">Backup locations</legend>
      <p className="text-xs text-slate-500">Each backup is saved to every location that is turned on.</p>

      <TargetRow
        icon={<Server className="h-4 w-4 text-blue-700" />}
        title="System storage"
        description="This server's own disk. Always available."
        checked={draft.system_storage_enabled}
        checkboxDisabled={!systemStoragePath}
        onToggle={(checked) => onChange({ system_storage_enabled: checked })}
        status={statusFor(draft, 'system_storage')}
      >
        {systemStoragePath ? (
          <p className="mt-2 break-all text-xs text-slate-500">
            <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{systemStoragePath}</code>
          </p>
        ) : null}
      </TargetRow>

      <TargetRow
        icon={<HardDrive className="h-4 w-4 text-blue-700" />}
        title="Secondary hard disk"
        description="A second internal disk or USB drive mounted on the server."
        checked={secondaryOn}
        onToggle={(checked) => onChange({ secondary_disk_enabled: checked })}
        status={statusFor(draft, 'secondary_disk')}
      >
        {secondaryOn ? (
          <label className="mt-3 block text-sm">
            <span className="font-semibold text-slate-500">Disk</span>
            <select
              value={draft.destination_path}
              onChange={(event) => onChange({ destination_path: event.target.value })}
              className={inputClass}
            >
              <option value="">Select a connected hard disk or USB…</option>
              {writableDestinations.map((destination) => (
                <option key={destination.id} value={destination.path}>
                  {destination.label} ({destination.path})
                </option>
              ))}
              {lockedDestinations.map((destination) => (
                <option key={destination.id} value={destination.path} disabled>
                  {destination.label} ({destination.path}) — server cannot write here
                </option>
              ))}
              {savedMissing ? <option value={draft.destination_path}>{draft.destination_path} (saved, not found now)</option> : null}
            </select>
            {lockedDestinations.length > 0 ? (
              <p className="mt-2 text-xs text-amber-700">
                Greyed-out disks are connected but the web server user (www-data) cannot write to them. Give that user
                write access to the disk, then click Refresh.
              </p>
            ) : null}
            {destinations.length === 0 ? (
              <p className="mt-2 text-xs text-amber-700">
                No mounted disk found under /media, /mnt, or /run/media. Connect and mount the disk, or set
                BACKUP_DESTINATION_ROOTS on the API host.
              </p>
            ) : null}
          </label>
        ) : null}
      </TargetRow>

      <TargetRow
        icon={<Cloud className="h-4 w-4 text-blue-700" />}
        title="Google Drive"
        description="Uploads each backup to a “James System Backups” folder in your Google Drive."
        checked={draft.google_drive_enabled}
        checkboxDisabled={!googleDrive?.connected && !draft.google_drive_enabled}
        onToggle={(checked) => onChange({ google_drive_enabled: checked })}
        status={statusFor(draft, 'google_drive')}
      >
        <GoogleDrivePanel
          status={googleDrive}
          onStatusChange={onGoogleDriveChange}
          onDisconnected={onGoogleDriveDisconnected}
        />
      </TargetRow>
    </fieldset>
  );
};

export default AutomaticBackupTargets;
