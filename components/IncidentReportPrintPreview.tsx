import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Loader2, Printer, XCircle } from 'lucide-react';
import { exportPrintSheetAsJpeg } from '../utils/exportPrintSheetJpeg';
import { formatDate as formatSystemDate } from '../utils/formatUtils';

/**
 * Case 189: printable / image copy of an incident report. The same sheet is used
 * for Print and for Export JPEG.
 */
export interface IncidentReportPrintData {
  irNumber: string;
  customerName: string;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  issueType: string;
  /** Subject label (e.g. "Factory defect"); empty on older reports. */
  subject?: string;
  incidentDate?: string;
  incidentTime?: string;
  reportDate?: string;
  reportTime?: string;
  reportedBy?: string;
  doneBy?: string;
  description?: string;
  /** Later "Explain the Incident" entries, oldest first. */
  explanations?: Array<{ when: string; by: string; text: string; attachmentCount: number }>;
  notes?: string;
  orderRefs: Array<{ type: string; number: string; date?: string }>;
  parts: Array<{ partNo: string; description: string; brand?: string; quantity: number | null }>;
  approvedBy?: string;
  approvalDate?: string;
  decisionNote?: string;
  disposition?: string;
}

interface IncidentReportPrintPreviewProps {
  data: IncidentReportPrintData;
  onClose: () => void;
}

const ISSUE_TYPE_TEXT: Record<string, string> = {
  product_quality: 'Product Quality',
  service_quality: 'Service Quality',
  delivery: 'Delivery',
  lbc_rto: 'LBC RTO',
  other: 'Other',
};

export const INCIDENT_STATUS_TEXT: Record<IncidentReportPrintData['approvalStatus'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Disapproved',
};

const DISPOSITION_TEXT: Record<string, string> = {
  return_to_stock: 'Return to stock',
  return_to_factory: 'Return to factory',
};

const printStyles = `
  @page { size: auto; margin: 0.6cm; }
  .incident-print-sheet { width: 820px; background: #fff; color: #000; padding: 1.25rem 1.5rem; box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 1.35; }
  .incident-print-sheet table { width: 100%; border-collapse: collapse; }
  .incident-print-meta td { padding: 0.25rem 0.5rem; vertical-align: top; }
  .incident-print-label { font-weight: 700; white-space: nowrap; width: 9rem; }
  .incident-print-items th, .incident-print-items td { border: 1px solid #cbd5e1; padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; }
  .incident-print-items thead th { background: #f1f5f9; }
  .incident-print-items .qty { text-align: right; white-space: nowrap; }
  .incident-print-box { border: 1px solid #cbd5e1; padding: 0.5rem 0.65rem; margin-top: 0.75rem; white-space: pre-wrap; }
  .incident-print-heading { font-weight: 700; margin: 0.9rem 0 0.35rem; }
  .incident-print-entry + .incident-print-entry { margin-top: 0.45rem; }
  .incident-print-entry-meta { font-size: 11px; color: #475569; }
  .incident-print-sign td { padding-top: 2.25rem; width: 50%; }
  .incident-print-sign span { display: inline-block; min-width: 14rem; border-top: 1px solid #000; padding-top: 0.2rem; text-align: center; }
  @media print {
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
    body * { visibility: hidden; }
    .incident-print-root, .incident-print-root * { visibility: visible; }
    .incident-print-root { position: absolute !important; inset: 0 !important; background: #fff !important; padding: 0 !important; overflow: visible !important; }
    .incident-print-controls { display: none !important; }
    .incident-print-scroll { overflow: visible !important; }
    .incident-print-sheet { width: 100% !important; margin: 0 !important; border: none !important; box-shadow: none !important; padding: 0 !important; }
  }
`;

const formatDate = (value?: string) => {
  const date = String(value || '').split(' ')[0].split('T')[0];
  if (!date) return '';
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : formatSystemDate(parsed);
};

const formatDateTime = (date?: string, time?: string) =>
  [formatDate(date), String(time || '').slice(0, 5)].filter(Boolean).join(' ') || '-';

const formatQty = (value: number | null) => {
  if (value == null) return '-';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
};

const IncidentReportPrintPreview: React.FC<IncidentReportPrintPreviewProps> = ({ data, onClose }) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const statusText = INCIDENT_STATUS_TEXT[data.approvalStatus] || data.approvalStatus;
  const reviewed = data.approvalStatus !== 'pending';

  const handleExport = async () => {
    if (!sheetRef.current) return;
    setExporting(true);
    setExportError('');
    try {
      await exportPrintSheetAsJpeg({
        element: sheetRef.current,
        filename: `Incident-Report-${(data.irNumber || 'IR').replace(/[^A-Za-z0-9-]+/g, '-')}`,
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Unable to export the image.');
    } finally {
      setExporting(false);
    }
  };

  return createPortal(
    <div className="incident-print-root fixed inset-0 z-[11000] overflow-y-auto bg-slate-950/50 p-4 sm:p-6" role="dialog" aria-modal="true" aria-label="Incident Report print preview">
      <style>{printStyles}</style>
      <div className="incident-print-controls mx-auto mb-4 flex max-w-[820px] flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 shadow-xl dark:bg-slate-900">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Incident Report Print</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">The same sheet is used for print and image export.</p>
          {exportError && <p role="alert" className="mt-1 text-sm text-rose-600">{exportError}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
            <Printer className="h-4 w-4" /> Print
          </button>
          <button type="button" onClick={() => void handleExport()} disabled={exporting} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />} Export JPEG
          </button>
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <XCircle className="h-4 w-4" /> Close
          </button>
        </div>
      </div>

      <div className="incident-print-scroll overflow-x-auto">
      <div ref={sheetRef} className="incident-print-sheet mx-auto shadow-2xl">
        <table>
          <tbody>
            <tr>
              <td style={{ width: '33%' }}>&nbsp;</td>
              <td style={{ width: '34%', textAlign: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}><u>INCIDENT REPORT</u></h3>
              </td>
              <td style={{ width: '33%', textAlign: 'right' }}>
                <strong style={{ fontSize: '0.95rem' }}>{data.irNumber || '-'}</strong>
                <div>Status: <strong>{statusText}</strong></div>
              </td>
            </tr>
          </tbody>
        </table>

        <table className="incident-print-meta" style={{ marginTop: '0.75rem' }}>
          <tbody>
            <tr>
              <td className="incident-print-label">Customer:</td>
              <td><strong>{data.customerName || '-'}</strong></td>
              <td className="incident-print-label">Issue Type:</td>
              <td>{ISSUE_TYPE_TEXT[data.issueType] || data.issueType || '-'}</td>
            </tr>
            <tr>
              <td className="incident-print-label">Order Ref #:</td>
              <td>
                {data.orderRefs.length > 0
                  ? data.orderRefs.map((ref) => `${ref.type === 'order_slip' ? 'DR' : ref.type === 'invoice' ? 'Invoice' : ''} ${ref.number}${ref.date ? ` (${formatDate(ref.date)})` : ''}`.trim()).join(', ')
                  : '-'}
              </td>
              <td className="incident-print-label">Incident Date:</td>
              <td>{formatDateTime(data.incidentDate, data.incidentTime)}</td>
            </tr>
            <tr>
              <td className="incident-print-label">Reported By:</td>
              <td>{data.reportedBy || '-'}</td>
              <td className="incident-print-label">Report Date:</td>
              <td>{formatDateTime(data.reportDate, data.reportTime)}</td>
            </tr>
            <tr>
              <td className="incident-print-label">Done By:</td>
              <td>{data.doneBy || data.reportedBy || '-'}</td>
              <td className="incident-print-label">Subject:</td>
              <td>{data.subject || '-'}</td>
            </tr>
          </tbody>
        </table>

        <p className="incident-print-heading">Affected Parts</p>
        <table className="incident-print-items">
          <thead>
            <tr>
              <th style={{ width: '2.5rem' }}>#</th>
              <th>Part No.</th>
              <th>Description</th>
              <th>Brand</th>
              <th className="qty">Qty</th>
            </tr>
          </thead>
          <tbody>
            {data.parts.length === 0 ? (
              <tr><td colSpan={5}>No parts recorded.</td></tr>
            ) : data.parts.map((part, index) => (
              <tr key={`${part.partNo}-${index}`}>
                <td>{index + 1}</td>
                <td>{part.partNo || '-'}</td>
                <td>{part.description || '-'}</td>
                <td>{part.brand || '-'}</td>
                <td className="qty">{formatQty(part.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="incident-print-heading">Explain the Incident</p>
        <div className="incident-print-box" style={{ marginTop: 0 }}>
          <div className="incident-print-entry">
            <div className="incident-print-entry-meta">
              {formatDateTime(data.reportDate, data.reportTime)}{data.reportedBy ? ` · by ${data.reportedBy}` : ''}
            </div>
            <div>{data.description || '-'}</div>
          </div>
          {(data.explanations || []).map((entry, index) => (
            <div key={`${entry.when}-${index}`} className="incident-print-entry">
              <div className="incident-print-entry-meta">
                {entry.when}{entry.by ? ` · by ${entry.by}` : ''}
                {entry.attachmentCount > 0 ? ` · ${entry.attachmentCount} picture/video${entry.attachmentCount === 1 ? '' : 's'}` : ''}
              </div>
              <div>{entry.text}</div>
            </div>
          ))}
        </div>
        {data.notes ? (
          <>
            <p className="incident-print-heading">Notes</p>
            <div className="incident-print-box" style={{ marginTop: 0 }}>{data.notes}</div>
          </>
        ) : null}

        <p className="incident-print-heading">Decision</p>
        <table className="incident-print-meta">
          <tbody>
            <tr>
              <td className="incident-print-label">Status:</td>
              <td><strong>{statusText}</strong></td>
              <td className="incident-print-label">{data.approvalStatus === 'approved' ? 'Disposition:' : ''}</td>
              <td>{data.approvalStatus === 'approved' ? DISPOSITION_TEXT[data.disposition || ''] || '-' : ''}</td>
            </tr>
            {reviewed && (
              <tr>
                <td className="incident-print-label">{data.approvalStatus === 'approved' ? 'Approved By:' : 'Disapproved By:'}</td>
                <td>{data.approvedBy || '-'}</td>
                <td className="incident-print-label">Date:</td>
                <td>{formatDate(data.approvalDate) || '-'}</td>
              </tr>
            )}
            {reviewed && (
              <tr>
                <td className="incident-print-label">Reason:</td>
                <td colSpan={3} style={{ whiteSpace: 'pre-wrap' }}>{data.decisionNote || '-'}</td>
              </tr>
            )}
          </tbody>
        </table>

        <table className="incident-print-sign">
          <tbody>
            <tr>
              <td><span>Reported By</span></td>
              <td style={{ textAlign: 'right' }}><span>{data.approvalStatus === 'rejected' ? 'Disapproved By' : 'Approved By'}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      </div>
    </div>,
    document.body
  );
};

export default IncidentReportPrintPreview;
