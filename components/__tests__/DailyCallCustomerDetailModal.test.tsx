import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import DailyCallCustomerDetailModal from '../DailyCallCustomerDetailModal';

vi.mock('../DailyCallCustomerDetailExpansion', () => ({
  default: () => <div>Detail expansion</div>,
}));

vi.mock('../../services/vipTierSettingsService', () => ({
  getVipTierConfig: vi.fn().mockResolvedValue({
    one_time_discount_threshold: 10000,
    unlimited_discount_threshold: 30000,
    discount_percentage: 10,
  }),
}));

const baseCustomer = {
  id: 'customer-1',
  source: 'Manual',
  assignedTo: 'Jane Doe',
  assignedDate: '2026-04-01',
  clientSince: '2026-01-01',
  province: 'Cebu',
  city: 'Cebu City',
  shopName: 'VIP Parts Center',
  contactNumber: '09170000001',
  codeDate: 'VIP2',
  dealerPriceDate: '2026-04-01',
  ishinomotoDealerSince: '2026-04-01',
  ishinomotoSignageSince: '2026-04-01',
  quota: 0,
  terms: 'COD',
  modeOfPayment: 'COD',
  courier: 'Main Branch',
  status: 'Active',
  statusDate: '2026-04-01',
  outstandingBalance: 0,
  averageMonthlyOrder: 10000,
  monthlyOrder: 32000,
  weeklyRangeTotals: [],
  dailyActivity: [],
} as any;

describe('DailyCallCustomerDetailModal', () => {
  afterEach(cleanup);

  it('shows the owner call script for the customer list and color', () => {
    render(
      <DailyCallCustomerDetailModal
        isOpen
        customer={baseCustomer}
        currentUser={null}
        onClose={() => {}}
        callScript={{ listKey: 'priority', colorKey: 'green', script: 'Good morning sir/madam!\nThank you po.', updatedAt: '', updatedByName: '' }}
      />
    );

    const panel = screen.getByTestId('customer-detail-call-script');
    expect(panel).toHaveTextContent('Priority List · Green (bought this month)');
    expect(panel).toHaveTextContent('Good morning sir/madam!');
  });

  it('hides the call script panel when no script is set', () => {
    render(<DailyCallCustomerDetailModal isOpen customer={baseCustomer} currentUser={null} onClose={() => {}} callScript={null} />);
    expect(screen.queryByTestId('customer-detail-call-script')).not.toBeInTheDocument();
  });

  it('lets staff look up the owner answer to a customer question', async () => {
    const qaFolders = [{
      id: 10,
      name: 'Pricing',
      subjects: [
        { id: 1, folderId: 10, question: 'Price is too high', answer: 'Our price includes free delivery.', attachments: [], version: 1, updatedAt: '', updatedByName: '', readAt: '' },
        { id: 2, folderId: 10, question: 'Can I have a discount?', answer: 'Discounts start at 10 pieces.', attachments: [], version: 1, updatedAt: '', updatedByName: '', readAt: '' },
      ],
    }];
    render(<DailyCallCustomerDetailModal isOpen customer={baseCustomer} currentUser={null} onClose={() => {}} qaFolders={qaFolders} />);

    fireEvent.click(within(screen.getByTestId('customer-detail-qa')).getByRole('button', { name: /What is the customer asking/ }));
    fireEvent.change(await screen.findByPlaceholderText('Search questions or answers'), { target: { value: 'pieces' } });
    expect(screen.queryByRole('button', { name: 'Price is too high' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Can I have a discount?' }));

    expect(screen.getByTestId('customer-detail-qa-answer')).toHaveTextContent('Discounts start at 10 pieces.');
  });

  it('hides the customer questions panel when the owner has no Q&A', () => {
    render(<DailyCallCustomerDetailModal isOpen customer={baseCustomer} currentUser={null} onClose={() => {}} qaFolders={[{ id: 10, name: 'Empty', subjects: [] }]} />);
    expect(screen.queryByTestId('customer-detail-qa')).not.toBeInTheDocument();
  });

  it('renders at the document level so dashboard scaling cannot shrink the popup', () => {
    render(
      <DailyCallCustomerDetailModal
        isOpen
        customer={baseCustomer}
        currentUser={null}
        onClose={() => {}}
      />
    );

    expect(screen.getByRole('dialog').parentElement?.parentElement).toBe(document.body);
  });

  it('renders above the global navigation layer', () => {
    render(
      <DailyCallCustomerDetailModal
        isOpen
        customer={baseCustomer}
        currentUser={null}
        onClose={() => {}}
      />
    );

    expect(screen.getByTestId('customer-detail-backdrop')).toHaveClass('z-[2000]');
  });

  it('shows a VIP badge beside the customer name when last month spend earns a discount', () => {
    render(
      <DailyCallCustomerDetailModal
        isOpen
        customer={{ ...baseCustomer, monthlyOrder: 0, lastMonthOrder: 31800 }}
        currentUser={null}
        onClose={() => {}}
      />
    );

    expect(screen.getByRole('heading', { name: /vip parts center/i })).toBeInTheDocument();
    expect(screen.getByAltText(/VIP Gold badge|VIP Silver badge/i)).toBeInTheDocument();
  });

  it('does not grant this month’s VIP tier from current-month purchases', () => {
    render(
      <DailyCallCustomerDetailModal
        isOpen
        customer={{ ...baseCustomer, monthlyOrder: 35000, dealerPriceGroup: 'VIP 1', lastMonthOrder: 5000 }}
        currentUser={null}
        onClose={() => {}}
      />
    );

    expect(screen.queryByAltText(/VIP Gold badge|VIP Silver badge/i)).not.toBeInTheDocument();
  });
});
