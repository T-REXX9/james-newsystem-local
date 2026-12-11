import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Bell,
  BellDot,
  Trash2,
  Info,
  CheckCircle,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { useNotifications } from './NotificationProvider';
import { Notification, NotificationCategory } from '../types';
import { formatDate as formatSystemDate } from '../utils/formatUtils';
import { canonicalNotificationJobType, notificationJobTypeLabel } from '../utils/notificationJobTypes';
import {
  fetchNotificationJobTypes,
  fetchNotifications as fetchNotificationsApi,
  markAllAsRead as markAllAsReadApi,
  NotificationJobTypeSummary,
} from '../services/notificationLocalApiService';

const JOB_TYPE_LIST_LIMIT = 100;

const NOTIFICATION_TABS: Array<{
  id: NotificationCategory;
  label: string;
  emptyTitle: string;
  emptyDescription: string;
}> = [
  {
    id: 'notification',
    label: 'Notifications',
    emptyTitle: 'No notifications here.',
    emptyDescription: 'You can check it again later.',
  },
  {
    id: 'alert',
    label: 'Alerts',
    emptyTitle: 'No alerts here.',
    emptyDescription: 'You can check it again later.',
  },
];

const resolveNotificationCategory = (notification: Notification): NotificationCategory => {
  if (notification.category === 'alert' || notification.category === 'notification') {
    return notification.category;
  }

  const metadataCategory = typeof notification.metadata?.category === 'string'
    ? notification.metadata.category.toLowerCase()
    : undefined;

  if (metadataCategory === 'alert' || metadataCategory === 'notification') {
    return metadataCategory;
  }

  return notification.metadata?.alert_type ? 'alert' : 'notification';
};

const notificationPayload = (entityType: string, recordId: string): Record<string, string> | undefined => {
  if (!recordId) return undefined;
  if (entityType === 'staff_activity') {
    // entity_id is "<user id>|<date>"; "none" marks the no-activity roll-up.
    const [staffUserId = '', date = ''] = recordId.split('|');
    return {
      ...(staffUserId && staffUserId !== 'none' ? { staffUserId } : {}),
      ...(date ? { date } : {}),
    };
  }
  const key = ({
    sales_inquiry: 'inquiryId', sales_order: 'orderId', order_slip: 'orderSlipId', invoice: 'invoiceId',
    purchase_request: 'prId', purchase_order: 'poId', receiving_report: 'rrId',
    daily_collection: 'collectionId', stock_adjustment: 'adjustmentId', transfer_stock: 'transferId',
  } as Record<string, string>)[entityType];
  return key ? { [key]: recordId } : { recordId };
};

const NotificationCenter: React.FC = () => {
  const {
    userId,
    notifications,
    unreadCount,
    markAsRead,
    markManyAsRead,
    deleteNotification,
    refreshNotifications,
  } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<NotificationCategory>('notification');
  // Case 70: narrow the bell to one job type (Sales Inquiry, Daily Collection Entry, ...).
  const [jobType, setJobType] = useState<string | null>(null);
  const [jobTypeSummary, setJobTypeSummary] = useState<NotificationJobTypeSummary[]>([]);
  const [jobTypeNotifications, setJobTypeNotifications] = useState<Notification[]>([]);
  const [isJobTypeLoading, setIsJobTypeLoading] = useState(false);
  const summaryRequestId = useRef(0);
  const jobTypeRequestId = useRef(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const lastNotificationClick = useRef<{ id: string; at: number } | null>(null);
  const lastOpenedNotification = useRef<{ id: string; at: number } | null>(null);
  const pendingReadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingRead = () => {
    if (pendingReadTimer.current) {
      clearTimeout(pendingReadTimer.current);
      pendingReadTimer.current = null;
    }
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  useEffect(() => () => clearPendingRead(), []);

  // Reload per-type counts whenever the panel is open and the provider refreshes.
  useEffect(() => {
    if (!isOpen) return;
    const requestId = ++summaryRequestId.current;
    const controller = new AbortController();
    void fetchNotificationJobTypes(userId, undefined, { signal: controller.signal }).then((rows) => {
      if (requestId === summaryRequestId.current) setJobTypeSummary(rows);
    });
    return () => controller.abort();
  }, [isOpen, notifications, userId]);

  const loadJobTypeNotifications = useCallback(async (selectedJobType: string, category: NotificationCategory, signal?: AbortSignal) => {
    const requestId = ++jobTypeRequestId.current;
    setIsJobTypeLoading(true);
    const rows = await fetchNotificationsApi(userId, JOB_TYPE_LIST_LIMIT, undefined, { signal }, {
      jobType: selectedJobType,
      category,
    });
    if (requestId !== jobTypeRequestId.current) return;
    setJobTypeNotifications(rows);
    setIsJobTypeLoading(false);
  }, [userId]);

  // The provider only holds the newest notifications, so a job type is loaded from the server.
  useEffect(() => {
    if (!isOpen || !jobType) {
      jobTypeRequestId.current += 1;
      setJobTypeNotifications([]);
      setIsJobTypeLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadJobTypeNotifications(jobType, activeTab, controller.signal);
    return () => controller.abort();
  }, [isOpen, jobType, activeTab, notifications, loadJobTypeNotifications]);

  const getTypeIcon = (type: Notification['type']) => {
    switch (type) {
      case 'info':
        return <Info className="w-5 h-5 text-blue-500" />;
      case 'success':
        return <CheckCircle className="w-5 h-5 text-green-500" />;
      case 'warning':
        return <AlertTriangle className="w-5 h-5 text-yellow-500" />;
      case 'error':
        return <XCircle className="w-5 h-5 text-red-500" />;
    }
  };

  const getTypeColor = (type: Notification['type']) => {
    switch (type) {
      case 'info':
        return 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800';
      case 'success':
        return 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800';
      case 'warning':
        return 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800';
      case 'error':
        return 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800';
    }
  };

  const formatTime = (createdAt: string) => {
    const date = new Date(createdAt);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return formatSystemDate(date);
  };

  const handleNotificationRead = async (notification: Notification) => {
    await markAsRead(notification);
  };

  const handleNotificationPointerClick = (notification: Notification) => {
    const now = Date.now();
    const last = lastNotificationClick.current;
    if (last?.id === notification.id && now - last.at < 650) {
      clearPendingRead();
      lastNotificationClick.current = null;
      handleNotificationOpen(notification);
      return;
    }

    clearPendingRead();
    lastNotificationClick.current = { id: notification.id, at: now };
    pendingReadTimer.current = setTimeout(() => {
      pendingReadTimer.current = null;
      lastNotificationClick.current = null;
      void handleNotificationRead(notification);
    }, 650);
  };

  const handleNotificationOpen = (notification: Notification) => {
    const now = Date.now();
    const lastOpened = lastOpenedNotification.current;
    if (lastOpened?.id === notification.id && now - lastOpened.at < 250) return;
    lastOpenedNotification.current = { id: notification.id, at: now };
    clearPendingRead();
    const metadata = notification.metadata || {};
    // Long types are stored cut off ("prospect_customer_commen"); restore before routing.
    const entityType = metadata.entity_type ? canonicalNotificationJobType(metadata.entity_type) : '';
    const contactId = String(metadata.contact_id || '');
    const tabId = String(notification.action_url || metadata.action_url || '').replace(/^\/+/, '').split(/[?#]/)[0].trim();
    const conversationType = String(metadata.conversation_type || '');
    const isConversation = ['call_report', 'call_report_reply', 'prospect_customer_comment', 'prospect', 'customer_request_decision'].includes(entityType) && Boolean(contactId || metadata.entity_id);
    const isAgentSalesReport = isConversation && (
      conversationType === 'agent_sales_report'
      || entityType === 'customer_request_decision'
      || tabId === 'sales-transaction-daily-call-monitoring'
    );
    const targetTab = isAgentSalesReport ? 'sales-transaction-daily-call-monitoring' : isConversation ? 'sales-database-customer-database' : tabId;
    if (!targetTab) return;

    const recordId = String(metadata.entity_id || '');
    const payload = entityType === 'customer_detail_update_request'
      ? { contactId, approvalRequestId: recordId }
      : isConversation
        ? {
            contactId: contactId || recordId,
            conversationType: entityType === 'customer_request_decision' || entityType === 'prospect_customer_comment'
              ? 'agent_sales_report'
              : conversationType,
            activityRef: String(metadata.target_ref || recordId),
          }
        : notificationPayload(entityType, recordId);
    window.dispatchEvent(new CustomEvent('workflow:navigate', { detail: { tab: targetTab, payload } }));
    setIsOpen(false);
  };

  const notificationsByTab = NOTIFICATION_TABS.reduce<Record<NotificationCategory, Notification[]>>(
    (acc, tab) => {
      acc[tab.id] = notifications.filter((notification) => resolveNotificationCategory(notification) === tab.id);
      return acc;
    },
    {
      notification: [],
      alert: [],
    }
  );

  const unreadCountByTab = NOTIFICATION_TABS.reduce<Record<NotificationCategory, number>>(
    (acc, tab) => {
      acc[tab.id] = notificationsByTab[tab.id].filter((notification) => !notification.is_read).length;
      return acc;
    },
    {
      notification: 0,
      alert: 0,
    }
  );

  const activeTabConfig = NOTIFICATION_TABS.find((tab) => tab.id === activeTab) || NOTIFICATION_TABS[0];
  const activeJobTypes = jobTypeSummary.filter((row) => row.category === activeTab);
  const selectedJobTypeSummary = jobType ? activeJobTypes.find((row) => row.job_type === jobType) : undefined;
  const activeNotifications = jobType ? jobTypeNotifications : notificationsByTab[activeTab];
  const unreadNotifications = activeNotifications.filter((notification) => !notification.is_read);
  const readNotifications = activeNotifications.filter((notification) => notification.is_read);
  const hasUnreadInView = unreadNotifications.length > 0 || (selectedJobTypeSummary?.unread ?? 0) > 0;

  const handleMarkTabAsRead = async () => {
    if (jobType) {
      // Covers every unread of this job type, not only the loaded page.
      if (await markAllAsReadApi(userId, { jobType, category: activeTab })) {
        await refreshNotifications();
      }
      return;
    }
    await markManyAsRead(unreadNotifications);
  };

  const handleTabChange = (tabId: NotificationCategory) => {
    setActiveTab(tabId);
    setJobType(null);
  };

  const renderJobTypeTag = (notification: Notification) => (
    jobType ? null : (
      <span className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">
        {notificationJobTypeLabel(notification.metadata?.entity_type)}
      </span>
    )
  );

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Icon Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="p-2 text-white/70 hover:text-white transition-colors rounded-full hover:bg-white/10 relative"
        title="Notifications"
      >
        {unreadCount > 0 ? (
          <>
            <BellDot className="w-5 h-5" />
            <span className="absolute top-1 right-1 inline-flex items-center justify-center px-2 py-0.5 text-xs font-bold leading-none text-white transform translate-x-1/2 -translate-y-1/2 bg-red-600 rounded-full min-w-[20px]">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          </>
        ) : (
          <Bell className="w-5 h-5" />
        )}
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div className="fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-[28rem] bg-white dark:bg-slate-900 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 z-50 flex flex-col max-h-[min(36rem,80vh)]">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {jobType
                ? `${activeTabConfig.label} · ${notificationJobTypeLabel(jobType)}`
                : activeTabConfig.label}
            </h3>
            {hasUnreadInView && (
              <button
                onClick={handleMarkTabAsRead}
                className="text-xs px-2 py-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors font-medium"
              >
                Mark all as read
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-700">
            {NOTIFICATION_TABS.map((tab) => {
              const isActive = tab.id === activeTab;
              const totalCount = notificationsByTab[tab.id].length;
              const unreadTabCount = unreadCountByTab[tab.id];

              return (
                <button
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id)}
                  className={`flex items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors ${
                    isActive
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-900/30 dark:text-blue-200'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="font-medium">{tab.label}</span>
                  <span className="flex items-center gap-2">
                    {unreadTabCount > 0 && <span className="inline-block h-2 w-2 rounded-full bg-blue-600" />}
                    <span>{totalCount}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {activeJobTypes.length > 1 && (
            <div
              role="group"
              aria-label="Filter by job type"
              className="flex flex-wrap gap-1.5 px-4 py-2 border-b border-slate-200 dark:border-slate-700"
            >
              {[{ key: null as string | null, label: 'All', unread: 0 }, ...activeJobTypes.map((row) => ({
                key: row.job_type as string | null,
                label: notificationJobTypeLabel(row.job_type),
                unread: row.unread,
              }))].map((chip) => {
                const isSelected = chip.key === jobType;
                return (
                  <button
                    key={chip.key ?? 'all'}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setJobType(chip.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      isSelected
                        ? 'border-blue-500 bg-blue-600 text-white dark:border-blue-400'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{chip.label}</span>
                    {chip.unread > 0 && (
                      <span
                        className={`rounded-full px-1.5 text-[11px] font-semibold leading-4 ${
                          isSelected ? 'bg-white/25 text-white' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200'
                        }`}
                        aria-label={`${chip.unread} unread`}
                      >
                        {chip.unread > 99 ? '99+' : chip.unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Notifications List */}
          <div className="overflow-y-auto flex-1" aria-busy={isJobTypeLoading}>
            {isJobTypeLoading && activeNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">Loading…</div>
            ) : activeNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-700" />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {activeTabConfig.emptyTitle}
                </p>
                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  {activeTabConfig.emptyDescription}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {/* Unread Notifications */}
                {unreadNotifications.length > 0 && (
                  <>
                    {unreadNotifications.map((notification) => (
                      <div
                        key={notification.id}
                        className={`p-4 ${getTypeColor(notification.type)} cursor-pointer hover:opacity-80 transition-opacity border`}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleNotificationPointerClick(notification)}
                        onDoubleClick={() => handleNotificationOpen(notification)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            handleNotificationOpen(notification);
                          }
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex-shrink-0 mt-0.5">
                            {getTypeIcon(notification.type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            {renderJobTypeTag(notification)}
                            <div className="flex items-start justify-between">
                              <h4 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {notification.title}
                              </h4>
                              <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                                {!notification.is_read && (
                                  <span className="inline-block w-2 h-2 bg-blue-600 rounded-full" />
                                )}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteNotification(notification.id);
                                  }}
                                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 line-clamp-2">
                              {notification.message}
                            </p>
                            <span className="text-xs text-slate-500 dark:text-slate-400 mt-2 block">
                              {formatTime(notification.created_at)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </>
                )}

                {/* Read Notifications */}
                {readNotifications.length > 0 && (
                  <>
                    {readNotifications.map((notification) => (
                      <div
                        key={notification.id}
                        className="p-4 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors border border-slate-100 dark:border-slate-800"
                        role="button"
                        tabIndex={0}
                        onClick={() => handleNotificationPointerClick(notification)}
                        onDoubleClick={() => handleNotificationOpen(notification)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            handleNotificationOpen(notification);
                          }
                        }}
                      >
                        <div className="flex items-start gap-3 opacity-60">
                          <div className="flex-shrink-0 mt-0.5">
                            {getTypeIcon(notification.type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            {renderJobTypeTag(notification)}
                            <div className="flex items-start justify-between">
                              <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-400 truncate">
                                {notification.title}
                              </h4>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteNotification(notification.id);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <p className="text-sm text-slate-600 dark:text-slate-500 mt-1 line-clamp-2">
                              {notification.message}
                            </p>
                            <span className="text-xs text-slate-500 dark:text-slate-500 mt-2 block">
                              {formatTime(notification.created_at)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationCenter;
