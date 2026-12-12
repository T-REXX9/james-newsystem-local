import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Activity, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  fetchStaffActivityOverview,
  StaffActivityOverview as OverviewData,
  StaffActivityOverviewItem,
} from '../../../services/staffActivityService';
import { shouldSuppressAuthError } from '../../../services/localApiAuth';
import {
  addDays,
  DATE_PATTERN,
  describeLastEvent,
  errorMessage,
  formatCount,
  formatDayLabel,
  formatHour,
  formatMinutes,
  formatTime,
  formatTimeRange,
  parseServerTime,
  toIsoDate,
} from './staffActivityFormat';
import { ErrorNotice, StateMessage } from './StaffActivityShared';

/** Last activity within this many minutes counts as working right now. */
export const ACTIVE_NOW_MINUTES = 10;
/** Same threshold the server uses for idle gaps. */
export const IDLE_MINUTES = 45;
/** Office closes at 9 PM: idle time stops counting there. */
export const OFFICE_END_HOUR = 21;
const REFRESH_MS = 60_000;

interface StaffActivityOverviewProps {
  date: string;
  onDateChange: (date: string) => void;
  onOpen: (userId: string, scrollTop: number) => void;
  initialScrollTop?: number;
  /** Responses by date, kept by the parent so returning from a detail view shows cards at once. */
  cache: Map<string, OverviewData>;
}

type Tone = 'active' | 'idle' | 'away' | 'none' | 'past';

interface CardStatus {
  tone: Tone;
  label: string;
}

const TONE_CLASS: Record<Tone, string> = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200',
  idle: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200',
  away: 'border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-300',
  none: 'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-400',
  past: 'border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-300',
};

export const statusFor = (item: StaffActivityOverviewItem, isToday: boolean, serverNow: string): CardStatus => {
  const lastAt = item.summary?.last_at;
  if (!item.summary || !lastAt) return { tone: 'none', label: isToday ? 'No activity today' : 'No activity' };
  if (!isToday) return { tone: 'past', label: `Active ${formatMinutes(item.summary.active_minutes)}` };
  const now = parseServerTime(serverNow);
  const last = parseServerTime(lastAt);
  const minutes = now !== null && last !== null ? Math.max(0, Math.floor((now - last) / 60_000)) : 0;
  if (minutes <= ACTIVE_NOW_MINUTES) return { tone: 'active', label: 'Active now' };
  // Idle time stops at office close; work after 9 PM is never called idle.
  const officeEnd = parseServerTime(`${lastAt.slice(0, 10)} ${String(OFFICE_END_HOUR).padStart(2, '0')}:00:00`);
  const idleUntil = now !== null && officeEnd !== null ? Math.min(now, officeEnd) : now;
  const idleMinutes = idleUntil !== null && last !== null ? Math.floor((idleUntil - last) / 60_000) : 0;
  if (idleMinutes >= IDLE_MINUTES) return { tone: 'idle', label: `Idle ${formatMinutes(idleMinutes)}` };
  return { tone: 'away', label: `Last active ${formatMinutes(minutes)} ago` };
};

const levelClass = (minutes: number): string => {
  if (minutes <= 0) return 'bg-gray-100 dark:bg-gray-700/60';
  if (minutes <= 15) return 'bg-blue-200 dark:bg-blue-900';
  if (minutes <= 40) return 'bg-blue-400 dark:bg-blue-700';
  return 'bg-blue-600 dark:bg-blue-500';
};

const HourStrip: React.FC<{ byHour: number[]; firstAt: string | null; lastAt: string | null }> = ({ byHour, firstAt, lastAt }) => {
  const firstHour = firstAt ? Number(firstAt.slice(11, 13)) : 8;
  const lastHour = lastAt ? Number(lastAt.slice(11, 13)) : 17;
  const start = Math.min(7, Number.isFinite(firstHour) ? firstHour : 7);
  const end = Math.max(18, Number.isFinite(lastHour) ? lastHour : 18);
  const hours = Array.from({ length: end - start + 1 }, (_, index) => start + index);

  return (
    <span className="block" aria-hidden="true">
      <span className="flex gap-px">
        {hours.map((hour, index) => {
          const minutes = Number(byHour[hour]) || 0;
          // Edge blocks anchor the tip inward so it never runs off the card.
          const tipPosition = index === 0
            ? 'left-0'
            : index === hours.length - 1
              ? 'right-0'
              : 'left-1/2 -translate-x-1/2';
          return (
            // Shown on hover right away; the browser's own title tooltip waits about a second.
            <span key={hour} className={`group/hour relative h-5 min-w-0 flex-1 rounded-[3px] ${levelClass(minutes)}`}>
              <span
                className={`pointer-events-none absolute bottom-full z-20 mb-1.5 whitespace-nowrap rounded-md bg-gray-900 px-2 py-1 text-xs font-medium tabular-nums text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/hour:opacity-100 motion-reduce:transition-none dark:bg-gray-700 ${tipPosition}`}
              >
                {formatHour(hour)}: {formatMinutes(minutes)} active
              </span>
            </span>
          );
        })}
      </span>
      <span className="mt-1 flex justify-between text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
        <span>{formatHour(start)}</span>
        <span>{formatHour(end)}</span>
      </span>
    </span>
  );
};

const Stat: React.FC<{ label: string; value: string; note?: string }> = ({ label, value, note }) => (
  <span className="block min-w-0">
    <span className="block text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{value}</span>
    <span className="block text-xs text-gray-500 dark:text-gray-400">{label}</span>
    {note ? <span className="block text-xs text-amber-700 dark:text-amber-300">{note}</span> : null}
  </span>
);

const StatusPill: React.FC<{ status: CardStatus }> = ({ status }) => (
  <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${TONE_CLASS[status.tone]}`}>
    {status.label}
  </span>
);

const CARD_CLASS = 'flex w-full flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-blue-700';

const StaffCard = memo(function StaffCard({
  item,
  status,
  onOpen,
}: {
  item: StaffActivityOverviewItem;
  status: CardStatus;
  onOpen: (userId: string) => void;
}) {
  const { summary } = item;
  const handleClick = () => onOpen(item.user_id);

  if (!summary) {
    return (
      <button type="button" onClick={handleClick} className={`${CARD_CLASS} gap-0`}>
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0 break-words font-semibold text-gray-700 dark:text-gray-200">{item.name}</span>
          <StatusPill status={status} />
        </span>
      </button>
    );
  }

  const longestIdle = summary.idle_gaps?.[0];
  const missed = Number(summary.missed_call_count) || 0;

  return (
    <button type="button" onClick={handleClick} className={CARD_CLASS}>
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block break-words font-semibold text-gray-900 dark:text-white">{item.name}</span>
          <span className="block text-xs tabular-nums text-gray-500 dark:text-gray-400">
            {formatTimeRange(summary.first_at, summary.last_at, ' to ')}
          </span>
        </span>
        {status.tone === 'past' ? null : <StatusPill status={status} />}
      </span>
      <HourStrip byHour={summary.active_by_hour || []} firstAt={summary.first_at} lastAt={summary.last_at} />
      <span className="grid grid-cols-[repeat(auto-fit,minmax(4rem,1fr))] gap-2">
        <Stat label="Active" value={formatMinutes(summary.active_minutes)} />
        <Stat label="Actions" value={formatCount(summary.action_count)} />
        <Stat label="Calls" value={formatCount(summary.call_count)} note={missed > 0 ? `${formatCount(missed)} missed` : undefined} />
        <Stat label="Viewed" value={formatCount(summary.view_count)} />
      </span>
      {longestIdle ? (
        <span className="block text-xs text-amber-800 dark:text-amber-200">
          Longest idle {formatMinutes(longestIdle.minutes)}, {formatTimeRange(longestIdle.from, longestIdle.to, ' to ')}
        </span>
      ) : null}
      {item.last_event ? (
        <span className="block border-t border-gray-100 pt-2 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-300">
          <span className="font-medium text-gray-900 dark:text-white">Last:</span>{' '}
          <span className="break-words">{describeLastEvent(item.last_event)}</span>{' '}
          <span className="whitespace-nowrap tabular-nums text-gray-500 dark:text-gray-400">at {formatTime(item.last_event.at)}</span>
        </span>
      ) : null}
    </button>
  );
});

const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3';

const CardsSkeleton = () => (
  <div role="status" aria-label="Loading staff" className={GRID_CLASS}>
    {Array.from({ length: 6 }, (_, index) => (
      <div key={index} className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
        <div className="h-4 w-2/5 rounded bg-gray-200 motion-safe:animate-pulse dark:bg-gray-700" />
        <div className="h-5 rounded bg-gray-100 motion-safe:animate-pulse dark:bg-gray-700/60" />
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 4 }, (__, cell) => (
            <div key={cell} className="h-8 rounded bg-gray-100 motion-safe:animate-pulse dark:bg-gray-700/60" />
          ))}
        </div>
      </div>
    ))}
  </div>
);

type LoadStatus = 'loading' | 'ready' | 'error' | 'ended';

export default function StaffActivityOverview({ date, onDateChange, onOpen, initialScrollTop = 0, cache }: StaffActivityOverviewProps) {
  const [data, setData] = useState<OverviewData | null>(() => cache.get(date) || null);
  const [status, setStatus] = useState<LoadStatus>(() => (cache.has(date) ? 'ready' : 'loading'));
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);
  const scrollRestoredRef = useRef(false);

  const today = toIsoDate(new Date());
  const isToday = date === today;

  const load = useCallback(async (quiet: boolean) => {
    const seq = ++requestSeqRef.current;
    if (!quiet) {
      setStatus('loading');
      setError('');
    }
    try {
      const result = await fetchStaffActivityOverview(date);
      if (seq !== requestSeqRef.current) return;
      cache.set(date, result);
      setData(result);
      setStatus('ready');
      setError('');
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      if (shouldSuppressAuthError(err)) {
        setStatus('ended');
        return;
      }
      // A failed background refresh keeps the cards already on screen.
      if (quiet) return;
      setError(errorMessage(err, 'Could not load staff activity.'));
      setStatus('error');
    }
  }, [cache, date]);

  useEffect(() => {
    const cached = cache.get(date);
    setData(cached || null);
    void load(Boolean(cached));
    return () => {
      requestSeqRef.current += 1;
    };
  }, [cache, date, load]);

  // Today's cards stay current while the page is visible.
  useEffect(() => {
    if (!isToday) return undefined;
    const refresh = () => {
      if (document.visibilityState === 'visible') void load(true);
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isToday, load]);

  useLayoutEffect(() => {
    if (scrollRestoredRef.current || status !== 'ready' || !scrollRef.current) return;
    scrollRestoredRef.current = true;
    if (initialScrollTop > 0) scrollRef.current.scrollTop = initialScrollTop;
  }, [initialScrollTop, status]);

  const handleOpen = useCallback((userId: string) => {
    onOpen(userId, scrollRef.current?.scrollTop || 0);
  }, [onOpen]);

  const handleDateInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    onDateChange(DATE_PATTERN.test(next) && next <= today ? next : today);
  };

  const items = data?.items || [];
  const serverNow = data?.server_now || '';
  const withStatus = items.map((item) => ({ item, status: statusFor(item, isToday, serverNow) }));
  const working = withStatus.filter(({ item }) => item.summary);
  const absent = withStatus.filter(({ item }) => !item.summary);
  const counts = {
    active: working.filter(({ status: s }) => s.tone === 'active').length,
    idle: working.filter(({ status: s }) => s.tone === 'idle').length,
  };

  let body: React.ReactNode;
  if (status === 'ended') {
    body = null;
  } else if (status === 'loading' && !data) {
    body = <CardsSkeleton />;
  } else if (status === 'error') {
    body = <ErrorNotice message={error} onRetry={() => void load(false)} />;
  } else if (items.length === 0) {
    body = <StateMessage>No staff accounts yet.</StateMessage>;
  } else {
    body = (
      <div className="space-y-6">
        <ul aria-label="Staff totals" className="flex flex-wrap gap-2 text-sm">
          <li className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
            <span className="font-semibold tabular-nums">{working.length}</span> of {items.length} staff active {isToday ? 'today' : 'this day'}
          </li>
          {isToday ? (
            <>
              <li className={`rounded-lg border px-3 py-1.5 ${TONE_CLASS.active}`}>
                <span className="font-semibold tabular-nums">{counts.active}</span> active now
              </li>
              <li className={`rounded-lg border px-3 py-1.5 ${TONE_CLASS.idle}`}>
                <span className="font-semibold tabular-nums">{counts.idle}</span> idle {IDLE_MINUTES}m or more
              </li>
            </>
          ) : null}
          {absent.length > 0 ? (
            <li className={`rounded-lg border px-3 py-1.5 ${TONE_CLASS.none}`}>
              <span className="font-semibold tabular-nums">{absent.length}</span> no activity
            </li>
          ) : null}
        </ul>
        {working.length > 0 ? (
          <ul aria-label="Staff with activity" className={GRID_CLASS}>
            {working.map(({ item, status: s }) => (
              <li key={item.user_id} className="min-w-0">
                <StaffCard item={item} status={s} onOpen={handleOpen} />
              </li>
            ))}
          </ul>
        ) : null}
        {absent.length > 0 ? (
          <section aria-labelledby="staff-activity-absent" className="space-y-2">
            <h2 id="staff-activity-absent" className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              No activity {isToday ? 'today' : 'this day'} ({absent.length})
            </h2>
            <ul className={GRID_CLASS}>
              {absent.map(({ item, status: s }) => (
                <li key={item.user_id} className="min-w-0">
                  <StaffCard item={item} status={s} onOpen={handleOpen} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }

  const navButton = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

  return (
    <div className="flex h-full min-w-0 flex-col bg-gray-50 dark:bg-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-800 sm:px-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-white">
          <Activity className="shrink-0 text-blue-600" aria-hidden="true" />
          Staff Activity
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-label="Previous day" onClick={() => onDateChange(addDays(date, -1))} className={navButton}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[9.5rem] text-center text-sm font-semibold text-gray-900 dark:text-white" aria-live="polite">
            {isToday ? 'Today' : formatDayLabel(date)}
          </span>
          <button type="button" aria-label="Next day" onClick={() => onDateChange(addDays(date, 1))} disabled={date >= today} className={navButton}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <input
            type="date"
            aria-label="Date"
            value={date}
            max={today}
            onChange={handleDateInput}
            className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
          />
          {!isToday ? (
            <button
              type="button"
              onClick={() => onDateChange(today)}
              className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              Today
            </button>
          ) : null}
        </div>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-4 sm:px-6">
        <div className="mx-auto w-full max-w-7xl">{body}</div>
      </div>
    </div>
  );
}
