import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchIncidentReportList,
  formatIncidentReportNumber,
  IncidentReportListData,
  IncidentReportListFilters,
  IncidentReportListRow,
  IncidentReportStatusFilter,
} from '../services/incidentItemsReportService';
import { shouldSuppressAuthError } from '../services/localApiAuth';
import { UserProfile } from '../types';
import { formatDate as formatSystemDate } from '../utils/formatUtils';
import SearchableSelect from './SearchableSelect';
import IncidentItemsReport from './IncidentItemsReport';
import WarehouseIncidentReportDetail from './WarehouseIncidentReportDetail';

export const INCIDENT_REPORTS_MODULE_ID = 'warehouse-reports-incident-reports';

/** Case 189: list state saved in the history entry so Back to this page restores it. */
const HISTORY_KEY = 'incidentReportsView';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const STATUS_OPTIONS: Array<{ value: IncidentReportStatusFilter; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Disapproved' },
  { value: 'all', label: 'All' },
];

/** Same fixed-width approach as the Sales Inquiry list so columns stay put while rows change. */
const LIST_COLUMN_WIDTHS = ['11%', '20%', '12%', '13%', '14%', '12%', '18%'];

/** Case 189 follow-up: the Incident Items Report now lives here as the "By Part" view. */
export type IncidentReportsView = 'report' | 'part';

const VIEW_OPTIONS: Array<{ value: IncidentReportsView; label: string }> = [
  { value: 'report', label: 'By Report' },
  { value: 'part', label: 'By Part' },
];

interface ByMonthFilter {
  day: string;
  month: string; // '' = all months
  year: string; // '' = all years
}

interface SavedView {
  view: IncidentReportsView;
  status: IncidentReportStatusFilter;
  search: string;
  byMonth: ByMonthFilter;
  page: number;
  selectedId: string;
}

interface IncidentReportsPageProps {
  currentUser?: UserProfile | null;
  /** Opened from a link to one IR (notification, Staff Activity, etc.). */
  initialReportId?: string;
  /** Opened from a part link (Product Database, View part history). */
  initialView?: IncidentReportsView;
  initialPartSearch?: string;
  initialPartDateFrom?: string;
  initialPartDateTo?: string;
}

const readHistoryState = (): Record<string, unknown> => (
  window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
);

const readSavedView = (): SavedView | null => {
  const saved = readHistoryState()[HISTORY_KEY];
  if (!saved || typeof saved !== 'object') return null;
  const value = saved as Partial<SavedView>;
  if (!STATUS_OPTIONS.some((option) => option.value === value.status)) return null;
  const byMonth = (value.byMonth || {}) as Partial<ByMonthFilter>;
  return {
    view: value.view === 'part' ? 'part' : 'report',
    status: value.status as IncidentReportStatusFilter,
    search: String(value.search || ''),
    byMonth: { day: String(byMonth.day || ''), month: String(byMonth.month || ''), year: String(byMonth.year || '') },
    page: Math.max(1, Number(value.page) || 1),
    selectedId: String(value.selectedId || ''),
  };
};

const writeSavedView = (view: SavedView) => {
  window.history.replaceState({ ...readHistoryState(), [HISTORY_KEY]: view }, '', window.location.href);
};

const pad = (value: number) => String(value).padStart(2, '0');

/** By Month filter → report date range (empty year = no date limit). */
const toDateRange = ({ day, month, year }: ByMonthFilter): { dateFrom: string; dateTo: string } => {
  const y = Number(year);
  if (!year || !Number.isInteger(y) || y < 1900) return { dateFrom: '', dateTo: '' };
  const m = Number(month);
  if (!month || m < 1 || m > 12) return { dateFrom: `${y}-01-01`, dateTo: `${y}-12-31` };
  const lastDay = new Date(y, m, 0).getDate();
  const d = Number(day);
  if (day && d >= 1 && d <= lastDay) {
    const date = `${y}-${pad(m)}-${pad(d)}`;
    return { dateFrom: date, dateTo: date };
  }
  return { dateFrom: `${y}-${pad(m)}-01`, dateTo: `${y}-${pad(m)}-${pad(lastDay)}` };
};

const toListFilters = (
  status: IncidentReportStatusFilter,
  search: string,
  byMonth: ByMonthFilter,
  page: number
): IncidentReportListFilters => ({
  status,
  search,
  ...toDateRange(byMonth),
  page,
  perPage: 50,
});

const filteredByLabel = (status: IncidentReportStatusFilter, byMonth: ByMonthFilter) => {
  const statusLabel = STATUS_OPTIONS.find((option) => option.value === status)?.label || 'All';
  const monthLabel = byMonth.year && byMonth.month ? MONTHS[Number(byMonth.month) - 1]?.slice(0, 3) : 'All';
  const dayLabel = byMonth.year && byMonth.month && byMonth.day ? ` Day: ${byMonth.day}` : '';
  return `Status: ${statusLabel} Year: ${byMonth.year || 'All'} Month: ${monthLabel},${dayLabel}`;
};

const formatDate = (value: string) => {
  if (!value) return '';
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : formatSystemDate(date);
};

const dispositionLabel = (value: string) => {
  if (value === 'return_to_stock') return 'Return to stock';
  if (value === 'return_to_factory') return 'Return to factory';
  return '';
};

const STATUS_TEXT: Record<IncidentReportListRow['approval_status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Disapproved',
};

const buttonBlue = 'rounded-[4px] bg-[#5d82a2] px-[13px] py-[9px] text-[14px] text-white hover:bg-[#50738f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5d82a2]/50 disabled:cursor-not-allowed disabled:opacity-60';
const buttonGreen = 'rounded-[4px] bg-[#4caf50] px-[13px] py-[9px] text-[14px] text-white hover:bg-[#43a047] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4caf50]/50 disabled:cursor-not-allowed disabled:opacity-60';
const cell = 'border border-[#d7d7d7] px-2 py-[9px] dark:border-slate-700';
const EMPTY_MONTH: ByMonthFilter = { day: '', month: '', year: '' };

const IncidentReportsPage: React.FC<IncidentReportsPageProps> = ({
  currentUser,
  initialReportId = '',
  initialView,
  initialPartSearch = '',
  initialPartDateFrom = '',
  initialPartDateTo = '',
}) => {
  const [savedView] = useState(readSavedView);
  const [view, setView] = useState<IncidentReportsView>(() => (
    initialReportId ? 'report' : savedView?.view ?? initialView ?? 'report'
  ));
  const [status, setStatus] = useState<IncidentReportStatusFilter>(() => savedView?.status ?? (initialReportId ? 'all' : 'pending'));
  const [search, setSearch] = useState(() => savedView?.search ?? '');
  const [byMonth, setByMonth] = useState<ByMonthFilter>(() => savedView?.byMonth ?? EMPTY_MONTH);
  const [page, setPage] = useState(() => savedView?.page ?? 1);
  const [selectedId, setSelectedId] = useState(() => initialReportId || savedView?.selectedId || '');
  const [data, setData] = useState<IncidentReportListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(async (filters: IncidentReportListFilters, keepSelection: boolean) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchIncidentReportList(filters);
      if (requestId !== requestIdRef.current) return;
      setData(result);
      const firstId = result.reports[0]?.id ?? '';
      setSelectedId((current) => (keepSelection && current ? current : firstId));
    } catch (err: unknown) {
      if (requestId !== requestIdRef.current || shouldSuppressAuthError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to load incident reports.');
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(toListFilters(status, search, byMonth, page), true);
    // First load only; later loads come from the filter controls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    writeSavedView({ view, status, search, byMonth, page, selectedId });
  }, [view, status, search, byMonth, page, selectedId]);

  const runSearch = (next: { status?: IncidentReportStatusFilter; search?: string; byMonth?: ByMonthFilter; page?: number } = {}) => {
    const nextStatus = next.status ?? status;
    const nextSearch = next.search ?? search;
    const nextByMonth = next.byMonth ?? byMonth;
    const nextPage = next.page ?? 1;
    setStatus(nextStatus);
    setSearch(nextSearch);
    setByMonth(nextByMonth);
    setPage(nextPage);
    void load(toListFilters(nextStatus, nextSearch, nextByMonth, nextPage), false);
  };

  const refresh = () => runSearch({ status: 'pending', search: '', byMonth: EMPTY_MONTH });

  const reloadAfterDecision = () => {
    void load(toListFilters(status, search, byMonth, page), true);
  };

  const rows = data?.reports ?? [];
  const totalPages = data?.totalPages ?? 1;
  const selectedRow = rows.find((row) => row.id === selectedId) ?? null;
  const selectedNumber = selectedRow ? formatIncidentReportNumber(selectedRow.ir_number) : '';

  return (
    <div className="min-h-full overflow-y-auto bg-[#f4f4f4] px-3 py-6 text-[#202020] sm:px-5 sm:py-10 dark:bg-slate-950 dark:text-slate-100" style={{ fontFamily: 'Arial, sans-serif' }}>
      <div className="mx-auto w-full max-w-[1680px] space-y-[26px]">
        <div role="tablist" aria-label="Incident report views" className="inline-flex rounded-[5px] border border-[#d7d7d7] bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
          {VIEW_OPTIONS.map((option) => {
            const active = view === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setView(option.value)}
                className={`rounded-[4px] px-4 py-2 text-[14px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5d82a2]/50 ${
                  active ? 'bg-[#5d82a2] text-white' : 'text-[#29475f] hover:bg-[#eef4fa] dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {view === 'part' ? (
          <section role="tabpanel" aria-label="By Part" className="overflow-hidden rounded-[5px] border border-[#d7d7d7] bg-white dark:border-slate-700 dark:bg-slate-900">
            <IncidentItemsReport
              embedded
              initialSearch={initialPartSearch}
              initialDateFrom={initialPartDateFrom}
              initialDateTo={initialPartDateTo}
            />
          </section>
        ) : (
        <>
        <section className="overflow-hidden rounded-[5px] border border-[#d7d7d7] bg-white dark:border-slate-700 dark:bg-slate-900">
          <form
            className="flex min-h-[83px] flex-col gap-4 border-b border-[#d7d7d7] px-4 py-5 sm:px-[35px] xl:flex-row xl:items-center xl:justify-between dark:border-slate-700"
            onSubmit={(event) => {
              event.preventDefault();
              runSearch();
            }}
          >
            <div className="flex flex-wrap items-center gap-[5px]">
              <SearchableSelect
                value=""
                options={[]}
                onChange={() => undefined}
                inputOnly
                inputValue={search}
                onInputChange={setSearch}
                inputAriaLabel="Search incident reports"
                searchPlaceholder="IR #, customer, order ref #, part no..."
                className="w-full sm:w-[300px]"
                searchInputClassName="h-[38px] rounded-[4px] border-[#cfcfcf] text-[13px]"
              />
              <button type="submit" disabled={loading} className={buttonBlue}>Search</button>
              <button type="button" onClick={refresh} disabled={loading} className={buttonGreen}>Refresh</button>
              <select
                value={status}
                onChange={(event) => runSearch({ status: event.target.value as IncidentReportStatusFilter })}
                aria-label="Status"
                className="h-[38px] rounded-[4px] border border-[#cfcfcf] bg-white px-3 text-[13px] outline-none focus:border-[#5d82a2] dark:border-slate-600 dark:bg-slate-800"
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label} ({data?.counts[option.value] ?? 0})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-y-2 xl:justify-end">
              <span className="mr-4 text-[18px] font-semibold text-[#29475f] sm:mr-[30px] sm:text-[20px] dark:text-slate-200">By Month:</span>
              <div className="flex items-center">
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={byMonth.day}
                  onChange={(event) => setByMonth((prev) => ({ ...prev, day: event.target.value }))}
                  aria-label="Filter day"
                  className="h-[34px] w-[44px] rounded-l-[3px] border border-[#cfcfcf] bg-white px-2 text-[13px] outline-none dark:border-slate-600 dark:bg-slate-800"
                />
                <select
                  value={byMonth.month}
                  onChange={(event) => setByMonth((prev) => ({ ...prev, month: event.target.value }))}
                  aria-label="Filter month"
                  className="h-[34px] w-[130px] border-y border-[#cfcfcf] bg-white px-3 text-[13px] outline-none sm:w-[174px] dark:border-slate-600 dark:bg-slate-800"
                >
                  <option value="">All months</option>
                  {MONTHS.map((month, index) => <option key={month} value={String(index + 1)}>{month}</option>)}
                </select>
                <input
                  type="number"
                  value={byMonth.year}
                  placeholder="Year"
                  onChange={(event) => setByMonth((prev) => ({ ...prev, year: event.target.value }))}
                  aria-label="Filter year"
                  className="h-[34px] w-[87px] border border-[#cfcfcf] bg-white px-3 text-[13px] outline-none dark:border-slate-600 dark:bg-slate-800"
                />
                <button type="submit" disabled={loading} className="h-[34px] rounded-r-[4px] bg-[#4caf50] px-[13px] text-[14px] text-white hover:bg-[#43a047] disabled:opacity-60">Filter</button>
              </div>
            </div>
          </form>

          <div className="px-4 py-[25px] sm:px-[25px]">
            <div className="mb-[10px] text-[13px]"><strong>Filtered By:</strong> {filteredByLabel(status, byMonth)}</div>
            {error ? (
              <div role="alert" className="mb-3 rounded border border-[#e8b5b5] bg-[#fff3f3] px-3 py-2 text-[12px] text-[#a33]">{error}</div>
            ) : null}
            <div data-testid="incident-reports-list" className="max-h-[240px] overflow-x-auto overflow-y-auto lg:overflow-x-hidden">
              <table className="w-full min-w-[960px] table-fixed border-collapse text-[13px] lg:min-w-0">
                <colgroup>{LIST_COLUMN_WIDTHS.map((width, index) => <col key={`${width}-${index}`} style={{ width }} />)}</colgroup>
                <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
                  <tr className="border-b-2 border-[#d5d5d5] text-left text-[14px] font-semibold dark:border-slate-600">
                    <th className="px-2 pb-2">Report Date</th>
                    <th className="px-2 pb-2">Customer</th>
                    <th className="px-2 pb-2">IR No.</th>
                    <th className="px-2 pb-2">Order Ref #</th>
                    <th className="px-2 pb-2">Part No.</th>
                    <th className="px-2 pb-2">Reported By</th>
                    <th className="px-2 pb-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !data ? (
                    <tr><td colSpan={7} className={`${cell} py-4 text-center text-[#777]`}>Loading incident reports...</td></tr>
                  ) : rows.length === 0 ? (
                    <tr><td colSpan={7} className={`${cell} py-4 text-center text-[#777]`}>No incident reports found.</td></tr>
                  ) : rows.map((row) => {
                    const isActive = row.id === selectedId;
                    const rowColor = row.approval_status === 'rejected'
                      ? 'text-[#d33]'
                      : isActive ? 'text-[#245d91] dark:text-blue-300' : 'text-[#202020] dark:text-slate-200';
                    const irNumber = formatIncidentReportNumber(row.ir_number);
                    const disposition = dispositionLabel(row.return_disposition);
                    const parts = row.items.map((item) => item.part_no || item.item_code || item.description).filter(Boolean);
                    return (
                      <tr
                        key={row.id}
                        onClick={() => setSelectedId(row.id)}
                        className={`cursor-pointer hover:bg-[#f7f7f7] dark:hover:bg-slate-800 ${isActive ? 'bg-[#eef4fa] dark:bg-slate-800' : ''} ${rowColor} ${loading ? 'opacity-60' : ''}`}
                      >
                        <td className={cell}>{formatDate(row.report_date)}</td>
                        <td className={`${cell} truncate`} title={row.customer_name}>{row.customer_name || 'Unknown customer'}</td>
                        <td className={cell}>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedId(row.id);
                            }}
                            aria-pressed={isActive}
                            className="underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5d82a2]/50"
                          >
                            {irNumber || '—'}
                          </button>
                        </td>
                        <td className={`${cell} [overflow-wrap:anywhere]`}>{row.orders.map((order) => order.number).join(', ')}</td>
                        <td className={`${cell} [overflow-wrap:anywhere]`} title={parts.join(', ')}>{parts.join(', ')}</td>
                        <td className={`${cell} truncate`} title={row.reported_by}>{row.reported_by}</td>
                        <td className={`${cell} [overflow-wrap:anywhere]`}>
                          {STATUS_TEXT[row.approval_status]}
                          {disposition ? <div className="text-[11px] font-semibold text-[#2e7d32] dark:text-emerald-300">{disposition}</div> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {totalPages > 1 ? (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-2 text-[13px]">
                <span className="text-[#666] dark:text-slate-400">Page {page} of {totalPages}</span>
                <button type="button" disabled={loading || page <= 1} onClick={() => runSearch({ page: page - 1 })} className={buttonBlue}>Previous</button>
                <button type="button" disabled={loading || page >= totalPages} onClick={() => runSearch({ page: page + 1 })} className={buttonBlue}>Next</button>
              </div>
            ) : null}
          </div>
        </section>

        <section className="min-h-[420px] overflow-visible rounded-[5px] border border-[#d7d7d7] bg-white dark:border-slate-700 dark:bg-slate-900">
          <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-3 border-b border-[#d7d7d7] px-5 py-3 dark:border-slate-700">
            <div className="relative flex h-full items-center text-[18px] font-semibold text-[#29475f] after:absolute after:bottom-[-1px] after:left-0 after:h-px after:w-[150px] after:bg-[#6a92b3] dark:text-slate-200">
              INCIDENT REPORT
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[20px] font-semibold text-[#29475f] sm:text-[23px] dark:text-slate-200">IR No. :</span>
              <input
                readOnly
                aria-label="IR No."
                value={selectedNumber}
                className="h-[35px] w-[130px] rounded-[4px] border border-[#c9c9c9] bg-[#f2f2f2] px-3 text-[12px] text-[#444] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              />
            </div>
          </div>
          {selectedId ? (
            <WarehouseIncidentReportDetail
              key={selectedId}
              reportId={selectedId}
              currentUser={currentUser}
              permissionPage="Incident Reports"
              embedded
              onReviewed={reloadAfterDecision}
            />
          ) : (
            <div className="px-5 py-16 text-center text-[13px] text-[#777]">Select an incident report from the list.</div>
          )}
        </section>
        </>
        )}
      </div>
    </div>
  );
};

export default IncidentReportsPage;
