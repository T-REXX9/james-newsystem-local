import { describe, expect, it } from 'vitest';
import { readableDetail, readableRef, resolveStaffActivityRecordLink } from '../staffActivityRecordLink';

describe('resolveStaffActivityRecordLink', () => {
  it('opens a recognised customer in Customer Database', () => {
    expect(resolveStaffActivityRecordLink({ page: 'Daily Call Monitoring Dashboard', refno: '102026112816092253581', ref_type: 'customer' }))
      .toEqual({ tab: 'sales-database-customer-database', payload: { contactId: '102026112816092253581' } });
  });

  it('does not guess a customer from an unrecognised ID or a name', () => {
    expect(resolveStaffActivityRecordLink({ page: 'Daily Call Monitoring Dashboard', refno: '102026112816092253581' })).toBeNull();
    expect(resolveStaffActivityRecordLink({ page: 'Customer Database', refno: 'ZZ TEST SHOP' })).toBeNull();
  });

  it('opens documents by number, or by ID when only the ID is known', () => {
    expect(resolveStaffActivityRecordLink({ page: 'Invoice', refno: 'TT-1573' }))
      .toEqual({ tab: 'sales-transaction-invoice', payload: { invoiceRefNo: 'TT-1573' } });
    expect(resolveStaffActivityRecordLink({ page: 'Order Slip', refno: 'N-D39742' }))
      .toEqual({ tab: 'sales-transaction-order-slip', payload: { orderSlipRefNo: 'N-D39742' } });
    expect(resolveStaffActivityRecordLink({ page: 'Purchase Order', refno: 'PO-26346' }))
      .toEqual({ tab: 'warehouse-purchasing-purchase-order', payload: { poRefNo: 'PO-26346' } });
    expect(resolveStaffActivityRecordLink({ page: 'Sales Order', refno: '1930000000000000999', detail: 'ID: 1930000000000000999' }))
      .toEqual({ tab: 'sales-transaction-sales-order', payload: { orderId: '1930000000000000999' } });
    expect(resolveStaffActivityRecordLink({ page: 'Sales Inquiry', refno: 'INQ26-21428', detail: 'ID: 26120304102498831468825' }))
      .toEqual({ tab: 'sales-transaction-sales-inquiry', payload: { inquiryId: '26120304102498831468825' } });
  });

  it('uses the server-found ID for a document number', () => {
    expect(resolveStaffActivityRecordLink({ page: 'Sales Inquiry', refno: 'INQ26-21428', record_id: '261210023042622313146102' }))
      .toEqual({ tab: 'sales-transaction-sales-inquiry', payload: { inquiryId: '261210023042622313146102' } });
  });

  it('gives no link without a usable reference', () => {
    expect(resolveStaffActivityRecordLink({ page: 'Sales Order', refno: 'NSO-49502' })).toBeNull();
    expect(resolveStaffActivityRecordLink({ page: 'Daily Collection Entry', refno: 'Reference unavailable' })).toBeNull();
    expect(resolveStaffActivityRecordLink({ page: 'Product Database', refno: 'CODE-1' })).toBeNull();
  });
});

describe('readable text', () => {
  it('hides internal IDs and the ID echo', () => {
    expect(readableRef('102026112816092253581')).toBe('');
    expect(readableRef('102026112816092253581', 'ABC Motors')).toBe('ABC Motors');
    expect(readableRef('NSO-49502')).toBe('NSO-49502');
    expect(readableDetail('ID: 102026112816092253581')).toBe('');
    expect(readableDetail('Juan Dela Cruz - ID: 9')).toBe('Juan Dela Cruz');
    expect(readableDetail('ABC Motors - ID: 1', ['ABC Motors'])).toBe('');
  });
});

describe('exact links from the server', () => {
  it('prefers the server link: Call Report tab at the exact message', () => {
    const link = { tab: 'home', payload: { contactId: 'C1', detailTab: 'sales-report', activityRef: '8650' } };
    expect(resolveStaffActivityRecordLink({ page: 'Daily Call Monitoring Dashboard', refno: 'C1', link })).toEqual(link);
  });

  it('gives no link when the server found the record gone, instead of guessing by number', () => {
    expect(resolveStaffActivityRecordLink({ page: 'Sales Return Entry', refno: 'CM26-1597', link: false })).toBeNull();
    expect(resolveStaffActivityRecordLink({ page: 'Order Slip', refno: 'N-D26264', link: false })).toBeNull();
  });

  it('hides row IDs and payment-line IDs from the text', () => {
    expect(readableRef('13')).toBe('');
    expect(readableRef('DCR-01253')).toBe('DCR-01253');
    expect(readableDetail('Payment line 40709')).toBe('');
    expect(readableDetail('merge=23 survivor=132025090504133161321 duplicate=12202512281108581787')).toBe('');
  });
});
