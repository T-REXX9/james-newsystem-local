import React, { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Activity, ChevronRight, Eye, FileText, PencilLine, Phone, Printer } from 'lucide-react';
import SearchableSelect, { SearchableSelectOption } from '../../SearchableSelect';
import {
  fetchStaffActivity,
  fetchStaffActivityUsers,
  StaffActivityDay,
  StaffActivityEvent,
  StaffActivityUser,
} from '../../../services/staffActivityService';
import { shouldSuppressAuthError } from '../../../services/localApiAuth';

type Period = 'today' | 'week' | 'month' | 'date';

interface StaffActivityView {
  userId: string;
  period: Period;
  /** YYYY-MM-DD, used only when period is 'date'. */
  date: string;
}

interface StaffActivityProps {
  initialUserId?: string;
  initialDate?: string;
}

const HISTORY_KEY = 'staffActivity';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PERIODS: { id: Exclude<Period, 'date'>; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (value: number) => String(value).padStart(2, '0');
const toIsoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const rangeFor = (view: StaffActivityView, now: Date): { dateFrom: string; dateTo: string } => {
  const today = toIsoDate(now);
  if (view.period === 'date' && DATE_PATTERN.test(view.date)) return { dateFrom: view.date, dateTo: view.date };
  if (view.period === 'week') {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    return { dateFrom: toIsoDate(monday), dateTo: today };
  }
  if (view.period === 'month') {
    return { dateFrom: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)), dateTo: today };
  }
  return { dateFrom: today, dateTo: today };
};

const readHistoryView = (): StaffActivityView | null => {
  const saved = typeof window === 'undefined' ? null : window.history.state?.[HISTORY_KEY];
  if (!saved || typeof saved !== 'object' || typeof saved.userId !== 'string') return null;
  const period: Period = ['today', 'week', 'month', 'date'].includes(saved.period) ? saved.period : 'today';
  const date = typeof saved.date === 'string' && DATE_PATTERN.test(saved.date) ? saved.date : '';
  return { userId: saved.userId, period: period === 'date' && !date ? 'today' : period, date };
};

// Datetimes arrive as server-local "YYYY-MM-DD HH:MM:SS"; format the text, never convert time zones.
const formatTime = (value?: string | null): string => {
  const match = /(\d{2}):(\d{2})/.exec(String(value || '').slice(11));
  if (!match) return '—';
  const hours = Number(match[1]);
  return `${hours % 12 || 12}:${match[2]} ${hours >= 12 ? 'PM' : 'AM'}`;
};

const formatTimeRange = (from?: string | null, to?: string | null, separator = ' – '): string => {
  const start = formatTime(from);
  const end = formatTime(to);
  return start === end ? start : `${start}${separator}${end}`;
};

const formatDayLabel = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${weekday}, ${MONTHS[month - 1]} ${day}, ${year}`;
};

const formatMinutes = (minutes: number): string => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

const formatCallLength = (seconds: number | string): string => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}m ${total % 60}s`;
};

const formatCount = (value: number) => (Number(value) || 0).toLocaleString();

const hasText = (value?: string | null): value is string => Boolean(value && value.trim());

const describeCall = (event: Extract<StaffActivityEvent, { kind: 'call' }>): string => {
  const number = event.refno || 'unknown number';
  const direction = (event.action || '').trim().toLowerCase();
  const text = direction === 'missed'
    ? `Missed call from ${number}`
    : direction === 'inbound' ? `Call from ${number}` : `Called ${number}`;
  return Number(event.detail) > 0 ? `${text} · ${formatCallLength(event.detail)}` : text;
};

const formatCalls = (summary: StaffActivityDay['summary']): string => {
  const calls = summary.call_count ? `${formatCount(summary.call_count)} · ${formatCallLength(summary.call_seconds)}` : '0';
  const missed = Number(summary.missed_call_count) || 0;
  return missed > 0 ? `${calls} · ${formatCount(missed)} missed` : calls;
};

const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.trim() ? error.message.trim() : fallback;

const ErrorNotice: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
    <span className="min-w-0 flex-1 break-words">{message}</span>
    <button
      type="button"
      onClick={onRetry}
      className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 transition hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200 dark:hover:bg-rose-900/60"
    >
      Retry
    </button>
  </div>
);

const LoadingSkeleton = () => (
  <div role="status" aria-label="Loading activity" className="space-y-3">
    <div className="h-5 w-44 rounded bg-gray-200 motion-safe:animate-pulse dark:bg-gray-700" />
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-4">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="h-10 rounded bg-gray-100 motion-safe:animate-pulse dark:bg-gray-700/60" />
        ))}
      </div>
      <div className="mt-5 space-y-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="h-4 rounded bg-gray-100 motion-safe:animate-pulse dark:bg-gray-700/60" style={{ width: `${90 - index * 9}%` }} />
        ))}
      </div>
    </div>
  </div>
);

const StateMessage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
    {children}
  </div>
);

const TimeCell: React.FC<{ at: string }> = ({ at }) => (
  <span className="whitespace-nowrap pt-px text-xs tabular-nums text-gray-500 dark:text-gray-400">{formatTime(at)}</span>
);

const ROW_CLASS = 'grid grid-cols-[4.5rem_1rem_minmax(0,1fr)] items-start gap-x-3 px-4 py-2 text-sm';
const ICON_CLASS = 'mt-0.5 h-4 w-4 shrink-0';

const ViewsRow: React.FC<{ event: Extract<StaffActivityEvent, { kind: 'views' }> }> = ({ event }) => {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const count = Number(event.count) || event.items.length;
  const singleName = count === 1 ? event.items[0]?.ref_label : undefined;
  const summary = hasText(singleName)
    ? `Viewed ${event.page || 'a page'} · ${singleName} · ${formatTimeRange(event.at, event.to, '–')}`
    : `Viewed ${event.page || 'a page'} — ${count} ${count === 1 ? 'record' : 'records'} · ${formatTimeRange(event.at, event.to, '–')}`;

  return (
    <li className={ROW_CLASS}>
      <TimeCell at={event.at} />
      <Eye className={`${ICON_CLASS} text-gray-400 dark:text-gray-500`} aria-hidden="true" />
      <div className="min-w-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((value) => !value)}
          className="-mx-1 flex max-w-full items-start gap-1 rounded px-1 text-left text-gray-500 transition hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-400 dark:hover:text-gray-200"
        >
          <ChevronRight className={`mt-0.5 h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
          <span className="min-w-0 break-words">{summary}</span>
        </button>
        {open ? (
          <ul id={listId} className="mt-1 space-y-1 border-l border-gray-200 pl-3 dark:border-gray-700">
            {event.items.map((item, index) => (
              <li key={`${item.at}-${index}`} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 text-gray-500 dark:text-gray-400">
                <TimeCell at={item.at} />
                <span className="min-w-0 break-words">
                  {[hasText(item.ref_label) ? item.ref_label : item.refno, item.detail].filter(hasText).join(' · ') || 'List'}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
};

const TimelineRow: React.FC<{ event: StaffActivityEvent }> = ({ event }) => {
  switch (event.kind) {
    case 'idle':
      return (
        <li className="flex items-center gap-3 bg-amber-50 px-4 py-2 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <span className="h-px min-w-4 flex-1 bg-amber-300 dark:bg-amber-700" aria-hidden="true" />
          <span className="flex flex-wrap items-baseline justify-center gap-x-2 text-center text-sm">
            <span className="font-semibold">Idle {formatMinutes(event.minutes)}</span>
            <span className="text-xs tabular-nums text-amber-700 dark:text-amber-300">{formatTimeRange(event.at, event.to)}</span>
          </span>
          <span className="h-px min-w-4 flex-1 bg-amber-300 dark:bg-amber-700" aria-hidden="true" />
        </li>
      );
    case 'views':
      return <ViewsRow event={event} />;
    case 'page':
      return (
        <li className={ROW_CLASS}>
          <TimeCell at={event.at} />
          <FileText className={`${ICON_CLASS} text-gray-400 dark:text-gray-500`} aria-hidden="true" />
          <span className="min-w-0 break-words text-gray-500 dark:text-gray-400">Opened {event.page || 'a page'}</span>
        </li>
      );
    case 'print':
      return (
        <li className={ROW_CLASS}>
          <TimeCell at={event.at} />
          <Printer className={`${ICON_CLASS} text-blue-600 dark:text-blue-400`} aria-hidden="true" />
          <span className="min-w-0 break-words text-gray-900 dark:text-gray-100">Printed from {event.page || 'a page'}</span>
        </li>
      );
    case 'call':
      return (
        <li className={ROW_CLASS}>
          <TimeCell at={event.at} />
          <Phone className={`${ICON_CLASS} text-blue-600 dark:text-blue-400`} aria-hidden="true" />
          <span className="min-w-0 break-words text-gray-900 dark:text-gray-100">
            {describeCall(event)}
          </span>
        </li>
      );
    case 'action': {
      const label = event.label || event.action || 'Saved a record';
      // Skip the page when the label already names it; the audit detail is often the customer.
      const page = hasText(event.page) && !label.includes(event.page.trim()) ? event.page : '';
      const meta = [page, event.refno, event.detail].filter(hasText).join(' · ');
      return (
        <li className={ROW_CLASS}>
          <TimeCell at={event.at} />
          <PencilLine className={`${ICON_CLASS} text-blue-600 dark:text-blue-400`} aria-hidden="true" />
          <div className="min-w-0">
            <p className="break-words text-gray-900 dark:text-gray-100">{label}</p>
            {meta ? <p className="break-words text-xs text-gray-500 dark:text-gray-400">{meta}</p> : null}
          </div>
        </li>
      );
    }
    default:
      return null;
  }
};

const DaySection = memo(function DaySection({ day }: { day: StaffActivityDay }) {
  const headingId = useId();
  const label = formatDayLabel(day.date);
  const { summary } = day;
  const longestIdle = summary.idle_gaps?.[0];
  const stats: { label: string; value: string }[] = [
    { label: 'First – last', value: formatTimeRange(summary.first_at, summary.last_at) },
    { label: 'Active', value: formatMinutes(summary.active_minutes) },
    { label: 'Actions', value: formatCount(summary.action_count) },
    { label: 'Calls', value: formatCalls(summary) },
    { label: 'Pages', value: formatCount(summary.page_count) },
    { label: 'Records viewed', value: formatCount(summary.view_count) },
    {
      label: 'Longest idle',
      value: longestIdle ? `${formatMinutes(longestIdle.minutes)} (${formatTimeRange(longestIdle.from, longestIdle.to)})` : 'None',
    },
  ];

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h2
        id={headingId}
        className="sticky top-0 z-10 -mx-1 bg-gray-50/95 px-1 py-2 text-sm font-semibold text-gray-900 backdrop-blur-sm dark:bg-gray-900/95 dark:text-white"
      >
        {label}
      </h2>
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <ul
          aria-label={`Summary for ${label}`}
          className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-x-4 gap-y-3 border-b border-gray-200 bg-gray-50/60 p-4 dark:border-gray-700 dark:bg-gray-900/30"
        >
          {stats.map((stat) => (
            <li key={stat.label} className="min-w-0">
              <span className="block text-xs font-medium text-gray-500 dark:text-gray-400">{stat.label}</span>
              <span className="block break-words text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{stat.value}</span>
            </li>
          ))}
        </ul>
        <ol aria-label={`Timeline for ${label}`} className="divide-y divide-gray-100 py-1 dark:divide-gray-700/50">
          {day.events.map((event, index) => (
            <TimelineRow key={`${event.kind}-${event.at}-${index}`} event={event} />
          ))}
        </ol>
      </div>
    </section>
  );
});

// 'ended': the session ended mid-load; the app shows login, so render nothing here.
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error' | 'ended';

export default function StaffActivity({ initialUserId, initialDate }: StaffActivityProps) {
  const [view, setView] = useState<StaffActivityView>(() => {
    const saved = readHistoryView();
    if (saved) return saved;
    const date = initialDate && DATE_PATTERN.test(initialDate) ? initialDate : '';
    return { userId: initialUserId || '', period: date ? 'date' : 'today', date };
  });
  const [users, setUsers] = useState<StaffActivityUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [days, setDays] = useState<StaffActivityDay[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [status, setStatus] = useState<LoadStatus>('idle');
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState('');

  const requestSeqRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const periodLabelId = useId();
  const employeeLabelId = useId();

  const today = toIsoDate(new Date());
  const { dateFrom, dateTo } = rangeFor(view, new Date());
  const { userId } = view;

  const loadUsers = useCallback(async (isCurrent: () => boolean = () => true) => {
    setUsersLoading(true);
    setUsersError('');
    try {
      const items = await fetchStaffActivityUsers();
      if (isCurrent()) setUsers(items);
    } catch (err) {
      if (isCurrent() && !shouldSuppressAuthError(err)) setUsersError(errorMessage(err, 'Could not load the employee list.'));
    } finally {
      if (isCurrent()) setUsersLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void loadUsers(() => active);
    return () => {
      active = false;
    };
  }, [loadUsers]);

  const loadFirstPage = useCallback(async (query: { userId: string; dateFrom: string; dateTo: string }) => {
    const seq = ++requestSeqRef.current;
    loadingMoreRef.current = false;
    setStatus('loading');
    setError('');
    setLoadMoreError('');
    setLoadingMore(false);
    setDays([]);
    setNextBefore(null);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    try {
      const page = await fetchStaffActivity(query);
      if (seq !== requestSeqRef.current) return;
      setDays(page.days);
      setNextBefore(page.next_before);
      setStatus('ready');
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      if (shouldSuppressAuthError(err)) {
        setStatus('ended');
        return;
      }
      setError(errorMessage(err, 'Could not load activity.'));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (!userId) return undefined;
    void loadFirstPage({ userId, dateFrom, dateTo });
    return () => {
      // A newer selection (or leaving the page) makes this response stale.
      requestSeqRef.current += 1;
    };
  }, [userId, dateFrom, dateTo, loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (!userId || !nextBefore || loadingMoreRef.current) return;
    const seq = requestSeqRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError('');
    try {
      const page = await fetchStaffActivity({ userId, dateFrom, dateTo, before: nextBefore });
      if (seq !== requestSeqRef.current) return;
      setDays((current) => [...current, ...page.days]);
      setNextBefore(page.next_before);
    } catch (err) {
      if (seq !== requestSeqRef.current || shouldSuppressAuthError(err)) return;
      setLoadMoreError(errorMessage(err, 'Could not load more days.'));
    } finally {
      if (seq === requestSeqRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [dateFrom, dateTo, nextBefore, userId]);

  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !nextBefore || status !== 'ready' || loadMoreError || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMoreRef.current();
      },
      { root: scrollRef.current, rootMargin: '300px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMoreError, nextBefore, status]);

  // Keep the selection in this history entry so browser Back returns to the same view.
  useEffect(() => {
    if (!view.userId) return;
    const current = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    window.history.replaceState({ ...current, [HISTORY_KEY]: view }, '', window.location.href);
  }, [view]);

  const employeeOptions = useMemo<SearchableSelectOption[]>(() => {
    const options = users.map((user) => ({ value: user.user_id, label: user.name, keywords: [user.user_id] }));
    if (userId && !usersLoading && !options.some((option) => option.value === userId)) {
      options.push({ value: userId, label: `Account ${userId}`, keywords: [userId] });
    }
    return options;
  }, [userId, users, usersLoading]);

  const handleEmployeeChange = (nextUserId: string) => {
    if (!nextUserId) return;
    setView((current) => ({ ...current, userId: nextUserId }));
  };

  const handlePeriodChange = (period: Exclude<Period, 'date'>) => {
    setView((current) => ({ ...current, period, date: '' }));
  };

  const handleDateChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const date = event.target.value;
    setView((current) => (DATE_PATTERN.test(date)
      ? { ...current, period: 'date', date }
      : { ...current, period: 'today', date: '' }));
  };

  const retry = () => {
    if (userId) void loadFirstPage({ userId, dateFrom, dateTo });
  };

  let body: React.ReactNode;
  if (status === 'ended') {
    body = null;
  } else if (!userId) {
    body = <StateMessage>Choose an employee to see their activity.</StateMessage>;
  } else if (status === 'loading' || status === 'idle') {
    body = <LoadingSkeleton />;
  } else if (status === 'error') {
    body = <ErrorNotice message={error} onRetry={retry} />;
  } else if (days.length === 0) {
    body = <StateMessage>No activity recorded for this period</StateMessage>;
  } else {
    body = (
      <div className="space-y-4">
        {days.map((day) => <DaySection key={day.date} day={day} />)}
        {nextBefore ? (
          <div ref={sentinelRef} className="flex flex-col items-center gap-2 py-2">
            {loadMoreError ? <p role="alert" className="text-sm text-rose-600 dark:text-rose-300">{loadMoreError}</p> : null}
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-wait disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              {loadingMore ? 'Loading…' : 'Load more days'}
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-gray-50 dark:bg-gray-900">
      <div className="space-y-4 border-b border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-800 sm:px-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-white">
          <Activity className="shrink-0 text-blue-600" aria-hidden="true" />
          Staff Activity
        </h1>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_16rem]">
            <span id={employeeLabelId} className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Employee</span>
            <SearchableSelect
              ariaLabelledBy={employeeLabelId}
              value={userId}
              options={employeeOptions}
              onChange={handleEmployeeChange}
              loading={usersLoading}
              placeholder="Choose an employee"
              searchPlaceholder="Search employee..."
              emptyMessage="No employees found"
              className="min-w-0"
              buttonClassName="rounded-lg border-gray-200 shadow-none dark:border-gray-700 dark:bg-gray-800"
            />
          </div>
          <div className="min-w-0">
            <span id={periodLabelId} className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Period</span>
            <div
              role="group"
              aria-labelledby={periodLabelId}
              className="flex flex-wrap gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5 dark:border-gray-700 dark:bg-gray-800"
            >
              {PERIODS.map((period) => {
                const pressed = view.period === period.id;
                return (
                  <button
                    key={period.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => handlePeriodChange(period.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      pressed
                        ? 'bg-blue-600 text-white'
                        : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
                    }`}
                  >
                    {period.label}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Date</span>
            <input
              type="date"
              value={view.period === 'date' ? view.date : ''}
              max={today}
              onChange={handleDateChange}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
            />
          </label>
        </div>
        {usersError ? <ErrorNotice message={usersError} onRetry={() => void loadUsers()} /> : null}
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-2 sm:px-6">
        <div className="mx-auto w-full max-w-5xl">{body}</div>
      </div>
    </div>
  );
}
