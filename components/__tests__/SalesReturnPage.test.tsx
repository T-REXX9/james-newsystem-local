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
    await user.click(screen.getByRole('button', { name: /^Create$/ }));

    await screen.findByText('CM-OLD');
    expect(screen.getByDisplayValue(record.lcredit_no)).toBeInTheDocument();
    expect(show).toHaveBeenLastCalledWith(record.lrefno);
    expect(list).toHaveBeenCalledTimes(index + 2);
  }
});
