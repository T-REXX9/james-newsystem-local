import React, { useState } from 'react';
import { CheckCircle, Factory, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { reviewDailyCallIncidentReport } from '../services/dailyCallCustomerDetailService';
import { shouldSuppressAuthError } from '../services/localApiAuth';

/**
 * Case 189: the Master User approves or disapproves an incident report's sales
 * return. A reason is required either way; approval also needs the order ref #
 * and at least one part, and records where the parts go (stock or factory).
 */
interface IncidentReportDecisionPanelProps {
  reportId: string;
  reportLabel: string;
  hasOrder: boolean;
  hasParts: boolean;
  reviewerName: string;
  onDecided: () => void | Promise<void>;
}

type Decision = 'approved' | 'rejected';

const IncidentReportDecisionPanel: React.FC<IncidentReportDecisionPanelProps> = ({
  reportId,
  reportLabel,
  hasOrder,
  hasParts,
  reviewerName,
  onDecided,
}) => {
  const [disposition, setDisposition] = useState<'return_to_stock' | 'return_to_factory'>('return_to_stock');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState<Decision | null>(null);
  const [error, setError] = useState('');
  const reasonId = `incident-decision-reason-${reportId}`;
  const approveBlocker = !hasOrder
    ? 'Set the order ref # and parts before approving.'
    : !hasParts
      ? 'Add at least one affected part before approving.'
      : '';

  const decide = async (decision: Decision) => {
    if (!reason.trim()) {
      setError(`Enter the reason for ${decision === 'approved' ? 'approving' : 'disapproving'} this incident report.`);
      return;
    }
    setSaving(decision);
    setError('');
    try {
      await reviewDailyCallIncidentReport(reportId, {
        decision,
        disposition: decision === 'approved' ? disposition : undefined,
        reviewerName,
        note: reason.trim(),
      });
      await onDecided();
    } catch (err) {
      if (shouldSuppressAuthError(err)) return;
      setError(err instanceof Error ? err.message : 'The decision could not be saved.');
    } finally {
      setSaving(null);
    }
  };

  const radioClass = (active: boolean, tone: 'emerald' | 'amber') => `flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${
    active
      ? tone === 'emerald'
        ? 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
        : 'border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
  }`;

  return (
    <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">Decision</p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Approve to allow the sales return and choose where the parts go. Disapprove to keep this as an incident record only.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={radioClass(disposition === 'return_to_stock', 'emerald')}>
          <input type="radio" name={`disposition-${reportId}`} checked={disposition === 'return_to_stock'} onChange={() => setDisposition('return_to_stock')} />
          <RotateCcw className="h-4 w-4" /> Return to stock
        </label>
        <label className={radioClass(disposition === 'return_to_factory', 'amber')}>
          <input type="radio" name={`disposition-${reportId}`} checked={disposition === 'return_to_factory'} onChange={() => setDisposition('return_to_factory')} />
          <Factory className="h-4 w-4" /> Return to factory
        </label>
      </div>
      <div>
        <label htmlFor={reasonId} className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Reason <span className="text-red-500">*</span>
        </label>
        <textarea
          id={reasonId}
          aria-label={`Reason for incident ${reportLabel}`}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (error) setError('');
          }}
          rows={2}
          maxLength={2000}
          placeholder="Why is this incident report approved or disapproved?"
          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900 ${
            error && !reason.trim() ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
          }`}
        />
      </div>
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={saving !== null}
          onClick={() => void decide('rejected')}
          className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/30"
        >
          {saving === 'rejected' ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />} Disapprove
        </button>
        <button
          type="button"
          disabled={saving !== null || approveBlocker !== ''}
          onClick={() => void decide('approved')}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving === 'approved' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />} Approve
        </button>
      </div>
      {approveBlocker && <p className="text-right text-xs text-amber-700 dark:text-amber-300">{approveBlocker}</p>}
    </div>
  );
};

export default IncidentReportDecisionPanel;
