import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CustomerStatus, DealStage, type Contact } from '../../types';
import DuplicateCustomersView from '../Maintenance/Customer/DuplicateCustomersView';
import { fetchContactById, fetchContacts } from '../../services/customerDatabaseLocalApiService';
import { previewCustomerMerge } from '../../services/duplicateCustomerService';

vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  fetchContactById: vi.fn(),
  fetchContacts: vi.fn(),
}));

vi.mock('../../services/duplicateCustomerService', () => ({
  previewCustomerMerge: vi.fn(),
  executeCustomerMerge: vi.fn(),
}));

vi.mock('../ToastProvider', () => ({ useToast: () => ({ addToast: vi.fn() }) }));

const contact = (overrides: Partial<Contact>): Contact => ({
  id: '', company: '', customerSince: '', team: '', salesman: '', referBy: '',
  address: '', province: '', city: '', area: '', deliveryAddress: '', tin: '',
  priceGroup: '', businessLine: '', terms: '', transactionType: '', vatType: 'Exclusive',
  vatPercentage: '', dealershipTerms: '', dealershipSince: '', dealershipQuota: 0,
  creditLimit: 0, status: CustomerStatus.ACTIVE, isHidden: false, debtType: 'Good', comment: '',
  contactPersons: [], name: '', title: '', email: '', phone: '', avatar: '', dealValue: 0,
  stage: DealStage.NEW, lastContactDate: '', interactions: [], ...overrides,
});

describe('DuplicateCustomersView', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('starts both customer pickers empty, excludes records without IDs, and keeps IDs out of option labels', async () => {
    vi.mocked(fetchContacts).mockResolvedValue([
      contact({ id: '', company: 'Arkn Motorcycle' }),
      contact({ id: 'internal-customer-42', company: 'Beta Parts', mobile: '09171234567' }),
    ]);

    render(<DuplicateCustomersView />);
    const user = userEvent.setup();
    const customerA = await screen.findByRole('button', { name: 'Search and select customer A' });
    const customerB = screen.getByRole('button', { name: 'Search and select customer B' });
    expect(customerA).toBeInTheDocument();
    expect(customerB).toBeInTheDocument();

    await user.click(customerA);
    expect(screen.queryByRole('button', { name: 'Arkn Motorcycle' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Beta Parts · 09171234567' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('internal-customer-42');
  });

  it('shows a customer directory failure instead of presenting a false empty directory', async () => {
    vi.mocked(fetchContacts).mockRejectedValue(new Error('Customer API unavailable'));

    render(<DuplicateCustomersView />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Customer API unavailable');
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  it('maps conflict values and labels to the actual records when Customer B survives', async () => {
    const customerA = contact({ id: 'customer-a', company: 'Alpha', salesman: 'Agent A' });
    const customerB = contact({ id: 'customer-b', company: 'Beta', salesman: 'Agent B' });
    vi.mocked(fetchContacts).mockResolvedValue([customerA, customerB]);
    vi.mocked(fetchContactById).mockImplementation(async (id) => id === customerA.id ? customerA : customerB);
    vi.mocked(previewCustomerMerge).mockResolvedValue({
      merge_id: 1,
      customers: [{ lsessionid: 'customer-b' }, { lsessionid: 'customer-a' }],
      survivor_session_id: 'customer-b',
      duplicate_session_id: 'customer-a',
      final_company_name: 'Beta',
      counts: {},
      financial_totals: {},
      conflicts: { sales_person: 'Sales assignment' },
      field_decisions: {},
      blocking_warnings: ['Choose sales assignment'],
      executable: false,
      preview_checksum: 'checksum',
      inventory: [],
    });

    render(<DuplicateCustomersView />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Search and select customer A' }));
    await user.click(screen.getByRole('button', { name: 'Alpha' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Alpha/ })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Search and select customer B' }));
    await user.click(screen.getByRole('button', { name: 'Beta' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Beta/ })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Configure merge' }));
    await user.selectOptions(screen.getByLabelText('1. Select the surviving customer'), 'customer-b');
    await user.type(screen.getByLabelText('Merge reason'), 'Same business');
    await user.click(screen.getByRole('button', { name: 'Preview safe merge' }));

    await waitFor(() => expect(previewCustomerMerge).toHaveBeenCalled());
    const keepSurvivorValue = await screen.findByRole('button', { name: /Keep Customer B/ });
    expect(keepSurvivorValue).toHaveTextContent('Agent B');
    const keepDuplicateValue = screen.getByRole('button', { name: /Keep Customer A/ });
    expect(keepDuplicateValue).toHaveTextContent('Agent A');
    await waitFor(() => expect(previewCustomerMerge).toHaveBeenCalledWith(expect.objectContaining({
      survivor_session_id: 'customer-b',
      duplicate_session_id: 'customer-a',
    })));
  });
});
