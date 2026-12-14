import React, { useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { addDailyCallIncidentReportExplanation } from '../services/dailyCallCustomerDetailService';
import { shouldSuppressAuthError } from '../services/localApiAuth';
import type { IncidentReportExplanation } from '../types';
import { formatIncidentDateTime, mapIncidentExplanations } from '../utils/incidentReportSubject';
import IncidentAttachmentDropzone, { useFileDropTarget, useIncidentAttachmentUploads, usePasteFiles } from './IncidentAttachmentDropzone';
import IncidentAttachmentList from './IncidentAttachmentList';

const MAX_EXPLANATION_LENGTH = 10000;

interface IncidentExplanationLogProps {
  reportId: string;
  reportLabel: string;
  /** Customer the evidence uploads are filed under. */
  contactId: string;
  /** The original explanation written when the report was filed. */
  description: string;
  reportDate?: string;
  reportTime?: string;
  reportedBy?: string;
  explanations?: IncidentReportExplanation[];
  /** Daily Call Monitoring "add" right; entries can be added in any status. */
  canAdd: boolean;
  /** Same-day edit control for the original explanation (customer panel only). */
  firstEntryAction?: React.ReactNode;
  /** Replaces the original explanation while it is being edited. */
  firstEntryEditor?: React.ReactNode;
  onExplanationsChange: (explanations: IncidentReportExplanation[]) => void;
}

const EntryMeta: React.FC<{ when: string; by?: string; tag?: string; action?: React.ReactNode }> = ({ when, by, tag, action }) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <p className="text-xs text-slate-500 dark:text-slate-400">
      <span className="font-semibold text-slate-700 dark:text-slate-200">{when}</span>
      {by ? <> · by {by}</> : null}
      {tag ? <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-700 dark:text-slate-300">{tag}</span> : null}
    </p>
    {action}
  </div>
);

/**
 * Case 189 follow-up: "Explain the Incident" is a dated log. The first entry is what was
 * written when the report was filed; new info or evidence is added later on the same IR #.
 */
const IncidentExplanationLog: React.FC<IncidentExplanationLogProps> = ({
  reportId,
  reportLabel,
  contactId,
  description,
  reportDate,
  reportTime,
  reportedBy,
  explanations = [],
  canAdd,
  firstEntryAction,
  firstEntryEditor,
  onExplanationsChange,
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploads = useIncidentAttachmentUploads(contactId);
  const drop = useFileDropTarget(uploads.addFiles, !open || saving);
  usePasteFiles(open && !saving, uploads.addFiles);

  const close = () => {
    uploads.reset();
    setDraft('');
    setError(null);
    setOpen(false);
  };

  const save = async () => {
    const explanation = draft.trim();
    if (!explanation) {
      setError('Explain the new information before saving.');
      return;
    }
    if (uploads.isUploading) {
      setError('Wait for the pictures / videos to finish uploading.');
      return;
    }
    if (uploads.hasFailed) {
      setError('Remove or retry the failed upload before saving.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await addDailyCallIncidentReportExplanation(reportId, {
        explanation,
        attachments: uploads.uploadedUrls,
      });
      onExplanationsChange(mapIncidentExplanations(updated?.explanations));
      close();
    } catch (err) {
      if (shouldSuppressAuthError(err)) return;
      setError(err instanceof Error ? err.message : 'The explanation could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const textareaId = `incident-explanation-${reportId}`;

  return (
    <section aria-label={`Explain the Incident for ${reportLabel}`} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Explain the Incident</h3>
        {canAdd && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-300 dark:hover:bg-blue-900/30"
          >
            <Plus className="h-3 w-3" /> Add Explanation
          </button>
        )}
      </div>

      <ol className="space-y-3">
        <li className="border-l-2 border-slate-300 pl-3 dark:border-slate-600">
          <EntryMeta
            when={formatIncidentDateTime(reportDate, reportTime)}
            by={reportedBy}
            tag={explanations.length > 0 ? 'First report' : undefined}
            action={firstEntryAction}
          />
          {firstEntryEditor ?? (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{description || '-'}</p>
          )}
        </li>
        {explanations.map((entry) => (
          <li key={entry.id} className="border-l-2 border-blue-300 pl-3 dark:border-blue-700">
            <EntryMeta when={formatIncidentDateTime(entry.created_at)} by={entry.created_by_name || undefined} />
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{entry.explanation}</p>
            {entry.attachments.length > 0 && (
              <div className="mt-2">
                <IncidentAttachmentList attachments={entry.attachments} />
              </div>
            )}
          </li>
        ))}
      </ol>

      {open && (
        <div
          className={`mt-3 space-y-2 rounded-lg border bg-white p-3 dark:bg-slate-800 ${drop.isDragging ? 'border-blue-400' : 'border-slate-200 dark:border-slate-700'}`}
          {...drop.handlers}
        >
          <label htmlFor={textareaId} className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            New explanation <span className="font-normal text-slate-500">(saved with today's date, time and your name)</span>
          </label>
          <textarea
            id={textareaId}
            value={draft}
            maxLength={MAX_EXPLANATION_LENGTH}
            disabled={saving}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError(null);
            }}
            rows={3}
            placeholder="New info from the customer, findings, or what changed"
            className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <IncidentAttachmentDropzone
            inputId={`incident-explanation-attachment-${reportId}-input`}
            items={uploads.items}
            notice={uploads.notice}
            isDragging={drop.isDragging}
            disabled={saving}
            onAddFiles={uploads.addFiles}
            onRemove={uploads.removeItem}
            onRetry={uploads.retryItem}
          />
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={close}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || uploads.isUploading}
              onClick={() => void save()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save Explanation
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

export default IncidentExplanationLog;
