import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CustomerYearlySales from '../CustomerYearlySales';
import { niceTicks } from '../CustomerYearlySalesTrendChart';

const row = (id: number, date: string, refType: string, debit: number) => ({
  id, date, datetime: `${date}T10:00:00`, reference: `REF-${id}`, ref_no: `ref-${id}`, ref_type: refType,
  check_no: '', check_date: null, dcr: '', debit, credit: 0, pdc: 0, balance: 0, remarks: '', promise_to_pay: '',
});

describe('CustomerYearlySales', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
      private callback: ResizeObserverCallback;

      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }

      observe(target: Element) {
        const width = 480;
        const contentRect = { x: 0, y: 0, width, height: 176, top: 0, right: width, bottom: 176, left: 0, toJSON: () => ({}) } as DOMRectReadOnly;
        this.callback([{ target, contentRect } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }

      unobserve() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  it('shows ledger-backed yearly totals and expands months in calendar order', async () => {
    const user = userEvent.setup();
    render(<CustomerYearlySales rows={[
      row(1, '2024-12-31', 'Invoice', 100),
      row(2, '2024-12-31', 'Order Slip', 250),
      row(3, '2025-01-01', 'Invoice', 400),
      row(4, '2025-07-15', 'Invoice', 50),
      row(5, '2025-06-15', 'Collection', 999),
    ]} today={new Date('2025-08-01T12:00:00')} />);

    expect(screen.getByText('2025')).toBeInTheDocument();
    expect(screen.getByText('Year to date')).toBeInTheDocument();
    expect(screen.getByText('₱450.00')).toBeInTheDocument();
    expect(screen.getByText('₱350.00')).toBeInTheDocument();
    expect(screen.getByText('January')).toBeInTheDocument();
    expect(screen.getByText('July')).toBeInTheDocument();
    expect(screen.queryByText('December')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /2024/ }));
    expect(screen.getByText('December')).toBeInTheDocument();
    expect(screen.queryByText('January')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2024/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('explains when the ledger has no posted sales', () => {
    render(<CustomerYearlySales rows={[row(1, '2025-01-01', 'Collection', 500)]} today={new Date('2025-08-01T12:00:00')} />);
    expect(screen.getByText('No posted sales found in the customer ledger.')).toBeInTheDocument();
  });

  it('renders a yearly trend chart with year labels and exact annual totals', async () => {
    const years = [
      { year: 2022, total: 1200, months: [] },
      { year: 2024, total: 600, months: [] },
      { year: 2025, total: 1800, months: [] },
    ];

    render(<CustomerYearlySales compact entries={years} today={new Date('2025-08-01T12:00:00')} />);

    const yearlySales = screen.getByTestId('customer-yearly-sales');
    expect(yearlySales).toHaveAttribute('data-compact', 'true');
    expect(yearlySales).toHaveAttribute('data-year-count', '3');
    expect(screen.getByRole('heading', { name: /Yearly Sales Trend/i })).toBeInTheDocument();

    const chart = screen.getByTestId('customer-yearly-sales-chart');
    expect(chart).toHaveAttribute('data-year-count', '4');
    expect(chart).toHaveAttribute('tabindex', '0');
    await waitFor(() => expect(chart.querySelector('svg')).not.toBeNull());
    const chartLabels = Array.from(chart.querySelectorAll('svg text')).map((tick) => tick.textContent);
    expect(chartLabels).toEqual(expect.arrayContaining(['2022', '2023', '2024', '2025']));
    expect(chart).toHaveTextContent('2022 full year: ₱1,200.00');
    expect(chart).toHaveTextContent('2023 full year: ₱0.00');
    expect(chart).toHaveTextContent('2024 full year: ₱600.00');
    expect(chart).toHaveTextContent('2025 year to date: ₱1,800.00');
    expect(screen.getByText('₱1,800.00')).toBeInTheDocument();
    // The partial current year is drawn as its own dashed segment.
    expect(screen.getByTestId('customer-yearly-sales-line')).toBeInTheDocument();
    expect(screen.getByTestId('customer-yearly-sales-ytd-line')).toHaveAttribute('stroke-dasharray', '5 5');
    // Axis ticks are rounded to a clean scale rather than the raw maximum.
    expect(chartLabels).toEqual(expect.arrayContaining(['₱0', '₱500', '₱1K', '₱1.5K', '₱2K']));
  });

  it('fits long histories without scrolling and keeps the first and latest year labels', async () => {
    const years = Array.from({ length: 31 }, (_, index) => ({
      year: 1994 + index,
      total: 10000 + index * 100,
      months: [],
    }));

    render(<CustomerYearlySales compact entries={years} today={new Date('2025-08-01T12:00:00')} />);

    const chart = screen.getByTestId('customer-yearly-sales-chart');
    expect(chart).toHaveAttribute('data-year-count', '32');
    await waitFor(() => expect(chart.querySelector('svg')).not.toBeNull());
    expect(chart.querySelector('svg')).toHaveAttribute('width', '480');
    expect(chart).toHaveTextContent('2024 full year: ₱13,000.00');
    expect(chart).toHaveTextContent('2025 year to date: ₱0.00');
    expect(chart.querySelectorAll('circle')).toHaveLength(32);

    const yearTicks = Array.from(chart.querySelectorAll('svg text'))
      .map((tick) => tick.textContent || '')
      .filter((label) => /^\d{4}$/.test(label));
    expect(yearTicks[0]).toBe('1994');
    expect(yearTicks[yearTicks.length - 1]).toBe('2025');
    expect(yearTicks.length).toBeLessThan(32);
  });

  it('reads each year with the keyboard without leaking arrow keys to the page', async () => {
    const windowKeys = vi.fn();
    window.addEventListener('keydown', windowKeys);
    render(<CustomerYearlySales compact entries={[
      { year: 2024, total: 500, months: [] },
      { year: 2025, total: 900, months: [] },
    ]} today={new Date('2025-08-01T12:00:00')} />);

    const chart = screen.getByTestId('customer-yearly-sales-chart');
    chart.focus();
    fireEvent.keyDown(chart, { key: 'End' });
    expect(screen.getByTestId('customer-yearly-sales-tooltip')).toHaveTextContent('2025 year to date₱900.00');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getByTestId('customer-yearly-sales-tooltip')).toHaveTextContent('2024 full year₱500.00');
    expect(windowKeys).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'ArrowLeft' }));
    fireEvent.keyDown(chart, { key: 'Escape' });
    expect(screen.queryByTestId('customer-yearly-sales-tooltip')).not.toBeInTheDocument();
    window.removeEventListener('keydown', windowKeys);
  });

  it('shows a skeleton instead of the empty message while loading', () => {
    render(<CustomerYearlySales compact entries={[]} loading today={new Date('2025-08-01T12:00:00')} />);
    expect(screen.getByTestId('customer-yearly-sales-loading')).toBeInTheDocument();
    expect(screen.queryByText('No posted sales found in the customer ledger.')).not.toBeInTheDocument();
  });

  it('rounds the y-axis to clean steps', () => {
    expect(niceTicks(506200)).toEqual([0, 200000, 400000, 600000]);
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(1800)).toEqual([0, 500, 1000, 1500, 2000]);
  });
});
