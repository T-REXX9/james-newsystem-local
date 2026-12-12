import React, { useState } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IncidentOrderPartsPicker, {
  EMPTY_INCIDENT_ORDER_PICKER,
  IncidentOrderPickerState,
  toIncidentOrderSelection,
  validateIncidentOrderPicker,
} from '../IncidentOrderPartsPicker';

const fetchOrdersMock = vi.fn();
const fetchLinesMock = vi.fn();

vi.mock('../../services/dailyCallCustomerDetailService', () => ({
  fetchIncidentOrders: (...args: unknown[]) => fetchOrdersMock(...args),
  fetchIncidentOrderLines: (...args: unknown[]) => fetchLinesMock(...args),
}));

const order = { type: 'order_slip' as const, refno: 'dr-1', doc_no: 'D24116', date: '2026-08-30' };
const lines = [
  { source_item_id: '1', linv_refno: 'inv-1', item_code: 'IC-1', part_no: 'PN-100', brand: 'DENSO', description: 'Injector', unit_price: 100, unit: 'PC', qty: 4 },
  { source_item_id: '2', linv_refno: 'inv-2', item_code: 'IC-2', part_no: 'PN-200', brand: '', description: 'Nozzle', unit_price: 50, unit: 'PC', qty: 1 },
];

describe('validateIncidentOrderPicker', () => {
  it('requires an order, parts when asked, and quantities within the ordered qty', () => {
    expect(validateIncidentOrderPicker(EMPTY_INCIDENT_ORDER_PICKER, true)).toMatch(/order ref #/);
    expect(validateIncidentOrderPicker({ order, lines, picked: {} }, true)).toMatch(/at least one affected part/);
    expect(validateIncidentOrderPicker({ order, lines, picked: {} }, false)).toBe('');
    expect(validateIncidentOrderPicker({ order, lines, picked: { 'inv-1|IC-1': '0' } }, true)).toMatch(/Enter the affected quantity for PN-100/);
    expect(validateIncidentOrderPicker({ order, lines, picked: { 'inv-1|IC-1': '5' } }, true)).toMatch(/cannot be more than the 4 ordered/);
    expect(validateIncidentOrderPicker({ order, lines, picked: { 'inv-1|IC-1': '4', 'inv-2|IC-2': '1' } }, true)).toBe('');
  });

  it('builds the API selection from picked lines only', () => {
    expect(toIncidentOrderSelection({ order, lines, picked: { 'inv-2|IC-2': '1' } })).toEqual({
      order: { type: 'order_slip', refno: 'dr-1' },
      items: [{ linv_refno: 'inv-2', item_code: 'IC-2', quantity: 1 }],
    });
    expect(toIncidentOrderSelection(EMPTY_INCIDENT_ORDER_PICKER)).toBeNull();
  });
});

describe('IncidentOrderPartsPicker', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  const Harness = ({ initial = EMPTY_INCIDENT_ORDER_PICKER, onState }: { initial?: IncidentOrderPickerState; onState?: (state: IncidentOrderPickerState) => void }) => {
    const [state, setState] = useState(initial);
    return (
      <IncidentOrderPartsPicker
        contactId="contact-1"
        value={state}
        onChange={(next) => {
          setState(next);
          onState?.(next);
        }}
        requireParts
        initialPicked={{ 'inv-1|IC-1': '2' }}
      />
    );
  };

  it('picks an order, loads its lines and lets several parts be marked', async () => {
    fetchOrdersMock.mockResolvedValue([order]);
    fetchLinesMock.mockResolvedValue(lines);
    const states: IncidentOrderPickerState[] = [];
    const user = userEvent.setup();

    render(<Harness onState={(state) => states.push(state)} />);

    await user.click(screen.getByRole('button', { name: /Select the DR \/ Invoice/ }));
    await user.click(await screen.findByRole('button', { name: /DR D24116/ }));

    expect(await screen.findByText('PN-100')).toBeInTheDocument();
    expect(fetchLinesMock).toHaveBeenCalledWith('contact-1', 'order_slip', 'dr-1');
    // The report's existing parts come back pre-ticked.
    expect(screen.getByRole('checkbox', { name: 'Affected part PN-100' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Affected part PN-200' }));

    await waitFor(() => {
      const last = states[states.length - 1];
      expect(toIncidentOrderSelection(last)?.items).toEqual([
        { linv_refno: 'inv-1', item_code: 'IC-1', quantity: 2 },
        { linv_refno: 'inv-2', item_code: 'IC-2', quantity: 1 },
      ]);
    });
  });
});
