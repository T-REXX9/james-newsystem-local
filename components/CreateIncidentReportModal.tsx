import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, AlertCircle, Loader2 } from 'lucide-react';
import { createDailyCallIncidentReport } from '../services/dailyCallCustomerDetailService';
import { useToast } from './ToastProvider';
import { IncidentReportSubject, UserProfile } from '../types';
import { INCIDENT_REPORT_SUBJECT_OPTIONS } from '../utils/incidentReportSubject';
import IncidentOrderPartsPicker, {
  EMPTY_INCIDENT_ORDER_PICKER,
  IncidentOrderPickerState,
  toIncidentOrderSelection,
  validateIncidentOrderPicker,
} from './IncidentOrderPartsPicker';
import ValidationSummary from './ValidationSummary';
import FieldHelp from './FieldHelp';
import IncidentAttachmentDropzone, { useFileDropTarget, useIncidentAttachmentUploads, usePasteFiles } from './IncidentAttachmentDropzone';
import { validateMinLength, validateRequired } from '../utils/formValidation';
import { canPerformAction } from '../utils/actionPermissions';

import { shouldSuppressAuthError } from '../services/localApiAuth';
interface CreateIncidentReportModalProps {
  contactId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currentUser?: UserProfile | null;
}

const getLocalDateInputValue = (date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getLocalTimeInputValue = (date = new Date()): string => {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

// crypto.randomUUID() only exists on HTTPS/localhost; getRandomValues() also works over plain HTTP.
const createIncidentReportId = (): string | null => {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  if (typeof cryptoApi?.getRandomValues !== 'function') return null;
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const isDateInputAfterToday = (value: unknown): boolean => {
  const dateValue = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return false;
  return dateValue > getLocalDateInputValue();
};

// Complaints about the parts themselves must name the affected parts of the order.
const requiresParts = (issueType: string) => issueType === 'product_quality' || issueType === 'delivery';

const CreateIncidentReportModal: React.FC<CreateIncidentReportModalProps> = ({
  contactId,
  isOpen,
  onClose,
  onSuccess,
  currentUser,
}) => {
  const { addToast } = useToast();
  const canAdd = canPerformAction('can_add');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Case 189: one order ref # (DR / Invoice) with one or more of its parts.
  const [orderPicker, setOrderPicker] = useState<IncidentOrderPickerState>(EMPTY_INCIDENT_ORDER_PICKER);
  const savedIncidentReportIdRef = useRef<string | null>(null);
  const [submitCount, setSubmitCount] = useState(0);
  const attachmentUploads = useIncidentAttachmentUploads(contactId);
  const attachmentDrop = useFileDropTarget(attachmentUploads.addFiles, isSubmitting);
  usePasteFiles(isOpen && !isSubmitting, attachmentUploads.addFiles);

  const today = getLocalDateInputValue();
  const currentTime = getLocalTimeInputValue();

  const [formData, setFormData] = useState({
    reportDate: today,
    reportTime: currentTime,
    incidentDate: today,
    incidentTime: currentTime,
    issueType: '' as 'product_quality' | 'service_quality' | 'delivery' | 'lbc_rto' | 'other' | '',
    subject: '' as IncidentReportSubject | '',
    description: '',
    reportedBy: currentUser?.full_name || '',
    doneBy: currentUser?.full_name || currentUser?.email || '',
    notes: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    const currentDate = getLocalDateInputValue();
    const currentTime = getLocalTimeInputValue();
    setFormData((previous) => ({
      ...previous,
      reportDate: currentDate,
      reportTime: currentTime,
      incidentDate: currentDate,
      incidentTime: currentTime,
    }));
    setValidationErrors((previous) => ({ ...previous, reportTime: '', incidentDate: '', incidentTime: '' }));
  }, [isOpen]);

  // Update reportedBy when currentUser changes
  useEffect(() => {
    const userName = currentUser?.full_name || currentUser?.email || '';
    if (userName) {
      setFormData(prev => ({ ...prev, reportedBy: userName, doneBy: userName }));
    }
  }, [currentUser]);

  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const validateField = (field: string, value: unknown): string => {
    switch (field) {
      case 'incidentDate': {
        const requiredCheck = validateRequired(value, 'an incident date');
        if (!requiredCheck.isValid) return requiredCheck.message;
        if (isDateInputAfterToday(value)) {
          return 'Please choose an incident date that is not in the future.';
        }
        return '';
      }
      case 'reportTime': {
        const result = validateRequired(value, 'a report time');
        return result.isValid ? '' : result.message;
      }
      case 'incidentTime': {
        const result = validateRequired(value, 'an incident time');
        return result.isValid ? '' : result.message;
      }
      case 'issueType': {
        const result = validateRequired(value, 'an issue type');
        return result.isValid ? '' : result.message;
      }
      case 'subject': {
        const result = validateRequired(value, 'the subject');
        return result.isValid ? '' : result.message;
      }
      case 'description': {
        const requiredCheck = validateRequired(value, 'an explanation of the incident');
        if (!requiredCheck.isValid) return requiredCheck.message;
        const lengthCheck = validateMinLength(value, 'explanation', 10);
        return lengthCheck.isValid ? '' : lengthCheck.message;
      }
      case 'reportedBy': {
        const result = validateRequired(value, 'a reporter name');
        return result.isValid ? '' : result.message;
      }
      case 'doneBy': {
        const result = validateRequired(value, 'a done by name');
        return result.isValid ? '' : result.message;
      }
      case 'order':
        return validateIncidentOrderPicker(orderPicker, requiresParts(formData.issueType));
      default:
        return '';
    }
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    (['reportTime', 'incidentDate', 'incidentTime', 'issueType', 'subject', 'description', 'reportedBy', 'doneBy'] as const).forEach((field) => {
      const message = validateField(field, (formData as Record<string, unknown>)[field]);
      if (message) errors[field] = message;
    });

    const orderError = validateField('order', orderPicker);
    if (orderError) errors.order = orderError;

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAdd) return;
    setError(null);

    if (!validateForm()) {
      setSubmitCount((prev) => prev + 1);
      return;
    }
    if (attachmentUploads.isUploading) {
      setError('Please wait for the attached files to finish uploading.');
      return;
    }
    if (attachmentUploads.hasFailed) {
      setError('Some attached files failed to upload. Retry or remove them before saving.');
      return;
    }

    setIsSubmitting(true);

    try {
      const attachmentsArray = attachmentUploads.uploadedUrls.length > 0 ? attachmentUploads.uploadedUrls : undefined;

      const selection = toIncidentOrderSelection(orderPicker);
      if (!selection) throw new Error('Select the order ref # (DR / Invoice) for this incident report.');

      // A stable id keeps a retry after a lost response from filing the report twice.
      const incidentReportId = savedIncidentReportIdRef.current || createIncidentReportId();
      if (!incidentReportId) {
        throw new Error('This browser cannot create a stable incident reference. Please use an updated browser.');
      }
      savedIncidentReportIdRef.current = incidentReportId;

      const createdIncidentReport = await createDailyCallIncidentReport({
        id: incidentReportId,
        contact_id: contactId,
        report_date: formData.reportDate,
        report_time: formData.reportTime,
        incident_date: formData.incidentDate,
        incident_time: formData.incidentTime,
        issue_type: formData.issueType as 'product_quality' | 'service_quality' | 'delivery' | 'lbc_rto' | 'other',
        subject: formData.subject as IncidentReportSubject,
        description: formData.description.trim(),
        reported_by: formData.reportedBy.trim(),
        done_by: formData.doneBy.trim(),
        attachments: attachmentsArray,
        notes: formData.notes.trim() || undefined,
        order: selection.order,
        items: selection.items,
      });

      const irNumber = String(createdIncidentReport?.ir_number || '').trim();
      addToast({
        type: 'success',
        title: 'Incident report submitted',
        description: irNumber
          ? `Incident Report Number ${irNumber} saved. The customer record and warehouse incident report have both been saved.`
          : 'The customer record and warehouse incident report have both been saved.',
      });
      onSuccess();
      handleClose();
    } catch (err) {
      if (shouldSuppressAuthError(err)) return;
      console.error('Error creating incident report:', err);
      const friendlyMessage = err instanceof Error ? err.message : 'Unable to create the incident report. Please try again.';
      setError(friendlyMessage);
      addToast({ type: 'error', title: 'Unable to save the incident report', description: friendlyMessage, durationMs: 6000 });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBlur = (field: string, value: unknown) => {
    const message = validateField(field, value);
    setValidationErrors((prev) => ({ ...prev, [field]: message }));
  };

  const handleClose = () => {
    if (!isSubmitting) {
      setFormData({
        reportDate: getLocalDateInputValue(),
        reportTime: getLocalTimeInputValue(),
        incidentDate: getLocalDateInputValue(),
        incidentTime: getLocalTimeInputValue(),
        issueType: '',
        subject: '',
        description: '',
        reportedBy: currentUser?.full_name || '',
        doneBy: currentUser?.full_name || currentUser?.email || '',
        notes: '',
      });
      attachmentUploads.reset();
      setOrderPicker(EMPTY_INCIDENT_ORDER_PICKER);
      savedIncidentReportIdRef.current = null;
      setValidationErrors({});
      setError(null);
      onClose();
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[11000] overflow-y-auto bg-black bg-opacity-50 p-4 sm:p-6">
      <div className="flex min-h-full items-start justify-center sm:items-center">
        <div
          className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-xl dark:bg-gray-800 sm:max-h-[calc(100dvh-3rem)]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-incident-report-title"
          {...attachmentDrop.handlers}
        >
        <div className="relative z-10 flex shrink-0 items-center justify-between border-b border-gray-200 bg-white px-6 py-4 dark:border-gray-700 dark:bg-gray-800">
          <h2 id="create-incident-report-title" className="text-xl font-semibold text-gray-900 dark:text-white">
            Create Incident Report
          </h2>
          <button
            onClick={handleClose}
            disabled={isSubmitting}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
          <ValidationSummary errors={validationErrors} summaryKey={submitCount} />
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="incident-report-date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Report Date
              </label>
              <input
                id="incident-report-date"
                type="date"
                value={formData.reportDate}
                onChange={(e) => setFormData({ ...formData, reportDate: e.target.value })}
                disabled={isSubmitting}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50"
              />
            </div>
            <div>
              <label htmlFor="incident-report-time" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Report Time <span className="text-red-500">*</span>
              </label>
              <input
                id="incident-report-time"
                type="time"
                required
                value={formData.reportTime}
                onChange={(e) => {
                  setFormData({ ...formData, reportTime: e.target.value });
                  setValidationErrors({ ...validationErrors, reportTime: '' });
                }}
                onBlur={(e) => handleBlur('reportTime', e.target.value)}
                disabled={isSubmitting}
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${
                  validationErrors.reportTime ? 'border-red-500 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
              />
              {validationErrors.reportTime && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{validationErrors.reportTime}</p>}
            </div>

            <div>
              <label htmlFor="incident-date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Incident Date <span className="text-red-500">*</span>
              </label>
              <input
                id="incident-date"
                type="date"
                value={formData.incidentDate}
                onChange={(e) => {
                  setFormData({ ...formData, incidentDate: e.target.value });
                  setValidationErrors({ ...validationErrors, incidentDate: '' });
                }}
                onBlur={(e) => handleBlur('incidentDate', e.target.value)}
                disabled={isSubmitting}
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${
                  validationErrors.incidentDate
                    ? 'border-red-500 dark:border-red-500'
                    : 'border-gray-300 dark:border-gray-600'
                }`}
              />
              <FieldHelp
                text="Select the date the incident occurred, not the date you are reporting it."
                example="2026-01-15"
              />
              {validationErrors.incidentDate && (
                <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                  {validationErrors.incidentDate}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="incident-time" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Incident Time <span className="text-red-500">*</span>
              </label>
              <input
                id="incident-time"
                type="time"
                required
                value={formData.incidentTime}
                onChange={(e) => {
                  setFormData({ ...formData, incidentTime: e.target.value });
                  setValidationErrors({ ...validationErrors, incidentTime: '' });
                }}
                onBlur={(e) => handleBlur('incidentTime', e.target.value)}
                disabled={isSubmitting}
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${
                  validationErrors.incidentTime ? 'border-red-500 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
              />
              {validationErrors.incidentTime && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{validationErrors.incidentTime}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="incident-issue-type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Issue Type <span className="text-red-500">*</span>
            </label>
            <select
              id="incident-issue-type"
              value={formData.issueType}
              onChange={(e) => {
                setFormData({ ...formData, issueType: e.target.value as any });
                setValidationErrors({ ...validationErrors, issueType: '' });
              }}
              onBlur={(e) => handleBlur('issueType', e.target.value)}
              disabled={isSubmitting}
              className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${
                validationErrors.issueType
                  ? 'border-red-500 dark:border-red-500'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
            >
              <option value="">Select an issue type</option>
              <option value="product_quality">Product Quality</option>
              <option value="service_quality">Service Quality</option>
              <option value="delivery">Delivery</option>
              <option value="lbc_rto">LBC RTO</option>
              <option value="other">Other</option>
            </select>
            {validationErrors.issueType && (
              <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                {validationErrors.issueType}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="incident-subject" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Subject <span className="text-red-500">*</span>
            </label>
            <select
              id="incident-subject"
              value={formData.subject}
              onChange={(e) => {
                setFormData({ ...formData, subject: e.target.value as IncidentReportSubject | '' });
                setValidationErrors({ ...validationErrors, subject: '' });
              }}
              onBlur={(e) => handleBlur('subject', e.target.value)}
              disabled={isSubmitting}
              className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${
                validationErrors.subject
                  ? 'border-red-500 dark:border-red-500'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
            >
              <option value="">Select a subject</option>
              {INCIDENT_REPORT_SUBJECT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            {validationErrors.subject && (
              <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                {validationErrors.subject}
              </p>
            )}
          </div>
          </div>

          <IncidentOrderPartsPicker
            contactId={contactId}
            value={orderPicker}
            onChange={(next) => {
              setOrderPicker(next);
              setValidationErrors((prev) => ({ ...prev, order: '' }));
            }}
            requireParts={requiresParts(formData.issueType)}
            disabled={isSubmitting}
            error={validationErrors.order}
          />

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Reported By <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={formData.reportedBy}
              readOnly
              disabled={isSubmitting}
              placeholder="Current user"
              className={`w-full px-3 py-2 border rounded-lg bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed ${
                validationErrors.reportedBy
                  ? 'border-red-500 dark:border-red-500'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
              title="This field is automatically filled with your name"
            />
            {validationErrors.reportedBy && (
              <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                {validationErrors.reportedBy}
              </p>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Automatically filled with your name
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Done By <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={formData.doneBy}
              readOnly
              disabled={isSubmitting}
              placeholder="Current user"
              className={`w-full px-3 py-2 border rounded-lg bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed ${
                validationErrors.doneBy
                  ? 'border-red-500 dark:border-red-500'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
              title="This field is automatically filled with your name"
            />
            {validationErrors.doneBy && (
              <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                {validationErrors.doneBy}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="incident-explanation" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Explain the Incident <span className="text-red-500">*</span>
            </label>
            <textarea
              id="incident-explanation"
              value={formData.description}
              onChange={(e) => {
                setFormData({ ...formData, description: e.target.value });
                setValidationErrors({ ...validationErrors, description: '' });
              }}
              onBlur={(e) => handleBlur('description', e.target.value)}
              disabled={isSubmitting}
              placeholder="Explain what happened (minimum 10 characters). New info can be added later on the report."
              rows={4}
              className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 resize-none ${
                validationErrors.description
                  ? 'border-red-500 dark:border-red-500'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
            />
            {validationErrors.description && (
              <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                {validationErrors.description}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="incident-attachment-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Pictures / Videos (Optional)
            </label>
            <IncidentAttachmentDropzone
              items={attachmentUploads.items}
              notice={attachmentUploads.notice}
              isDragging={attachmentDrop.isDragging}
              disabled={isSubmitting}
              onAddFiles={attachmentUploads.addFiles}
              onRemove={attachmentUploads.removeItem}
              onRetry={attachmentUploads.retryItem}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Notes (Optional)
            </label>
            <textarea
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              disabled={isSubmitting}
              placeholder="Additional notes or comments"
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white disabled:opacity-50 resize-none"
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !canAdd || attachmentUploads.isUploading}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-2"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSubmitting ? 'Saving...' : attachmentUploads.isUploading ? 'Uploading files...' : 'Create Report'}
            </button>
          </div>
        </form>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default CreateIncidentReportModal;
