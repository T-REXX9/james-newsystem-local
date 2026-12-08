import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DuplicateCustomersView from '../Maintenance/Customer/DuplicateCustomersView';
import {
  dismissDuplicateCustomerPair,
  dismissDuplicateCustomerSet,
  fetchDuplicateCustomerSets,
  mergeDuplicateCustomerSet,
  type DuplicateCustomerSet,
  type DuplicateGroupCustomer,
} from '../../services/duplicateCustomerService';

vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  fetchContacts: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../services/duplicateCustomerService', () => ({
  fetchDuplicateCustomerSets: vi.fn(),
  describeDuplicateCustomerSet: vi.fn(),
  dismissDuplicateCustomerSet: vi.fn(),
  dismissDuplicateCustomerPair: vi.fn(),
  mergeDuplicateCustomerSet: vi.fn(),
}));

vi.mock('../ToastProvider', () => ({ useToast: () => ({ addToast: vi.fn() }) }));

const customer = (id: string, company: string, sales: number): DuplicateGroupCustomer => ({
  session_id: id, company, contact_person: '', phone: '0917 000 0000', address: '', tin: '',
  price_group: '', sales_person: '', registered: '2024-01-01', sales_count: sales,
});

const alphaGroup: DuplicateCustomerSet = {
  session_ids: ['customer-a', 'customer-b', 'customer-x'],
  suggested_keep: 'customer-a',
  matched_fields: ['company_similar', 'phone'],
  customers: [customer('customer-a', 'Alpha Diesel', 12), customer('customer-b', 'ALPHA DIESEL CALIBRATION', 3), customer('customer-x', 'Xavier Motors', 0)],
};
const gammaGroup: DuplicateCustomerSet = {
  session_ids: ['customer-c', 'customer-d'],
  suggested_keep: 'customer-c',
  matched_fields: ['company_exact'],
  customers: [customer('customer-c', 'Gamma Parts', 5), customer('customer-d', 'Gamma Parts', 0)],
};

const groupCard = (name: RegExp) => screen.getAllByRole('listitem').find((item) => item.getAttribute('aria-labelledby') && name.test(item.textContent ?? ''))!;
const roleButton = (company: string, label: string) =>
  within(screen.getByRole('radiogroup', { name: `What to do with ${company}` })).getByRole('radio', { name: label });

describe('DuplicateCustomersView', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists groups of any size with the suggested customer to keep and no internal IDs', async () => {
    vi.mocked(fetchDuplicateCustomerSets).mockResolvedValue([alphaGroup, gammaGroup]);
    render(<DuplicateCustomersView />);

    expect(await screen.findByText(/3 customers/)).toHaveTextContent('keeps Alpha Diesel · merges 2 into it');
    expect(screen.getByText(/2 customers/)).toHaveTextContent('keeps Gamma Parts · merges 1 into it');
    expect(roleButton('Alpha Diesel', 'Keep')).toHaveAttribute('aria-checked', 'true');
    expect(roleButton('ALPHA DIESEL CALIBRATION', 'Merge into kept')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('2 groups · 0 selected')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('customer-a');
  });

  it('shows a loading failure instead of an empty list', async () => {
    vi.mocked(fetchDuplicateCustomerSets).mockRejectedValue(new Error('Customer API unavailable'));
    render(<DuplicateCustomersView />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Customer API unavailable');
    expect(screen.queryByText('No possible duplicates found.')).not.toBeInTheDocument();
  });

  it('bulk merges the selected groups, respecting keep and leave-separate choices', async () => {
    vi.mocked(fetchDuplicateCustomerSets).mockResolvedValue([alphaGroup, gammaGroup]);
    vi.mocked(mergeDuplicateCustomerSet).mockImplementation(async (keep, ids) => ({ keep_session_id: keep, merged: ids, failed: [] }));
    vi.mocked(dismissDuplicateCustomerPair).mockResolvedValue();
    render(<DuplicateCustomersView />);
    const user = userEvent.setup();

    await screen.findByText(/3 customers/);
    // Keep the calibration record instead, and leave Xavier out.
    await user.click(roleButton('ALPHA DIESEL CALIBRATION', 'Keep'));
    expect(roleButton('Alpha Diesel', 'Merge into kept')).toHaveAttribute('aria-checked', 'true');
    await user.click(roleButton('Xavier Motors', 'Leave separate'));

    await user.click(screen.getByRole('checkbox', { name: 'Select all shown' }));
    expect(screen.getByText('2 groups · 2 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Merge selected (2)' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('2 customers will be merged into the 2 customers marked “Keep”');
    const mergeNow = within(dialog).getByRole('button', { name: 'Merge now' });
    expect(mergeNow).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(mergeNow);

    expect(await within(dialog).findByText(/2 duplicate customers merged in 2 groups/)).toBeInTheDocument();
    expect(mergeDuplicateCustomerSet).toHaveBeenCalledWith('customer-b', ['customer-a']);
    expect(mergeDuplicateCustomerSet).toHaveBeenCalledWith('customer-c', ['customer-d']);
    expect(dismissDuplicateCustomerPair).toHaveBeenCalledWith('customer-b', 'customer-x');
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.getByText('No possible duplicates found.')).toBeInTheDocument();
  });

  it('keeps a group that could not be merged and explains it', async () => {
    vi.mocked(fetchDuplicateCustomerSets).mockResolvedValue([gammaGroup]);
    vi.mocked(mergeDuplicateCustomerSet).mockResolvedValue({
      keep_session_id: 'customer-c', merged: [], failed: [{ session_id: 'customer-d', message: 'Unclassified customer reference tblx.lcustomer' }],
    });
    render(<DuplicateCustomersView />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('checkbox', { name: 'Merge this group' }));
    await user.click(screen.getByRole('button', { name: 'Merge selected (1)' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Merge now' }));

    expect(await screen.findByText(/1 group could not be fully merged/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(within(groupCard(/Gamma Parts/)).getByRole('alert')).toHaveTextContent('system admin');
  });

  it('hides a group marked as different customers', async () => {
    vi.mocked(fetchDuplicateCustomerSets).mockResolvedValue([alphaGroup, gammaGroup]);
    vi.mocked(dismissDuplicateCustomerSet).mockResolvedValue();
    render(<DuplicateCustomersView />);
    const user = userEvent.setup();

    await screen.findByText(/2 customers/);
    await user.click(within(groupCard(/Gamma Parts/)).getByRole('button', { name: 'Not duplicates' }));

    expect(dismissDuplicateCustomerSet).toHaveBeenCalledWith(['customer-c', 'customer-d']);
    await waitFor(() => expect(screen.getByText('1 group · 0 selected')).toBeInTheDocument());
  });
});
