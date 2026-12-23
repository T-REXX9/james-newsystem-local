import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { Search, Plus, Trash2, FileText, Loader2, Printer } from 'lucide-react';
import ReactDOM from 'react-dom';
import {
  SalesReturnIncidentReport,
  SalesReturnItem,
  SalesReturnRecord,
  SalesReturnSourceDocument,
  SourceItem,
  salesReturnService,
} from '../services/salesReturnLocalApiService';
import { Contact } from '../types';
import { fetchContacts, fetchPurchasedItems } from '../services/customerDatabaseLocalApiService';
import { isCustomerContact } from '../utils/customerClassification';
import CustomerAutocomplete from './CustomerAutocomplete';
import CustomerStarIndicator from './CustomerStarIndicator';
import { useDebounce } from '../hooks/useDebounce';
import { canBackdatePosting, canPerformAction } from '../utils/actionPermissions';
import { canMutateDocumentDateField, localTodayYmd, validateDocumentDateWrite } from '../utils/backdatedPosting';
import { formatAccountingTimestamp, formatDate as formatPhilippineDate } from '../utils/formatUtils';

import { shouldSuppressAuthError } from '../services/localApiAuth';
type SourceDocument = SalesReturnSourceDocument;

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

const formatLegacyCreditMemoDate = (value?: string): string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return '';
  return formatPhilippineDate(value.slice(0, 10));
};

export const SalesReturnPrintDocument: React.FC<{
  record: SalesReturnRecord;
  items: SalesReturnItem[];
}> = ({ record, items }) => {
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const discountedSubtotal = Math.max(0, subtotal - record.ldiscount_amt);

  return (
    <article id="sales-return-print-document" className="sales-return-print-document">
      <style>{`.sales-return-print-document { display: none; }
        @media print {
          @page { size: 8.5in 6.5in; margin-top: 0.5cm; margin-left: 1cm; margin-right: 1cm; margin-bottom: 1cm; size: portrait; }
          body * { visibility: hidden !important; }
          #sales-return-print-document, #sales-return-print-document * { visibility: visible !important; }
          #sales-return-print-document { display: block !important; position: absolute; left: 0; top: 0; width: 100%; padding: 0; background: #fff; color: #000; font: 10pt Tahoma, Verdana, Times, serif; }
          .sales-return-print-heading { text-align: center; font: 17pt Tahoma, Verdana, Times, serif; color: #000; font-weight: 400; }
          .sales-return-print-meta { display: table; width: 100%; margin: 8pt 0 14pt; }
          .sales-return-print-meta-row { display: grid; grid-template-columns: 45% 10% 45%; min-height: 24pt; align-items: start; }
          .sales-return-print-meta-cell { font: 12pt Tahoma, Verdana, Times, serif; text-transform: uppercase; }
          .sales-return-print-meta-cell span { font: 12pt Tahoma, Verdana, Times, serif; text-decoration: underline; }
          .sales-return-print-table, .sales-return-print-remarks { width: 100%; border-collapse: collapse; margin-top: 0; text-align: left; }
          .sales-return-print-table th, .sales-return-print-table td, .sales-return-print-remarks th { border: 1px solid #110000; padding: 3px; color: #000; font-size: 10pt; }
          .sales-return-print-table thead th { text-align: center; font-size: 12pt; }
          .sales-return-print-total-label { text-align: right; }
          .sales-return-print-remarks { margin-top: 10pt; }
          .sales-return-print-remarks th { height: 34pt; text-align: left; vertical-align: top; }
        }`}</style>
      <header className="sales-return-print-heading">
        <div><u>CREDIT MEMO</u></div>
      </header>
      <section className="sales-return-print-meta">
        <div className="sales-return-print-meta-row">
          <div className="sales-return-print-meta-cell">Customer: <span>{record.customer_name}</span></div><div />
          <div className="sales-return-print-meta-cell">CM No: <span>{record.lcredit_no}</span></div>
        </div>
        <div className="sales-return-print-meta-row">
          <div className="sales-return-print-meta-cell">Address: <span>{record.lsales_address}</span></div><div />
          <div className="sales-return-print-meta-cell">Date: <span>{formatLegacyCreditMemoDate(record.ldate)}</span></div>
        </div>
        <div className="sales-return-print-meta-row">
          <div className="sales-return-print-meta-cell">Attn: <span>{record.lmy_refno}</span></div><div /><div />
        </div>
      </section>
      <table className="sales-return-print-table">
        <thead>
          <tr><th width="2%" /><th colSpan={3} width="10%">QUANTITY</th><th /><th width="10%">INV/DR</th><th width="13%" /><th width="10%" /><th width="10%" /></tr>
          <tr><th>NO.</th><th>ORD</th><th>RTN</th><th>SHORT</th><th>PARTICULAR</th><th>NO.</th><th>DATE</th><th>U/PRICE</th><th>AMOUNT</th></tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id}>
              <td>{index + 1}</td><td>{item.original_qty.toFixed(2)}</td><td>{item.qty.toFixed(2)}</td><td />
              <td>{[item.part_no, item.description].filter(Boolean).join(' ') || item.item_code}</td>
              <td>{record.linvoice_no || '—'}</td><td>{formatLegacyCreditMemoDate(record.ldaterec || record.ldate)}</td>
              <td>{item.unit_price.toFixed(2)}</td><td>{item.amount.toFixed(2)}</td>
            </tr>
          ))}
          <tr><td colSpan={8} className="sales-return-print-total-label"><strong>TOTAL</strong></td><td><strong>{discountedSubtotal.toFixed(2)}</strong></td></tr>
        </tbody>
      </table>
      <table className="sales-return-print-remarks"><tbody><tr><th>Remarks: {record.internal_remarks || '—'}</th></tr></tbody></table>
    </article>
  );
};

export const calculateSalesReturnPostedAmount = (subtotal: number, discount: number): number =>
  Math.max(0, subtotal - discount);

const formatDate = (value?: string): string => {
  if (!value) return 'N/A';
  return formatPhilippineDate(value);
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const getSourceItemReturnLimit = (item: SourceItem, isNoReference: boolean): number => item.is_catalog_item
  ? 1
  : isNoReference ? item.remaining_qty : item.original_qty;

/* -------------------------------------------------------------------------- */
/*  Confirmation Dialog                                                        */
/* -------------------------------------------------------------------------- */
const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'Confirm', onConfirm, onCancel }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/40">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-h-[90vh] max-w-sm w-full overflow-y-auto mx-4 p-6">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">{title}</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-6">{message}</p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-4 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm hover:bg-blue-700"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Source Items Modal (pick items from linked Invoice/OR)                      */
/* -------------------------------------------------------------------------- */
export const SourceItemsModal: React.FC<{
  open: boolean;
  sourceItems: SourceItem[];
  loading: boolean;
  isNoReference: boolean;
  emptyMessage?: string;
  onAdd: (item: SourceItem, qty: number, remark: string) => void;
  onClose: () => void;
  onSearch?: (query: string) => void;
}> = ({ open, sourceItems, loading, isNoReference, emptyMessage, onAdd, onClose, onSearch }) => {
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [remarks, setRemarks] = useState<Record<number, string>>({});
  const [itemSearch, setItemSearch] = useState('');

  useEffect(() => {
    if (open) {
      setItemSearch('');
      const defaults: Record<number, number> = {};
      sourceItems.forEach((si) => {
        defaults[si.source_item_id] = getSourceItemReturnLimit(si, isNoReference);
      });
      setQuantities(defaults);
      setRemarks(Object.fromEntries(sourceItems.map((si) => [si.source_item_id, si.remark || ''])));
    }
  }, [open, sourceItems, isNoReference]);

  if (!open) return null;
  const searchNeedle = itemSearch.trim().toLowerCase();
  const visibleSourceItems = sourceItems
    .filter((item) => !searchNeedle || [item.item_code, item.part_no, item.description, item.brand]
      .some((value) => String(value || '').toLowerCase().includes(searchNeedle)))
    .slice(0, 150);

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/40">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-3xl w-full mx-4 max-h-[80vh] flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Add Return Items</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl font-bold">×</button>
        </div>
        <div className="flex-1 overflow-auto p-4">
          {loading ? (
            <div className="text-center py-8 text-sm text-slate-500">Loading source items...</div>
          ) : sourceItems.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-500">
              {emptyMessage || 'No items were found on the linked source document.'}
            </div>
          ) : (
            <>
            <input
              value={itemSearch}
              onChange={(event) => {
                setItemSearch(event.target.value);
                onSearch?.(event.target.value);
              }}
              placeholder="Search item code, part number or description"
              className="mb-3 h-[36px] w-full rounded border border-slate-300 px-3 text-sm"
            />
            <table className="w-full text-sm">
              <thead className="bg-slate-100 dark:bg-slate-700">
                <tr className="text-left text-xs uppercase tracking-wide">
                  <th className="px-3 py-2">Item Code</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2 text-right">{isNoReference ? 'Available' : 'Source Qty'}</th>
                  <th className="px-3 py-2 text-right">Return Qty</th>
                  <th className="px-3 py-2 text-right">Price</th>
                  <th className="px-3 py-2">Remark</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {visibleSourceItems.map((si) => (
                  <tr key={si.source_item_id} className="border-b border-slate-100 dark:border-slate-700">
                    <td className="px-3 py-2">{si.item_code}</td>
                    <td className="px-3 py-2">{si.description}</td>
                    <td className="px-3 py-2 text-right">{si.is_catalog_item ? '—' : isNoReference ? si.remaining_qty : si.original_qty}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={1}
                        max={getSourceItemReturnLimit(si, isNoReference)}
                        value={quantities[si.source_item_id] ?? getSourceItemReturnLimit(si, isNoReference)}
                        disabled={getSourceItemReturnLimit(si, isNoReference) <= 0}
                        onChange={(e) =>
                          setQuantities((prev) => ({
                            ...prev,
                            [si.source_item_id]: Math.max(1, Math.min(getSourceItemReturnLimit(si, isNoReference), Number(e.target.value) || 1)),
                          }))
                        }
                        className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-right text-sm"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">{peso.format(si.unit_price)}</td>
                    <td className="px-3 py-2"><input aria-label={`Remark for ${si.item_code}`} value={remarks[si.source_item_id] || ''} onChange={(event) => setRemarks((prev) => ({ ...prev, [si.source_item_id]: event.target.value }))} className="w-32 rounded border border-slate-300 px-2 py-1 text-sm" /></td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => onAdd(si, quantities[si.source_item_id] ?? getSourceItemReturnLimit(si, isNoReference), remarks[si.source_item_id] || '')}
                        disabled={getSourceItemReturnLimit(si, isNoReference) <= 0}
                        className="px-3 py-1 rounded bg-blue-600 text-white text-xs hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Add
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </>
          )}
        </div>
        <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Source Document Autocomplete                                               */
/*  Unified search for Invoices + Order Slips — mirrors old system's           */
/*  tbl_invoice_or search that returns both types in one dropdown.             */
/* -------------------------------------------------------------------------- */
export const SourceDocAutocomplete: React.FC<{
  documents: SourceDocument[];
  customers: Contact[];
  selectedDoc: SourceDocument | null;
  onSelect: (doc: SourceDocument) => void;
  onSearch: (query: string) => Promise<SourceDocument[]>;
  disabled?: boolean;
  placeholder?: string;
  inputClassName?: string;
}> = ({ documents, customers, selectedDoc, onSelect, onSearch, disabled = false, placeholder = 'Search invoice or OR number...', inputClassName = '' }) => {
  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const [query, setQuery] = useState(selectedDoc?.doc_no || '');
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debouncedQuery = useDebounce(query, 250);
  const [remoteResults, setRemoteResults] = useState<SourceDocument[] | null>(null);
  const [remoteSearching, setRemoteSearching] = useState(false);
  const searchRequestRef = useRef(0);

  useEffect(() => {
    setQuery(selectedDoc?.doc_no || '');
  }, [selectedDoc]);

  useEffect(() => {
    const trimmedQuery = debouncedQuery.trim();
    if (!trimmedQuery || selectedDoc?.doc_no === trimmedQuery) {
      setRemoteResults(null);
      setRemoteSearching(false);
      return undefined;
    }

    const requestId = ++searchRequestRef.current;
    setRemoteSearching(true);
    onSearch(trimmedQuery)
      .then((matches) => {
        if (searchRequestRef.current === requestId) setRemoteResults(matches);
      })
      .catch(() => {
        if (searchRequestRef.current === requestId) setRemoteResults([]);
      })
      .finally(() => {
        if (searchRequestRef.current === requestId) setRemoteSearching(false);
      });

    return () => {
      if (searchRequestRef.current === requestId) searchRequestRef.current += 1;
    };
  }, [debouncedQuery, onSearch, selectedDoc?.doc_no]);

  const updatePosition = useCallback(() => {
    if (inputRef.current && showDropdown) {
      const rect = inputRef.current.getBoundingClientRect();
      setDropdownStyle({
        position: 'fixed',
        top: `${rect.bottom + 4}px`,
        left: `${rect.left}px`,
        width: `${Math.max(rect.width, 360)}px`,
        maxHeight: '320px',
        zIndex: 9999,
      });
    }
  }, [showDropdown]);

  useEffect(() => {
    if (!showDropdown) return undefined;
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [showDropdown, updatePosition]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      const dropdownEl = document.getElementById('source-doc-autocomplete-dropdown');
      if (dropdownEl?.contains(target)) return;
      setShowDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const results = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const source = q && remoteResults !== null ? remoteResults : documents;
    const sorted = [...source].sort((a, b) => b.sales_date.localeCompare(a.sales_date));
    if (!q) return sorted.slice(0, 50);
    if (remoteResults !== null) return sorted;
    return sorted.filter((doc) => {
      const no = doc.doc_no?.toLowerCase() || '';
      const id = doc.id?.toLowerCase() || '';
      const custName = customerMap.get(doc.contact_id)?.company?.toLowerCase() || '';
      return no.includes(q) || id.includes(q) || custName.includes(q);
    });
  }, [debouncedQuery, documents, remoteResults, customerMap]);

  useEffect(() => {
    setSelectedIndex(-1);
  }, [results]);

  const handleSelect = (doc: SourceDocument) => {
    onSelect(doc);
    setQuery(doc.doc_no || doc.id);
    setShowDropdown(false);
    setSelectedIndex(-1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!showDropdown && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setShowDropdown(true);
      return;
    }
    if (!showDropdown) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((prev) => (prev < results.length - 1 ? prev + 1 : prev));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (selectedIndex >= 0 && results[selectedIndex]) handleSelect(results[selectedIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setShowDropdown(false);
    }
  };

  const isSearching = query !== debouncedQuery || remoteSearching;

  return (
    <div className="relative" ref={wrapperRef}>
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-2 flex items-center pointer-events-none">
          {isSearching ? (
            <Loader2 className="h-3.5 w-3.5 text-brand-blue animate-spin" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-slate-400" />
          )}
        </div>
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          placeholder={placeholder}
          className={`block w-full pl-8 pr-3 py-1.5 border rounded-md leading-5 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-blue/50 focus:border-brand-blue sm:text-xs transition-shadow ${disabled ? 'opacity-60 cursor-not-allowed' : ''} ${inputClassName}`}
          onChange={(e) => {
            setQuery(e.target.value);
            setShowDropdown(true);
          }}
          onFocus={() => {
            if (!disabled) {
              setShowDropdown(true);
              requestAnimationFrame(updatePosition);
            }
          }}
          onKeyDown={handleKeyDown}
          autoComplete="off"
        />
      </div>

      {showDropdown && ReactDOM.createPortal(
        <div
          id="source-doc-autocomplete-dropdown"
          className="fixed bg-white dark:bg-slate-900 shadow-xl rounded-md py-1 text-base ring-1 ring-black ring-opacity-5 overflow-auto focus:outline-none sm:text-sm border border-slate-200 dark:border-slate-700"
          style={dropdownStyle}
        >
          <div className="sticky top-0 z-10 px-3 py-1.5 bg-slate-50 dark:bg-slate-800/50 backdrop-blur-sm border-b border-slate-100 dark:border-slate-700/50 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
            <span>Invoice / OR Matches</span>
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-1"><kbd className="font-mono bg-slate-200 dark:bg-slate-700 px-1 rounded">↓</kbd> Navigate</span>
              <span className="flex items-center gap-1"><kbd className="font-mono bg-slate-200 dark:bg-slate-700 px-1 rounded">↵</kbd> Select</span>
            </span>
          </div>

          {results.length > 0 ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((doc, index) => {
                const isSelected = index === selectedIndex;
                const typeBadgeCls = doc.type === 'Invoice'
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
                return (
                  <li
                    key={`${doc.type}-${doc.id}`}
                    className={`cursor-pointer select-none relative py-2 pl-3 pr-4 group transition-colors ${isSelected
                      ? 'bg-brand-blue/10 dark:bg-brand-blue/20'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                    onClick={() => handleSelect(doc)}
                    onMouseEnter={() => setSelectedIndex(index)}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`mt-0.5 p-1.5 rounded ${isSelected ? 'bg-brand-blue text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-bold ${isSelected ? 'text-brand-blue' : 'text-slate-900 dark:text-white'}`}>
                            {doc.doc_no || doc.id}
                          </span>
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${typeBadgeCls}`}>
                            {doc.type}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                          {customerMap.get(doc.contact_id)?.company || 'Unknown Customer'}
                        </div>
                        <div className="flex items-center gap-3 mt-1 text-[10px] text-slate-400">
                          <span>Date: {formatDate(doc.sales_date)}</span>
                          <span>•</span>
                          <span>Sales Agent: {doc.sales_person || '—'}</span>
                          <span>•</span>
                          <span>Total: {peso.format(doc.grand_total)}</span>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
              <p className="text-sm font-medium">No invoices or order slips found</p>
              <p className="text-xs mt-1">Try searching by document number or customer name.</p>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Incident Report # picker (case 189)                                        */
/*  Pending incident reports of the selected customer. Reports tied to the     */
/*  selected DR/Invoice are listed first.                                      */
/* -------------------------------------------------------------------------- */
const INCIDENT_ISSUE_LABELS: Record<string, string> = {
  product_quality: 'Product Quality',
  service_quality: 'Service Quality',
  delivery: 'Delivery',
  lbc_rto: 'LBC RTO',
  other: 'Other',
};

const incidentOptionLabel = (report: SalesReturnIncidentReport): string => [
  report.ir_number || 'IR (no number)',
  report.report_date ? formatDate(report.report_date) : '',
  INCIDENT_ISSUE_LABELS[report.issue_type] || report.issue_type,
  report.part_no || report.item_code,
  report.orders.length > 0
    ? `Order ${report.orders.map((order) => (order.date ? `${order.number} (${formatDate(order.date)})` : order.number)).join(', ')}`
    : 'No order linked',
  report.approval_status === 'approved' ? 'Approved' : 'Pending approval',
].filter(Boolean).join(' · ');

export const IncidentReportSelect: React.FC<{
  customerId: string;
  refno?: string;
  documentNumbers?: string[];
  value: string;
  onChange: (incidentReportId: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  emptyCustomerHint?: string;
  className?: string;
}> = ({ customerId, refno = '', documentNumbers = [], value, onChange, disabled = false, invalid = false, emptyCustomerHint = 'Select a customer first.', className = '' }) => {
  const [reports, setReports] = useState<SalesReturnIncidentReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!customerId) {
      setReports([]);
      setLoadError('');
      return undefined;
    }
    let active = true;
    setLoading(true);
    setLoadError('');
    salesReturnService.incidentReports(customerId, refno)
      .then((rows) => { if (active) setReports(rows); })
      .catch((err) => {
        if (!active || shouldSuppressAuthError(err)) return;
        setReports([]);
        setLoadError(err?.message || 'Unable to load incident reports.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [customerId, refno]);

  const documentKey = documentNumbers.map((doc) => doc.trim().toLowerCase()).filter(Boolean).join('|');
  const { matching, others } = useMemo(() => {
    const docs = new Set(documentKey ? documentKey.split('|') : []);
    const isMatch = (report: SalesReturnIncidentReport) => report.transaction_numbers
      .some((number) => docs.has(number.trim().toLowerCase()));
    return {
      matching: reports.filter(isMatch),
      others: reports.filter((report) => !isMatch(report)),
    };
  }, [reports, documentKey]);

  const valueMissing = Boolean(value) && !loading && !loadError && !reports.some((report) => report.id === value);
  let hint = '';
  if (!customerId) hint = emptyCustomerHint;
  else if (loadError) hint = loadError;
  else if (!loading && reports.length === 0) hint = 'No pending incident report for this customer. Report the issue in an incident report first.';
  else if (valueMissing) hint = 'This incident report is no longer available for this customer. Choose another.';

  return (
    <div className="min-w-0">
      <select
        aria-label="Incident Report #"
        value={valueMissing ? '' : value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled || !customerId || loading}
        aria-invalid={invalid || valueMissing || undefined}
        className={`w-full min-w-0 rounded-md border bg-white px-2 dark:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 ${invalid || valueMissing ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'} ${className}`}
      >
        <option value="">{loading ? 'Loading incident reports...' : 'Select incident report #'}</option>
        {matching.length > 0 && (
          <optgroup label="Linked to selected DR/Invoice">
            {matching.map((report) => <option key={report.id} value={report.id}>{incidentOptionLabel(report)}</option>)}
          </optgroup>
        )}
        {others.length > 0 && (matching.length > 0
          ? <optgroup label="Other incident reports">{others.map((report) => <option key={report.id} value={report.id}>{incidentOptionLabel(report)}</option>)}</optgroup>
          : others.map((report) => <option key={report.id} value={report.id}>{incidentOptionLabel(report)}</option>))}
      </select>
      {hint && <p className={`mt-1 text-[11px] ${loadError || valueMissing || invalid ? 'text-red-600' : 'text-slate-500'}`}>{hint}</p>}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Pending incident reports list (case 189 owner follow-up)                   */
/*  Every customer's IRs still waiting for a sales return. Picking a row       */
/*  selects the IR and fills in its customer and order where possible.        */
/* -------------------------------------------------------------------------- */
const RETURN_ACTION_LABELS: Record<string, string> = {
  return_to_stock: 'Return to stock',
  return_to_factory: 'Return to factory',
};

export const PendingIncidentReportList: React.FC<{
  reports: SalesReturnIncidentReport[];
  loading: boolean;
  error: string;
  selectedId: string;
  onPick: (report: SalesReturnIncidentReport) => void;
}> = ({ reports, loading, error, selectedId, onPick }) => {
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? reports.filter((report) => [
      report.customer_name, report.ir_number, report.reported_by,
      ...report.orders.map((order) => order.number),
    ].some((value) => value.toLowerCase().includes(needle)))
    : reports;

  return (
    <section aria-labelledby="pending-incident-reports-title" className="rounded-md border border-slate-200 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <h4 id="pending-incident-reports-title" className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Pending Incident Reports {!loading && <span className="font-normal text-slate-500">({reports.length})</span>}
        </h4>
        <input
          aria-label="Search pending incident reports"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Search company, IR #, order ref #, reported by"
          className="h-[32px] w-full min-w-0 rounded border border-slate-300 px-2 text-xs sm:w-[280px] dark:border-slate-600 dark:bg-slate-800"
        />
      </div>
      <div className="max-h-[260px] overflow-auto">
        <table className="w-full min-w-[760px] border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-3 py-2">Company</th>
              <th className="px-3 py-2">IR #</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Order Ref #</th>
              <th className="px-3 py-2">Reported By</th>
              <th className="px-3 py-2">Action</th>
              <th className="px-3 py-2"><span className="sr-only">Select</span></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={7} className="px-3 py-4 text-slate-500">Loading pending incident reports...</td></tr>}
            {!loading && error && <tr><td colSpan={7} className="px-3 py-4 text-red-600">{error}</td></tr>}
            {!loading && !error && visible.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-4 text-slate-500">{reports.length === 0 ? 'No pending incident reports.' : 'No incident reports match your search.'}</td></tr>
            )}
            {!loading && !error && visible.map((report) => {
              const isSelected = report.id === selectedId;
              return (
                <tr key={report.id} className={`border-t border-slate-100 dark:border-slate-700 ${isSelected ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}>
                  <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-100">{report.customer_name || 'Unknown Customer'}</td>
                  <td className="whitespace-nowrap px-3 py-2">{report.ir_number || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">{report.report_date ? formatDate(report.report_date) : '—'}</td>
                  <td className="px-3 py-2">
                    {report.orders.length > 0
                      ? report.orders.map((order) => (
                        <div key={`${order.number}-${order.date}`} className="whitespace-nowrap">
                          {order.number}{order.date ? <span className="text-slate-500"> · {formatDate(order.date)}</span> : null}
                        </div>
                      ))
                      : <span className="text-slate-400">No order linked</span>}
                  </td>
                  <td className="px-3 py-2">{report.reported_by || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {RETURN_ACTION_LABELS[report.return_disposition] || <span className="text-amber-700">Awaiting approval</span>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onPick(report)}
                      aria-pressed={isSelected}
                      aria-label={`Select ${report.ir_number || 'incident report'} for ${report.customer_name || 'customer'}`}
                      className={`rounded px-3 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isSelected ? 'bg-blue-600 text-white' : 'border border-blue-600 text-blue-700 hover:bg-blue-50 dark:text-blue-300'}`}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/*  Create Credit Memo Modal                                                   */
/* -------------------------------------------------------------------------- */
const CreateModal: React.FC<{
  open: boolean;
  onCreated: (record: SalesReturnRecord) => void;
  onClose: () => void;
}> = ({ open, onCreated, onClose }) => {
  const [form, setForm] = useState({
    customer_id: '',
    invoice_refno: '',
    type: 'Invoice' as string,
    salesman: '',
    remark: '',
    date: new Date().toISOString().slice(0, 10),
    ship_via: '', tracking_no: '', note: '', complaint_note: '',
    discount_amt: '0', invoice_no: '', transaction_refno: '',
    incident_report_id: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [customers, setCustomers] = useState<Contact[]>([]);
  const [sourceDocs, setSourceDocs] = useState<SourceDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<SourceDocument | null>(null);
  const [pendingReports, setPendingReports] = useState<SalesReturnIncidentReport[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState('');
  const [pickedReport, setPickedReport] = useState<SalesReturnIncidentReport | null>(null);
  const pickRequestRef = useRef(0);

  const searchSourceDocs = useCallback(async (query: string): Promise<SourceDocument[]> => {
    return salesReturnService.sourceDocuments(query, 50);
  }, []);

  useEffect(() => {
    if (open) {
      setSelectedDoc(null);
      setPickedReport(null);
      setError('');
      setForm({
        customer_id: '',
        invoice_refno: '',
        type: 'Invoice',
        salesman: '',
        remark: '',
        date: new Date().toISOString().slice(0, 10),
        ship_via: '', tracking_no: '', note: '', complaint_note: '',
        discount_amt: '0', invoice_no: '', transaction_refno: '',
        incident_report_id: '',
      });
      fetchContacts().then(setCustomers).catch(() => setCustomers([]));
      salesReturnService.sourceDocuments('', 50).then(setSourceDocs).catch(() => setSourceDocs([]));
      setPendingLoading(true);
      setPendingError('');
      salesReturnService.pendingIncidentReports()
        .then(setPendingReports)
        .catch((err) => {
          if (shouldSuppressAuthError(err)) return;
          setPendingReports([]);
          setPendingError(err?.message || 'Unable to load pending incident reports.');
        })
        .finally(() => setPendingLoading(false));
    }
  }, [open]);

  // Case 189: step 1 is the order ref #. It sets the customer, so the
  // incident report # (step 2) always belongs to the order's customer.
  const handleDocSelect = (doc: SourceDocument) => {
    pickRequestRef.current += 1;
    setSelectedDoc(doc);
    setPickedReport((current) => (current && current.contact_id === doc.contact_id ? current : null));
    setForm((f) => ({
      ...f,
      invoice_refno: doc.id,
      invoice_no: doc.doc_no,
      type: doc.type,
      salesman: doc.sales_person || f.salesman,
      customer_id: doc.contact_id,
      incident_report_id: f.customer_id === doc.contact_id ? f.incident_report_id : '',
    }));
  };

  // Picking from the pending list selects the IR and its customer, then fills
  // in the order when the IR's order ref # matches exactly one DR/Invoice.
  const handlePickReport = async (report: SalesReturnIncidentReport) => {
    const requestId = ++pickRequestRef.current;
    setPickedReport(report);
    setError('');
    const keepOrder = selectedDoc?.contact_id === report.contact_id;
    if (!keepOrder) setSelectedDoc(null);
    setForm((f) => ({
      ...f,
      customer_id: report.contact_id,
      incident_report_id: report.id,
      ...(keepOrder ? {} : { invoice_refno: '', invoice_no: '', type: 'Invoice' }),
    }));
    if (keepOrder) return;

    for (const order of report.orders) {
      try {
        const matches = (await salesReturnService.sourceDocuments(order.number, 20)).filter((doc) =>
          doc.contact_id === report.contact_id && doc.doc_no.trim().toLowerCase() === order.number.trim().toLowerCase());
        if (pickRequestRef.current !== requestId) return;
        if (matches.length === 1) {
          const [doc] = matches;
          setSelectedDoc(doc);
          setForm((f) => ({
            ...f,
            invoice_refno: doc.id,
            invoice_no: doc.doc_no,
            type: doc.type,
            salesman: doc.sales_person || f.salesman,
          }));
          return;
        }
      } catch (err) {
        if (shouldSuppressAuthError(err)) return;
      }
    }
  };

  const orderCustomerName = selectedDoc
    ? customers.find((contact) => contact.id === selectedDoc.contact_id)?.company || selectedDoc.customer_name || 'Unknown Customer'
    : pickedReport?.customer_name
      || (form.customer_id ? customers.find((contact) => contact.id === form.customer_id)?.company : '')
      || '';

  const handleCreate = async () => {
    if (!form.invoice_refno) {
      setError('Select the order ref # (DR/Invoice) first. A sales return cannot be accepted without an order ref #.');
      return;
    }
    if (!form.customer_id) {
      setError('The selected order ref # has no customer.');
      return;
    }
    if (!form.incident_report_id) {
      setError('Select the incident report # for this sales return. All issues must be reported in an incident report first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const canMutateCreateDate = canMutateDocumentDateField({
        canEdit: true,
        hasBackdatedPosting: canBackdatePosting(),
        isPosted: false,
      });
      const resolvedDate = canMutateCreateDate ? form.date : localTodayYmd();
      const dateCheck = validateDocumentDateWrite({
        hasBackdatedPosting: canBackdatePosting(),
        proposedYmd: resolvedDate,
        previousYmd: null,
        todayYmd: localTodayYmd(),
      });
      if (!dateCheck.ok) {
        setError(dateCheck.reason);
        return;
      }
      const record = await salesReturnService.create({ ...form, date: resolvedDate } as Record<string, unknown>);
      onCreated(record);
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to create credit memo');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <section className="overflow-hidden rounded-[5px] border border-[#d8d8d8] bg-white">
      <div className="mx-auto max-w-[960px] p-6 md:p-8">
        <h3 className="text-lg font-semibold mb-4 text-slate-900 dark:text-slate-100">New Credit Memo</h3>

        <div className="mb-5">
          <PendingIncidentReportList
            reports={pendingReports}
            loading={pendingLoading}
            error={pendingError}
            selectedId={form.incident_report_id}
            onPick={(report) => void handlePickReport(report)}
          />
        </div>

        {error && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 text-red-700 px-3 py-2 text-sm">{error}</div>
        )}

        <div className="mx-auto grid max-w-[720px] grid-cols-1 gap-3 text-sm">
          <div className="block">
            <span className="text-slate-600 dark:text-slate-300 text-sm">Order Ref # (DR/Invoice) <span className="text-red-500">*</span></span>
            <SourceDocAutocomplete
              documents={sourceDocs}
              customers={customers}
              selectedDoc={selectedDoc}
              onSelect={handleDocSelect}
              onSearch={searchSourceDocs}
              placeholder="Search invoice or OR number..."
              inputClassName="border-slate-300 dark:border-slate-600"
            />
            <p className="text-[10px] text-slate-400 mt-0.5">
              {selectedDoc
                ? `${selectedDoc.type} ${selectedDoc.doc_no} · Order date: ${formatDate(selectedDoc.sales_date)}`
                : pickedReport
                  ? `Choose the order ref # for ${pickedReport.customer_name || 'this customer'}${pickedReport.orders.length > 0 ? ` (IR lists ${pickedReport.orders.map((order) => order.number).join(', ')})` : ''}.`
                  : 'Step 1: choose the order, or pick a pending incident report above.'}
            </p>
          </div>
          <label className="block">
            <span className="text-slate-600 dark:text-slate-300">Customer</span>
            <input
              aria-label="Customer"
              readOnly
              value={orderCustomerName}
              placeholder="Filled from the order ref #"
              className="w-full mt-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-700"
            />
          </label>
          <div className="block">
            <span className="text-slate-600 dark:text-slate-300 text-sm">Incident Report # <span className="text-red-500">*</span></span>
            <IncidentReportSelect
              customerId={form.customer_id}
              documentNumbers={[form.invoice_no, form.invoice_refno]}
              value={form.incident_report_id}
              onChange={(incidentReportId) => {
                setPickedReport(pendingReports.find((report) => report.id === incidentReportId) || null);
                setForm((f) => ({ ...f, incident_report_id: incidentReportId }));
              }}
              emptyCustomerHint="Step 2: choose the order ref # first, or pick a pending incident report above."
              className="mt-1 h-[38px] text-sm"
            />
          </div>
          <label className="block">
            <span className="text-slate-600 dark:text-slate-300">Ship Via</span>
            <input value={form.ship_via} onChange={(e) => setForm((f) => ({ ...f, ship_via: e.target.value }))} className="w-full mt-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800" />
          </label>
          <label className="block">
            <span className="text-slate-600 dark:text-slate-300">Date</span>
            <input
              type="date"
              value={form.date}
              max={localTodayYmd()}
              disabled={!canMutateDocumentDateField({
                canEdit: true,
                hasBackdatedPosting: canBackdatePosting(),
                isPosted: false,
              })}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              className="w-full mt-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 dark:text-slate-300">Sales Agent</span>
            <input
              value={form.salesman}
              onChange={(e) => setForm((f) => ({ ...f, salesman: e.target.value }))}
              className="w-full mt-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 dark:text-slate-300">Tracking No.</span>
            <input value={form.tracking_no} onChange={(e) => setForm((f) => ({ ...f, tracking_no: e.target.value }))} className="w-full mt-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800" />
          </label>
          <label className="block">
            <span className="text-slate-600 dark:text-slate-300">Remark</span>
            <textarea
              value={form.remark}
              onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
              rows={2}
              className="w-full mt-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            />
          </label>
        </div>

        <div className="mx-auto mt-6 flex max-w-[720px] justify-end gap-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={busy}
            className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? 'Creating...' : 'Create'}
          </button>
        </div>
      </div>
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/*  Main Page                                                                  */
/* -------------------------------------------------------------------------- */
interface SalesReturnPageProps {
  initialMonth?: string;
  initialYear?: string;
  initialStatus?: string;
  initialSalesReturnRefNo?: string;
}

const SalesReturnPage: React.FC<SalesReturnPageProps> = ({ initialMonth, initialYear, initialStatus, initialSalesReturnRefNo }) => {
  const canAdd = canPerformAction('can_add');
  const canEdit = canPerformAction('can_edit');
  const canDelete = canPerformAction('can_delete');
  const canPost = canPerformAction('can_post');
  const canUnpost = canPerformAction('can_unpost');
  const hasBackdatedPosting = canBackdatePosting();
  const today = new Date();
  const [rows, setRows] = useState<SalesReturnRecord[]>([]);
  const [selectedRefno, setSelectedRefno] = useState(initialSalesReturnRefNo || '');
  const [ignoreInitialSalesReturnRefNo, setIgnoreInitialSalesReturnRefNo] = useState(false);
  const [selected, setSelected] = useState<SalesReturnRecord | null>(null);
  const [items, setItems] = useState<SalesReturnItem[]>([]);
  const [detailCustomers, setDetailCustomers] = useState<Contact[]>([]);
  const detailCustomerPickerContacts = useMemo(() => detailCustomers.filter(isCustomerContact), [detailCustomers]);
  const [dateDraft, setDateDraft] = useState(localTodayYmd());
  const [savingDate, setSavingDate] = useState(false);
  const [headerDraft, setHeaderDraft] = useState<Record<string, string>>({});
  const itemRefreshRef = useRef<{ refno: string; discount: string } | null>(null);
  const [savingHeader, setSavingHeader] = useState(false);

  const [loadingList, setLoadingList] = useState(false);
  const listRequestId = useRef(0);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(initialStatus || 'All');
  const [month, setMonth] = useState(initialMonth || String(today.getMonth() + 1).padStart(2, '0'));
  const [year, setYear] = useState(initialYear || String(today.getFullYear()));

  const [page, setPage] = useState(1);
  const [perPage] = useState(50);

  // Modals
  const [showCreate, setShowCreate] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSourceItems, setShowSourceItems] = useState(false);
  const [sourceItems, setSourceItems] = useState<SourceItem[]>([]);
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceSearch, setSourceSearch] = useState('');
  const debouncedSourceSearch = useDebounce(sourceSearch, 250);

  useEffect(() => {
    if (!initialMonth || !initialYear) return;
    setMonth(String(initialMonth).padStart(2, '0'));
    setYear(String(initialYear));
    if (initialStatus) setStatus(initialStatus);
    setPage(1);
  }, [initialMonth, initialStatus, initialYear]);

  // Confirm dialogs
  const [confirmAction, setConfirmAction] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    action: () => Promise<void>;
  }>({ open: false, title: '', message: '', confirmLabel: '', action: async () => {} });

  const isPending = selected?.lstatus?.toLowerCase() === 'pending' || selected?.lstatus === '';
  const isPosted = selected?.lstatus?.toLowerCase() === 'posted';
  // Case 190: Remark / Comment / Customer Complaint are correctable only on the creation day, posted or not.
  const canEditMessage = canEdit && Boolean(selected?.remarks_editable);
  const isNoReference = Boolean(selected && (!selected.linvoice_refno || selected.ltype === 'No Reference'));
  const canMutateDocDate = canMutateDocumentDateField({
    canEdit,
    hasBackdatedPosting,
    isPosted: Boolean(selected) && !isPending,
  });

  useEffect(() => {
    const itemRefresh = itemRefreshRef.current;
    itemRefreshRef.current = null;
    if (selected && itemRefresh?.refno === selected.lrefno) {
      // Only the items changed: follow the new discount but keep unsaved edits, including a typed discount.
      setHeaderDraft((prev) => (prev.discount_amt === itemRefresh.discount ? { ...prev, discount_amt: String(selected.ldiscount_amt) } : prev));
      return;
    }
    setDateDraft((selected?.ldate || '').slice(0, 10) || localTodayYmd());
    if (selected) setHeaderDraft({
      customer_id: selected.customer_id, invoice_refno: selected.linvoice_refno, invoice_no: selected.linvoice_no,
      transaction_refno: selected.ltransaction_refno, type: selected.linvoice_refno ? selected.ltype : '', discount_amt: String(selected.ldiscount_amt),
      tax_type: selected.ltax_type, salesman: selected.salesman, ship_via: selected.ship_via,
      tracking_no: selected.tracking_no, remark: selected.lremark, note: selected.lnote,
      complaint_note: selected.lcomplaintnote,
      incident_report_id: selected.incident_report_id,
    });
  }, [selected]);

  useEffect(() => {
    fetchContacts().then(setDetailCustomers).catch(() => setDetailCustomers([]));
  }, []);

  const updateHeaderDraft = (key: string, value: string) => setHeaderDraft((prev) => ({ ...prev, [key]: value }));
  const saveHeader = async () => {
    if (!selected || !isPending || !canEdit) return;
    setSavingHeader(true);
    setError('');
    try {
      const { incident_report_id: incidentReportId, ...headerFields } = headerDraft;
      const updated = await salesReturnService.update(selected.lrefno, {
        ...headerFields,
        ...(incidentReportId ? { incident_report_id: incidentReportId } : {}),
        discount_amt: Number(headerDraft.discount_amt) || 0,
      });
      setSelected(updated);
      setRows((prev) => prev.map((row) => row.lrefno === updated.lrefno ? updated : row));
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to update sales return');
    } finally { setSavingHeader(false); }
  };

  const saveMessage = async () => {
    if (!selected || !canEditMessage) return;
    setSavingHeader(true);
    setError('');
    try {
      const updated = await salesReturnService.updateMessage(selected.lrefno, {
        remark: headerDraft.remark || '',
        note: headerDraft.note || '',
        complaint_note: headerDraft.complaint_note || '',
      });
      setSelected(updated);
      setRows((prev) => prev.map((row) => row.lrefno === updated.lrefno ? updated : row));
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to update remarks');
    } finally { setSavingHeader(false); }
  };

  const selectedDetailCustomer = detailCustomers.find((contact) => contact.id === headerDraft.customer_id) || null;

  const saveDocumentDate = async () => {
    if (!selected || !canMutateDocDate) return;
    const dateCheck = validateDocumentDateWrite({
      hasBackdatedPosting,
      proposedYmd: dateDraft,
      previousYmd: selected.ldate,
      todayYmd: localTodayYmd(),
    });
    if (!dateCheck.ok) {
      setError(dateCheck.reason);
      return;
    }
    setSavingDate(true);
    setError('');
    try {
      const updated = await salesReturnService.update(selected.lrefno, { date: dateDraft });
      setSelected(updated);
      setRows((prev) => prev.map((row) => (row.lrefno === updated.lrefno ? { ...row, ldate: updated.ldate } : row)));
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to update date');
    } finally {
      setSavingDate(false);
    }
  };

  const loadList = useCallback(async (selection: 'preserve' | 'filter' | 'deleted' = 'preserve') => {
    const requestId = ++listRequestId.current;
    setLoadingList(true);
    setError('');
    try {
      const data = await salesReturnService.list({ search, status, month, year, page, perPage });
      if (requestId !== listRequestId.current) return;
      setRows(data.items);

      if (selection === 'deleted') {
        setSelectedRefno((current) => current || data.items[0]?.lrefno || '');
      } else if (selection === 'filter') {
        setSelectedRefno((current) => {
          if (initialSalesReturnRefNo && !ignoreInitialSalesReturnRefNo) return initialSalesReturnRefNo;
          return data.items.some((row) => row.lrefno === current) ? current : data.items[0]?.lrefno || '';
        });
      }
    } catch (err: any) {
      if (requestId !== listRequestId.current || shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to load sales return records');
    } finally {
      if (requestId === listRequestId.current) setLoadingList(false);
    }
  }, [search, status, month, year, page, perPage, initialSalesReturnRefNo, ignoreInitialSalesReturnRefNo]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    void loadList('filter');
  }, [search, status, month, year, page, initialSalesReturnRefNo]);

  useEffect(() => {
    if (!selectedRefno) {
      setSelected(null);
      setItems([]);
      setLoadingDetail(false);
      return;
    }

    let active = true;
    setLoadingDetail(true);
    setError('');
    void Promise.all([
      salesReturnService.show(selectedRefno),
      salesReturnService.items(selectedRefno),
    ]).then(([header, detailItems]) => {
      if (!active) return;
      setSelected(header);
      setItems(detailItems);
    }).catch((err) => {
      if (!active || shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to load sales return detail');
      setSelected(null);
      setItems([]);
    }).finally(() => {
      if (active) setLoadingDetail(false);
    });
    return () => { active = false; };
  }, [selectedRefno]);

  /* ---- Actions ---- */
  const handleCreated = (record: SalesReturnRecord) => {
    setShowCreate(false);
    setSelected(record);
    setItems([]);
    setSelectedRefno(record.lrefno);
    void loadList();
  };

  const openSourceItemsModal = async () => {
    if (!selectedRefno) return;
    setShowSourceItems(true);
    setSourceSearch('');
    setLoadingSource(true);
    try {
      if (selected && (!selected.linvoice_refno || selected.ltype === 'No Reference')) {
        await loadPurchasedReturnItems('');
      } else {
        const sourceRows = await salesReturnService.sourceItems(selectedRefno);
        setSourceItems(sourceRows);
      }
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to load source items');
      setSourceItems([]);
    } finally {
      setLoadingSource(false);
    }
  };

  const loadPurchasedReturnItems = async (search: string) => {
    const customerId = selected?.customer_id || '';
    if (!customerId) {
      setSourceItems([]);
      setError('A customer is required so return items can be limited to purchase history.');
      return;
    }
    const products = await fetchPurchasedItems(customerId, search, 150);
    setSourceItems(products
      .filter((item) => item.remaining_qty > 0)
      .map((item, index): SourceItem => ({
        source_item_id: index + 1,
        is_catalog_item: false,
        linv_refno: '',
        location: String((item as any).location || ''),
        item_code: item.item_code,
        part_no: item.part_no,
        brand: item.brand,
        description: item.description,
        unit_price: item.unit_price,
        original_qty: item.purchased_qty,
        remaining_qty: item.remaining_qty,
        unit: '',
        discount: 0,
      })));
  };

  useEffect(() => {
    if (!showSourceItems || (selected?.linvoice_refno && selected.ltype !== 'No Reference')) return;
    setLoadingSource(true);
    loadPurchasedReturnItems(debouncedSourceSearch)
      .catch((err: any) => {
        setError(err?.message || 'Failed to load purchased items');
        setSourceItems([]);
      })
      .finally(() => setLoadingSource(false));
  }, [debouncedSourceSearch, showSourceItems, selected?.ltype, selected?.linvoice_refno, selected?.customer_id]);

  // Case 195: the server updates the return's discount with its items, so reload both.
  const reloadItemsAndDiscount = async () => {
    const [header, updatedItems] = await Promise.all([
      salesReturnService.show(selectedRefno),
      salesReturnService.items(selectedRefno),
    ]);
    itemRefreshRef.current = { refno: header.lrefno, discount: String(selected?.ldiscount_amt ?? 0) };
    setItems(updatedItems);
    setSelected((current) => (current && current.lrefno !== header.lrefno ? current : header));
  };

  const handleAddSourceItem = async (si: SourceItem, qty: number, remark: string) => {
    setActionLoading(true);
    try {
      await salesReturnService.addItem(selectedRefno, {
        item_code: si.item_code,
        part_no: si.part_no,
        brand: si.brand,
        description: si.description,
        location: si.location || '',
        unit_price: si.unit_price,
        qty,
        linv_refno: si.linv_refno,
        original_qty: si.original_qty,
        unit: si.unit,
        discount: si.discount,
        remark,
      });
      // Refresh items and source items
      await reloadItemsAndDiscount();
      if (selected && (!selected.linvoice_refno || selected.ltype === 'No Reference')) {
        await loadPurchasedReturnItems(debouncedSourceSearch);
      } else if (!si.is_catalog_item) {
        setSourceItems(await salesReturnService.sourceItems(selectedRefno));
      }
      // Also refresh the list to update totals
      loadList();
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      setError(err?.message || 'Failed to add item');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteItem = (itemId: number) => {
    if (!canDelete) return;
    setConfirmAction({
      open: true,
      title: 'Delete Item',
      message: 'Are you sure you want to remove this item from the credit memo?',
      confirmLabel: 'Delete',
      action: async () => {
        setActionLoading(true);
        try {
          await salesReturnService.deleteItem(itemId);
          await reloadItemsAndDiscount();
          loadList();
        } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
          setError(err?.message || 'Failed to delete item');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleDeleteSalesReturn = () => {
    if (!canDelete || !selected || !isPending) return;
    const refno = selected.lrefno;
    setConfirmAction({
      open: true,
      title: 'Delete Sales Return',
      message: 'Delete this pending sales return and all of its items? This action cannot be undone.',
      confirmLabel: 'Delete',
      action: async () => {
        setActionLoading(true);
        try {
          await salesReturnService.delete(refno);
          if (refno === initialSalesReturnRefNo) setIgnoreInitialSalesReturnRefNo(true);
          setSelected(null);
          setItems([]);
          setSelectedRefno('');
          await loadList('deleted');
        } catch (err: any) {
          if (shouldSuppressAuthError(err)) return;
          setError(err?.message || 'Failed to delete sales return');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handlePost = () => {
    if (!canPost) return;
    setConfirmAction({
      open: true,
      title: 'Post Credit Memo',
      message:
        'Posting will create a ledger credit entry and restore inventory quantities. Are you sure you want to post this credit memo?',
      confirmLabel: 'Post',
      action: async () => {
        setActionLoading(true);
        try {
          const updated = await salesReturnService.post(selectedRefno);
          setSelected(updated);
          loadList();
        } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
          setError(err?.message || 'Failed to post credit memo');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleUnpost = () => {
    if (!canUnpost) return;
    setConfirmAction({
      open: true,
      title: 'Unpost Credit Memo',
      message:
        'Unposting will remove the ledger and inventory log entries created during posting. Are you sure?',
      confirmLabel: 'Unpost',
      action: async () => {
        setActionLoading(true);
        try {
          const updated = await salesReturnService.unpost(selectedRefno);
          setSelected(updated);
          loadList();
        } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
          setError(err?.message || 'Failed to unpost credit memo');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleConfirmAction = async () => {
    await confirmAction.action();
    setConfirmAction((prev) => ({ ...prev, open: false }));
  };

  return (
    <div className="min-h-full bg-[#f4f4f4] px-4 py-10 text-[13px] text-[#222]">
      <div className="mx-auto max-w-[1140px] space-y-6">

        {showCreate ? (
          <CreateModal open onCreated={handleCreated} onClose={() => setShowCreate(false)} />
        ) : (
          <>
        <section className="overflow-hidden rounded-[5px] border border-[#d8d8d8] bg-white">
          <div className="flex min-h-[82px] flex-wrap items-center justify-between gap-4 border-b border-[#ddd] px-9 py-5">
            <div className="flex gap-1">
              <button type="button" onClick={() => setShowSearchModal(true)} className="rounded-[4px] bg-[#5d82a2] px-4 py-2 text-white">Search</button>
              {canAdd && <button type="button" onClick={() => setShowCreate(true)} className="rounded-[4px] bg-[#51b957] px-4 py-2 text-white">Create New</button>}
              <button type="button" onClick={() => { setSearchInput(''); setSearch(''); setStatus('All'); setPage(1); if (!search && status === 'All' && page === 1) void loadList('filter'); }} className="rounded-[4px] bg-[#51b957] px-4 py-2 text-white">Refresh</button>
            </div>
            <div className="flex items-center gap-4">
              <span className="font-['Oswald'] text-[20px] text-[#263f52]">Filter by Month:</span>
              <select value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} className="h-[34px] w-[200px] rounded-[3px] border border-[#ccc] bg-white px-3">
                {MONTHS.map((label, idx) => <option key={label} value={String(idx + 1).padStart(2, '0')}>{label}</option>)}
              </select>
              <input value={year} onChange={(e) => { setYear(e.target.value.replace(/[^\d]/g, '').slice(0, 4)); setPage(1); }} className="h-[34px] w-[100px] rounded-[3px] border border-[#ccc] px-3" />
              <button type="button" onClick={() => void loadList('filter')} className="rounded-[4px] bg-[#51b957] px-4 py-2 text-white">Filter</button>
            </div>
          </div>
          <div className="px-6 py-6">
            <div className="mb-2"><b>Filtered By:</b> Year: {year} Month: {MONTHS[Number(month) - 1]?.slice(0, 3)},</div>
            <div className="max-h-[150px] overflow-y-auto">
              <table className="w-full table-fixed border-collapse text-left">
                <thead className="sticky top-0 bg-white font-['Oswald'] text-[14px]">
                  <tr className="border-b-2 border-[#ddd]">
                    <th className="w-[12%] px-2 py-2">Date</th>
                    <th className="w-[18%] px-2 py-2">Timestamp</th>
                    <th className="w-[42%] px-2 py-2">Customer</th>
                    <th className="w-[15%] px-2 py-2">CM No.</th>
                    <th className="w-[18%] px-2 py-2">Transaction No.</th>
                    <th className="w-[13%] px-2 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingList && <tr><td colSpan={6} className="px-2 py-4 text-slate-500">Loading...</td></tr>}
                  {!loadingList && rows.length === 0 && <tr><td colSpan={6} className="px-2 py-4 text-slate-500">No sales return records found.</td></tr>}
                  {!loadingList && rows.map((row) => {
                    const active = selectedRefno === row.lrefno;
                    return (
                      <tr key={row.lrefno} onClick={() => setSelectedRefno(row.lrefno)} className={`cursor-pointer border-b border-[#ddd] ${active ? 'text-blue-600' : ''}`}>
                        <td className="px-2 py-2">{formatDate(row.ldate)}</td>
                        <td className="px-2 py-2 whitespace-nowrap">{formatAccountingTimestamp(row.created_at)}</td>
                        <td className="px-2 py-2">{row.customer_name || '-'}<CustomerStarIndicator customerId={row.customer_id} className="ml-1 inline h-3.5 w-3.5" /></td>
                        <td className="px-2 py-2 underline">{row.lcredit_no || '-'}</td>
                        <td className="px-2 py-2 underline">{row.linvoice_no || '-'}</td>
                        <td className="px-2 py-2">{row.lstatus || 'Pending'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-[5px] border border-[#d8d8d8] bg-white">
          <div className="flex min-h-[64px] items-center justify-between border-b border-[#ddd] px-5">
            <h2 className="border-b border-[#5d82a2] py-5 pr-24 font-['Oswald'] text-[18px] uppercase text-[#315574]">Sales Return</h2>
            <div className="flex items-center gap-2 font-['Oswald'] text-[18px] text-[#263f52]">
              {selected && isPending && items.length > 0 && canPost && <button type="button" onClick={handlePost} disabled={actionLoading} className="rounded-[4px] bg-[#51b957] px-4 py-2 text-[12px] font-bold text-white">POST <u>Credit Memo</u></button>}
              {selected && isPosted && canUnpost && <button type="button" onClick={handleUnpost} disabled={actionLoading} className="rounded-[4px] bg-[#f0ad4e] px-4 py-2 text-[12px] font-bold text-white">UNPOST</button>}
              {selected && isPending && canDelete && <button type="button" onClick={handleDeleteSalesReturn} disabled={actionLoading} className="rounded-[4px] bg-[#d9534f] px-4 py-2 text-[12px] font-bold text-white">DELETE</button>}
              {selected && <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-[4px] border border-[#5d82a2] px-3 py-2 text-[12px] font-bold text-[#315574] hover:bg-[#f3f7fa]" aria-label="Print sales return"><Printer className="h-4 w-4" />Print</button>}
              <span>CM No. :</span>
              <input readOnly value={selected?.lcredit_no || ''} className="h-[34px] w-[130px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3 font-sans text-[13px]" />
            </div>
          </div>

          {error && <div className="mx-6 mt-5 rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700">{error}</div>}
          <div className="px-8 py-8">
            {!selected ? (
              <p className="text-slate-500">Select a sales return record from the list or click Create New.</p>
            ) : (
              <>
                <div className="mx-auto grid max-w-[1000px] grid-cols-[90px_1fr_80px_170px_100px_190px] items-center gap-x-3 gap-y-4">
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Type:</label>
                  {isPending && canEdit ? <select aria-label="Type" value={headerDraft.type ?? ''} onChange={(e) => updateHeaderDraft('type', e.target.value)} className="h-[34px] rounded border px-2">{!headerDraft.type && <option value="" disabled>No Reference</option>}<option value="Invoice">Invoice</option><option value="OR">OR</option></select> : <span>{isNoReference ? 'No Reference' : 'With Reference'}</span>}
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Date :</label>
                  {canMutateDocDate ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        value={dateDraft}
                        max={localTodayYmd()}
                        onChange={(e) => setDateDraft(e.target.value)}
                        className="h-[34px] rounded-[3px] border border-[#ccc] bg-white px-3"
                      />
                      <button
                        type="button"
                        onClick={() => void saveDocumentDate()}
                        disabled={savingDate || dateDraft === (selected.ldate || '').slice(0, 10)}
                        className="rounded-[4px] bg-[#5d82a2] px-2 py-1 text-[11px] text-white disabled:opacity-50"
                      >
                        {savingDate ? '...' : 'Save'}
                      </button>
                    </div>
                  ) : (
                    <input readOnly value={formatDate(selected.ldate)} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />
                  )}
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Sales Agent:</label>
                  <input aria-label="Sales Agent" readOnly={!isPending || !canEdit} value={isPending && canEdit ? (headerDraft.salesman || '') : (selected.salesman || '')} onChange={(e) => updateHeaderDraft('salesman', e.target.value)} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />

                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">DR/Invoice</label>
                  <input aria-label="Invoice No." readOnly={!isPending || !canEdit} value={headerDraft.invoice_no || ''} onChange={(e) => updateHeaderDraft('invoice_no', e.target.value)} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Ship VIA :</label>
                  <input aria-label="Ship Via" readOnly={!isPending || !canEdit} value={headerDraft.ship_via || ''} onChange={(e) => updateHeaderDraft('ship_via', e.target.value)} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Tracking No.:</label>
                  <input aria-label="Tracking No." readOnly={!isPending || !canEdit} value={headerDraft.tracking_no || ''} onChange={(e) => updateHeaderDraft('tracking_no', e.target.value)} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />

                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Customer:</label>
                  {isPending && canEdit ? <CustomerAutocomplete contacts={detailCustomerPickerContacts} selectedCustomer={selectedDetailCustomer} onSelect={(customer) => { if (customer.id !== headerDraft.customer_id) updateHeaderDraft('incident_report_id', ''); updateHeaderDraft('customer_id', customer.id); }} placeholder="Search customer..." inputClassName="border-[#ccc]" /> : <input readOnly value={selected.customer_name || ''} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />}
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Status:</label>
                  <span>{selected.lstatus || 'Pending'}</span>
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Remark:</label>
                  <input aria-label="Remark" readOnly={!canEditMessage} value={headerDraft.remark || ''} onChange={(e) => updateHeaderDraft('remark', e.target.value)} className="h-[34px] rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />
                  <label className="text-right">Discount:</label><input aria-label="Discount Amount" type="number" min="0" step="0.01" readOnly={!isPending || !canEdit} value={headerDraft.discount_amt || '0'} onChange={(e) => updateHeaderDraft('discount_amt', e.target.value)} className="h-[34px] rounded border px-3" />
                  <label className="text-right">Comment / Instruction:</label><input aria-label="Comment / Instruction" readOnly={!canEditMessage} value={headerDraft.note || ''} onChange={(e) => updateHeaderDraft('note', e.target.value)} className="h-[34px] rounded border px-3" />
                  <label className="text-right">Customer Complaint:</label><input aria-label="Customer Complaint" readOnly={!canEditMessage} value={headerDraft.complaint_note || ''} onChange={(e) => updateHeaderDraft('complaint_note', e.target.value)} className="h-[34px] rounded border px-3" />
                  <label className="text-right font-['Oswald'] text-[16px] text-[#263f52]">Incident Report #:</label>
                  <div className="col-span-5 max-w-[560px]">
                    {isPending && canEdit ? (
                      <IncidentReportSelect
                        customerId={headerDraft.customer_id || ''}
                        refno={selected.lrefno}
                        documentNumbers={[headerDraft.invoice_no || '', selected.linvoice_refno]}
                        value={headerDraft.incident_report_id || ''}
                        onChange={(incidentReportId) => updateHeaderDraft('incident_report_id', incidentReportId)}
                        invalid={!headerDraft.incident_report_id}
                        className="h-[34px] rounded-[3px] border-[#ccc]"
                      />
                    ) : (
                      <input aria-label="Incident Report #" readOnly value={selected.incident_report_number || (selected.incident_report_id ? 'IR (no number)' : '—')} className="h-[34px] w-full rounded-[3px] border border-[#ccc] bg-[#eee] px-3" />
                    )}
                  </div>
                  {selected.incident_report_id && selected.incident_approval_status ? (
                    <>
                      <span className="text-right text-[13px] text-[#555]">IR Decision:</span>
                      <p className="col-span-5 max-w-[560px] text-[13px]" aria-label="Incident report decision">
                        <span className={`font-semibold ${
                          selected.incident_approval_status === 'approved' ? 'text-emerald-700' : selected.incident_approval_status === 'rejected' ? 'text-rose-700' : 'text-amber-700'
                        }`}>
                          {selected.incident_approval_status === 'approved' ? 'Approved' : selected.incident_approval_status === 'rejected' ? 'Disapproved' : 'Awaiting approval'}
                        </span>
                        {selected.incident_disposition ? ` · ${selected.incident_disposition === 'return_to_factory' ? 'Return to factory' : 'Return to stock'}` : ''}
                        {selected.incident_decision_note ? ` · Reason: ${selected.incident_decision_note}` : ''}
                        {selected.incident_approval_status !== 'approved' ? ' — this sales return can be posted once the incident report is approved.' : ''}
                      </p>
                    </>
                  ) : null}
                </div>

                {isPending && canEdit && <div className="mt-4 flex justify-end"><button type="button" onClick={() => void saveHeader()} disabled={savingHeader} className="rounded bg-[#5d82a2] px-4 py-2 text-white disabled:opacity-50">{savingHeader ? 'Saving...' : 'Save Changes'}</button></div>}
                {!isPending && canEditMessage && <div className="mt-4 flex justify-end"><button type="button" onClick={() => void saveMessage()} disabled={savingHeader} className="rounded bg-[#5d82a2] px-4 py-2 text-white disabled:opacity-50">{savingHeader ? 'Saving...' : 'Save Remarks'}</button></div>}

                {isPending && canEdit && (
                  <div className="mt-5">
                    <button type="button" onClick={openSourceItemsModal} disabled={actionLoading} className="rounded-[4px] bg-[#5d82a2] px-4 py-2 text-white">Add Record</button>
                  </div>
                )}
                <hr className="my-5 border-[#eee]" />
                <div className="overflow-x-auto">
                  <table className="min-w-[980px] w-full border-collapse text-left">
                    <thead className="font-['Oswald'] text-[14px]">
                      <tr className="border-b-2 border-[#ddd]">
                        {isPending && canDelete && <th className="w-8 px-2 py-2" />}
                        <th className="px-2 py-2">Item Code</th>
                        <th className="px-2 py-2 text-right">Quantity</th>
                        <th className="px-2 py-2">Location.</th>
                        <th className="px-2 py-2">Part No.</th>
                        <th className="px-2 py-2">Brand</th>
                        <th className="px-2 py-2">Description</th>
                        <th className="px-2 py-2 text-right">Unit price</th>
                        <th className="px-2 py-2">Remark</th>
                        <th className="px-2 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingDetail && <tr><td colSpan={isPending && canDelete ? 10 : 9} className="px-2 py-5 text-slate-500">Loading items...</td></tr>}
                      {!loadingDetail && items.length === 0 && <tr><td colSpan={isPending && canDelete ? 10 : 9} className="px-2 py-5 text-slate-500">No line items for this record.</td></tr>}
                      {!loadingDetail && items.map((item) => (
                        <tr key={item.id} className="border-b border-[#ddd]">
                          {isPending && canDelete && <td className="px-2 py-2"><button type="button" onClick={() => handleDeleteItem(item.id)} disabled={actionLoading} className="text-[#d9534f]" title="Remove item"><Trash2 className="h-4 w-4" /></button></td>}
                          <td className="px-2 py-2">{item.item_code || '-'}</td>
                          <td className="px-2 py-2 text-right">{item.qty.toFixed(2)}</td>
                          <td className="px-2 py-2">{item.location || '-'}</td>
                          <td className="px-2 py-2">{item.part_no || '-'}</td>
                          <td className="px-2 py-2">{item.brand || '-'}</td>
                          <td className="px-2 py-2">{item.description || '-'}</td>
                          <td className="px-2 py-2 text-right">{peso.format(item.unit_price)}</td>
                          <td className="px-2 py-2">{item.remark || '-'}</td>
                          <td className="px-2 py-2 text-right">{peso.format(item.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="font-semibold">
                      <tr>
                        <td colSpan={isPending && canDelete ? 2 : 1} className="px-2 py-3 text-right">Total Qty:</td>
                        <td className="px-2 py-3 text-right"><span className="rounded-full bg-[#5d82a2] px-2 py-0.5 text-white">{items.reduce((sum, item) => sum + item.qty, 0).toFixed(2)}</span></td>
                        <td colSpan={6} className="px-2 py-3 text-right">Grand Total:</td>
                        <td className="px-2 py-3 text-right"><span className="rounded-full bg-[#5d82a2] px-2 py-0.5 text-white">{peso.format(calculateSalesReturnPostedAmount(items.reduce((sum, item) => sum + item.amount, 0), selected.ldiscount_amt || 0))}</span></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>
        </section>
          </>
        )}
      </div>

      {/* Modals */}
      <SourceItemsModal
        open={showSourceItems}
        sourceItems={sourceItems}
        loading={loadingSource}
        isNoReference={isNoReference}
        emptyMessage={isNoReference
          ? 'No purchased items found for this customer. Only parts in purchase history can be returned.'
          : undefined}
        onAdd={handleAddSourceItem}
        onClose={() => setShowSourceItems(false)}
        onSearch={isNoReference ? setSourceSearch : undefined}
      />

      <ConfirmDialog
        open={confirmAction.open}
        title={confirmAction.title}
        message={confirmAction.message}
        confirmLabel={confirmAction.confirmLabel}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction((prev) => ({ ...prev, open: false }))}
      />
      {showSearchModal && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/45 p-4">
          <div className="max-h-[90vh] w-full max-w-[600px] overflow-y-auto rounded-[5px] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h3 className="text-[20px] font-semibold">Search Options</h3>
              <button type="button" onClick={() => setShowSearchModal(false)} className="text-2xl text-slate-500">×</button>
            </div>
            <div className="space-y-4 px-8 py-6">
              <label className="grid grid-cols-[130px_1fr] items-center gap-3"><span>Ref No.</span><input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Input Ref No." className="h-[36px] rounded border border-[#ccc] px-3" /></label>
              <label className="grid grid-cols-[130px_1fr] items-center gap-3"><span>Status</span><select value={status} onChange={(e) => setStatus(e.target.value)} className="h-[36px] rounded border border-[#ccc] bg-white px-3"><option value="All">All Status</option><option value="Pending">Pending</option><option value="Posted">Posted</option><option value="Canceled">Canceled</option></select></label>
            </div>
            <div className="flex justify-end gap-2 border-t px-5 py-4">
              <button type="button" onClick={() => { setSearch(searchInput.trim()); setPage(1); setShowSearchModal(false); }} className="rounded bg-[#51b957] px-4 py-2 text-white">Submit</button>
              <button type="button" onClick={() => setShowSearchModal(false)} className="rounded bg-[#5d82a2] px-4 py-2 text-white">Close</button>
            </div>
          </div>
        </div>
      )}
      {selected && <SalesReturnPrintDocument
        record={selected}
        items={items}
      />}
    </div>
  );
};

export default SalesReturnPage;
