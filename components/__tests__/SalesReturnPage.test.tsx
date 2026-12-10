import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import SalesReturnPage from '../SalesReturnPage';
import { mapSalesReturnRecord, salesReturnService } from '../../services/salesReturnLocalApiService';
import type { Contact } from '../../types';
import { fetchContacts } from '../../services/customerDatabaseLocalApiService';

vi.mock('../../utils/actionPermissions', () => ({
  canPerformAction: () => true,
  canBackdatePosting: () => true,
}));

vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  fetchContacts: vi.fn(),
}));

vi.mock('../CustomerStarIndicator', () => ({ default: () => null }));

const incidentReport = {
  id: 'ir-1', ir_number: 'IR-0001', report_date: '2026-01-01', issue_type: 'product_quality',
  description: 'Broken part', approval_status: 'pending', part_no: 'P-1', item_code: 'I-1',
  item_description: 'Part', transaction_numbers: [],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  { description: 'a filtered list that excludes the new return' },
  { description: 'an older return opened from the ledger', initialRef: 'older-ref' },
])('keeps each new credit memo open with $description', async ({ initialRef }) => {
  const user = userEvent.setup();
  const older = mapSalesReturnRecord({ lrefno: 'older-ref', lcredit_no: 'CM-OLD', lstatus: 'Posted' });
  const created = ['CM-NEW-1', 'CM-NEW-2'].map((number) => mapSalesReturnRecord({
    lrefno: number.toLowerCase(), lcredit_no: number, lstatus: 'Pending', ldate: '2026-01-01',
  }));
  vi.mocked(fetchContacts).mockResolvedValue([{ id: 'cust-1', company: 'Test Customer' } as Contact]);
  const list = vi.spyOn(salesReturnService, 'list').mockResolvedValue({
    items: [older],
    meta: { page: 1, per_page: 50, total: 1, total_pages: 1 },
  });
  vi.spyOn(salesReturnService, 'sourceDocuments').mockResolvedValue([]);
  vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([incidentReport]);
  const create = vi.spyOn(salesReturnService, 'create');
  created.forEach((record) => create.mockResolvedValueOnce(record));
  const show = vi.spyOn(salesReturnService, 'show').mockImplementation(async (refno) =>
    created.find((record) => record.lrefno === refno) ?? older);
  vi.spyOn(salesReturnService, 'items').mockResolvedValue([]);

  render(<SalesReturnPage initialMonth="02" initialYear="2026" initialSalesReturnRefNo={initialRef} />);
  await screen.findByDisplayValue('CM-OLD');

  for (const [index, record] of created.entries()) {
    await user.click(screen.getByRole('button', { name: 'Create New' }));
    await user.click(screen.getByLabelText('No Reference'));
    await user.type(screen.getByPlaceholderText('Search customer...'), 'Test Customer');
    await user.click(await screen.findByText('Test Customer'));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Incident Report #' }), 'ir-1');
    await user.click(screen.getByRole('button', { name: /^Create$/ }));
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ customer_id: 'cust-1', incident_report_id: 'ir-1' }));

    await screen.findByText('CM-OLD');
    expect(screen.getByDisplayValue(record.lcredit_no)).toBeInTheDocument();
    expect(show).toHaveBeenLastCalledWith(record.lrefno);
    expect(list).toHaveBeenCalledTimes(index + 2);
  }
});

it('requires an incident report # before creating a sales return (case 189)', async () => {
  const user = userEvent.setup();
  vi.mocked(fetchContacts).mockResolvedValue([{ id: 'cust-1', company: 'Test Customer' } as Contact]);
  vi.spyOn(salesReturnService, 'list').mockResolvedValue({ items: [], meta: { page: 1, per_page: 50, total: 0, total_pages: 1 } });
  vi.spyOn(salesReturnService, 'sourceDocuments').mockResolvedValue([]);
  const incidentReports = vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([incidentReport]);
  const create = vi.spyOn(salesReturnService, 'create');

  render(<SalesReturnPage initialMonth="02" initialYear="2026" />);
  await user.click(await screen.findByRole('button', { name: 'Create New' }));
  await user.type(screen.getByPlaceholderText('Search customer...'), 'Test Customer');
  await user.click(await screen.findByText('Test Customer'));

  const picker = await screen.findByRole('combobox', { name: 'Incident Report #' });
  expect(incidentReports).toHaveBeenCalledWith('cust-1', '');
  expect(await screen.findByRole('option', { name: /IR-0001/ })).toBeInTheDocument();
  expect(picker).toHaveValue('');

  await user.click(screen.getByRole('button', { name: /^Create$/ }));
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText(/Select the incident report # for this sales return/)).toBeInTheDocument();
});
