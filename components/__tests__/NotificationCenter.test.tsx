import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotificationProvider } from '../NotificationProvider';
import NotificationCenter from '../NotificationCenter';
import type { Notification } from '../../types';

const fetchNotificationsMock = vi.fn();
const getNotificationApiAvailabilityMock = vi.fn();
const getUnreadCountMock = vi.fn();
const markAsReadMock = vi.fn();
const markNotificationsAsReadByEntityKeyMock = vi.fn();
const markAllAsReadMock = vi.fn();
const deleteNotificationMock = vi.fn();
const triggerInventoryAlertScanMock = vi.fn();
const fetchNotificationJobTypesMock = vi.fn();
const fetchNotificationFavoritesMock = vi.fn();
const fetchNotificationFilterCountsMock = vi.fn();
const fetchNotificationPeopleMock = vi.fn();
const saveNotificationFavoritesMock = vi.fn();

vi.mock('../../services/notificationLocalApiService', () => ({
  fetchNotifications: (...args: unknown[]) => fetchNotificationsMock(...args),
  getNotificationApiAvailability: (...args: unknown[]) => getNotificationApiAvailabilityMock(...args),
  getUnreadCount: (...args: unknown[]) => getUnreadCountMock(...args),
  markAsRead: (...args: unknown[]) => markAsReadMock(...args),
  markNotificationsAsReadByEntityKey: (...args: unknown[]) => markNotificationsAsReadByEntityKeyMock(...args),
  markAllAsRead: (...args: unknown[]) => markAllAsReadMock(...args),
  deleteNotification: (...args: unknown[]) => deleteNotificationMock(...args),
  triggerInventoryAlertScan: (...args: unknown[]) => triggerInventoryAlertScanMock(...args),
  fetchNotificationJobTypes: (...args: unknown[]) => fetchNotificationJobTypesMock(...args),
  fetchNotificationFavorites: (...args: unknown[]) => fetchNotificationFavoritesMock(...args),
  fetchNotificationFilterCounts: (...args: unknown[]) => fetchNotificationFilterCountsMock(...args),
  fetchNotificationPeople: (...args: unknown[]) => fetchNotificationPeopleMock(...args),
  saveNotificationFavorites: (...args: unknown[]) => saveNotificationFavoritesMock(...args),
}));

const renderNotificationCenter = () =>
  render(
    <NotificationProvider userId="user-1">
      <NotificationCenter />
    </NotificationProvider>
  );

const createNotification = (overrides: Partial<Notification> = {}): Notification => ({
  id: overrides.id || 'notif-1',
  recipient_id: 'user-1',
  title: overrides.title || 'Test notification',
  message: overrides.message || 'Test message',
  type: overrides.type || 'warning',
  category: overrides.category || 'alert',
  action_url: overrides.action_url,
  metadata: overrides.metadata,
  is_read: overrides.is_read ?? false,
  created_at: overrides.created_at || '2026-04-04T00:00:00.000Z',
  read_at: overrides.read_at,
});

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
};

describe('NotificationCenter', () => {
  beforeEach(() => {
    fetchNotificationsMock.mockReset();
    getNotificationApiAvailabilityMock.mockReset();
    getUnreadCountMock.mockReset();
    markAsReadMock.mockReset();
    markNotificationsAsReadByEntityKeyMock.mockReset();
    markAllAsReadMock.mockReset();
    deleteNotificationMock.mockReset();
    triggerInventoryAlertScanMock.mockReset();
    fetchNotificationJobTypesMock.mockReset();
    fetchNotificationJobTypesMock.mockResolvedValue([]);
    fetchNotificationFavoritesMock.mockReset();
    fetchNotificationFavoritesMock.mockResolvedValue([]);
    fetchNotificationFilterCountsMock.mockReset();
    fetchNotificationFilterCountsMock.mockImplementation((_user: string, filters: unknown[]) => Promise.resolve(filters.map(() => 0)));
    fetchNotificationPeopleMock.mockReset();
    fetchNotificationPeopleMock.mockResolvedValue([
      { id: '71', name: 'Jenny Mae' },
      { id: '72', name: 'Colleen Ramos' },
    ]);
    saveNotificationFavoritesMock.mockReset();
    saveNotificationFavoritesMock.mockImplementation((rows: unknown[]) => Promise.resolve(rows));

    getNotificationApiAvailabilityMock.mockReturnValue({
      isReachable: true,
      retryAt: null,
      lastFailureAt: null,
    });
    triggerInventoryAlertScanMock.mockResolvedValue([]);
    deleteNotificationMock.mockResolvedValue(true);
    markAllAsReadMock.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('searches by type from a suggestion on the server and marks only the matches as read', async () => {
    const inquiry = createNotification({
      id: 'si-1', title: 'Sales Inquiry Created', category: 'notification', type: 'info',
      metadata: { entity_type: 'sales_inquiry', entity_id: 'SI-1' },
    });
    const collection = createNotification({
      id: 'dc-1', title: 'Daily Collection Entry Post', category: 'notification', type: 'info',
      metadata: { entity_type: 'daily_collection', entity_id: 'DC-1' },
    });
    const olderCollection = createNotification({
      id: 'dc-2', title: 'Older collection beyond the bell page', category: 'notification', type: 'info',
      metadata: { entity_type: 'daily_collection', entity_id: 'DC-2' },
    });
    fetchNotificationsMock.mockImplementation((_user, _limit, _age, _opts, filter?: { jobTypes?: string[] }) =>
      Promise.resolve(filter?.jobTypes?.includes('daily_collection') ? [collection, olderCollection] : [inquiry, collection]));
    getUnreadCountMock.mockResolvedValue(2);

    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(await screen.findByTitle('Notifications'));

    // The old wall of job-type chips is gone.
    expect(screen.queryByRole('group', { name: 'Filter by job type' })).not.toBeInTheDocument();

    await user.type(screen.getByRole('combobox', { name: 'Search notifications' }), 'dce');
    await user.click(await screen.findByRole('option', { name: /Daily Collection Entry/ }));

    expect(await screen.findByText('Older collection beyond the bell page')).toBeInTheDocument();
    expect(screen.queryByText('Sales Inquiry Created')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Daily Collection Entry' })).toBeInTheDocument();
    expect(fetchNotificationsMock).toHaveBeenCalledWith('user-1', 100, undefined, expect.anything(), expect.objectContaining({
      category: 'notification',
      jobTypes: ['daily_collection'],
    }));

    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(markAllAsReadMock).toHaveBeenCalledWith('user-1', expect.objectContaining({
      category: 'notification',
      jobTypes: ['daily_collection'],
    }));
  });

  it('searches by staff and by typed text', async () => {
    fetchNotificationsMock.mockResolvedValue([]);
    getUnreadCountMock.mockResolvedValue(0);
    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(await screen.findByTitle('Notifications'));

    const input = screen.getByRole('combobox', { name: 'Search notifications' });
    await user.type(input, 'jen');
    await user.click(await screen.findByRole('option', { name: 'Jenny Mae' }));
    await user.type(input, 'paid{Enter}');

    await waitFor(() => expect(fetchNotificationsMock).toHaveBeenLastCalledWith('user-1', 100, undefined, expect.anything(), expect.objectContaining({
      actorIds: ['71'],
      actorNames: ['Jenny Mae'],
      q: 'paid',
    })));
    expect(screen.getByRole('button', { name: 'Remove "paid"' })).toBeInTheDocument();
    expect(await screen.findByText('No notifications match this search.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.queryByRole('button', { name: 'Remove Jenny Mae' })).not.toBeInTheDocument();
  });

  it('filters by a date preset and Escape closes the date picker', async () => {
    fetchNotificationsMock.mockResolvedValue([]);
    getUnreadCountMock.mockResolvedValue(0);
    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(await screen.findByTitle('Notifications'));

    await user.click(screen.getByRole('button', { name: 'Filter by date' }));
    expect(screen.getByRole('button', { name: 'Today' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Filter by date' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filter by date' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Filter by date' }));
    await user.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(screen.getByRole('button', { name: 'Remove Last 7 days' })).toBeInTheDocument();
    await waitFor(() => expect(fetchNotificationsMock).toHaveBeenLastCalledWith('user-1', 100, undefined, expect.anything(), expect.objectContaining({
      dateFrom: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      dateTo: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    })));
  });

  it('saves up to five favourites to the account and applies them in one row', async () => {
    fetchNotificationsMock.mockResolvedValue([]);
    getUnreadCountMock.mockResolvedValue(0);
    const saved = ['invoice', 'sales_order', 'order_slip', 'purchase_request'].map((type, index) => ({
      id: `f${index}`, name: type, filter: { types: [type], staff: [], text: '', date: null },
    }));
    fetchNotificationFavoritesMock.mockResolvedValue(saved);
    fetchNotificationFilterCountsMock.mockResolvedValue([3, 0, 0, 0]);

    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(await screen.findByTitle('Notifications'));

    const row = await screen.findByRole('group', { name: 'Favourite filters' });
    expect(within(row).getAllByRole('button')).toHaveLength(4);
    expect(await within(row).findByLabelText('3 unread')).toBeInTheDocument();

    const input = screen.getByRole('combobox', { name: 'Search notifications' });
    await user.type(input, 'dce');
    await user.click(await screen.findByRole('option', { name: /Daily Collection Entry/ }));
    await user.click(screen.getByRole('button', { name: 'Save as favourite' }));

    await waitFor(() => expect(saveNotificationFavoritesMock).toHaveBeenCalledTimes(1));
    const savedList = saveNotificationFavoritesMock.mock.calls[0][0];
    expect(savedList).toHaveLength(5);
    expect(savedList[4]).toEqual(expect.objectContaining({ name: 'Daily Collection Entry', filter: expect.objectContaining({ types: ['daily_collection'] }) }));
    expect(await screen.findByRole('button', { name: 'Remove from favourites' })).toHaveAttribute('aria-pressed', 'true');

    // A sixth is refused with a message.
    await user.click(screen.getByRole('button', { name: 'Remove Daily Collection Entry' }));
    await user.type(input, 'jen');
    await user.click(await screen.findByRole('option', { name: 'Jenny Mae' }));
    await user.click(screen.getByRole('button', { name: 'Save as favourite' }));
    expect(screen.getByRole('alert')).toHaveTextContent('You can keep up to 5 favourites. Remove one first.');
    expect(saveNotificationFavoritesMock).toHaveBeenCalledTimes(1);

    // Clicking a favourite replaces the search; clicking it again clears it.
    await user.click(within(row).getByRole('button', { name: /invoice/ }));
    expect(screen.getByRole('button', { name: 'Remove Invoice' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Jenny Mae' })).not.toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /invoice/ }));
    expect(screen.queryByRole('button', { name: 'Remove Invoice' })).not.toBeInTheDocument();
  });

  it('puts a failed favourite save back and says why', async () => {
    fetchNotificationsMock.mockResolvedValue([]);
    getUnreadCountMock.mockResolvedValue(0);
    saveNotificationFavoritesMock.mockRejectedValue(new Error('Server is busy'));
    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(await screen.findByTitle('Notifications'));

    expect(await screen.findByText('Star a search to pin it here')).toBeInTheDocument();
    await user.type(screen.getByRole('combobox', { name: 'Search notifications' }), 'invoice');
    await user.click(await screen.findByRole('option', { name: 'Invoice' }));
    await user.click(screen.getByRole('button', { name: 'Save as favourite' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Server is busy');
    expect(screen.getByText('Star a search to pin it here')).toBeInTheDocument();
  });

  it('uses the loaded unread total when the fetched notification list is complete', async () => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({ id: 'alert-1', is_read: true, title: 'Alert 1' }),
      createNotification({ id: 'alert-2', is_read: true, title: 'Alert 2' }),
    ]);
    getUnreadCountMock.mockResolvedValue(125);

    const user = userEvent.setup();
    renderNotificationCenter();

    await waitFor(() => {
      expect(fetchNotificationsMock).toHaveBeenCalledWith(
        'user-1',
        100,
        undefined,
        expect.objectContaining({
          signal: expect.any(AbortSignal),
        })
      );
    });

    const bellButton = screen.getByTitle('Notifications');
    expect(within(bellButton).queryByText('99+')).not.toBeInTheDocument();

    await user.click(bellButton);

    expect(screen.getByText('Alerts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('optimistically clears the badge and batches tab mark-as-read requests by entity key', async () => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({
        id: 'alert-1',
        title: 'Inventory Out of Stock A',
        metadata: {
          actor_id: 'system',
          actor_role: 'system',
          entity_type: 'inventory',
          entity_id: 'prod-1',
          severity: 'warning',
          category: 'alert',
          action: 'critical_stock',
          status: 'active',
          idempotency_key: 'alert-1',
          refno: 'inventory:prod-1',
        },
      }),
      createNotification({
        id: 'alert-2',
        title: 'Inventory Out of Stock B',
        metadata: {
          actor_id: 'system',
          actor_role: 'system',
          entity_type: 'inventory',
          entity_id: 'prod-1',
          severity: 'warning',
          category: 'alert',
          action: 'critical_stock',
          status: 'active',
          idempotency_key: 'alert-2',
          refno: 'inventory:prod-1',
        },
      }),
    ]);
    getUnreadCountMock.mockResolvedValue(2);

    const deferred = createDeferred<{ success: boolean; updatedCount: number; updatedIds: string[]; readAt: string }>();
    markNotificationsAsReadByEntityKeyMock.mockReturnValue(deferred.promise);

    const user = userEvent.setup();
    renderNotificationCenter();

    await screen.findByText('2');
    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByRole('button', { name: 'Alerts2' }));
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));

    expect(markNotificationsAsReadByEntityKeyMock).toHaveBeenCalledTimes(1);
    expect(markNotificationsAsReadByEntityKeyMock).toHaveBeenCalledWith('user-1', {
      entityType: 'inventory',
      entityId: 'prod-1',
    });
    expect(markAsReadMock).not.toHaveBeenCalled();

    const bellButton = screen.getByTitle('Notifications');
    await waitFor(() => {
      expect(within(bellButton).queryByText('2')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument();

    deferred.resolve({
      success: true,
      updatedCount: 2,
      updatedIds: ['alert-1', 'alert-2'],
      readAt: '2026-04-04T01:00:00.000Z',
    });

    await waitFor(() => {
      expect(screen.getByText('Inventory Out of Stock A')).toBeInTheDocument();
    });
  });

  it('falls back to direct mark-as-read for notifications without a metadata entity key', async () => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({
        id: 'notif-direct',
        category: 'notification',
        type: 'info',
        title: 'Direct notification',
        metadata: undefined,
      }),
    ]);
    getUnreadCountMock.mockResolvedValue(1);

    const deferred = createDeferred<boolean>();
    markAsReadMock.mockReturnValue(deferred.promise);

    const user = userEvent.setup();
    renderNotificationCenter();

    await screen.findByText('1');
    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByText('Direct notification'));

    await waitFor(() => {
      expect(markAsReadMock).toHaveBeenCalledWith('notif-direct');
    });
    expect(markNotificationsAsReadByEntityKeyMock).not.toHaveBeenCalled();

    const bellButton = screen.getByTitle('Notifications');
    await waitFor(() => {
      expect(within(bellButton).queryByText('1')).not.toBeInTheDocument();
    });

    deferred.resolve(true);

    await waitFor(() => {
      expect(screen.getByText('Direct notification')).toBeInTheDocument();
    });
  });

  it('opens the Daily Call Monitoring for Call Report notifications', async () => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({
        id: 'sales-report-1',
        category: 'notification',
        type: 'info',
        title: 'Call Report - Acme Corp',
        action_url: 'home',
        metadata: {
          entity_type: 'call_report_reply',
          entity_id: 'message-1',
          contact_id: 'customer-42',
          conversation_type: 'agent_sales_report',
          category: 'notification',
        },
      }),
    ]);
    getUnreadCountMock.mockResolvedValue(1);
    markAsReadMock.mockResolvedValue(true);
    markNotificationsAsReadByEntityKeyMock.mockResolvedValue({
      success: true,
      updatedCount: 1,
      updatedIds: ['sales-report-1'],
      readAt: '2026-04-04T01:00:00.000Z',
    });
    const navigationHandler = vi.fn();
    window.addEventListener('workflow:navigate', navigationHandler);

    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(screen.getByTitle('Notifications'));
    await user.dblClick(screen.getByText('Call Report - Acme Corp'));

    expect(navigationHandler).toHaveBeenCalledWith(expect.objectContaining({
      detail: {
        tab: 'sales-transaction-daily-call-monitoring',
        payload: { contactId: 'customer-42', conversationType: 'agent_sales_report', activityRef: 'message-1' },
      },
    }));
    window.removeEventListener('workflow:navigate', navigationHandler);
  });

  it('opens Daily Call Monitoring for an approval decision without conversation metadata', async () => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({
        id: 'customer-request-decision-1',
        category: 'notification',
        title: 'Customer update approved',
        action_url: 'sales-transaction-daily-call-monitoring',
        metadata: {
          entity_type: 'customer_request_decision',
          entity_id: 'request-1',
          contact_id: 'customer-42',
          category: 'notification',
        },
      }),
    ]);
    getUnreadCountMock.mockResolvedValue(1);
    markAsReadMock.mockResolvedValue(true);
    const navigationHandler = vi.fn();
    window.addEventListener('workflow:navigate', navigationHandler);

    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(screen.getByTitle('Notifications'));
    await user.dblClick(screen.getByText('Customer update approved'));

    expect(navigationHandler).toHaveBeenCalledWith(expect.objectContaining({
      detail: {
        tab: 'sales-transaction-daily-call-monitoring',
        payload: { contactId: 'customer-42', conversationType: 'agent_sales_report', activityRef: 'request-1' },
      },
    }));
    window.removeEventListener('workflow:navigate', navigationHandler);
  });

  it.each([
    ['7|2026-12-10', { staffUserId: '7', date: '2026-12-10' }],
    ['none|2026-12-10', { date: '2026-12-10' }],
  ])('notification_payload_staff_activity opens Staff Activity for %s (case 193)', async (entityId, payload) => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({
        id: 'staff-activity-1',
        category: 'notification',
        type: 'info',
        title: 'Anna Cruz — Dec 10',
        action_url: 'maintenance-profile-staff-activity',
        metadata: { entity_type: 'staff_activity', entity_id: entityId, category: 'notification' },
      }),
    ]);
    getUnreadCountMock.mockResolvedValue(1);
    markAsReadMock.mockResolvedValue(true);
    const navigationHandler = vi.fn();
    window.addEventListener('workflow:navigate', navigationHandler);

    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(screen.getByTitle('Notifications'));
    await user.dblClick(screen.getByText('Anna Cruz — Dec 10'));

    expect(navigationHandler).toHaveBeenCalledWith(expect.objectContaining({
      detail: { tab: 'maintenance-profile-staff-activity', payload },
    }));
    window.removeEventListener('workflow:navigate', navigationHandler);
  });

  // The API stores long entity types cut to 24 characters ("prospect_customer_commen").
  it.each(['prospect_customer_comment', 'prospect_customer_commen'])('opens the exact prospect in Customer Data for its unified conversation comment (%s)', async (entityType) => {
    fetchNotificationsMock.mockResolvedValue([
      createNotification({
        id: 'prospect-comment-1',
        category: 'notification',
        type: 'info',
        title: 'New prospective customer comment',
        action_url: 'home',
        metadata: {
          entity_type: entityType,
          entity_id: 'prospect-42',
          contact_id: 'prospect-42',
          category: 'notification',
        },
      }),
    ]);
    getUnreadCountMock.mockResolvedValue(1);
    markAsReadMock.mockResolvedValue(true);
    markNotificationsAsReadByEntityKeyMock.mockResolvedValue({
      success: true,
      updatedCount: 1,
      updatedIds: ['prospect-comment-1'],
      readAt: '2026-04-04T01:00:00.000Z',
    });
    const navigationHandler = vi.fn();
    window.addEventListener('workflow:navigate', navigationHandler);

    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(screen.getByTitle('Notifications'));
    await user.dblClick(screen.getByText('New prospective customer comment'));

    expect(navigationHandler).toHaveBeenCalledWith(expect.objectContaining({
      detail: {
        tab: 'sales-database-customer-database',
        payload: { contactId: 'prospect-42', conversationType: 'agent_sales_report', activityRef: 'prospect-42' },
      },
    }));
    window.removeEventListener('workflow:navigate', navigationHandler);
  });

  it.each([
    ['sales_inquiry', 'inquiryId', 'sales-transaction-sales-inquiry'],
    ['sales_order', 'orderId', 'sales-transaction-sales-order'],
    ['order_slip', 'orderSlipId', 'sales-transaction-order-slip'],
    ['invoice', 'invoiceId', 'sales-transaction-invoice'],
    ['purchase_request', 'prId', 'warehouse-purchasing-purchase-request'],
    ['purchase_order', 'poId', 'warehouse-purchasing-purchase-order'],
    ['receiving_report', 'rrId', 'warehouse-purchasing-receiving-stock'],
  ])('opens the selected %s record', async (entityType, payloadKey, tab) => {
    fetchNotificationsMock.mockResolvedValue([createNotification({
      id: `route-${entityType}`,
      title: `Route ${entityType}`,
      category: 'notification',
      action_url: tab,
      metadata: { entity_type: entityType, entity_id: 'record-42', category: 'notification' },
    })]);
    getUnreadCountMock.mockResolvedValue(1);
    const navigationHandler = vi.fn();
    window.addEventListener('workflow:navigate', navigationHandler);
    const user = userEvent.setup();
    renderNotificationCenter();
    await user.click(screen.getByTitle('Notifications'));
    fireEvent.doubleClick(screen.getByText(`Route ${entityType}`));
    expect(navigationHandler).toHaveBeenCalledWith(expect.objectContaining({
      detail: { tab, payload: { [payloadKey]: 'record-42' } },
    }));
    window.removeEventListener('workflow:navigate', navigationHandler);
  });

  it('ignores stale refresh results that finish after a notification is marked as read', async () => {
    const unreadNotification = createNotification({
      id: 'notif-race',
      category: 'notification',
      type: 'info',
      title: 'Race notification',
      metadata: undefined,
    });
    const readNotification = {
      ...unreadNotification,
      is_read: true,
      read_at: '2026-04-04T01:00:00.000Z',
    };

    const staleNotifications = createDeferred<Notification[]>();
    const staleCount = createDeferred<number>();
    const refreshedNotifications = createDeferred<Notification[]>();
    const refreshedCount = createDeferred<number>();

    fetchNotificationsMock
      .mockResolvedValueOnce([unreadNotification])
      .mockReturnValueOnce(staleNotifications.promise)
      .mockReturnValueOnce(refreshedNotifications.promise);
    getUnreadCountMock
      .mockResolvedValueOnce(1)
      .mockReturnValueOnce(staleCount.promise)
      .mockReturnValueOnce(refreshedCount.promise);
    markAsReadMock.mockResolvedValue(true);

    const user = userEvent.setup();
    renderNotificationCenter();

    await screen.findByText('1');

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByText('Race notification'));

    const bellButton = screen.getByTitle('Notifications');
    await waitFor(() => {
      expect(within(bellButton).queryByText('1')).not.toBeInTheDocument();
    });

    staleNotifications.resolve([unreadNotification]);
    staleCount.resolve(1);
    refreshedNotifications.resolve([readNotification]);
    refreshedCount.resolve(0);

    await waitFor(() => {
      expect(within(bellButton).queryByText('1')).not.toBeInTheDocument();
    });
  });

  it('skips automatic polling and startup inventory scans while the notification API is in backoff', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-13T08:00:00.000Z'));
    fetchNotificationsMock.mockResolvedValue([]);
    getUnreadCountMock.mockResolvedValue(0);

    renderNotificationCenter();

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchNotificationsMock).toHaveBeenCalledTimes(1);
    expect(getUnreadCountMock).toHaveBeenCalledTimes(1);

    const retryAt = Date.parse('2026-04-13T08:02:00.000Z');
    const lastFailureAt = Date.parse('2026-04-13T08:00:00.000Z');
    getNotificationApiAvailabilityMock.mockImplementation(() => ({
      isReachable: Date.now() >= retryAt,
      retryAt,
      lastFailureAt,
    }));

    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(triggerInventoryAlertScanMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(30000);
      await Promise.resolve();
    });
    expect(fetchNotificationsMock).toHaveBeenCalledTimes(1);
    expect(getUnreadCountMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    expect(fetchNotificationsMock).toHaveBeenCalledTimes(1);
    expect(getUnreadCountMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date('2026-04-13T08:02:01.000Z'));
    const fetchCallsBeforeRetry = fetchNotificationsMock.mock.calls.length;
    const unreadCallsBeforeRetry = getUnreadCountMock.mock.calls.length;

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    expect(fetchNotificationsMock).toHaveBeenCalledTimes(fetchCallsBeforeRetry + 1);
    expect(getUnreadCountMock).toHaveBeenCalledTimes(unreadCallsBeforeRetry + 1);
  });
});
