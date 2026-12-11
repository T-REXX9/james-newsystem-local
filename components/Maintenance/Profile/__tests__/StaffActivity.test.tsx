import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StaffActivity from '../StaffActivity';
import type { StaffActivityDay } from '../../../../services/staffActivityService';

const { fetchStaffActivity, fetchStaffActivityUsers } = vi.hoisted(() => ({
  fetchStaffActivity: vi.fn(),
  fetchStaffActivityUsers: vi.fn(),
}));

vi.mock('../../../../services/staffActivityService', () => ({
  fetchStaffActivity,
  fetchStaffActivityUsers,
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
        { kind: 'view', at: '2026-12-10 09:20:00', page: 'Customer Database', refno: 'ABC Trading', detail: '' },
        { kind: 'view', at: '2026-12-10 09:41:00', page: 'Customer Database', refno: '', detail: "search: 'juan'" },
      ],
    },
    {
      kind: 'action',
      at: '2026-12-10 10:15:00',
      page: 'Call Report',
      action: 'Create',
      refno: 'DCR-0354',
      detail: '',
      label: 'Created Call Report record',
    },
    { kind: 'call', at: '2026-12-10 11:00:00', page: '', action: 'outbound', refno: '09171234567', detail: '130' },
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
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('prompts_before_employee_selected', async () => {
    render(<StaffActivity />);
    expect(await screen.findByText('Choose an employee to see their activity.')).toBeInTheDocument();
    await waitFor(() => expect(fetchStaffActivityUsers).toHaveBeenCalled());
    expect(fetchStaffActivity).not.toHaveBeenCalled();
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
    expect(within(summary).getByText('2 · 3m 5s')).toBeInTheDocument();
    expect(within(summary).getByText('1h 50m (1:05 PM – 2:55 PM)')).toBeInTheDocument();

    expect(screen.getByText('Opened Sales Report')).toBeInTheDocument();
    expect(screen.getByText('Created Call Report record')).toBeInTheDocument();
    expect(screen.getByText('Call Report · DCR-0354')).toBeInTheDocument();
    expect(screen.getByText('Called 09171234567 · outbound · 2m 10s')).toBeInTheDocument();
    expect(screen.getByText('Printed from Sales Report')).toBeInTheDocument();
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
    expect(screen.getByText("search: 'juan'")).toBeInTheDocument();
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
    render(<StaffActivity />);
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
    const { unmount } = render(<StaffActivity />);
    await pickEmployee('Ben Reyes');
    fireEvent.click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(window.history.state).toEqual({
      other: 'keep',
      staffActivity: { userId: '9', period: 'week', date: '' },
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
