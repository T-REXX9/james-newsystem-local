import React, { useEffect, useMemo, useRef, useState } from 'react';
import CustomerAutocomplete from './CustomerAutocomplete';
import type { Contact } from '../types';
import { PurchaseHistoryCustomer, PurchaseHistoryDateType, PurchaseHistoryReport, PurchaseHistoryRow, purchaseHistoryReportService } from '../services/purchaseHistoryReportService';
import { formatAccountingTimestamp, formatDate as formatSystemDate } from '../utils/formatUtils';
import { shouldSuppressAuthError } from '../services/localApiAuth';

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const formatDate = (value?: string | null) => {
  if (!value) return '-';
  const dateOnly = /^(\d{4}-\d{2}-\d{2})/.exec(value)?.[1];
  const formatted = formatSystemDate(dateOnly || value);
  return formatted === '—' ? '-' : formatted;
};
const amountFor = (row: PurchaseHistoryRow, quantity: number) => {
  const taxFactor = row.source_type === 'INVOICE' && row.ltax_type.trim().toLowerCase() === 'exclusive' ? 1.12 : 1;
  return (row.lprice || 0) * quantity * taxFactor;
};
const monthCutoff = (monthKey: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return 'Date unavailable';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const cutoff = new Date(Date.UTC(year, month, 0));
  return formatSystemDate(cutoff.toISOString().slice(0, 10));
};

const PurchaseHistoryReportView: React.FC = () => {
  const [customers, setCustomers] = useState<PurchaseHistoryCustomer[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [dateType, setDateType] = useState<PurchaseHistoryDateType>('all');
  const [dateFrom, setDateFrom] = useState(''); const [dateTo, setDateTo] = useState('');
  const [report, setReport] = useState<PurchaseHistoryReport | null>(null);
  const [loading, setLoading] = useState(false); const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);

  useEffect(() => { purchaseHistoryReportService.getCustomers().then(setCustomers).catch(() => setCustomers([])); }, []);
  const contacts = useMemo(() => customers.map((customer) => ({ id: customer.sessionId, company: customer.company, salesman: '', city: '' })) as Contact[], [customers]);
  const partNos = useMemo(() => {
    const totals = new Map<string, { partNo: string; description: string; qty: number }>();
    report?.items.forEach((row) => { const key = row.lpartno || row.litemcode; if (!key) return; const item = totals.get(key) || { partNo: key, description: row.ldesc || '', qty: 0 }; item.qty += row.lqty || 0; totals.set(key, item); });
    return [...totals.values()];
  }, [report]);
  const monthlyGroups = useMemo(() => {
    const groups = new Map<string, { cutoff: string; sold: number; returned: number; rows: Array<{ row: PurchaseHistoryRow; index: number }> }>();
    report?.items.forEach((row, index) => {
      const match = /^(\d{4}-\d{2})/.exec(row.ldate || '');
      const key = match?.[1] || 'unknown';
      const month = groups.get(key) || { cutoff: monthCutoff(key), sold: 0, returned: 0, rows: [] };
      month.sold += amountFor(row, row.lqty || 0);
      month.returned += amountFor(row, row.return_qty || 0);
      month.rows.push({ row, index });
      groups.set(key, month);
    });
    return [...groups.entries()].map(([key, group]) => ({ key, ...group }));
  }, [report]);
  const generate = async () => {
    if (!customerId) return setError('Select Customer is required.');
    if (dateType === 'custom' && (!dateFrom || !dateTo)) return setError('Date From and Date To are required.');
    controller.current?.abort(); const next = new AbortController(); controller.current = next; setLoading(true); setError('');
    try { let page = await purchaseHistoryReportService.getReport({ customerId, dateType, customDateFrom: dateType === 'custom' ? dateFrom : undefined, customDateTo: dateType === 'custom' ? dateTo : undefined, page: 1, perPage: 50, signal: next.signal }); const items = [...page.items]; while (page.pagination.has_more) { page = await purchaseHistoryReportService.getReport({ customerId, dateType, customDateFrom: dateType === 'custom' ? dateFrom : undefined, customDateTo: dateType === 'custom' ? dateTo : undefined, page: page.pagination.page + 1, perPage: 50, signal: next.signal }); items.push(...page.items); } setReport({ ...page, items }); } catch (e: unknown) { if (shouldSuppressAuthError(e)) return; const err = e as Error; if (err.name !== 'AbortError') setError(err.message || 'Failed to generate purchase history.'); } finally { setLoading(false); }
  };
  const selected = customerId ? contacts.find((customer) => customer.id === customerId) || null : null;
  if (!report) return <div className="min-h-full overflow-y-auto bg-[#f4f4f4] p-5 text-[#333]"><div className="mx-auto max-w-[1140px]"><section className="rounded border border-[#d5d5d5] bg-white shadow-sm"><header className="border-b border-[#ddd] px-5 py-4"><h2 className="font-serif text-lg font-bold uppercase">Customer Purchase History</h2></header><div className="p-8"><p className="mb-8 text-sm">Fields marked with <span className="text-red-600">*</span> are required. Press Generate after selecting the options.</p>{error && <div className="mb-5 rounded border border-[#ebccd1] bg-[#f2dede] px-4 py-3 text-sm text-[#a94442]"><b>Oops!</b> {error}</div>}<div className="mx-auto max-w-[760px] space-y-5"><div className="grid grid-cols-[210px_1fr] items-start gap-4"><label className="pt-2 text-right text-sm font-semibold">Select Customer <span className="text-red-600">*</span></label><CustomerAutocomplete contacts={contacts} selectedCustomer={selected} onSelect={(customer) => setCustomerId(customer.id)} placeholder="Search customer..." inputClassName="h-[38px] rounded-[3px] border-[#ccc] bg-white text-[13px] text-[#555]" /></div><div className="grid grid-cols-[210px_1fr] items-start gap-4"><label className="pt-2 text-right text-sm font-semibold">Date Covered <span className="text-red-600">*</span></label><select aria-label="Date Covered" value={dateType} onChange={(e) => setDateType(e.target.value as PurchaseHistoryDateType)} className="rounded border border-[#ccc] bg-white px-3 py-2 text-sm"><option value="all">All</option><option value="today">Today</option><option value="month">This Month</option><option value="year">This Year</option><option value="custom">Custom Date</option></select></div>{dateType === 'custom' && <><div className="grid grid-cols-[210px_1fr] gap-4"><label className="pt-2 text-right text-sm font-semibold">Date From <span className="text-red-600">*</span></label><input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded border border-[#ccc] px-3 py-2 text-sm" /></div><div className="grid grid-cols-[210px_1fr] gap-4"><label className="pt-2 text-right text-sm font-semibold">Date To <span className="text-red-600">*</span></label><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded border border-[#ccc] px-3 py-2 text-sm" /></div></>}<div className="grid grid-cols-[210px_1fr] gap-4"><span /><div className="flex gap-2"><button type="button" onClick={generate} disabled={loading} className="rounded border border-[#2e6da4] bg-[#337ab7] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{loading ? 'Generating...' : 'Generate Report'}</button><button type="button" onClick={() => { setCustomerId(''); setDateType('all'); setDateFrom(''); setDateTo(''); setError(''); }} className="rounded border border-[#ccc] bg-white px-4 py-2 text-sm">Cancel</button></div></div></div></div></section></div></div>;
  const sold = report.items.reduce((sum, row) => sum + amountFor(row, row.lqty || 0), 0); const returned = report.items.reduce((sum, row) => sum + amountFor(row, row.return_qty || 0), 0);
  return <div className="min-h-full overflow-y-auto bg-[#f4f4f4] p-5 text-[#333]"><div className="mx-auto w-full max-w-7xl"><section className="rounded border border-[#d5d5d5] bg-white shadow-sm"><header className="flex justify-between border-b border-[#ddd] px-5 py-4"><h2 className="font-serif text-lg font-bold uppercase">Customer Purchase History</h2><div className="flex gap-2"><button onClick={() => window.print()} className="rounded border border-[#ccc] px-3 py-1.5 text-sm">Print</button><button onClick={() => setReport(null)} className="rounded border border-[#4cae4c] bg-[#5cb85c] px-3 py-1.5 text-sm text-white">Back</button></div></header><div id="print_area" className="p-5"><h5 className="text-center font-semibold uppercase">Customer Purchase History for the Period {formatDate(report.date_from)} and {formatDate(report.date_to)}</h5><div className="mt-8 grid grid-cols-2 gap-8 text-sm"><div className="min-w-0"><p className="break-words">Customer: <span className="border-b border-[#333] font-semibold">{report.customer.company || selected?.company || '-'}</span></p><p className="mt-4">Credit Limit: <span className="border-b border-[#333]">{peso.format(report.customer.credit_limit)}</span></p><p className="mt-4">Sales Agent: <span className="border-b border-[#333]">{report.customer.agent_name || '-'}</span></p></div><table className="border-collapse border border-[#ddd]"><tbody><tr className="bg-[#f5f5f5]"><th className="border border-[#ddd] p-2"/><th className="border border-[#ddd] p-2">Since</th><th className="border border-[#ddd] p-2">Class Code</th><th className="border border-[#ddd] p-2">Quota</th><th className="border border-[#ddd] p-2">Terms</th></tr><tr><td className="border border-[#ddd] p-2">Current</td><td className="border border-[#ddd] p-2">{formatDate(report.customer.customer_since)}</td><td className="border border-[#ddd] p-2">{report.customer.price_code || '-'}</td><td className="border border-[#ddd] p-2">-</td><td className="border border-[#ddd] p-2">{report.customer.terms || '-'}</td></tr></tbody></table></div><div className="mt-8 overflow-auto"><table className="min-w-[72rem] w-full table-fixed border-collapse border border-[#ddd] text-sm"><colgroup><col style={{ width: '3%' }} /><col style={{ width: '10%' }} /><col style={{ width: '11%' }} /><col style={{ width: '6%' }} /><col style={{ width: '8%' }} /><col style={{ width: '11%' }} /><col style={{ width: '13%' }} /><col style={{ width: '9%' }} /><col style={{ width: '6%' }} /><col style={{ width: '6%' }} /><col style={{ width: '8%' }} /><col style={{ width: '9%' }} /></colgroup><thead className="bg-[#f5f5f5]"><tr>{['#', 'DATE', 'TIMESTAMP', 'REF #', 'ITEM CODE', 'PART NO.', 'PRODUCT DESCRIPTION', 'UNIT PRICE', 'QTY SOLD', 'QTY RET.', 'AMOUNT SOLD', 'AMOUNT RETURN'].map((h) => <th key={h} className="border border-[#ddd] p-2">{h}</th>)}</tr></thead><tbody>{monthlyGroups.map((month) => <React.Fragment key={month.key}>{month.rows.map(({ row: r, index: i }) => <tr key={`${r.source_refno}-${i}`}><td className="border border-[#ddd] p-2">{i + 1}</td><td className="whitespace-nowrap border border-[#ddd] p-2">{formatDate(r.ldate)}</td><td className="border border-[#ddd] p-2 whitespace-nowrap">{formatAccountingTimestamp(r.created_at)}</td><td className="border border-[#ddd] p-2" style={{ overflowWrap: 'anywhere' }}>{r.source_no || '-'}</td><td className="border border-[#ddd] p-2" style={{ overflowWrap: 'anywhere' }}>{r.litemcode || '-'}</td><td className="border border-[#ddd] p-2" style={{ overflowWrap: 'anywhere' }}>{r.lpartno || '-'}</td><td className="break-words border border-[#ddd] p-2">{r.ldesc || '-'}</td><td className="border border-[#ddd] p-2 text-right">{peso.format(r.lprice || 0)}</td><td className="border border-[#ddd] p-2 text-right">{r.lqty || 0}</td><td className="border border-[#ddd] p-2 text-right">{r.return_qty || 0}</td><td className="border border-[#ddd] p-2 text-right">{peso.format(amountFor(r, r.lqty || 0))}</td><td className="border border-[#ddd] p-2 text-right">{peso.format(amountFor(r, r.return_qty || 0))}</td></tr>)}<tr className="bg-[#f5f5f5] font-bold"><td colSpan={10} className="border border-[#ddd] p-2 text-right">{month.cutoff} =&gt;</td><td className="border border-[#ddd] p-2 text-right">{peso.format(month.sold)}</td><td className="border border-[#ddd] p-2 text-right">{peso.format(month.returned)}</td></tr><tr aria-hidden="true"><td colSpan={12} className="h-3 border-0 p-0" /></tr></React.Fragment>)}<tr className="font-bold"><td colSpan={10} className="border border-[#ddd] p-2 text-right">GRAND TOTAL =&gt;</td><td className="border border-[#ddd] p-2 text-right">{peso.format(sold)}</td><td className="border border-[#ddd] p-2 text-right">{peso.format(returned)}</td></tr></tbody></table></div><table className="mx-auto mt-8 w-[70%] border-collapse border border-[#ddd] text-sm"><thead className="bg-[#f5f5f5]"><tr><th className="border border-[#ddd] p-2 text-left">PART NO.</th><th className="border border-[#ddd] p-2 text-left">DESCRIPTION</th><th className="border border-[#ddd] p-2 text-right">QTY</th></tr></thead><tbody>{partNos.map((item) => <tr key={item.partNo}><td className="border border-[#ddd] p-2">{item.partNo}</td><td className="border border-[#ddd] p-2">{item.description || '-'}</td><td className="border border-[#ddd] p-2 text-right">{item.qty}</td></tr>)}<tr className="font-bold"><td className="border border-[#ddd] p-2">Item Total: {partNos.length}</td><td className="border border-[#ddd] p-2"/><td className="border border-[#ddd] p-2 text-right">Total QTY: {partNos.reduce((sum, item) => sum + item.qty, 0)}</td></tr></tbody></table></div></section></div></div>;
};
export default PurchaseHistoryReportView;
