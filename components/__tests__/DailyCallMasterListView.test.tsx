import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DailyCallMasterListView from '../DailyCallMasterListView';
import { CustomerStarProvider } from '../CustomerStarIndicator';
import { fetchCustomerIdentifiers } from '../../services/customerIdentifierService';
import { fetchAllCustomerRequests, requestCustomerUpdate, reviewCustomerRequest } from '../../services/customerWorkflowLocalApiService';
import { createCustomerLogForDailyCall, fetchCustomersForDailyCall, fetchDailyCallBookmark, fetchDailyCallMasterList, fetchDailyCallOutstandingBalances, fetchDailyCallSalesColorBreakdown, fetchIncidentReportUnreadSummary, fetchSalesReportUnreadSummary, invalidateDailyCallMasterListCache, markAllSalesReportConversationsRead, sendSalesReportMessage, setDailyCallBookmark, setDailyCallDoNotContactFlag, setDailyCallDoNotContactFlagsBulk } from '../../services/dailyCallMonitoringService';
import { bulkUpdateContacts, updateContact, fetchSalesAgents, fetchContactById, mapApiCustomerToContact, setCustomerStarred } from '../../services/customerDatabaseLocalApiService';
import { getVipTierConfig } from '../../services/vipTierSettingsService';
import type { UserProfile } from '../../types';

vi.mock('../../services/customerIdentifierService', () => ({ fetchCustomerIdentifiers: vi.fn() }));

const masterUser: UserProfile = {
  id: 'master-1',
  email: 'master@example.com',
  role: 'Master User',
  user_type: '1',
};

vi.mock('../../services/customerWorkflowLocalApiService', () => ({ fetchAllCustomerRequests: vi.fn(), requestCustomerUpdate: vi.fn(), reviewCustomerRequest: vi.fn(), createDuplicateProspectRequest: vi.fn() }));
const addToast = vi.fn();

vi.mock('../../services/dailyCallMonitoringService', () => ({
  fetchDailyCallMasterList: vi.fn(),
  fetchDailyCallOutstandingBalances: vi.fn().mockResolvedValue({}),
  fetchDailyCallBookmark: vi.fn().mockResolvedValue(null),
  setDailyCallBookmark: vi.fn(),
  fetchDailyCallSalesColorBreakdown: vi.fn().mockResolvedValue(undefined),
  fetchCustomersForDailyCall: vi.fn(),
  createCustomerLogForDailyCall: vi.fn(),
  sendSalesReportMessage: vi.fn().mockResolvedValue({}),
  setDailyCallDoNotContactFlag: vi.fn(),
  setDailyCallDoNotContactFlagsBulk: vi.fn(),
  getCachedDailyCallMasterList: vi.fn(() => null),
  invalidateDailyCallMasterListCache: vi.fn(),
  fetchSalesReportUnreadSummary: vi.fn().mockResolvedValue({}),
  markAllSalesReportConversationsRead: vi.fn().mockResolvedValue(0),
  fetchIncidentReportUnreadSummary: vi.fn().mockResolvedValue({ byContact: {}, totals: { today: 0, week: 0, month: 0, all: 0 } }),
}));

vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  createContact: vi.fn(),
  updateContact: vi.fn(),
  bulkUpdateContacts: vi.fn().mockResolvedValue(undefined),
  fetchSalesAgents: vi.fn().mockResolvedValue([
    { id: 'agent-1', full_name: 'Joan Jerusalem', email: '', role: 'Sales Agent' },
    { id: 'agent-2', full_name: 'Apostol Ella', email: '', role: 'Sales Agent' },
  ]),
  fetchContactById: vi.fn(),
  mapApiCustomerToContact: vi.fn(),
  getAssignmentHistory: vi.fn().mockResolvedValue([]),
  setCustomerStarred: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../services/vipTierSettingsService', () => ({
  getVipTierConfig: vi.fn().mockResolvedValue({
    one_time_discount_threshold: 10000,
    unlimited_discount_threshold: 30000,
    discount_percentage: 10,
  }),
}));

vi.mock('../DailyCallCustomerDetailModal', () => ({
  default: ({ isOpen, customer, currentUser, viewOnlyDoNotContact, initialTab, initialActivityRef }: any) => isOpen && customer
    ? <div role="dialog" data-current-user={currentUser?.id || ''} data-view-only={String(Boolean(viewOnlyDoNotContact))} data-initial-tab={initialTab} data-activity-ref={initialActivityRef}>Customer detail popup for {customer.shopName}</div>
    : null,
}));

vi.mock('../CustomerSalesReportChat', () => ({
  default: ({ contactId, viewOnly, autoScroll, animateMessages }: any) => (
    <div
      role="region"
      aria-label={`Inline Call Report for ${contactId}`}
      data-view-only={String(Boolean(viewOnly))}
      data-auto-scroll={String(autoScroll)}
      data-animate-messages={String(animateMessages)}
    >
      Inline Call Report chat
    </div>
  ),
}));

vi.mock('../ToastProvider', () => ({
  useToast: () => ({
    addToast,
  }),
}));

describe('DailyCallMasterListView', () => {
  afterEach(() => {
    cleanup();
    const historyState = window.history.state && typeof window.history.state === 'object'
      ? { ...window.history.state as Record<string, unknown> }
      : {};
    delete historyState.__jamesDailyCallMasterList;
    delete historyState.__jamesDailyCallBatchDoNotContact;
    delete historyState.__jamesDailyCallVipSummary;
    window.history.replaceState(historyState, '', window.location.href);
    vi.clearAllMocks();
    vi.mocked(fetchSalesReportUnreadSummary).mockResolvedValue({});
    vi.mocked(fetchIncidentReportUnreadSummary).mockResolvedValue({ byContact: {}, totals: { today: 0, week: 0, month: 0, all: 0 } });
    vi.mocked(createCustomerLogForDailyCall).mockResolvedValue({
      id: 'status-log-1',
      contact_id: 'customer-1',
      entry_type: 'Status',
      topic: 'Status',
      status: 'Do Not Contact',
      note: 'No longer operating',
      occurred_at: '2026-09-10T00:00:00.000Z',
      created_by: 'master-1',
      created_by_name: 'Master User',
    });
  });

  it.each(['approved', 'rejected'] as const)('blocks repeated duplicate %s reviews and reconciles a failed response', async (decision) => {
    const pending = { requestId: 'request-1', contactId: 'pending-1', company: 'Pending Company', mobile: '', phone: '', address: '', submittedAt: '', submittedBy: 1, submittedByName: '', referBy: '', salesPersonId: '', duplicateOverrideReason: 'Different company', conflictingCustomers: [] };
    const empty = { meta: { fromDate: '2025-10-01', toDate: '2026-09-28', count: 0 }, items: [] };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({ ...empty, pendingDuplicateProspects: [pending] });
    let fail!: (reason: Error) => void;
    vi.mocked(reviewCustomerRequest).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    render(<DailyCallMasterListView currentUser={masterUser} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    await userEvent.setup().click(screen.getByRole('button', { name: /Duplicate submissions/i }));
    const button = screen.getByTitle(decision === 'approved' ? 'Approve' : 'Reject');
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(screen.getByTitle(decision === 'approved' ? 'Reject' : 'Approve'));
    expect(reviewCustomerRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByTitle('Approve')).toBeDisabled();
    expect(screen.getByTitle('Reject')).toBeDisabled();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue(empty);
    fail(new Error('Request is already reviewed'));
    await waitFor(() => expect(screen.queryByText('Pending Company')).not.toBeInTheDocument());
    expect(addToast).toHaveBeenCalledWith({ type: 'error', title: 'Review failed', description: 'Request is already reviewed' });
    expect(screen.getByRole('button', { name: 'Unverified Prospects (0)' })).toBeInTheDocument();
  });

  it('aligns pending approvals and opens each conflicting customer profile', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-28', count: 0 },
      items: [],
      pendingDuplicateProspects: [{
        requestId: 'request-1', contactId: 'pending-1', company: 'Pending Company',
        mobile: '0917', phone: '', address: '', submittedAt: '', submittedBy: 1,
        submittedByName: 'Submitting Staff', referBy: 'Google', salesPersonId: 'agent-1',
        duplicateOverrideReason: 'Different company',
        conflictingCustomers: [
          { sessionId: 'customer/1', company: 'Existing Company', mobile: '0918', phone: '', address: '', verification: 'Verified', profileType: 'Customer' },
          { sessionId: 'prospect-2', company: 'Existing Prospect', mobile: '', phone: '12345', address: '', verification: 'Unverified', profileType: 'Prospect' },
        ],
      }],
    });
    const navigate = vi.fn();
    window.addEventListener('workflow:navigate', navigate);
    const openWindow = vi.spyOn(window, 'open').mockImplementation(() => null);
    try {
      render(<DailyCallMasterListView currentUser={masterUser} />);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
      await user.click(screen.getByRole('button', { name: /Duplicate submissions/i }));
      const row = screen.getByText('Pending Company').closest('tr')!;
      const cells = within(row).getAllByRole('cell');
      expect(cells).toHaveLength(screen.getAllByRole('columnheader').length);
      expect(cells[7]).toHaveTextContent('Joan Jerusalem');
      expect(cells[9]).toHaveTextContent('Google');
      expect(within(cells[11]).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
      expect(within(cells[11]).getByRole('button', { name: 'Reject' })).toBeInTheDocument();
      expect(screen.getByText('Submitted by: Submitting Staff')).toBeInTheDocument();
      for (const [company, contactId] of [['Existing Company', 'customer/1'], ['Existing Prospect', 'prospect-2']]) {
        const link = screen.getByRole('link', { name: `Open ${company} in customer database` });
        expect(link).toHaveAttribute('href', `#/sales-database-customer-database?contactId=${encodeURIComponent(contactId)}`);
        await user.click(link);
        expect(navigate.mock.lastCall?.[0].detail).toEqual({
          tab: 'sales-database-customer-database', payload: { contactId }, mode: 'push',
        });
      }
      await user.click(screen.getByRole('button', { name: 'Open Existing Company in a new window' }));
      expect(openWindow).toHaveBeenCalledWith(expect.stringContaining('contactId=customer%2F1'), '_blank', 'noopener,noreferrer');
      expect(screen.getByText('12345')).toBeInTheDocument();
    } finally {
      window.removeEventListener('workflow:navigate', navigate);
      openWindow.mockRestore();
    }
  });

  it.each([
    { decision: 'approved', actionButton: 'Approve submission' },
    { decision: 'rejected', actionButton: 'Reject submission' },
  ] as const)('opens a side-by-side comparison and can $decision the submission', async ({ decision, actionButton }) => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '', count: 0 },
      items: [],
      pendingDuplicateProspects: [{
        requestId: 'compare-request', contactId: 'pending-compare', company: 'North Star Trading',
        mobile: '09170000000', phone: '', address: '12 Main Street', submittedAt: '', submittedBy: 1,
        submittedByName: 'Submitting Staff', referBy: '', salesPersonId: '', duplicateOverrideReason: 'Possible existing record',
        conflictingCustomers: [{
          sessionId: 'existing-customer', company: 'North Star Trading', mobile: '09170000000',
          phone: '02-1234', address: '99 Other Road', verification: 'Verified', profileType: 'Customer',
        }],
      }],
    });
    const makeContact = (id: string, company: string, mobile: string, phone: string, address: string) => ({
      id, company, mobile, phone, address, city: '', province: '', pastName: '', customerSince: '', team: '', salesman: '', assignedAgent: '', referBy: '',
      contactPersons: [], email: id === 'existing-customer' ? 'existing@example.com' : '', area: '', deliveryAddress: '', deliveryAddresses: [], tin: '', businessLine: '', terms: '', transactionType: '',
      vatType: '', vatPercentage: '', priceGroup: '', priceCode: '', discountCode: '', creditLimit: 0, dealershipTerms: '', dealershipSince: '',
      dealershipQuota: 0, preferredBrand: '', ishinomotoDealerSince: '', ishinomotoSignageSince: '', signageSince: '', codeText: '', codeDate: '',
      status: 'Prospective', verification: 'Unverified', customerStatus: 0, isHidden: false, debtType: 'Good', comment: '', comments: [],
    }) as any;
    vi.mocked(fetchAllCustomerRequests).mockResolvedValue([{
      id: 'compare-request', contact_id: 'pending-compare', kind: 'duplicate_prospect',
      payload: { company: 'North Star Trading', mobile: '09170000000', phone: '', address: '12 Main Street' },
      status: 'pending', submitted_by_name: 'Submitting Staff', submitted_at: '', reviewed_at: null, review_note: '',
    }]);
    vi.mocked(mapApiCustomerToContact).mockReturnValue(makeContact('pending-compare', 'North Star Trading', '09170000000', '', '12 Main Street'));
    vi.mocked(fetchContactById).mockResolvedValue(makeContact('existing-customer', 'North Star Trading', '09170000000', '02-1234', '99 Other Road'));
    render(<DailyCallMasterListView currentUser={masterUser} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    await user.click(screen.getByRole('button', { name: /Duplicate submissions/i }));
    await user.click(screen.getByRole('button', { name: 'Compare North Star Trading with possible duplicate customers' }));

    const dialog = screen.getByRole('dialog', { name: 'Compare customer records' });
    expect(await within(dialog).findByText('Customer A · North Star Trading')).toBeInTheDocument();
    expect(within(dialog).getByText('Customer B · North Star Trading')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Same').length).toBeGreaterThanOrEqual(2);
    expect(within(dialog).getAllByText('Different').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText('Missing on one side')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve submission' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'Reject submission' })).toBeEnabled();
    expect(dialog).toHaveTextContent('Possible existing record');
    await user.click(within(dialog).getByRole('button', { name: actionButton }));
    await waitFor(() => expect(reviewCustomerRequest).toHaveBeenCalledWith('pending-compare', 'compare-request', decision, ''));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Compare customer records' })).not.toBeInTheDocument());
  });

  it('keeps possible-match profiles aligned and blocks decisions when a profile fails to load', async () => {
    const pending = {
      requestId: 'alignment-request', contactId: 'pending-alignment', company: 'Submitted Prospect',
      mobile: '', phone: '', address: '', submittedAt: '', submittedBy: 1, submittedByName: 'Submitting Staff',
      referBy: '', salesPersonId: '', duplicateOverrideReason: 'Possible duplicate',
      conflictingCustomers: [
        { sessionId: 'first-match', company: 'First Match', mobile: '', phone: '', address: '', verification: '', profileType: 'Customer' },
        { sessionId: 'second-match', company: 'Second Match', mobile: '', phone: '', address: '', verification: '', profileType: 'Customer' },
      ],
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '', count: 0 }, items: [], pendingDuplicateProspects: [pending],
    });
    vi.mocked(fetchAllCustomerRequests).mockResolvedValue([{
      id: 'alignment-request', contact_id: 'pending-alignment', kind: 'duplicate_prospect',
      payload: { company: 'Submitted Prospect' }, status: 'pending', submitted_by_name: 'Submitting Staff',
      submitted_at: '', reviewed_at: null, review_note: '',
    }]);
    vi.mocked(mapApiCustomerToContact).mockReturnValue({ company: 'Submitted Prospect' } as any);
    vi.mocked(fetchContactById)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ company: 'Second Match' } as any);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    await user.click(screen.getByRole('button', { name: /Duplicate submissions/i }));
    await user.click(screen.getByRole('button', { name: 'Compare Submitted Prospect with possible duplicate customers' }));

    const dialog = screen.getByRole('dialog', { name: 'Compare customer records' });
    await waitFor(() => expect(dialog).toHaveTextContent('Customer profile 1 could not be loaded.'));
    expect(within(dialog).getByText('Customer B · Second Match')).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/Some possible match profiles could not be loaded/);
    expect(within(dialog).getByRole('button', { name: 'Approve submission' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Reject submission' })).toBeDisabled();
  });

  it('separates unverified customers from sales-agent duplicate submissions in their own tabs', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '', count: 1 },
      items: [{
        id: 'unverified-tab-customer', shopName: 'Unverified Customer Row', province: '', city: '',
        contactNumber: '', assignedTo: 'Unassigned', profileType: 'Prospect', verification: 'Unverified',
        purchaseCount: 0, totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0,
        averageMonthlySalesMonthCount: 0, recentThreeMonthSales: 0, previousThreeMonthSales: 0,
        salesTrendPercent: 0, daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'no_purchase', listCategory: 'no_purchase',
      }],
      pendingDuplicateProspects: [{
        requestId: 'request-tab-1', contactId: 'pending-tab-1', company: 'Submitted Duplicate Prospect',
        mobile: '', phone: '', address: '', submittedAt: '', submittedBy: 1, submittedByName: '',
        referBy: '', salesPersonId: '', duplicateOverrideReason: '', conflictingCustomers: [],
      }],
    });
    render(<DailyCallMasterListView currentUser={masterUser} />);

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Unverified Prospects (2)' }));
    expect(await screen.findByText('Unverified Customer Row')).toBeInTheDocument();
    expect(screen.queryByText('Submitted Possible Prospect')).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: /Duplicate submissions/i }));
    expect(await screen.findByText('Submitted Duplicate Prospect')).toBeInTheDocument();
    expect(screen.queryByText('Unverified Customer Row')).not.toBeInTheDocument();
  });

  it('shows what matched and lists duplicate submissions on the Priority List (case 54)', async () => {
    const priorityRow = {
      id: 'prio-1', shopName: 'Prio Diesel Shop', province: 'Manila', city: 'Manila',
      contactNumber: '0917', assignedTo: 'Joan Jerusalem', lastPurchaseDate: 'Sep 1, 2026',
      lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1, totalSales: 0, currentMonthSales: 0,
      averageMonthlySales: 0, averageMonthlySalesMonthCount: 0, recentThreeMonthSales: 0,
      previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent', listCategory: 'priority',
    };
    const base = { mobile: '', phone: '', address: '', submittedAt: '', submittedBy: 1, submittedByName: '', referBy: '', salesPersonId: '', duplicateOverrideReason: 'Different branch' };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-28', count: 1 },
      items: [priorityRow],
      pendingDuplicateProspects: [
        { ...base, requestId: 'r-1', contactId: 'pending-1', company: 'Prio Diesel Shop Copy', conflictingCustomers: [
          { sessionId: 'prio-1', company: 'Prio Diesel Shop', mobile: '', phone: '0917', address: '', verification: 'Verified', profileType: 'Old', matchedFields: ['company_exact', 'phone'] },
        ] },
        { ...base, requestId: 'r-2', contactId: 'pending-2', company: 'Unrelated Submission', conflictingCustomers: [] },
      ],
    } as never);
    const user = userEvent.setup();
    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.click(await screen.findByRole('button', { name: 'Priority List (1)' }));
    await user.click(screen.getByRole('button', { name: /Duplicate submissions/i }));

    expect(await screen.findByText('Prio Diesel Shop Copy')).toBeInTheDocument();
    expect(screen.queryByText('Unrelated Submission')).not.toBeInTheDocument();
    const matched = screen.getByLabelText('What matched');
    expect(matched).toHaveTextContent('Same name');
    expect(matched).toHaveTextContent('Same phone');
    expect(screen.getByText(/exact name is already in the system/)).toBeInTheDocument();
    expect(screen.getByTitle('Approve')).toBeInTheDocument();
    expect(screen.getByTitle('Reject')).toBeInTheDocument();
  });

  it('keeps the column header in the master list scroll region', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      items: [{
        id: 'sticky-header-1', shopName: 'Sticky Header Shop', province: 'Manila', city: 'Manila',
        contactNumber: '0917', assignedTo: 'Joan Jerusalem', lastPurchaseDate: 'Sep 1, 2026',
        lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1, totalSales: 0, currentMonthSales: 0,
        averageMonthlySales: 0, averageMonthlySalesMonthCount: 0, recentThreeMonthSales: 0,
        previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
        monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent', listCategory: 'priority',
      }],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    const scrollRegion = await screen.findByTestId('master-list-scroll-region');
    expect(scrollRegion).toHaveClass('overflow-auto');
    expect(screen.getByText('Customer / Mobile').closest('thead')).toHaveClass('sticky', 'top-0');
    expect(screen.getByTestId('daily-call-table-scroll')).not.toHaveClass('overflow-auto');
  });

  it('shows the latest unified call report message in the unverified prospects list', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      items: [{
        id: 'prospect-1', shopName: 'New Prospect Shop', province: 'Manila', city: 'Manila',
        contactNumber: '0917', assignedTo: 'Joan Jerusalem', profileType: 'Prospect',
        verification: 'Unverified', latestSalesReportMessage: 'Interested in fleet pricing after the call.',
        lastPurchaseDate: '—', lastPurchaseDateRaw: '', purchaseCount: 0,
        totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0,
        averageMonthlySalesMonthCount: 0, recentThreeMonthSales: 0,
        previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 0,
        monthsSinceLastPurchase: 0, purchaseAgeGroup: 'no_purchase', listCategory: 'no_purchase',
      }],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    expect(await screen.findByText('Interested in fleet pricing after the call.')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Latest Call Report' })).toBeInTheDocument();
  });

  it('shows each customer outstanding balance and terms for collection calls', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 2 },
      pendingDuplicateProspects: [],
      items: [
        {
          id: 'owing', shopName: 'Owing Shop', province: 'Manila', city: 'Manila',
          contactNumber: '0917', assignedTo: 'Sales Agent', terms: '30 Days',
          lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
          totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
          recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
          monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent' as const, listCategory: 'priority' as const,
        },
        {
          id: 'paid', shopName: 'Paid Shop', province: 'Manila', city: 'Manila',
          contactNumber: '0918', assignedTo: 'Sales Agent',
          lastPurchaseDate: 'Sep 2, 2026', lastPurchaseDateRaw: '2026-09-02', purchaseCount: 1,
          totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
          recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 9,
          monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent' as const, listCategory: 'priority' as const,
        },
      ],
    });

    vi.mocked(fetchDailyCallOutstandingBalances).mockResolvedValueOnce({ owing: 12345.5 });
    render(<DailyCallMasterListView currentUser={masterUser} />);

    const headers = await screen.findAllByRole('columnheader');
    const balanceIndex = headers.findIndex((header) => header.textContent === 'Balance / Terms');
    expect(balanceIndex).toBeGreaterThan(-1);
    const owingCells = within((await screen.findByText('Owing Shop')).closest('tr')!).getAllByRole('cell');
    await waitFor(() => expect(owingCells[balanceIndex]).toHaveTextContent('₱12,345.50'));
    expect(owingCells[balanceIndex]).toHaveTextContent('Terms: 30 Days');
    const paidCells = within(screen.getByText('Paid Shop').closest('tr')!).getAllByRole('cell');
    expect(paidCells[balanceIndex]).toHaveTextContent('₱0.00');
    expect(paidCells[balanceIndex]).toHaveTextContent('Terms: —');
  });

  it('restores, moves and clears a sales agent’s personal calling stop', async () => {
    const customer = {
      id: 'first-stop', shopName: 'First Stop', province: 'Manila', city: 'Manila',
      contactNumber: '0917', assignedTo: 'Sales Agent',
      lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
      totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent' as const, listCategory: 'priority' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 2 },
      pendingDuplicateProspects: [],
      items: [customer, { ...customer, id: 'next-stop', shopName: 'Next Stop' }],
    });
    vi.mocked(fetchDailyCallBookmark).mockResolvedValueOnce('first-stop');
    vi.mocked(setDailyCallBookmark).mockResolvedValueOnce('next-stop').mockResolvedValueOnce(null);
    const user = userEvent.setup();
    render(<DailyCallMasterListView currentUser={{ id: 'agent-1', email: 'agent@example.com', role: 'Sales Agent' }} />);

    expect(await screen.findByRole('button', { name: 'Remove calling stop at First Stop' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Stop after First Stop')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set calling stop at Next Stop' }));
    expect(await screen.findByText('Stop after Next Stop')).toBeInTheDocument();
    expect(setDailyCallBookmark).toHaveBeenNthCalledWith(1, 'next-stop');

    await user.click(screen.getByRole('button', { name: 'Clear calling stop' }));
    expect(setDailyCallBookmark).toHaveBeenNthCalledWith(2, null);
    expect(screen.queryByText('Stop after Next Stop')).not.toBeInTheDocument();
  });

  it('lets non-sales users such as the owner keep their own calling stop (case 59)', async () => {
    const customer = {
      id: 'owner-stop', shopName: 'Owner Stop', province: 'Manila', city: 'Manila',
      contactNumber: '0917', assignedTo: 'Sales Agent',
      lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
      totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent' as const, listCategory: 'priority' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      pendingDuplicateProspects: [],
      items: [customer],
    });
    vi.mocked(setDailyCallBookmark).mockResolvedValueOnce('owner-stop');
    const user = userEvent.setup();
    render(<DailyCallMasterListView currentUser={{ id: 'owner-1', email: 'owner@example.com', role: 'Owner', user_type: '1' }} />);

    await user.click(await screen.findByRole('button', { name: 'Set calling stop at Owner Stop' }));
    expect(setDailyCallBookmark).toHaveBeenCalledWith('owner-stop');
    expect(await screen.findByText('Stop after Owner Stop')).toBeInTheDocument();
  });

  it('restores a linked Call Report when the dashboard route is revisited', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      pendingDuplicateProspects: [],
      items: [{
        id: 'linked-shop', shopName: 'Linked Shop', province: 'Manila', city: 'Manila',
        contactNumber: '0917', assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
        totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
        recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
        monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent', listCategory: 'priority',
      }],
    });

    const agent: UserProfile = { id: 'agent-1', email: 'agent@example.com', role: 'Sales Agent' };
    const linkedView = <DailyCallMasterListView currentUser={agent} initialContactId="linked-shop" initialActivityRef="report-1" />;
    const { rerender } = render(linkedView);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Linked Shop');
    expect(dialog).toHaveAttribute('data-initial-tab', 'sales-report');
    expect(dialog).toHaveAttribute('data-activity-ref', 'report-1');

    rerender(<DailyCallMasterListView currentUser={agent} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(linkedView);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-activity-ref', 'report-1');
  });

  it('opens an Call Report reply modal when a latest message is clicked', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      items: [{
        id: 'inline-reply-1', shopName: 'Inline Reply Shop', province: 'Manila', city: 'Manila',
        contactNumber: '0917', assignedTo: 'Joan Jerusalem', latestSalesReportMessage: 'Please call again tomorrow.',
        lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
        totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
        recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
        monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent', listCategory: 'priority',
      }],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    const replyButton = await screen.findByRole('button', { name: 'Reply to latest Call Report for Inline Reply Shop' });
    await userEvent.setup().click(replyButton);
    expect(screen.getByRole('dialog', { name: 'Call Report · Inline Reply Shop' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Inline Call Report for inline-reply-1' })).toHaveAttribute('data-auto-scroll', 'false');
    expect(screen.getByRole('region', { name: 'Inline Call Report for inline-reply-1' })).toHaveAttribute('data-animate-messages', 'false');
  });

  it('counts unread Call Reports, bolds them, and lists only unread customers on click', async () => {
    const baseRow = {
      province: 'Manila', city: 'Manila', contactNumber: '0917', assignedTo: 'Joan Jerusalem',
      lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
      totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent' as const, listCategory: 'priority' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 3 },
      items: [
        { ...baseRow, id: 'read-1', shopName: 'Read Shop', latestSalesReportMessage: 'Already seen.', latestSalesReportAt: '2026-12-09 09:00:00' },
        { ...baseRow, id: 'unread-old', shopName: 'Older Unread Shop', latestSalesReportMessage: 'Older report.', latestSalesReportAt: '2026-12-09 10:00:00' },
        { ...baseRow, id: 'unread-new', shopName: 'Newer Unread Shop', latestSalesReportMessage: 'Newest report.', latestSalesReportAt: '2026-12-10 08:00:00' },
      ],
    } as never);
    vi.mocked(fetchSalesReportUnreadSummary).mockResolvedValue({ 'unread-old': 1, 'unread-new': 3, 'not-in-list': 2 });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    const unreadButton = await screen.findByRole('button', { name: 'Unread Call Reports (2)' });
    expect(screen.getByRole('button', { name: '3 unread. Reply to latest Call Report for Newer Unread Shop' })).toHaveClass('font-bold');
    expect(screen.getByRole('button', { name: 'Reply to latest Call Report for Read Shop' })).not.toHaveClass('font-bold');

    await userEvent.setup().click(unreadButton);
    expect(unreadButton).toHaveAttribute('aria-pressed', 'true');
    const table = screen.getByTestId('category-table-all');
    expect(within(table).queryByText('Read Shop')).not.toBeInTheDocument();
    const shops = within(table).getAllByRole('button', { name: /^View details for / }).map((button) => button.textContent);
    expect(shops).toEqual(['Newer Unread Shop', 'Older Unread Shop']);

    vi.mocked(markAllSalesReportConversationsRead).mockResolvedValue(3);
    vi.mocked(fetchSalesReportUnreadSummary).mockResolvedValue({});
    await userEvent.setup().click(within(table).getByRole('button', { name: 'Mark all read' }));
    await screen.findByRole('heading', { name: 'Mark all Call Reports as read?' });
    const markButtons = screen.getAllByRole('button', { name: 'Mark all read' });
    await userEvent.setup().click(markButtons[markButtons.length - 1]);
    await waitFor(() => expect(markAllSalesReportConversationsRead).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Unread Call Reports (0)' })).toBeInTheDocument();
    expect(within(screen.getByTestId('category-table-all')).queryByText('Newer Unread Shop')).not.toBeInTheDocument();
  });

  it('lists pending Incident Reports by period with no mark-as-read shortcut (case 190/192)', async () => {
    const baseRow = {
      province: 'Manila', city: 'Manila', contactNumber: '0917', assignedTo: 'Joan Jerusalem',
      lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1,
      totalSales: 0, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 10,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent' as const, listCategory: 'priority' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 3 },
      items: [
        { ...baseRow, id: 'no-ir', shopName: 'No Incident Shop' },
        { ...baseRow, id: 'ir-today', shopName: 'Today Incident Shop' },
        { ...baseRow, id: 'ir-older', shopName: 'Older Incident Shop' },
      ],
    } as never);
    vi.mocked(fetchIncidentReportUnreadSummary).mockResolvedValue({
      byContact: {
        'ir-today': { total: 2, today: 2, week: 2, month: 2, latestAt: '2026-12-10 09:00:00' },
        'ir-older': { total: 1, today: 0, week: 0, month: 1, latestAt: '2026-12-01 09:00:00' },
        'not-in-list': { total: 5, today: 5, week: 5, month: 5, latestAt: '2026-12-10 10:00:00' },
      },
      totals: { today: 7, week: 7, month: 8, all: 8 },
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    const incidentButton = await screen.findByRole('button', { name: 'Pending Incident Reports (3)' });
    const user = userEvent.setup();
    await user.click(incidentButton);
    expect(incidentButton).toHaveAttribute('aria-pressed', 'true');
    const table = screen.getByTestId('category-table-all');
    expect(within(table).queryByText('No Incident Shop')).not.toBeInTheDocument();
    expect(within(table).getAllByRole('button', { name: /^View details for / }).map((button) => button.textContent))
      .toEqual(['Today Incident Shop', 'Older Incident Shop']);
    expect(within(table).getByRole('button', { name: 'Open 2 pending Incident Reports for Today Incident Shop' })).toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: /^Today/ }));
    expect(within(table).queryByText('Older Incident Shop')).not.toBeInTheDocument();
    expect(within(table).getByText('Today Incident Shop')).toBeInTheDocument();

    // Only an approve/reject decision clears a report, so there is no mark-read shortcut.
    expect(within(table).queryByRole('button', { name: 'Mark all read' })).not.toBeInTheDocument();
    expect(within(table).getByRole('heading', { name: /Pending Incident Reports/ })).toBeInTheDocument();
  });

  it('shows the contact person name beside the contact number', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      items: [{
        id: 'contact-person-1', shopName: 'Named Contact Shop', province: 'Manila', city: 'Manila',
        contactNumber: '0917', contactPersonName: 'Maria Santos', assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1, totalSales: 0,
        currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
        recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
        daysSinceLastPurchase: 10, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent',
        listCategory: 'priority',
      }],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    const row = (await screen.findByText('Named Contact Shop')).closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText((_, element) => element?.textContent === '0917 · Maria Santos')).toBeInTheDocument();
  });

  it('finds a renamed customer using its old company name', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      items: [{
        id: 'renamed-1', shopName: 'Junvill Automotive', pastName: 'Masbate Calibration',
        province: 'Masbate', city: 'Masbate City', contactNumber: '0917', assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'Sep 1, 2026', lastPurchaseDateRaw: '2026-09-01', purchaseCount: 1, totalSales: 0,
        currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
        recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
        daysSinceLastPurchase: 10, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent', listCategory: 'priority',
      }],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await userEvent.setup().type(await screen.findByPlaceholderText(/search customer/i), 'Masbate Calibration');
    expect(await screen.findByText('Junvill Automotive')).toBeInTheDocument();
    expect(screen.getByText('Old: Masbate Calibration')).toBeInTheDocument();
  });

  it('lets master user approve a pending verification request into verified prospects', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'pending-verified-1',
        shopName: 'Pending Prospect Shop',
        province: 'Laguna',
        city: 'Calamba',
        contactNumber: '0940',
        assignedTo: 'Apostol Ella',
        profileType: 'Prospect',
        verification: 'Pending Verification',
        lastPurchaseDate: '—',
        lastPurchaseDateRaw: '',
        purchaseCount: 0,
        totalSales: 0,
        currentMonthSales: 0,
        daysSinceLastPurchase: 0,
        monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'no_purchase',
      }],
    });
    vi.mocked(updateContact).mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    const verifyButton = await screen.findByRole('button', { name: 'Verify prospect for Pending Prospect Shop' });
    expect(verifyButton).toBeInTheDocument();
    await user.click(verifyButton);

    expect(updateContact).toHaveBeenCalledWith('pending-verified-1', { verification: 'Verified' }, 'master-1');
  });

  it('uses last month for current VIP standing and this month for remaining qualification spend', async () => {
    vi.mocked(getVipTierConfig).mockResolvedValueOnce({
      one_time_discount_threshold: 10000,
      unlimited_discount_threshold: 30000,
      discount_percentage: 10,
    });
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-03', count: 1 },
      items: [{
        id: 'current-month-vip-1',
        shopName: 'Current Month Qualified Shop',
        province: 'Cebu',
        city: 'Cebu City',
        contactNumber: '0917',
        assignedTo: 'Unassigned',
        priceGroup: 'regular',
        lastPurchaseDate: 'Sep 2, 2026',
        lastPurchaseDateRaw: '2026-09-02',
        purchaseCount: 2,
        listCategory: 'priority',
        totalSales: 20590,
        currentMonthSales: 15590,
        lastMonthSales: 31800,
        averageMonthlySales: 35043,
        averageMonthlySalesMonthCount: 1,
        recentThreeMonthSales: 35043,
        previousThreeMonthSales: 0,
        salesTrendPercent: 100,
        daysSinceLastPurchase: 5,
        monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'recent',
      }],
    });

    render(<DailyCallMasterListView />);

    const row = (await screen.findByText('Current Month Qualified Shop')).closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText('VIP Gold')).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText('₱14,410 to next VIP')).toBeInTheDocument();
    expect(within(row as HTMLElement).queryByText('Regular')).not.toBeInTheDocument();
  });

  it('separates October 2025 activity from historical recovery customers', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 6 },
      items: [
        {
          id: 'warm-1',
          shopName: 'Warm Follow Up Shop',
          province: 'Cebu',
          city: 'Cebu City',
          contactNumber: '0917',
          assignedTo: 'Apostol Ella',
          lastPurchaseDate: 'May 30, 2026',
          lastPurchaseDateRaw: '2026-05-30',
          purchaseCount: 2,
          listCategory: 'priority',
          totalSales: 12000,
          currentMonthSales: 0,
          daysSinceLastPurchase: 16,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'two_weeks_to_one_month',
        },
        {
          id: 'old-1',
          shopName: 'Recovery Shop',
          province: 'Davao',
          city: 'Davao City',
          contactNumber: '0920',
          assignedTo: 'Unassigned',
          lastPurchaseDate: 'Sep 1, 2025',
          lastPurchaseDateRaw: '2025-09-01',
          purchaseCount: 4,
          listCategory: 'recovery',
          totalSales: 44000,
          currentMonthSales: 0,
          daysSinceLastPurchase: 75,
          monthsSinceLastPurchase: 2,
          purchaseAgeGroup: 'over_one_month',
        },
        {
          id: 'recent-1',
          shopName: 'Recent Buyer Shop',
          province: 'Manila',
          city: 'Manila',
          contactNumber: '0930',
          assignedTo: 'Joan Jerusalem',
          lastPurchaseDate: 'Jun 12, 2026',
          lastPurchaseDateRaw: '2026-06-12',
          purchaseCount: 1,
          listCategory: 'priority',
          totalSales: 5000,
          currentMonthSales: 5000,
          daysSinceLastPurchase: 3,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'recent',
        },
        {
          id: 'prospect-verified-1',
          shopName: 'Verified Prospect Shop',
          province: 'Laguna',
          city: 'Calamba',
          contactNumber: '0940',
          assignedTo: 'Apostol Ella',
          profileType: 'Prospect',
          verification: 'Verified',
          verifiedBy: 'Apostol Ella',
          verifiedInSystem: true,
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
        {
          id: 'old-verified-no-purchase',
          shopName: 'Old Verified No Purchase',
          province: 'Laguna',
          city: 'Calamba',
          contactNumber: '0941',
          assignedTo: 'Apostol Ella',
          profileType: 'Old',
          verification: 'Verified',
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
        {
          id: 'prospect-unverified-1',
          shopName: 'Fresh Prospect Shop',
          province: 'Batangas',
          city: 'Lipa',
          contactNumber: '0950',
          assignedTo: 'Joan Jerusalem',
          profileType: 'Prospect',
          verification: '',
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
      ],
    });

    render(<DailyCallMasterListView />);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Priority List (2)' })).toBeInTheDocument()
    );

    expect(screen.getAllByText(/Priority List/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Recovery List/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Verified Prospects/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Unverified Prospects/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Verified By')).toBeInTheDocument();
    const tableScroll = screen.getByTestId('daily-call-table-scroll');
    expect(screen.getByTestId('master-list-scroll-region')).toHaveClass('overflow-auto');
    expect(tableScroll).not.toHaveClass('overflow-auto');
    expect(tableScroll.querySelector('table')).toHaveClass('min-w-[1590px]', 'table-fixed');
    const tableHeader = tableScroll.querySelector('thead');
    expect(tableHeader).toHaveClass('sticky', 'top-0');
    expect(screen.getAllByText('Apostol Ella').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Customer Case Overview/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Incident Report Flow/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Quick Go To/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Priority List (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recovery List (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verified Prospects (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unverified Prospects (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Customers (6)' })).toBeInTheDocument();
    expect(screen.getByTestId('potential-sales-formula')).toHaveTextContent('Total Potential Sales = Priority monthly sales potential + Recovery monthly sales potential + Verified prospect monthly sales potential.');
    expect(screen.getAllByText(/No purchases yet/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Any ledger activity since October 2025 onwards/i).length).toBeGreaterThanOrEqual(1);
  });

  it('colours no-purchase prospects white and current-month buyers green', async () => {
    const user = userEvent.setup();
    const thisMonth = new Date();
    const thisMonthRaw = `${thisMonth.getFullYear()}-${String(thisMonth.getMonth() + 1).padStart(2, '0')}-10`;

    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: thisMonthRaw, count: 3 },
      items: [
        {
          id: 'buyer-green',
          shopName: 'Bought This Month Shop',
          province: 'Manila',
          city: 'Manila',
          contactNumber: '0911',
          assignedTo: 'Joan Jerusalem',
          lastPurchaseDate: thisMonthRaw,
          lastPurchaseDateRaw: thisMonthRaw,
          purchaseCount: 1,
          listCategory: 'priority',
          totalSales: 5000,
          currentMonthSales: 5000,
          daysSinceLastPurchase: 2,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'recent',
        },
        {
          id: 'verified-white',
          shopName: 'Verified No Buy Shop',
          province: 'Laguna',
          city: 'Calamba',
          contactNumber: '0912',
          assignedTo: 'Apostol Ella',
          profileType: 'Prospect',
          verification: 'Verified',
          verifiedBy: 'Apostol Ella',
          verifiedInSystem: true,
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
        {
          id: 'unverified-white',
          shopName: 'Unverified No Buy Shop',
          province: 'Batangas',
          city: 'Lipa',
          contactNumber: '0913',
          assignedTo: 'Joan Jerusalem',
          profileType: 'Prospect',
          verification: '',
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
      ],
    });

    render(<DailyCallMasterListView />);

    expect((await screen.findByText('Bought This Month Shop')).closest('tr')).toHaveClass('bg-green-100');

    await user.click(await screen.findByRole('button', { name: 'Verified Prospects (1)' }));
    expect(screen.getByText('Verified No Buy Shop').closest('tr')).toHaveClass('bg-white');
    expect(screen.getByText('Verified No Buy Shop').closest('tr')).not.toHaveClass('bg-green-100');

    await user.click(screen.getByRole('button', { name: 'Unverified Prospects (1)' }));
    expect(screen.getByText('Unverified No Buy Shop').closest('tr')).toHaveClass('bg-white');
    expect(screen.getByText('Unverified No Buy Shop').closest('tr')).not.toHaveClass('bg-green-100');
  });

  it('renders additional rows on table scroll and applies every purchase-age colour', async () => {
    const user = userEvent.setup();
    const currentDate = new Date();
    const dateMonthsAgo = (monthsAgo: number) => {
      const date = new Date(currentDate.getFullYear(), currentDate.getMonth() - monthsAgo, 15);
      return date.toISOString().slice(0, 10);
    };
    const items = Array.from({ length: 31 }, (_, index) => {
      const monthsAgo = index === 0 ? 1 : index === 1 ? 2 : index === 2 ? 3 : 0;
      return {
        id: `scroll-${index + 1}`,
        shopName: `Scroll Customer ${index + 1}`,
        province: 'Cebu',
        city: 'Cebu City',
        contactNumber: '0917',
        assignedTo: 'Unassigned',
        lastPurchaseDate: dateMonthsAgo(monthsAgo),
        lastPurchaseDateRaw: dateMonthsAgo(monthsAgo),
        purchaseCount: 1,
        listCategory: 'priority' as const,
        totalSales: 1000,
        currentMonthSales: 0,
        daysSinceLastPurchase: monthsAgo * 30,
        monthsSinceLastPurchase: monthsAgo,
        purchaseAgeGroup: 'recent' as const,
      };
    });
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: dateMonthsAgo(0), count: items.length },
      items,
    });

    render(<DailyCallMasterListView />);

    await screen.findByText('Scroll Customer 30');
    expect(screen.queryByText('Scroll Customer 31')).not.toBeInTheDocument();
    expect(screen.getByText('Scroll Customer 1').closest('tr')).toHaveClass('bg-yellow-100');
    expect(screen.getByText('Scroll Customer 2').closest('tr')).toHaveClass('bg-purple-100');
    expect(screen.getByText('Scroll Customer 3').closest('tr')).toHaveClass('bg-white');

    const pageScroll = screen.getByTestId('master-list-scroll-region');
    Object.defineProperties(pageScroll, {
      clientHeight: { configurable: true, value: 500 },
      scrollHeight: { configurable: true, value: 1200 },
      scrollTop: { configurable: true, value: 1000, writable: true },
    });
    fireEvent.scroll(pageScroll);
    expect(await screen.findByText('Scroll Customer 31')).toBeInTheDocument();
    expect(screen.queryByLabelText(/pagination/i)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Color status'), 'purple');
    expect(screen.getByText('Scroll Customer 2')).toBeInTheDocument();
    expect(screen.queryByText('Scroll Customer 1')).not.toBeInTheDocument();
  });

  it('uses the quick go to buttons to switch category tables', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'priority-1',
        shopName: 'Priority Shop',
        province: 'Manila',
        city: 'Manila',
        contactNumber: '0930',
        assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'Jun 1, 2026',
        lastPurchaseDateRaw: '2026-06-01',
        purchaseCount: 1,
        totalSales: 5000,
        currentMonthSales: 0,
        daysSinceLastPurchase: 20,
        monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });
    render(<DailyCallMasterListView />);

    await screen.findByRole('navigation', { name: 'Quick Go To' });

    expect(screen.getByTestId('category-table-priority')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Recovery List (0)' }));
    expect(screen.getByTestId('category-table-recovery')).toBeInTheDocument();
    expect(screen.queryByTestId('category-table-priority')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All Customers (1)' }));
    expect(screen.getByTestId('category-table-all')).toBeInTheDocument();
  });

  it('opens the full customer detail popup when a customer name is clicked', async () => {
    const user = userEvent.setup();
    const masterCustomer = {
      id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
      contactNumber: '0930', assignedTo: 'Joan Jerusalem', lastPurchaseDate: 'May 26, 2026',
      lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1, totalSales: 5000,
      currentMonthSales: 0, daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0,
      purchaseAgeGroup: 'two_weeks_to_one_month' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [masterCustomer],
    });
    vi.mocked(fetchCustomersForDailyCall).mockResolvedValue([{
      ...masterCustomer,
      source: 'Customer Database', clientSince: '2024-01-15', codeDate: 'Gold',
      ishinomotoDealerSince: '2024-01-15', ishinomotoSignageSince: '2024-02-01',
      quota: 30000, modeOfPayment: '30 Days', courier: 'Manila', status: 'Active',
      outstandingBalance: 1000, averageMonthlyOrder: 5000, monthlyOrder: 5000,
      weeklyRangeTotals: [], dailyActivity: [],
    } as any]);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: 'View details for Priority Buyer Shop' }));

    expect(fetchCustomersForDailyCall).toHaveBeenCalledWith({});
    const detailDialog = await screen.findByRole('dialog');
    expect(detailDialog).toHaveTextContent('Customer detail popup for Priority Buyer Shop');
    expect(detailDialog).toHaveAttribute('data-current-user', 'master-1');
    vi.mocked(fetchCustomersForDailyCall).mockResolvedValue([{ id: 'priority-1', shopName: 'Approved new name' } as any]);
    fireEvent(window, new CustomEvent('customer-workflow:updated', { detail: { contactId: 'priority-1' } }));
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('Approved new name'));

  });

  it('lets only master users toggle the shared customer star from the list', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'star-customer-1', shopName: 'Star Customer', province: 'Manila', city: 'Manila',
        contactNumber: '0930', assignedTo: 'Joan Jerusalem', lastPurchaseDate: 'May 26, 2026',
        lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1, totalSales: 5000,
        currentMonthSales: 0, listCategory: 'priority', daysSinceLastPurchase: 20,
        monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month', isStarred: false,
      }],
    });
    vi.mocked(setCustomerStarred).mockResolvedValue(undefined);

    const { rerender } = render(<DailyCallMasterListView currentUser={masterUser} />);
    const user = userEvent.setup();
    const starButton = await screen.findByRole('button', { name: 'Star Star Customer' });
    await user.click(starButton);

    await waitFor(() => expect(setCustomerStarred).toHaveBeenCalledWith('star-customer-1', true));
    const removeStarButton = await screen.findByRole('button', { name: 'Remove star from Star Customer' });
    expect(removeStarButton).toHaveAttribute('aria-pressed', 'true');
    await user.click(removeStarButton);
    await waitFor(() => expect(setCustomerStarred).toHaveBeenLastCalledWith('star-customer-1', false));
    expect(await screen.findByRole('button', { name: 'Star Star Customer' })).toHaveAttribute('aria-pressed', 'false');

    rerender(<DailyCallMasterListView currentUser={{ id: 'staff-1', role: 'Sales Agent' }} />);
    expect(screen.queryByRole('button', { name: /star .*star customer/i })).not.toBeInTheDocument();
  });

  it('wires the call action button to the customer popup flow', async () => {
    const user = userEvent.setup();
    const masterCustomer = {
      id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
      contactNumber: '0930', assignedTo: 'Joan Jerusalem', lastPurchaseDate: 'May 26, 2026',
      lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1, totalSales: 5000,
      currentMonthSales: 0, daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0,
      purchaseAgeGroup: 'two_weeks_to_one_month' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [masterCustomer],
    });
    vi.mocked(fetchCustomersForDailyCall).mockResolvedValue([{
      ...masterCustomer,
      source: 'Customer Database', clientSince: '2024-01-15', codeDate: 'Gold',
      ishinomotoDealerSince: '2024-01-15', ishinomotoSignageSince: '2024-02-01',
      quota: 30000, modeOfPayment: '30 Days', courier: 'Manila', status: 'Active',
      outstandingBalance: 1000, averageMonthlyOrder: 5000, monthlyOrder: 5000,
      weeklyRangeTotals: [], dailyActivity: [],
    } as any]);

    render(<DailyCallMasterListView />);

    await user.click(await screen.findByRole('button', { name: 'Call Priority Buyer Shop' }));
    expect(fetchCustomersForDailyCall).toHaveBeenCalledWith({});
    expect(await screen.findByRole('dialog')).toHaveTextContent('Customer detail popup for Priority Buyer Shop');
  });

  it('assigns a sales agent inline from the Agent column dropdown', async () => {
    const user = userEvent.setup();
    const masterCustomer = {
      id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
      contactNumber: '0930', assignedTo: 'Unassigned', lastPurchaseDate: 'May 26, 2026',
      lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1, totalSales: 5000,
      currentMonthSales: 0, daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0,
      purchaseAgeGroup: 'two_weeks_to_one_month' as const,
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [masterCustomer],
    });
    vi.mocked(updateContact).mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.selectOptions(
      await screen.findByLabelText('Assign sales agent for Priority Buyer Shop'),
      'agent-1'
    );

    await waitFor(() => {
      expect(updateContact).toHaveBeenCalledWith(
        'priority-1',
        expect.objectContaining({
          __salesPersonId: 'agent-1',
          salesman: 'Joan Jerusalem',
        }),
        'master-1'
      );
    });
    expect(screen.getByLabelText('Assign sales agent for Priority Buyer Shop')).toHaveValue('agent-1');
  });

  it('assigns the active category to one sales agent in bulk', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 2 },
      items: [
        {
          id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
          contactNumber: '0930', assignedTo: 'Unassigned', listCategory: 'priority',
          lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
          totalSales: 5000, currentMonthSales: 0, daysSinceLastPurchase: 20,
          monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
        },
        {
          id: 'priority-2', shopName: 'Second Priority Shop', province: 'Cebu', city: 'Cebu City',
          contactNumber: '0940', assignedTo: 'Apostol Ella', listCategory: 'priority',
          dataIntegrityException: true, dataIntegrityMessage: 'Missing active customer record',
          lastPurchaseDate: 'May 20, 2026', lastPurchaseDateRaw: '2026-05-20', purchaseCount: 1,
          totalSales: 6000, currentMonthSales: 0, daysSinceLastPurchase: 26,
          monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
        },
      ],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.selectOptions(
      await screen.findByLabelText('Assign sales agent to Priority List'),
      'agent-1'
    );
    await user.click(screen.getByRole('button', { name: 'Assign agent' }));

    await waitFor(() => {
      expect(bulkUpdateContacts).toHaveBeenCalledWith(
        ['priority-1'],
        expect.objectContaining({
          __salesPersonId: 'agent-1',
          salesman: 'Joan Jerusalem',
          assignedAgent: 'Joan Jerusalem',
        })
      );
    });
    expect(fetchDailyCallMasterList).toHaveBeenCalledWith({
      fromDate: '2025-10-01',
      search: '',
      forceRefresh: true,
    });
    expect(screen.getByText('Data repair needed')).toHaveAttribute('title', 'Missing active customer record');
    expect(screen.getByRole('button', { name: 'View Second Priority Shop' })).toBeInTheDocument();
  });

  it('keeps a posted-sales data-repair exception view-only in details and call reports', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 1 },
      items: [{
        id: 'orphan-crisjeff', shopName: 'CRISJEFF CALIBRATION SERVICES', province: '—', city: '—',
        contactNumber: '—', assignedTo: 'Unassigned', listCategory: 'priority',
        dataIntegrityException: true, dataIntegrityMessage: 'Missing active customer record',
        latestSalesReportMessage: 'Posted delivery receipt requires customer repair.',
        lastPurchaseDate: 'Sep 12, 2026', lastPurchaseDateRaw: '2026-09-12', purchaseCount: 1,
        totalSales: 10200, currentMonthSales: 10200, averageMonthlySales: 10200,
        averageMonthlySalesMonthCount: 1, recentThreeMonthSales: 10200, previousThreeMonthSales: 0,
        salesTrendPercent: 100, daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'recent' as const,
      }],
    });
    vi.mocked(fetchCustomersForDailyCall).mockResolvedValue([]);

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await userEvent.setup().click(await screen.findByRole('button', { name: 'View details for CRISJEFF CALIBRATION SERVICES' }));
    expect((await screen.findByText('Customer detail popup for CRISJEFF CALIBRATION SERVICES')).closest('[role="dialog"]')).toHaveAttribute('data-view-only', 'true');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Reply to latest Call Report for CRISJEFF CALIBRATION SERVICES' }));
    expect(await screen.findByRole('region', { name: 'Inline Call Report for orphan-crisjeff' })).toHaveAttribute('data-view-only', 'true');
  });

  it('does not change a customer when do-not-contact confirmation is canceled', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'priority-1',
        shopName: 'Priority Buyer Shop',
        province: 'Manila',
        city: 'Manila',
        contactNumber: '0930',
        assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'May 26, 2026',
        lastPurchaseDateRaw: '2026-05-26',
        purchaseCount: 1,
        listCategory: 'priority',
        totalSales: 5000,
        currentMonthSales: 0,
        daysSinceLastPurchase: 20,
        monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.click(await screen.findByRole('button', { name: 'Blacklist or reject Priority Buyer Shop' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Blacklisted/Rejected List' });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/Priority Buyer Shop/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(updateContact).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Move to Blacklisted/Rejected List' })).not.toBeInTheDocument();
    expect(screen.getByText('Priority Buyer Shop')).toBeInTheDocument();
  });

  it('overrides Priority List filtering through Call Report and restores normal filtering when removed', async () => {
    const user = userEvent.setup();
    const priorityRow = {
      id: 'priority-override-1', shopName: 'Priority Override Shop', province: 'Manila', city: 'Manila',
      contactNumber: '0930', assignedTo: 'Joan Jerusalem', customerStatus: 1, debtType: 'Good',
      lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
      priorityTransactionCount: 1, ledgerTransactionCount: 1, listCategory: 'priority' as const,
      totalSales: 5000, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 20,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
    };
    vi.mocked(fetchDailyCallMasterList)
      .mockResolvedValueOnce({ meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 }, pendingDuplicateProspects: [], items: [priorityRow] })
      .mockResolvedValueOnce({ meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 }, pendingDuplicateProspects: [], items: [{ ...priorityRow, isOverridden: true, overrideReason: 'Keep calling during new contract review' }] })
      .mockResolvedValueOnce({ meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 }, pendingDuplicateProspects: [], items: [priorityRow] });

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: 'Blacklist or reject Priority Override Shop' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Blacklisted/Rejected List' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Customer action' }), 'override');
    expect(within(dialog).getByRole('button', { name: 'Move to Recovery List' })).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason for override' }), 'Keep calling during new contract review');
    await user.click(within(dialog).getByRole('button', { name: 'Move to Recovery List' }));

    await waitFor(() => expect(sendSalesReportMessage).toHaveBeenCalledWith(expect.objectContaining({
      contactId: 'priority-override-1',
      body: 'Priority List Override: Enabled\nReason: Keep calling during new contract review',
    })));
    expect(invalidateDailyCallMasterListCache).toHaveBeenCalled();
    expect(await screen.findByRole('status', { name: 'Priority Override Shop override to Recovery List' })).toHaveTextContent('Override');
    await user.click(await screen.findByRole('button', { name: 'Remove Recovery List override for Priority Override Shop' }));

    await waitFor(() => expect(sendSalesReportMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      contactId: 'priority-override-1',
      body: 'Priority List Override: Removed',
    })));
    await user.click(screen.getByRole('button', { name: /^Priority List \(1\)$/ }));
    expect(await screen.findByRole('button', { name: 'Blacklist or reject Priority Override Shop' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Priority Override Shop override to Recovery List' })).not.toBeInTheDocument();
  });

  it('lets the Master User undo an override from the All Customers tab', async () => {
    const user = userEvent.setup();
    const overriddenRow = {
      id: 'all-tab-override-1', shopName: 'All Tab Override Shop', province: 'Manila', city: 'Manila',
      contactNumber: '0931', assignedTo: 'Joan Jerusalem', customerStatus: 1, debtType: 'Good',
      lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
      priorityTransactionCount: 1, ledgerTransactionCount: 1, listCategory: 'priority' as const,
      totalSales: 5000, currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0, daysSinceLastPurchase: 20,
      monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
      isOverridden: true, overrideReason: 'Customer not interested',
    };
    vi.mocked(fetchDailyCallMasterList)
      .mockResolvedValueOnce({ meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 }, pendingDuplicateProspects: [], items: [overriddenRow] })
      .mockResolvedValue({ meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 }, pendingDuplicateProspects: [], items: [{ ...overriddenRow, isOverridden: false, overrideReason: '' }] });

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: /^All Customers \(1\)$/ }));
    await user.click(await screen.findByRole('button', { name: 'Remove Recovery List override for All Tab Override Shop' }));

    await waitFor(() => expect(sendSalesReportMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      contactId: 'all-tab-override-1',
      body: 'Priority List Override: Removed',
    })));
    await waitFor(() => expect(screen.queryByRole('status', { name: 'All Tab Override Shop override to Recovery List' })).not.toBeInTheDocument());
  });

  it('shows the Do Not Call badge and remove action for flagged customers in the master list', async () => {
    window.history.replaceState({}, '', window.location.href);
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      pendingDuplicateProspects: [],
      items: [{
        id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
        doNotContact: true,
        contactNumber: '0930', assignedTo: 'Joan Jerusalem', lastPurchaseDate: 'May 26, 2026',
        lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1, listCategory: 'priority',
        totalSales: 5000, currentMonthSales: 0, averageMonthlySales: 0,
        daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });

    vi.mocked(fetchCustomerIdentifiers).mockResolvedValue(new Map([['priority-1', ['Do Not Call']]]));
    render(<CustomerStarProvider><DailyCallMasterListView currentUser={masterUser} /></CustomerStarProvider>);

    expect(await screen.findByRole('status', { name: 'Do Not Call' })).toHaveTextContent('Do Not Call');
    expect(screen.getAllByRole('status', { name: 'Do Not Call' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Remove Priority Buyer Shop Do Not Call' })).toHaveAttribute('aria-pressed', 'true');
    expect(setDailyCallDoNotContactFlag).not.toHaveBeenCalled();
    expect(updateContact).not.toHaveBeenCalled();
  });

  it('shows the Do Not Call action in the Action column and requires a reason to mark', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      pendingDuplicateProspects: [],
      items: [{
        id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
        doNotContact: false, contactNumber: '0930', assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
        listCategory: 'priority', totalSales: 5000, currentMonthSales: 0, averageMonthlySales: 0,
        daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });
    vi.mocked(setDailyCallDoNotContactFlag).mockResolvedValue(true);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: 'Mark Priority Buyer Shop Do Not Call' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark Priority Buyer Shop as Do Not Call' });
    expect(within(dialog).getByRole('button', { name: 'Mark Do Not Call' })).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText('Reason'), 'Not interested');
    await user.click(within(dialog).getByRole('button', { name: 'Mark Do Not Call' }));

    expect(setDailyCallDoNotContactFlag).toHaveBeenCalledWith('priority-1', true, 'Not interested', 'Not interested');
    // The API shows the reason from the flag; no separate Call Report message (case 132).
    expect(sendSalesReportMessage).not.toHaveBeenCalled();
  });

  it('marks selected customers as Do Not Call in one request with a shared reason', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 2 },
      pendingDuplicateProspects: [],
      items: [
        {
          id: 'priority-1', shopName: 'Priority Buyer Shop', province: 'Manila', city: 'Manila',
          doNotContact: false, contactNumber: '0930', assignedTo: 'Joan Jerusalem',
          lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
          listCategory: 'priority', totalSales: 5000, currentMonthSales: 0, averageMonthlySales: 0,
          daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month',
        },
        {
          id: 'priority-2', shopName: 'Second Buyer Shop', province: 'Manila', city: 'Manila',
          doNotContact: false, contactNumber: '0931', assignedTo: 'Joan Jerusalem',
          lastPurchaseDate: 'May 25, 2026', lastPurchaseDateRaw: '2026-05-25', purchaseCount: 1,
          listCategory: 'priority', totalSales: 4000, currentMonthSales: 0, averageMonthlySales: 0,
          daysSinceLastPurchase: 21, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month',
        },
      ],
    });
    vi.mocked(setDailyCallDoNotContactFlagsBulk).mockResolvedValue(2);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    expect(screen.queryByRole('button', { name: 'Do Not Call' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('checkbox', { name: 'Select all customers in this list' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Do Not Call' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select all customers in this list' }));
    expect(screen.getByText('0 selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Do Not Call' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select Priority Buyer Shop' }));
    await user.click(screen.getByRole('button', { name: 'Do Not Call' }));
    const dialog = await screen.findByRole('dialog', { name: 'Apply Do Not Call to 1 customers' });
    expect(within(dialog).getByRole('button', { name: 'Apply to 1 customers' })).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText('Shared reason'), 'Not interested');
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 1 customers' }));

    expect(setDailyCallDoNotContactFlagsBulk).toHaveBeenCalledTimes(1);
    expect(setDailyCallDoNotContactFlagsBulk).toHaveBeenCalledWith(['priority-1'], 'Not interested', 'Not interested');
  });

  it('overrides selected customers into the Recovery List with a shared reason', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 2 },
      pendingDuplicateProspects: [],
      items: ['priority-1', 'priority-2'].map((id, index) => ({
        id, shopName: `Priority Shop ${index + 1}`, province: 'Manila', city: 'Manila',
        contactNumber: '0930', assignedTo: 'Joan Jerusalem', purchaseCount: 1,
        lastPurchaseDateRaw: '2026-06-01', listCategory: 'priority' as const,
        totalSales: 1000, currentMonthSales: 0, averageMonthlySales: 0,
        daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
      })),
    });
    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('checkbox', { name: 'Select all customers in this list' }));
    await user.click(screen.getByRole('button', { name: 'Override to Recovery List' }));
    const dialog = await screen.findByRole('dialog', { name: 'Override 2 customers to Recovery List' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Shared override reason' }), 'Account review');
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 customers to Recovery List' }));
    expect(sendSalesReportMessage).toHaveBeenCalledTimes(2);
    expect(sendSalesReportMessage).toHaveBeenCalledWith(expect.objectContaining({
      contactId: 'priority-1', body: 'Priority List Override: Enabled\nReason: Account review',
    }));
    expect(sendSalesReportMessage).toHaveBeenCalledWith(expect.objectContaining({
      contactId: 'priority-2', body: 'Priority List Override: Enabled\nReason: Account review',
    }));
  });

  it('keeps failed customers selected when a bulk Recovery List override partially fails', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 2 },
      pendingDuplicateProspects: [],
      items: ['priority-1', 'priority-2'].map((id, index) => ({
        id, shopName: `Priority Shop ${index + 1}`, province: 'Manila', city: 'Manila',
        contactNumber: '0930', assignedTo: 'Joan Jerusalem', purchaseCount: 1,
        lastPurchaseDateRaw: '2026-06-01', listCategory: 'priority' as const,
        totalSales: 1000, currentMonthSales: 0, averageMonthlySales: 0,
        daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
      })),
    });
    vi.mocked(sendSalesReportMessage)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error('Request failed'));
    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('checkbox', { name: 'Select all customers in this list' }));
    await user.click(screen.getByRole('button', { name: 'Override to Recovery List' }));
    const dialog = await screen.findByRole('dialog', { name: 'Override 2 customers to Recovery List' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Shared override reason' }), 'Account review');
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 customers to Recovery List' }));
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.objectContaining({
      type: 'warning',
      title: 'Some overrides could not be saved',
      description: '1 customers were moved; 1 failed and remain selected.',
    })));
    expect(screen.getByRole('dialog', { name: 'Override 1 customers to Recovery List' })).toBeInTheDocument();
  });

  it('clears a selection of individual customers with one action', async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 10 }, (_, index) => ({
      id: `priority-${index + 1}`, shopName: `Priority Shop ${index + 1}`, province: 'Manila', city: 'Manila',
      contactNumber: `093${index}`, assignedTo: 'Joan Jerusalem', purchaseCount: 1,
      lastPurchaseDateRaw: '2026-06-01',
      listCategory: 'priority' as const, totalSales: 1000, currentMonthSales: 0, averageMonthlySales: 0,
      daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
    }));
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: rows.length }, items: rows,
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);
    for (const row of rows) {
      await user.click(await screen.findByRole('checkbox', { name: `Select ${row.shopName}` }));
    }
    expect(screen.getByText('10 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.getByText('0 selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument();
  });

  it('moves selected customers from a regular list to Blacklisted/Rejected', async () => {
    const user = userEvent.setup();
    const rows = ['priority-1', 'priority-2'].map((id, index) => ({
      id, shopName: `Priority Buyer ${index + 1}`, province: 'Manila', city: 'Manila',
      contactNumber: `093${index}`, assignedTo: 'Joan Jerusalem', purchaseCount: 1,
      lastPurchaseDateRaw: '2026-06-01',
      profileType: 'Customer' as const, verification: 'Verified', verifiedInSystem: true,
      listCategory: 'priority' as const, totalSales: 1000, currentMonthSales: 0, averageMonthlySales: 0,
      daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month' as const,
    }));
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: rows.length }, items: rows,
    });
    vi.mocked(updateContact).mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('checkbox', { name: 'Select Priority Buyer 1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Priority Buyer 2' }));
    await user.click(screen.getByRole('button', { name: 'Blacklist / Reject selected' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason for selected customers' }), 'Shop is closed');
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 to Blacklisted/Rejected' }));

    await waitFor(() => expect(updateContact).toHaveBeenCalledTimes(2));
    expect(updateContact).toHaveBeenCalledWith('priority-1', { status: 'Blacklisted', debtType: 'Bad' }, 'master-1');
    expect(updateContact).toHaveBeenCalledWith('priority-2', { status: 'Blacklisted', debtType: 'Bad' }, 'master-1');
  });

  it('allows already marked customers to be selected so the bulk reason can be updated', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      pendingDuplicateProspects: [],
      items: [{
        id: 'priority-1', shopName: 'Already Marked Shop', province: 'Manila', city: 'Manila',
        doNotContact: true, doNotContactReason: 'old reason', contactNumber: '0930', assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
        listCategory: 'priority', totalSales: 5000, currentMonthSales: 0, averageMonthlySales: 0,
        daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });
    vi.mocked(setDailyCallDoNotContactFlagsBulk).mockResolvedValue(1);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    const checkbox = await screen.findByRole('checkbox', { name: 'Select Already Marked Shop' });
    expect(checkbox).toBeEnabled();
    await user.click(checkbox);
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Do Not Call' }));
    const dialog = await screen.findByRole('dialog', { name: 'Apply Do Not Call to 1 customers' });
    await user.selectOptions(within(dialog).getByLabelText('Shared reason'), 'Not interested');
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 1 customers' }));

    expect(setDailyCallDoNotContactFlagsBulk).toHaveBeenCalledWith(['priority-1'], 'Not interested', 'Not interested');
  });

  it('selects visible unverified prospects and applies one preset reason to the batch', async () => {
    const user = userEvent.setup();
    const rows = ['batch-1', 'batch-2'].map((id, index) => ({
      id,
      shopName: `Batch Prospect ${index + 1}`,
      province: '', city: '', contactNumber: '', assignedTo: 'Joan Jerusalem', assignedAgentId: 'master-1',
      profileType: 'Prospect', verification: 'Unverified', purchaseCount: 0, totalSales: 0,
      currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
      daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'no_purchase' as const,
      listCategory: 'no_purchase' as const,
    }));
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: rows.length }, items: rows,
    });
    vi.mocked(updateContact).mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (2)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Batch Prospect 1' }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select all customers in this list' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Blacklist / Reject selected' }));

    const dialog = screen.getByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' });
    const confirm = within(dialog).getByRole('button', { name: 'Move 2 to Blacklisted/Rejected' });
    expect(confirm).toBeDisabled();
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason for selected customers' }), 'Shop is closed');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(updateContact).toHaveBeenCalledTimes(2));
    expect(updateContact).toHaveBeenCalledWith('batch-1', {
      status: 'Blacklisted', debtType: 'Bad', verification: 'Rejected',
    }, 'master-1');
    expect(updateContact).toHaveBeenCalledWith('batch-2', {
      status: 'Blacklisted', debtType: 'Bad', verification: 'Rejected',
    }, 'master-1');
    expect(createCustomerLogForDailyCall).toHaveBeenCalledTimes(2);
    expect(createCustomerLogForDailyCall).toHaveBeenCalledWith(expect.objectContaining({
      contact_id: 'batch-1', status: 'Do Not Contact', note: 'Shop is closed',
    }));
    expect(sendSalesReportMessage).toHaveBeenCalledTimes(2);
    expect(sendSalesReportMessage).toHaveBeenCalledWith(expect.objectContaining({
      contactId: 'batch-1', body: 'Do Not Contact\nReason: Shop is closed', statusNote: true,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mark selected prospects Do Not Contact' })).not.toBeInTheDocument());
    expect(screen.getByText('0 selected')).toBeInTheDocument();
  });

  it('requires a custom reason for Other and leaves failed prospects selected for retry', async () => {
    const user = userEvent.setup();
    const rows = ['failed-batch', 'successful-batch'].map((id, index) => ({
      id,
      shopName: `Retry Prospect ${index + 1}`,
      province: '', city: '', contactNumber: '', assignedTo: 'Joan Jerusalem', assignedAgentId: 'master-1',
      profileType: 'Prospect', verification: 'Unverified', purchaseCount: 0, totalSales: 0,
      currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
      recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
      daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'no_purchase' as const,
      listCategory: 'no_purchase' as const,
    }));
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: rows.length }, items: rows,
    });
    vi.mocked(updateContact)
      .mockRejectedValueOnce(new Error('Temporary update failure'))
      .mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (2)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select all customers in this list' }));
    await user.click(screen.getByRole('button', { name: 'Blacklist / Reject selected' }));
    const dialog = screen.getByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason for selected customers' }), 'Other');
    const confirm = within(dialog).getByRole('button', { name: 'Move 2 to Blacklisted/Rejected' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Other Do Not Contact reason' }), 'Owner requested no calls');
    await user.click(confirm);

    await waitFor(() => expect(updateContact).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText('1 selected')).toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: 'Select Retry Prospect 1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select Retry Prospect 2' })).not.toBeChecked();
    expect(createCustomerLogForDailyCall).toHaveBeenCalledWith(expect.objectContaining({
      contact_id: 'successful-batch', status: 'Do Not Contact', note: 'Owner requested no calls',
    }));
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({
      type: 'warning', title: 'Some customers were not updated',
    }));
  });

  it('submits approval requests for selected prospects the agent cannot directly edit', async () => {
    const user = userEvent.setup();
    const agent: UserProfile = {
      id: 'agent-1', email: 'agent@example.com', role: 'Sales Agent',
      action_permissions: {
        pages: {
          'Daily Call Monitoring Dashboard': { can_edit: true } as any,
        },
      },
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'approval-prospect', shopName: 'Approval Prospect', province: '', city: '', contactNumber: '',
        assignedTo: 'Another Agent', assignedAgentId: 'agent-2', prospectCreatorId: 'agent-2',
        customerStatus: 3, verifiedInSystem: true, dataIntegrityException: true, purchaseCount: 0, totalSales: 0,
        currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
        recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
        daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'no_purchase',
        listCategory: 'no_purchase',
      }],
    });
    vi.mocked(requestCustomerUpdate).mockResolvedValue(undefined as any);

    render(<DailyCallMasterListView currentUser={agent} />);
    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    expect(screen.queryByRole('checkbox', { name: 'Select Approval Prospect' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Select all customers in this list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Blacklist / Reject selected' })).not.toBeInTheDocument();
    expect(updateContact).not.toHaveBeenCalled();
    expect(createCustomerLogForDailyCall).not.toHaveBeenCalled();
    expect(requestCustomerUpdate).not.toHaveBeenCalled();
  });

  it('closes the batch dialog on Escape and clears selection when switching tabs', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'escape-prospect', shopName: 'Escape Prospect', province: '', city: '', contactNumber: '',
        assignedTo: '', profileType: 'Prospect', verification: 'Unverified', purchaseCount: 0, totalSales: 0,
        currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
        recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
        daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'no_purchase',
        listCategory: 'no_purchase',
      }],
      pendingDuplicateProspects: [{
        requestId: 'escape-request', contactId: 'escape-submission', company: 'Excluded Submission', mobile: '', phone: '',
        address: '', submittedAt: '', submittedBy: 1, submittedByName: '', referBy: '', salesPersonId: '',
        duplicateOverrideReason: '', conflictingCustomers: [],
      }],
    });
    render(<DailyCallMasterListView currentUser={masterUser} />);
    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (2)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select all customers in this list' }));
    await user.click(screen.getByRole('button', { name: 'Blacklist / Reject selected' }));
    expect(window.history.state.__jamesDailyCallBatchDoNotContact).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' })).not.toBeInTheDocument());
    window.history.forward();
    expect(await screen.findByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' })).toBeInTheDocument();
    window.history.back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' })).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Duplicate submissions/i }));
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Blacklist / Reject selected' })).not.toBeInTheDocument();
    expect(screen.getByText('Excluded Submission')).toBeInTheDocument();
  });

  it('marks an unverified prospect do-not-contact and records Reject verification after confirmation', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDailyCallMasterList)
      .mockResolvedValueOnce({
        meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
        items: [{
          id: 'unverified-1',
          shopName: 'Fresh Prospect Shop',
          province: 'Batangas',
          city: 'Lipa',
          contactNumber: '0950',
          assignedTo: 'Joan Jerusalem',
          profileType: 'Prospect',
          verification: 'Unverified',
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        }],
      })
      .mockResolvedValueOnce({
        meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
        items: [{
          id: 'unverified-1',
          shopName: 'Fresh Prospect Shop',
          province: 'Batangas',
          city: 'Lipa',
          contactNumber: '0950',
          assignedTo: 'Joan Jerusalem',
          profileType: 'Prospect',
          verification: 'Rejected',
          customerStatus: 4,
          debtType: 'Bad',
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        }],
      });
    vi.mocked(updateContact).mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.click(await screen.findByRole('button', { name: 'Unverified Prospects (1)' }));
    expect(await screen.findByRole('button', { name: 'Verify prospect for Fresh Prospect Shop' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select Fresh Prospect Shop' }));
    await user.click(screen.getByRole('button', { name: 'Blacklist / Reject selected' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move selected customers to Blacklisted/Rejected' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason for selected customers' }), 'Other');
    await user.type(within(dialog).getByRole('textbox', { name: 'Other Do Not Contact reason' }), 'No longer operating');
    await user.click(within(dialog).getByRole('button', { name: 'Move 1 to Blacklisted/Rejected' }));

    expect(updateContact).toHaveBeenCalledWith(
      'unverified-1',
      {
        status: 'Blacklisted',
        debtType: 'Bad',
        verification: 'Rejected',
      },
      'master-1'
    );
    expect(createCustomerLogForDailyCall).toHaveBeenCalledWith({
      contact_id: 'unverified-1',
      entry_type: 'Status',
      topic: 'Status',
      status: 'Do Not Contact',
      note: 'No longer operating',
    });
    expect(sendSalesReportMessage).toHaveBeenCalledWith(expect.objectContaining({
      contactId: 'unverified-1', body: 'Do Not Contact\nReason: No longer operating', statusNote: true,
    }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unverified Prospects (0)' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Blacklisted\/Rejected \(1\)/i })).toBeInTheDocument();
    expect(screen.getByTestId('category-table-unverified')).toBeInTheDocument();
    expect(screen.queryByText('Fresh Prospect Shop')).not.toBeInTheDocument();
  });

  it('marks a buyer do-not-contact without changing verification fields', async () => {
    const user = userEvent.setup();
    const buyer = {
      id: 'priority-1',
      shopName: 'Priority Buyer Shop',
      province: 'Manila',
      city: 'Manila',
      contactNumber: '0930',
      assignedTo: 'Joan Jerusalem',
      verification: 'Verified',
      verifiedBy: 'Master User',
      verifiedInSystem: true,
      lastPurchaseDate: 'May 26, 2026',
      lastPurchaseDateRaw: '2026-05-26',
      purchaseCount: 1,
      listCategory: 'priority',
      totalSales: 5000,
      currentMonthSales: 0,
      daysSinceLastPurchase: 20,
      monthsSinceLastPurchase: 0,
      purchaseAgeGroup: 'two_weeks_to_one_month',
    };
    vi.mocked(fetchDailyCallMasterList)
      .mockResolvedValueOnce({
        meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
        items: [buyer],
        pendingDuplicateProspects: [],
      })
      .mockResolvedValue({
        meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
        items: [{ ...buyer, doNotContact: true, doNotContactReason: 'No longer operating' }],
        pendingDuplicateProspects: [],
      });
    vi.mocked(updateContact).mockResolvedValue(undefined);

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await screen.findByText('Priority Buyer Shop');
    await user.click(screen.getByRole('checkbox', { name: 'Select Priority Buyer Shop' }));
    await user.click(screen.getByRole('button', { name: 'Do Not Call' }));
    const dialog = await screen.findByRole('dialog', { name: 'Apply Do Not Call to 1 customers' });
    await user.selectOptions(within(dialog).getByLabelText('Shared reason'), 'Other reasons');
    await user.type(within(dialog).getByLabelText('Custom reason'), 'No longer operating');
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 1 customers' }));

    expect(setDailyCallDoNotContactFlagsBulk).toHaveBeenCalledWith(['priority-1'], 'No longer operating', 'Other reasons');
    // The API shows the reason from the flag; no separate Call Report message (case 132).
    expect(sendSalesReportMessage).not.toHaveBeenCalled();
    expect(updateContact).not.toHaveBeenCalled();
    expect(createCustomerLogForDailyCall).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Remove Priority Buyer Shop Do Not Call' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('category-table-priority')).toBeInTheDocument();
    expect(screen.getByText('Master User')).toBeInTheDocument();
  });

  it('routes a client with Customer Database edit permission through approval for a buyer status change', async () => {
    const user = userEvent.setup();
    const clientUser: UserProfile = {
      id: 'client-1',
      email: 'client@example.com',
      role: 'Sales Agent',
      action_permissions: {
        pages: {
          'Customer Database': {
            can_view: true,
            can_edit: true,
          },
        },
      },
    };
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'sunny-1', shopName: 'Sunny Dalapo', province: 'Manila', city: 'Manila',
        contactNumber: '0930', assignedTo: 'Joan Jerusalem', verification: 'Verified',
        lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
        listCategory: 'priority', totalSales: 5000, currentMonthSales: 0, daysSinceLastPurchase: 20,
        monthsSinceLastPurchase: 0, purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });
    vi.mocked(requestCustomerUpdate).mockResolvedValue(undefined as any);

    render(<DailyCallMasterListView currentUser={clientUser} />);

    await user.click(await screen.findByRole('button', { name: 'Blacklist or reject Sunny Dalapo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Blacklisted/Rejected List' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Reason for Do Not Contact' }), 'Other');
    await user.type(within(dialog).getByRole('textbox', { name: 'Other Do Not Contact reason' }), 'Client requested no further calls');
    await user.click(within(dialog).getByRole('button', { name: 'Mark Do Not Contact' }));

    await waitFor(() => expect(requestCustomerUpdate).toHaveBeenCalledWith('sunny-1', {
      status: 'Blacklisted', debtType: 'Bad', comment: 'Client requested no further calls',
    }));
    expect(updateContact).not.toHaveBeenCalled();
  });

  it('shows the blocked do-not-contact quick go to category', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'blocked-1',
        shopName: 'Blocked Shop',
        province: 'Manila',
        city: 'Manila',
        contactNumber: '0911',
        assignedTo: 'Unassigned',
        customerStatus: 4,
        debtType: 'Bad',
        lastPurchaseDate: 'May 1, 2026',
        lastPurchaseDateRaw: '2026-05-01',
        purchaseCount: 1,
        currentMonthSales: 0,
        daysSinceLastPurchase: 30,
        monthsSinceLastPurchase: 1,
        purchaseAgeGroup: 'two_weeks_to_one_month' as const,
      }],
    });

    render(<DailyCallMasterListView />);

    expect(await screen.findByRole('button', { name: /Blacklisted\/Rejected \(1\)/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Blacklist or reject Blocked Shop' })).not.toBeInTheDocument();
  });

  it('lets a master user quickly remove a customer from the blacklist', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'blocked-1',
        shopName: 'Blocked Shop',
        province: 'Manila',
        city: 'Manila',
        contactNumber: '0911',
        assignedTo: 'Unassigned',
        profileType: 'Old',
        debtType: 'Bad',
        lastPurchaseDate: 'May 1, 2026',
        lastPurchaseDateRaw: '2026-05-01',
        purchaseCount: 1,
        currentMonthSales: 0,
        daysSinceLastPurchase: 30,
        monthsSinceLastPurchase: 1,
        purchaseAgeGroup: 'two_weeks_to_one_month' as const,
      }],
    } as any);
    vi.mocked(updateContact).mockResolvedValue({} as any);
    const user = userEvent.setup();

    render(<DailyCallMasterListView currentUser={masterUser} />);

    await user.click(await screen.findByRole('button', { name: /Blacklisted\/Rejected \(1\)/i }));
    await user.click(await screen.findByRole('button', { name: 'Remove Blocked Shop from Blacklisted/Rejected' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove from Blacklisted/Rejected?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove blacklist' }));

    await waitFor(() => expect(updateContact).toHaveBeenCalledWith('blocked-1', { debtType: 'Good' }, masterUser.id));
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', title: 'Blacklist removed' }));
  });

  it('does not show master do-not-contact controls when the master view is rendered without a master user', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      items: [{
        id: 'priority-1',
        shopName: 'Priority Buyer Shop',
        province: 'Manila',
        city: 'Manila',
        contactNumber: '0930',
        assignedTo: 'Joan Jerusalem',
        lastPurchaseDate: 'May 26, 2026',
        lastPurchaseDateRaw: '2026-05-26',
        purchaseCount: 1,
        listCategory: 'priority',
        totalSales: 5000,
        currentMonthSales: 0,
        daysSinceLastPurchase: 20,
        monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'two_weeks_to_one_month',
      }],
    });

    render(<DailyCallMasterListView />);

    expect(await screen.findByRole('button', { name: 'Call Priority Buyer Shop' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bulk Do Not Call' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Priority Buyer Shop Do Not Call' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Blacklist or reject Priority Buyer Shop' })).not.toBeInTheDocument();
  });

  it('requires the Master User claim for Do Not Call controls', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 1 },
      pendingDuplicateProspects: [],
      items: [{
        id: 'role-only-master', shopName: 'Role Only Shop', province: '', city: '', doNotContact: false,
        contactNumber: '', assignedTo: '', totalSales: 0, currentMonthSales: 0,
        averageMonthlySales: 0, daysSinceLastPurchase: 20, monthsSinceLastPurchase: 0,
        lastPurchaseDate: 'May 26, 2026', lastPurchaseDateRaw: '2026-05-26', purchaseCount: 1,
        purchaseAgeGroup: 'two_weeks_to_one_month', listCategory: 'priority',
      }],
    });
    render(<DailyCallMasterListView currentUser={{ id: 'role-only', role: 'Master User' } as UserProfile} />);
    await screen.findByText('Role Only Shop');
    expect(screen.queryByRole('button', { name: 'Mark Role Only Shop Do Not Call' })).not.toBeInTheDocument();
  });

  it('does not render the removed customer case and incident-flow footer area', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-06-15', count: 0 },
      items: [],
    });

    render(<DailyCallMasterListView />);
    await waitFor(() => expect(screen.getByTestId('master-list-dashboard')).toBeInTheDocument());

    expect(screen.queryByText(/Customer Case Overview/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Incident Report Flow/i)).not.toBeInTheDocument();
  });

  it('shows category summary metrics without Average Monthly Sales on top', async () => {
    window.history.replaceState({ __jamesDailyCallMasterList: { activeCategoryId: 'blocked' } }, '', window.location.href);
    vi.mocked(fetchDailyCallSalesColorBreakdown).mockResolvedValue({
      month: '2026-09',
      company_total: 0,
      blocked_customers: { total: 3084, existing_client: 1000, verified_prospective: 1000, unverified_prospective: 1084 },
      agents: [],
      unassigned: { id: '', name: 'Unassigned', customer_count: 0, sales: 0, unclassified_sales: 0, colors: {} as never },
    });
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-09', count: 4 },
      items: [
        {
          id: 'priority-1',
          shopName: 'Priority Buyer Shop',
          province: 'Manila',
          city: 'Manila',
          contactNumber: '0930',
          assignedTo: 'Joan Jerusalem',
          lastPurchaseDate: 'Sep 1, 2026',
          lastPurchaseDateRaw: '2026-09-01',
          purchaseCount: 2,
          listCategory: 'priority',
          totalSales: 20000,
          currentMonthSales: 1_140_000,
          averageMonthlySales: 10000,
          averageMonthlySalesMonthCount: 2,
          daysSinceLastPurchase: 8,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'recent',
        },
        {
          id: 'recovery-1',
          shopName: 'Recovery Shop',
          province: 'Davao',
          city: 'Davao City',
          contactNumber: '0920',
          assignedTo: 'Unassigned',
          lastPurchaseDate: 'Sep 1, 2025',
          lastPurchaseDateRaw: '2025-09-01',
          purchaseCount: 4,
          listCategory: 'recovery',
          totalSales: 44000,
          currentMonthSales: 0,
          averageMonthlySales: 11000,
          averageMonthlySalesMonthCount: 4,
          daysSinceLastPurchase: 373,
          monthsSinceLastPurchase: 12,
          purchaseAgeGroup: 'over_one_month',
        },
        {
          id: 'verified-1',
          shopName: 'Verified Prospect Shop',
          province: 'Laguna',
          city: 'Calamba',
          contactNumber: '0940',
          assignedTo: 'Apostol Ella',
          profileType: 'Prospect',
          verification: 'Verified',
          verifiedInSystem: true,
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          averageMonthlySales: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
        {
          id: 'blocked-1',
          shopName: 'Blocked Shop',
          province: 'Cebu',
          city: 'Cebu City',
          contactNumber: '0917',
          assignedTo: 'Unassigned',
          customerStatus: 4,
          debtType: 'Bad',
          lastPurchaseDate: 'Aug 1, 2025',
          lastPurchaseDateRaw: '2025-08-01',
          purchaseCount: 3,
          listCategory: 'recovery',
          totalSales: 30000,
          currentMonthSales: 0,
          averageMonthlySales: 9000,
          averageMonthlySalesMonthCount: 3,
          daysSinceLastPurchase: 400,
          monthsSinceLastPurchase: 13,
          purchaseAgeGroup: 'over_one_month',
        },
      ],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    const summaries = await screen.findByRole('region', { name: 'Customer category summaries' });
    expect(within(summaries).queryByText('Average Monthly Sales')).not.toBeInTheDocument();
    expect(within(summaries).queryByText('Average Monthly Purchase')).not.toBeInTheDocument();

    const priorityCard = within(summaries).getByRole('heading', { name: /Priority List/i }).closest('article') as HTMLElement;
    expect(within(priorityCard).getByText('Current Month Sales')).toBeInTheDocument();
    expect(within(priorityCard).getByText('₱1,140,000')).toBeInTheDocument();
    expect(within(priorityCard).queryByText('₱1.14M')).not.toBeInTheDocument();
    expect(within(priorityCard).getByText('Monthly Sales Potential')).toBeInTheDocument();
    expect(within(priorityCard).queryByText('View only. Contact and sales inquiry actions are disabled.')).not.toBeInTheDocument();

    const recoveryCard = within(summaries).getByRole('heading', { name: /Recovery List/i }).closest('article') as HTMLElement;
    expect(within(recoveryCard).getByText('Current Month Sales')).toBeInTheDocument();
    expect(within(recoveryCard).getByText('Monthly Sales Potential')).toBeInTheDocument();
    expect(within(recoveryCard).queryByText('View only. Contact and sales inquiry actions are disabled.')).not.toBeInTheDocument();

    const verifiedCard = within(summaries).getByRole('heading', { name: /^Verified Prospects/i }).closest('article') as HTMLElement;
    expect(within(verifiedCard).getByText('Monthly Potential Sales')).toBeInTheDocument();
    expect(within(verifiedCard).getByText('Current Month Sales')).toBeInTheDocument();
    expect(within(verifiedCard).queryByText('View only. Contact and sales inquiry actions are disabled.')).not.toBeInTheDocument();

    const blockedCard = within(summaries).getByRole('heading', { name: /Blacklisted\/Rejected/i }).closest('article') as HTMLElement;
    expect(within(blockedCard).getByText('Monthly Potential Sales')).toBeInTheDocument();
    expect(within(blockedCard).getByText('Current Month Sales')).toBeInTheDocument();
    expect(within(blockedCard).queryByText('View only. Contact and sales inquiry actions are disabled.')).not.toBeInTheDocument();
    expect(await within(blockedCard).findByText('Existing')).toBeInTheDocument();
    expect(within(blockedCard).getByText('Verified')).toBeInTheDocument();
    expect(within(blockedCard).getByText('Unverified')).toBeInTheDocument();
    expect(within(blockedCard).getAllByText('1,000', { selector: 'dd' })).toHaveLength(2);
    expect(within(blockedCard).getByText('1,084', { selector: 'dd' })).toBeInTheDocument();
    const existingClientMetric = within(blockedCard).getByText('Existing').parentElement;
    expect(existingClientMetric).toHaveClass('gap-1');
  });

  it('moves Verified Prospects with purchase history out of the verified list into Recovery or Priority', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-12', count: 2 },
      items: [
        {
          id: 'verified-with-history',
          shopName: 'Old Verified Buyer Shop',
          province: 'Cebu',
          city: 'Cebu City',
          contactNumber: '0917',
          assignedTo: 'Apostol Ella',
          profileType: 'Prospective',
          verification: 'Verified',
          customerStatus: 3,
          lastPurchaseDate: 'Aug 10, 2025',
          lastPurchaseDateRaw: '2025-08-10',
          purchaseCount: 8,
          priorityTransactionCount: 0,
          ledgerTransactionCount: 8,
          listCategory: 'no_purchase',
          totalSales: 40000,
          currentMonthSales: 0,
          averageMonthlySales: 5000,
          averageMonthlySalesMonthCount: 3,
          daysSinceLastPurchase: 398,
          monthsSinceLastPurchase: 13,
          purchaseAgeGroup: 'no_purchase',
        },
        {
          id: 'true-verified-prospect',
          shopName: 'True Verified Prospect',
          province: 'Laguna',
          city: 'Calamba',
          contactNumber: '0940',
          assignedTo: 'Apostol Ella',
          profileType: 'Prospect',
          verification: 'Verified',
          verifiedInSystem: true,
          customerStatus: 3,
          lastPurchaseDate: '—',
          lastPurchaseDateRaw: '',
          purchaseCount: 0,
          priorityTransactionCount: 0,
          ledgerTransactionCount: 0,
          listCategory: 'no_purchase',
          totalSales: 0,
          currentMonthSales: 0,
          averageMonthlySales: 0,
          averageMonthlySalesMonthCount: 0,
          daysSinceLastPurchase: 0,
          monthsSinceLastPurchase: 0,
          purchaseAgeGroup: 'no_purchase',
        },
      ],
    });

    render(<DailyCallMasterListView />);

    expect(await screen.findByRole('button', { name: 'Recovery List (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verified Prospects (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Priority List (0)' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Recovery List (1)' }));
    expect(screen.getByText('Old Verified Buyer Shop')).toBeInTheDocument();
  });

  it('moves a verified prospect with a new purchase date into Priority when activity counts lag', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-09', count: 1 },
      items: [{
        id: 'former-prospect-1',
        shopName: 'First Purchase Shop',
        province: 'Laguna',
        city: 'Calamba',
        contactNumber: '0940',
        assignedTo: 'Apostol Ella',
        profileType: 'Prospect',
        verification: 'Verified',
        verifiedInSystem: true,
        customerStatus: 3,
        lastPurchaseDate: 'Sep 5, 2026',
        lastPurchaseDateRaw: '2026-09-05',
        purchaseCount: 1,
        priorityTransactionCount: 0,
        ledgerTransactionCount: 0,
        // A stale no-purchase label/counts must not keep a buyer in Verified.
        listCategory: 'no_purchase',
        totalSales: 5000,
        currentMonthSales: 5000,
        averageMonthlySales: 5000,
        averageMonthlySalesMonthCount: 1,
        daysSinceLastPurchase: 4,
        monthsSinceLastPurchase: 0,
        purchaseAgeGroup: 'recent',
      }],
    });

    render(<DailyCallMasterListView />);

    expect(await screen.findByRole('button', { name: 'Priority List (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verified Prospects (0)' })).toBeInTheDocument();
    expect(screen.getByText('First Purchase Shop')).toBeInTheDocument();
  });

  it('filters already-loaded master rows instantly without refetching on search', async () => {
    const priorityBase = {
      province: 'Manila',
      city: 'Quezon City',
      contactNumber: '0917',
      assignedTo: 'Joan Jerusalem',
      lastPurchaseDate: 'Sep 1, 2026',
      lastPurchaseDateRaw: '2026-09-01',
      purchaseCount: 2,
      totalSales: 1000,
      currentMonthSales: 500,
      averageMonthlySales: 500,
      averageMonthlySalesMonthCount: 2,
      recentThreeMonthSales: 500,
      previousThreeMonthSales: 500,
      salesTrendPercent: 0,
      daysSinceLastPurchase: 10,
      monthsSinceLastPurchase: 0,
      purchaseAgeGroup: 'recent' as const,
      listCategory: 'priority' as const,
    };

    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 2 },
      items: [
        { id: 'shop-alpha', shopName: 'Alpha Auto Parts', ...priorityBase },
        { id: 'shop-beta', shopName: 'Beta Bike Hub', ...priorityBase, contactNumber: '0918' },
      ],
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);

    expect(await screen.findByText('Alpha Auto Parts')).toBeInTheDocument();
    expect(screen.getByText('Beta Bike Hub')).toBeInTheDocument();
    const callsAfterLoad = vi.mocked(fetchDailyCallMasterList).mock.calls.length;

    fireEvent.change(screen.getByPlaceholderText('Search customer, city, contact...'), {
      target: { value: 'Alpha' },
    });

    // Instant client-side filter: matching row stays, non-match leaves, no network round-trip.
    expect(screen.getByText('Alpha Auto Parts')).toBeInTheDocument();
    expect(screen.queryByText('Beta Bike Hub')).not.toBeInTheDocument();
    expect(vi.mocked(fetchDailyCallMasterList).mock.calls.length).toBe(callsAfterLoad);
  });

  it('allows master users to blacklist regular customers as well as unverified prospects', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-09-10', count: 4 },
      items: [
        {
          id: 'unverified-selection', shopName: 'Unverified Shop', profileType: 'Prospect', verification: 'Unverified',
          listCategory: 'no_purchase', purchaseAgeGroup: 'no_purchase', purchaseCount: 0, totalSales: 0,
          currentMonthSales: 0, averageMonthlySales: 0, averageMonthlySalesMonthCount: 0,
          recentThreeMonthSales: 0, previousThreeMonthSales: 0, salesTrendPercent: 0,
          daysSinceLastPurchase: 0, monthsSinceLastPurchase: 0,
        },
        {
          id: 'customer-selection', shopName: 'Regular Customer', profileType: 'Customer', verification: 'Verified',
          listCategory: 'priority', purchaseAgeGroup: 'recent', purchaseCount: 1, totalSales: 100,
          currentMonthSales: 0, averageMonthlySales: 100, averageMonthlySalesMonthCount: 1,
          recentThreeMonthSales: 100, previousThreeMonthSales: 0, salesTrendPercent: 0,
          daysSinceLastPurchase: 10, monthsSinceLastPurchase: 0,
        },
        {
          id: 'blocked-selection', shopName: 'Blocked Customer', profileType: 'Customer', verification: 'Verified',
          customerStatus: 4, debtType: 'Bad', listCategory: 'blocked', purchaseAgeGroup: 'recent', purchaseCount: 1,
          totalSales: 100, currentMonthSales: 0, averageMonthlySales: 100, averageMonthlySalesMonthCount: 1,
          recentThreeMonthSales: 100, previousThreeMonthSales: 0, salesTrendPercent: 0,
          daysSinceLastPurchase: 10, monthsSinceLastPurchase: 0,
        },
        {
          id: 'integrity-selection', shopName: 'Repair Needed Customer', profileType: 'Customer', verification: 'Verified',
          dataIntegrityException: true, listCategory: 'priority', purchaseAgeGroup: 'recent', purchaseCount: 1,
          totalSales: 100, currentMonthSales: 0, averageMonthlySales: 100, averageMonthlySalesMonthCount: 1,
          recentThreeMonthSales: 100, previousThreeMonthSales: 0, salesTrendPercent: 0,
          daysSinceLastPurchase: 10, monthsSinceLastPurchase: 0,
        },
      ] as any,
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /All Customers/i }));

    const prospectCheckbox = screen.getByRole('checkbox', { name: 'Select Unverified Shop' });
    const customerCheckbox = screen.getByRole('checkbox', { name: 'Select Regular Customer' });
    const blockedCheckbox = screen.getByRole('checkbox', { name: 'Select Blocked Customer' });
    const integrityCheckbox = screen.getByRole('checkbox', { name: 'Select Repair Needed Customer' });
    expect(prospectCheckbox).toBeInTheDocument();
    expect(customerCheckbox).toBeInTheDocument();
    expect(blockedCheckbox).toBeDisabled();
    expect(integrityCheckbox).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Select all customers in this list' })).toHaveAccessibleName('Select all customers in this list');
    expect(screen.getByText('Select all in list (2)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Do Not Call' })).not.toBeInTheDocument();

    await user.click(prospectCheckbox);
    expect(screen.getByRole('button', { name: 'Blacklist / Reject selected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Do Not Call' })).toBeInTheDocument();

    await user.click(customerCheckbox);
    expect(screen.getByRole('button', { name: 'Blacklist / Reject selected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Do Not Call' })).toBeInTheDocument();
  });

  it('shows VIP customers in the summary modal and contains keyboard focus', async () => {
    vi.mocked(fetchDailyCallMasterList).mockResolvedValue({
      meta: { fromDate: '2025-10-01', toDate: '2026-10-31', count: 2 },
      items: [
        {
          id: 'vip-silver', shopName: 'Silver Customer', profileType: 'Customer', priorityTransactionCount: 1,
          purchaseCount: 1, currentMonthSales: 15000, lastMonthSales: 31800, totalSales: 15000, averageMonthlySales: 15000,
          averageMonthlySalesMonthCount: 1, recentThreeMonthSales: 15000, previousThreeMonthSales: 0,
          salesTrendPercent: 0, daysSinceLastPurchase: 1, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent',
        },
        {
          id: 'vip-gold', shopName: 'Gold Customer', profileType: 'Customer', priorityTransactionCount: 1,
          purchaseCount: 1, currentMonthSales: 31800, lastMonthSales: 0, totalSales: 35000, averageMonthlySales: 35000,
          averageMonthlySalesMonthCount: 1, recentThreeMonthSales: 35000, previousThreeMonthSales: 0,
          salesTrendPercent: 0, daysSinceLastPurchase: 1, monthsSinceLastPurchase: 0, purchaseAgeGroup: 'recent',
        },
      ] as any,
    });

    render(<DailyCallMasterListView currentUser={masterUser} />);
    const user = userEvent.setup();
    const trigger = await screen.findByRole('button', { name: 'Show 1 VIP Silver customers in Priority List' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'VIP Silver customers' });
    expect(within(dialog).getByText('Silver Customer')).toBeInTheDocument();
    expect(within(dialog).queryByText('Gold Customer')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/current month sales/)).toBeInTheDocument();
    expect(within(dialog).getByText('₱15,000')).toBeInTheDocument();

    const closeButton = within(dialog).getByRole('button', { name: 'Close VIP customer list' });
    expect(document.activeElement).toBe(closeButton);
    await user.tab();
    expect(document.activeElement).toBe(closeButton);

    expect(window.history.state.__jamesDailyCallVipSummary).toBe(true);
    await act(async () => { window.history.back(); });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'VIP Silver customers' })).not.toBeInTheDocument());
    await act(async () => { window.history.forward(); });
    expect(await screen.findByRole('dialog', { name: 'VIP Silver customers' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'VIP Silver customers' })).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);
  });
});
