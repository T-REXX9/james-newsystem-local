import React, { useCallback, useEffect, useId, useState } from 'react';
import { Pencil, RefreshCw } from 'lucide-react';
import {
  DAILY_CALL_SCRIPT_MAX_LENGTH,
  DAILY_CALL_SCRIPT_SLOTS,
  DailyCallScript,
  DailyCallScriptColorKey,
  DailyCallScriptListKey,
  dailyCallScriptSlotKey,
  fetchDailyCallScripts,
  saveDailyCallScript,
} from '../services/dailyCallScriptService';
import { formatDateTime } from '../utils/formatUtils';
import { DAILY_CALL_SCRIPT_COLOR_LABELS, DAILY_CALL_SCRIPT_LIST_LABELS, DAILY_CALL_SCRIPT_SWATCHES } from '../utils/dailyCallScriptSlot';

const LISTS: Array<{ key: DailyCallScriptListKey; dot: string; border: string; softBg: string }> = [
  { key: 'priority', dot: 'bg-emerald-500', border: 'border-emerald-200', softBg: 'bg-emerald-50/60' },
  { key: 'recovery', dot: 'bg-rose-500', border: 'border-rose-200', softBg: 'bg-rose-50/60' },
  { key: 'verified', dot: 'bg-blue-500', border: 'border-blue-200', softBg: 'bg-blue-50/60' },
  { key: 'unverified', dot: 'bg-orange-400', border: 'border-orange-200', softBg: 'bg-orange-50/60' },
];


interface ScriptSlotProps {
  listKey: DailyCallScriptListKey;
  listLabel: string;
  colorKey: DailyCallScriptColorKey;
  script?: DailyCallScript;
  canEdit: boolean;
  onSave: (listKey: DailyCallScriptListKey, colorKey: DailyCallScriptColorKey, text: string) => Promise<unknown>;
}

const ScriptSlot: React.FC<ScriptSlotProps> = ({ listKey, listLabel, colorKey, script, canEdit, onSave }) => {
  const textareaId = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const color = DAILY_CALL_SCRIPT_COLOR_LABELS[colorKey];
  const slotLabel = colorKey === 'all' ? listLabel : `${listLabel}, ${color.label.toLowerCase()} customers`;
  const scriptText = script?.script.trim() ?? '';

  const startEditing = () => {
    setDraft(scriptText);
    setError('');
    setIsEditing(true);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      await onSave(listKey, colorKey, draft.trim());
      setIsEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the script.');
    } finally {
      setIsSaving(false);
    }
  };

  const meta = scriptText && script?.updatedAt
    ? `Updated ${formatDateTime(script.updatedAt)}${script.updatedByName ? ` by ${script.updatedByName}` : ''}`
    : '';

  return (
    <article
      aria-label={`Call script for ${slotLabel}`}
      data-testid={`daily-call-script-${listKey}-${colorKey}`}
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-3.5 w-3.5 shrink-0 rounded ${DAILY_CALL_SCRIPT_SWATCHES[colorKey]}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">{color.label}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{color.note}</p>
          </div>
        </div>
        {canEdit && !isEditing && (
          <button
            type="button"
            onClick={startEditing}
            aria-label={`${scriptText ? 'Edit' : 'Add'} call script for ${slotLabel}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {scriptText ? 'Edit script' : 'Add script'}
          </button>
        )}
      </div>

      {isEditing ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <label htmlFor={textareaId} className="sr-only">Call script for {slotLabel}</label>
          <textarea
            id={textareaId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape' && !isSaving) setIsEditing(false); }}
            maxLength={DAILY_CALL_SCRIPT_MAX_LENGTH}
            rows={6}
            autoFocus
            disabled={isSaving}
            placeholder="Good morning sir/madam, …"
            aria-describedby={error ? `${textareaId}-error` : undefined}
            className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">{draft.length}/{DAILY_CALL_SCRIPT_MAX_LENGTH}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isSaving}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? 'Saving…' : 'Save script'}
              </button>
            </div>
          </div>
          {error && <p id={`${textareaId}-error`} role="alert" className="text-xs font-semibold text-red-700">{error}</p>}
        </form>
      ) : scriptText ? (
        <>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-900 dark:text-slate-100">{scriptText}</p>
          {meta && <p className="text-xs text-slate-500 dark:text-slate-400">{meta}</p>}
        </>
      ) : (
        <p className="text-sm text-slate-500 dark:text-slate-400">No script yet.</p>
      )}
    </article>
  );
};

interface DailyCallScriptViewProps {
  canEdit: boolean;
}

const DailyCallScriptView: React.FC<DailyCallScriptViewProps> = ({ canEdit }) => {
  const [scripts, setScripts] = useState<Record<string, DailyCallScript>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setLoadError('');
    fetchDailyCallScripts()
      .then((loaded) => { if (isMounted) setScripts(loaded); })
      .catch((error: unknown) => {
        if (isMounted) setLoadError(error instanceof Error ? error.message : 'Unable to load call scripts.');
      })
      .finally(() => { if (isMounted) setIsLoading(false); });
    return () => { isMounted = false; };
  }, [reloadKey]);

  const saveScript = useCallback(async (listKey: DailyCallScriptListKey, colorKey: DailyCallScriptColorKey, text: string) => {
    const saved = await saveDailyCallScript(listKey, colorKey, text);
    setScripts((current) => ({ ...current, [dailyCallScriptSlotKey(listKey, colorKey)]: saved }));
    return saved;
  }, []);

  if (isLoading) {
    return <p role="status" className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading call scripts…</p>;
  }

  if (loadError) {
    return (
      <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
        <span>{loadError}</span>
        <button
          type="button"
          onClick={() => setReloadKey((key) => key + 1)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs font-bold text-red-800 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:bg-slate-900 dark:text-red-200"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-3 sm:p-4">
      {LISTS.map((list) => (
        <section
          key={list.key}
          aria-labelledby={`daily-call-script-${list.key}-title`}
          className={`rounded-xl border p-3 sm:p-4 ${list.border} ${list.softBg} dark:border-slate-700 dark:bg-slate-900/60`}
        >
          <h3 id={`daily-call-script-${list.key}-title`} className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${list.dot}`} aria-hidden="true" />
            {DAILY_CALL_SCRIPT_LIST_LABELS[list.key]}
          </h3>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {DAILY_CALL_SCRIPT_SLOTS[list.key].map((colorKey) => (
              <ScriptSlot
                key={colorKey}
                listKey={list.key}
                listLabel={DAILY_CALL_SCRIPT_LIST_LABELS[list.key]}
                colorKey={colorKey}
                script={scripts[dailyCallScriptSlotKey(list.key, colorKey)]}
                canEdit={canEdit}
                onSave={saveScript}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export default DailyCallScriptView;
