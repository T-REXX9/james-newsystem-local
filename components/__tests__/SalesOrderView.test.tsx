import React from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SalesOrderView from '../SalesOrderView';
import { ToastProvider } from '../ToastProvider';

const html2canvasMock = vi.hoisted(() => vi.fn());
const getAllSalesOrdersMock = vi.fn();
const getSalesOrderMock = vi.fn();
const convertToDocumentMock = vi.fn();
const updateSalesOrderMock = vi.fn();
const recalculateSalesOrderVipDiscountMock = vi.fn();
const fetchContactsMock = vi.fn();
const fetchContactByIdMock = vi.fn();
const fetchProfilesMock = vi.fn();
const getLedgerMock = vi.fn();
const getVipTierConfigMock = vi.fn();
const fetchCouriersMock = vi.fn();

vi.mock('html2canvas', () => ({
  default: (...args: any[]) => html2canvasMock(...args),
}));

vi.mock('../../services/salesOrderLocalApiService', () => ({
  confirmSalesOrder: vi.fn(),
  convertToDocument: (...args: any[]) => convertToDocumentMock(...args),
  getSalesOrder: (...args: any[]) => getSalesOrderMock(...args),
  getAllSalesOrders: (...args: any[]) => getAllSalesOrdersMock(...args),
  syncDocumentPolicyState: vi.fn(),
  unpostSalesOrder: vi.fn(),
  recalculateSalesOrderVipDiscount: (...args: any[]) => recalculateSalesOrderVipDiscountMock(...args),
  updateSalesOrder: (...args: any[]) => updateSalesOrderMock(...args),
}));

vi.mock('../../services/courierLocalApiService', () => ({
  fetchCouriers: (...args: any[]) => fetchCouriersMock(...args),
}));

vi.mock('../../services/customerDatabaseLocalApiService', () => ({
  fetchContacts: (...args: any[]) => fetchContactsMock(...args),
  fetchContactById: (...args: any[]) => fetchContactByIdMock(...args),
}));

const getLocalAuthSessionMock = vi.hoisted(() =>
  vi.fn(() => ({
    userProfile: {
      id: 'user-1',
      role: 'Sales Agent',
      action_permissions: {
        global: {
          can_view: true,
          can_approve: true,
          can_add: true,
          can_edit: true,
          can_delete: true,
          can_post: true,
          can_unpost: true,
        },
        can_backdate: false,
      },
    },
  }))
);

vi.mock('../../services/localAuthService', () => ({
  getLocalAuthSession: () => getLocalAuthSessionMock(),
}));

vi.mock('../../services/salesDocumentDateService', () => ({
  cascadeSalesDocumentDate: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../services/localDataService', () => ({
  dispatchWorkflowNotification: vi.fn(),
  fetchProfiles: (...args: any[]) => fetchProfilesMock(...args),
}));

vi.mock('../../services/customerLedgerService', () => ({
  customerLedgerService: { getLedger: (...args: any[]) => getLedgerMock(...args) },
}));

vi.mock('../../services/vipTierSettingsService', () => ({
  getVipTierConfig: (...args: any[]) => getVipTierConfigMock(...args),
}));

vi.mock('../../services/notificationLocalApiService', () => ({
  dispatchWorkflowNotification: vi.fn().mockResolvedValue(undefined),
  markNotificationsAsReadByEntityKey: vi.fn(),
  resolveNotificationUserId: vi.fn().mockResolvedValue(null),
}));

const makeOrder = (overrides: Record<string, any> = {}) => ({
  id: overrides.id || 'order-1',
  order_no: overrides.order_no || 'SO-1',
  inquiry_id: '',
  contact_id: overrides.contact_id || 'contact-1',
  sales_date: overrides.sales_date || '2026-01-01',
  sales_person: overrides.sales_person || 'Sales Rep',
  delivery_address: '',
  reference_no: overrides.reference_no || '',
  customer_reference: '',
  send_by: '',
  price_group: 'gold',
  credit_limit: 0,
  terms: '',
  promise_to_pay: '',
  po_number: '',
  remarks: '',
  inquiry_type: '',
  urgency: '',
  urgency_date: '',
  grand_total: 0,
  status: overrides.status || 'Submitted',
  approved_by: '',
  approved_at: '',
  created_by: '',
  created_at: overrides.created_at || overrides.sales_date || '2026-01-01',
  updated_at: '',
  is_deleted: false,
  items: [],
  ...overrides,
});

describe('SalesOrderView', () => {
  const renderView = (props: React.ComponentProps<typeof SalesOrderView> = {}) =>
    render(
      <ToastProvider>
        <SalesOrderView {...props} />
      </ToastProvider>
    );

  beforeEach(() => {
    vi.clearAllMocks();
    getLocalAuthSessionMock.mockReturnValue({
      userProfile: {
        id: 'user-1',
        role: 'Sales Agent',
        action_permissions: {
          global: {
            can_view: true,
            can_approve: true,
            can_add: true,
            can_edit: true,
            can_delete: true,
            can_post: true,
            can_unpost: true,
          },
          can_backdate: false,
        },
      },
    });
    html2canvasMock.mockResolvedValue({
      toBlob: (callback: BlobCallback) => callback(new Blob(['jpeg-data'], { type: 'image/jpeg' })),
    });
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: Promise.resolve() },
    });
    URL.createObjectURL = vi.fn(() => 'blob:sales-order-jpeg');
    URL.revokeObjectURL = vi.fn();
    fetchProfilesMock.mockResolvedValue([]);
    fetchContactByIdMock.mockResolvedValue(null);
    getSalesOrderMock.mockResolvedValue(null);
    convertToDocumentMock.mockResolvedValue(null);
    getLedgerMock.mockResolvedValue({ metrics: { ishinomoto_sales: 7800, monthly_sales: 29460 } });
    getVipTierConfigMock.mockResolvedValue({
      one_time_discount_threshold: 10000,
      unlimited_discount_threshold: 30000,
      discount_percentage: 10,
    });
    fetchCouriersMock.mockResolvedValue({ items: [{ id: 'courier-1', name: 'LBC Express' }] });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows unfiltered sales orders newest to oldest by default', async () => {
    getAllSalesOrdersMock.mockResolvedValue([
      makeOrder({ id: 'old-order', order_no: 'SO-1', sales_date: '2026-01-05' }),
      makeOrder({ id: 'new-order', order_no: 'SO-11', sales_date: '2026-04-08' }),
      makeOrder({ id: 'middle-order', order_no: 'SO-7', sales_date: '2026-03-20' }),
    ]);

    fetchContactsMock.mockResolvedValue([
      {
        id: 'contact-1',
        company: 'Acme Corp',
        transactionType: 'Invoice',
      },
    ]);

    renderView();

    const newest = await screen.findByText('SO-11');
    const middle = await screen.findByText('SO-7');
    const oldest = await screen.findByText('SO-1');

    expect(newest.compareDocumentPosition(middle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(middle.compareDocumentPosition(oldest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(getAllSalesOrdersMock).toHaveBeenCalledWith({});
  });

  it('opens the linked Sales Inquiry for edits, matching the legacy Sales Order flow', async () => {
    const user = userEvent.setup();
    const order = makeOrder({ id: 'editable-order', order_no: 'SO-EDIT', inquiry_id: 'inq-1', items: [{ id: 'line-1', item_id: 'product-1', item_code: 'SKU-1', qty: 1, unit_price: 100, remark: '' }] });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);
    const onNavigate = vi.fn();
    window.addEventListener('workflow:navigate', onNavigate);

    renderView({ initialOrderId: order.id });

    await screen.findByDisplayValue('SO-EDIT');
    await user.click(screen.getByRole('button', { name: /^edit$/i }));

    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.objectContaining({ tab: 'sales-transaction-sales-inquiry', payload: { inquiryId: 'inq-1' } }) }));
    expect(screen.queryByLabelText('Quantity for SKU-1')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^save send by$/i })).not.toBeInTheDocument();
    window.removeEventListener('workflow:navigate', onNavigate);
  });

  it('does not offer Sales Inquiry editing until the linked Invoice or Order Slip is unposted', async () => {
    const order = makeOrder({ id: 'posted-document-order', order_no: 'SO-LOCKED', inquiry_id: 'inq-1', invoice_no: 'INV-1', is_editable: false, items: [{ id: 'line-1', item_id: 'product-1', item_code: 'SKU-1', qty: 1, unit_price: 100, remark: '' }] });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);

    renderView({ initialOrderId: order.id });

    await screen.findByDisplayValue('SO-LOCKED');
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
  });

  it('keeps every Sales Order list column visible without desktop horizontal scrolling', async () => {
    getAllSalesOrdersMock.mockResolvedValue([makeOrder()]);
    fetchContactsMock.mockResolvedValue([
      { id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' },
    ]);

    renderView();

    await screen.findByText('SO-1');

    const list = screen.getByTestId('sales-order-list');
    expect(list).toHaveClass('overflow-x-auto', 'lg:overflow-x-hidden');
    expect(list.querySelectorAll('table')).toHaveLength(1);
    expect(list.querySelector('table')).toHaveClass('min-w-[1100px]', 'lg:min-w-0');
    ['Date', 'Customer', 'SI No.', 'SO No.', 'Transaction No.', 'Sales Agent', 'Status'].forEach((heading) => {
      expect(within(list).getByText(heading)).toBeVisible();
    });
  });

  it('keeps the Sales Transaction conversion available for an order generated from an inquiry', async () => {
    const user = userEvent.setup();
    const order = makeOrder({ id: 'inquiry-order', order_no: 'SO-INQUIRY', inquiry_id: 'inq-1', status: 'Submitted' });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);
    convertToDocumentMock.mockResolvedValue({ id: 'invoice-1', invoice_no: 'INV-1' });

    renderView({ initialOrderId: order.id });

    await screen.findByDisplayValue('SO-INQUIRY');
    await user.click(screen.getByRole('button', { name: 'Generate Sales Transaction' }));
    await screen.findByText('Convert to Document');
    await user.click(screen.getByRole('button', { name: 'Convert' }));

    await waitFor(() => expect(convertToDocumentMock).toHaveBeenCalledWith(order.id));
  });

  it('recalculates VIP for a selected inquiry-linked order and refreshes the displayed values', async () => {
    const user = userEvent.setup();
    const order = makeOrder({ id: 'legacy-vip-order', order_no: 'SO-LEGACY-VIP', inquiry_id: 'inq-legacy' });
    const updated = makeOrder({
      ...order,
      vip_applied: true,
      vip_tier: 'silver',
      vip_percentage: 10,
      vip_discount_amount: 100,
      total_to_pay: 900,
      grand_total: 1000,
    });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    recalculateSalesOrderVipDiscountMock.mockResolvedValue(updated);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);

    renderView({ initialOrderId: order.id });

    await screen.findByDisplayValue('SO-LEGACY-VIP');
    await user.click(screen.getByRole('button', { name: 'Recalculate VIP Discount' }));
    await screen.findByText('Recalculate VIP Discount', { selector: 'h2' });
    await user.click(screen.getByRole('button', { name: 'Recalculate' }));

    await waitFor(() => expect(recalculateSalesOrderVipDiscountMock).toHaveBeenCalledWith(order.id));
    expect(await screen.findByText('VIP discount recalculated')).toBeVisible();
    await waitFor(() => expect(screen.getByText('100.00')).toBeVisible());
  });

  it('disables VIP recalculation when an order already has a linked invoice', async () => {
    const order = makeOrder({
      id: 'invoiced-vip-order',
      inquiry_id: 'inq-legacy',
      invoice_no: 'INV-LOCKED',
      is_editable: false,
    });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp' }]);

    renderView({ initialOrderId: order.id });

    const button = await screen.findByRole('button', { name: 'Recalculate VIP Discount' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Unpost the linked order slip or invoice before recalculating.');
  });

  it('shows the customer summary bar with the Sales Inquiry metrics', async () => {
    const order = makeOrder({ id: 'summary-order', order_no: 'SO-SUMMARY', sales_date: '2026-09-09' });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    const customer = {
      id: 'contact-1',
      company: 'Acme Corp',
      transactionType: 'Invoice',
      customerSince: '2013-06-01',
      creditLimit: 50000,
      terms: '90DAYS PDC',
      balance: 4556911.24,
      priceCode: 'VIP 1',
      discountCode: 'vip gold',
      preferredBrand: 'ishinomoto',
    };
    fetchContactsMock.mockResolvedValue([customer]);
    fetchContactByIdMock.mockResolvedValue(customer);

    renderView({ initialOrderId: order.id });

    const summary = await screen.findByTestId('sales-order-customer-summary');
    const currentMonthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'Asia/Manila' }).format(new Date());
    ['Ishinomoto Sales', 'VIP Silver remaining', 'VIP Gold remaining', `Total Sales for ${currentMonthLabel}`, 'Customer Since', 'Credit Limit', 'Terms', 'Balance', 'Price Code', 'Discount Code', 'Preferred Brand'].forEach((label) => {
      expect(within(summary).getByText(label)).toBeVisible();
    });
    await waitFor(() => expect(within(summary).getByText('₱7,800')).toBeVisible());
    expect(within(summary).getByText('₱29,460')).toBeVisible();
    expect(within(summary).getByText('1/JUN/2013')).toBeVisible();
    expect(within(summary).getByText('VIP 1')).toBeVisible();
    expect(within(summary).getByText('vip gold')).toBeVisible();
    expect(within(summary).getByText('Ishinomoto')).toBeVisible();
    expect(getLedgerMock).toHaveBeenCalledWith('contact-1', { reportType: 'summary', dateType: 'all' });
  });

  it('renders sales order dates in Manila time for timestamps near midnight', async () => {
    const order = makeOrder({
      id: 'manila-date-order',
      order_no: 'SO-MANILA-DATE',
      sales_date: '2026-09-08T16:30:00Z',
    });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp' }]);
    fetchContactByIdMock.mockResolvedValue({ id: 'contact-1', company: 'Acme Corp' });

    renderView({ initialOrderId: order.id });

    expect(await screen.findByDisplayValue('9/SEP/2026')).toBeVisible();
  });

  it('loads the redirected sales order even when it is not present in the initial list page', async () => {
    getAllSalesOrdersMock.mockResolvedValue([
        {
          id: 'other-order',
          order_no: 'SO-OTHER',
          inquiry_id: '',
          contact_id: 'contact-1',
          sales_date: '2026-02-01',
          sales_person: 'Other Rep',
          delivery_address: '',
          reference_no: '',
          customer_reference: '',
          send_by: '',
          price_group: '',
          credit_limit: 0,
          terms: '',
          promise_to_pay: '',
          po_number: '',
          remarks: '',
          inquiry_type: '',
          urgency: '',
          urgency_date: '',
          grand_total: 0,
          status: 'Submitted',
          approved_by: '',
          approved_at: '',
          created_by: '',
          created_at: '',
          updated_at: '',
          is_deleted: false,
          items: [],
        },
      ]);

    getSalesOrderMock.mockImplementation(async (id: string) => ({
      id,
      order_no: 'SO-TARGET',
      inquiry_id: 'inq-1',
      contact_id: 'contact-1',
      sales_date: '2026-03-13',
      sales_person: 'Redirect Rep',
      delivery_address: 'Target Address',
      reference_no: 'REF-1',
      customer_reference: 'REF-1',
      send_by: '',
    price_group: 'gold',
      credit_limit: 0,
      terms: 'VIP2',
      promise_to_pay: '',
      po_number: '',
      remarks: '',
      inquiry_type: '',
      urgency: '',
      urgency_date: '',
      grand_total: 10.5,
      status: 'Submitted',
      approved_by: '',
      approved_at: '',
      created_by: '',
      created_at: '',
      updated_at: '',
      is_deleted: false,
      items: [],
    }));

    fetchContactsMock.mockResolvedValue([
      {
        id: 'contact-1',
        company: 'Acme Corp',
        transactionType: 'Invoice',
      },
    ]);
    fetchContactByIdMock.mockResolvedValue({
      id: 'contact-1',
      company: 'Acme Corp',
      transactionType: 'Invoice',
    });

    renderView({ initialOrderId: 'target-order' });

    await waitFor(() => {
      expect(getSalesOrderMock).toHaveBeenCalledWith('target-order');
    });

    await waitFor(() => {
      expect(screen.getByDisplayValue('SO-TARGET')).toBeInTheDocument();
    });
  });

  it('exports the sales order print layout as a JPEG', async () => {
    const user = userEvent.setup();
    getAllSalesOrdersMock.mockResolvedValue([
      makeOrder({ id: 'target-order', order_no: 'SO-TARGET', grand_total: 10.5 }),
    ]);
    getSalesOrderMock.mockResolvedValue(makeOrder({ id: 'target-order', order_no: 'SO-TARGET', grand_total: 10.5 }));
    fetchContactsMock.mockResolvedValue([
      {
        id: 'contact-1',
        company: 'Acme Corp',
        transactionType: 'Invoice',
      },
    ]);

    renderView({ initialOrderId: 'target-order' });

    await screen.findByDisplayValue('SO-TARGET');
    await user.click(screen.getByRole('button', { name: /export jpeg/i }));

    await waitFor(() => expect(html2canvasMock).toHaveBeenCalledTimes(1));
    const [capturedElement, options] = html2canvasMock.mock.calls[0];
    expect(capturedElement).toHaveTextContent('SALES ORDER');
    expect(capturedElement).toHaveTextContent('SO No.:');
    expect(capturedElement).toHaveTextContent('SO-TARGET');
    expect(capturedElement).not.toHaveTextContent('TND OPC');
    expect(capturedElement).not.toHaveTextContent('Filtered By:');
    expect(options.backgroundColor).toBe('#ffffff');
    expect(options.width).toBeGreaterThan(0);
    expect(options.height).toBeGreaterThan(0);
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:sales-order-jpeg');
  });

  it('shows the informational over-credit warning when balance exceeds credit limit', async () => {
    getAllSalesOrdersMock.mockResolvedValue([
      {
        id: 'target-order',
        order_no: 'SO-TARGET',
        inquiry_id: '',
        contact_id: 'contact-1',
        sales_date: '2026-03-13',
        sales_person: 'Redirect Rep',
        delivery_address: 'Target Address',
        reference_no: 'REF-1',
        customer_reference: 'REF-1',
        send_by: '',
        price_group: 'gold',
        credit_limit: 10000,
        terms: 'VIP2',
        promise_to_pay: '',
        po_number: '',
        remarks: '',
        inquiry_type: '',
        urgency: '',
        urgency_date: '',
        grand_total: 10.5,
        status: 'Submitted',
        approved_by: '',
        approved_at: '',
        created_by: '',
        created_at: '2026-03-13',
        updated_at: '',
        is_deleted: false,
        items: [],
      },
    ]);

    getSalesOrderMock.mockResolvedValue({
      id: 'target-order',
      order_no: 'SO-TARGET',
      inquiry_id: '',
      contact_id: 'contact-1',
      sales_date: '2026-03-13',
      sales_person: 'Redirect Rep',
      delivery_address: 'Target Address',
      reference_no: 'REF-1',
      customer_reference: 'REF-1',
      send_by: '',
      price_group: 'gold',
      credit_limit: 10000,
      terms: 'VIP2',
      promise_to_pay: '',
      po_number: '',
      remarks: '',
      inquiry_type: '',
      urgency: '',
      urgency_date: '',
      grand_total: 10.5,
      status: 'Submitted',
      approved_by: '',
      approved_at: '',
      created_by: '',
      created_at: '2026-03-13',
      updated_at: '',
      is_deleted: false,
      items: [],
    });

    fetchContactsMock.mockResolvedValue([
      {
        id: 'contact-1',
        company: 'Acme Corp',
        transactionType: 'Invoice',
        balance: 15000,
        creditLimit: 10000,
      },
    ]);
    fetchContactByIdMock.mockResolvedValue({
      id: 'contact-1',
      company: 'Acme Corp',
      transactionType: 'Invoice',
      balance: 15000,
      creditLimit: 10000,
    });

    renderView({ initialOrderId: 'target-order' });

    expect(await screen.findByText(/balance exceeds credit limit\./i)).toHaveTextContent(/does not block the sales order flow/i);
  });

  it('lets a non-approver generate the next document from a submitted sales order', async () => {
    const user = userEvent.setup();
    const order = makeOrder({ id: 'submitted-order', order_no: 'SO-SUBMITTED', status: 'Submitted' });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([
      { id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' },
    ]);
    fetchContactByIdMock.mockResolvedValue({
      id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice',
    });

    renderView({ initialOrderId: order.id });

    await screen.findByDisplayValue('SO-SUBMITTED');
    expect(screen.queryByText(/waiting for an assigned approver/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /generate sales transaction/i }));
    expect(screen.getByRole('button', { name: /^convert$/i })).toBeInTheDocument();
  });

  it('keeps the sales date read-only without Backdated posting (previously locked page)', async () => {
    getLocalAuthSessionMock.mockReturnValue({
      userProfile: {
        id: 'agent-1',
        role: 'Sales Agent',
        action_permissions: {
          global: {
            can_view: true,
            can_approve: true,
            can_edit: true,
            can_add: true,
            can_delete: true,
            can_post: true,
            can_unpost: true,
          },
          can_backdate: false,
        },
      },
    });
    const order = makeOrder({ id: 'date-order', order_no: 'SO-DATE', status: 'Submitted', sales_date: '2026-03-13' });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);
    fetchContactByIdMock.mockResolvedValue({ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' });

    renderView({ initialOrderId: order.id });
    await screen.findByDisplayValue('SO-DATE');

    expect(document.querySelectorAll('input[type="date"]').length).toBe(0);
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
  });

  it('unlocks the sales date with Backdated posting and Edit', async () => {
    getLocalAuthSessionMock.mockReturnValue({
      userProfile: {
        id: 'agent-1',
        role: 'Sales Agent',
        action_permissions: {
          global: {
            can_view: true,
            can_approve: true,
            can_edit: true,
            can_add: true,
            can_delete: true,
            can_post: true,
            can_unpost: true,
          },
          can_backdate: true,
        },
      },
    });
    const order = makeOrder({ id: 'date-order', order_no: 'SO-DATE', status: 'Submitted', sales_date: '2026-03-13' });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);
    fetchContactByIdMock.mockResolvedValue({ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' });

    renderView({ initialOrderId: order.id });
    await screen.findByDisplayValue('SO-DATE');

    await waitFor(() => {
      const dateInputs = Array.from(document.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
      expect(dateInputs.length).toBeGreaterThan(0);
      expect(dateInputs.some((input) => input.value === '2026-03-13')).toBe(true);
    });
    expect(screen.getByRole('button', { name: /^save sales date$/i })).toBeInTheDocument();
  });

  it('saves an edited Send By value for an editable order', async () => {
    const user = userEvent.setup();
    const order = makeOrder({ id: 'sendby-order', order_no: 'SO-SENDBY', status: 'Pending', send_by: '' });
    getAllSalesOrdersMock.mockResolvedValue([order]);
    getSalesOrderMock.mockResolvedValue(order);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);
    fetchContactByIdMock.mockResolvedValue({ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' });
    updateSalesOrderMock.mockResolvedValue({ ...order, send_by: 'LBC Express' });

    renderView({ initialOrderId: order.id });
    await screen.findByDisplayValue('SO-SENDBY');

    await waitFor(() => {
      expect(fetchCouriersMock).toHaveBeenCalled();
    });

    const saveSendByButton = screen.getByRole('button', { name: /^save send by$/i });
    expect(saveSendByButton).toBeDisabled();

    const sendBySelectTrigger = screen.getByRole('button', { name: /select\.\.\./i });
    await user.click(sendBySelectTrigger);
    await user.click(await screen.findByRole('button', { name: 'LBC Express' }));

    expect(saveSendByButton).toBeEnabled();
    await user.click(saveSendByButton);

    await waitFor(() => {
      expect(updateSalesOrderMock).toHaveBeenCalledWith('sendby-order', { send_by: 'LBC Express' });
    });
  });

  it('refreshes the linked order after its inquiry is saved', async () => {
    const originalOrder = makeOrder({ id: 'linked-order', order_no: 'SO-LINKED', inquiry_id: 'inq-1' });
    const refreshedOrder = { ...originalOrder, order_no: 'SO-LINKED-UPDATED' };
    getAllSalesOrdersMock.mockResolvedValue([originalOrder]);
    getSalesOrderMock.mockResolvedValueOnce(originalOrder).mockResolvedValueOnce(refreshedOrder);
    fetchContactsMock.mockResolvedValue([{ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' }]);
    fetchContactByIdMock.mockResolvedValue({ id: 'contact-1', company: 'Acme Corp', transactionType: 'Invoice' });

    renderView({ initialOrderId: originalOrder.id });
    await screen.findByDisplayValue('SO-LINKED');
    getSalesOrderMock.mockResolvedValue(refreshedOrder);

    window.dispatchEvent(new CustomEvent('inquiry:updated', { detail: { salesOrderId: originalOrder.id } }));

    expect(await screen.findByDisplayValue('SO-LINKED-UPDATED')).toBeInTheDocument();
  });
});
