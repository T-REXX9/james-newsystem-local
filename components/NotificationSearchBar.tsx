import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarDays, Search, Star, Tag, User, X } from 'lucide-react';
import { notificationJobTypeLabel } from '../utils/notificationJobTypes';
import {
  applySuggestion,
  buildSuggestions,
  dateFilterLabel,
  isSearchEmpty,
  NotificationDateFilter,
  NotificationDatePreset,
  NotificationFavorite,
  NotificationSearch,
  NotificationStaffFilter,
  NotificationSuggestion,
  removeLastChip,
  toIsoDay,
} from '../utils/notificationSearch';

interface NotificationSearchBarProps {
  search: NotificationSearch;
  onSearchChange: (search: NotificationSearch) => void;
  /** Text typed but not yet turned into a chip; the list filters by it as you type. */
  draft: string;
  onDraftChange: (draft: string) => void;
  types: string[];
  staff: NotificationStaffFilter[];
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

const GROUP_LABELS: Record<NotificationSuggestion['kind'], string> = {
  type: 'Types',
  staff: 'Staff',
  date: 'Dates',
  text: 'Text',
};

const PRESETS: Array<{ preset: NotificationDatePreset; label: string }> = [
  { preset: 'today', label: 'Today' },
  { preset: 'yesterday', label: 'Yesterday' },
  { preset: 'last7', label: 'Last 7 days' },
  { preset: 'thisMonth', label: 'This month' },
];

const suggestionText = (suggestion: NotificationSuggestion): string => {
  switch (suggestion.kind) {
    case 'type':
      return suggestion.label;
    case 'staff':
      return suggestion.staff.name;
    case 'date':
      return suggestion.label;
    case 'text':
      return `Search for "${suggestion.text}"`;
    default:
      return '';
  }
};

const Chip: React.FC<{ icon?: React.ReactNode; label: string; onRemove: () => void }> = ({ icon, label, onRemove }) => (
  <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-blue-50 py-0.5 pl-2 pr-0.5 text-xs font-medium text-blue-800 dark:bg-blue-900/40 dark:text-blue-100">
    {icon}
    <span className="min-w-0 truncate" title={label}>{label}</span>
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remove ${label}`}
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-blue-700 transition hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-200 dark:hover:bg-blue-800"
    >
      <X className="h-3 w-3" aria-hidden="true" />
    </button>
  </span>
);

const DatePopover: React.FC<{
  value: NotificationDateFilter;
  onPick: (date: NotificationDateFilter) => void;
}> = ({ value, onPick }) => {
  const today = toIsoDay(new Date());
  const [from, setFrom] = useState(value && 'from' in value ? value.from : '');
  const [to, setTo] = useState(value && 'to' in value ? value.to : '');
  const canApply = Boolean(from && from <= today && (!to || to <= today));
  const firstButtonRef = useRef<HTMLButtonElement>(null);

  // Move focus into the picker so keyboard users land on the presets.
  useEffect(() => {
    firstButtonRef.current?.focus();
  }, []);

  return (
    <div
      role="dialog"
      aria-label="Filter by date"
      className="absolute right-0 top-full z-20 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="grid grid-cols-2 gap-1.5">
        {PRESETS.map(({ preset, label }) => {
          const active = Boolean(value && 'preset' in value && value.preset === preset);
          return (
            <button
              key={preset}
              ref={preset === 'today' ? firstButtonRef : undefined}
              type="button"
              aria-pressed={active}
              onClick={() => onPick({ preset })}
              className={`rounded-md border px-2 py-1.5 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                active
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
          From
          <input
            type="date"
            value={from}
            max={today}
            onChange={(event) => setFrom(event.target.value)}
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </label>
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
          To
          <input
            type="date"
            value={to}
            min={from || undefined}
            max={today}
            onChange={(event) => setTo(event.target.value)}
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </label>
      </div>
      <div className="mt-3 flex justify-between gap-2">
        <button
          type="button"
          onClick={() => onPick(null)}
          disabled={!value}
          className="rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Clear date
        </button>
        <button
          type="button"
          disabled={!canApply}
          onClick={() => {
            const end = to || from;
            onPick(from <= end ? { from, to: end } : { from: end, to: from });
          }}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Apply
        </button>
      </div>
    </div>
  );
};

export const NotificationSearchBar: React.FC<NotificationSearchBarProps> = ({
  search,
  onSearchChange,
  draft,
  onDraftChange,
  types,
  staff,
  isFavorite,
  onToggleFavorite,
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dateOpen, setDateOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dateButtonRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  const suggestions = useMemo(
    () => buildSuggestions(draft, { types, staff, selected: search, today: new Date() }),
    [draft, search, staff, types]
  );
  const showList = open && suggestions.length > 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [draft]);

  useEffect(() => {
    if (!open && !dateOpen) return undefined;
    const handle = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
        setDateOpen(false);
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [open, dateOpen]);

  const pick = (suggestion: NotificationSuggestion) => {
    onSearchChange(applySuggestion(search, suggestion));
    onDraftChange('');
    setOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === 'Enter') {
      if (!draft.trim()) return;
      event.preventDefault();
      pick(showList ? suggestions[activeIndex] : { kind: 'text', text: draft });
    } else if (event.key === 'Escape') {
      if (showList) {
        // Close the suggestions only; a second Escape is the panel's.
        event.stopPropagation();
        setOpen(false);
      }
    } else if (event.key === 'Backspace' && !draft && !isSearchEmpty(search)) {
      onSearchChange(removeLastChip(search));
    }
  };

  const remove = (next: Partial<NotificationSearch>) => {
    onSearchChange({ ...search, ...next });
    inputRef.current?.focus();
  };

  const canFavorite = !isSearchEmpty(search) || Boolean(draft.trim());
  let lastKind: NotificationSuggestion['kind'] | null = null;

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onKeyDown={(event) => {
        // Escape closes the date picker from anywhere in the search area, then returns focus to its button.
        if (event.key === 'Escape' && dateOpen) {
          event.stopPropagation();
          setDateOpen(false);
          dateButtonRef.current?.focus();
        }
      }}
    >
      <div className="flex items-start gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 transition focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/30 dark:border-slate-700 dark:bg-slate-900">
        <Search className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {search.staff.map((person) => (
            <Chip
              key={`staff-${person.id}`}
              icon={<User className="h-3 w-3 shrink-0" aria-hidden="true" />}
              label={person.name}
              onRemove={() => remove({ staff: search.staff.filter((item) => item.id !== person.id) })}
            />
          ))}
          {search.types.map((type) => (
            <Chip
              key={`type-${type}`}
              icon={<Tag className="h-3 w-3 shrink-0" aria-hidden="true" />}
              label={notificationJobTypeLabel(type)}
              onRemove={() => remove({ types: search.types.filter((item) => item !== type) })}
            />
          ))}
          {search.date ? (
            <Chip
              icon={<CalendarDays className="h-3 w-3 shrink-0" aria-hidden="true" />}
              label={dateFilterLabel(search.date)}
              onRemove={() => remove({ date: null })}
            />
          ) : null}
          {search.text.trim() ? (
            <Chip label={`"${search.text.trim()}"`} onRemove={() => remove({ text: '' })} />
          ) : null}
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search notifications"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listboxId}
            aria-activedescendant={showList ? optionId(activeIndex) : undefined}
            value={draft}
            placeholder={isSearchEmpty(search) ? 'Search type, staff, date or text' : 'Add filter'}
            onChange={(event) => {
              onDraftChange(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            className="min-w-[8rem] flex-1 bg-transparent py-0.5 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
          />
        </div>
        <button
          type="button"
          ref={dateButtonRef}
          aria-label="Filter by date"
          aria-expanded={dateOpen}
          onClick={() => {
            setDateOpen((value) => !value);
            setOpen(false);
          }}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            search.date ? 'text-blue-600 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
          }`}
        >
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={isFavorite ? 'Remove from favourites' : 'Save as favourite'}
          aria-pressed={isFavorite}
          title={isFavorite ? 'Remove from favourites' : 'Save as favourite'}
          disabled={!canFavorite}
          onClick={onToggleFavorite}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40 ${
            isFavorite ? 'text-amber-500' : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
          }`}
        >
          <Star className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>
      </div>

      {showList ? (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Search suggestions"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {suggestions.map((suggestion, index) => {
            const heading = suggestion.kind !== lastKind ? GROUP_LABELS[suggestion.kind] : null;
            lastKind = suggestion.kind;
            const active = index === activeIndex;
            return (
              <li
                key={`${suggestion.kind}-${suggestionText(suggestion)}`}
                id={optionId(index)}
                role="option"
                aria-selected={active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => pick(suggestion)}
                className={`flex cursor-pointer items-baseline gap-3 px-3 py-1.5 text-sm ${
                  active ? 'bg-blue-50 text-blue-900 dark:bg-blue-900/40 dark:text-blue-100' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                <span className="w-12 shrink-0 text-[11px] font-medium text-slate-500 dark:text-slate-400" aria-hidden="true">
                  {heading}
                </span>
                <span className="min-w-0 break-words">{suggestionText(suggestion)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {dateOpen ? (
        <DatePopover
          value={search.date}
          onPick={(date) => {
            onSearchChange({ ...search, date });
            setDateOpen(false);
          }}
        />
      ) : null}
    </div>
  );
};

interface NotificationFavoritesRowProps {
  favorites: NotificationFavorite[];
  counts: number[];
  activeId: string | null;
  onApply: (favorite: NotificationFavorite) => void;
}

/**
 * Up to 5 saved searches as one row of equal tiles. A name may use two short
 * lines so most names show in full; longer ones end with an ellipsis (full name on hover).
 */
export const NotificationFavoritesRow: React.FC<NotificationFavoritesRowProps> = ({ favorites, counts, activeId, onApply }) => {
  if (favorites.length === 0) {
    return (
      <p className="flex items-center gap-1.5 truncate text-xs text-slate-500 dark:text-slate-400">
        <Star className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Star a search to pin it here
      </p>
    );
  }

  return (
    <div
      role="group"
      aria-label="Favourite filters"
      className="grid gap-1 pt-1.5 sm:gap-1.5"
      style={{ gridTemplateColumns: `repeat(${favorites.length}, minmax(0, 1fr))` }}
    >
      {favorites.map((favorite, index) => {
        const active = favorite.id === activeId;
        const unread = counts[index] || 0;
        return (
          <button
            key={favorite.id}
            type="button"
            aria-pressed={active}
            title={favorite.name}
            onClick={() => onApply(favorite)}
            className={`relative flex min-h-[2.5rem] min-w-0 items-center rounded-lg border px-1.5 py-1 text-left sm:px-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-[0.98] motion-reduce:active:scale-100 ${
              active
                ? 'border-blue-500 bg-blue-600 text-white dark:border-blue-400'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span className="min-w-0 flex-1 break-words hyphens-auto text-[11px] font-medium leading-tight tracking-tight line-clamp-2 sm:tracking-normal">{favorite.name}</span>
            {/* The count sits on the corner so the name keeps the tile's full width. */}
            {unread > 0 ? (
              <span
                className="absolute -right-1 -top-1.5 rounded-full bg-blue-600 px-1 text-[10px] font-semibold leading-4 text-white ring-2 ring-white dark:ring-slate-900"
                aria-label={`${unread} unread`}
              >
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
};
