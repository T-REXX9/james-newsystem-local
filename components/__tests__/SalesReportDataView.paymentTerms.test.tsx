import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SalesReportDataView from '../SalesReportDataView';

const getSalesReportDataMock = vi.fn();

vi.mock('../../services/salesReportService', () => ({
  getSalesReportData: (...args: unknown[]) => getSalesReportDataMock(...args),
}));

const renderReport = () => render(
  <SalesReportDataView
    dateFrom="2026-09-01"
    dateTo="2026-09-30"
    customerId="all"
    reportType="month"
    onBack={vi.fn()}
  />,
);

describe('SalesReportDataView payment terms breakdown', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    getSalesReportDataMock.mockReset();
    getSalesReportDataMock.mockResolvedValue({
      transactions: [
        {
          id: 'cash-pnb', date: '2026-09-01', customer: 'Customer A', customerId: 'customer-a',
          terms: 'ap / tt-pnb', refNo: 'REF-1', soNo: 'SO-1', soAmount: 100, drAmount: 90, invoiceAmount: 80,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
        {
          id: 'cash-cod', date: '2026-09-02', customer: 'Customer A', customerId: 'customer-a',
          terms: 'LBC COD', refNo: 'REF-2', soNo: 'SO-2', soAmount: 200, drAmount: 190, invoiceAmount: 180,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
        {
          id: 'terms-30', date: '2026-09-03', customer: 'Customer A', customerId: 'customer-a',
          terms: '30days PDC', refNo: 'REF-3', soNo: 'SO-3', soAmount: 300, drAmount: 290, invoiceAmount: 280,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
        {
          id: 'terms-60', date: '2026-09-04', customer: 'Customer A', customerId: 'customer-a',
          terms: '60 DAYS P.D.C.', refNo: 'REF-4', soNo: 'SO-4', soAmount: 400, drAmount: 390, invoiceAmount: 380,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
      ],
      summary: {
        categoryTotals: [],
        salespersonTotals: [],
        grandTotal: { soAmount: 1000, drAmount: 960, invoiceAmount: 920, total: 920 },
      },
    });
  });

  it('groups the report records into GCASH, LBC COD/COP, PDC and TND/PNB without changing amounts', async () => {
    renderReport();

    const breakdown = await screen.findByTestId('payment-terms-breakdown');
    const rowCells = (label: string) => {
      const row = within(breakdown).getByText(label, { selector: 'td' }).closest('tr');
      return row && within(row).getAllByRole('cell').map(cell => cell.textContent);
    };
    expect(within(breakdown).queryByText('CASH SALES', { selector: 'td' })).not.toBeInTheDocument();
    expect(within(breakdown).queryByText('TERMS PDC', { selector: 'td' })).not.toBeInTheDocument();
    expect(within(breakdown).queryByText('AP/TT-PNB')).not.toBeInTheDocument();
    expect(within(breakdown).queryByText('LBC COP')).not.toBeInTheDocument();
    expect(within(breakdown).queryByText('30 DAYS PDC')).not.toBeInTheDocument();
    expect(rowCells('TND/PNB')).toEqual(['TND/PNB', '100.00', '90.00', '80.00']);
    expect(rowCells('LBC COD/COP')).toEqual(['LBC COD/COP', '200.00', '190.00', '180.00']);
    expect(rowCells('PDC')).toEqual(['PDC', '700.00', '680.00', '660.00']);
    expect(rowCells('CASH SALES TOTAL')).toEqual(['CASH SALES TOTAL', '300.00', '280.00', '260.00']);
    expect(rowCells('TERMS PDC TOTAL')).toEqual(['TERMS PDC TOTAL', '700.00', '680.00', '660.00']);
    expect(rowCells('TERMS SALES TOTAL')).toEqual(['TERMS SALES TOTAL', '700.00', '680.00', '660.00']);
    expect(rowCells('PAYMENT TERMS TOTAL')).toEqual(['PAYMENT TERMS TOTAL', '1,000.00', '960.00', '920.00']);
  });

  it('groups the maintained GCASH and TND/PNB terms in client order', async () => {
    const tx = (id: string, terms: string, amount: number) => ({
      id, date: '2026-09-01', customer: 'Customer A', customerId: 'customer-a',
      terms, refNo: id, soNo: id, soAmount: amount, drAmount: 0, invoiceAmount: amount,
      salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
    });
    getSalesReportDataMock.mockResolvedValue({
      transactions: [
        tx('a', '30days - TND/PNB', 10),
        tx('b', 'AP-TND/PNB', 20),
        tx('c', 'GCASH 09178590944', 30),
        tx('d', 'LBC-COD/COP', 40),
        tx('e', '120days PDC', 50),
        tx('f', 'CASH', 60),
      ],
      summary: { categoryTotals: [], salespersonTotals: [], grandTotal: { soAmount: 210, drAmount: 0, invoiceAmount: 210, total: 210 } },
    });

    renderReport();

    const breakdown = await screen.findByTestId('payment-terms-breakdown');
    const bodyRows = within(breakdown).getAllByRole('row').slice(1, 6).map(row => within(row).getAllByRole('cell').map(cell => cell.textContent));
    expect(bodyRows).toEqual([
      ['GCASH', '30.00', '0.00', '30.00'],
      ['LBC COD/COP', '40.00', '0.00', '40.00'],
      ['PDC', '50.00', '0.00', '50.00'],
      ['TND/PNB', '30.00', '0.00', '30.00'],
      ['CASH SALES', '60.00', '0.00', '60.00'],
    ]);
    const cashTotal = within(breakdown).getByText('CASH SALES TOTAL').closest('tr');
    const termsTotal = within(breakdown).getByText('TERMS SALES TOTAL').closest('tr');
    expect(cashTotal && within(cashTotal).getAllByRole('cell')[1].textContent).toBe('150.00');
    expect(termsTotal && within(termsTotal).getAllByRole('cell')[1].textContent).toBe('60.00');
  });

  it('keeps unknown and blank terms visible and included', async () => {
    getSalesReportDataMock.mockResolvedValue({
      transactions: [
        {
          id: 'unknown-term', date: '2026-09-01', customer: 'Customer A', customerId: 'customer-a',
          terms: 'on-account', refNo: 'REF-1', soNo: 'SO-1', soAmount: 60, drAmount: 50, invoiceAmount: 40,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
        {
          id: 'blank-term', date: '2026-09-02', customer: 'Customer A', customerId: 'customer-a',
          terms: '', refNo: 'REF-2', soNo: 'SO-2', soAmount: 70, drAmount: 60, invoiceAmount: 50,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
      ],
      summary: {
        categoryTotals: [], salespersonTotals: [],
        grandTotal: { soAmount: 130, drAmount: 110, invoiceAmount: 90, total: 90 },
      },
    });

    renderReport();

    const breakdown = await screen.findByTestId('payment-terms-breakdown');
    expect(within(breakdown).getByText('ON ACCOUNT')).toBeInTheDocument();
    expect(within(breakdown).getByText('UNSPECIFIED TERMS')).toBeInTheDocument();
    expect(within(breakdown).getAllByText('130.00')).toHaveLength(2);
    expect(within(breakdown).getAllByText('110.00')).toHaveLength(2);
    expect(within(breakdown).getAllByText('90.00')).toHaveLength(2);
  });

  it('uses distinct React keys for terms sharing a display label', async () => {
    getSalesReportDataMock.mockResolvedValue({
      transactions: [
        {
          id: 'slash', date: '2026-09-01', customer: 'Customer A', customerId: 'customer-a',
          terms: '30 DAYS / TT BPI', refNo: 'REF-1', soNo: 'SO-1', soAmount: 100, drAmount: 90, invoiceAmount: 80,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
        {
          id: 'space', date: '2026-09-02', customer: 'Customer A', customerId: 'customer-a',
          terms: '30 DAYS TT BPI', refNo: 'REF-2', soNo: 'SO-2', soAmount: 200, drAmount: 190, invoiceAmount: 180,
          salesperson: 'Alex', category: 'Parts', vatType: null, type: 'invoice',
        },
      ],
      summary: {
        categoryTotals: [], salespersonTotals: [],
        grandTotal: { soAmount: 300, drAmount: 280, invoiceAmount: 260, total: 260 },
      },
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderReport();

    const breakdown = await screen.findByTestId('payment-terms-breakdown');
    expect(within(breakdown).getAllByText('30 DAYS TT BPI')).toHaveLength(2);
    expect(consoleError.mock.calls.flat().join(' ')).not.toContain('Encountered two children with the same key');
  });
});
