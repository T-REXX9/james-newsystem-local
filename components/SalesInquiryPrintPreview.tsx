import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, XCircle } from 'lucide-react';
import { formatSalesInquiryBrand } from '../constants/salesInquiryBrand';
import { Contact, SalesInquiry, VipTierConfig } from '../types';
import { persistedVipDiscount } from '../utils/vipDocumentDiscount';
import { DEFAULT_VIP_TIER_CONFIG, normalizeVipTierConfig } from '../utils/vipTierConfig';
import VipDocumentTotals from './VipDocumentTotals';
import VipStandingBadge from './VipStandingBadge';
import { formatDateTime as formatDisplayDateTime, formatDate as formatSystemDate } from '../utils/formatUtils';

interface SalesInquiryPrintPreviewProps {
  inquiry: SalesInquiry;
  customer: Contact | null;
  inquiryNumberLabel: string;
  preparedBy: string;
  vipConfig?: VipTierConfig;
  currentMonthSales?: number | null;
  onClose: () => void;
  onPrint?: () => void | Promise<void>;
  /** When true, hide preview chrome and mount off-screen for JPEG capture. */
  captureMode?: boolean;
  onSheetReady?: (sheet: HTMLElement) => void;
  canEditWarranty?: boolean;
}

const DEFAULT_WARRANTY_TEXT = 'all brands covers warranty against factory defects. Condition apply';

const moneyFormatter = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const printStyles = `
  @page {
    size: auto;
    margin: 0.5cm 0.5cm 1cm;

    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-family: Arial, Helvetica, sans-serif;
      font-size: 10px;
      color: #000;
    }
  }

  .sales-inquiry-print-root {
    font-family: Arial, Helvetica, sans-serif;
  }

  .sales-inquiry-preview-controls,
  .sales-inquiry-preview-note {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }

  .sales-inquiry-print-sheet {
    width: min(100%, 1100px);
    background: #fff;
    color: #000;
    padding: 1rem 1.25rem 1.25rem;
    box-sizing: border-box;
  }

  .sales-inquiry-print-body {
    font-size: 13px;
    line-height: 1.3;
  }

  .sales-inquiry-title-table,
  .sales-inquiry-meta-table,
  .sales-inquiry-item-table {
    width: 100%;
    border-collapse: collapse;
  }

  .sales-inquiry-title-table td {
    vertical-align: middle;
    padding: 0;
  }

  .sales-inquiry-title-table h3 {
    margin: 0;
    font-size: 1.15rem;
    letter-spacing: 0.02em;
  }

  .sales-inquiry-title-table h5 {
    margin: 0;
    font-size: 0.95rem;
  }

  .sales-inquiry-meta-table td {
    padding: 0.28rem 0.55rem;
    vertical-align: top;
  }

  .sales-inquiry-label {
    font-weight: 700;
    white-space: nowrap;
    width: 8.5rem;
  }

  .sales-inquiry-item-table th,
  .sales-inquiry-item-table td {
    border: 1px solid #cbd5e1;
    padding: 0.35rem 0.5rem;
    vertical-align: top;
  }

  .sales-inquiry-item-table thead th {
    background: #f8fafc;
    font-weight: 700;
    text-align: left;
  }

  .sales-inquiry-item-table tbody tr:nth-child(odd) {
    background: #fafafa;
  }

  .sales-inquiry-item-table .amount,
  .sales-inquiry-item-table .price {
    text-align: right;
    white-space: nowrap;
  }

  .sales-inquiry-prepared {
    margin-top: 0.85rem;
    font-size: 13px;
  }

  .sales-inquiry-vip-progress {
    margin-top: 0.55rem;
    color: #172554;
    font-size: 13px;
    text-align: center;
  }

  .sales-inquiry-vip-progress h3,
  .sales-inquiry-vip-progress p {
    margin: 0;
  }

  .sales-inquiry-vip-progress h3 {
    color: #1d4ed8;
    font-size: 1.05rem;
  }

  .sales-inquiry-vip-current {
    margin-top: 0.1rem !important;
  }

  .sales-inquiry-vip-tiers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    margin-top: 0.45rem;
  }

  .sales-inquiry-vip-tier {
    min-height: 4.3rem;
    padding: 0.15rem 1rem;
  }

  .sales-inquiry-vip-tier + .sales-inquiry-vip-tier {
    border-left: 1px solid #94a3b8;
  }

  .sales-inquiry-vip-tier-name {
    font-size: 1.05rem;
    font-weight: 700;
  }

  .sales-inquiry-vip-tier-status {
    margin-top: 0.15rem !important;
    font-weight: 700;
  }

  .sales-inquiry-vip-tier-benefit {
    margin-top: 0.15rem !important;
  }

  .sales-inquiry-vip-tier--silver .sales-inquiry-vip-tier-name {
    color: #64748b;
  }

  .sales-inquiry-vip-tier--gold .sales-inquiry-vip-tier-name,
  .sales-inquiry-vip-tier--gold .sales-inquiry-vip-tier-status {
    color: #b45309;
  }

  .sales-inquiry-delivery-notice {
    border-top: 1px solid #cbd5e1;
    border-bottom: 1px solid #cbd5e1;
    padding: 0.28rem 0;
    font-size: 13px;
    line-height: 1.35;
  }

  .sales-inquiry-delivery-notice p {
    margin: 0;
  }

  .sales-inquiry-delivery-notice strong {
    color: #1d4ed8;
  }

  @media print {
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #fff !important;
      color: #000 !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    body * {
      visibility: hidden;
    }

    /* Drop the app behind the preview so its height adds no blank pages. */
    body > :not(.sales-inquiry-print-root) {
      display: none !important;
    }

    .sales-inquiry-print-root,
    .sales-inquiry-print-root * {
      visibility: visible;
    }

    .sales-inquiry-print-root {
      position: absolute !important;
      inset: 0 !important;
      background: #fff !important;
      padding: 0 !important;
      overflow: visible !important;
      left: 0 !important;
      top: 0 !important;
      opacity: 1 !important;
      pointer-events: auto !important;
      z-index: 1 !important;
    }

    .sales-inquiry-preview-controls,
    .sales-inquiry-preview-note {
      display: none !important;
    }

    .sales-inquiry-print-sheet {
      width: 100% !important;
      margin: 0 !important;
      border: none !important;
      box-shadow: none !important;
      padding: 0 !important;
    }
  }
`;

const formatMoney = (value: number): string => moneyFormatter.format(Number.isFinite(value) ? value : 0);
const formatPeso = (value: number): string => `P${formatMoney(value)}`;

const formatDate = (value?: string | null): string => {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return formatSystemDate(parsed);
};

const formatInquiryDateTime = (dateValue?: string | null, timeValue?: string | null): string => {
  const dateLabel = formatDate(dateValue);
  const timeLabel = String(timeValue || '').slice(0, 5);
  return [dateLabel, timeLabel].filter(Boolean).join(' ');
};

const SalesInquiryPrintPreview: React.FC<SalesInquiryPrintPreviewProps> = ({
  inquiry,
  customer,
  inquiryNumberLabel,
  preparedBy,
  vipConfig = DEFAULT_VIP_TIER_CONFIG,
  currentMonthSales,
  onClose,
  onPrint,
  captureMode = false,
  onSheetReady,
  canEditWarranty = false,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [warrantyText, setWarrantyText] = useState(DEFAULT_WARRANTY_TEXT);
  const [preparedAt, setPreparedAt] = useState(() => new Date());
  const lineItems = inquiry.items || [];
  const totalAmount = lineItems.reduce(
    (sum, item) => sum + Number(item.amount || Number(item.qty || 0) * Number(item.unit_price || 0)),
    0
  );
  const vipDiscount = persistedVipDiscount({
    grand_total: totalAmount,
    vip_applied: inquiry.vip_applied,
    vip_tier: inquiry.vip_tier,
    vip_percentage: inquiry.vip_percentage,
    vip_discount_amount: inquiry.vip_discount_amount,
    referral_name: inquiry.referral_name,
    referral_percentage: inquiry.referral_percentage,
    referral_discount_amount: inquiry.referral_discount_amount,
  });
  const vipTargets = normalizeVipTierConfig(vipConfig);
  const vipProgress = currentMonthSales != null ? currentMonthSales : vipDiscount.totalToPay;
  const silverQualified = vipProgress >= vipTargets.one_time_discount_threshold;
  const goldQualified = vipProgress >= vipTargets.unlimited_discount_threshold;
  const silverQualificationLabel = silverQualified
    ? 'QUALIFIED'
    : `${formatPeso(vipTargets.one_time_discount_threshold - vipProgress)} MORE NEEDED THIS MONTH`;
  const goldQualificationLabel = goldQualified
    ? 'QUALIFIED'
    : `${formatPeso(vipTargets.unlimited_discount_threshold - vipProgress)} MORE NEEDED THIS MONTH`;

  const handlePrintNow = async () => {
    setPreparedAt(new Date());
    if (onPrint) {
      await onPrint();
      return;
    }
    window.print();
  };

  useEffect(() => {
    if (!captureMode || !onSheetReady) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const frame = window.requestAnimationFrame(() => onSheetReady(sheet));
    return () => window.cancelAnimationFrame(frame);
  }, [captureMode, onSheetReady, inquiry]);

  return createPortal(
    <div
      className={
        captureMode
          ? 'sales-inquiry-print-root pointer-events-none fixed top-0 z-[-1] bg-white p-0'
          : 'sales-inquiry-print-root fixed inset-0 z-[80] overflow-y-auto bg-slate-950/50 p-6 pt-24 print:bg-white print:p-0'
      }
      style={captureMode ? { left: '-10000px' } : undefined}
      aria-hidden={captureMode || undefined}
    >
      <style>{printStyles}</style>

      {!captureMode && (
        <>
          <div className="sales-inquiry-preview-controls mx-auto mb-4 flex max-w-[1100px] items-center justify-between gap-3 rounded-2xl bg-white/95 px-4 py-3 shadow-xl backdrop-blur dark:bg-slate-900/95">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Sales Inquiry Print</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Print layout matching the old system (no company header).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { void handlePrintNow(); }}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-blue px-4 py-2 text-sm font-medium text-white"
              >
                <Printer className="h-4 w-4" />
                Print Now
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                <XCircle className="h-4 w-4" />
                Close
              </button>
            </div>
          </div>

          <div className="sales-inquiry-preview-note mx-auto mb-4 max-w-[1100px] rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
            Title, inquiry details, item list, grand total, and prepared-by footer — same sheet used for print and JPEG export.
          </div>
        </>
      )}

      <div
        ref={sheetRef}
        className={
          captureMode
            ? 'sales-inquiry-print-sheet'
            : 'sales-inquiry-print-sheet mx-auto border border-dashed border-slate-300 shadow-2xl'
        }
        style={captureMode ? { width: '1100px' } : undefined}
      >
        <div className="sales-inquiry-print-body">
          <div className="flex items-center justify-center gap-3">
            <table className="sales-inquiry-title-table">
              <tbody>
                <tr>
                  <td style={{ width: '33%' }}>&nbsp;</td>
                  <td style={{ width: '34%', textAlign: 'center' }}>
                    <h3>
                      <u>CUSTOMER INQUIRY</u>
                    </h3>
                  </td>
                  <td style={{ width: '33%', textAlign: 'right' }}>
                    <h5>{inquiryNumberLabel || inquiry.inquiry_no || '-'}</h5>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <table className="sales-inquiry-meta-table" style={{ marginTop: '0.55rem' }}>
            <tbody>
              <tr>
                <td className="sales-inquiry-label">Sold to:</td>
                <td style={{ width: '40%' }}>
                  <span className="inline-flex items-center gap-2">
                    <b>{customer?.company || '-'}</b>
                    <VipStandingBadge tier={inquiry.vip_tier} print />
                  </span>
                </td>
                <td className="sales-inquiry-label">Sales Agent:</td>
                <td><b>{inquiry.sales_person || '-'}</b></td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Delivery Address:</td>
                <td><b>{inquiry.delivery_address || customer?.deliveryAddress || customer?.address || '-'}</b></td>
                <td className="sales-inquiry-label">Your Reference:</td>
                <td><b>{inquiry.customer_reference || '-'}</b></td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Our Reference:</td>
                <td><b>{inquiryNumberLabel || inquiry.inquiry_no || '-'}</b></td>
                <td className="sales-inquiry-label">Date/Time:</td>
                <td><b>{inquiry.confirmed_at ? formatInquiryDateTime(inquiry.confirmed_at.slice(0, 10), inquiry.confirmed_at.slice(11, 16)) : formatInquiryDateTime(inquiry.sales_date || inquiry.created_at, inquiry.sales_time)}</b></td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Terms Strictly:</td>
                <td><b>{inquiry.terms || '-'}</b></td>
                <td />
                <td />
              </tr>
              <tr>
                <td className="sales-inquiry-label">PO No.:</td>
                <td><b>{inquiry.po_number || '-'}</b></td>
                <td className="sales-inquiry-label">Credit Limit:</td>
                <td><b>{formatMoney(Number(inquiry.credit_limit || 0))}</b></td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Send By:</td>
                <td>{inquiry.send_by || '-'}</td>
                <td className="sales-inquiry-label" style={{ color: '#dc2626' }}>Urgency/Type:</td>
                <td>{inquiry.urgency || '-'}</td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Inquiry Type:</td>
                <td>{inquiry.inquiry_type || '-'}</td>
                <td className="sales-inquiry-label" style={{ color: '#dc2626' }}>Urgency/Date:</td>
                <td>{formatDate(inquiry.urgency_date)}</td>
              </tr>
              <tr>
                <td />
                <td />
                <td className="sales-inquiry-label">Warranty:</td>
                <td>
                  {canEditWarranty ? (
                    <textarea
                      aria-label="Warranty"
                      rows={Math.max(2, warrantyText.split('\n').length)}
                      value={warrantyText}
                      onChange={(event) => setWarrantyText(event.target.value)}
                      className="sales-inquiry-warranty-input min-h-[3.5rem] w-full resize-y rounded border border-slate-300 bg-white px-2 py-1 text-black print:resize-none print:border-0 print:p-0"
                    />
                  ) : (
                    warrantyText
                  )}
                </td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Promise to Pay:</td>
                <td colSpan={3}>{inquiry.promise_to_pay || '-'}</td>
              </tr>
              <tr>
                <td className="sales-inquiry-label">Remark:</td>
                <td colSpan={3}>{inquiry.remarks || '-'}</td>
              </tr>
            </tbody>
          </table>

          <div className="sales-inquiry-delivery-notice">
            <p><strong>Note:</strong> This quotation is not a confirmation of Stock availability, please wait for our final confirmation.</p>
            <p><strong>Validity:</strong> Orders not confirmed by 6:00 PM will be considered cancelled. Please contact us to reconfirm stock availability.</p>
            <p><strong>Order Cut-off for Same-Day Delivery:</strong> 4:00 PM for LBC; 2:00 PM for AP Cargo, JRS, and other couriers.</p>
          </div>

          <h3 style={{ margin: '0.45rem 0', fontSize: '1rem' }}>Item List</h3>
          <table className="sales-inquiry-item-table">
            <thead>
              <tr>
                <th style={{ width: '1%' }}></th>
                <th>Qty</th>
                <th>Item Code</th>
                <th>Brand</th>
                <th>Location</th>
                <th>Part No</th>
                <th>Description</th>
                <th>Unit Price</th>
                <th style={{ textAlign: 'center' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {lineItems.map((item, index) => {
                const lineTotal = Number(item.amount || Number(item.qty || 0) * Number(item.unit_price || 0));
                return (
                  <tr key={item.id || `${item.item_code || item.part_no || 'item'}-${index}`}>
                    <td>{index + 1}</td>
                    <td>{item.qty}</td>
                    <td>{item.item_code || '-'}</td>
                    <td>{formatSalesInquiryBrand(item.brand) || '-'}</td>
                    <td>{item.location || '-'}</td>
                    <td>{item.part_no || '-'}</td>
                    <td>{item.description || '-'}</td>
                    <td className="price">{formatMoney(Number(item.unit_price || 0))}</td>
                    <td className="amount"><strong>{formatMoney(lineTotal)}</strong></td>
                  </tr>
                );
              })}
              <tr>
                <td colSpan={8} style={{ textAlign: 'right' }}>
                  <strong>Grand Total</strong>
                </td>
                <td className="amount">
                  <strong>{formatMoney(totalAmount)}</strong>
                </td>
              </tr>
              <VipDocumentTotals
                discount={vipDiscount}
                formatMoney={formatMoney}
                grandTotalColSpan={8}
                amountClassName="amount"
              />
            </tbody>
          </table>

          <div className="sales-inquiry-vip-progress">
            <h3>VIP QUALIFICATION FOR NEXT MONTH</h3>
            <p className="sales-inquiry-vip-current">Current qualifying purchase: <b>{formatPeso(vipProgress)}</b></p>
            <div className="sales-inquiry-vip-tiers">
              <div className="sales-inquiry-vip-tier sales-inquiry-vip-tier--silver">
                <p className="sales-inquiry-vip-tier-name">SILVER</p>
                <p className="sales-inquiry-vip-tier-status">{silverQualificationLabel}</p>
                <p className="sales-inquiry-vip-tier-benefit">One-time {vipTargets.discount_percentage}% OFF next month</p>
              </div>
              <div className="sales-inquiry-vip-tier sales-inquiry-vip-tier--gold">
                <p className="sales-inquiry-vip-tier-name">GOLD</p>
                <p className="sales-inquiry-vip-tier-status">{goldQualificationLabel}</p>
                <p className="sales-inquiry-vip-tier-benefit">Unlimited {vipTargets.discount_percentage}% OFF next month</p>
              </div>
            </div>
          </div>

          <div className="sales-inquiry-prepared">
            <b>Prepared By :</b> {preparedBy || inquiry.sales_person || '-'}{' '}
            <b>Date/Time :</b> {formatDisplayDateTime(preparedAt)}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SalesInquiryPrintPreview;
