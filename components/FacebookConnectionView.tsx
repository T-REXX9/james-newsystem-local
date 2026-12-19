import React, { useCallback, useEffect, useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Eye, EyeOff, Facebook, Lock, RefreshCw, Save, Webhook } from 'lucide-react';
import { UserProfile } from '../types';
import { isMasterUserType } from '../constants';
import {
  FacebookConnectionUpdate,
  FacebookConnectionView as ConnectionView,
  FacebookSecretStatus,
  fetchFacebookConnection,
  messengerWebhookCallbackUrl,
  saveFacebookConnection,
} from '../services/facebookConnectionService';
import { useToast } from './ToastProvider';
import { formatDateTime } from '../utils/formatUtils';
import { shouldSuppressAuthError } from '../services/localApiAuth';

interface FacebookConnectionViewProps {
  currentUser: UserProfile | null;
}

type IdField = 'app_id' | 'page_id';
type SecretField = 'app_secret' | 'page_access_token' | 'verify_token';

const ID_LABELS: Record<IdField, string> = {
  app_id: 'Facebook App ID',
  page_id: 'Facebook Page ID',
};

const SECRET_LABELS: Record<SecretField, string> = {
  app_secret: 'App Secret',
  page_access_token: 'Page Access Token',
  verify_token: 'Webhook Verify Token',
};

const SECRET_HINTS: Record<SecretField, string> = {
  app_secret: 'From the Facebook app: App settings → Basic → App secret.',
  page_access_token: 'Use a long-lived Page Access Token so it does not expire.',
  verify_token: 'Any phrase you choose. Facebook asks for the same phrase when the webhook is set up.',
};

const CallbackUrlCard: React.FC = () => {
  const { addToast } = useToast();
  const url = messengerWebhookCallbackUrl(window.location.origin);
  const isHttps = url.startsWith('https://');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      addToast({ type: 'success', message: 'Callback URL copied.' });
    } catch {
      addToast({ type: 'error', message: 'Unable to copy. Select the address and copy it manually.' });
    }
  };
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
        <Webhook className="h-4 w-4 text-blue-700" /> Messenger webhook
      </h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        In the Facebook app, open Messenger → Webhooks and paste this Callback URL together with the Webhook Verify Token saved above.
      </p>
      <div className="mt-3 flex gap-2">
        <input
          readOnly
          aria-label="Callback URL"
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className={`${inputClass.replace('mt-2 ', '')} border-slate-300 bg-slate-50 dark:border-slate-700`}
        />
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Copy className="h-4 w-4" /> Copy
        </button>
      </div>
      {!isHttps && (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Facebook only accepts a public address that starts with https://. Open this page from the system's public https address to get the right URL.
        </p>
      )}
    </section>
  );
};

const EMPTY_SECRETS: Record<SecretField, string> = { app_secret: '', page_access_token: '', verify_token: '' };

const inputClass =
  'mt-2 w-full rounded-lg border bg-white px-3 py-2 font-mono text-sm font-normal text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 dark:bg-slate-950 dark:text-slate-100';

const displayDate = (value?: string | null) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatDateTime(date);
};

const validate = (ids: Record<IdField, string>, secrets: Record<SecretField, string>): Partial<Record<IdField | SecretField, string>> => {
  const errors: Partial<Record<IdField | SecretField, string>> = {};
  (Object.keys(ID_LABELS) as IdField[]).forEach((field) => {
    const value = ids[field].trim();
    if (value !== '' && !/^\d{1,30}$/.test(value)) errors[field] = `${ID_LABELS[field]} must contain digits only.`;
  });
  (Object.keys(SECRET_LABELS) as SecretField[]).forEach((field) => {
    const value = secrets[field].trim();
    if (value !== '' && /\s/.test(value)) {
      errors[field] = `${SECRET_LABELS[field]} must not contain spaces. Paste it again exactly as Facebook shows it.`;
    }
  });
  return errors;
};

interface IdInputProps {
  field: IdField;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (field: IdField, value: string) => void;
}

const IdInput: React.FC<IdInputProps> = ({ field, value, error, disabled, onChange }) => {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {ID_LABELS[field]}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(field, event.target.value)}
        className={`${inputClass} ${error ? 'border-rose-400' : 'border-slate-300 dark:border-slate-700'}`}
      />
      {error && <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
};

interface SecretInputProps {
  field: SecretField;
  value: string;
  status?: FacebookSecretStatus;
  error?: string;
  disabled: boolean;
  onChange: (field: SecretField, value: string) => void;
}

const SecretInput: React.FC<SecretInputProps> = ({ field, value, status, error, disabled, onChange }) => {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const saved = Boolean(status?.saved);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
          {SECRET_LABELS[field]}
        </label>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
            saved ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          {saved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          {saved ? `Saved · ends in ${status?.last4 ?? ''}` : 'Not saved yet'}
        </span>
      </div>
      <div className="relative">
        <input
          id={id}
          name={`facebook-${field}`}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          spellCheck={false}
          value={value}
          disabled={disabled}
          placeholder={saved ? 'Leave blank to keep the saved value' : 'Paste here'}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
          onChange={(event) => onChange(field, event.target.value)}
          className={`${inputClass} pr-11 ${error ? 'border-rose-400' : 'border-slate-300 dark:border-slate-700'}`}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          disabled={disabled}
          aria-label={visible ? `Hide ${SECRET_LABELS[field]}` : `Show ${SECRET_LABELS[field]}`}
          className="absolute right-2 top-1/2 mt-1 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 dark:hover:bg-slate-800"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{SECRET_HINTS[field]}</p>
      {error && <p id={`${id}-error`} className="mt-1 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
};

export const FacebookConnectionView: React.FC<FacebookConnectionViewProps> = ({ currentUser }) => {
  const { addToast } = useToast();
  const isMaster = isMasterUserType(currentUser);
  const [connection, setConnection] = useState<ConnectionView | null>(null);
  const [ids, setIds] = useState<Record<IdField, string>>({ app_id: '', page_id: '' });
  const [secrets, setSecrets] = useState<Record<SecretField, string>>(EMPTY_SECRETS);
  const [errors, setErrors] = useState<Partial<Record<IdField | SecretField, string>>>({});
  const [loading, setLoading] = useState(isMaster);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!isMaster) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchFacebookConnection();
      setConnection(next);
      setIds({ app_id: next.app_id || '', page_id: next.page_id || '' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      setLoadError(error instanceof Error ? error.message : 'Unable to load the Facebook connection.');
    } finally {
      setLoading(false);
    }
  }, [isMaster]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleIdChange = useCallback((field: IdField, value: string) => {
    setIds((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }, []);

  const handleSecretChange = useCallback((field: SecretField, value: string) => {
    setSecrets((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }, []);

  if (!isMaster) {
    return (
      <div className="grid h-full place-items-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm dark:border-rose-900/60 dark:bg-slate-900">
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">Master User access required</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Only the Master User can view or change the Facebook connection.</p>
        </div>
      </div>
    );
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors = validate(ids, secrets);
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      addToast({ type: 'warning', message: 'Fix the highlighted fields before saving.' });
      return;
    }

    const update: FacebookConnectionUpdate = { app_id: ids.app_id.trim(), page_id: ids.page_id.trim() };
    (Object.keys(SECRET_LABELS) as SecretField[]).forEach((field) => {
      const value = secrets[field].trim();
      if (value !== '') update[field] = value;
    });

    setSaving(true);
    try {
      const saved = await saveFacebookConnection(update);
      setConnection(saved);
      setIds({ app_id: saved.app_id || '', page_id: saved.page_id || '' });
      setSecrets(EMPTY_SECRETS);
      addToast({ type: 'success', message: 'Facebook connection saved.' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: error instanceof Error ? error.message : 'Unable to save the Facebook connection.' });
    } finally {
      setSaving(false);
    }
  };

  const lastSaved = displayDate(connection?.updated_at);
  const disabled = loading || saving || Boolean(loadError);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-slate-50 p-4 dark:bg-slate-950 md:p-6">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Communications / Facebook</p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              <Facebook className="h-7 w-7 text-blue-700" /> Facebook Connection
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              Store the Facebook Page details the system will use for Messenger.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || saving}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> Refresh
          </button>
        </header>

        <section className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-sm text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/20 dark:text-blue-100">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
          <p>
            Secrets are stored privately on the server and are never shown again after saving. Leave a secret blank to keep the saved one.
          </p>
        </section>

        {loadError && (
          <section role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
            <span>{loadError}</span>
            <button type="button" onClick={() => void load()} className="rounded-lg bg-white px-3 py-1.5 font-semibold text-rose-700 shadow-sm hover:bg-rose-100 dark:bg-slate-900">
              Try again
            </button>
          </section>
        )}

        <form onSubmit={handleSave} noValidate className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="grid gap-5 p-5 md:grid-cols-2">
            <IdInput field="app_id" value={ids.app_id} error={errors.app_id} disabled={disabled} onChange={handleIdChange} />
            <IdInput field="page_id" value={ids.page_id} error={errors.page_id} disabled={disabled} onChange={handleIdChange} />
          </div>
          <div className="space-y-5 border-t border-slate-100 p-5 dark:border-slate-800">
            {(Object.keys(SECRET_LABELS) as SecretField[]).map((field) => (
              <SecretInput
                key={field}
                field={field}
                value={secrets[field]}
                status={connection?.[field]}
                error={errors[field]}
                disabled={disabled}
                onChange={handleSecretChange}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {loading ? 'Loading saved details…' : lastSaved ? `Last saved ${lastSaved}` : 'Nothing saved yet'}
            </p>
            <button
              type="submit"
              disabled={disabled}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>

        <CallbackUrlCard />
      </div>
    </div>
  );
};

export default FacebookConnectionView;
