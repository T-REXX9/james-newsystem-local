import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActivityLogs from '../ActivityLogs';

const { list } = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock('../../../../services/activityLogsLocalApiService', () => ({
  activityLogsLocalApiService: {
    list,
    users: vi.fn().mockResolvedValue([]),
    modules: vi.fn().mockResolvedValue([]),
    filterOptions: vi.fn().mockResolvedValue({
      modules: ['Accounting', 'Sales'],
      jobTypes: [
        { page: 'Daily Collection Entry', module: 'Accounting' },
        { page: 'Sales Inquiry', module: 'Sales' },
        { page: 'Sales Order', module: 'Sales' },
        { page: 'Customer Database', module: 'Sales' },
      ],
    }),
    deletionDetail: vi.fn(),
  },
}));

describe('ActivityLogs record reference display', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    list.mockResolvedValue({
      items: [{
        lid: 1,
        lmain_id: '1',
        luser_id: '7',
        lpage: 'Freight Charges',
        laction: 'Post Freight Charges',
        lrefno: '2026100309124865799',
        display_refno: 'DM26-12861',
        lreason: 'Pending → Posted',
        lold_status: 'Pending',
        lnew_status: 'Posted',
        ldatetime: '2026-11-24 10:57:00',
        userfname: 'Jenny',
        userlname: 'Mae',
        deletion_audit_id: 0,
        deletion_contact_id: '',
        deletion_customer_name: '',
        deletion_thread_id: '',
        deletion_message_id: '',
        deletion_record_type: '',
        deletion_actor_user_id: '',
        deletion_actor_name: '',
        deletion_actor_role: '',
        deletion_reason: '',
        deletion_original_payload: '',
        deletion_deleted_at: '',
      }],
      meta: { page: 1, per_page: 100, total: null, total_pages: null, has_more: false, filters: {} },
    });
  });

  it('shows the familiar record number and never renders the internal reference', async () => {
    render(<ActivityLogs />);

    expect(await screen.findByText('DM26-12861')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Record No.' })).toBeInTheDocument();
    expect(screen.queryByText('2026100309124865799')).not.toBeInTheDocument();
  });

  it('filters by exact job type so one page can be monitored on its own', async () => {
    render(<ActivityLogs />);
    await screen.findByText('DM26-12861');

    fireEvent.click(screen.getByRole('button', { name: /All Job Types/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sales Inquiry' }));

    await waitFor(() => {
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ pageName: 'Sales Inquiry', page: 1 }));
    });
  });

  it('limits job types to the selected module', async () => {
    render(<ActivityLogs />);
    await screen.findByText('DM26-12861');

    fireEvent.change(screen.getByLabelText('Filter by module'), { target: { value: 'Accounting' } });
    fireEvent.click(screen.getByRole('button', { name: /All Job Types/ }));

    expect(await screen.findByRole('button', { name: 'Daily Collection Entry' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sales Inquiry' })).not.toBeInTheDocument();
  });

  it('searches job types by name only, not by their module group', async () => {
    render(<ActivityLogs />);
    await screen.findByText('DM26-12861');

    fireEvent.click(screen.getByRole('button', { name: /All Job Types/ }));
    fireEvent.change(await screen.findByPlaceholderText('Search job type...'), { target: { value: 'sal' } });

    expect(screen.getByRole('button', { name: 'Sales Inquiry' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Customer Database' })).not.toBeInTheDocument();
  });
});
