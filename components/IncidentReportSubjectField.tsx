import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { setDailyCallIncidentReportSubject } from '../services/dailyCallCustomerDetailService';
import { shouldSuppressAuthError } from '../services/localApiAuth';
import type { IncidentReportSubject } from '../types';
import { INCIDENT_REPORT_SUBJECT_OPTIONS, incidentSubjectLabel } from '../utils/incidentReportSubject';

interface IncidentReportSubjectFieldProps {
  reportId: string;
  reportLabel: string;
  subject?: IncidentReportSubject | null;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  /** Daily Call Monitoring "add" right (same as filing the report). */
  canEdit: boolean;
  onSaved: (subject: IncidentReportSubject) => void;
}

/**
 * Subject of the incident report. Editable while the report is pending, or on an older
 * reviewed report that was filed before subjects existed (so it can be counted).
 */
const IncidentReportSubjectField: React.FC<IncidentReportSubjectFieldProps> = ({
  reportId,
  reportLabel,
  subject,
  approvalStatus,
  canEdit,
  onSaved,
}) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = incidentSubjectLabel(subject);
  const editable = canEdit && (approvalStatus === 'pending' || !label);

  const handleChange = async (next: string) => {
    const value = INCIDENT_REPORT_SUBJECT_OPTIONS.find((option) => option.value === next)?.value;
    if (!value || value === subject) return;
    setSaving(true);
    setError(null);
    try {
      await setDailyCallIncidentReportSubject(reportId, value);
      onSaved(value);
    } catch (err) {
      if (shouldSuppressAuthError(err)) return;
      setError(err instanceof Error ? err.message : 'The subject could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  if (!editable) {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Subject: <span className="font-semibold text-slate-800 dark:text-slate-100">{label || 'Not set'}</span>
      </p>
    );
  }

  return (
    <div className="text-sm text-slate-600 dark:text-slate-400">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`incident-subject-${reportId}`}>Subject:</label>
        <select
          id={`incident-subject-${reportId}`}
          aria-label={`Subject for ${reportLabel}`}
          value={subject || ''}
          disabled={saving}
          onChange={(event) => void handleChange(event.target.value)}
          className={`min-w-0 max-w-full rounded-lg border bg-white px-2 py-1 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:bg-slate-900 dark:text-slate-100 ${
            label ? 'border-slate-200 dark:border-slate-700' : 'border-amber-400 dark:border-amber-700'
          }`}
        >
          {!label && <option value="">Select a subject</option>}
          {INCIDENT_REPORT_SUBJECT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        {saving && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Saving subject" />}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  );
};

export default IncidentReportSubjectField;
