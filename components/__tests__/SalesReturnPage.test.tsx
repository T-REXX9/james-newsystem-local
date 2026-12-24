import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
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
  id: 'ir-1', contact_id: 'cust-1', customer_name: 'Test Customer', reported_by: 'Agent Ana',
  return_disposition: 'return_to_factory', ir_number: 'IR-0001', report_date: '2026-01-01', issue_type: 'product_quality',
  description: 'Broken part', approval_status: 'pending', part_no: 'P-1', item_code: 'I-1',
  item_description: 'Part', transaction_numbers: ['D-100'],
  orders: [{ number: 'D-100', date: '2026-01-05' }],
};

const order = {
  id: 'inv-1', doc_no: 'D-100', type: 'Invoice' as const, contact_id: 'cust-1', customer_name: 'Test Customer',
  sales_person: 'Agent', sales_date: '2026-01-05', status: 'Posted', grand_total: 100, item_count: 1,
};

const findOrderOption = async (docNo: string) => {
  const dropdown = await waitFor(() => {
    const element = document.getElementById('source-doc-autocomplete-dropdown');
    if (!element) throw new Error('Order dropdown is not open');
    return element;
  });
  return within(dropdown).findByText(docNo);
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
  vi.spyOn(salesReturnService, 'sourceDocuments').mockResolvedValue([order]);
  vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([incidentReport]);
  vi.spyOn(salesReturnService, 'pendingIncidentReports').mockResolvedValue([incidentReport]);
  const create = vi.spyOn(salesReturnService, 'create');
  created.forEach((record) => create.mockResolvedValueOnce(record));
  const show = vi.spyOn(salesReturnService, 'show').mockImplementation(async (refno) =>
    created.find((record) => record.lrefno === refno) ?? older);
  vi.spyOn(salesReturnService, 'items').mockResolvedValue([]);

  render(<SalesReturnPage initialMonth="02" initialYear="2026" initialSalesReturnRefNo={initialRef} />);
  await screen.findByDisplayValue('CM-OLD');

  for (const [index, record] of created.entries()) {
    await user.click(screen.getByRole('button', { name: 'Create New' }));
    await user.click(screen.getByPlaceholderText('Search invoice or OR number...'));
    await user.click(await findOrderOption('D-100'));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Incident Report #' }), 'ir-1');
    await user.click(screen.getByRole('button', { name: /^Create$/ }));
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({
      customer_id: 'cust-1', invoice_refno: 'inv-1', type: 'Invoice', incident_report_id: 'ir-1',
    }));

    await screen.findByText('CM-OLD');
    expect(screen.getByDisplayValue(record.lcredit_no)).toBeInTheDocument();
    expect(show).toHaveBeenLastCalledWith(record.lrefno);
    expect(list).toHaveBeenCalledTimes(index + 2);
  }
});

it('requires the order ref # first, then an incident report # (case 189)', async () => {
  const user = userEvent.setup();
  vi.mocked(fetchContacts).mockResolvedValue([{ id: 'cust-1', company: 'Test Customer' } as Contact]);
  vi.spyOn(salesReturnService, 'list').mockResolvedValue({ items: [], meta: { page: 1, per_page: 50, total: 0, total_pages: 1 } });
  vi.spyOn(salesReturnService, 'sourceDocuments').mockResolvedValue([order]);
  const incidentReports = vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([incidentReport]);
  vi.spyOn(salesReturnService, 'pendingIncidentReports').mockResolvedValue([incidentReport]);
  const create = vi.spyOn(salesReturnService, 'create');

  render(<SalesReturnPage initialMonth="02" initialYear="2026" />);
  await user.click(await screen.findByRole('button', { name: 'Create New' }));

  expect(screen.queryByLabelText('No Reference')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Incident Report #' })).toBeDisabled();
  expect(screen.getByText('Step 2: choose the order ref # first, or pick a pending incident report above.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /^Create$/ }));
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText(/Select the order ref # \(DR\/Invoice\) first/)).toBeInTheDocument();

  await user.click(screen.getByPlaceholderText('Search invoice or OR number...'));
  await user.click(await findOrderOption('D-100'));
  expect(screen.getByRole('textbox', { name: 'Customer' })).toHaveValue('Test Customer');

  const picker = await screen.findByRole('combobox', { name: 'Incident Report #' });
  expect(incidentReports).toHaveBeenCalledWith('cust-1', '');
  expect(await screen.findByRole('option', { name: /IR-0001.*Order D-100/ })).toBeInTheDocument();
  expect(picker).toHaveValue('');

  await user.click(screen.getByRole('button', { name: /^Create$/ }));
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText(/Select the incident report # for this sales return/)).toBeInTheDocument();
});

it('lists pending incident reports up front and fills the form when one is picked (case 189)', async () => {
  const user = userEvent.setup();
  vi.mocked(fetchContacts).mockResolvedValue([{ id: 'cust-1', company: 'Test Customer' } as Contact]);
  vi.spyOn(salesReturnService, 'list').mockResolvedValue({ items: [], meta: { page: 1, per_page: 50, total: 0, total_pages: 1 } });
  const sourceDocuments = vi.spyOn(salesReturnService, 'sourceDocuments').mockResolvedValue([order]);
  vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([incidentReport]);
  vi.spyOn(salesReturnService, 'pendingIncidentReports').mockResolvedValue([incidentReport]);
  const create = vi.spyOn(salesReturnService, 'create').mockResolvedValue(mapSalesReturnRecord({ lrefno: 'new', lcredit_no: 'CM-NEW' }));
  vi.spyOn(salesReturnService, 'show').mockResolvedValue(mapSalesReturnRecord({ lrefno: 'new', lcredit_no: 'CM-NEW' }));
  vi.spyOn(salesReturnService, 'items').mockResolvedValue([]);

  render(<SalesReturnPage initialMonth="02" initialYear="2026" />);
  await user.click(await screen.findByRole('button', { name: 'Create New' }));

  const list = await screen.findByRole('region', { name: /Pending Incident Reports/ });
  expect(await within(list).findByText('Test Customer')).toBeInTheDocument();
  expect(within(list).getByText('IR-0001')).toBeInTheDocument();
  expect(within(list).getByText('D-100')).toBeInTheDocument();
  expect(within(list).getByText('Agent Ana')).toBeInTheDocument();
  expect(within(list).getByText('Return to factory')).toBeInTheDocument();

  await user.click(within(list).getByRole('button', { name: 'Select IR-0001 for Test Customer' }));
  expect(sourceDocuments).toHaveBeenCalledWith('D-100', 20);
  expect(await screen.findByDisplayValue('D-100')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Customer' })).toHaveValue('Test Customer');
  expect(await screen.findByRole('combobox', { name: 'Incident Report #' })).toHaveValue('ir-1');

  await user.click(screen.getByRole('button', { name: /^Create$/ }));
  expect(create).toHaveBeenCalledWith(expect.objectContaining({
    customer_id: 'cust-1', invoice_refno: 'inv-1', incident_report_id: 'ir-1',
  }));
});

it.each([
  { description: 'on the day it was created', editable: true },
  { description: 'after the day it was created', editable: false },
])('case 190: a posted return\'s remarks are correctable only $description', async ({ editable }) => {
  const user = userEvent.setup();
  const posted = mapSalesReturnRecord({
    lrefno: 'posted-ref', lcredit_no: 'CM-POSTED', lstatus: 'Posted', lremark: 'Wrong remark', remarks_editable: editable,
  });
  vi.mocked(fetchContacts).mockResolvedValue([]);
  vi.spyOn(salesReturnService, 'list').mockResolvedValue({
    items: [posted],
    meta: { page: 1, per_page: 50, total: 1, total_pages: 1 },
  });
  vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([]);
  vi.spyOn(salesReturnService, 'show').mockResolvedValue(posted);
  vi.spyOn(salesReturnService, 'items').mockResolvedValue([]);
  const updateMessage = vi.spyOn(salesReturnService, 'updateMessage').mockResolvedValue({ ...posted, lremark: 'Fixed remark' });

  render(<SalesReturnPage initialMonth="02" initialYear="2026" initialSalesReturnRefNo="posted-ref" />);
  const remark = await screen.findByRole('textbox', { name: 'Remark' });
  await screen.findByDisplayValue('Wrong remark');

  if (!editable) {
    expect(remark).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save Remarks' })).not.toBeInTheDocument();
    return;
  }

  expect(remark).not.toHaveAttribute('readonly');
  await user.clear(remark);
  await user.type(remark, 'Fixed remark');
  await user.click(screen.getByRole('button', { name: 'Save Remarks' }));
  expect(updateMessage).toHaveBeenCalledWith('posted-ref', { remark: 'Fixed remark', note: '', complaint_note: '' });
});

it('shows the discount the server fills in when items change, and keeps unsaved edits (case 195)', async () => {
  const user = userEvent.setup();
  const record = (discount: number) => mapSalesReturnRecord({
    lrefno: 'ret-1', lcredit_no: 'CM-1', lstatus: 'Pending', ldate: '2026-01-01', ltype: 'Invoice',
    linvoice_refno: 'inv-1', linvoice_no: 'D-100', lcustomer: 'cust-1', ldiscount_amt: discount, remarks_editable: true,
  });
  const line = (id: number, qty: number) => ({
    id, created_at: '', item_code: `ITEM-${id}`, part_no: '', brand: '', location: '', description: '',
    qty, original_qty: 10, unit_price: 1000, amount: qty * 1000, remark: '',
  });
  vi.mocked(fetchContacts).mockResolvedValue([{ id: 'cust-1', company: 'Test Customer' } as Contact]);
  vi.spyOn(salesReturnService, 'list').mockResolvedValue({
    items: [record(950)], meta: { page: 1, per_page: 50, total: 1, total_pages: 1 },
  });
  vi.spyOn(salesReturnService, 'incidentReports').mockResolvedValue([]);
  vi.spyOn(salesReturnService, 'show').mockResolvedValueOnce(record(950)).mockResolvedValue(record(380));
  vi.spyOn(salesReturnService, 'items').mockResolvedValueOnce([line(1, 3), line(2, 2)]).mockResolvedValue([line(2, 2)]);
  vi.spyOn(salesReturnService, 'deleteItem').mockResolvedValue(undefined as never);
  const update = vi.spyOn(salesReturnService, 'update').mockResolvedValue(record(380));

  render(<SalesReturnPage initialMonth="01" initialYear="2026" initialSalesReturnRefNo="ret-1" />);
  await waitFor(() => expect(screen.getByLabelText('Discount Amount')).toHaveValue(950));
  await user.type(screen.getByLabelText('Tracking No.'), 'TRK-9');

  await user.click((await screen.findAllByTitle('Remove item'))[0]);
  await user.click(await screen.findByRole('button', { name: 'Delete' }));

  await waitFor(() => expect(screen.getByLabelText('Discount Amount')).toHaveValue(380));
  expect(screen.getByText('₱1,620.00')).toBeInTheDocument();
  expect(screen.getByLabelText('Tracking No.')).toHaveValue('TRK-9');

  await user.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(update).toHaveBeenCalledWith('ret-1', expect.objectContaining({ discount_amt: 380, tracking_no: 'TRK-9' }));
});
