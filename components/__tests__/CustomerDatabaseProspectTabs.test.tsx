import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CustomerDatabase from '../CustomerDatabase';
import { ToastProvider } from '../ToastProvider';

const realtimeState = vi.hoisted(() => ({
  data: [] as any[],
  setData: () => {},
  refetch: () => {},
  isLoading: false,
}));
const sidebarProps = vi.hoisted(() => ({ last: null as any }));

vi.mock('../../hooks/useRealtimeList', () => ({ useRealtimeList: () => realtimeState }));
vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  fetchContacts: vi.fn(),
  fetchContactById: vi.fn(),
  bulkUpdateContacts: vi.fn(),
  updateContact: vi.fn(),
  createContact: vi.fn(),
  deleteCustomer: vi.fn(),
  isPendingDuplicateProspectApproval: vi.fn(() => false),
}));
vi.mock('../../services/localAuthService', () => ({ getLocalAuthSession: () => null }));
vi.mock('../CustomerListSidebar', () => ({
  default: (props: any) => {
    sidebarProps.last = props;
    return <div>{props.customers.map((c: any) => c.company).join(',')}</div>;
  },
}));
vi.mock('../CustomerDetailPanel', () => ({ default: () => <div>detail</div> }));
vi.mock('../BulkAssignAgentModal', () => ({ default: () => null }));
vi.mock('../BulkSetPriceGroupModal', () => ({ default: () => null }));
vi.mock('../AddContactModal', () => ({ default: () => null }));

describe('CustomerDatabase Customers / Prospects tabs (case 182)', () => {
  afterEach(cleanup);

  it('shows one Customers tab and a Prospects tab in the header and switches the list', async () => {
    realtimeState.data = [
      { id: 'c-1', company: 'Acme Motors', status: 'Active', isCustomer: true },
      { id: 'p-1', company: 'Prospect With Sales', status: 'Active', isCustomer: true },
      { id: 'p-2', company: 'New Prospect', status: 'Prospective', isCustomer: false },
    ];
    render(<ToastProvider><CustomerDatabase /></ToastProvider>);

    expect(screen.getAllByRole('tab', { name: /^Customers/ })).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /^Customers\s*2$/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Acme Motors,Prospect With Sales')).toBeInTheDocument();
    expect(sidebarProps.last.listTab).toBe('customers');

    await userEvent.click(screen.getByRole('tab', { name: /^Prospects\s*1$/ }));
    expect(screen.getByText('New Prospect')).toBeInTheDocument();
    expect(sidebarProps.last.listTab).toBe('prospects');
    expect(screen.getByText('1 prospects')).toBeInTheDocument();
  });

  it('opens the Prospects tab when arriving with a prospect', async () => {
    realtimeState.data = [
      { id: 'c-1', company: 'Acme Motors', status: 'Active', isCustomer: true },
      { id: 'p-2', company: 'New Prospect', status: 'Prospective', isCustomer: false },
    ];
    render(<ToastProvider><CustomerDatabase initialContactId="p-2" /></ToastProvider>);
    expect(await screen.findByRole('tab', { name: /^Prospects/ })).toHaveAttribute('aria-selected', 'true');
  });
});
