import { DailyCallMasterCustomerRow } from '../types';
import type { DailyCallScriptColorKey, DailyCallScriptListKey } from '../services/dailyCallScriptService';
import { resolveDailyCallMonitorBucket } from './dailyCallListCategory';
import { resolveDailyCallPurchaseHighlightColor } from './dailyCallPurchaseHighlight';

export const DAILY_CALL_SCRIPT_LIST_LABELS: Record<DailyCallScriptListKey, string> = {
  priority: 'Priority List',
  recovery: 'Recovery List',
  verified: 'Verified Prospects',
  unverified: 'Unverified Prospects',
};

/** Same color meanings as the master list row highlights. */
export const DAILY_CALL_SCRIPT_COLOR_LABELS: Record<DailyCallScriptColorKey, { label: string; note: string }> = {
  green: { label: 'Green', note: 'Bought this month' },
  yellow: { label: 'Yellow', note: 'No purchase for 1 month' },
  purple: { label: 'Purple', note: 'No purchase for 2 months' },
  white: { label: 'White', note: 'No purchase for 3+ months' },
  all: { label: 'All customers', note: 'One script for this list' },
};

export const DAILY_CALL_SCRIPT_SWATCHES: Record<DailyCallScriptColorKey, string> = {
  green: 'bg-green-500',
  yellow: 'bg-yellow-400',
  purple: 'bg-purple-500',
  white: 'bg-white ring-1 ring-inset ring-slate-300',
  all: 'bg-slate-400',
};

/**
 * The call script slot for a master-list customer: its Daily Call list plus its
 * purchase color (Priority only; Recovery and prospects share one script per
 * list). Do-not-contact customers have no script.
 */
export const resolveDailyCallScriptSlot = (
  row: DailyCallMasterCustomerRow,
): { listKey: DailyCallScriptListKey; colorKey: DailyCallScriptColorKey } | null => {
  const bucket = resolveDailyCallMonitorBucket(row);
  if (!bucket || bucket === 'blocked') return null;
  if (bucket === 'recovery' || bucket === 'verified' || bucket === 'unverified') return { listKey: bucket, colorKey: 'all' };

  const color = resolveDailyCallPurchaseHighlightColor({
    lastPurchaseDateRaw: row.lastPurchaseDateRaw,
    monthsSinceLastPurchase: row.monthsSinceLastPurchase,
    currentMonthSales: row.currentMonthSales,
    purchaseAgeGroup: row.purchaseAgeGroup,
    purchaseCount: row.purchaseCount,
    ledgerTransactionCount: row.ledgerTransactionCount,
  });
  if (color === 'red') return null;
  return { listKey: bucket, colorKey: color };
};
