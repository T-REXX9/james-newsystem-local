import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import { setDailyCallIncidentReportOrder } from '../services/dailyCallCustomerDetailService';
import { shouldSuppressAuthError } from '../services/localApiAuth';
import type { IncidentReportItem, RelatedTransaction } from '../types';
import IncidentOrderPartsPicker, {
  EMPTY_INCIDENT_ORDER_PICKER,
  IncidentOrderPickerState,
  incidentOrderLineKey,
  toIncidentOrderSelection,
  validateIncidentOrderPicker,
} from './IncidentOrderPartsPicker';

/**
 * Case 189: set or correct the order ref # (DR / Invoice) and parts of a
 * pending incident report — e.g. old reports filed before the order was required.
 */
interface SetIncidentOrderModalProps {
  reportId: string;
  reportLabel: string;
  contactId: string;
  relatedTransactions?: RelatedTransaction[] | Array<{ transaction_type: string; transaction_id: string; transaction_number: string; transaction_date: string }>;
  items?: IncidentReportItem[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

const SetIncidentOrderModal: React.FC<SetIncidentOrderModalProps> = ({
  reportId,
  reportLabel,
  contactId,
  relatedTransactions,
  items,
  onClose,
  onSaved,
}) => {
  const initial = useMemo<IncidentOrderPickerState>(() => {
    const current = (relatedTransactions || []).find(
      (transaction) => transaction?.transaction_type === 'invoice' || transaction?.transaction_type === 'order_slip'
    );
    if (!current?.transaction_id) return EMPTY_INCIDENT_ORDER_PICKER;
    return {
      order: {
        type: current.transaction_type as 'invoice' | 'order_slip',
        refno: String(current.transaction_id),
        doc_no: String(current.transaction_number || ''),
        date: String(current.transaction_date || ''),
      },
      lines: [],
      picked: {},
    };
  }, [relatedTransactions]);
  const initialPicked = useMemo(() => {
    const picked: Record<string, string> = {};
    (items || []).forEach((item) => {
      if (item.linv_refno) picked[incidentOrderLineKey(item)] = String(item.quantity ?? 1);
    });
    return picked;
  }, [items]);

  const [picker, setPicker] = useState<IncidentOrderPickerState>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const message = validateIncidentOrderPicker(picker, true);
    if (message) {
      setError(message);
      return;
    }
    const selection = toIncidentOrderSelection(picker);
    if (!selection) return;
    setSaving(true);
    setError('');
    try {
      await setDailyCallIncidentReportOrder(reportId, selection);
      await onSaved();
      onClose();
    } catch (err) {
      if (shouldSuppressAuthError(err)) return;
      setError(err instanceof Error ? err.message : 'The order ref # could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[11000] overflow-y-auto bg-black/50 p-4 sm:p-6">
      <div className="flex min-h-full items-start justify-center sm:items-center">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="set-incident-order-title"
          className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-xl dark:bg-gray-800"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-gray-700">
            <div>
              <h2 id="set-incident-order-title" className="text-lg font-semibold text-gray-900 dark:text-white">Order Ref # &amp; Parts</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">{reportLabel}</p>
            </div>
            <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="text-gray-400 hover:text-gray-600 disabled:opacity-50 dark:hover:text-gray-300">
              <X className="h-6 w-6" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <IncidentOrderPartsPicker
              contactId={contactId}
              value={picker}
              onChange={(next) => {
                setPicker(next);
                setError('');
              }}
              requireParts
              disabled={saving}
              error={error}
              initialPicked={initialPicked}
            />
          </div>
          <div className="flex shrink-0 justify-end gap-3 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 hover:bg-gray-200 disabled:opacity-50 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600">
              Cancel
            </button>
            <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SetIncidentOrderModal;
