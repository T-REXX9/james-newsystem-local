import React, { useState } from 'react';
import type { SalesInquiry } from '../types';
import { setSalesInquiryNoSaleReason } from '../services/salesInquiryLocalApiService';
import { NO_SALE_REASON_OPTIONS } from '../utils/salesInquiryNoSaleReason';

interface SalesInquiryNoSaleReasonFieldProps {
  inquiry: SalesInquiry;
  canEdit: boolean;
  labelClassName: string;
  inputClassName: string;
  onSaved: (inquiry: SalesInquiry) => void;
}

/**
 * Case 183: staff record why an inquiry did not push through. Saved on its own
 * (not with the inquiry form) so it also works on cancelled or locked inquiries.
 * Render with `key={inquiry.id}` so the draft resets when another inquiry opens.
 * The saved value is tracked here, not pushed back into the parent's selected
 * inquiry: changing that object re-hydrates the inquiry form and marks it dirty.
 */
const SalesInquiryNoSaleReasonField: React.FC<SalesInquiryNoSaleReasonFieldProps> = ({
  inquiry,
  canEdit,
  labelClassName,
  inputClassName,
  onSaved,
}) => {
  const [saved, setSaved] = useState(() => ({
    reason: inquiry.no_sale_reason || '',
    note: inquiry.no_sale_reason_note || '',
  }));
  const [reason, setReason] = useState(saved.reason);
  const [note, setNote] = useState(saved.note);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const trimmedNote = note.trim();
  const isDirty = reason !== saved.reason || (reason === 'others' && trimmedNote !== saved.note);
  const needsNote = reason === 'others' && trimmedNote === '';
  const inputId = `no-sale-reason-${inquiry.id}`;
  const noteId = `${inputId}-note`;
  const errorId = `${inputId}-error`;

  const handleSave = async () => {
    if (!isDirty || needsNote || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await setSalesInquiryNoSaleReason(inquiry.id, reason, reason === 'others' ? trimmedNote : '');
      const next = { reason: updated.no_sale_reason || '', note: updated.no_sale_reason_note || '' };
      setSaved(next);
      setReason(next.reason);
      setNote(next.note);
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the reason.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-start gap-y-2 xl:grid-cols-[15%_minmax(0,1fr)]">
      <label htmlFor={inputId} className={`${labelClassName} pt-[7px]`}>Didn&apos;t Push Thru:</label>
      <div className="flex min-w-0 flex-col gap-1 pl-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            id={inputId}
            value={reason}
            disabled={!canEdit || saving}
            onChange={(event) => { setReason(event.target.value); setError(''); }}
            aria-describedby={error ? errorId : undefined}
            className={`${inputClassName} !w-auto min-w-[190px] flex-[0_1_240px]`}
          >
            <option value="">No reason</option>
            {NO_SALE_REASON_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {reason === 'others' && (
            <input
              id={noteId}
              type="text"
              value={note}
              maxLength={255}
              disabled={!canEdit || saving}
              onChange={(event) => { setNote(event.target.value); setError(''); }}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void handleSave(); } }}
              placeholder="Type the reason"
              aria-label="Other reason"
              aria-invalid={needsNote && isDirty ? true : undefined}
              className={`${inputClassName} !w-auto min-w-[180px] flex-[1_1_260px]`}
            />
          )}
          {canEdit && isDirty && (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || needsNote}
              aria-busy={saving}
              data-jpeg-export-ignore
              className="inline-flex h-[34px] shrink-0 items-center rounded-[4px] bg-[#4caf50] px-[14px] text-[13px] text-white hover:bg-[#43a047] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e7d32] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Reason'}
            </button>
          )}
        </div>
        {error && <p id={errorId} role="alert" className="text-[12px] text-[#a33]">{error}</p>}
      </div>
    </div>
  );
};

export default SalesInquiryNoSaleReasonField;
