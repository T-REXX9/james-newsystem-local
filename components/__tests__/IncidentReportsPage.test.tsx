import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import IncidentReportsPage from '../IncidentReportsPage';

const fetchListMock = vi.hoisted(() => vi.fn());

vi.mock('../../services/incidentItemsReportService', async () => {
  const actual = await vi.importActual<typeof import('../../services/incidentItemsReportService')>(
    '../../services/incidentItemsReportService'
  );
  return { ...actual, fetchIncidentReportList: (...args: unknown[]) => fetchListMock(...args) };
});

vi.mock('../IncidentItemsReport', () => ({
  default: (props: { embedded?: boolean; initialSearch?: string }) => (
    <div data-testid="by-part">{`${props.embedded ? 'embedded' : 'page'}:${props.initialSearch || ''}`}</div>
  ),
}));

vi.mock('../WarehouseIncidentReportDetail', () => ({
  default: ({ reportId }: { reportId: string }) => <div data-testid="ir-detail">{reportId}</div>,
}));

const row = (id: string, irNumber: string, status: 'pending' | 'approved' | 'rejected') => ({
  id,
  ir_number: irNumber,
  contact_id: 'c-1',
  customer_name: 'W. Mandal Diesel',
  report_date: '2026-12-10',
  issue_type: 'product_quality',
  description: 'Nozzle leaking',
  reported_by: 'Agent A',
  approval_status: status,
  approved_by: '',
  approval_date: '',
  decision_note: '',
  return_disposition: status === 'approved' ? 'return_to_factory' : '',
  orders: [{ number: 'INV-1001', date: '2026-12-01' }],
  items: [
    { part_no: 'PN-A', item_code: 'A', description: 'Part A', quantity: 2 },
    { part_no: 'PN-B', item_code: 'B', description: 'Part B', quantity: 1 },
  ],
});

const listData = {
  reports: [row('internal-id-1', 'IR-2601', 'approved'), row('internal-id-2', 'IR-2602', 'pending')],
  counts: { all: 3, pending: 1, approved: 1, rejected: 1 },
  total: 2,
  totalPages: 1,
};

describe('IncidentReportsPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', window.location.href);
    fetchListMock.mockResolvedValue(listData);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('starts on Pending, lists parts and order refs, and shows the first IR below', async () => {
    render(<IncidentReportsPage />);

    expect(await screen.findByRole('button', { name: 'IR-2601' })).toBeTruthy();
    expect(fetchListMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending', page: 1, dateFrom: '', dateTo: '' }));
    expect(screen.getAllByText('PN-A, PN-B')).toHaveLength(2);
    expect(screen.getAllByText('INV-1001')).toHaveLength(2);
    expect(screen.getByText('Return to factory')).toBeTruthy();
    expect(screen.getByTestId('ir-detail').textContent).toBe('internal-id-1');
    expect((screen.getByLabelText('IR No.') as HTMLInputElement).value).toBe('IR-2601');
    expect(screen.queryByText('internal-id-2')).toBeNull();
  });

  it('switches between By Report and By Part on the same page', async () => {
    render(<IncidentReportsPage />);
    await screen.findByRole('button', { name: 'IR-2601' });
    expect(screen.getByRole('tab', { name: 'By Report' }).getAttribute('aria-selected')).toBe('true');

    await userEvent.click(screen.getByRole('tab', { name: 'By Part' }));
    expect(screen.getByTestId('by-part').textContent).toBe('embedded:');
    expect(screen.queryByTestId('ir-detail')).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: 'By Report' }));
    expect(screen.getByTestId('ir-detail')).toBeTruthy();
  });

  it('opens straight to By Part from a part link', async () => {
    render(<IncidentReportsPage initialView="part" initialPartSearch="PN-A" />);
    expect(await screen.findByTestId('by-part')).toHaveProperty('textContent', 'embedded:PN-A');
    expect(screen.getByRole('tab', { name: 'By Part' }).getAttribute('aria-selected')).toBe('true');
  });

  it('shows the clicked IR in the panel below', async () => {
    render(<IncidentReportsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'IR-2602' }));

    expect(screen.getByTestId('ir-detail').textContent).toBe('internal-id-2');
    expect((screen.getByLabelText('IR No.') as HTMLInputElement).value).toBe('IR-2602');
  });

  it('reloads with the selected status and the By Month range', async () => {
    render(<IncidentReportsPage />);
    await screen.findByRole('button', { name: 'IR-2601' });

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'rejected');
    await waitFor(() => {
      expect(fetchListMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'rejected', page: 1 }));
    });

    await userEvent.selectOptions(screen.getByLabelText('Filter month'), '2');
    await userEvent.type(screen.getByLabelText('Filter year'), '2028');
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() => {
      expect(fetchListMock).toHaveBeenLastCalledWith(expect.objectContaining({
        status: 'rejected',
        dateFrom: '2028-02-01',
        dateTo: '2028-02-29',
      }));
    });
  });

  it('restores the filters and selected IR from history when coming Back', async () => {
    render(<IncidentReportsPage />);
    await userEvent.selectOptions(await screen.findByLabelText('Status'), 'approved');
    await userEvent.click(await screen.findByRole('button', { name: 'IR-2602' }));

    cleanup();
    fetchListMock.mockClear();
    render(<IncidentReportsPage />);

    await screen.findByRole('button', { name: 'IR-2601' });
    expect(fetchListMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'approved' }));
    expect(screen.getByTestId('ir-detail').textContent).toBe('internal-id-2');
  });

  it('opens the IR a link points to', async () => {
    render(<IncidentReportsPage initialReportId="internal-id-2" />);

    await screen.findByRole('button', { name: 'IR-2602' });
    expect(fetchListMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'all' }));
    expect(screen.getByTestId('ir-detail').textContent).toBe('internal-id-2');
  });
});
