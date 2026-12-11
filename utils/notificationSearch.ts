// Bell search: what the user typed or picked, saved favourites, and the
// suggestion list. Pure functions; NotificationCenter owns the state.
import type { NotificationCategory } from '../types';
import type { NotificationListFilter } from '../services/notificationLocalApiService';
import { notificationJobTypeLabel } from './notificationJobTypes';

export type NotificationDatePreset = 'today' | 'yesterday' | 'last7' | 'thisMonth';

export type NotificationDateFilter = { preset: NotificationDatePreset } | { from: string; to: string } | null;

export interface NotificationStaffFilter {
  id: string;
  name: string;
}

export interface NotificationSearch {
  /** Job type keys, any of them (OR). */
  types: string[];
  /** Staff, any of them (OR). */
  staff: NotificationStaffFilter[];
  text: string;
  date: NotificationDateFilter;
}

export interface NotificationFavorite {
  id: string;
  name: string;
  filter: NotificationSearch;
}

export type NotificationSuggestion =
  | { kind: 'type'; key: string; label: string }
  | { kind: 'staff'; staff: NotificationStaffFilter }
  | { kind: 'date'; date: NonNullable<NotificationDateFilter>; label: string }
  | { kind: 'text'; text: string };

export const MAX_FAVORITES = 5;
export const EMPTY_SEARCH: NotificationSearch = { types: [], staff: [], text: '', date: null };

const PRESET_LABELS: Record<NotificationDatePreset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  last7: 'Last 7 days',
  thisMonth: 'This month',
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (value: number) => String(value).padStart(2, '0');
export const toIsoDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const isIsoDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

export const normalizeSearch = (search?: Partial<NotificationSearch> | null): NotificationSearch => ({
  types: Array.isArray(search?.types) ? search!.types.filter((type) => typeof type === 'string' && type) : [],
  staff: Array.isArray(search?.staff)
    ? search!.staff.filter((person) => person && typeof person.id === 'string' && typeof person.name === 'string')
    : [],
  text: typeof search?.text === 'string' ? search.text : '',
  date: search?.date && typeof search.date === 'object' ? search.date : null,
});

export const isSearchEmpty = (search: NotificationSearch): boolean =>
  search.types.length === 0 && search.staff.length === 0 && !search.text.trim() && !search.date;

/** Calendar days covered by a date filter, as YYYY-MM-DD; presets move with today. */
export const resolveDateRange = (date: NotificationDateFilter, today: Date): { from: string; to: string } | null => {
  if (!date) return null;
  if ('preset' in date) {
    const day = (offset: number) => toIsoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    switch (date.preset) {
      case 'today':
        return { from: day(0), to: day(0) };
      case 'yesterday':
        return { from: day(-1), to: day(-1) };
      case 'last7':
        return { from: day(-6), to: day(0) };
      case 'thisMonth':
        return { from: toIsoDay(new Date(today.getFullYear(), today.getMonth(), 1)), to: day(0) };
      default:
        return null;
    }
  }
  return isIsoDay(date.from) && isIsoDay(date.to) ? { from: date.from, to: date.to } : null;
};

const shortDay = (iso: string, withYear: boolean) => {
  const [year, month, day] = iso.split('-').map(Number);
  return `${MONTH_LABELS[month - 1]} ${day}${withYear ? `, ${year}` : ''}`;
};

export const dateFilterLabel = (date: NonNullable<NotificationDateFilter>, today: Date = new Date()): string => {
  if ('preset' in date) return PRESET_LABELS[date.preset] || 'Date';
  const withYear = !date.from.startsWith(String(today.getFullYear())) || !date.to.startsWith(String(today.getFullYear()));
  return date.from === date.to
    ? shortDay(date.from, withYear)
    : `${shortDay(date.from, withYear)} to ${shortDay(date.to, withYear)}`;
};

export const searchToFilter = (
  search: NotificationSearch,
  category: NotificationCategory,
  today: Date = new Date()
): NotificationListFilter => {
  const range = resolveDateRange(search.date, today);
  return {
    category,
    jobTypes: search.types,
    q: search.text.trim() || undefined,
    actorIds: search.staff.map((person) => person.id),
    actorNames: search.staff.map((person) => person.name),
    dateFrom: range?.from,
    dateTo: range?.to,
  };
};

/** Readable favourite name built from the chips, e.g. "Jenny Mae + Daily Collection Entry". */
export const searchName = (search: NotificationSearch): string => {
  const parts = [
    // First names keep favourite chips short ("Jenny + Daily Collection Entry").
    ...search.staff.map((person) => person.name.trim().split(/\s+/)[0] || person.name),
    ...search.types.map((type) => notificationJobTypeLabel(type)),
    ...(search.text.trim() ? [`"${search.text.trim()}"`] : []),
    ...(search.date ? [dateFilterLabel(search.date)] : []),
  ];
  return parts.join(' + ').slice(0, 80) || 'Search';
};

const searchKey = (search: NotificationSearch): string => JSON.stringify([
  [...search.types].sort(),
  search.staff.map((person) => person.id).sort(),
  search.text.trim().toLowerCase(),
  search.date ? ('preset' in search.date ? search.date.preset : `${search.date.from}|${search.date.to}`) : '',
]);

export const sameSearch = (a: NotificationSearch, b: NotificationSearch): boolean => searchKey(a) === searchKey(b);

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9ñ\s]/gi, ' ').replace(/\s+/g, ' ').trim();

/**
 * How well a label matches what was typed: 0 means no match. Every typed word
 * must start a word of the label, or the typed text spells the label's initials
 * ("dce" finds Daily Collection Entry), or a longer typed text appears inside it.
 */
export const matchScore = (label: string, query: string): number => {
  const target = normalize(label);
  const typed = normalize(query);
  if (!typed || !target) return 0;
  if (target === typed) return 100;
  if (target.startsWith(typed)) return 90;
  const words = target.split(' ');
  const typedWords = typed.split(' ');
  if (typedWords.every((part) => words.some((word) => word.startsWith(part)))) return 70;
  const initials = words.map((word) => word[0]).join('');
  if (!typed.includes(' ') && typed.length >= 2 && initials.startsWith(typed)) return 60;
  if (typed.length >= 3 && target.includes(typed)) return 40;
  return 0;
};

/** Dates a typed text can mean: "today", "yesterday", "last 7 days", "this month", "dec 4", "12/4", "2026-12-04". */
export const parseDateQuery = (query: string, today: Date): Array<{ date: NonNullable<NotificationDateFilter>; label: string }> => {
  const typed = normalize(query);
  if (!typed) return [];
  const out: Array<{ date: NonNullable<NotificationDateFilter>; label: string }> = [];
  const keywords: Array<[NotificationDatePreset, string[]]> = [
    ['today', ['today', 'now']],
    ['yesterday', ['yesterday']],
    ['last7', ['last 7 days', 'last week', 'past week', '7 days', 'this week']],
    ['thisMonth', ['this month', 'month']],
  ];
  keywords.forEach(([preset, words]) => {
    if (words.some((word) => word.startsWith(typed) && typed.length >= 2)) {
      out.push({ date: { preset }, label: PRESET_LABELS[preset] });
    }
  });

  const single = (year: number, month: number, day: number) => {
    const date = new Date(year, month - 1, day);
    if (date.getMonth() !== month - 1 || date.getDate() !== day) return;
    const iso = toIsoDay(date);
    if (iso > toIsoDay(today)) return;
    const range = { from: iso, to: iso };
    out.push({ date: range, label: dateFilterLabel(range, today) });
  };
  // A month/day without a year means the latest one that is not in the future.
  const latestYear = (month: number, day: number) => {
    const candidate = toIsoDay(new Date(today.getFullYear(), month - 1, day));
    return candidate > toIsoDay(today) ? today.getFullYear() - 1 : today.getFullYear();
  };

  const raw = query.trim().toLowerCase();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (match) single(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(raw);
  if (match) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    const year = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : latestYear(month, day);
    single(year, month, day);
  }
  match = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(raw) || null;
  const flipped = /^(\d{1,2})\s+([a-z]{3,9})\.?(?:,?\s+(\d{4}))?$/.exec(raw);
  const monthWord = match ? match[1] : flipped ? flipped[2] : '';
  const dayText = match ? match[2] : flipped ? flipped[1] : '';
  const yearText = match ? match[3] : flipped ? flipped[3] : undefined;
  const monthIndex = monthWord ? MONTHS.findIndex((name) => monthWord.startsWith(name)) : -1;
  if (monthIndex >= 0) {
    const month = monthIndex + 1;
    const day = Number(dayText);
    single(yearText ? Number(yearText) : latestYear(month, day), month, day);
  }
  return out;
};

const SUGGESTION_LIMIT = 5;

export const buildSuggestions = (
  query: string,
  options: { types: string[]; staff: NotificationStaffFilter[]; selected: NotificationSearch; today: Date }
): NotificationSuggestion[] => {
  const text = query.trim();
  if (!text) return [];
  const { selected } = options;

  const types = options.types
    .filter((key) => !selected.types.includes(key))
    .map((key) => ({ key, label: notificationJobTypeLabel(key) }))
    .map((item) => ({ ...item, score: Math.max(matchScore(item.label, text), matchScore(item.key.replace(/_/g, ' '), text)) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, SUGGESTION_LIMIT)
    .map(({ key, label }): NotificationSuggestion => ({ kind: 'type', key, label }));

  const staff = options.staff
    .filter((person) => !selected.staff.some((chosen) => chosen.id === person.id))
    .map((person) => ({ person, score: matchScore(person.name, text) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.person.name.localeCompare(b.person.name))
    .slice(0, SUGGESTION_LIMIT)
    .map(({ person }): NotificationSuggestion => ({ kind: 'staff', staff: person }));

  const dates = parseDateQuery(text, options.today)
    .slice(0, 3)
    .map(({ date, label }): NotificationSuggestion => ({ kind: 'date', date, label }));

  return [...types, ...staff, ...dates, { kind: 'text', text }];
};

/** Adds a picked suggestion to the search. A date replaces the date; text replaces the text. */
export const applySuggestion = (search: NotificationSearch, suggestion: NotificationSuggestion): NotificationSearch => {
  switch (suggestion.kind) {
    case 'type':
      return search.types.includes(suggestion.key) ? search : { ...search, types: [...search.types, suggestion.key] };
    case 'staff':
      return search.staff.some((person) => person.id === suggestion.staff.id)
        ? search
        : { ...search, staff: [...search.staff, suggestion.staff] };
    case 'date':
      return { ...search, date: suggestion.date };
    case 'text':
      return { ...search, text: suggestion.text.trim() };
    default:
      return search;
  }
};

/** Removes the newest chip (Backspace in an empty search box). Order: text, date, staff, types. */
export const removeLastChip = (search: NotificationSearch): NotificationSearch => {
  if (search.text.trim()) return { ...search, text: '' };
  if (search.date) return { ...search, date: null };
  if (search.staff.length) return { ...search, staff: search.staff.slice(0, -1) };
  if (search.types.length) return { ...search, types: search.types.slice(0, -1) };
  return search;
};

export const newFavoriteId = (): string => `fav-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
