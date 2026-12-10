import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AddContactModal from '../AddContactModal';
import { ToastProvider } from '../ToastProvider';

const renderCreateModal = () =>
  render(
    <ToastProvider>
      <AddContactModal isOpen onClose={() => undefined} onSubmit={vi.fn()} mode="create" />
    </ToastProvider>
  );

const transactionTypeSelect = () =>
  screen.getByDisplayValue('Select transaction type') as HTMLSelectElement;

describe('AddContactModal VAT type', () => {
  afterEach(() => {
    cleanup();
  });

  it('marks VAT as not applicable until the customer is an Invoice customer', () => {
    renderCreateModal();

    const notApplicable = screen.getAllByDisplayValue('Not applicable');
    expect(notApplicable).toHaveLength(2);
    notApplicable.forEach((field) => expect(field).toBeDisabled());
  });

  it('defaults Invoice customers to VAT Inclusive at 12%', () => {
    renderCreateModal();

    fireEvent.change(transactionTypeSelect(), { target: { value: 'Invoice' } });

    const vatSelect = screen.getByDisplayValue('Inclusive') as HTMLSelectElement;
    expect(vatSelect).toBeEnabled();
    expect(Array.from(vatSelect.options).map((option) => option.value)).toEqual(['Inclusive', 'Exclusive']);
    expect(screen.getByDisplayValue('12')).toBeEnabled();
    expect(screen.queryByDisplayValue('Not applicable')).not.toBeInTheDocument();
  });

  it('shows a legacy Zero-Rated Invoice customer as VAT Inclusive', async () => {
    const onSubmit = vi.fn();
    render(
      <ToastProvider>
        <AddContactModal
          isOpen
          onClose={() => undefined}
          onSubmit={onSubmit}
          mode="edit"
          initialData={{
            id: 'c-1',
            company: 'Acme',
            transactionType: 'Invoice',
            vatType: 'Zero-Rated',
            vatPercentage: '12',
          } as any}
        />
      </ToastProvider>
    );

    expect(screen.getByDisplayValue('Inclusive')).toBeEnabled();
    expect(screen.queryByDisplayValue('Zero-Rated')).not.toBeInTheDocument();
  });

  it('locks VAT again when switched to Order Slip', () => {
    renderCreateModal();
    const select = transactionTypeSelect();

    fireEvent.change(select, { target: { value: 'Invoice' } });
    fireEvent.change(select, { target: { value: 'Order Slip' } });

    expect(screen.getAllByDisplayValue('Not applicable')).toHaveLength(2);
  });
});
