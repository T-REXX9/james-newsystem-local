import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SalesDevelopmentReportDataView from '../SalesDevelopmentReportFilterView';
import InquiryDetailsModal from '../InquiryDetailsModal';
import { getSalesDevelopmentDemandSummaryLocal, getSalesDevelopmentReportDataLocal } from '../../services/salesDevelopmentReportLocalApiService';
import { formatDate } from '../../utils/formatUtils';

vi.mock('../../services/salesDevelopmentReportLocalApiService', () => ({
  getSalesDevelopmentReportDataLocal: vi.fn(),
  getSalesDevelopmentDemandSummaryLocal: vi.fn(),
}));

const reportDataMock = vi.mocked(getSalesDevelopmentReportDataLocal);
const demandSummaryMock = vi.mocked(getSalesDevelopmentDemandSummaryLocal);

afterEach(cleanup);

describe('Sales Development Report record actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reportDataMock.mockResolvedValue([{
      id: 'item-1',
      inquiry_id: 'inq-ref-1',
      inquiry_no: 'INQ-1',
      customer_company: 'Acme',
      sales_person: 'Melson',
      sales_date: '2026-10-02',
      part_no: 'PART-1',
      item_code: 'ITEM-1',
      description: 'Sample item',
      qty: 2,
      unit_price: 50,
      amount: 100,
      remark: 'OnStock',
    }]);
    demandSummaryMock.mockResolvedValue([]);
  });

  it('routes the inquiry action to the matching Sales Inquiry record', async () => {
    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    render(
      <SalesDevelopmentReportDataView
        dateFrom="2026-10-01"
        dateTo="2026-10-05"
        reportCategory="not_purchase"
        onBack={vi.fn()}
      />,
    );

    const recordAction = await screen.findByRole('link', { name: 'Open inquiry INQ-1' });
    expect(recordAction).toHaveAttribute('href', '#/sales-transaction-sales-inquiry?inquiryId=inq-ref-1');
    expect(recordAction).toHaveAttribute('target', '_self');
    fireEvent.click(recordAction);

    await waitFor(() => expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({
      type: 'workflow:navigate',
      detail: {
        tab: 'sales-transaction-sales-inquiry',
        payload: { inquiryId: 'inq-ref-1' },
        mode: 'push',
      },
    })));
  });

  it('shows why an inquiry did not push through and lets staff search by it (case 183)', async () => {
    reportDataMock.mockResolvedValue([
      {
        id: 'item-1', inquiry_id: 'inq-ref-1', inquiry_no: 'INQ-1', customer_company: 'Acme', sales_person: 'Melson',
        sales_date: '2026-10-02', part_no: 'PART-1', item_code: 'ITEM-1', description: 'Sample item', qty: 2,
        unit_price: 50, amount: 100, remark: 'OnStock', no_sale_reason: 'others', no_sale_reason_note: 'Bought elsewhere',
      },
      {
        id: 'item-2', inquiry_id: 'inq-ref-2', inquiry_no: 'INQ-2', customer_company: 'Beta', sales_person: 'Melson',
        sales_date: '2026-10-03', part_no: 'PART-2', item_code: 'ITEM-2', description: 'Other item', qty: 1,
        unit_price: 40, amount: 40, remark: 'OnStock', no_sale_reason: 'price_high', no_sale_reason_note: '',
      },
    ]);
    render(
      <SalesDevelopmentReportDataView dateFrom="2026-10-01" dateTo="2026-10-05" reportCategory="not_purchase" onBack={vi.fn()} />,
    );

    expect(await screen.findByText('Others: Bought elsewhere')).toBeInTheDocument();
    expect(screen.getByText('Price too high')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Search inquiry/i), { target: { value: 'price too high' } });
    await waitFor(() => expect(screen.queryByText('INQ-1')).not.toBeInTheDocument());
    expect(screen.getByText('INQ-2')).toBeInTheDocument();
  });

  it('flags items bought later and filters by purchase status (case 184)', async () => {
    const base = {
      customer_company: 'Acme', sales_person: 'Melson', sales_date: '2026-12-01', item_code: 'ITEM-1',
      description: 'Sample item', qty: 1, unit_price: 50, amount: 50, remark: 'OnStock',
      no_sale_reason: '', no_sale_reason_note: '',
    };
    reportDataMock.mockResolvedValue([
      {
        ...base, id: 'item-1', inquiry_id: 'inq-ref-1', inquiry_no: 'INQ-NEVER', part_no: 'PART-1',
        purchase_status: 'never_bought', bought_later_doc_type: '', bought_later_doc_no: '', bought_later_date: '',
      },
      {
        ...base, id: 'item-2', inquiry_id: 'inq-ref-2', inquiry_no: 'INQ-LATER', part_no: 'PART-2',
        purchase_status: 'bought_later', bought_later_doc_type: 'Order Slip', bought_later_doc_no: 'N-D39714', bought_later_date: '2026-12-03',
      },
    ]);
    render(
      <SalesDevelopmentReportDataView dateFrom="2026-12-01" dateTo="2026-12-10" reportCategory="not_purchase" onBack={vi.fn()} />,
    );

    expect(await screen.findByText(/Order Slip N-D39714/)).toBeInTheDocument();
    expect(screen.getByText('Never bought', { selector: 'span' })).toBeInTheDocument();

    const filter = screen.getByRole('group', { name: 'Filter by purchase status' });
    expect(filter).toHaveTextContent('All (2)');
    fireEvent.click(screen.getByRole('button', { name: 'Never bought (1)' }));
    await waitFor(() => expect(screen.queryByText('INQ-LATER')).not.toBeInTheDocument());
    expect(screen.getByText('INQ-NEVER')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Never bought (1)' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Bought later (1)' }));
    await waitFor(() => expect(screen.queryByText('INQ-NEVER')).not.toBeInTheDocument());
    expect(screen.getByText('INQ-LATER')).toBeInTheDocument();
  });

  it('renders inquiry details without a recursive date-formatting crash', () => {
    render(
      <InquiryDetailsModal
        isOpen
        onClose={vi.fn()}
        inquiry={{ inquiry_no: 'INQ-1', sales_date: '2026-10-02' }}
      />,
    );

    expect(screen.getByText(formatDate('2026-10-02'))).toBeInTheDocument();
  });
});
