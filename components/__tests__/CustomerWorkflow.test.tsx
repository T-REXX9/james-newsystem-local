import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ApprovalRequestsView from '../ApprovalRequestsView';
import { fetchContactById, fetchContacts, mapApiCustomerToContact } from '../../services/customerDatabaseLocalApiService';
import CustomerHistoryTab from '../CustomerHistoryTab';
import CustomerRequestsTab from '../CustomerRequestsTab';
import { fetchAllCustomerRequests, fetchDuplicateProspectMatches, fetchCustomerInquiries, fetchCustomerReturns, fetchCustomerRequests, reviewCustomerRequest, CustomerRequest } from '../../services/customerWorkflowLocalApiService';
import { fetchCustomersForDailyCall } from '../../services/dailyCallMonitoringService';
import { CustomerStatus, type UserProfile } from '../../types';
import { WORKFLOW_NAVIGATE_EVENT } from '../../utils/workflowNavigate';
vi.mock('../../services/customerWorkflowLocalApiService', () => ({ fetchAllCustomerRequests: vi.fn(), fetchCustomerInquiries: vi.fn(), fetchCustomerReturns: vi.fn(), fetchCustomerRequests: vi.fn(), reviewCustomerRequest: vi.fn(), fetchDuplicateProspectMatches: vi.fn() }));
vi.mock('../../services/customerDatabaseLocalApiService', () => ({ fetchContacts: vi.fn(), fetchSalesAgents: vi.fn(), fetchContactById: vi.fn(), mapApiCustomerToContact: vi.fn() }));
vi.mock('../../services/dailyCallMonitoringService', () => ({ fetchCustomersForDailyCall: vi.fn() }));
vi.mock('../DailyCallCustomerDetailModal', () => ({
  default: ({ isOpen, footerActions }: { isOpen: boolean; footerActions?: React.ReactNode }) => isOpen ? <div role="dialog">{footerActions}</div> : null,
}));
const pending: CustomerRequest = { id: 'r1', contact_id: 'c1', kind: 'customer_update', payload: { company: 'New company' }, status: 'pending', submitted_by_name: 'Agent', submitted_at: '2026-08-29', reviewed_at: null, review_note: '' };
const owner = { id: '1', role: 'Company Owner' } as UserProfile;
beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);
describe('customer workflow screens', () => {
  it.each(['profile', 'centralized'])('prevents concurrent %s reviews and reloads server state after a conflict', async (view) => {
    const fetchRequests = view === 'profile' ? vi.mocked(fetchCustomerRequests) : vi.mocked(fetchAllCustomerRequests);
    fetchRequests.mockResolvedValueOnce([pending]).mockResolvedValueOnce([{ ...pending, status: 'approved' }]);
    vi.mocked(fetchContacts).mockResolvedValue([]);
    vi.mocked(fetchCustomersForDailyCall).mockResolvedValue([{
      id: 'c1', shopName: 'New company', source: 'Manual', assignedTo: 'Agent', assignedAgentId: 'agent-1',
      assignedDate: '', clientSince: '', province: '', city: '', contactNumber: '', contactPersonName: '',
      codeDate: '', ishinomotoDealerSince: '', ishinomotoSignageSince: '', preferredBrand: '', quota: 0,
      modeOfPayment: '', courier: '', status: CustomerStatus.ACTIVE, statusDate: '', outstandingBalance: 0,
      averageMonthlyOrder: 0, monthlyOrder: 0, lastMonthOrder: 0, weeklyRangeTotals: [], dailyActivity: [],
    }]);
    let fail!: (reason: Error) => void;
    vi.mocked(reviewCustomerRequest).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    render(view === 'profile' ? <CustomerRequestsTab contactId="c1" currentUser={owner} /> : <ApprovalRequestsView currentUser={owner} />);
    const detailsButton = view === 'profile'
      ? await screen.findByRole('button', { name: 'Details' })
      : await screen.findByRole('button', { name: /Review request for/ });
    fireEvent.click(detailsButton);
    const scope = view === 'profile' ? screen : within(await screen.findByRole('dialog'));
    const approve = await scope.findByRole('button', { name: 'Approve' });
    fireEvent.click(approve);
    fireEvent.click(approve);
    fireEvent.click(screen.getAllByRole('button', { name: 'Reject' })[0]);
    expect(reviewCustomerRequest).toHaveBeenCalledTimes(1);
    expect(approve).toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'Reject' }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    fail(new Error('Request is already reviewed'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument());
    expect(fetchRequests).toHaveBeenCalledTimes(2);
  });
  it('opens a customer update review showing current and requested values with the reason', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAllCustomerRequests).mockResolvedValue([
      { ...pending, payload: { credit_limit: 50000, notes: 'Customer asked for higher limit' } },
    ]);
    vi.mocked(fetchContacts).mockResolvedValue([{ id: 'c1', company: 'Acme', creditLimit: 10000, contactPersons: [] } as never]);
    vi.mocked(fetchCustomersForDailyCall).mockResolvedValue([]);
    render(<ApprovalRequestsView currentUser={owner} />);
    expect(await screen.findByText('Changes: Credit limit')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review request for Acme' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('What will change')).toBeInTheDocument();
    expect(within(dialog).getAllByText('10,000').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText('50,000')).toBeInTheDocument();
    expect(within(dialog).getByText('Customer asked for higher limit')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeEnabled();
  });
  it('shows which existing customer a duplicate prospect matches and the match percentage', async () => {
    const user = userEvent.setup();
    const duplicate: CustomerRequest = { ...pending, id: 'r2', contact_id: 'pending-prospect-r2', kind: 'duplicate_prospect', payload: { company: 'Gideon Calibration Services', mobile: '0917 123 4567', address: 'Cebu City', duplicate_override_reason: 'Different branch', status: 3 } };
    vi.mocked(fetchAllCustomerRequests).mockResolvedValue([duplicate]);
    vi.mocked(fetchContacts).mockResolvedValue([]);
    const person = (company: string, mobile: string, address: string) => ({ id: company, company, mobile, phone: '', address, city: '', province: '', tin: '', contactPersons: [] }) as never;
    vi.mocked(mapApiCustomerToContact).mockReturnValue(person('Gideon Calibration Services', '0917 123 4567', 'Cebu City'));
    vi.mocked(fetchDuplicateProspectMatches).mockResolvedValue([{ sessionId: 's1', company: 'GIDEON CALIBRATION SERVICES', matchedFields: ['company_exact', 'phone'] }]);
    vi.mocked(fetchContactById).mockResolvedValue(person('GIDEON CALIBRATION SERVICES', '+63 917 123 4567', 'Cebu City'));
    render(<ApprovalRequestsView currentUser={owner} />);
    expect(await screen.findByText('Different branch')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review request for Gideon Calibration Services' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('100%')).toBeInTheDocument();
    expect(within(dialog).getByText('Very likely the same customer')).toBeInTheDocument();
    expect(within(dialog).getByText('Customer B · GIDEON CALIBRATION SERVICES')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(fetchDuplicateProspectMatches).toHaveBeenCalledWith('r2');
  });
  it('distinguishes a failed history request from an empty database and supports retry', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchCustomerReturns).mockRejectedValueOnce(new Error('Database unavailable')).mockResolvedValueOnce([]);
    render(<CustomerHistoryTab contactId="c1" kind="returns" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable');
    expect(screen.queryByText('No sales returns for this customer.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('No sales returns for this customer.')).toBeInTheDocument();
  });
  it('does not show a stale response after switching customers', async () => {
    let resolveFirst!: (value: []) => void;
    vi.mocked(fetchCustomerInquiries).mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; })).mockResolvedValueOnce([{ id: 'i2', number: 'NEW', date: '', status: 'Pending', amount: 5, notes: '' }]);
    const view = render(<CustomerHistoryTab contactId="c1" kind="inquiries" />);
    view.rerender(<CustomerHistoryTab contactId="c2" kind="inquiries" />);
    expect(await screen.findByText('NEW')).toBeInTheDocument();
    resolveFirst([]);
    await waitFor(() => expect(screen.getByText('NEW')).toBeInTheDocument());
  });
  it('opens the exact sales inquiry when its displayed inquiry number is clicked', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    window.addEventListener(WORKFLOW_NAVIGATE_EVENT, onNavigate);
    vi.mocked(fetchCustomerInquiries).mockResolvedValueOnce([{
      id: 'inquiry-ref-123', number: 'INQ26-0042', date: '2026-09-11', status: 'Pending', amount: 500, notes: '',
    }]);

    render(<CustomerHistoryTab contactId="c1" kind="inquiries" />);
    const inquiryLink = await screen.findByRole('link', { name: 'Open sales inquiry INQ26-0042' });
    expect(inquiryLink).toHaveAttribute('href', '#/sales-transaction-sales-inquiry?inquiryId=inquiry-ref-123');

    await user.click(inquiryLink);

    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({
      detail: { tab: 'sales-transaction-sales-inquiry', payload: { inquiryId: 'inquiry-ref-123' }, mode: 'push' },
    }));
    window.removeEventListener(WORKFLOW_NAVIGATE_EVENT, onNavigate);
  });
  it('lets an owner approve a persisted request and reloads the recorded result', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchCustomerRequests).mockResolvedValueOnce([pending]).mockResolvedValueOnce([{ ...pending, status: 'approved' }]);
    vi.mocked(reviewCustomerRequest).mockResolvedValue({ id: 'r1', status: 'approved' });
    render(<CustomerRequestsTab contactId="c1" currentUser={owner} />);
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(reviewCustomerRequest).toHaveBeenCalledWith('c1', 'r1', 'approved', '');
    expect(await screen.findByText('Approved', { selector: 'span' })).toBeInTheDocument();
  });
  it('keeps a request pending when the server rejects approval', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchCustomerRequests).mockResolvedValue([pending]);
    vi.mocked(reviewCustomerRequest).mockRejectedValue(new Error('Customer details changed'));
    render(<CustomerRequestsTab contactId="c1" currentUser={owner} />);
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Customer details changed');
    expect(screen.getByText('Pending Review')).toBeInTheDocument();
  });
  it('lets agents see their request status without approval controls', async () => {
    vi.mocked(fetchCustomerRequests).mockResolvedValue([pending]);
    render(<CustomerRequestsTab contactId="c1" currentUser={{ ...owner, role: 'Sales Agent' }} />);
    expect(await screen.findByText('Pending Review')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});
