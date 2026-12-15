import type { IncidentReportExplanation, IncidentReportSubject } from '../types';
import { formatDate } from './formatUtils';

/** Subject choices, in the order the owner listed them. */
export const INCIDENT_REPORT_SUBJECT_OPTIONS: ReadonlyArray<{ value: IncidentReportSubject; label: string }> = [
  { value: 'factory_defect', label: 'Factory defect' },
  { value: 'not_same_as_sample', label: 'Item not the same as their sample' },
  { value: 'wrong_item', label: 'Customer bought wrong item' },
  { value: 'others', label: 'Others' },
];

export const normalizeIncidentSubject = (value: unknown): IncidentReportSubject | null => {
  const subject = String(value ?? '').trim();
  return INCIDENT_REPORT_SUBJECT_OPTIONS.some((option) => option.value === subject)
    ? (subject as IncidentReportSubject)
    : null;
};

export const incidentSubjectLabel = (value: unknown): string => {
  const subject = normalizeIncidentSubject(value);
  return INCIDENT_REPORT_SUBJECT_OPTIONS.find((option) => option.value === subject)?.label ?? '';
};

export const mapIncidentExplanations = (value: unknown): IncidentReportExplanation[] => {
  if (!Array.isArray(value)) return [];
  return value.map((entry: Record<string, unknown>) => ({
    id: Number(entry?.id) || 0,
    explanation: String(entry?.explanation ?? ''),
    attachments: Array.isArray(entry?.attachments) ? entry.attachments.map(String).filter(Boolean) : [],
    created_by_name: String(entry?.created_by_name ?? ''),
    created_at: String(entry?.created_at ?? ''),
    created_by_user_id: entry?.created_by_user_id == null ? null : Number(entry.created_by_user_id),
    within_edit_window: entry?.within_edit_window === true,
  }));
};

/** "date HH:MM" in the system date format, for report and explanation timestamps. */
export const formatIncidentDateTime = (dateValue?: string, timeValue?: string): string => {
  const raw = String(dateValue || '').trim();
  const date = raw.split('T')[0].split(' ')[0];
  const time = String(timeValue || raw.split(/[T ]/)[1] || '').slice(0, 5);
  if (!date && !time) return '-';
  const parsed = date ? new Date(`${date}T${time || '00:00'}:00`) : null;
  const dateLabel = parsed && !Number.isNaN(parsed.getTime()) ? formatDate(parsed) : date;
  return time ? `${dateLabel} ${time}` : dateLabel;
};
