import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import DiscountRemarks from '../DiscountRemarks';
import InvoicePrintPreview from '../InvoicePrintPreview';
import OrderSlipPrintPreview from '../OrderSlipPrintPreview';
import SalesInquiryPrintPreview from '../SalesInquiryPrintPreview';
import SalesOrderPrintPreview from '../SalesOrderPrintPreview';

vi.mock('lucide-react', () => ({ Printer: () => null, XCircle: () => null }));

const LINE = '2026-12-22 14:05:10 | Dana Cruz | VIP Gold discount removed: 10% PHP 100.00 to None | Reason: no reason given';

const document = {
  id: 'd-1', inquiry_no: 'INQ26-1', order_no: 'NSO-1', slip_no: 'N-D1', invoice_no: 'T-1', order_id: 'so-1', contact_id: 'c-1',
  sales_date: '2026-12-22', sales_time: '10:00', sales_person: 'Jane', delivery_address: 'Taguig', reference_no: 'REF-1', customer_reference: '',
  send_by: '', price_group: 'vip 1', credit_limit: 0, terms: '30 days', promise_to_pay: '', po_number: '', remarks: 'Handle with care',
  discount_remarks: LINE, inquiry_type: '', urgency: '', grand_total: 1000, status: 'draft', created_by: '1', created_at: '2026-12-22',
  items: [{ id: 'i-1', item_id: 'p-1', qty: 1, part_no: 'PN-1', item_code: 'IC-1', location: '', description: 'Widget', unit_price: 1000, amount: 1000, remark: '' }],
};
const customer = { id: 'c-1', company: 'Test Customer', address: 'Taguig', terms: '30 days' };

describe('Discount remarks', () => {
  afterEach(cleanup);

  it('shows the history read-only', () => {
    render(<DiscountRemarks value={LINE} labelClassName="" />);
    const field = screen.getByLabelText('Discount remarks:') as HTMLTextAreaElement;
    expect(field.value).toBe(LINE);
    expect(field.readOnly).toBe(true);
  });

  it('says so when no discount was recorded', () => {
    render(<DiscountRemarks value="" labelClassName="" />);
    expect(screen.getByPlaceholderText('No discount recorded')).toBeInTheDocument();
  });

  it('is hidden when the order screen itself is printed or exported as an image', () => {
    const { container } = render(<DiscountRemarks value={LINE} labelClassName="" />);
    expect(container.firstElementChild).toHaveClass('print:hidden');
    expect(container.firstElementChild).toHaveAttribute('data-jpeg-export-ignore');
  });

  it.each([
    ['Sales Inquiry', SalesInquiryPrintPreview, 'inquiry'],
    ['Sales Order', SalesOrderPrintPreview, 'order'],
    ['Order Slip', OrderSlipPrintPreview, 'orderSlip'],
    ['Invoice', InvoicePrintPreview, 'invoice'],
  ])('is not on the %s printout, which is also the exported JPEG', (_name, Preview, prop) => {
    const Component = Preview as unknown as React.ComponentType<Record<string, unknown>>;
    render(<Component {...{ [prop]: document }} customer={customer} items={document.items} onClose={() => undefined} />);
    expect(window.document.body.textContent).toContain('IC-1');
    expect(window.document.body.innerHTML).not.toContain('Dana Cruz');
    expect(window.document.body.innerHTML.toLowerCase()).not.toContain('discount remarks');
  });

  it('is read by the four order screens only, so no report, export, message or statement can carry it', () => {
    const sources = {
      ...import.meta.glob('../*.tsx', { query: '?raw', import: 'default', eager: true }),
      ...import.meta.glob('../*/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
      ...import.meta.glob('../../services/**/*.ts', { query: '?raw', import: 'default', eager: true }),
      ...import.meta.glob('../../utils/**/*.ts', { query: '?raw', import: 'default', eager: true }),
    } as Record<string, string>;
    const users = Object.keys(sources)
      .filter((path) => !path.includes('.test.') && sources[path].includes('discount_remarks'))
      .map((path) => path.split('/').pop())
      .sort();
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    expect(users).toEqual([
      'InvoiceView.tsx', 'OrderSlipView.tsx', 'SalesInquiryView.tsx', 'SalesOrderView.tsx',
      'invoiceLocalApiService.ts', 'orderSlipLocalApiService.ts', 'salesInquiryLocalApiService.ts', 'salesOrderLocalApiService.ts',
    ]);
  });
});
