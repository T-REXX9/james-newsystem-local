import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle,
  Clock,
  FileText,
  HelpCircle,
  ListChecks,
  Loader2,
  Package,
  Printer,
  Receipt,
  ShoppingCart,
  XCircle,
} from 'lucide-react';
import {
  fetchWarehouseIncidentReport,
  formatIncidentReportNumber,
  WarehouseIncidentReport,
} from '../services/incidentItemsReportService';
import { UserProfile } from '../types';
import { DAILY_CALL_PAGE_LABEL, isMasterUserType } from '../constants';
import { canPerformAction } from '../utils/actionPermissions';
import { formatDate } from '../utils/formatUtils';
import CustomerStarIndicator from './CustomerStarIndicator';
import IncidentAttachmentList from './IncidentAttachmentList';
import IncidentReportDecisionPanel from './IncidentReportDecisionPanel';
import IncidentReportPartsTable, { buildIncidentPrintData, incidentReportHasOrder, incidentReportParts } from './IncidentReportParts';
import IncidentReportPrintPreview, { INCIDENT_STATUS_TEXT } from './IncidentReportPrintPreview';
import SetIncidentOrderModal from './SetIncidentOrderModal';
import IncidentExplanationLog from './IncidentExplanationLog';
import IncidentReportSubjectField from './IncidentReportSubjectField';

import { shouldSuppressAuthError } from '../services/localApiAuth';
interface WarehouseIncidentReportDetailProps {
  reportId: string;
  currentUser?: UserProfile | null;
  /** System Access page whose Approve right shows the decision controls. */
  permissionPage?: string;
  /** Rendered inside another page (Incident Reports) instead of as its own page. */
  embedded?: boolean;
  /** Called after an approve/reject decision is saved. */
  onReviewed?: () => void;
}

const WarehouseIncidentReportDetail: React.FC<WarehouseIncidentReportDetailProps> = ({
  reportId,
  currentUser,
  permissionPage = 'Incident Items Report',
  embedded = false,
  onReviewed,
}) => {
  const [report, setReport] = useState<WarehouseIncidentReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [showOrderEditor, setShowOrderEditor] = useState(false);

  const canReview = canPerformAction('can_approve', permissionPage);
  // Same right as filing an incident report from the customer panel (API: Daily Call Monitoring add).
  const canSetOrder = canPerformAction('can_add', DAILY_CALL_PAGE_LABEL);
  // Same check as the API (user_type 1): the Master User can edit every entry any time.
  const isMaster = isMasterUserType(currentUser);

  const formatReportDateTime = (dateValue?: string, timeValue?: string) => {
    const date = String(dateValue || '').split('T')[0];
    const time = String(timeValue || '').slice(0, 5);
    if (!date && !time) return '-';
    const parsed = date ? new Date(`${date}T${time || '00:00'}:00`) : null;
    const dateLabel = parsed && !Number.isNaN(parsed.getTime())
      ? formatDate(parsed)
      : date;
    return time ? `${dateLabel} ${time}` : dateLabel;
  };

  const loadReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWarehouseIncidentReport(reportId);
      setReport(data);
    } catch (err: unknown) {
      if (shouldSuppressAuthError(err)) return;
      setReport(null);
      setError(err instanceof Error ? err.message : 'Unable to load Incident Report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, [reportId]);

  const getIssueTypeBadge = (type: string) => {
    const types: Record<string, { bg: string; color: string; text: string }> = {
      product_quality: { bg: 'bg-rose-100 dark:bg-rose-900/30', color: 'text-rose-700 dark:text-rose-300', text: 'Product Quality' },
      service_quality: { bg: 'bg-orange-100 dark:bg-orange-900/30', color: 'text-orange-700 dark:text-orange-300', text: 'Service Quality' },
      delivery: { bg: 'bg-blue-100 dark:bg-blue-900/30', color: 'text-blue-700 dark:text-blue-300', text: 'Delivery' },
      lbc_rto: { bg: 'bg-amber-100 dark:bg-amber-900/30', color: 'text-amber-700 dark:text-amber-300', text: 'LBC RTO' },
      other: { bg: 'bg-slate-100 dark:bg-slate-800', color: 'text-slate-700 dark:text-slate-300', text: 'Other' },
    };
    const style = types[type] || types.other;
    return <span className={`inline-block rounded px-2 py-1 text-xs font-bold ${style.bg} ${style.color}`}>{style.text}</span>;
  };

  const getTransactionIcon = (type: string) => {
    switch (type) {
      case 'invoice':
        return <FileText className="h-4 w-4 text-blue-500" />;
      case 'order_slip':
        return <Receipt className="h-4 w-4 text-purple-500" />;
      case 'sales_order':
        return <ShoppingCart className="h-4 w-4 text-green-500" />;
      case 'sales_inquiry':
        return <HelpCircle className="h-4 w-4 text-orange-500" />;
      case 'purchase_history':
        return <Package className="h-4 w-4 text-indigo-500" />;
      default:
        return <FileText className="h-4 w-4 text-gray-500" />;
    }
  };

  if (loading) {
    return (
      <div className={`flex flex-col items-center justify-center p-6 text-slate-500 ${embedded ? 'py-16' : 'h-full bg-slate-50 dark:bg-slate-950'}`}>
        <Loader2 className="mb-2 h-6 w-6 animate-spin" />
        Loading Incident Report...
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className={`flex flex-col items-center justify-center p-6 ${embedded ? 'py-16' : 'h-full bg-slate-50 dark:bg-slate-950'}`}>
        <AlertTriangle className="mb-2 h-8 w-8 text-rose-500 opacity-70" />
        <p className="text-sm text-rose-600 dark:text-rose-300">{error || 'Incident Report not found.'}</p>
      </div>
    );
  }

  const irNumber = formatIncidentReportNumber(report.ir_number, { recordSource: report.record_source, incidentReportId: report.id });
  const isIncidentReport = report.record_source !== 'customer_log';
  const hasOrder = incidentReportHasOrder(report);
  const parts = incidentReportParts(report);

  return (
    <div className={embedded ? 'p-5 text-slate-800' : 'h-full overflow-y-auto bg-slate-50 p-6 text-slate-800 animate-fadeIn dark:bg-slate-950 dark:text-slate-100'}>
      <div className={embedded ? 'space-y-4' : 'mx-auto max-w-3xl space-y-4'}>
        <div>
          {embedded ? null : <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Incident Report</p>}
          <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white">
            <span className="font-mono">{irNumber}</span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
              report.approval_status === 'approved'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : report.approval_status === 'pending'
                  ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300'
                  : 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
            }`}>
              {report.approval_status === 'approved' && <CheckCircle className="h-3 w-3" />}
              {report.approval_status === 'pending' && <Clock className="h-3 w-3" />}
              {report.approval_status === 'rejected' && <XCircle className="h-3 w-3" />}
              {INCIDENT_STATUS_TEXT[report.approval_status] || report.approval_status}
            </span>
            {isIncidentReport && !hasOrder ? (
              <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                No order ref # yet
              </span>
            ) : null}
          </h1>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {report.customer_name || 'Unknown customer'}<CustomerStarIndicator customerId={report.contact_id} className="ml-1 inline h-3.5 w-3.5" />
            </p>
            {isIncidentReport ? (
              <div className="flex flex-wrap gap-2">
                {report.approval_status === 'pending' && canSetOrder ? (
                  <button type="button" onClick={() => setShowOrderEditor(true)} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-300 dark:hover:bg-blue-900/30">
                    <ListChecks className="h-3.5 w-3.5" /> {hasOrder ? 'Edit Order Ref # & Parts' : 'Set Order Ref # & Parts'}
                  </button>
                ) : null}
                <button type="button" onClick={() => setShowPrint(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                  <Printer className="h-3.5 w-3.5" /> Print / Image
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3">{getIssueTypeBadge(report.issue_type)}</div>
          {isIncidentReport ? (
            <IncidentReportSubjectField
              reportId={report.id}
              reportLabel={irNumber}
              subject={report.subject}
              approvalStatus={report.approval_status}
              canEdit={canSetOrder}
              onSaved={(subject) => {
                setReport((previous) => (previous ? { ...previous, subject } : previous));
                onReviewed?.();
              }}
            />
          ) : null}
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Incident Date/Time: {formatReportDateTime(report.incident_date, report.incident_time)}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Report Date/Time: {formatReportDateTime(report.report_date, report.report_time)}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">Reported By: {report.reported_by}</p>
          <p className="text-sm text-slate-600 dark:text-slate-400">Done By: {report.done_by || report.reported_by}</p>

          <div className="mt-3">
            <IncidentExplanationLog
              reportId={report.id}
              reportLabel={irNumber}
              contactId={report.contact_id}
              description={report.description}
              reportDate={report.report_date}
              reportTime={report.report_time}
              reportedBy={report.reported_by}
              explanations={report.explanations}
              canAdd={canSetOrder && isIncidentReport}
              onExplanationsChange={(explanations) => setReport((previous) => (previous ? { ...previous, explanations } : previous))}
              notes={report.notes}
              isMaster={isMaster}
              firstEntryEditable={report.message_editable === true}
              currentUserId={currentUser?.id}
              onFirstEntrySaved={(patch) => setReport((previous) => (previous ? { ...previous, ...patch } : previous))}
            />
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/70">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Client incidents</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{report.customer_incident_count || 0}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/70">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Part incidents</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{report.item_incident_count || 0}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:col-span-2 dark:border-slate-700 dark:bg-slate-800/70">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Affected parts</p>
              <IncidentReportPartsTable parts={parts} />
            </div>
          </div>

          {report.notes ? (
            <div className="mt-3 rounded bg-slate-50 p-2 text-sm text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
              <p className="mb-1 text-xs font-semibold text-slate-500">Notes</p>
              {report.notes}
            </div>
          ) : null}

          {report.related_transactions && report.related_transactions.length > 0 ? (
            <div className="mt-3">
              <p className="mb-2 text-xs font-semibold text-slate-500">Related Transactions</p>
              <div className="flex flex-wrap gap-2">
                {report.related_transactions.map((transaction, idx) => (
                  <div
                    key={`${transaction.transaction_id}-${idx}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm dark:border-blue-800 dark:bg-blue-900/20"
                  >
                    {getTransactionIcon(transaction.transaction_type)}
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {transaction.transaction_number}
                    </span>
                    <span className="text-xs text-slate-500">
                      {transaction.transaction_date ? formatDate(transaction.transaction_date) : '-'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {report.attachments && report.attachments.length > 0 ? (
            <div className="mt-3">
              <p className="mb-2 text-xs font-semibold text-slate-500">File Attachments</p>
              <IncidentAttachmentList attachments={report.attachments} />
            </div>
          ) : null}

          {report.approval_status === 'approved' && report.return_action ? (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              <p className="flex items-center gap-2 font-bold"><CheckCircle className="h-4 w-4" /> Approved - sales return allowed</p>
              <p className="mt-1">
                Disposition: {report.return_action.disposition === 'return_to_stock' ? 'Return to stock' : 'Return to factory'}
              </p>
              {report.decision_note ? <p className="mt-1 text-xs">Reason: {report.decision_note}</p> : null}
            </div>
          ) : null}

          {report.approval_status === 'rejected' ? (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
              <p className="flex items-center gap-2 font-bold"><XCircle className="h-4 w-4" /> Disapproved - incident record only</p>
              <p className="mt-1">No sales return, stock movement, or factory-return action was created.</p>
              {report.decision_note ? <p className="mt-2 text-xs">Reason: {report.decision_note}</p> : null}
            </div>
          ) : null}

          {report.approval_status === 'pending' && canReview ? (
            <div className="mt-3">
              <IncidentReportDecisionPanel
                reportId={report.id}
                reportLabel={irNumber}
                hasOrder={hasOrder}
                hasParts={parts.length > 0}
                reviewerName={currentUser?.full_name || currentUser?.email || 'Master User'}
                onDecided={async () => {
                  await loadReport();
                  onReviewed?.();
                }}
              />
            </div>
          ) : null}

          {report.approval_status === 'pending' && !canReview ? (
            <div className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Awaiting Master User approval.
            </div>
          ) : null}
        </div>
      </div>
      {showPrint ? (
        <IncidentReportPrintPreview
          data={buildIncidentPrintData(report, irNumber, report.customer_name || '')}
          onClose={() => setShowPrint(false)}
        />
      ) : null}
      {showOrderEditor ? (
        <SetIncidentOrderModal
          reportId={report.id}
          reportLabel={irNumber}
          contactId={report.contact_id}
          relatedTransactions={report.related_transactions}
          items={report.items}
          onClose={() => setShowOrderEditor(false)}
          onSaved={async () => {
            await loadReport();
            onReviewed?.();
          }}
        />
      ) : null}
    </div>
  );
};

export default WarehouseIncidentReportDetail;
