import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { StaffActivityOverview as OverviewData } from '../../../services/staffActivityService';
import StaffActivityDetail, { Period, StaffActivityView } from './StaffActivityDetail';
import StaffActivityOverview from './StaffActivityOverview';
import { DATE_PATTERN, toIsoDate } from './staffActivityFormat';

interface StaffActivityProps {
  initialUserId?: string;
  initialDate?: string;
}

/**
 * Overview: every staff member's day as cards. Detail: one employee's timeline.
 * `pushed` marks a detail entry this page added to history, so "All staff"
 * may go Back to the cards instead of adding another entry.
 */
type Screen =
  | { mode: 'overview'; date: string; scrollTop: number }
  | { mode: 'detail'; date: string; scrollTop: number; view: StaffActivityView; pushed: boolean };

const HISTORY_KEY = 'staffActivity';
const PERIODS: Period[] = ['today', 'week', 'month', 'date'];

const readState = (): Record<string, unknown> => (
  window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
);

const parseView = (value: unknown): StaffActivityView | null => {
  if (!value || typeof value !== 'object') return null;
  const saved = value as Record<string, unknown>;
  if (typeof saved.userId !== 'string' || !saved.userId) return null;
  const date = typeof saved.date === 'string' && DATE_PATTERN.test(saved.date) ? saved.date : '';
  const period = PERIODS.includes(saved.period as Period) ? (saved.period as Period) : 'today';
  return { userId: saved.userId, period: period === 'date' && !date ? 'today' : period, date };
};

const parseScreen = (value: unknown, today: string): Screen | null => {
  if (!value || typeof value !== 'object') return null;
  const saved = value as Record<string, unknown>;
  const date = typeof saved.date === 'string' && DATE_PATTERN.test(saved.date) && saved.date <= today ? saved.date : today;
  const scrollTop = Math.max(0, Number(saved.scrollTop) || 0);
  if (saved.mode === 'overview') return { mode: 'overview', date, scrollTop };
  const view = parseView(saved.mode === 'detail' ? saved.view : saved);
  return view ? { mode: 'detail', date, scrollTop, view, pushed: saved.pushed === true } : null;
};

const viewForDay = (userId: string, date: string, today: string): StaffActivityView => (
  date === today ? { userId, period: 'today', date: '' } : { userId, period: 'date', date }
);

const writeScreen = (screen: Screen, mode: 'push' | 'replace') => {
  const next = { ...readState(), [HISTORY_KEY]: screen };
  if (mode === 'push') window.history.pushState(next, '', window.location.href);
  else window.history.replaceState(next, '', window.location.href);
};

export default function StaffActivity({ initialUserId, initialDate }: StaffActivityProps) {
  const [screen, setScreen] = useState<Screen>(() => {
    const today = toIsoDate(new Date());
    const saved = parseScreen(readState()[HISTORY_KEY], today);
    if (saved) return saved;
    if (initialUserId) {
      const date = initialDate && DATE_PATTERN.test(initialDate) ? initialDate : today;
      return { mode: 'detail', date, scrollTop: 0, view: viewForDay(initialUserId, date, today), pushed: false };
    }
    return { mode: 'overview', date: today, scrollTop: 0 };
  });
  // Bumped when the screen comes from history or a card, so the detail remounts with that view.
  const [revision, setRevision] = useState(0);
  const overviewCacheRef = useRef(new Map<string, OverviewData>());

  // Keep this entry's state current so a reload or browser Back lands on the same screen.
  useEffect(() => {
    writeScreen(screen, 'replace');
  }, [screen]);

  useEffect(() => {
    const sync = () => {
      const next = parseScreen(readState()[HISTORY_KEY], toIsoDate(new Date()));
      if (!next) return;
      setScreen(next);
      setRevision((value) => value + 1);
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const openDetail = useCallback((userId: string, scrollTop: number) => {
    const today = toIsoDate(new Date());
    // Remember where the cards were scrolled, then add an entry for the detail.
    writeScreen({ mode: 'overview', date: screen.date, scrollTop }, 'replace');
    const next: Screen = { mode: 'detail', date: screen.date, scrollTop, view: viewForDay(userId, screen.date, today), pushed: true };
    writeScreen(next, 'push');
    setScreen(next);
    setRevision((value) => value + 1);
  }, [screen.date]);

  const backToOverview = useCallback(() => {
    if (screen.mode === 'detail' && screen.pushed) {
      window.history.back();
      return;
    }
    setScreen((current) => ({ mode: 'overview', date: current.date, scrollTop: current.scrollTop }));
  }, [screen]);

  const changeDate = useCallback((date: string) => {
    setScreen({ mode: 'overview', date, scrollTop: 0 });
  }, []);

  const changeView = useCallback((view: StaffActivityView) => {
    setScreen((current) => (current.mode === 'detail' ? { ...current, view } : current));
  }, []);

  if (screen.mode === 'detail') {
    return (
      <StaffActivityDetail
        key={revision}
        initialView={screen.view}
        onViewChange={changeView}
        onBack={backToOverview}
      />
    );
  }

  return (
    <StaffActivityOverview
      key={screen.date}
      date={screen.date}
      onDateChange={changeDate}
      onOpen={openDetail}
      initialScrollTop={screen.scrollTop}
      cache={overviewCacheRef.current}
    />
  );
}
