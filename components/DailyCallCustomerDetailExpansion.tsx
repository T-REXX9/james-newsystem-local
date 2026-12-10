import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FileWarning,
  Images,
  MessageSquare,
  PackageSearch,
  ShieldCheck,
  WalletCards,
} from 'lucide-react';
import SalesReportTab from './SalesReportTab';
import ItemIssueReportTab from './ItemIssueReportTab';
import IncidentReportTab from './IncidentReportTab';
import CustomerRequestsTab from './CustomerRequestsTab';
import CustomerSalesReportChat from './CustomerSalesReportChat';
import CustomerStarIndicator from './CustomerStarIndicator';
import RecordImageLightbox from './RecordImageLightbox';
import CustomerYearlySales from './CustomerYearlySales';
import { Suspense } from 'react';
import { Contact, DailyCallCustomerRow, UserProfile, VipTierConfig } from '../types';
import { formatLegacyPriceGroupLabel } from '../constants/pricingGroups';
import { DAILY_CALL_PAGE_LABEL } from '../constants';
import { formatPreferredBrand } from '../constants/customerPreferredBrand';
import { getVipStandingSummary } from '../utils/vipStanding';
import { DEFAULT_VIP_TIER_CONFIG } from '../utils/vipTierConfig';
import { fetchContactCustomerLogsForDailyCall, markContactIncidentReportsRead } from '../services/dailyCallMonitoringService';
import { buildYearlySalesFromSummary, customerLedgerService, type CustomerYearlySales as CustomerYearlySalesEntry } from '../services/customerLedgerService';
import { DO_NOT_CONTACT_LABEL, isBlockedDailyCallCustomerRow } from '../utils/dailyCallBlockedCustomer';
import { formatDate as formatDisplayDate } from '../utils/formatUtils';
import { fetchContactForDailyCall } from '../services/customerDatabaseLocalApiService';

export type DetailTabId =
  | 'overview'
  | 'sales-report'
  | 'comments'
  | 'human'
  | 'sales'
  | 'item-issues'
  | 'incident'
  | 'requests'
  | 'product-images';

interface DailyCallCustomerDetailExpansionProps {
  customer: DailyCallCustomerRow;
  currentUser: UserProfile | null;
  initialTab?: DetailTabId;
  initialActivityRef?: string;
  viewOnlyDoNotContact?: boolean;
  vipConfig?: VipTierConfig;
}

const normalizeTabId = (tab?: string): DetailTabId => {
  if (tab === 'comments' || tab === 'human') return 'sales-report';
  if (tab === 'overview' || tab === 'sales-report' || tab === 'sales' || tab === 'item-issues'
    || tab === 'incident' || tab === 'requests' || tab === 'product-images') return tab;
  return 'overview';
};

const tabs: Array<{
  id: DetailTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: ShieldCheck },
  { id: 'sales-report', label: 'Call Report', icon: MessageSquare },
  { id: 'sales', label: 'Sales Inquiry', icon: BarChart3 },
  { id: 'item-issues', label: 'Item Issues', icon: PackageSearch },
  { id: 'incident', label: 'Incident Reports', icon: FileWarning },
  { id: 'requests', label: 'Request for management approval', icon: ClipboardList },
  { id: 'product-images', label: 'Product Images', icon: Images },
];

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
  }).format(value || 0);

const formatDate = (value?: string) => {
  if (!value || value === '—') return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatDisplayDate(date);
};

const vipBadgeIconUrl = new URL('../vip-svgrepo-com.svg', import.meta.url).href;
const ProductImageExport = React.lazy(() => import('./DailyCallProductImageExport'));

const PanelCard: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: string;
  action?: string;
  onAction?: () => void;
  children: React.ReactNode;
}> = ({ title, icon: Icon, tone = 'text-blue-700', action, onAction, children }) => (
  <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-3.5 py-3">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-800">
        <Icon className={`h-4 w-4 ${tone}`} /> {title}
      </h3>
      {action && (onAction ? (
        <button type="button" onClick={onAction} className="rounded px-1 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50 hover:underline">
          {action}
        </button>
      ) : <span className="text-[10px] font-bold text-blue-700">{action}</span>)}
    </header>
    <div className="p-3">{children}</div>
  </section>
);

const DailyCallCustomerDetailExpansion: React.FC<DailyCallCustomerDetailExpansionProps> = ({
  customer,
  currentUser,
  initialTab = 'overview',
  initialActivityRef,
  viewOnlyDoNotContact = false,
  vipConfig = DEFAULT_VIP_TIER_CONFIG,
}) => {
  const readOnly = viewOnlyDoNotContact || isBlockedDailyCallCustomerRow(customer);
  const visibleTabs = useMemo(
    () => (readOnly ? tabs.filter((tab) => tab.id !== 'sales') : tabs),
    [readOnly]
  );
  const [activeTab, setActiveTab] = useState<DetailTabId>(normalizeTabId(initialTab));
  const [doNotContactReason, setDoNotContactReason] = useState('');
  const [yearlySalesEntries, setYearlySalesEntries] = useState<CustomerYearlySalesEntry[]>([]);
  const [ledgerError, setLedgerError] = useState('');
  const [yearlySalesLoading, setYearlySalesLoading] = useState(true);
  const [recordImage, setRecordImage] = useState('');
  const [recordImagePosition, setRecordImagePosition] = useState('50,50');
  const [recordImageFailed, setRecordImageFailed] = useState(false);
  const [showFullRecordImage, setShowFullRecordImage] = useState(false);
  const [customerProfileState, setCustomerProfileState] = useState<{ customerId: string; contact: Contact | null } | null>(null);

  useEffect(() => {
    setActiveTab(normalizeTabId(initialTab));
  }, [initialTab, customer.id]);

  useEffect(() => {
    let disposed = false;
    setRecordImage('');
    setRecordImagePosition('50,50');
    setRecordImageFailed(false);
    setCustomerProfileState(null);
    void fetchContactForDailyCall(customer.id)
      .then((contact) => {
        if (disposed) return;
        setCustomerProfileState({ customerId: customer.id, contact });
        setRecordImage(contact.recordImage || '');
        setRecordImagePosition(contact.recordImagePosition || '50,50');
      })
      .catch(() => {
        if (disposed) return;
        setCustomerProfileState({ customerId: customer.id, contact: null });
        setRecordImage('');
      });
    return () => { disposed = true; };
  }, [customer.id]);

  // Case 192: opening a customer's Incident Reports tab reads them for this user.
  useEffect(() => {
    if (activeTab !== 'incident') return;
    void markContactIncidentReportsRead(customer.id).catch(() => {
      // Unread tracking is a convenience; the reports still show.
    });
  }, [activeTab, customer.id]);

  useEffect(() => {
    if (readOnly && activeTab === 'sales') {
      setActiveTab('overview');
    }
  }, [activeTab, readOnly]);

  useEffect(() => {
    let disposed = false;
    setYearlySalesEntries([]);
    setLedgerError('');
    setYearlySalesLoading(true);
    void customerLedgerService
      .getLedger(customer.id, { reportType: 'yearly', dateType: 'all' })
      .then((ledger) => {
        if (disposed) return;
        setYearlySalesEntries(buildYearlySalesFromSummary(ledger.summary_rows || []));
      })
      .catch((error: unknown) => {
        if (disposed) return;
        setYearlySalesEntries([]);
        setLedgerError(error instanceof Error ? error.message : 'Failed to load customer ledger sales.');
      })
      .finally(() => {
        if (!disposed) setYearlySalesLoading(false);
      });
    return () => { disposed = true; };
  }, [customer.id]);

  useEffect(() => {
    if (!readOnly) {
      setDoNotContactReason('');
      return;
    }
    let disposed = false;
    setDoNotContactReason('');
    void fetchContactCustomerLogsForDailyCall(customer.id).then((logs) => {
      if (disposed) return;
      const statusLog = logs.find((entry) => entry.entry_type === 'Status' && entry.status === 'Do Not Contact' && entry.note?.trim());
      setDoNotContactReason(statusLog?.note?.trim() || '');
    });
    return () => { disposed = true; };
  }, [customer.id, readOnly]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const index = visibleTabs.findIndex((tab) => tab.id === activeTab);
      const offset = event.key === 'ArrowRight' ? 1 : -1;
      setActiveTab(visibleTabs[(index + offset + visibleTabs.length) % visibleTabs.length].id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, visibleTabs]);

  const priceGroupLabel = useMemo(
    () => formatLegacyPriceGroupLabel(customer.dealerPriceGroup || customer.codeDate?.split(' (')[0]),
    [customer.codeDate, customer.dealerPriceGroup]
  );

  const vipStanding = useMemo(
    () => getVipStandingSummary('', customer.lastMonthOrder, vipConfig),
    [customer.lastMonthOrder, vipConfig]
  );
  const activities = useMemo(() => customer.dailyActivity || [], [customer.dailyActivity]);
  const currentCustomerProfileState = customerProfileState?.customerId === customer.id ? customerProfileState : null;
  const customerProfile = currentCustomerProfileState?.contact || null;
  const contactPeople = (customerProfile?.contactPersons || []).filter((person) =>
    [person.name, person.position, person.mobile, person.telephone, person.email].some((value) => String(value || '').trim())
  );
  const contactPeopleNumbers = new Set(contactPeople.flatMap((person) => [person.mobile, person.telephone])
    .map((value) => String(value || '').trim())
    .filter(Boolean));
  const customerNumbers = [
    { label: 'Mobile', value: String(customerProfile?.mobile || '').trim() },
    { label: 'Telephone', value: String(customerProfile?.phone || '').trim() },
    { label: 'Phone', value: String(customer.contactNumber || '').trim() },
  ].filter(({ value }, index, numbers) =>
    value && !contactPeopleNumbers.has(value) && numbers.findIndex((candidate) => candidate.value === value) === index
  );
  const summaryContactName = String(customer.contactPersonName || '').trim();
  const location = [customer.city, customer.province].filter((value) => value && value !== '—').join(', ') || customer.courier || '—';
  const isActive = String(customer.status).toLowerCase() === 'active';
  const totalActivity = activities.reduce((sum, activity) => sum + activity.activity_count, 0);

  const overview = (
    <div className="space-y-3 bg-slate-50 p-3">
      {readOnly && doNotContactReason && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
          Do Not Contact reason: <span className="font-normal">{doNotContactReason}</span>
        </div>
      )}
      <CustomerYearlySales entries={yearlySalesEntries} error={ledgerError} loading={yearlySalesLoading} compact />
      <div className="grid gap-3 xl:grid-cols-2">
        <div className="space-y-3">
          <PanelCard title="Call Report" icon={MessageSquare} tone="text-violet-700" action="Open chat" onAction={() => setActiveTab('sales-report')}>
            <CustomerSalesReportChat
              contactId={customer.id}
              currentUser={currentUser}
              viewOnly={readOnly}
              compact
            />
            <button type="button" onClick={() => setActiveTab('sales-report')} className="mt-3 w-full text-center text-[11px] font-bold text-blue-700 hover:underline">
              Open full Call Report →
            </button>
          </PanelCard>

          <PanelCard title="AI Summary" icon={Bot} tone="text-blue-700">
            <ul className="space-y-2 text-xs text-slate-700">
              <li className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {isActive ? 'Customer account is active.' : 'Customer account needs re-engagement.'}</li>
              <li className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {totalActivity} recent interactions recorded.</li>
              <li className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> Price group: {priceGroupLabel}.</li>
              <li className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> Last month sales: {formatCurrency(customer.lastMonthOrder)}.</li>
              <li className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> VIP discount: {vipStanding.tierLabel}.</li>
            </ul>
            <div className="mt-4 grid grid-cols-2 divide-x rounded-lg border border-slate-200 bg-white py-3 text-center">
              <div><p className="text-[10px] text-slate-500">Activity Score</p><p className="mt-1 text-xl font-bold text-emerald-700">{Math.min(100, 45 + totalActivity * 5)}%</p></div>
              <div><p className="text-[10px] text-slate-500">Risk Level</p><p className={`mt-1 text-xl font-bold ${isActive ? 'text-emerald-700' : 'text-amber-600'}`}>{isActive ? 'Low' : 'Review'}</p></div>
            </div>
            <p className="mt-3 text-[10px] text-slate-500">Managed in Maintenance &gt; Customer &gt; VIP Thresholds</p>
          </PanelCard>
        </div>

        <div className="space-y-3">
          <PanelCard title="AI Agent Activity" icon={Bot} tone="text-violet-700">
            <p className="py-3 text-center text-xs text-slate-500">No AI-agent activity has been recorded for this customer.</p>
          </PanelCard>
        </div>
      </div>
    </div>
  );

  const panel = useMemo(() => {
    if (activeTab === 'overview') return overview;
    if (activeTab === 'sales') {
      if (readOnly) {
        return (
          <div className="p-5">
            <PanelCard title="Sales Inquiry" icon={BarChart3}>
              <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800">
                {DO_NOT_CONTACT_LABEL}. Sales inquiries cannot be created for this customer.
              </p>
            </PanelCard>
          </div>
        );
      }
      return <SalesReportTab contactId={customer.id} customerName={customer.shopName} currentUserId={currentUser?.id} />;
    }
    if (activeTab === 'item-issues') return <ItemIssueReportTab contactId={customer.id} />;
    if (activeTab === 'incident') return <IncidentReportTab contactId={customer.id} currentUser={currentUser} />;
    if (activeTab === 'requests') return <CustomerRequestsTab
      contactId={customer.id}
      contact={customerProfileState?.customerId === customer.id ? customerProfileState.contact : null}
      currentUser={currentUser}
      permissionPage={DAILY_CALL_PAGE_LABEL}
    />;
    if (activeTab === 'product-images') {
      return (
        <Suspense fallback={<p className="p-5 text-sm text-slate-600">Loading product image export…</p>}>
          <ProductImageExport customerName={customer.shopName} assignedAgentId={customer.assignedAgentId} currentUser={currentUser} />
        </Suspense>
      );
    }
    if (activeTab === 'sales-report' || activeTab === 'comments' || activeTab === 'human') {
      return (
        <div className="p-5">
          <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-900">
            Staff assigned to this customer or its team can submit call reports here. Management can reply in the same conversation.
            {readOnly ? ' This customer is Do Not Contact — chat history stays visible, but new messages are disabled.' : ''}
          </div>
          <CustomerSalesReportChat
            contactId={customer.id}
            currentUser={currentUser}
            viewOnly={readOnly}
            initialActivityRef={initialActivityRef}
          />
        </div>
      );
    }
    return null;
  }, [activeTab, activities, currentUser, customer, customerProfileState, initialActivityRef, overview, readOnly]);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm">
      <RecordImageLightbox src={recordImage} alt={`${customer.shopName || 'Customer'} full image`} isOpen={showFullRecordImage} onOpen={() => setShowFullRecordImage(true)} onClose={() => setShowFullRecordImage(false)} />
      <header className="border-b border-slate-200 bg-white p-4">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="relative h-[172px] bg-gradient-to-r from-slate-700 via-brand-blue to-blue-500 sm:h-[230px]">
            {recordImage && !recordImageFailed ? (
              <button type="button" className="h-full w-full cursor-zoom-in" aria-label="View full customer image" onClick={() => setShowFullRecordImage(true)}>
                <img src={recordImage} alt={`${customer.shopName || 'Customer'} cover photo`} className="h-full w-full object-cover" style={{ objectPosition: recordImagePosition.replace(',', '% ') }} onError={() => setRecordImageFailed(true)} />
              </button>
            ) : (
              <div className="flex h-full items-center justify-center text-6xl font-bold tracking-widest text-white/80" aria-hidden="true">
                {(customer.shopName || '??').substring(0, 2).toUpperCase()}
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/45 to-transparent" aria-hidden="true" />
          </div>
          <div className="grid gap-4 p-3 sm:p-4 xl:grid-cols-[1.55fr_1fr_0.85fr]">
          <div className="min-w-0 py-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-1 truncate text-2xl font-bold text-slate-950"><span className="truncate">{customer.shopName}</span><CustomerStarIndicator customerId={customer.id} isStarred={customer.isStarred} /></h2>
              <span className={`rounded px-2.5 py-1 text-[10px] font-bold ${isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>{customer.status}</span>
              {vipStanding.badgeVisible && <span className="inline-flex items-center gap-1.5 rounded bg-amber-400 px-2.5 py-1 text-[10px] font-bold text-amber-950"><img src={vipBadgeIconUrl} alt={`${vipStanding.tierLabel} badge`} className="h-3.5 w-3.5" /> {vipStanding.tierLabel.toUpperCase()}</span>}
            </div>
            <div aria-label="Customer contact details" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              {contactPeople.length > 0 ? contactPeople.map((person, index) => (
                <span key={person.id || `${person.name}-${index}`} className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-slate-800">{person.name || summaryContactName || 'Contact person'}</span>
                  {person.position && <span className="text-slate-500">{person.position}</span>}
                  {person.mobile && <span>Mobile: <span className="font-semibold text-slate-800">{person.mobile}</span></span>}
                  {person.telephone && <span>Telephone: <span className="font-semibold text-slate-800">{person.telephone}</span></span>}
                  {person.email && <span>Email: <span className="font-semibold text-slate-800">{person.email}</span></span>}
                </span>
              )) : summaryContactName ? <span className="font-semibold text-slate-800">{summaryContactName}</span> : null}
              {customerNumbers.map(({ label, value }) => <span key={value}>{label}: <span className="font-semibold text-slate-800">{value}</span></span>)}
              {customerProfile?.email && !contactPeople.some((person) => person.email === customerProfile.email) && (
                <span>Email: <span className="font-semibold text-slate-800">{customerProfile.email}</span></span>
              )}
              {contactPeople.length === 0 && !summaryContactName && customerNumbers.length === 0 && (
                <span>{currentCustomerProfileState ? 'No contact details on file' : 'Loading contact details…'}</span>
              )}
            </div>
            <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 text-xs">
              <dl className="space-y-4 pr-4"><div><dt className="text-slate-500">Source</dt><dd className="mt-1 font-bold">{customer.source || '—'}</dd></div></dl>
              <dl className="space-y-4 px-4"><div><dt className="text-slate-500">Location</dt><dd className="mt-1 font-bold">{location}</dd></div><div><dt className="text-slate-500">Assigned Agent (Human)</dt><dd className="mt-1 font-bold">{customer.assignedTo || 'Unassigned'}</dd></div></dl>
              <dl className="space-y-4 pl-4"><div><dt className="text-slate-500">Last Purchase</dt><dd className="mt-1 font-bold">{formatDate(customer.lastPurchaseDate)}</dd></div><div><dt className="text-slate-500">Customer Since</dt><dd className="mt-1 font-bold">{formatDate(customer.clientSince)}</dd></div></dl>
            </div>
            {readOnly && doNotContactReason && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <p className="font-bold">Do Not Contact reason</p>
                <p className="mt-1 break-words">{doNotContactReason}</p>
              </div>
            )}
          </div>

          <section className="rounded-xl border border-slate-200 p-4">
            <h3 className="text-xs font-bold uppercase text-slate-800">Payment & Credit</h3>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 text-xs">
              <div><dt className="flex items-center gap-1.5 text-slate-500"><CreditCard className="h-3.5 w-3.5 text-emerald-600" /> Term of Payment</dt><dd className="mt-1 font-bold">{customer.terms || customer.modeOfPayment || '—'}</dd></div>
              <div><dt className="flex items-center gap-1.5 text-slate-500"><WalletCards className="h-3.5 w-3.5 text-emerald-600" /> Credit Limit</dt><dd className="mt-1 font-bold">{formatCurrency(customer.quota)}</dd></div>
              <div><dt className="text-slate-500">Price Group</dt><dd className="mt-1 font-bold">{priceGroupLabel}</dd></div>
              <div><dt className="text-slate-500">Preferred Brand</dt><dd className="mt-1 font-bold">{formatPreferredBrand(customer.preferredBrand)}</dd></div>
              <div><dt className="text-slate-500">Outstanding Balance</dt><dd className="mt-1 font-bold text-rose-600">{formatCurrency(customer.outstandingBalance)}</dd></div>
              <div><dt className="text-slate-500">VIP Discount</dt><dd className="mt-1 font-bold">{vipStanding.tierLabel}</dd></div>
              <div><dt className="text-slate-500">Account Status</dt><dd className={`mt-1 font-bold ${isActive ? 'text-emerald-700' : 'text-amber-600'}`}>{isActive ? 'Current' : 'Review'}</dd></div>
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 p-4">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800"><BarChart3 className="h-4 w-4 text-blue-700" /> Sales Snapshot (MTD)</h3>
            <dl className="mt-5 grid grid-cols-3 gap-4 text-xs"><div><dt className="text-slate-500">Current Month Sales</dt><dd className="mt-2 text-xl font-bold">{formatCurrency(customer.monthlyOrder)}</dd></div><div><dt className="text-slate-500">Last Month Sales</dt><dd className="mt-2 text-xl font-bold">{formatCurrency(customer.lastMonthOrder)}</dd></div><div><dt className="text-slate-500">Average Monthly Sales</dt><dd className="mt-2 text-xl font-bold">{formatCurrency(customer.averageMonthlyOrder)}</dd></div></dl>
            {!readOnly && (
              <button type="button" onClick={() => setActiveTab('sales')} className="mt-5 w-full rounded-lg border border-slate-200 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50">View Sales Inquiries</button>
            )}
          </section>
        </div>
        </div>
      </header>

      <nav className="border-b border-slate-200 bg-white px-3" aria-label="Customer detail sections">
        <div className="flex overflow-x-auto" role="tablist">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return <button key={tab.id} type="button" role="tab" aria-selected={selected} onClick={() => setActiveTab(tab.id)} className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-[11px] font-semibold transition ${selected ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-600 hover:text-blue-700'}`}><Icon className="h-3.5 w-3.5" />{tab.label}</button>;
          })}
        </div>
      </nav>

      <div className="min-h-[390px]">{panel}</div>

      <footer className="border-t border-slate-200 bg-white px-4 py-3">
        <h3 className="text-[10px] font-bold uppercase tracking-wide text-slate-700">Quick Actions</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            ['Call Report', MessageSquare, 'text-violet-700 border-violet-200 bg-violet-50', 'sales-report'],
            ...(!readOnly ? [['Sales Inquiry', BarChart3, 'text-white border-blue-900 bg-blue-950', 'sales']] : []),
          ].map(([label, Icon, tone, target]) => <button key={String(label)} type="button" onClick={() => setActiveTab(target as DetailTabId)} className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 ${tone}`}><Icon className="h-3.5 w-3.5" />{String(label)}</button>)}
        </div>
      </footer>
    </section>
  );
};

export default DailyCallCustomerDetailExpansion;
