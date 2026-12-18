import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SoaCustomer,
  SoaDateType,
  SoaResponse,
  SoaYearlyResponse,
  SoaYearlySummaryResponse,
  statementOfAccountService,
} from '../services/statementOfAccountService';
import { formatDate as formatPhilippineDate } from '../utils/formatUtils';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';

import { shouldSuppressAuthError } from '../services/localApiAuth';
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

const formatDate = (value?: string | null): string => {
  if (!value) return '-';
  return formatPhilippineDate(value);
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Ledger dates arrive as plain YYYY-MM-DD; format them without a timezone shift.
const formatStatementDate = (value: string | null | undefined, longMonth = false): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!match) return '-';
  const month = MONTHS[Number(match[2]) - 1] || '';
  return `${Number(match[3])} ${longMonth ? month : month.slice(0, 3)} ${match[1]}`;
};

type StatementType = 'yearly' | 'per_year' | 'summary';

const toFileName = (value: string): string => value.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'Statement';

// Same JPEG export as Sales Inquiry / Incident Report; html2canvas loads only on click.
const useJpegExport = (filename: string) => {
  const sheetRef = useRef<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const exportJpeg = async () => {
    if (!sheetRef.current || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const { exportPrintSheetAsJpeg } = await import('../utils/exportPrintSheetJpeg');
      await exportPrintSheetAsJpeg({ element: sheetRef.current, filename });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export the image.');
    } finally {
      setExporting(false);
    }
  };
  return { sheetRef, exporting, exportError, exportJpeg };
};

type ReportActionsProps = {
  exporting: boolean;
  exportError: string;
  onExport: () => void;
  onBack: () => void;
};

const ReportActions: React.FC<ReportActionsProps> = ({ exporting, exportError, onExport, onBack }) => (
  <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
    {exportError && <p role="alert" className="text-sm text-rose-700">{exportError}</p>}
    <button type="button" onClick={onExport} disabled={exporting} className="rounded border border-brand-blue px-3 py-2 text-sm font-semibold text-brand-blue transition-colors hover:bg-brand-blue hover:text-white disabled:cursor-not-allowed disabled:opacity-60">{exporting ? 'Exporting...' : 'Export JPEG'}</button>
    <button type="button" onClick={() => window.print()} className="rounded border border-brand-blue px-3 py-2 text-sm font-semibold text-brand-blue transition-colors hover:bg-brand-blue hover:text-white">Print</button>
    <button type="button" onClick={onBack} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">Back</button>
  </div>
);

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 10 }, (_, index) => CURRENT_YEAR - index);

const StatementOfAccountView: React.FC = () => {
  const [customers, setCustomers] = useState<SoaCustomer[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');

  const [reportType, setReportType] = useState<StatementType>('yearly');
  const [year, setYear] = useState(CURRENT_YEAR);
  const dateType: SoaDateType = 'all';

  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<SoaResponse | null>(null);
  const [yearly, setYearly] = useState<SoaYearlyResponse | null>(null);
  const [perYear, setPerYear] = useState<SoaYearlySummaryResponse | null>(null);
  const hasReport = report !== null || yearly !== null || perYear !== null;
  const closeReport = () => { setReport(null); setYearly(null); setPerYear(null); };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(customerSearch.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [customerSearch]);

  useEffect(() => {
    let active = true;
    setLoadingCustomers(true);
    statementOfAccountService
      .getCustomers(debouncedSearch)
      .then((rows) => {
        if (!active) return;
        setCustomers(rows);
      })
      .catch(() => {
        if (!active) return;
        setCustomers([]);
      })
      .finally(() => {
        if (active) setLoadingCustomers(false);
      });

    return () => {
      active = false;
    };
  }, [debouncedSearch]);

  const [selectedCustomerSnapshot, setSelectedCustomerSnapshot] = useState<SoaCustomer | null>(null);
  const customerOptions = useMemo<SearchableSelectOption[]>(() => {
    const options = new Map<string, SearchableSelectOption>();
    for (const customer of customers) {
      options.set(customer.sessionId, {
        value: customer.sessionId,
        label: customer.company || customer.customerCode || customer.sessionId,
        keywords: [customer.customerCode],
      });
    }
    if (selectedCustomerSnapshot && !options.has(selectedCustomerSnapshot.sessionId)) {
      options.set(selectedCustomerSnapshot.sessionId, {
        value: selectedCustomerSnapshot.sessionId,
        label: selectedCustomerSnapshot.company || selectedCustomerSnapshot.customerCode || selectedCustomerSnapshot.sessionId,
        keywords: [selectedCustomerSnapshot.customerCode],
      });
    }
    return Array.from(options.values());
  }, [customers, selectedCustomerSnapshot]);

  const generate = async () => {
    if (!selectedCustomerId) {
      setError('Select a customer first');
      return;
    }
    setLoading(true);
    setError('');
    try {
      if (reportType === 'yearly') {
        setYearly(await statementOfAccountService.getYearlyStatement({ customerId: selectedCustomerId, year }));
        setReport(null);
        setPerYear(null);
      } else if (reportType === 'per_year') {
        setPerYear(await statementOfAccountService.getYearlySummary({ customerId: selectedCustomerId }));
        setReport(null);
        setYearly(null);
      } else {
        setReport(await statementOfAccountService.getStatement({
          customerId: selectedCustomerId,
          reportType: 'summary',
          dateType,
        }));
        setYearly(null);
        setPerYear(null);
      }
    } catch (err: any) {
      if (shouldSuppressAuthError(err)) return;
      closeReport();
      setError(err?.message || 'Failed to load statement of account');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-full overflow-y-auto bg-slate-100 p-4 text-slate-800 dark:bg-slate-950 dark:text-slate-100 sm:p-6">
      <div className={`mx-auto space-y-5 ${hasReport ? 'w-full' : 'max-w-7xl'}`}>
        {!hasReport && <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <header className="border-b border-slate-200 px-5 py-4 dark:border-slate-800"><h2 className="text-base font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100">Statement of Account</h2></header>
          <div className="p-5 sm:p-8">
            {error && <div role="alert" className="mb-5 rounded border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"><b>Oops!</b> {error}</div>}
            <div className="mx-auto max-w-4xl space-y-5">
              <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(160px,25%)_minmax(0,1fr)] sm:gap-4">
                <label className="pt-2 text-sm font-semibold sm:text-right">Select Customer <span className="text-rose-600">*</span></label>
                <SearchableSelect
                  value={selectedCustomerId}
                  options={customerOptions}
                  onChange={(customerId) => {
                    setSelectedCustomerId(customerId);
                    const customer = customers.find((row) => row.sessionId === customerId);
                    if (customer) setSelectedCustomerSnapshot(customer);
                    setError('');
                  }}
                  onSearch={setCustomerSearch}
                  loading={loadingCustomers}
                  placeholder="Search customer..."
                  searchPlaceholder="Search customer..."
                  buttonClassName="min-h-10 rounded border-slate-300 py-2 text-sm dark:border-slate-700"
                  searchInputClassName="focus:border-brand-blue focus:ring-brand-blue"
                  dropdownClassName="dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(160px,25%)_minmax(0,1fr)] sm:gap-4">
                <label className="pt-1 text-sm font-semibold sm:text-right">Type <span className="text-rose-600">*</span></label>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  <label className="inline-flex items-center gap-2"><input className="h-4 w-4 accent-brand-blue" type="radio" name="soa-report-type" checked={reportType === 'yearly'} onChange={() => setReportType('yearly')} /> Statement</label>
                  <label className="inline-flex items-center gap-2"><input className="h-4 w-4 accent-brand-blue" type="radio" name="soa-report-type" checked={reportType === 'per_year'} onChange={() => setReportType('per_year')} /> Per year</label>
                  <label className="inline-flex items-center gap-2"><input className="h-4 w-4 accent-brand-blue" type="radio" name="soa-report-type" checked={reportType === 'summary'} onChange={() => setReportType('summary')} /> Monthly</label>
                </div>
              </div>
              {reportType === 'yearly' && <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(160px,25%)_minmax(0,1fr)] sm:gap-4">
                <label htmlFor="soa-year" className="pt-2 text-sm font-semibold sm:text-right">Year <span className="text-rose-600">*</span></label>
                <select id="soa-year" value={year} onChange={(event) => setYear(Number(event.target.value))} className="min-h-10 w-full max-w-40 rounded border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-blue focus:outline-none focus:ring-1 focus:ring-brand-blue dark:border-slate-700 dark:bg-slate-800">
                  {YEAR_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </div>}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(160px,25%)_minmax(0,1fr)] sm:gap-4"><span className="hidden sm:block"/><div className="flex flex-wrap gap-2">
                <button type="button" onClick={generate} disabled={loading || !selectedCustomerId} className="rounded border border-brand-blue bg-brand-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{loading ? 'Generating...' : 'Generate Report'}</button>
                <button type="button" onClick={() => { closeReport(); setError(''); }} className="rounded border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">Cancel</button>
              </div></div>
            </div>
          </div>
        </section>}
        {yearly && <YearlyStatement statement={yearly} companyName={selectedCustomerSnapshot?.company || yearly.customer.company || '-'} onBack={closeReport} />}
        {perYear && <PerYearSummary summary={perYear} companyName={selectedCustomerSnapshot?.company || perYear.customer.company || '-'} onBack={closeReport} />}
        {report && <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800"><div><h3 className="text-base font-bold uppercase tracking-wide">Statement of Account</h3><p className="text-sm">{selectedCustomerSnapshot?.company || report.customer.company || '-'}</p></div><div className="flex gap-2"><button onClick={() => window.print()} className="rounded border border-brand-blue px-3 py-2 text-sm font-semibold text-brand-blue hover:bg-brand-blue hover:text-white">Print</button><button onClick={closeReport} className="rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">Back</button></div></div>
          <div className="mb-5 text-center"><h4 className="text-base font-bold">STATEMENT OF ACCOUNT</h4><p className="font-semibold">{selectedCustomerSnapshot?.company || report.customer.company || '-'}</p><p className="text-sm text-slate-600 dark:text-slate-400">As of: {formatDate(new Date().toISOString())}</p></div>
          <div className="overflow-auto"><SummaryTable report={report} /></div>
        </section>}
      </div>
    </div>
  );
};

type YearlyStatementProps = {
  statement: SoaYearlyResponse;
  companyName: string;
  onBack: () => void;
};

const YearlyStatement: React.FC<YearlyStatementProps> = ({ statement, companyName, onBack }) => {
  const { totals, year } = statement;
  const { sheetRef, exporting, exportError, exportJpeg } = useJpegExport(`${toFileName(companyName)}-${year}-Statement-of-Account`);
  const cards: Array<{ label: string; value: string; tone: 'neutral' | 'credit' | 'due' }> = [
    { label: `Previous balance before 1 Jan ${year}`, value: peso.format(totals.previous_balance), tone: 'neutral' },
    { label: `${year} orders / charges`, value: peso.format(totals.charges), tone: 'neutral' },
    { label: 'Payments', value: `- ${peso.format(totals.payments)}`, tone: 'credit' },
    { label: 'Discount credits', value: `- ${peso.format(totals.discounts)}`, tone: 'credit' },
    ...(totals.other_credits !== 0
      ? [{ label: 'Returns / other credits', value: `- ${peso.format(totals.other_credits)}`, tone: 'credit' as const }]
      : []),
    { label: `${year} balance`, value: peso.format(totals.year_balance), tone: 'due' },
  ];

  return (
    <section className="space-y-3">
      <ReportActions exporting={exporting} exportError={exportError} onExport={exportJpeg} onBack={onBack} />
      <article ref={sheetRef} className="overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-800 shadow-sm">
        <header className="flex flex-wrap items-start justify-between gap-6 border-l-[10px] border-[#4a6a9c] bg-[#1b2740] px-6 py-6 text-white sm:px-8">
          <div className="min-w-0 space-y-4">
            <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">{companyName} {year} Statement of Account</h3>
            <div className="flex flex-wrap items-end gap-x-10 gap-y-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Billing period</p>
                <p className="text-base font-bold sm:text-lg">{formatStatementDate(statement.period_from, true)} - {formatStatementDate(statement.period_to, true)}</p>
              </div>
              <p className="text-sm text-slate-300">Statement date: {formatStatementDate(statement.statement_date, true)}</p>
            </div>
          </div>
          <div className="shrink-0 text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Total outstanding balance</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{peso.format(totals.outstanding)}</p>
          </div>
        </header>

        <div className="space-y-6 p-4 sm:p-8">
          <dl className="flex flex-wrap overflow-hidden rounded border border-slate-200">
            {cards.map((card) => (
              <div key={card.label} className={`min-w-0 flex-[1_1_150px] border-b border-r border-slate-200 px-3 py-3 text-center ${card.tone === 'due' ? 'bg-rose-50' : 'bg-slate-50'}`}>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{card.label}</dt>
                <dd className={`mt-1 text-lg font-bold tabular-nums ${card.tone === 'credit' ? 'text-emerald-700' : card.tone === 'due' ? 'text-rose-800' : 'text-slate-900'}`}>{card.value}</dd>
              </div>
            ))}
          </dl>

          <div>
            <h4 className="mb-2 text-lg font-bold text-slate-900">Transaction history</h4>
            <div className="overflow-x-auto">
              <table className="min-w-[760px] w-full border-collapse text-xs">
                <thead className="bg-[#1b2740] text-white">
                  <tr>
                    <th className="border border-slate-300 px-2 py-2 text-left font-semibold">Transaction date</th>
                    <th className="border border-slate-300 px-2 py-2 text-left font-semibold">Transaction description</th>
                    <th className="border border-slate-300 px-2 py-2 text-left font-semibold">Reference / check detail</th>
                    <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Charges</th>
                    <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Payments / credits</th>
                    <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Running balance</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.rows.length === 0 ? (
                    <tr><td colSpan={6} className="border border-slate-200 px-2 py-6 text-center text-slate-500">No transactions in {year}.</td></tr>
                  ) : statement.rows.map((row) => (
                    <tr key={row.id} className="even:bg-slate-50">
                      <td className="whitespace-nowrap border border-slate-200 px-2 py-2">{formatStatementDate(row.date)}</td>
                      <td className="border border-slate-200 px-2 py-2">{row.description}</td>
                      <td className="border border-slate-200 px-2 py-2">{row.reference || '-'}</td>
                      <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums">{row.charge ? peso.format(row.charge) : ''}</td>
                      <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums text-emerald-700">{row.credit ? peso.format(row.credit) : ''}</td>
                      <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums">{peso.format(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-y-2 border-rose-700 bg-rose-50 font-bold text-rose-800">
                    <td colSpan={3} className="px-2 py-3 uppercase">Total / outstanding balance</td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{peso.format(totals.charges)}</td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{peso.format(totals.credits)}</td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{peso.format(totals.outstanding)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <p className="border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            {year} balance {peso.format(totals.year_balance)} + previous balance {peso.format(totals.previous_balance)} = total outstanding {peso.format(totals.outstanding)}. Send proof for any missing payment.
          </p>
        </div>
      </article>
    </section>
  );
};

type PerYearSummaryProps = {
  summary: SoaYearlySummaryResponse;
  companyName: string;
  onBack: () => void;
};

const PerYearSummary: React.FC<PerYearSummaryProps> = ({ summary, companyName, onBack }) => {
  const { rows, totals } = summary;
  const { sheetRef, exporting, exportError, exportJpeg } = useJpegExport(`${toFileName(companyName)}-Per-Year-Balance`);
  const credit = (value: number) => (value ? `- ${peso.format(value)}` : '');

  return (
    <section className="space-y-3">
      <ReportActions exporting={exporting} exportError={exportError} onExport={exportJpeg} onBack={onBack} />
      <article ref={sheetRef} className="overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-800 shadow-sm">
        <header className="flex flex-wrap items-start justify-between gap-6 border-l-[10px] border-[#4a6a9c] bg-[#1b2740] px-6 py-6 text-white sm:px-8">
          <div className="min-w-0 space-y-2">
            <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">{companyName} Sales, Payments and Balance per Year</h3>
            <p className="text-sm text-slate-300">As of {formatStatementDate(summary.statement_date, true)}</p>
          </div>
          <div className="shrink-0 text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Total outstanding balance</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{peso.format(totals.outstanding)}</p>
          </div>
        </header>

        <div className="p-4 sm:p-8">
          <div className="overflow-x-auto">
            <table className="min-w-[860px] w-full border-collapse text-xs">
              <thead className="bg-[#1b2740] text-white">
                <tr>
                  <th className="border border-slate-300 px-2 py-2 text-left font-semibold">Year</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Balance from previous years</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Sales / charges</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Payments</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Discounts</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Returns / other credits</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Unpaid for the year</th>
                  <th className="border border-slate-300 px-2 py-2 text-right font-semibold">Outstanding at year end</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={8} className="border border-slate-200 px-2 py-6 text-center text-slate-500">No transactions found.</td></tr>
                ) : rows.map((row) => (
                  <tr key={row.year} className="even:bg-slate-50">
                    <td className="border border-slate-200 px-2 py-2 font-semibold">{row.year}</td>
                    <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums">{peso.format(row.previous_balance)}</td>
                    <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums">{peso.format(row.charges)}</td>
                    <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums text-emerald-700">{credit(row.payments)}</td>
                    <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums text-emerald-700">{credit(row.discounts)}</td>
                    <td className="whitespace-nowrap border border-slate-200 px-2 py-2 text-right tabular-nums text-emerald-700">{credit(row.other_credits)}</td>
                    <td className={`whitespace-nowrap border border-slate-200 px-2 py-2 text-right font-semibold tabular-nums ${row.year_balance > 0 ? 'text-rose-800' : ''}`}>{peso.format(row.year_balance)}</td>
                    <td className={`whitespace-nowrap border border-slate-200 px-2 py-2 text-right font-semibold tabular-nums ${row.outstanding > 0 ? 'text-rose-800' : ''}`}>{peso.format(row.outstanding)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-y-2 border-rose-700 bg-rose-50 font-bold text-rose-800">
                  <td colSpan={2} className="px-2 py-3 uppercase">Total</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{peso.format(totals.charges)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{credit(totals.payments)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{credit(totals.discounts)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{credit(totals.other_credits)}</td>
                  <td colSpan={2} className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{peso.format(totals.outstanding)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-4 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            Each year uses the same dates as that year&apos;s Statement (check date for payments). A negative amount means paid in advance.
          </p>
        </div>
      </article>
    </section>
  );
};

const SummaryTable: React.FC<{ report: SoaResponse }> = ({ report }) => (
  <div className="overflow-auto rounded border border-slate-200 dark:border-slate-800">
    <table className="min-w-full text-sm">
      <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300">
        <tr>
          <th className="px-3 py-2 text-left">Year</th>
          <th className="px-3 py-2 text-left">Month</th>
          <th className="px-3 py-2 text-right">Debit</th>
          <th className="px-3 py-2 text-right">Credit</th>
          <th className="px-3 py-2 text-right">Running Balance</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {report.summary_rows.length === 0 ? (
          <tr>
            <td colSpan={5} className="px-3 py-6 text-center text-slate-500">No monthly rows found.</td>
          </tr>
        ) : (
          report.summary_rows.map((row, index) => (
            <tr key={`${row.year}-${row.month}-${index}`}>
              <td className="px-3 py-2">{row.year || '-'}</td>
              <td className="px-3 py-2">{row.month_name || row.month || '-'}</td>
              <td className="px-3 py-2 text-right">{peso.format(row.total_debit || 0)}</td>
              <td className="px-3 py-2 text-right">{peso.format(row.total_credit || 0)}</td>
              <td className="px-3 py-2 text-right font-semibold">{peso.format(row.balance || 0)}</td>
            </tr>
          ))
        )}
      </tbody>
      <tfoot className="bg-slate-50 dark:bg-slate-900/60 font-semibold">
        <tr>
          <td className="px-3 py-2" colSpan={2}>TOTAL</td>
          <td className="px-3 py-2 text-right">{peso.format(report.totals.amount || 0)}</td>
          <td className="px-3 py-2 text-right">{peso.format(report.totals.amount_paid || 0)}</td>
          <td className="px-3 py-2 text-right text-rose-600">{peso.format(report.totals.balance || 0)}</td>
        </tr>
      </tfoot>
    </table>
  </div>
);

export default StatementOfAccountView;
