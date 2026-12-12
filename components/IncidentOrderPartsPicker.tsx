import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import SearchableSelect from './SearchableSelect';
import { useDebounce } from '../hooks/useDebounce';
import { formatDate as formatSystemDate } from '../utils/formatUtils';
import { fetchIncidentOrderLines, fetchIncidentOrders } from '../services/dailyCallCustomerDetailService';
import type { IncidentOrder, IncidentOrderLine, IncidentOrderSelection } from '../types';

/**
 * Case 189: an incident report is filed against one order ref # (DR / Invoice)
 * of the customer, with one or more of that order's parts and quantities.
 */
export interface IncidentOrderPickerState {
  order: IncidentOrder | null;
  lines: IncidentOrderLine[];
  /** Picked lines keyed by linv_refno|item_code, value = affected quantity as typed. */
  picked: Record<string, string>;
}

export const EMPTY_INCIDENT_ORDER_PICKER: IncidentOrderPickerState = { order: null, lines: [], picked: {} };

export const incidentOrderLineKey = (line: { linv_refno?: string; item_code?: string }) =>
  `${line.linv_refno || ''}|${line.item_code || ''}`;

export const incidentOrderLabel = (order: Pick<IncidentOrder, 'type' | 'doc_no' | 'refno'>) =>
  `${order.type === 'order_slip' ? 'DR' : 'Invoice'} ${order.doc_no || order.refno}`;

const orderOptionValue = (order: Pick<IncidentOrder, 'type' | 'refno'>) => `${order.type}:${order.refno}`;

/** Returns a message for the first problem, or '' when the selection can be saved. */
export const validateIncidentOrderPicker = (state: IncidentOrderPickerState, requireParts: boolean): string => {
  if (!state.order) return 'Select the order ref # (DR / Invoice) for this incident report.';
  const pickedKeys = Object.keys(state.picked);
  if (requireParts && pickedKeys.length === 0) return 'Select at least one affected part from the order.';
  for (const key of pickedKeys) {
    const line = state.lines.find((entry) => incidentOrderLineKey(entry) === key);
    const quantity = Number(state.picked[key]);
    if (!line) continue;
    if (!Number.isFinite(quantity) || quantity <= 0) return `Enter the affected quantity for ${line.part_no || line.item_code}.`;
    if (quantity > Number(line.qty)) {
      return `Affected quantity for ${line.part_no || line.item_code} cannot be more than the ${Number(line.qty)} ordered.`;
    }
  }
  return '';
};

export const toIncidentOrderSelection = (state: IncidentOrderPickerState): IncidentOrderSelection | null => {
  if (!state.order) return null;
  return {
    order: { type: state.order.type, refno: state.order.refno },
    items: state.lines
      .filter((line) => state.picked[incidentOrderLineKey(line)] !== undefined)
      .map((line) => ({
        linv_refno: line.linv_refno,
        item_code: line.item_code,
        quantity: Number(state.picked[incidentOrderLineKey(line)]),
      })),
  };
};

interface IncidentOrderPartsPickerProps {
  contactId: string;
  value: IncidentOrderPickerState;
  onChange: (next: IncidentOrderPickerState) => void;
  requireParts: boolean;
  disabled?: boolean;
  error?: string;
  /** Pre-picked parts (editing an existing report) applied once the order's lines load. */
  initialPicked?: Record<string, string>;
}

const formatOrderDate = (value: string) => {
  const parsed = new Date(`${value.split(' ')[0].split('T')[0]}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : formatSystemDate(parsed);
};

const formatQty = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2));

const IncidentOrderPartsPicker: React.FC<IncidentOrderPartsPickerProps> = ({
  contactId,
  value,
  onChange,
  requireParts,
  disabled = false,
  error,
  initialPicked,
}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [orders, setOrders] = useState<IncidentOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [loadingLines, setLoadingLines] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!contactId) return;
    let cancelled = false;
    setLoadingOrders(true);
    fetchIncidentOrders(contactId, debouncedSearch)
      .then((rows) => {
        if (!cancelled) setOrders(rows);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Unable to load this customer\'s orders.');
      })
      .finally(() => {
        if (!cancelled) setLoadingOrders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [contactId, debouncedSearch]);

  const selectedOrderKey = value.order ? orderOptionValue(value.order) : '';
  const orderType = value.order?.type;
  const orderRefno = value.order?.refno;

  // Load the order's lines whenever another order is picked.
  useEffect(() => {
    if (!contactId || !orderType || !orderRefno) return;
    let cancelled = false;
    setLoadingLines(true);
    setLoadError('');
    fetchIncidentOrderLines(contactId, orderType, orderRefno)
      .then((lines) => {
        if (cancelled) return;
        const lineKeys = new Set(lines.map(incidentOrderLineKey));
        const picked: Record<string, string> = {};
        Object.entries(initialPicked || {}).forEach(([key, qty]) => {
          if (lineKeys.has(key)) picked[key] = qty;
        });
        onChange({ order: value.order, lines, picked });
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Unable to load the order items.');
      })
      .finally(() => {
        if (!cancelled) setLoadingLines(false);
      });
    return () => {
      cancelled = true;
    };
    // Only refetch when the order itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId, orderType, orderRefno]);

  const options = useMemo(() => {
    const list = value.order && !orders.some((order) => orderOptionValue(order) === selectedOrderKey)
      ? [value.order, ...orders]
      : orders;
    return list.map((order) => ({
      value: orderOptionValue(order),
      label: `${incidentOrderLabel(order)}${order.date ? ` · ${formatOrderDate(order.date)}` : ''}`,
      keywords: [order.doc_no, order.refno],
    }));
  }, [orders, selectedOrderKey, value.order]);

  const handleSelectOrder = (optionValue: string) => {
    const next = [value.order, ...orders].find((order) => order && orderOptionValue(order) === optionValue) || null;
    if (!next || orderOptionValue(next) === selectedOrderKey) return;
    onChange({ order: next, lines: [], picked: {} });
  };

  const togglePart = (line: IncidentOrderLine) => {
    const key = incidentOrderLineKey(line);
    const picked = { ...value.picked };
    if (picked[key] !== undefined) {
      delete picked[key];
    } else {
      picked[key] = '1';
    }
    onChange({ ...value, picked });
  };

  const setQuantity = (line: IncidentOrderLine, quantity: string) => {
    onChange({ ...value, picked: { ...value.picked, [incidentOrderLineKey(line)]: quantity } });
  };

  return (
    <div className="space-y-3">
      <div>
        <label id="incident-order-label" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
          Order Ref # (DR / Invoice) <span className="text-red-500">*</span>
        </label>
        <SearchableSelect
          value={selectedOrderKey}
          options={options}
          onChange={handleSelectOrder}
          onSearch={setSearch}
          loading={loadingOrders}
          placeholder="Select the DR / Invoice of this complaint"
          searchPlaceholder="Search DR / Invoice no."
          emptyMessage="No DR / Invoice found for this customer"
          disabled={disabled}
          ariaLabelledBy="incident-order-label"
          dropdownZIndex={11100}
          buttonClassName={error && !value.order ? 'border-red-500 dark:border-red-500' : ''}
        />
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          The sales return for this incident report will be filed against this order.
        </p>
      </div>

      {value.order && (
        <div>
          <p className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">
            Affected Parts {requireParts && <span className="text-red-500">*</span>}
          </p>
          {loadingLines ? (
            <div className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400" role="status">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading order items...
            </div>
          ) : value.lines.length === 0 ? (
            <p className="rounded-lg border border-gray-200 px-3 py-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              This order has no items.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-900/40 dark:text-gray-400">
                  <tr>
                    <th scope="col" className="w-10 px-3 py-2"><span className="sr-only">Affected</span></th>
                    <th scope="col" className="px-3 py-2">Part No.</th>
                    <th scope="col" className="px-3 py-2">Description</th>
                    <th scope="col" className="px-3 py-2 text-right">Ordered</th>
                    <th scope="col" className="w-28 px-3 py-2 text-right">Affected Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {value.lines.map((line) => {
                    const key = incidentOrderLineKey(line);
                    const isPicked = value.picked[key] !== undefined;
                    const partLabel = line.part_no || line.item_code;
                    return (
                      <tr key={key} className={isPicked ? 'bg-blue-50/60 dark:bg-blue-900/20' : ''}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={isPicked}
                            onChange={() => togglePart(line)}
                            disabled={disabled}
                            aria-label={`Affected part ${partLabel}`}
                            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-900 dark:text-gray-100">
                          {partLabel}
                          {line.brand && <span className="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">{line.brand}</span>}
                        </td>
                        <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{line.description || '-'}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-700 dark:text-gray-300">
                          {formatQty(Number(line.qty))}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            max={Number(line.qty)}
                            value={value.picked[key] ?? ''}
                            onChange={(event) => setQuantity(line, event.target.value)}
                            disabled={disabled || !isPicked}
                            aria-label={`Affected quantity for ${partLabel}`}
                            className="w-24 rounded-md border border-gray-300 px-2 py-1 text-right text-sm tabular-nums focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:disabled:bg-gray-800"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {(error || loadError) && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error || loadError}</p>
      )}
    </div>
  );
};

export default IncidentOrderPartsPicker;
