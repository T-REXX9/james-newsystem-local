import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CustomerDatabase from '../CustomerDatabase';
import { ToastProvider } from '../ToastProvider';

// Case 127: list rows have no contact persons and only the first delivery
// address. Editing from them saved a blank contact list, deleting real contacts.
const listRow = {
  id: 'cust-1',
  company: 'Case 127 Shop',
  name: 'Case 127 Shop',
  contactPersons: [],
  deliveryAddresses: ['Address One'],
};

const detail = {
  ...listRow,
  contactPersons: [
    { id: '11300', enabled: true, name: 'Person One', position: '', birthday: '', telephone: '', mobile: '09170000001', email: '' },
    { id: '11301', enabled: true, name: 'Person Two', position: '', birthday: '', telephone: '', mobile: '09170000002', email: '' },
  ],
  deliveryAddresses: ['Address One', 'Address Two'],
};

const fetchContactByIdMock = vi.fn();

vi.mock('../../hooks/useRealtimeList', () => ({
  useRealtimeList: () => ({ data: [listRow], setData: vi.fn(), refetch: vi.fn() }),
}));

vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  fetchContacts: vi.fn(),
  fetchContactById: (...args: unknown[]) => fetchContactByIdMock(...args),
  bulkUpdateContacts: vi.fn(),
  updateContact: vi.fn(),
  createContact: vi.fn(),
  deleteCustomer: vi.fn(),
  isPendingDuplicateProspectApproval: vi.fn(() => false),
}));

vi.mock('../../services/localAuthService', () => ({
  getLocalAuthSession: () => ({ userProfile: { id: '1', role: 'Master User' } }),
}));

vi.mock('../CustomerListSidebar', () => ({
  default: ({ onSelectCustomer }: { onSelectCustomer: (id: string) => void }) => (
    <button onClick={() => onSelectCustomer('cust-1')}>Select customer</button>
  ),
}));

vi.mock('../CustomerDetailPanel', () => ({
  default: ({ initialData, onEditContact }: { initialData: unknown; onEditContact?: (contact: unknown) => void }) => (
    <button onClick={() => onEditContact?.(initialData)}>Edit Details</button>
  ),
}));

vi.mock('../AddContactModal', () => ({
  default: ({ isOpen, mode, initialData }: { isOpen: boolean; mode: string; initialData?: typeof detail }) => (
    isOpen && mode === 'edit' ? (
      <div data-testid="edit-modal">
        {initialData?.contactPersons.map((person) => <span key={person.id}>{person.name}</span>)}
        {initialData?.deliveryAddresses.map((address) => <span key={address}>{address}</span>)}
      </div>
    ) : null
  ),
}));

vi.mock('../BulkAssignAgentModal', () => ({ default: () => null }));

describe('CustomerDatabase - edit customer (case 127)', () => {
  beforeEach(() => fetchContactByIdMock.mockReset());
  afterEach(() => cleanup());

  it('opens the edit form with the saved contact persons and every delivery address', async () => {
    const user = userEvent.setup();
    fetchContactByIdMock.mockResolvedValue(detail);
    render(<ToastProvider><CustomerDatabase /></ToastProvider>);

    await user.click(screen.getByText('Select customer'));
    await user.click(await screen.findByText('Edit Details'));

    const modal = await screen.findByTestId('edit-modal');
    expect(fetchContactByIdMock).toHaveBeenCalledWith('cust-1');
    expect(modal).toHaveTextContent('Person One');
    expect(modal).toHaveTextContent('Person Two');
    expect(modal).toHaveTextContent('Address Two');
  });

  it('does not open the edit form from the list row when the detail cannot load', async () => {
    const user = userEvent.setup();
    fetchContactByIdMock.mockResolvedValue(null);
    render(<ToastProvider><CustomerDatabase /></ToastProvider>);

    await user.click(screen.getByText('Select customer'));
    await user.click(await screen.findByText('Edit Details'));

    expect(await screen.findByText('Unable to edit customer')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('edit-modal')).not.toBeInTheDocument());
  });
});
