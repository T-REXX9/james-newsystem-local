import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CustomerListSidebar from '../CustomerListSidebar';
import { Contact, CustomerStatus } from '../../types';

const contact = (id: string, company: string, status: CustomerStatus, verification = ''): Contact =>
  ({ id, company, name: '', status, verification, isHidden: false, contactPersons: [] } as unknown as Contact);

const baseProps = {
  isLoading: false,
  selectedCustomerId: null,
  onSelectCustomer: vi.fn(),
  searchQuery: '',
  onSearchChange: vi.fn(),
  filterStatus: 'All',
  onFilterStatusChange: vi.fn(),
  filterVisibility: 'Unhidden',
  onFilterVisibilityChange: vi.fn(),
  selectedIds: new Set<string>(),
  onToggleSelection: vi.fn(),
  onToggleAll: vi.fn(),
};

describe('CustomerListSidebar customer/prospect list (case 182)', () => {
  afterEach(cleanup);

  it('titles the list by the active tab', () => {
    render(
      <CustomerListSidebar
        {...baseProps}
        customers={[contact('c1', 'Acme Motors', CustomerStatus.ACTIVE)]}
        listTab="customers"
      />
    );
    expect(screen.getByRole('heading', { name: 'Customers (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('labels rejected prospects and offers prospect-only status filters', () => {
    render(
      <CustomerListSidebar
        {...baseProps}
        customers={[contact('p1', 'Rejected Shop', CustomerStatus.BLACKLISTED, 'Rejected')]}
        listTab="prospects"
      />
    );
    expect(screen.getByRole('heading', { name: 'Prospects (1)' })).toBeInTheDocument();
    expect(screen.getByText('Rejected', { selector: 'span' })).toBeInTheDocument();
    const options = Array.from(screen.getByLabelText('Filter customers by status').querySelectorAll('option')).map((o) => o.textContent);
    expect(options).toEqual(['All Status', 'Prospective', 'Verified Prospect', 'Rejected', 'Blacklisted']);
  });
});
