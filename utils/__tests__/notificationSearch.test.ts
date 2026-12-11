import { describe, expect, it } from 'vitest';
import {
  type NotificationSearch,
  applySuggestion,
  buildSuggestions,
  EMPTY_SEARCH,
  matchScore,
  parseDateQuery,
  removeLastChip,
  resolveDateRange,
  sameSearch,
  searchName,
  searchToFilter,
} from '../notificationSearch';

const today = new Date(2026, 11, 11, 15, 0, 0); // Fri, Dec 11 2026
const staff = [
  { id: '71', name: 'Jenny Mae' },
  { id: '72', name: 'Colleen Ramos' },
];
const types = ['sales_inquiry', 'sales_order', 'daily_collection', 'invoice', 'prospect_customer_comment'];

describe('notification search', () => {
  it('matches word starts, initials and inner text', () => {
    expect(matchScore('Daily Collection Entry', 'dce')).toBeGreaterThan(0);
    expect(matchScore('Daily Collection Entry', 'daily col')).toBeGreaterThan(0);
    expect(matchScore('Daily Collection Entry', 'coll')).toBeGreaterThan(0);
    expect(matchScore('Daily Collection Entry', 'entry daily')).toBeGreaterThan(0);
    expect(matchScore('Sales Order', 'so')).toBeGreaterThan(0);
    expect(matchScore('Sales Order', 'xyz')).toBe(0);
    expect(matchScore('Sales Order', 'Sales Order')).toBeGreaterThan(matchScore('Sales Order', 'ord'));
  });

  it('reads typed dates without going into the future', () => {
    expect(parseDateQuery('tod', today)).toEqual([{ date: { preset: 'today' }, label: 'Today' }]);
    expect(parseDateQuery('yesterday', today)[0].date).toEqual({ preset: 'yesterday' });
    expect(parseDateQuery('dec 4', today)[0].date).toEqual({ from: '2026-12-04', to: '2026-12-04' });
    expect(parseDateQuery('4 december', today)[0].date).toEqual({ from: '2026-12-04', to: '2026-12-04' });
    // Dec 20 has not happened this year, so it means last year.
    expect(parseDateQuery('12/20', today)[0].date).toEqual({ from: '2025-12-20', to: '2025-12-20' });
    expect(parseDateQuery('2026-12-04', today)[0].label).toBe('Dec 4');
    expect(parseDateQuery('2026-12-25', today)).toEqual([]);
    expect(parseDateQuery('2/31', today)).toEqual([]);
  });

  it('turns presets into calendar days', () => {
    expect(resolveDateRange({ preset: 'last7' }, today)).toEqual({ from: '2026-12-05', to: '2026-12-11' });
    expect(resolveDateRange({ preset: 'thisMonth' }, today)).toEqual({ from: '2026-12-01', to: '2026-12-11' });
    expect(resolveDateRange(null, today)).toBeNull();
  });

  it('groups suggestions and leaves out what is already picked', () => {
    const suggestions = buildSuggestions('col', { types, staff, selected: EMPTY_SEARCH, today });
    expect(suggestions.map((item) => item.kind)).toEqual(['type', 'staff', 'text']);
    expect(suggestions[0]).toEqual({ kind: 'type', key: 'daily_collection', label: 'Daily Collection Entry' });
    expect(suggestions[1]).toEqual({ kind: 'staff', staff: { id: '72', name: 'Colleen Ramos' } });

    const picked = applySuggestion(EMPTY_SEARCH, suggestions[0]);
    const again = buildSuggestions('col', { types, staff, selected: picked, today });
    expect(again.some((item) => item.kind === 'type')).toBe(false);
    expect(buildSuggestions('  ', { types, staff, selected: EMPTY_SEARCH, today })).toEqual([]);
  });

  it('names, compares and converts a search', () => {
    const search = { types: ['daily_collection'], staff: [staff[0]], text: ' paid ', date: { preset: 'today' as const } };
    expect(searchName(search)).toBe('Jenny + Daily Collection Entry + "paid" + Today');
    expect(sameSearch(search, { ...search, text: 'PAID', types: ['daily_collection'] })).toBe(true);
    expect(sameSearch(search, { ...search, date: null })).toBe(false);
    expect(searchToFilter(search, 'notification', today)).toEqual({
      category: 'notification',
      jobTypes: ['daily_collection'],
      q: 'paid',
      actorIds: ['71'],
      actorNames: ['Jenny Mae'],
      dateFrom: '2026-12-11',
      dateTo: '2026-12-11',
    });
  });

  it('removes the newest chip first', () => {
    const search: NotificationSearch = { types: ['invoice'], staff: [staff[0]], text: 'x', date: { preset: 'today' } };
    const steps: NotificationSearch[] = [search];
    for (let i = 0; i < 4; i += 1) steps.push(removeLastChip(steps[steps.length - 1]));
    expect(steps[1].text).toBe('');
    expect(steps[2].date).toBeNull();
    expect(steps[3].staff).toEqual([]);
    expect(steps[4]).toEqual(EMPTY_SEARCH);
  });
});
