import { describe, expect, it } from 'vitest';
import { resolveDailyCallScriptSlot } from '../dailyCallScriptSlot';
import type { DailyCallMasterCustomerRow } from '../../types';

const now = new Date();
const isoDay = (monthsAgo: number) => {
  const date = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 5);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-05`;
};

const row = (overrides: Partial<DailyCallMasterCustomerRow>): DailyCallMasterCustomerRow => ({
  id: 'c1',
  shopName: 'Shop',
  customerStatus: 1,
  priorityTransactionCount: 3,
  ledgerTransactionCount: 3,
  purchaseCount: 3,
  lastPurchaseDateRaw: isoDay(0),
  currentMonthSales: 1000,
  ...overrides,
} as DailyCallMasterCustomerRow);

describe('resolveDailyCallScriptSlot', () => {
  it('uses the list and purchase color for buyers', () => {
    expect(resolveDailyCallScriptSlot(row({}))).toEqual({ listKey: 'priority', colorKey: 'green' });
    expect(resolveDailyCallScriptSlot(row({ lastPurchaseDateRaw: isoDay(1), currentMonthSales: 0 }))).toEqual({ listKey: 'priority', colorKey: 'yellow' });
  });

  it('uses one script for prospects', () => {
    expect(resolveDailyCallScriptSlot(row({
      customerStatus: 3, priorityTransactionCount: 0, ledgerTransactionCount: 0, purchaseCount: 0,
      lastPurchaseDateRaw: '', currentMonthSales: 0, verification: 'Unverified',
    }))).toEqual({ listKey: 'unverified', colorKey: 'all' });
  });

  it('uses one script for the whole Recovery list', () => {
    expect(resolveDailyCallScriptSlot(row({ isOverridden: true }))).toEqual({ listKey: 'recovery', colorKey: 'all' });
  });

  it('has no script for do-not-contact customers', () => {
    expect(resolveDailyCallScriptSlot(row({ customerStatus: 4 }))).toBeNull();
  });
});
