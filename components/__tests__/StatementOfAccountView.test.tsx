import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StatementOfAccountView from '../StatementOfAccountView';

const getCustomersMock = vi.fn();
const getStatementMock = vi.fn();
const getYearlyStatementMock = vi.fn();
const getYearlySummaryMock = vi.fn();
const getYearDetailMock = vi.fn();
const exportJpegMock = vi.fn();

vi.mock('../../utils/exportPrintSheetJpeg', () => ({
  exportPrintSheetAsJpeg: (...args: unknown[]) => exportJpegMock(...args),
}));

vi.mock('../../services/statementOfAccountService', () => ({
  statementOfAccountService: {
    getCustomers: (...args: unknown[]) => getCustomersMock(...args),
    getStatement: (...args: unknown[]) => getStatementMock(...args),
    getYearlyStatement: (...args: unknown[]) => getYearlyStatementMock(...args),
    getYearlySummary: (...args: unknown[]) => getYearlySummaryMock(...args),
    getYearDetail: (...args: unknown[]) => getYearDetailMock(...args),
  },
}));

describe('StatementOfAccountView', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
    getCustomersMock.mockResolvedValue([
      { sessionId: 'customer-1', customerCode: 'C-001', company: 'Alpha Motors' },
    ]);
    getStatementMock.mockResolvedValue({
      customer: { session_id: 'customer-1', customer_code: 'C-001', company: 'Alpha Motors', terms: '', credit_limit: 0 },
      report_type: 'detailed',
      date_type: 'all',
      date_from: null,
      date_to: null,
      rows: [{ id: 7, terms: '30 Days', date: '2026-10-06', datetime: '', created_at: '2026-10-06 13:05:09', reference: 'INV-7', amount: 125, amount_paid: 25, balance: 100, remarks: '' }],
      summary_rows: [],
      totals: { amount: 125, amount_paid: 25, balance: 100, row_count: 1 },
    });
    getYearlyStatementMock.mockResolvedValue({
      customer: { session_id: 'customer-1', customer_code: 'C-001', company: 'Alpha Motors' },
      year: 2026,
      period_from: '2026-01-01',
      period_to: '2026-12-17',
      statement_date: '2026-12-17',
      rows: [
        { id: 1, date: '2026-01-24', posted_date: '2026-01-24', description: 'Order', reference: 'N-D36921', charge: 1000, credit: 0, balance: 1500 },
        { id: 2, date: '2026-03-15', posted_date: '2026-02-18', description: 'Payment - posted 18 Feb', reference: '0537 / SBA 10162425', charge: 0, credit: 400, balance: 1100 },
      ],
      totals: { previous_balance: 500, charges: 1000, payments: 400, discounts: 0, other_credits: 0, credits: 400, year_balance: 600, outstanding: 1100, row_count: 2 },
    });
  });

  it('requires an explicit customer selection before allowing a report', async () => {
    render(<StatementOfAccountView />);

    expect(screen.queryByPlaceholderText(/leave it blank to show all customers/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /search customer/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate report/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));

    expect(screen.getByRole('button', { name: 'Alpha Motors' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate report/i })).toBeEnabled();
  });

  it('does not replace the selected customer when new search results arrive', async () => {
    render(<StatementOfAccountView />);

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));

    getCustomersMock.mockImplementation((query = '') => Promise.resolve(
      String(query).toLowerCase() === 'beta'
        ? [{ sessionId: 'customer-2', customerCode: 'C-002', company: 'Beta Motors' }]
        : [{ sessionId: 'customer-1', customerCode: 'C-001', company: 'Alpha Motors' }],
    ));

    fireEvent.click(screen.getAllByRole('button', { name: 'Alpha Motors' })[0]);
    fireEvent.change(screen.getByPlaceholderText('Search customer...'), { target: { value: 'beta' } });

    expect(await screen.findByRole('button', { name: 'Beta Motors' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alpha Motors' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate report/i })).toBeEnabled();
  });

  it('shows the yearly statement in the owner format with check details', async () => {
    render(<StatementOfAccountView />);

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(await screen.findByRole('heading', { name: /Alpha Motors 2026 Statement of Account/i })).toBeInTheDocument();
    expect(getYearlyStatementMock).toHaveBeenCalledWith({ customerId: 'customer-1', year: new Date().getFullYear() });
    expect(screen.getByText('15 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('Payment - posted 18 Feb')).toBeInTheDocument();
    expect(screen.getByText('0537 / SBA 10162425')).toBeInTheDocument();
    expect(screen.getByText('1 January 2026 - 17 December 2026')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Running balance' })).toBeInTheDocument();
  });

  it('exports the yearly statement as a JPEG', async () => {
    exportJpegMock.mockResolvedValue(undefined);
    render(<StatementOfAccountView />);

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Export JPEG' }));

    await waitFor(() => expect(exportJpegMock).toHaveBeenCalledTimes(1));
    const [{ element, filename }] = exportJpegMock.mock.calls[0];
    expect(filename).toBe('Alpha-Motors-2026-Statement-of-Account');
    expect(element).toHaveTextContent('Alpha Motors 2026 Statement of Account');
  });

  it('shows sales, payments and outstanding per year', async () => {
    getYearlySummaryMock.mockResolvedValue({
      customer: { session_id: 'customer-1', customer_code: 'C-001', company: 'Alpha Motors' },
      statement_date: '2026-12-18',
      rows: [
        { year: 2025, previous_balance: 0, charges: 1000, payments: 700, discounts: 0, other_credits: 0, year_balance: 300, outstanding: 300 },
        { year: 2026, previous_balance: 300, charges: 2000, payments: 1800, discounts: 100, other_credits: 0, year_balance: 100, outstanding: 400 },
      ],
      totals: { charges: 3000, payments: 2500, discounts: 100, other_credits: 0, outstanding: 400, row_count: 2 },
    });
    render(<StatementOfAccountView />);

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Per year' }));
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(await screen.findByRole('heading', { name: /Alpha Motors Sales, Payments and Balance per Year/i })).toBeInTheDocument();
    expect(getYearlySummaryMock).toHaveBeenCalledWith({ customerId: 'customer-1' });
    expect(getYearlyStatementMock).not.toHaveBeenCalled();
    const row2025 = screen.getByRole('cell', { name: '2025' }).closest('tr');
    expect(row2025).toHaveTextContent('₱300.00');
    expect(screen.getByRole('columnheader', { name: 'Outstanding at year end' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export JPEG' })).toBeInTheDocument();
  });

  it('shows the year detail with sales, payments, discounts and returns', async () => {
    getYearDetailMock.mockResolvedValue({
      customer: { session_id: 'customer-1', customer_code: 'C-001', company: 'Alpha Motors' },
      year: 2025,
      statement_date: '2026-12-20',
      sales: [{ id: 1, date: '2025-05-14', description: 'Order', reference: 'N-D37898', order_ref: '', amount: 59810 }],
      payments: [{ id: 2, posted_date: '2025-02-18', dcr: '0537', check_detail: 'SBA 10162425', check_date: '2025-03-15', amount: 14836.25 }],
      discounts: [{ id: 3, date: '2025-05-14', description: '10% discount - Order N-D37898', reference: 'CM1570', order_ref: 'N-D37898', amount: 5981 }],
      returns: [],
      other_credits: [],
      totals: { sales: 59810, payments: 14836.25, discounts: 5981, returns: 0, other_credits: 0, balance: 38992.75 },
    });
    render(<StatementOfAccountView />);

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Year detail' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2025' } });
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(await screen.findByRole('heading', { name: /Alpha Motors 2025 Orders, Payments & Balance/i })).toBeInTheDocument();
    expect(getYearDetailMock).toHaveBeenCalledWith({ customerId: 'customer-1', year: 2025 });
    expect(screen.getByText('SBA 10162425')).toBeInTheDocument();
    expect(screen.getByText('15 Mar 2025')).toBeInTheDocument();
    expect(screen.getByText('CM1570')).toBeInTheDocument();
    expect(screen.getByText('No returns in 2025.')).toBeInTheDocument();
    expect(screen.getAllByText('₱38,992.75').length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'Other credits' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export JPEG' })).toBeInTheDocument();
  });

  it('exports the monthly statement as a JPEG', async () => {
    exportJpegMock.mockResolvedValue(undefined);
    render(<StatementOfAccountView />);

    fireEvent.click(screen.getByRole('button', { name: /search customer/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha Motors' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Monthly' }));
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Export JPEG' }));

    await waitFor(() => expect(exportJpegMock).toHaveBeenCalledTimes(1));
    const [{ element, filename }] = exportJpegMock.mock.calls[0];
    expect(filename).toBe('Alpha-Motors-Monthly-Statement-of-Account');
    expect(element).toHaveTextContent('Alpha Motors');
  });
});
