import { useEffect, useRef } from 'react';
import { AVAILABLE_APP_MODULES, MODULE_ID_ALIASES } from '../constants';
import { getLocalAuthSession } from '../services/localAuthService';
import { recordHeartbeat, recordPageVisit } from '../services/pageActivityService';

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const INPUT_EVENTS = ['keydown', 'pointerdown', 'mousemove', 'wheel', 'scroll'] as const;

const getModuleLabel = (moduleId: string): string =>
  AVAILABLE_APP_MODULES.find((module) => module.id === moduleId)?.label ?? moduleId;

export const useStaffActivityTracking = (activeTab: string, userId?: string | null): void => {
  const moduleId = MODULE_ID_ALIASES[activeTab] || activeTab;
  const moduleIdRef = useRef(moduleId);
  moduleIdRef.current = moduleId;
  const lastInputAtRef = useRef(0);
  const lastVisitAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!moduleId) return;
    // userId re-runs this after login/user switch on the same tab.
    // Only stamp visits that can actually be sent; otherwise a pre-login mount would suppress the first real open.
    if (!getLocalAuthSession()?.token) return;
    const visitKey = `${userId ?? ''}:${moduleId}`;
    const now = Date.now();
    const lastVisitAt = lastVisitAtRef.current[visitKey];
    if (lastVisitAt !== undefined && now - lastVisitAt < FIVE_MINUTES_MS) return;
    lastVisitAtRef.current[visitKey] = now;
    void recordPageVisit(moduleId, getModuleLabel(moduleId), 'open');
  }, [moduleId, userId]);

  useEffect(() => {
    const markInput = () => {
      lastInputAtRef.current = Date.now();
    };
    const options: AddEventListenerOptions = { passive: true, capture: true };
    INPUT_EVENTS.forEach((eventName) => window.addEventListener(eventName, markInput, options));

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastInputAtRef.current >= FIVE_MINUTES_MS) return;
      void recordHeartbeat(moduleIdRef.current);
    }, FIVE_MINUTES_MS);

    const handleBeforePrint = () => {
      const currentModuleId = moduleIdRef.current;
      void recordPageVisit(currentModuleId, getModuleLabel(currentModuleId), 'print');
    };
    window.addEventListener('beforeprint', handleBeforePrint);

    return () => {
      INPUT_EVENTS.forEach((eventName) => window.removeEventListener(eventName, markInput, options));
      window.clearInterval(intervalId);
      window.removeEventListener('beforeprint', handleBeforePrint);
    };
  }, []);
};
