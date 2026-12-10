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

    expect(screen.getByDisplayValue('Inclusive')).toBeEnabled();
    expect(screen.getByDisplayValue('12')).toBeEnabled();
    expect(screen.queryByDisplayValue('Not applicable')).not.toBeInTheDocument();
  });

  it('locks VAT again when switched to Order Slip', () => {
    renderCreateModal();
    const select = transactionTypeSelect();

    fireEvent.change(select, { target: { value: 'Invoice' } });
    fireEvent.change(select, { target: { value: 'Order Slip' } });

    expect(screen.getAllByDisplayValue('Not applicable')).toHaveLength(2);
  });
});
