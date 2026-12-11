import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StaffActivity from '../StaffActivity';
import { statusFor } from '../StaffActivityOverview';
import type { StaffActivityDay } from '../../../../services/staffActivityService';

const { fetchStaffActivity, fetchStaffActivityUsers, fetchStaffActivityOverview } = vi.hoisted(() => ({
  fetchStaffActivity: vi.fn(),
  fetchStaffActivityUsers: vi.fn(),
  fetchStaffActivityOverview: vi.fn(),
}));

vi.mock('../../../../services/staffActivityService', () => ({
  fetchStaffActivity,
  fetchStaffActivityUsers,
  fetchStaffActivityOverview,
}));

const emptySummary = {
  first_at: null,
  last_at: null,
  active_minutes: 0,
  page_count: 0,
  view_count: 0,
  action_count: 0,
  call_count: 0,
  call_seconds: 0,
  missed_call_count: 0,
  print_count: 0,
  idle_gaps: [],
};

const fullDay: StaffActivityDay = {
  date: '2026-12-10',
  summary: {
    first_at: '2026-12-10 09:02:00',
    last_at: '2026-12-10 17:41:00',
    active_minutes: 320,
    page_count: 61,
    view_count: 14,
    action_count: 38,
    call_count: 2,
    call_seconds: 185,
    missed_call_count: 2,
    print_count: 1,
    idle_gaps: [{ from: '2026-12-10 13:05:00', to: '2026-12-10 14:55:00', minutes: 110 }],
  },
  events: [
    { kind: 'page', at: '2026-12-10 09:02:00', page: 'Sales Report' },
    {
      kind: 'views',
      at: '2026-12-10 09:20:00',
      to: '2026-12-10 09:41:00',
      page: 'Customer Database',
      count: 2,
      items: [
        { kind: 'view', at: '2026-12-10 09:20:00', page: 'Customer Database', refno: 'C-100', detail: '', ref_label: 'ABC Trading' },
        { kind: 'view', at: '2026-12-10 09:41:00', page: 'Customer Database', refno: '', detail: "search: 'juan'" },
      ],
    },
    {
      kind: 'action',
      at: '2026-12-10 10:15:00',
      page: 'Call Report',
      action: 'Create',
      refno: 'DCR-0354',
      detail: 'Juan Dela Cruz',
      label: 'Created Call Report record',
    },
    {
      kind: 'action',
      at: '2026-12-10 10:20:00',
      page: 'Sales Order',
      action: 'Approve',
      refno: 'SO-1',
      detail: '',
      label: 'Approve',
    },
    { kind: 'call', at: '2026-12-10 11:00:00', page: '', action: 'outbound', refno: '09171234567', detail: '130' },
    { kind: 'call', at: '2026-12-10 11:10:00', page: '', action: 'inbound', refno: '09180000000', detail: '0' },
    { kind: 'call', at: '2026-12-10 11:20:00', page: '', action: 'missed', refno: '09190000000', detail: '0' },
    { kind: 'print', at: '2026-12-10 12:30:00', page: 'Sales Report' },
    { kind: 'idle', at: '2026-12-10 13:05:00', to: '2026-12-10 14:55:00', minutes: 110 },
  ],
};

const olderDay: StaffActivityDay = {
  date: '2026-12-03',
  summary: { ...emptySummary, first_at: '2026-12-03 08:00:00', last_at: '2026-12-03 08:00:00', page_count: 1 },
  events: [{ kind: 'page', at: '2026-12-03 08:00:00', page: 'Daily Call Monitoring' }],
};

const users = [
  { user_id: '7', name: 'Anna Cruz' },
  { user_id: '9', name: 'Ben Reyes' },
];

const overview = {
  date: '2026-12-11',
  server_now: '2026-12-11 10:00:00',
  items: [
    {
      user_id: '7',
      name: 'Anna Cruz',
      summary: {
        ...emptySummary,
        first_at: '2026-12-11 07:02:00',
        last_at: '2026-12-11 09:55:00',
        active_minutes: 95,
        action_count: 12,
        call_count: 4,
        missed_call_count: 1,
        view_count: 30,
        active_by_hour: Array.from({ length: 24 }, (_, hour) => (hour >= 7 && hour <= 9 ? 30 : 0)),
        idle_gaps: [{ from: '2026-12-11 07:10:00', to: '2026-12-11 08:00:00', minutes: 50 }],
      },
      last_event: {
        kind: 'action', at: '2026-12-11 09:55:00', page: 'Call Report', action: 'Create', refno: 'DCR-1', detail: '', label: 'Created Call Report record',
      },
    },
    {
      user_id: '9',
      name: 'Ben Reyes',
      summary: { ...emptySummary, first_at: '2026-12-11 08:00:00', last_at: '2026-12-11 08:30:00', view_count: 2 },
      last_event: { kind: 'view', at: '2026-12-11 08:30:00', page: 'Customer Database', refno: 'C-1', detail: '', ref_label: 'ABC Trading' },
    },
    { user_id: '11', name: 'Cara Lim', summary: null, last_event: null },
  ],
};

const pickEmployee = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: /employee/i }));
  fireEvent.click(await screen.findByRole('button', { name }));
};

describe('StaffActivity', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 10, 0, 0));
    window.history.replaceState({ other: 'keep' }, '', window.location.href);
    fetchStaffActivityUsers.mockResolvedValue(users);
    fetchStaffActivity.mockResolvedValue({ days: [fullDay], next_before: null });
    fetchStaffActivityOverview.mockResolvedValue(overview);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('opens on every staff member\'s cards without choosing anyone', async () => {
    render(<StaffActivity />);

    const working = await screen.findByRole('list', { name: 'Staff with activity' });
    await waitFor(() => expect(fetchStaffActivityOverview).toHaveBeenCalledWith('2026-12-11'));
    expect(fetchStaffActivity).not.toHaveBeenCalled();

    const anna = within(working).getByRole('button', { name: /Anna Cruz/ });
    expect(within(anna).getByText('Active now')).toBeInTheDocument();
    expect(within(anna).getByText('7:02 AM to 9:55 AM')).toBeInTheDocument();
    expect(within(anna).getByText('1h 35m')).toBeInTheDocument();
    expect(within(anna).getByText('1 missed')).toBeInTheDocument();
    expect(within(anna).getByText('Longest idle 50m, 7:10 AM to 8:00 AM')).toBeInTheDocument();
    expect(within(anna).getByText('Created Call Report record')).toBeInTheDocument();

    const ben = within(working).getByRole('button', { name: /Ben Reyes/ });
    expect(within(ben).getByText('Idle 1h 30m')).toBeInTheDocument();
    expect(within(ben).getByText('Viewed Customer Database: ABC Trading')).toBeInTheDocument();

    const absent = screen.getByRole('region', { name: 'No activity today (1)' });
    expect(within(absent).getByRole('button', { name: /Cara Lim/ })).toHaveTextContent('No activity today');
    expect(screen.getByText(/of 3 staff active today/)).toHaveTextContent('2 of 3 staff active today');
  });

  it('stops counting idle time at 9 PM office close', () => {
    const at = (lastAt: string) => ({ user_id: '1', name: 'X', summary: { ...emptySummary, first_at: lastAt, last_at: lastAt }, last_event: null });
    // Left at 5:36 PM, viewed at 11:15 PM: idle only until 9 PM.
    expect(statusFor(at('2026-12-11 17:36:00'), true, '2026-12-11 23:15:00')).toEqual({ tone: 'idle', label: 'Idle 3h 24m' });
    // Before 9 PM the idle clock still runs normally.
    expect(statusFor(at('2026-12-11 17:36:00'), true, '2026-12-11 19:00:00')).toEqual({ tone: 'idle', label: 'Idle 1h 24m' });
    // Working past 9 PM is never called idle.
    expect(statusFor(at('2026-12-11 21:30:00'), true, '2026-12-11 23:00:00')).toEqual({ tone: 'away', label: 'Last active 1h 30m ago' });
    // Under 45 idle minutes before close.
    expect(statusFor(at('2026-12-11 20:30:00'), true, '2026-12-11 21:30:00')).toEqual({ tone: 'away', label: 'Last active 1h ago' });
    expect(statusFor(at('2026-12-11 22:55:00'), true, '2026-12-11 23:00:00')).toEqual({ tone: 'active', label: 'Active now' });
  });

  it('opens a card\'s timeline and All staff goes back to the cards', async () => {
    render(<StaffActivity />);
    fireEvent.click(await screen.findByRole('button', { name: /Anna Cruz/ }));

    await waitFor(() => expect(fetchStaffActivity).toHaveBeenCalledWith({
      userId: '7', dateFrom: '2026-12-11', dateTo: '2026-12-11',
    }));
    expect(window.history.state.staffActivity).toMatchObject({ mode: 'detail', pushed: true, view: { userId: '7', period: 'today' } });

    fireEvent.click(screen.getByRole('button', { name: 'All staff' }));
    expect(await screen.findByRole('list', { name: 'Staff with activity' })).toBeInTheDocument();
    expect(window.history.state).toMatchObject({ other: 'keep', staffActivity: { mode: 'overview', date: '2026-12-11' } });
  });

  it('previous day loads that day and has no live status', async () => {
    render(<StaffActivity />);
    await screen.findByRole('list', { name: 'Staff with activity' });
    fetchStaffActivityOverview.mockResolvedValue({ ...overview, date: '2026-12-10' });

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() => expect(fetchStaffActivityOverview).toHaveBeenLastCalledWith('2026-12-10'));
    expect(await screen.findByText('Thu, Dec 10, 2026')).toBeInTheDocument();
    expect(screen.queryByText('Active now')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next day' })).toBeEnabled();
  });

  it('shows overview errors with Retry', async () => {
    fetchStaffActivityOverview.mockRejectedValueOnce(new Error('Server is busy'));
    render(<StaffActivity />);
    expect(await screen.findByText('Server is busy')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('list', { name: 'Staff with activity' })).toBeInTheDocument();
  });

  it('renders_summary_and_idle_line', async () => {
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);

    expect(await screen.findByText('Idle 1h 50m')).toBeInTheDocument();
    const summary = screen.getByRole('list', { name: 'Summary for Thu, Dec 10, 2026' });
    expect(within(summary).getByText('9:02 AM – 5:41 PM')).toBeInTheDocument();
    expect(within(summary).getByText('5h 20m')).toBeInTheDocument();
    expect(within(summary).getByText('38')).toBeInTheDocument();
    expect(within(summary).getByText('61')).toBeInTheDocument();
    expect(within(summary).getByText('14')).toBeInTheDocument();
    expect(within(summary).getByText('2 · 3m 5s · 2 missed')).toBeInTheDocument();
    expect(within(summary).getByText('1h 50m (1:05 PM – 2:55 PM)')).toBeInTheDocument();

    expect(screen.getByText('Opened Sales Report')).toBeInTheDocument();
    expect(screen.getByText('Created Call Report record')).toBeInTheDocument();
    // The page is already in the label; the audit detail (often the customer) is shown instead.
    expect(screen.getByText('DCR-0354 · Juan Dela Cruz')).toBeInTheDocument();
    expect(screen.getByText('Sales Order · SO-1')).toBeInTheDocument();
    expect(screen.getByText('Called 09171234567 · 2m 10s')).toBeInTheDocument();
    expect(screen.getByText('Call from 09180000000')).toBeInTheDocument();
    expect(screen.getByText('Missed call from 09190000000')).toBeInTheDocument();
    expect(screen.getByText('Printed from Sales Report')).toBeInTheDocument();
  });

  it('hides long IDs and opens the record from a timeline row', async () => {
    fetchStaffActivity.mockResolvedValue({
      days: [{
        date: '2026-12-10',
        summary: { ...emptySummary, first_at: '2026-12-10 09:07:00', last_at: '2026-12-10 09:09:00', action_count: 2 },
        events: [
          {
            kind: 'action', at: '2026-12-10 09:07:00', page: 'Daily Call Monitoring Dashboard', action: 'Add Customers Sales Report Messages',
            refno: '102026112816092253581', detail: 'ID: 102026112816092253581', label: 'Add Customers Sales Report Messages',
            ref_label: 'ABC Motors', ref_type: 'customer',
          },
          { kind: 'action', at: '2026-12-10 09:09:00', page: 'Invoice', action: 'Create', refno: 'TT-1573', detail: '', label: 'Created Invoice record' },
        ],
      }],
      next_before: null,
    });
    const navigate = vi.fn();
    window.addEventListener('workflow:navigate', navigate);
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);

    const customerLink = await screen.findByRole('button', { name: 'Add Customers Sales Report Messages' });
    expect(screen.getByText('Daily Call Monitoring Dashboard · ABC Motors')).toBeInTheDocument();
    expect(screen.queryByText(/102026112816092253581/)).not.toBeInTheDocument();

    fireEvent.click(customerLink);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect((navigate.mock.calls[0][0] as CustomEvent).detail).toEqual({
      tab: 'sales-database-customer-database', payload: { contactId: '102026112816092253581' }, mode: 'push',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Created Invoice record' }));
    expect((navigate.mock.calls[1][0] as CustomEvent).detail).toMatchObject({ tab: 'sales-transaction-invoice', payload: { invoiceRefNo: 'TT-1573' } });
    window.removeEventListener('workflow:navigate', navigate);
  });

  it('views_group_expands', async () => {
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);

    const toggle = await screen.findByRole('button', {
      name: 'Viewed Customer Database — 2 records · 9:20 AM–9:41 AM',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('ABC Trading')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('ABC Trading')).toBeInTheDocument();
    expect(screen.queryByText('C-100')).not.toBeInTheDocument();
    expect(screen.getByText("search: 'juan'")).toBeInTheDocument();
  });

  it('shows_single_customer_view_by_name_and_falls_back_to_id', async () => {
    fetchStaffActivity.mockResolvedValue({
      days: [{
        date: '2026-12-10',
        summary: { ...emptySummary, first_at: '2026-12-10 09:00:00', last_at: '2026-12-10 09:30:00', view_count: 2, call_count: 1, call_seconds: 30 },
        events: [
          {
            kind: 'views', at: '2026-12-10 09:00:00', to: '2026-12-10 09:00:00', page: 'Customer Database', count: 1,
            items: [{ kind: 'view', at: '2026-12-10 09:00:00', page: 'Customer Database', refno: 'C-100', detail: '', ref_label: 'ABC Trading' }],
          },
          { kind: 'page', at: '2026-12-10 09:10:00', page: 'Invoice' },
          {
            kind: 'views', at: '2026-12-10 09:30:00', to: '2026-12-10 09:30:00', page: 'Customer Database', count: 1,
            items: [{ kind: 'view', at: '2026-12-10 09:30:00', page: 'Customer Database', refno: 'C-200', detail: '' }],
          },
        ],
      }],
      next_before: null,
    });
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);

    expect(await screen.findByRole('button', { name: 'Viewed Customer Database · ABC Trading · 9:00 AM' })).toBeInTheDocument();
    const fallback = screen.getByRole('button', { name: 'Viewed Customer Database — 1 record · 9:30 AM' });
    fireEvent.click(fallback);
    expect(screen.getByText('C-200')).toBeInTheDocument();
    const summary = screen.getByRole('list', { name: 'Summary for Thu, Dec 10, 2026' });
    expect(within(summary).getByText('1 · 0m 30s')).toBeInTheDocument();
  });

  it('empty_period_message', async () => {
    fetchStaffActivity.mockResolvedValue({ days: [], next_before: null });
    render(<StaffActivity initialUserId="7" />);
    expect(await screen.findByText('No activity recorded for this period')).toBeInTheDocument();
  });

  it('prefills_from_initial_props', async () => {
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenCalledWith({
      userId: '7',
      dateFrom: '2026-12-10',
      dateTo: '2026-12-10',
    }));
    expect(await screen.findByRole('button', { name: /Anna Cruz/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-10');
  });

  it('load_more_uses_next_before', async () => {
    fetchStaffActivity
      .mockResolvedValueOnce({ days: [fullDay], next_before: '2026-12-10' })
      .mockResolvedValueOnce({ days: [olderDay], next_before: null });
    render(<StaffActivity initialUserId="7" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Load more days' }));
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenLastCalledWith({
      userId: '7',
      dateFrom: '2026-12-11',
      dateTo: '2026-12-11',
      before: '2026-12-10',
    }));
    expect(await screen.findByText('Opened Daily Call Monitoring')).toBeInTheDocument();
    expect(screen.getByText('Opened Sales Report')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more days' })).not.toBeInTheDocument();
  });

  it('period buttons set the date range and picking an employee loads today', async () => {
    render(<StaffActivity initialUserId="7" />);
    await pickEmployee('Ben Reyes');
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenLastCalledWith({
      userId: '9', dateFrom: '2026-12-11', dateTo: '2026-12-11',
    }));
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenLastCalledWith({
      userId: '9', dateFrom: '2026-12-07', dateTo: '2026-12-11',
    }));
    expect(screen.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenLastCalledWith({
      userId: '9', dateFrom: '2026-12-01', dateTo: '2026-12-11',
    }));
  });

  it('keeps the view in history state and restores it', async () => {
    const { unmount } = render(<StaffActivity initialUserId="7" />);
    await pickEmployee('Ben Reyes');
    fireEvent.click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(window.history.state).toMatchObject({
      other: 'keep',
      staffActivity: { mode: 'detail', view: { userId: '9', period: 'week', date: '' } },
    }));
    unmount();

    fetchStaffActivity.mockClear();
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenCalledWith({
      userId: '9', dateFrom: '2026-12-07', dateTo: '2026-12-11',
    }));
    expect(fetchStaffActivity).toHaveBeenCalledTimes(1);
  });

  it('ignores a slow response for an employee who is no longer selected', async () => {
    let resolveFirst!: (value: { days: StaffActivityDay[]; next_before: null }) => void;
    fetchStaffActivity
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ days: [], next_before: null });
    render(<StaffActivity initialUserId="7" />);
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenCalledTimes(1));

    await pickEmployee('Ben Reyes');
    expect(await screen.findByText('No activity recorded for this period')).toBeInTheDocument();

    await act(async () => { resolveFirst({ days: [fullDay], next_before: null }); });
    expect(screen.queryByText('Opened Sales Report')).not.toBeInTheDocument();
    expect(screen.getByText('No activity recorded for this period')).toBeInTheDocument();
  });

  it('shows no skeleton when the session ended during loading', async () => {
    fetchStaffActivity.mockRejectedValueOnce(new Error('Token expired'));
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);
    await waitFor(() => expect(fetchStaffActivity).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading activity' })).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows errors inline with a Retry button', async () => {
    fetchStaffActivity
      .mockRejectedValueOnce(new Error('Server is busy'))
      .mockResolvedValueOnce({ days: [fullDay], next_before: null });
    render(<StaffActivity initialUserId="7" initialDate="2026-12-10" />);

    expect(await screen.findByText('Server is busy')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Opened Sales Report')).toBeInTheDocument();
    expect(fetchStaffActivity).toHaveBeenCalledTimes(2);
  });
});
