import { resolveVipDiscountLevel } from './vipStanding';
import { VipTierConfig } from '../types';
import { normalizeVipTierConfig } from './vipTierConfig';

export type VipDiscountLevel = 'regular' | 'silver' | 'gold';

export type VipDocumentDiscount = {
  applied: boolean;
  tier: VipDiscountLevel;
  percentage: number;
  discountAmount: number;
  totalToPay: number;
  lineLabel: string | null;
  /** Case 195: referral discount, applied to the balance after VIP. */
  referralAmount?: number;
  referralPercentage?: number;
  referralName?: string;
  referralLineLabel?: string | null;
};

export type ReferralDiscountChoice = { name: string; percentage: number };

export type VipDealKind = 'sales_inquiry' | 'sales_order' | 'order_slip' | 'invoice';

export type VipDealDocument = {
  id: string;
  kind: VipDealKind;
  salesDate: string;
  cancelled: boolean;
  deleted: boolean;
  inquiryId?: string;
  orderId?: string;
};

const moneyLabel = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const roundMoney = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

export const readPersistedVip = (row?: {
  vip_applied?: unknown;
  vip_tier?: unknown;
  vip_percentage?: unknown;
  vip_discount_amount?: unknown;
  total_to_pay?: unknown;
  vip_disabled?: unknown;
  referral_id?: unknown;
  referral_name?: unknown;
  referral_percentage?: unknown;
  referral_discount_amount?: unknown;
} | null): {
  vip_applied: boolean;
  vip_tier: VipDiscountLevel;
  vip_percentage: number;
  vip_discount_amount: number;
  total_to_pay?: number;
  vip_disabled: boolean;
  referral_id: number | null;
  referral_name: string;
  referral_percentage: number;
  referral_discount_amount: number;
} => ({
  vip_applied: Number(row?.vip_applied) > 0,
  vip_tier: (String(row?.vip_tier || 'regular').toLowerCase() as VipDiscountLevel) || 'regular',
  vip_percentage: Number(row?.vip_percentage || 0),
  vip_discount_amount: Number(row?.vip_discount_amount || 0),
  total_to_pay: row?.total_to_pay == null ? undefined : Number(row.total_to_pay),
  vip_disabled: Number(row?.vip_disabled) > 0 || row?.vip_disabled === true,
  referral_id: Number(row?.referral_id) > 0 ? Number(row?.referral_id) : null,
  referral_name: String(row?.referral_name || ''),
  referral_percentage: Number(row?.referral_percentage || 0),
  referral_discount_amount: Number(row?.referral_discount_amount || 0),
});

/** Case 195: apply the referral discount to the balance after VIP. */
export const withReferralDiscount = (
  discount: VipDocumentDiscount,
  referral: ReferralDiscountChoice | null | undefined
): VipDocumentDiscount => {
  const percentage = Math.min(100, Math.max(0, Number(referral?.percentage) || 0));
  if (!referral || percentage <= 0) {
    return { ...discount, referralAmount: 0, referralPercentage: 0, referralName: '', referralLineLabel: null };
  }
  const name = referral.name.trim() || 'Referral Discount';
  const referralAmount = roundMoney(discount.totalToPay * (percentage / 100));
  return {
    ...discount,
    totalToPay: roundMoney(discount.totalToPay - referralAmount),
    referralAmount,
    referralPercentage: percentage,
    referralName: name,
    referralLineLabel: `${percentage}% ${name.toUpperCase()} = ${moneyLabel.format(referralAmount)}`,
  };
};

export const toVipSavePayload = (discount: VipDocumentDiscount) => ({
  vip_applied: discount.applied,
  vip_tier: discount.tier,
  vip_percentage: discount.percentage,
  vip_discount_amount: discount.discountAmount,
  total_to_pay: discount.totalToPay,
});

export const persistedVipDiscount = (row: {
  grand_total?: number;
  vip_applied?: boolean;
  vip_tier?: VipDiscountLevel;
  vip_percentage?: number;
  vip_discount_amount?: number;
  referral_name?: string;
  referral_percentage?: number;
  referral_discount_amount?: number;
}): VipDocumentDiscount =>
  withReferralDiscount(
    computeVipDocumentDiscount({
      grandTotal: Number(row.grand_total || 0),
      standing: row.vip_tier || 'regular',
      percentage: Number(row.vip_percentage || 0),
      apply: Boolean(row.vip_applied),
    }),
    Number(row.referral_discount_amount || 0) > 0
      ? { name: String(row.referral_name || ''), percentage: Number(row.referral_percentage || 0) }
      : null
  );

/** VIP plus referral discount: what is taken off the bill. */
export const totalDocumentDiscount = (discount: VipDocumentDiscount): number =>
  roundMoney(discount.discountAmount + (discount.referralAmount || 0));

export const billedAmountAfterVip = (preDiscountTotal: number, discountAmount: number): number =>
  roundMoney(Math.max(0, (Number(preDiscountTotal) || 0) - (Number(discountAmount) || 0)));

export const vipTierPrintLabel = (tier: VipDiscountLevel): string => {
  if (tier === 'gold') return 'VIP GOLD';
  if (tier === 'silver') return 'VIP SILVER';
  return '';
};

export const benefitMonthKey = (salesDate: string): string => {
  const trimmed = String(salesDate || '').trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) return trimmed.slice(0, 7);
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

export const lastMonthSpendFromSummary = (
  salesDate: string,
  rows: Array<{ year: number; month: number; debit: number }>
): number => {
  const key = benefitMonthKey(salesDate);
  if (!key) return 0;
  const [yearText, monthText] = key.split('-');
  let year = Number(yearText);
  let month = Number(monthText) - 1;
  if (month <= 0) {
    month = 12;
    year -= 1;
  }
  const match = rows.find((row) => Number(row.year) === year && Number(row.month) === month);
  return roundMoney(match?.debit || 0);
};

export const resolveLastMonthSpendForVipDocument = (input: {
  salesDate: string;
  lastMonthSales?: number | null;
  summaryRows: Array<{ year: number; month: number; debit: number }>;
  today?: Date;
}): number => {
  const salesMonth = benefitMonthKey(input.salesDate);
  const reference = input.today || new Date();
  const currentMonth = benefitMonthKey(`${reference.getFullYear()}-${String(reference.getMonth() + 1).padStart(2, '0')}-01`);
  const metricSpend = input.lastMonthSales == null ? null : roundMoney(input.lastMonthSales);
  if (metricSpend !== null && salesMonth === currentMonth) return metricSpend;
  return lastMonthSpendFromSummary(input.salesDate, input.summaryRows);
};

export const computeVipDocumentDiscount = (input: {
  grandTotal: number;
  standing: VipDiscountLevel;
  percentage: number;
  apply: boolean;
}): VipDocumentDiscount => {
  const grandTotal = roundMoney(input.grandTotal);
  const percentage = Math.min(100, Math.max(0, Number(input.percentage) || 0));
  const standing = input.standing;
  const apply = Boolean(input.apply) && standing !== 'regular' && percentage > 0;

  if (!apply) {
    return {
      applied: false,
      tier: standing,
      percentage,
      discountAmount: 0,
      totalToPay: grandTotal,
      lineLabel: null,
    };
  }

  const discountAmount = roundMoney(grandTotal * (percentage / 100));
  const totalToPay = roundMoney(grandTotal - discountAmount);
  return {
    applied: true,
    tier: standing,
    percentage,
    discountAmount,
    totalToPay,
    lineLabel: `${percentage}% ${vipTierPrintLabel(standing)} = ${moneyLabel.format(discountAmount)}`,
  };
};

export const shouldApplyVipOnDocument = (input: {
  standing: VipDiscountLevel;
  current: VipDealDocument;
  silverDiscountRedeemed: boolean;
}): boolean => {
  if (input.standing === 'regular') return false;
  if (input.standing === 'gold') return true;
  if (input.current.cancelled || input.current.deleted) return false;
  return !input.silverDiscountRedeemed;
};

export const resolveDocumentVipDiscount = (input: {
  grandTotal: number;
  lastMonthSpend: number;
  vipConfig: VipTierConfig;
  current: VipDealDocument;
  silverDiscountRedeemed: boolean;
}): VipDocumentDiscount => {
  const config = normalizeVipTierConfig(input.vipConfig);
  const standing = resolveVipDiscountLevel(input.lastMonthSpend, config);
  const apply = shouldApplyVipOnDocument({
    standing,
    current: input.current,
    silverDiscountRedeemed: input.silverDiscountRedeemed,
  });
  return computeVipDocumentDiscount({
    grandTotal: input.grandTotal,
    standing,
    percentage: config.discount_percentage,
    apply,
  });
};
