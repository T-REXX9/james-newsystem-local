








import React, { useState, useEffect, useRef } from 'react';
import { canRetraceWorkflowHistory, createWorkflowHistoryState, ensureWorkflowHistoryState, preserveCurrentHistoryState, retraceWorkflowHistory } from './utils/workflowHistory';
import { compactWorkflowPayload, isSalesReportResultsView, type WorkflowNavigateDetail } from './utils/workflowNavigate';
import TopNav from './components/TopNav';
import Login from './components/Login';
import OwnerDailyCallMonitoringUnifiedView from './components/OwnerDailyCallMonitoringUnifiedView';
import ProductDatabase from './components/ProductDatabase';
import CustomerDatabase from './components/CustomerDatabase';
import ReorderReport from './components/ReorderReport';
import SalesInquiryView from './components/SalesInquiryView';
import SalesOrderView from './components/SalesOrderView';
import OrderSlipView from './components/OrderSlipView';
import InvoiceView from './components/InvoiceView';
import InquiryReportFilter from './components/InquiryReportFilter';
import SalesDevelopmentReport from './components/SalesDevelopmentReport';
import StockMovementView from './components/StockMovementView';
import StockAdjustmentView from './components/StockAdjustmentView';
import SalesReport from './components/SalesReport';
import FastSlowInventoryReport from './components/FastSlowInventoryReport';
import InventoryAuditReport from './components/InventoryAuditReport';
import InventoryReport from './components/InventoryReport';
import SuggestedStockReport from './components/SuggestedStockReport';
import IncidentReportsPage from './components/IncidentReportsPage';
import AccessControlSettings from './components/AccessControlSettings';
import ManagementView from './components/ManagementView';
import RecycleBinView from './components/RecycleBinView';
import ServerMaintenanceView from './components/ServerMaintenanceView';
import ReportsView from './components/ReportsView';
import PurchaseOrderView from './components/PurchaseOrderView';
import ReceivingStock from './components/ReceivingStock';
import PurchaseRequestModule from './components/PurchaseRequest';
import ReturnToSupplier from './components/ReturnToSupplier';
import SalesMap from './components/SalesMap';
import PromotionManagementView from './components/PromotionManagementView';
import PromotionListView from './components/PromotionListView';
import DailyCollectionEntryView from './components/DailyCollectionEntryView';
import CustomerLedgerView from './components/CustomerLedgerView';
import AdjustmentEntryView from './components/AdjustmentEntryView';
import CollectionSummaryView from './components/CollectionSummaryView';
import StatementOfAccountView from './components/StatementOfAccountView';
import AccountsReceivableView from './components/AccountsReceivableView';
import FreightChargesDebitView from './components/FreightChargesDebitView';
import FreightChargesReportView from './components/FreightChargesReportView';
import SalesReturnReport from './components/SalesReturnReport';

import SalesReturnPage from './components/SalesReturnPage';
import PurchaseHistoryReportView from './components/PurchaseHistoryReportView';
import InactiveActiveCustomersReport from './components/InactiveActiveCustomersReport';
import OldNewCustomersReport from './components/OldNewCustomersReport';

// Maintenance Modules
import Suppliers from './components/Maintenance/Product/Suppliers';
import Categories from './components/Maintenance/Product/Categories';
import Couriers from './components/Maintenance/Product/Couriers';
import RemarkTemplates from './components/Maintenance/Product/RemarkTemplates';
import Teams from './components/Maintenance/Profile/Teams';
import Approvers from './components/Maintenance/Profile/Approvers';
import Staff from './components/Maintenance/Profile/Staff';
import CustomerGroups from './components/Maintenance/Customer/CustomerGroups';
import PaymentTerms from './components/Maintenance/Customer/PaymentTerms';
import { CustomerData } from './components/Maintenance/Customer/CustomerData';
const DuplicateCustomersView = React.lazy(() => import('./components/Maintenance/Customer/DuplicateCustomersView'));
const ReferralDiscountSettings = React.lazy(() => import('./components/Maintenance/Customer/ReferralDiscountSettings'));
import SpecialPrice from './components/Maintenance/Product/SpecialPrice';
import ActivityLogs from './components/Maintenance/Profile/ActivityLogs';
import StaffActivity from './components/Maintenance/Profile/StaffActivity';
import OperationsDashboard from './components/OperationsDashboard';
import CallRecordsView from './components/CallRecordsView';

// System Enhancement Components
import AIMessageTemplatesView from './components/AIMessageTemplatesView';
import SmsCampaignPreparationView from './components/SmsCampaignPreparationView';
import SmsTemplatesView from './components/SmsTemplatesView';
import CallAutoReplySettingsView from './components/CallAutoReplySettingsView';
import FacebookConnectionView from './components/FacebookConnectionView';
import MessengerInboxView from './components/MessengerInboxView';

import { logAuth } from './services/activityLogService';
import { UserProfile } from './types';
import { Filter, Lock } from 'lucide-react';
import { ToastProvider } from './components/ToastProvider';
import { NotificationProvider } from './components/NotificationProvider';
import { CustomerStarProvider } from './components/CustomerStarIndicator';
import CustomLoadingSpinner from './components/CustomLoadingSpinner';
import { useStaffActivityTracking } from './hooks/useStaffActivityTracking';
import { AVAILABLE_APP_MODULES, hasActionPermission, isCompanyOwnerRole, isMasterOnlyDashboardRoute, isMasterOnlyRoute, isMasterUserAccount, isMasterUserType, MODULE_ID_ALIASES, ROLE_NAMES } from './constants';
import { hasBinaryModulePageAccess, getAccessPageLabel } from './utils/accessModules';
import {
  getLocalAuthSession,
  LocalAuthSession,
  localAuthChangedEventName,
  logoutFromLocalApi,
  restoreLocalAuthSession,
} from './services/localAuthService';

const waitForSalesInquiryConfirmation = async (currentTab: string, targetTab: string): Promise<boolean> => {
  const canonicalCurrentTab = normalizeModuleId(currentTab);
  const canonicalTargetTab = normalizeModuleId(targetTab);
  if (canonicalCurrentTab !== 'sales-transaction-sales-inquiry' || canonicalTargetTab === canonicalCurrentTab) return true;

  const pending: Promise<boolean>[] = [];
  window.dispatchEvent(new CustomEvent('sales-inquiry:before-navigation', {
    detail: { targetTab: canonicalTargetTab, waitUntil: (promise: Promise<boolean>) => pending.push(promise) },
  }));
  if (!pending.length) return true;
  const results = await Promise.all(pending);
  return results.every(Boolean);
};

const CANONICAL_TO_ALIASES: Record<string, string[]> = Object.entries(MODULE_ID_ALIASES).reduce(
  (acc, [alias, canonical]) => {
    if (!acc[canonical]) acc[canonical] = [];
    acc[canonical].push(alias);
    return acc;
  },
  {} as Record<string, string[]>
);

const normalizeModuleId = (moduleId: string): string => MODULE_ID_ALIASES[moduleId] || moduleId;

// Home is the single Daily Call Monitoring Dashboard route.
const DEFAULT_ACTIVE_TAB = 'home';

const getRouteStateFromLocation = (): { tab: string; payload?: Record<string, string> } => {
  if (typeof window === 'undefined') {
    return { tab: DEFAULT_ACTIVE_TAB };
  }

  const rawHash = window.location.hash.replace(/^#\/?/, '');
  if (!rawHash) {
    return { tab: DEFAULT_ACTIVE_TAB };
  }

  const [rawTab, rawQuery = ''] = rawHash.split('?');
  const tab = normalizeModuleId(rawTab || DEFAULT_ACTIVE_TAB);
  const params = new URLSearchParams(rawQuery);
  const payload = Object.fromEntries(params.entries());

  return Object.keys(payload).length > 0 ? { tab, payload } : { tab };
};

const writeRouteStateToLocation = (
  tab: string,
  payload?: Record<string, string>,
  mode: 'push' | 'replace' = 'replace'
) => {
  if (typeof window === 'undefined') return;

  const canonicalTab = normalizeModuleId(tab || DEFAULT_ACTIVE_TAB);
  const params = new URLSearchParams(payload || {});
  const nextHash = canonicalTab
    ? params.toString() ? `#/${canonicalTab}?${params.toString()}` : `#/${canonicalTab}`
    : '';

  if (window.location.hash === nextHash) {
    return;
  }

  const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
  if (mode === 'push') {
    window.history.pushState(createWorkflowHistoryState(window.location.hash), '', nextUrl);
  } else {
    window.history.replaceState(preserveCurrentHistoryState(), '', nextUrl);
  }
};

const expandModuleIds = (canonicalId: string): string[] => {
  const aliases = CANONICAL_TO_ALIASES[canonicalId] || [];
  return [canonicalId, ...aliases];
};

const getModuleLabel = (moduleId: string): string => {
  const canonical = normalizeModuleId(moduleId);
  const match = AVAILABLE_APP_MODULES.find((m) => m.id === canonical);
  return match?.label || canonical;
};

const PAGE_FONT_SCALE_STORAGE_KEY = 'tndopc_page_font_scale';

const getStoredPageFontScale = (): number => {
  try {
    const storedScale = Number(window.localStorage.getItem(PAGE_FONT_SCALE_STORAGE_KEY));
    return Number.isFinite(storedScale) && storedScale >= 0.8 && storedScale <= 1.5
      ? storedScale
      : 1;
  } catch {
    return 1;
  }
};

const App: React.FC = () => {
  const initialRouteState = getRouteStateFromLocation();
  const initialStoredSession = getLocalAuthSession();
  const currentSessionRef = useRef<LocalAuthSession | null>(initialStoredSession);
  const [session, setSession] = useState<any>(() => initialStoredSession ? {
    token: initialStoredSession.token,
    user: { id: initialStoredSession.userProfile.id },
  } : null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => initialStoredSession?.userProfile || null);
  // A cached session is only a candidate until /auth/me validates it. Keep
  // authenticated providers unmounted so stale tokens cannot trigger a burst
  // of notification and chat requests during startup.
  const [appLoading, setAppLoading] = useState(true);

  const [activeTab, setActiveTab] = useState(initialRouteState.tab);
  useStaffActivityTracking(activeTab, userProfile?.id);
  const [pageFontScale, setPageFontScale] = useState(getStoredPageFontScale);
  const [moduleContext, setModuleContext] = useState<Record<string, Record<string, string>>>(
    initialRouteState.payload ? { [initialRouteState.tab]: initialRouteState.payload } : {}
  );
  const activeTabRef = useRef(activeTab);
  const moduleContextRef = useRef(moduleContext);
  activeTabRef.current = activeTab;
  moduleContextRef.current = moduleContext;

  useEffect(() => {
    try {
      window.localStorage.setItem(PAGE_FONT_SCALE_STORAGE_KEY, String(pageFontScale));
    } catch {
      // Keep the in-memory setting when browser storage is unavailable.
    }
  }, [pageFontScale]);

  const applyLocalAuthSession = (authSession: LocalAuthSession | null) => {
    currentSessionRef.current = authSession;
    if (!authSession) {
      setSession(null);
      setUserProfile(null);
      return;
    }

    setSession({
      token: authSession.token,
      user: { id: authSession.userProfile.id },
    });
    setUserProfile(authSession.userProfile);
  };

  // 1. Auth Logic
  useEffect(() => {
    let mounted = true;

    const bootstrap = async () => {
      try {
        const restored = await restoreLocalAuthSession();
        if (!mounted) return;
        applyLocalAuthSession(restored);
        if (restored) {
          const routeState = getRouteStateFromLocation();
          writeRouteStateToLocation(routeState.tab, routeState.payload, 'replace');
        }
      } catch (error) {
        console.error('Error restoring local auth session:', error);
        if (mounted) applyLocalAuthSession(null);
      } finally {
        if (mounted) setAppLoading(false);
      }
    };

    const handler = (event: Event) => {
      const custom = event as CustomEvent<LocalAuthSession | null>;
      const isNewLogin = !!custom.detail && !currentSessionRef.current;
      applyLocalAuthSession(custom.detail || null);
      const routeState = isNewLogin
        ? { tab: DEFAULT_ACTIVE_TAB }
        : getRouteStateFromLocation();
      setActiveTab(routeState.tab);
      setModuleContext(routeState.payload ? { [routeState.tab]: routeState.payload } : {});
      writeRouteStateToLocation(routeState.tab, routeState.payload, 'replace');
      setAppLoading(false);
    };

    bootstrap();
    window.addEventListener(localAuthChangedEventName, handler as EventListener);

    return () => {
      mounted = false;
      window.removeEventListener(localAuthChangedEventName, handler as EventListener);
    };
  }, []);

  useEffect(() => {
    ensureWorkflowHistoryState();
  }, []);

  useEffect(() => {
    const handler = async (event: Event) => {
      const customEvent = event as CustomEvent<WorkflowNavigateDetail>;
      if (!customEvent.detail?.tab) return;
      const canonicalTab = normalizeModuleId(customEvent.detail.tab);
      if (!(await waitForSalesInquiryConfirmation(activeTabRef.current, canonicalTab))) return;
      const payload = compactWorkflowPayload(customEvent.detail.payload);
      const mode = customEvent.detail.mode === 'replace' ? 'replace' : 'push';
      setModuleContext((prev) => ({
        ...prev,
        [canonicalTab]: payload || {},
        [customEvent.detail.tab]: payload || {},
      }));
      setActiveTab(canonicalTab);
      writeRouteStateToLocation(canonicalTab, payload, mode);
    };

    window.addEventListener('workflow:navigate', handler as EventListener);
    return () => window.removeEventListener('workflow:navigate', handler as EventListener);
  }, []);

  useEffect(() => {
    const syncFromLocation = async () => {
      const routeState = getRouteStateFromLocation();
      if (!(await waitForSalesInquiryConfirmation(activeTabRef.current, routeState.tab))) {
        const currentTab = activeTabRef.current;
        writeRouteStateToLocation(currentTab, moduleContextRef.current[currentTab], 'replace');
        return;
      }
      setActiveTab(routeState.tab);
      setModuleContext((prev) => ({
        ...prev,
        [routeState.tab]: routeState.payload || {},
      }));
    };

    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  const handleSignOut = async () => {
    try {
      await logAuth('LOGOUT');
    } catch (error) {
      console.error('Failed to log activity:', error);
    }
    await logoutFromLocalApi();
  };

  const handleSetActiveTab = async (tab: string) => {
    if (!(await waitForSalesInquiryConfirmation(activeTabRef.current, tab))) return;
    const canonicalTab = normalizeModuleId(tab);
    setModuleContext((prev) => ({ ...prev, [canonicalTab]: {} }));
    setActiveTab(canonicalTab);
    writeRouteStateToLocation(canonicalTab, undefined, 'push');
  };

  // 2. Render Logic
  const renderComingSoon = (title: string) => (
    <div className="flex flex-col items-center justify-center h-full text-center space-y-4">
      <div className="w-20 h-20 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center">
        <Filter className="w-10 h-10 text-slate-400 dark:text-slate-600 opacity-50" />
      </div>
      <h2 className="text-2xl font-bold text-slate-400 dark:text-slate-500">{title}</h2>
      <p className="text-slate-400 dark:text-slate-500 max-w-md">This module is currently under development.</p>
    </div>
  );

  const renderAccessDenied = () => (
    <div className="flex flex-col items-center justify-center h-full text-center space-y-4 animate-fadeIn">
      <div className="w-20 h-20 bg-rose-50 dark:bg-rose-900/20 rounded-full flex items-center justify-center">
        <Lock className="w-10 h-10 text-rose-400 dark:text-rose-500" />
      </div>
      <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Access Denied</h2>
      <p className="text-slate-400 dark:text-slate-500 max-w-md">
        You do not have permission to view the <strong>{getModuleLabel(activeTab)}</strong> module.
        Please contact the administrator if you need access.
      </p>
      <button
        onClick={() => handleSetActiveTab('home')}
        className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded-lg text-sm font-bold text-slate-700 dark:text-slate-300 transition-colors"
      >
        Go to Dashboard
      </button>
    </div>
  );

  // Permission Check Logic: role-first, then explicit overrides (supports legacy and canonical IDs)
  const checkPermission = (moduleId: string) => {
    if (!userProfile) return false;

    const canonical = normalizeModuleId(moduleId);

    // Extra Dashboards are Master User / owner only — never via staff access_rights alone.
    if (isMasterOnlyDashboardRoute(canonical)) {
      return isMasterUserAccount(userProfile);
    }

    if (isMasterOnlyRoute(canonical)) {
      return isMasterUserAccount(userProfile);
    }

    // Server Maintenance dump is Master User type only (matches API user_type === '1').
    if (canonical === 'maintenance-profile-server-maintenance') {
      return isMasterUserType(userProfile);
    }

    // Recycle Bin for Master User / owner-level accounts
    if (canonical === 'maintenance-profile-recycle-bin' || moduleId === 'recyclebin') {
      return isMasterUserAccount(userProfile);
    }

    // Step 1: Only the Master User account (user_type 1) bypasses page checks
    if (isMasterUserType(userProfile)) return true;

    const rights = userProfile.access_rights || [];
    const hasExplicitRights = rights.length > 0;

    if (hasExplicitRights && rights.includes('*')) {
      const pageLabel = getAccessPageLabel(canonical);
      return !pageLabel || hasActionPermission(userProfile, 'can_view', pageLabel);
    }

    // Sales Agents should always reach their home/dashboard even if access_rights is misconfigured.
    if (
      (canonical === 'home' || moduleId === 'dashboard') &&
      (userProfile.role === ROLE_NAMES.SALES_AGENT || userProfile.role === 'sales_agent')
    ) {
      return true;
    }

    if (!hasExplicitRights) {
      return false;
    }

    // Step 2: Binary module access — partial leftover page grants do not unlock a module.
    const idsToCheck = expandModuleIds(canonical);
    const grantedPage = idsToCheck.find((id) => hasBinaryModulePageAccess(rights, id));
    if (!grantedPage) return false;
    const pageLabel = getAccessPageLabel(grantedPage);
    return !pageLabel || hasActionPermission(userProfile, 'can_view', pageLabel);
  };

  /**
   * Check if the user can perform a specific action (add/edit/delete) on a module.
   * Returns true if the action is allowed, false otherwise.
   * Owner role always has full action permissions.
   */
  const checkActionPermission = (_moduleId: string, action: 'can_view' | 'can_add' | 'can_edit' | 'can_delete' | 'can_post' | 'can_unpost'): boolean => {
    if (!userProfile) return false;
    return hasActionPermission(userProfile, action);
  };

  const renderContent = () => {
    const canonicalTab = normalizeModuleId(activeTab);

    if (!canonicalTab) {
      return <div className="h-full bg-slate-100 dark:bg-slate-950" aria-label="Blank workspace" />;
    }

    // Special case for settings / access control
    if (canonicalTab === 'maintenance-profile-system-access' || activeTab === 'settings') {
      if (checkPermission(canonicalTab)) return <AccessControlSettings />;
      return renderAccessDenied();
    }

    if (!checkPermission(canonicalTab)) {
      return renderAccessDenied();
    }

    switch (canonicalTab) {
      // Role-based home/dashboard routing
      case 'home':
      case 'dashboard':
      case 'sales-transaction-daily-call-monitoring':
      case 'calls':
      case 'communication-productivity-daily-call-monitoring': {
        const context = moduleContext[canonicalTab] || {};
        return (
          <OwnerDailyCallMonitoringUnifiedView
            currentUser={userProfile}
            initialContactId={context.contactId}
            initialActivityRef={context.activityRef}
            initialDetailTab={context.detailTab}
            initialFocusId={context.focusId}
            initialWorkspace={context.workspace}
            initialSubjectId={context.subjectId}
            initialFolderId={context.folderId}
            initialRequestId={context.requestId}
          />
        );
      }
      case 'staff':
      case 'maintenance-profile-staff':
        return <Staff />;
      case 'products':
      case 'warehouse-inventory-product-database':
        return (
          <div className="h-full overflow-y-auto">
            <ProductDatabase
              currentUser={userProfile}
              initialProductId={
                moduleContext['warehouse-inventory-product-database']?.productId ||
                moduleContext.products?.productId
              }
              initialCreate={
                (moduleContext['warehouse-inventory-product-database']?.create ||
                  moduleContext.products?.create) === '1'
              }
              initialPartNo={
                moduleContext['warehouse-inventory-product-database']?.partNo ||
                moduleContext.products?.partNo
              }
              initialDescription={
                moduleContext['warehouse-inventory-product-database']?.description ||
                moduleContext.products?.description
              }
              initialItemCode={
                moduleContext['warehouse-inventory-product-database']?.itemCode ||
                moduleContext.products?.itemCode
              }
              initialSuggestedInquiryItemId={
                moduleContext['warehouse-inventory-product-database']?.suggestedInquiryItemId ||
                moduleContext.products?.suggestedInquiryItemId
              }
              fromSuggestedStock={
                (moduleContext['warehouse-inventory-product-database']?.suggestedFrom ||
                  moduleContext.products?.suggestedFrom) === '1'
              }
              initialDetailTab={
                moduleContext['warehouse-inventory-product-database']?.detailTab ||
                moduleContext.products?.detailTab
              }
            />
          </div>
        );
      case 'reorder':
      case 'warehouse-reports-reorder-report':
        return (
          <div className="h-full overflow-y-auto">
            <ReorderReport currentUser={userProfile} />
          </div>
        );
      case 'warehouse-inventory-stock-movement':
        return (
          <div className="h-full overflow-y-auto">
            <StockMovementView />
          </div>
        );
      case 'warehouse-inventory-transfer-stock':
        return (
          <div className="flex h-full items-center justify-center bg-slate-100 p-6">
            <div className="max-w-xl rounded-xl border border-amber-200 bg-white p-8 text-center shadow-sm">
              <h2 className="text-xl font-bold text-slate-900">Transfer Product Disabled</h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                The new system uses one centralized quantity per item code, so warehouse-to-warehouse product transfers are no longer required.
              </p>
            </div>
          </div>
        );
      case 'warehouse-inventory-stock-adjustment':
        return (
          <div className="h-full overflow-y-auto">
            <StockAdjustmentView
              initialAdjustmentId={
                moduleContext['warehouse-inventory-stock-adjustment']?.adjustmentId ||
                moduleContext.stockadjustment?.adjustmentId
              }
              initialAdjustmentNo={
                moduleContext['warehouse-inventory-stock-adjustment']?.adjustmentNo ||
                moduleContext.stockadjustment?.adjustmentNo
              }
            />
          </div>
        );
      case 'warehouse-inventory-inventory-audit':
        return (
          <div className="h-full overflow-y-auto">
            <InventoryAuditReport />
          </div>
        );
      case 'warehouse-purchasing-purchase-request':
        return (
          <PurchaseRequestModule
            initialPRId={
              moduleContext['warehouse-purchasing-purchase-request']?.prId ||
              moduleContext.purchaserequest?.prId
            }
          />
        );
      case 'warehouse-purchasing-purchase-order':
        return (
          <div className="h-full overflow-y-auto">
            <PurchaseOrderView
              initialPOId={
                moduleContext['warehouse-purchasing-purchase-order']?.poId ||
                moduleContext.purchaseorder?.poId
              }
              initialPORefNo={
                moduleContext['warehouse-purchasing-purchase-order']?.poRefNo ||
                moduleContext.purchaseorder?.poRefNo
              }
              initialPRId={
                moduleContext['warehouse-purchasing-purchase-order']?.prId ||
                moduleContext.purchaseorder?.prId
              }
            />
          </div>
        );
      case 'warehouse-purchasing-receiving-stock':
        return (
          <div className="h-full overflow-y-auto">
            <ReceivingStock
              initialRRId={
                moduleContext['warehouse-purchasing-receiving-stock']?.rrId ||
                moduleContext.receivingstock?.rrId
              }
              initialRRRefNo={
                moduleContext['warehouse-purchasing-receiving-stock']?.rrRefNo ||
                moduleContext.receivingstock?.rrRefNo
              }
              initialCreateFromPO={
                (moduleContext['warehouse-purchasing-receiving-stock']?.createFromPO ||
                  moduleContext.receivingstock?.createFromPO) === '1'
              }
              initialPORefNo={
                moduleContext['warehouse-purchasing-receiving-stock']?.poRefNo ||
                moduleContext.receivingstock?.poRefNo
              }
            />
          </div>
        );
      case 'warehouse-purchasing-return-to-supplier': {
        const returnContext = moduleContext['warehouse-purchasing-return-to-supplier'] || {};
        return (
          <div className="h-full overflow-y-auto">
            <ReturnToSupplier
              initialSearch={returnContext.search}
              initialDateFrom={returnContext.dateFrom}
              initialDateTo={returnContext.dateTo}
              initialItemRefno={returnContext.itemRefno}
              initialItemCode={returnContext.itemCode}
              initialStatus={returnContext.status}
            />
          </div>
        );
      }
      case 'warehouse-reports-inventory-report':
        return (
          <div className="h-full overflow-y-auto print:h-auto print:overflow-visible">
            <InventoryReport />
          </div>
        );
      case 'warehouse-reports-item-suggested-for-stock-report':
        return (
          <div className="h-full overflow-y-auto">
            <SuggestedStockReport currentUser={userProfile} />
          </div>
        );
      case 'warehouse-reports-fast-slow-inventory-report':
        return (
          <div className="h-full overflow-y-auto">
            <FastSlowInventoryReport />
          </div>
        );
      // Case 189 follow-up: Incident Items Report was combined into Incident Reports ("By Part").
      // The old route stays so bookmarks and older links still open the right view.
      case 'warehouse-reports-incident-items-report':
      case 'warehouse-reports-incident-reports': {
        const context = moduleContext[canonicalTab] || {};
        const view = context.view === 'part' || (canonicalTab === 'warehouse-reports-incident-items-report' && !context.reportId)
          ? 'part'
          : undefined;
        return (
          <div className="h-full overflow-y-auto">
            <IncidentReportsPage
              key={context.reportId || view || 'list'}
              currentUser={userProfile}
              initialReportId={context.reportId}
              initialView={view}
              initialPartSearch={context.search}
              initialPartDateFrom={context.dateFrom}
              initialPartDateTo={context.dateTo}
            />
          </div>
        );
      }
      case 'customers':
      case 'sales-database-customer-database': {
        const context = moduleContext['sales-database-customer-database'] || moduleContext.customers || {};
        return (
          <div className="h-full overflow-y-auto">
            <CustomerDatabase
              initialContactId={
                context.contactId ||
                context.customerId
              }
              initialApprovalRequestId={context.approvalRequestId}
              initialConversationType={context.conversationType}
              initialActivityRef={context.activityRef}
              initialDetailTab={context.detailTab}
            />
          </div>
        );
      }
      case 'salesinquiry':
      case 'sales-transaction-sales-inquiry': {
        const context = moduleContext['sales-transaction-sales-inquiry'] || moduleContext.salesinquiry || {};
        return (
          <div className="h-full overflow-y-auto">
            <SalesInquiryView
              initialFilterDay={context.dashboardDate ? String(Number(context.dashboardDate.slice(8, 10))) : undefined}
              initialFilterMonth={context.dashboardMonth}
              initialFilterYear={context.dashboardYear}
              initialDateFilterApplied={Boolean(context.dashboardMonth && context.dashboardYear)}
              initialContactId={
                moduleContext['sales-transaction-sales-inquiry']?.contactId ||
                moduleContext.salesinquiry?.contactId
              }
              initialInquiryId={
                moduleContext['sales-transaction-sales-inquiry']?.inquiryId ||
                moduleContext.salesinquiry?.inquiryId
              }
              initialPrefillToken={
                moduleContext['sales-transaction-sales-inquiry']?.prefillToken ||
                moduleContext.salesinquiry?.prefillToken
              }
            />
          </div>
        );
      }
      case 'salesorder':
      case 'sales-transaction-sales-order': {
        const context = moduleContext['sales-transaction-sales-order'] || moduleContext.salesorder || {};
        return (
          <div className="h-full overflow-y-auto">
            <SalesOrderView
              initialMonth={context.dashboardMonth}
              initialYear={context.dashboardYear}
              initialOrderId={
                moduleContext['sales-transaction-sales-order']?.orderId ||
                moduleContext.salesorder?.orderId
              }
            />
          </div>
        );
      }
      case 'orderslip':
      case 'sales-transaction-order-slip': {
        const context = moduleContext['sales-transaction-order-slip'] || moduleContext.orderslip || {};
        return (
          <div className="h-full overflow-y-auto">
            <OrderSlipView
              initialMonth={context.dashboardMonth}
              initialYear={context.dashboardYear}
              initialStatus={context.dashboardSlipStatus as 'all' | import('./types').OrderSlipStatus | undefined}
              initialSlipId={
                moduleContext['sales-transaction-order-slip']?.orderSlipId ||
                moduleContext.orderslip?.orderSlipId
              }
              initialSlipRefNo={
                moduleContext['sales-transaction-order-slip']?.orderSlipRefNo ||
                moduleContext.orderslip?.orderSlipRefNo
              }
            />
          </div>
        );
      }
      case 'invoice':
      case 'sales-transaction-invoice':
        return (
          <div className="h-full overflow-y-auto">
            <InvoiceView
              initialInvoiceId={
                moduleContext['sales-transaction-invoice']?.invoiceId ||
                moduleContext.invoice?.invoiceId
              }
              initialInvoiceRefNo={
                moduleContext['sales-transaction-invoice']?.invoiceRefNo ||
                moduleContext.invoice?.invoiceRefNo
              }
            />
          </div>
        );
      case 'communication-sms-blasting':
      case 'sales-transaction-marketing-campaigns':
        return <SmsCampaignPreparationView currentUser={userProfile} />;
      case 'sales-transaction-product-promotions':
        // Owner sees management dashboard, others see list view
        const isOwner = isCompanyOwnerRole(userProfile?.role);
        return (
          <div className="h-full overflow-y-auto">
            {isOwner ? (
              <PromotionManagementView currentUser={userProfile} />
            ) : (
              <PromotionListView currentUser={userProfile} />
            )}
          </div>
        );
      case 'management':
      case 'sales-performance-management-dashboard':
        if (!isMasterUserAccount(userProfile)) return renderAccessDenied();
        return (
          <div className="h-full overflow-y-auto">
            <ManagementView currentUser={userProfile} />
          </div>
        );
      case 'operations-management-dashboard':
        if (!isMasterUserAccount(userProfile)) return renderAccessDenied();
        return <OperationsDashboard onNavigate={async (tab, payload) => {
          const canonicalTab = normalizeModuleId(tab);
          if (!(await waitForSalesInquiryConfirmation(activeTabRef.current, canonicalTab))) return;
          setModuleContext((prev) => ({ ...prev, [canonicalTab]: payload || {} }));
          setActiveTab(canonicalTab);
          writeRouteStateToLocation(canonicalTab, payload, 'push');
        }} />;
      case 'call-records-dashboard':
        if (!isMasterUserAccount(userProfile)) return renderAccessDenied();
        return <CallRecordsView currentUser={userProfile} />;
      case 'sales-reports-inquiry-report':
        return (
          <div className="h-full overflow-y-auto">
            <InquiryReportFilter initialView={isSalesReportResultsView(moduleContext['sales-reports-inquiry-report']?.view) ? 'results' : undefined} />
          </div>
        );
      case 'sales-reports-sales-report':
        return (
          <div className="h-full overflow-y-auto">
            <SalesReport
              currentUser={userProfile}
              initialView={isSalesReportResultsView(moduleContext['sales-reports-sales-report']?.view) ? 'results' : undefined}
            />
          </div>
        );
      case 'sales-reports-sales-development-report':
        return (
          <div className="h-full overflow-y-auto">
            <SalesDevelopmentReport
              currentUser={userProfile}
              initialView={isSalesReportResultsView(moduleContext['sales-reports-sales-development-report']?.view) ? 'results' : undefined}
            />
          </div>
        );
      case 'sales-reports-sales-map':
        return (
          <div className="h-full overflow-y-auto">
            <SalesMap
              onCustomerSelect={async (id) => {
                const targetTab = 'sales-database-customer-database';
                if (!(await waitForSalesInquiryConfirmation(activeTabRef.current, targetTab))) return;
                setModuleContext((prev) => ({ ...prev, [targetTab]: { contactId: id } }));
                setActiveTab(targetTab);
                writeRouteStateToLocation(targetTab, { contactId: id }, 'push');
              }}
            />
          </div>
        );
      case 'accounting-reports-accounting-overview':
        return (
          <div className="h-full overflow-y-auto">
            <ReportsView />
          </div>
        );
      case 'accounting-reports-aging-report':
        return renderComingSoon('Aging Report');
      case 'accounting-reports-collection-report':
        return renderComingSoon('Collection Report');
      case 'accounting-reports-sales-return-report': {
        return (
          <div className="h-full overflow-y-auto">
            <SalesReturnReport />
          </div>
        );
      }
      case 'accounting-reports-freight-charges-report':
        return (
          <div className="h-full overflow-y-auto">
            <FreightChargesReportView />
          </div>
        );
      case 'accounting-reports-accounts-receivable-report':
        return <div className="h-full overflow-y-auto"><AccountsReceivableView /></div>;
      case 'accounting-reports-purchase-history':
        return (
          <div className="h-full overflow-y-auto">
            <PurchaseHistoryReportView />
          </div>
        );
      case 'accounting-reports-inactive-active-customers':
        return (
          <div className="h-full overflow-y-auto">
            <InactiveActiveCustomersReport />
          </div>
        );
      case 'accounting-reports-old-new-customers':
        return (
          <div className="h-full overflow-y-auto">
            <OldNewCustomersReport />
          </div>
        );

      case 'accounting-transactions-freight-charges-debit':
        return (
          <div className="h-full overflow-y-auto">
            <FreightChargesDebitView
              initialFreightRefNo={moduleContext['accounting-transactions-freight-charges-debit']?.freightRefNo}
              initialCreate={moduleContext['accounting-transactions-freight-charges-debit']?.createNew === 'true'}
            />
          </div>
        );
      case 'accounting-transactions-sales-return-credit': {
        const context = moduleContext['accounting-transactions-sales-return-credit'] || {};
        return (
          <div className="h-full overflow-y-auto">
            <SalesReturnPage initialMonth={context.dashboardMonth} initialYear={context.dashboardYear} initialStatus={context.dashboardReturnStatus} initialSalesReturnRefNo={context.salesReturnRefNo} />
          </div>
        );
      }
      case 'accounting-transactions-adjustment-entry':
        return (
          <div className="h-full overflow-y-auto">
            <AdjustmentEntryView
              initialAdjustmentNo={moduleContext['accounting-transactions-adjustment-entry']?.adjustmentNo || moduleContext.adjustmententry?.adjustmentNo}
              initialAdjustmentRefNo={moduleContext['accounting-transactions-adjustment-entry']?.adjustmentRefNo}
            />
          </div>
        );
      case 'accounting-transactions-daily-collection-entry':
        return (
          <div className="h-full min-h-0 overflow-y-auto overscroll-contain">
            <DailyCollectionEntryView
              initialCollectionRefNo={moduleContext['accounting-transactions-daily-collection-entry']?.collectionRefNo}
              initialFocusId={moduleContext['accounting-transactions-daily-collection-entry']?.focusId}
            />
          </div>
        );
      case 'accounting-accounting-customer-ledger':
        return (
          <div className="h-full overflow-y-auto">
            <CustomerLedgerView />
          </div>
        );
      case 'accounting-accounting-collection-summary': {
        return (
          <div className="h-full overflow-y-auto">
            <CollectionSummaryView />
          </div>
        );
      }
      case 'accounting-accounting-statement-of-account':
        return (
          <div className="h-full overflow-y-auto">
            <StatementOfAccountView />
          </div>
        );
      case 'maintenance-customer-customer-data':
        return (
          <div className="h-full min-h-0 overflow-hidden">
            <CustomerData
              initialContactId={moduleContext['maintenance-customer-customer-data']?.contactId}
              initialConversationType={moduleContext['maintenance-customer-customer-data']?.conversationType}
              initialActivityRef={moduleContext['maintenance-customer-customer-data']?.activityRef}
            />
          </div>
        );

      case 'maintenance-customer-duplicate-customers':
        return (
          <React.Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-slate-500" role="status">Loading duplicate customer tools...</div>}>
            <DuplicateCustomersView />
          </React.Suspense>
        );

      case 'maintenance-customer-referral-discount':
        return (
          <React.Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-slate-500" role="status">Loading referral discount settings...</div>}>
            <ReferralDiscountSettings />
          </React.Suspense>
        );

      case 'maintenance-customer-customer-group':
        return <CustomerGroups />;
      case 'maintenance-customer-payment-terms':
        return <PaymentTerms initialFocusId={moduleContext['maintenance-customer-payment-terms']?.focusId} />;
      case 'maintenance-customer-vip-thresholds':
        return renderComingSoon(getModuleLabel('maintenance-customer-vip-thresholds'));
      case 'maintenance-product-suppliers':
        return <Suppliers />;
      case 'maintenance-product-special-price':
        return <SpecialPrice />;
      case 'maintenance-product-category-management':
        return <Categories />;
      case 'maintenance-product-courier-management':
        return <Couriers />;
      case 'maintenance-product-remark-templates':
        return <RemarkTemplates />;
      case 'maintenance-profile-team':
        return (
          <div className="h-full overflow-y-auto">
            <Teams />
          </div>
        );
      case 'maintenance-profile-approver':
        return <Approvers />;
      case 'maintenance-profile-activity-logs': {
        const context = moduleContext['maintenance-profile-activity-logs'] || {};
        return <ActivityLogs initialDateFrom={context.dashboardDate} initialDateTo={context.dashboardDate} />;
      }
      case 'maintenance-profile-staff-activity': {
        const context = moduleContext['maintenance-profile-staff-activity'] || {};
        // Remount when a bell link opens a different employee/day while the page is already open.
        return (
          <StaffActivity
            key={`${context.staffUserId || ''}|${context.date || ''}`}
            initialUserId={context.staffUserId}
            initialDate={context.date}
          />
        );
      }
      case 'recyclebin':
      case 'maintenance-profile-recycle-bin':
      case 'maintenance-system-recycle-bin':
        return (
          <div className="h-full overflow-y-auto">
            <RecycleBinView />
          </div>
        );
      case 'maintenance-profile-server-maintenance':
        return (
          <div className="h-full overflow-y-auto">
            <ServerMaintenanceView currentUser={userProfile} initialSection={moduleContext['maintenance-profile-server-maintenance']?.section} />
          </div>
        );
      case 'maintenance-profile-system-access':
        return <AccessControlSettings />;
      case 'maintenance-system-loyalty-discounts':
        return renderComingSoon(getModuleLabel('maintenance-system-loyalty-discounts'));
      case 'maintenance-system-profit-protection':
        return renderComingSoon(getModuleLabel('maintenance-system-profit-protection'));
      case 'maintenance-system-ai-templates':
        return <AIMessageTemplatesView currentUser={userProfile} />;
      case 'communication-sms-templates':
        return <SmsTemplatesView currentUser={userProfile} />;
      case 'communication-call-auto-replies':
        return <CallAutoReplySettingsView currentUser={userProfile} />;
      case 'communication-messenger-inbox':
        return <MessengerInboxView currentUser={userProfile} />;
      case 'communication-facebook-connection':
        return <FacebookConnectionView currentUser={userProfile} />;

      default:
        return <div className="p-8"><h1 className="text-xl font-bold">Page not found</h1><p>This page is no longer available.</p><button onClick={() => handleSetActiveTab('home')} className="mt-4 text-blue-600">Go to Dashboard</button></div>;
    }
  };

  return (
    <ToastProvider>
      {!appLoading && session && userProfile && (
        <NotificationProvider userId={userProfile.id}>
          <CustomerStarProvider>
          <div className="h-screen overflow-hidden bg-slate-100 dark:bg-slate-950 font-sans text-slate-800 dark:text-slate-100 flex flex-col print:h-auto print:overflow-visible">
            <TopNav
              activeTab={activeTab}
              onNavigate={handleSetActiveTab}
              onBack={() => retraceWorkflowHistory(() => handleSetActiveTab('home'))}
              canGoBack={canRetraceWorkflowHistory()}
              user={userProfile}
              onSignOut={handleSignOut}
              pageFontScale={pageFontScale}
              onPageFontScaleChange={setPageFontScale}
            />

            <div className="flex flex-1 overflow-hidden pt-16 print:block print:flex-none print:overflow-visible print:pt-0">
              <main className="flex-1 overflow-hidden flex flex-col relative bg-slate-100 dark:bg-slate-950 print:block print:overflow-visible">
                <div
                  className="page-font-scaled h-full min-h-0 min-w-0 print:h-auto"
                  style={{ '--page-font-scale': pageFontScale } as React.CSSProperties}
                >
                  {renderContent()}
                </div>
              </main>
            </div>
          </div>
          </CustomerStarProvider>
        </NotificationProvider>
      )}
      {/* Show loading spinner when app is loading OR when session exists but profile is still being fetched */}
      {(appLoading || (session && !userProfile)) && (
        <div className="h-screen w-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950">
          <CustomLoadingSpinner label="Loading application" />
        </div>
      )}
      {!session && !appLoading && <Login />}
    </ToastProvider>
  );
};

export default App;
