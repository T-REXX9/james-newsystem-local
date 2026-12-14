import React from 'react';
import type { IncidentReportExplanation, IncidentReportItem } from '../types';
import { formatIncidentDateTime, incidentSubjectLabel } from '../utils/incidentReportSubject';
import type { IncidentReportPrintData } from './IncidentReportPrintPreview';

/** Fields shared by the customer-panel and warehouse incident report shapes. */
interface IncidentReportLike {
  ir_number?: string;
  approval_status: 'pending' | 'approved' | 'rejected';
  issue_type: string;
  subject?: string | null;
  explanations?: IncidentReportExplanation[];
  incident_date?: string;
  incident_time?: string;
  report_date?: string;
  report_time?: string;
  reported_by?: string;
  done_by?: string;
  description?: string;
  notes?: string;
  approved_by?: string;
  approval_date?: string;
  decision_note?: string;
  related_transactions?: Array<{ transaction_type: string; transaction_id?: string; transaction_number?: string; transaction_date?: string }>;
  items?: IncidentReportItem[];
  product_id?: string;
  part_no?: string;
  item_code?: string;
  item_description?: string;
  affected_quantity?: number | null;
  return_action?: { disposition: string } | null;
}

export interface IncidentPartRow {
  key: string;
  partNo: string;
  description: string;
  brand: string;
  quantity: number | null;
}

/** Every part on the report; older reports only carry the single first-item fields. */
export const incidentReportParts = (report: IncidentReportLike): IncidentPartRow[] => {
  if (report.items && report.items.length > 0) {
    return report.items.map((item, index) => ({
      key: String(item.id ?? index),
      partNo: item.part_no || item.item_code || '',
      description: item.description || '',
      brand: item.brand || '',
      quantity: item.quantity == null ? null : Number(item.quantity),
    }));
  }
  if (!report.part_no && !report.item_code && !report.product_id) return [];
  return [{
    key: 'legacy',
    partNo: report.part_no || report.item_code || '',
    description: report.item_description || '',
    brand: '',
    quantity: report.affected_quantity == null ? null : Number(report.affected_quantity),
  }];
};

/** The DR / Invoice order ref # the report is filed against (Case 189 sales-return basis). */
export const incidentReportHasOrder = (report: IncidentReportLike) =>
  (report.related_transactions || []).some(
    (transaction) => (transaction?.transaction_type === 'invoice' || transaction?.transaction_type === 'order_slip')
      && String(transaction?.transaction_id || '').trim() !== ''
  );

export const buildIncidentPrintData = (report: IncidentReportLike, irNumber: string, customerName: string): IncidentReportPrintData => ({
  irNumber,
  customerName,
  approvalStatus: report.approval_status,
  issueType: report.issue_type,
  subject: incidentSubjectLabel(report.subject),
  incidentDate: report.incident_date,
  incidentTime: report.incident_time,
  reportDate: report.report_date,
  reportTime: report.report_time,
  reportedBy: report.reported_by,
  doneBy: report.done_by,
  description: report.description,
  explanations: (report.explanations || []).map((entry) => ({
    when: formatIncidentDateTime(entry.created_at),
    by: entry.created_by_name,
    text: entry.explanation,
    attachmentCount: entry.attachments.length,
  })),
  notes: report.notes,
  orderRefs: (report.related_transactions || [])
    .filter((transaction) => String(transaction?.transaction_number || '').trim() !== '')
    .map((transaction) => ({
      type: transaction.transaction_type,
      number: String(transaction.transaction_number),
      date: transaction.transaction_date,
    })),
  parts: incidentReportParts(report).map(({ partNo, description, brand, quantity }) => ({ partNo, description, brand, quantity })),
  approvedBy: report.approved_by,
  approvalDate: report.approval_date,
  decisionNote: report.decision_note,
  disposition: report.return_action?.disposition,
});

const formatQty = (value: number | null) => {
  if (value == null) return '-';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
};

interface IncidentReportPartsTableProps {
  parts: IncidentPartRow[];
}

/** Compact list of the affected parts shown on the customer panel and warehouse detail. */
const IncidentReportPartsTable: React.FC<IncidentReportPartsTableProps> = ({ parts }) => {
  if (parts.length === 0) {
    return <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-100">No parts linked</p>;
  }
  return (
    <table className="mt-1 w-full text-sm">
      <thead className="sr-only">
        <tr><th>Part No.</th><th>Description</th><th>Qty</th></tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
        {parts.map((part) => (
          <tr key={part.key}>
            <td className="whitespace-nowrap py-1 pr-3 font-semibold text-slate-800 dark:text-slate-100">{part.partNo || '-'}</td>
            <td className="py-1 pr-3 text-slate-600 dark:text-slate-300">
              {part.description || '-'}
              {part.brand && <span className="ml-1 text-xs text-slate-500">{part.brand}</span>}
            </td>
            <td className="whitespace-nowrap py-1 text-right tabular-nums text-slate-600 dark:text-slate-300">
              Qty {formatQty(part.quantity)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export default IncidentReportPartsTable;
