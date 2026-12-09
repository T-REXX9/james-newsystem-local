import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OwnerDailyCallMonitoringUnifiedView from '../OwnerDailyCallMonitoringUnifiedView';

const getSalesReportDataMock = vi.fn();
const fetchDailyCallMasterListMock = vi.fn().mockResolvedValue({ items: [] });
const fetchDailyCallSalesColorBreakdownMock = vi.fn().mockResolvedValue({
  month: '2026-10', company_total: 0, agents: [],
  unassigned: { id: '', name: 'Unassigned', customer_count: 0, sales: 0, unclassified_sales: 0, colors: {
    green: { customer_count: 0, sales: 0 }, yellow: { customer_count: 0, sales: 0 },
    purple: { customer_count: 0, sales: 0 }, white: { customer_count: 0, sales: 0 }, red: { customer_count: 0, sales: 0 },
  } },
});
const fetchDailyCallMonthlyTargetMock = vi.fn().mockResolvedValue(3000000);
const saveDailyCallMonthlyTargetMock = vi.fn();

vi.mock('../DailyCallMasterListView', () => ({
  default: () => <div data-testid="master-list-view">Master List View</div>,
}));

vi.mock('../ApprovalRequestsView', () => ({
  default: () => <div data-testid="customer-approvals-view">Customer Approval Requests</div>,
}));

vi.mock('../DailyCallScriptView', () => ({
  default: ({ canEdit }: { canEdit: boolean }) => <div data-testid="call-script-view">Call Script View {canEdit ? 'editable' : 'read-only'}</div>,
}));

vi.mock('../DailyCallQaTrainingView', () => ({
  default: ({ canEdit }: { canEdit: boolean }) => <div data-testid="qa-training-view">Q&A Training View {canEdit ? 'editable' : 'read-only'}</div>,
}));

vi.mock('../DailyCallQaProgressView', () => ({
  default: () => <div data-testid="qa-progress-view">Q&A Progress View</div>,
}));

vi.mock('../../services/dailyCallMonitoringService', () => ({
  fetchDailyCallMasterList: (...args: unknown[]) => fetchDailyCallMasterListMock(...args),
  fetchDailyCallSalesColorBreakdown: (...args: unknown[]) => fetchDailyCallSalesColorBreakdownMock(...args),
}));

vi.mock('../../services/salesReportService', () => ({
  getSalesReportData: (...args: unknown[]) => getSalesReportDataMock(...args),
}));

vi.mock('../../services/dailyCallTargetService', () => ({
  fetchDailyCallMonthlyTarget: (...args: unknown[]) => fetchDailyCallMonthlyTargetMock(...args),
  saveDailyCallMonthlyTarget: (...args: unknown[]) => saveDailyCallMonthlyTargetMock(...args),
}));

describe('OwnerDailyCallMonitoringUnifiedView', () => {
  afterEach(() => {
    cleanup();
    getSalesReportDataMock.mockReset();
    fetchDailyCallMasterListMock.mockClear();
    fetchDailyCallSalesColorBreakdownMock.mockClear();
    fetchDailyCallMonthlyTargetMock.mockReset().mockResolvedValue(3000000);
    saveDailyCallMonthlyTargetMock.mockReset();
  });

  it('renders the Daily Call Monitoring master list by default', () => {
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 0 } } });
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={null} />);

    expect(screen.getByTestId('master-list-view')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit my quota/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/my quota:/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Team sales by Daily Call status')).not.toBeInTheDocument();
    expect(fetchDailyCallSalesColorBreakdownMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /purchase follow-up/i })).not.toBeInTheDocument();
  });

  it('shows the same master list to sales agents with company reporting restricted', () => {
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '2', email: 'agent@example.com', role: 'Sales Agent' }} />);

    expect(screen.getByTestId('master-list-view')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Customer Approvals' })).not.toBeInTheDocument();
    expect(screen.queryByText('Quick Summary (MTD)')).not.toBeInTheDocument();
    expect(getSalesReportDataMock).not.toHaveBeenCalled();
    expect(fetchDailyCallMonthlyTargetMock).not.toHaveBeenCalled();
  });

  it('lets a Master User open the customer approval queue from Daily Call Monitoring', async () => {
    const user = userEvent.setup();
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 0 } } });
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '1', role: 'Owner', user_type: '1' } as any} />);

    await user.click(screen.getByRole('button', { name: 'Customer Approvals' }));

    expect(await screen.findByTestId('customer-approvals-view')).toBeInTheDocument();
    expect(screen.queryByTestId('master-list-view')).not.toBeInTheDocument();
  });

  it('hides the Call Script tab from staff accounts', () => {
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '2', email: 'agent@example.com', role: 'Sales Agent', user_type: '2' } as any} />);

    expect(screen.queryByRole('button', { name: 'Call Script' })).not.toBeInTheDocument();
    expect(screen.getByTestId('master-list-view')).toBeInTheDocument();
  });

  it('keeps staff on the Master List when history points at the Call Script tab', () => {
    window.history.replaceState({ __jamesDailyCallWorkspace: 'scripts', __jamesDailyCallWorkspaceDepth: 1 }, '', window.location.href);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '2', email: 'agent@example.com', role: 'Sales Agent', user_type: '2' } as any} />);

    expect(screen.getByTestId('master-list-view')).toBeInTheDocument();
    expect(screen.queryByTestId('call-script-view')).not.toBeInTheDocument();
    window.history.replaceState(null, '', window.location.href);
  });

  it('returns from Call Script to the Master List after visiting Customer Approvals', async () => {
    const user = userEvent.setup();
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 0 } } });
    window.history.replaceState(null, '', window.location.href);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '1', role: 'Owner', user_type: '1' } as any} />);

    await user.click(screen.getByRole('button', { name: 'Customer Approvals' }));
    await user.click(screen.getByRole('button', { name: 'Call Script' }));
    expect(await screen.findByTestId('call-script-view')).toHaveTextContent('editable');

    window.history.back();
    expect(await screen.findByTestId('customer-approvals-view')).toBeInTheDocument();
    window.history.forward();
    expect(await screen.findByTestId('call-script-view')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Master List' }));
    expect(await screen.findByTestId('master-list-view')).toBeInTheDocument();
    expect(window.history.state?.__jamesDailyCallWorkspace).toBeUndefined();
  });

  it('lets staff open Q&A Training read-only but not Training Progress', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', window.location.href);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '2', email: 'agent@example.com', role: 'Sales Agent', user_type: '2' } as any} />);

    expect(screen.queryByRole('button', { name: 'Training Progress' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Q&A Training' }));
    expect(await screen.findByTestId('qa-training-view')).toHaveTextContent('read-only');

    window.history.back();
    expect(await screen.findByTestId('master-list-view')).toBeInTheDocument();
    window.history.replaceState(null, '', window.location.href);
  });

  it('keeps staff on the Master List when history points at Training Progress', () => {
    window.history.replaceState({ __jamesDailyCallWorkspace: 'training-progress', __jamesDailyCallWorkspaceDepth: 1 }, '', window.location.href);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '2', email: 'agent@example.com', role: 'Sales Agent', user_type: '2' } as any} />);

    expect(screen.getByTestId('master-list-view')).toBeInTheDocument();
    expect(screen.queryByTestId('qa-progress-view')).not.toBeInTheDocument();
    window.history.replaceState(null, '', window.location.href);
  });

  it('lets a Master User edit Q&A Training and move to Training Progress with Back/Forward', async () => {
    const user = userEvent.setup();
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 0 } } });
    window.history.replaceState(null, '', window.location.href);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '1', role: 'Owner', user_type: '1' } as any} />);

    await user.click(screen.getByRole('button', { name: 'Q&A Training' }));
    expect(await screen.findByTestId('qa-training-view')).toHaveTextContent('editable');
    await user.click(screen.getByRole('button', { name: 'Training Progress' }));
    expect(await screen.findByTestId('qa-progress-view')).toBeInTheDocument();

    window.history.back();
    expect(await screen.findByTestId('qa-training-view')).toBeInTheDocument();
    window.history.forward();
    expect(await screen.findByTestId('qa-progress-view')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Master List' }));
    expect(await screen.findByTestId('master-list-view')).toBeInTheDocument();
    expect(window.history.state?.__jamesDailyCallWorkspace).toBeUndefined();
  });

  it('does not render the removed owner workspace toolbar', () => {
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 0 } } });
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={null} />);

    expect(screen.queryByRole('navigation', { name: /owner dashboard views/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: /daily call monitoring views/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Owner workspace')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /operations dashboard/i })).not.toBeInTheDocument();
  });

  it('uses the Sales Report monthly total instead of master-list sales totals', async () => {
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 45678 } } });

    render(<OwnerDailyCallMonitoringUnifiedView currentUser={null} />);

    expect(await screen.findByText('₱45,678')).toBeInTheDocument();
    expect(getSalesReportDataMock).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'all' }));
    expect(fetchDailyCallMasterListMock).toHaveBeenCalledWith({ fromDate: '2025-10-01' });
  });

  it('lets a Master User save the monthly target and applies it to every target metric', async () => {
    const user = userEvent.setup();
    getSalesReportDataMock.mockResolvedValue({ summary: { grandTotal: { total: 45678 } } });
    fetchDailyCallMasterListMock.mockResolvedValue({ items: [] });
    saveDailyCallMonthlyTargetMock.mockResolvedValue(2500000);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '1', role: 'Owner', user_type: '1' } as any} />);

    await user.click(await screen.findByRole('button', { name: 'Edit monthly target' }));
    await user.clear(screen.getByRole('spinbutton', { name: 'Monthly target (PHP)' }));
    await user.type(screen.getByRole('spinbutton', { name: 'Monthly target (PHP)' }), '2500000');
    await user.click(screen.getByRole('button', { name: 'Save target' }));

    expect(saveDailyCallMonthlyTargetMock).toHaveBeenCalledWith(2500000);
    expect(await screen.findByText('Monthly target saved.')).toBeInTheDocument();
    expect(screen.getByText('₱2,500,000')).toBeInTheDocument();
    expect(screen.getByText('₱2,454,322')).toBeInTheDocument();
    expect(screen.getByText('0.00%')).toBeInTheDocument();

    cleanup();
    fetchDailyCallMonthlyTargetMock.mockResolvedValue(2500000);
    render(<OwnerDailyCallMonitoringUnifiedView currentUser={{ id: '1', role: 'Owner', user_type: '1' } as any} />);
    expect(await screen.findByText('₱2,500,000')).toBeInTheDocument();
    expect(screen.getByText('₱2,454,322')).toBeInTheDocument();
  });

  it('opens the month sales breakdown with ranked agents, customers, and products', async () => {
    const user = userEvent.setup();
    getSalesReportDataMock.mockResolvedValue({
      transactions: [
        { customerId: 'cust-1', customer: 'Top Customer', drAmount: 800, invoiceAmount: 200 },
        { customerId: 'cust-2', customer: 'Second Customer', drAmount: 500, invoiceAmount: 0 },
      ],
      summary: {
        grandTotal: { soAmount: 0, drAmount: 1300, invoiceAmount: 200, total: 1500 },
        salespersonTotals: [
          { salesperson: 'Leading Agent', categories: [], total: 1200 },
          { salesperson: 'Second Agent', categories: [], total: 300 },
        ],
        productTotals: [
          { product: 'Leading Product', itemCode: 'P-1', partNo: 'PART-1', brand: 'Brand A', total: 900 },
          { product: 'Second Product', itemCode: 'P-2', partNo: 'PART-2', brand: 'Brand B', total: 600 },
        ],
      },
    });

    render(<OwnerDailyCallMonitoringUnifiedView currentUser={null} />);
    const salesCard = await screen.findByRole('button', { name: /open current month sales breakdown/i });
    await user.click(salesCard);

    const dialog = screen.getByRole('dialog', { name: 'Current Month Sales Breakdown' });
    expect(dialog).toHaveTextContent('₱1,500');
    expect(dialog).toHaveTextContent('Leading Agent');
    expect(dialog).toHaveTextContent('Top Customer');
    expect(dialog).toHaveTextContent('Leading Product');
    expect(await screen.findByText('Team sales by Daily Call status')).toBeInTheDocument();
    expect(fetchDailyCallSalesColorBreakdownMock).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Team sales by Daily Call status')).not.toBeInTheDocument();
    expect(salesCard).toHaveFocus();
  });

  it('keeps keyboard focus within the sales breakdown dialog and exposes its retry control', async () => {
    const user = userEvent.setup();
    getSalesReportDataMock.mockResolvedValue({
      summary: { grandTotal: { total: 0 }, salespersonTotals: [], productTotals: [] },
      transactions: [],
    });
    fetchDailyCallSalesColorBreakdownMock.mockRejectedValueOnce(new Error('Request failed'));

    render(<OwnerDailyCallMonitoringUnifiedView currentUser={null} />);
    await user.click(await screen.findByRole('button', { name: /open current month sales breakdown/i }));
    const closeButton = await screen.findByRole('button', { name: /close sales breakdown/i });
    const retryButton = await screen.findByRole('button', { name: /retry/i });

    closeButton.focus();
    await user.tab();
    expect(retryButton).toHaveFocus();
    await user.tab();
    expect(closeButton).toHaveFocus();
    await user.keyboard('{Escape}');
  });
});
