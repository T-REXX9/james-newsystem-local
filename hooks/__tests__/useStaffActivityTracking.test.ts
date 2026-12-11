import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStaffActivityTracking } from '../useStaffActivityTracking';

const mocks = vi.hoisted(() => ({
  requestLocalApi: vi.fn(),
  getLocalAuthSession: vi.fn(),
}));

vi.mock('../../services/localApiClient', () => ({ requestLocalApi: mocks.requestLocalApi }));
vi.mock('../../services/localAuthService', () => ({ getLocalAuthSession: mocks.getLocalAuthSession }));

const FIVE_MIN = 5 * 60 * 1000;
const callsTo = (path: string) => mocks.requestLocalApi.mock.calls.filter((call) => call[0] === path);

describe('useStaffActivityTracking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T08:00:00Z'));
    mocks.requestLocalApi.mockReset().mockResolvedValue({});
    mocks.getLocalAuthSession.mockReset().mockReturnValue({ token: 'tok' });
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('records_visit_on_tab_change', () => {
    const { rerender } = renderHook(({ tab }) => useStaffActivityTracking(tab), {
      initialProps: { tab: 'home' },
    });
    expect(mocks.requestLocalApi).toHaveBeenCalledWith('/page-visits', 'POST', {
      module_id: 'home',
      page_label: 'Daily Call Monitoring Dashboard',
      kind: 'open',
    });
    rerender({ tab: 'warehouse-inventory-product-database' });
    expect(mocks.requestLocalApi).toHaveBeenCalledWith('/page-visits', 'POST', {
      module_id: 'warehouse-inventory-product-database',
      page_label: 'Product Database',
      kind: 'open',
    });
  });

  it('skips_same_tab_within_5_min', () => {
    const { rerender } = renderHook(({ tab }) => useStaffActivityTracking(tab), {
      initialProps: { tab: 'home' },
    });
    rerender({ tab: 'warehouse-inventory-stock-movement' });
    vi.advanceTimersByTime(60 * 1000);
    rerender({ tab: 'home' });
    expect(callsTo('/page-visits')).toHaveLength(2);
    vi.advanceTimersByTime(FIVE_MIN);
    rerender({ tab: 'warehouse-inventory-stock-movement' });
    expect(callsTo('/page-visits')).toHaveLength(3);
  });

  it('heartbeat_only_after_input', () => {
    renderHook(() => useStaffActivityTracking('home'));
    vi.advanceTimersByTime(FIVE_MIN);
    expect(callsTo('/page-visits/heartbeat')).toHaveLength(0);
    vi.advanceTimersByTime(4 * 60 * 1000);
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(60 * 1000);
    expect(callsTo('/page-visits/heartbeat')).toHaveLength(1);
    expect(callsTo('/page-visits/heartbeat')[0][2]).toEqual({ module_id: 'home' });
    vi.advanceTimersByTime(FIVE_MIN);
    expect(callsTo('/page-visits/heartbeat')).toHaveLength(1);
  });

  it('no_heartbeat_when_hidden', () => {
    renderHook(() => useStaffActivityTracking('home'));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(FIVE_MIN);
    expect(callsTo('/page-visits/heartbeat')).toHaveLength(0);
  });

  it('print_is_recorded', () => {
    renderHook(() => useStaffActivityTracking('home'));
    window.dispatchEvent(new Event('beforeprint'));
    expect(mocks.requestLocalApi).toHaveBeenCalledWith('/page-visits', 'POST', {
      module_id: 'home',
      page_label: 'Daily Call Monitoring Dashboard',
      kind: 'print',
    });
  });

  it('service_errors_are_silent', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.requestLocalApi.mockRejectedValue(new Error('boom'));
    expect(() => renderHook(() => useStaffActivityTracking('home'))).not.toThrow();
    window.dispatchEvent(new Event('beforeprint'));
    await vi.advanceTimersByTimeAsync(0);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('does_not_stamp_visit_when_no_token', () => {
    mocks.getLocalAuthSession.mockReturnValue(null);
    const { rerender } = renderHook(({ tab }) => useStaffActivityTracking(tab), {
      initialProps: { tab: 'home' },
    });
    expect(callsTo('/page-visits')).toHaveLength(0);
    mocks.getLocalAuthSession.mockReturnValue({ token: 'tok' });
    rerender({ tab: 'warehouse-inventory-stock-movement' });
    rerender({ tab: 'home' });
    const modules = callsTo('/page-visits').map((call) => call[2].module_id);
    expect(modules).toEqual(['warehouse-inventory-stock-movement', 'home']);
  });

  it('heartbeat_and_print_use_latest_module', () => {
    const { rerender } = renderHook(({ tab }) => useStaffActivityTracking(tab), {
      initialProps: { tab: 'home' },
    });
    rerender({ tab: 'warehouse-inventory-stock-movement' });
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(FIVE_MIN - 1000);
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(1000);
    expect(callsTo('/page-visits/heartbeat')[0][2]).toEqual({ module_id: 'warehouse-inventory-stock-movement' });
    window.dispatchEvent(new Event('beforeprint'));
    const last = callsTo('/page-visits').at(-1);
    expect(last?.[2]).toMatchObject({ module_id: 'warehouse-inventory-stock-movement', kind: 'print' });
  });

  it('records_first_open_after_login_on_same_tab', () => {
    mocks.getLocalAuthSession.mockReturnValue(null);
    const { rerender } = renderHook(({ tab, user }) => useStaffActivityTracking(tab, user), {
      initialProps: { tab: 'home', user: undefined as string | undefined },
    });
    expect(callsTo('/page-visits')).toHaveLength(0);
    mocks.getLocalAuthSession.mockReturnValue({ token: 'tok' });
    rerender({ tab: 'home', user: 'u1' });
    expect(callsTo('/page-visits')).toHaveLength(1);
    mocks.getLocalAuthSession.mockReturnValue(null);
    rerender({ tab: 'home', user: undefined });
    mocks.getLocalAuthSession.mockReturnValue({ token: 'tok2' });
    rerender({ tab: 'home', user: 'u2' });
    expect(callsTo('/page-visits')).toHaveLength(2);
  });

  it('removes_listeners_and_timer_on_unmount', () => {
    const { unmount } = renderHook(() => useStaffActivityTracking('home'));
    unmount();
    window.dispatchEvent(new Event('keydown'));
    window.dispatchEvent(new Event('beforeprint'));
    vi.advanceTimersByTime(FIVE_MIN);
    expect(callsTo('/page-visits')).toHaveLength(1);
    expect(callsTo('/page-visits/heartbeat')).toHaveLength(0);
  });
});
