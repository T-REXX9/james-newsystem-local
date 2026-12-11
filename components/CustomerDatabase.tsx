import React, { useState } from 'react';
import { useRealtimeList } from '../hooks/useRealtimeList';
import { fetchContacts, fetchContactById, bulkUpdateContacts, createContact, isPendingDuplicateProspectApproval, updateContact, deleteCustomer } from '../services/customerDatabaseLocalApiService';
import { isCustomerContact } from '../utils/customerClassification';
import { CUSTOMER_UPDATED_EVENT } from '../utils/customerWorkflowEvents';
import { Contact, CustomerStatus } from '../types';
import CustomerListSidebar, { CustomerListTab } from './CustomerListSidebar';
import CustomerDetailPanel from './CustomerDetailPanel';
import BulkAssignAgentModal from './BulkAssignAgentModal';
import BulkSetPriceGroupModal from './BulkSetPriceGroupModal';
import { Users, UserPlus, UserSearch, EyeOff, Tag, CheckSquare, X, ClipboardList } from 'lucide-react';
import AddContactModal from './AddContactModal';
import { WRITABLE_PRICING_GROUP_OPTIONS } from '../constants/pricingGroups';
import { parseSupabaseError } from '../utils/errorHandler';
import { useToast } from './ToastProvider';
import { EmptyState, PageHeader } from './common/PageScaffold';
import ApprovalRequestsView from './ApprovalRequestsView';
import { getLocalAuthSession } from '../services/localAuthService';
import { isMasterUserAccount, hasActionPermission } from '../constants';
import HighLevelDeleteModal from './HighLevelDeleteModal';
import { requestCustomerUpdate } from '../services/customerWorkflowLocalApiService';

import { shouldSuppressAuthError } from '../services/localApiAuth';
const CustomerDatabase: React.FC<{ initialStatus?: string; initialContactId?: string; initialApprovalRequestId?: string; initialConversationType?: string; initialActivityRef?: string; initialDetailTab?: string }> = ({ initialStatus = 'All', initialContactId, initialApprovalRequestId, initialConversationType, initialActivityRef, initialDetailTab }) => {
    const { addToast } = useToast();
    // Data Fetching
    const { data: customers, setData: setCustomers, refetch: reload, isLoading: isContactsLoading } = useRealtimeList<Contact>({
        tableName: 'contacts',
        initialFetchFn: fetchContacts,
        sortFn: (a, b) => (a.company || a.name || '').localeCompare(b.company || b.name || ''),
        realtimeEnabled: false,
    });

    // UI State
    const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [filterStatus, setFilterStatus] = useState<string>(initialStatus);
    // Case 182: Customers and Prospects are separate lists. A prospect that
    // already has sales is a customer.
    const [listTab, setListTab] = useState<CustomerListTab>(
        initialStatus === CustomerStatus.PROSPECTIVE || initialStatus === CustomerStatus.VERIFIED_PROSPECT ? 'prospects' : 'customers'
    );
    const tabCustomers = React.useMemo(
        () => customers.filter((customer) => isCustomerContact(customer) === (listTab === 'customers')),
        [customers, listTab]
    );
    const tabCounts = React.useMemo(() => {
        const customerCount = customers.reduce((count, customer) => count + (isCustomerContact(customer) ? 1 : 0), 0);
        return { customers: customerCount, prospects: customers.length - customerCount };
    }, [customers]);
    const handleListTabChange = (tab: CustomerListTab) => {
        if (tab === listTab) return;
        setListTab(tab);
        setFilterStatus('All');
        setSelectedIds(new Set());
    };
    const [filterVisibility, setFilterVisibility] = useState<string>('Unhidden');
    const [viewMode, setViewMode] = useState<'customers' | 'approvals'>('customers');

    const currentUser = getLocalAuthSession()?.userProfile ?? null;
    const canViewApprovals = isMasterUserAccount(currentUser);
    const canAdd = hasActionPermission(currentUser, 'can_add', 'Customer Data');
    const canAddCustomer = canViewApprovals && canAdd;
    const canEdit = hasActionPermission(currentUser, 'can_edit', 'Customer Data');
    const canDelete = hasActionPermission(currentUser, 'can_delete', 'Customer Data');

    React.useEffect(() => {
        if (initialApprovalRequestId && canViewApprovals) setViewMode('approvals');
    }, [initialApprovalRequestId, canViewApprovals]);

    // Track whether the initial contact id resolved to a real customer.
    // While the contacts list is still loading, we can't verify it yet; once
    // the list is in, we either select the customer or mark the id as unknown.
    // The "pending" state lets the page show a loading indicator instead of
    // the "Select a customer" empty state when arriving from another module
    // (e.g. Sales Map) so the user doesn't see a misleading "no data" screen.
    const [pendingContactResolution, setPendingContactResolution] = useState<boolean>(Boolean(initialContactId));
    React.useEffect(() => {
        setPendingContactResolution(Boolean(initialContactId));
    }, [initialContactId]);

    // Pre-select a customer when arriving from another module (e.g. Sales Map).
    // We wait until the contact list has actually loaded so we can verify the
    // id is real; if it's not in the list we silently fall back to the default
    // (no selection) instead of throwing.
    React.useEffect(() => {
        if (!initialContactId) return;
        if (isContactsLoading) return;
        if (customers.length === 0) {
            setPendingContactResolution(false);
            return;
        }
        const initialContact = customers.find((c) => c.id === initialContactId);
        if (initialContact) {
            setListTab(isCustomerContact(initialContact) ? 'customers' : 'prospects');
            setSelectedCustomerId(initialContactId);
            setPendingContactResolution(false);
        } else {
            setPendingContactResolution(false);
        }
    }, [initialContactId, customers, isContactsLoading]);

  // Selection State (Multi-select)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAssignAgentModal, setShowAssignAgentModal] = useState(false);
  const [showSetPriceGroupModal, setShowSetPriceGroupModal] = useState(false);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [showEditCustomerModal, setShowEditCustomerModal] = useState(false);
  const [showDeleteCustomerModal, setShowDeleteCustomerModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Contact | null>(null);
  const [loadingEditCustomerId, setLoadingEditCustomerId] = useState<string | null>(null);

  // Handlers
  const handleSelectCustomer = (id: string) => {
    setSelectedCustomerId(id);
  };

  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    if (query.trim()) setFilterVisibility('All');
  };

  const handleToggleSelection = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const handleToggleAll = () => {
    if (selectedIds.size === tabCustomers.length && tabCustomers.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(tabCustomers.map(c => c.id)));
    }
  };

  const handleUpdateContact = (updated: Contact) => {
    setCustomers(prev => prev.map(c => c.id === updated.id ? updated : c));
  };

  // Bulk Actions
  const handleBulkHide = async (hide: boolean) => {
    if (!canEdit || selectedIds.size === 0) return;
    try {
      await bulkUpdateContacts(Array.from(selectedIds), { isHidden: hide });
      addToast({
        type: 'success',
        title: hide ? 'Customers hidden' : 'Customers restored',
        description: `${selectedIds.size} customer${selectedIds.size === 1 ? '' : 's'} updated successfully.`,
      });
      reload();
      setSelectedIds(new Set());
    } catch (e) {
      if (shouldSuppressAuthError(e)) return;
      addToast({
        type: 'error',
        title: 'Unable to update visibility',
        description: e instanceof Error ? e.message : 'Failed to update visibility.',
      });
    }
  };

  const handleBulkAssignAgent = async (agentId: string, agentName: string) => {
    if (!isMasterUserAccount(currentUser) || !agentId || !agentName || selectedIds.size === 0) return;

    try {
      await bulkUpdateContacts(Array.from(selectedIds), {
        assignedAgentId: agentId,
        assignedAgent: agentName,
        salesman: agentName,
      });
      addToast({
        type: 'success',
        title: 'Agent assigned',
        description: `${agentName} was assigned to ${selectedIds.size} customer${selectedIds.size === 1 ? '' : 's'}.`,
      });
      reload();
      setSelectedIds(new Set());
    } catch (e) {
      if (shouldSuppressAuthError(e)) return;
      console.error('Bulk assign agent error:', e);
      const errorMessage = e instanceof Error ? e.message : 'Unknown error';
      addToast({
        type: 'error',
        title: 'Unable to assign agent',
        description: errorMessage,
      });
    }
  };

  const handleBulkSetPriceGroup = async (priceGroup: string) => {
    if (!canEdit || !priceGroup || selectedIds.size === 0) return;

    const selectedOption = WRITABLE_PRICING_GROUP_OPTIONS.find((option) => option.value === priceGroup);
    if (!selectedOption) return;

    try {
      if (!isMasterUserAccount(currentUser)) {
        const ids = Array.from(selectedIds, String);
        const results = await Promise.allSettled(ids.map((id) => requestCustomerUpdate(id, { priceGroup })));
        const failedIds = ids.filter((_, index) => results[index].status === 'rejected');
        const submittedCount = ids.length - failedIds.length;
        if (failedIds.length > 0) {
          setSelectedIds(new Set(failedIds));
          if (submittedCount > 0) setShowSetPriceGroupModal(false);
          addToast({
            type: submittedCount > 0 ? 'warning' : 'error',
            title: submittedCount > 0 ? 'Some requests failed' : 'Unable to submit requests',
            description: submittedCount > 0
              ? `${submittedCount} request${submittedCount === 1 ? '' : 's'} submitted; ${failedIds.length} failed. Failed customers remain selected.`
              : `All ${failedIds.length} requests failed. Your selected customers remain available to retry.`,
          });
          return;
        }
        addToast({
          type: 'success',
          title: 'Change requests submitted',
          description: `Price group changes for ${ids.length} customer${ids.length === 1 ? '' : 's'} are waiting for Master User approval.`,
        });
        setShowSetPriceGroupModal(false);
        setSelectedIds(new Set());
        return;
      }
      await bulkUpdateContacts(Array.from(selectedIds), { priceGroup });
      addToast({
        type: 'success',
        title: 'Price group updated',
        description: `${selectedOption.label} was applied to ${selectedIds.size} customer${selectedIds.size === 1 ? '' : 's'}.`,
      });
      reload();
      setShowSetPriceGroupModal(false);
      setSelectedIds(new Set());
    } catch (e) {
      if (shouldSuppressAuthError(e)) return;
      addToast({
        type: 'error',
        title: 'Unable to set price group',
        description: e instanceof Error ? e.message : 'Failed to set price group.',
      });
    }
  };

  const handleCreateNew = () => {
    if (!canAdd) return;
    setShowAddCustomerModal(true);
  };

  const handleEditCustomer = async (contact: Contact) => {
    if (!canEdit || loadingEditCustomerId) return;
    // List rows carry no contact persons and only the first delivery address.
    // Editing from them would save a blank contact list and delete the real ones.
    setLoadingEditCustomerId(contact.id);
    try {
      const detail = await fetchContactById(contact.id);
      if (!detail) throw new Error('Customer details could not be loaded. Please try again.');
      setEditingCustomer({ ...contact, ...detail });
      setShowEditCustomerModal(true);
    } catch (e) {
      if (shouldSuppressAuthError(e)) return;
      addToast({
        type: 'error',
        title: 'Unable to edit customer',
        description: e instanceof Error ? e.message : 'Customer details could not be loaded.',
      });
    } finally {
      setLoadingEditCustomerId(null);
    }
  };

  const handleDeleteCustomer = async () => {
    if (!canDelete || !selectedCustomerId) return;
    const deletedId = selectedCustomerId;
    try {
      await deleteCustomer(deletedId);
      setCustomers((prev) => prev.filter((customer) => customer.id !== deletedId));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deletedId);
        return next;
      });
      setSelectedCustomerId(null);
      addToast({
        type: 'success',
        title: 'Customer moved to Recycle Bin',
        description: 'The customer was soft-deleted and can be restored from Recycle Bin.',
      });
      await reload();
    } catch (e) {
      if (shouldSuppressAuthError(e)) return;
      addToast({
        type: 'error',
        title: 'Unable to delete customer',
        description: e instanceof Error ? e.message : 'The customer could not be moved to Recycle Bin.',
      });
    }
  };

  const handleSubmitNewCustomer = async (data: Omit<Contact, 'id'>) => {
    if (!canAdd) return;
    try {
      const created = await createContact(data);
      if (isPendingDuplicateProspectApproval(created)) {
        addToast({
          type: 'success',
          title: 'Duplicate prospect submitted',
          description: 'It is waiting for Master User approval.',
          durationMs: 4000,
        });
        return created;
      }
      // Optimistically add/merge in case realtime hasn't delivered yet
      setCustomers((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
      setSelectedCustomerId(created.id);
      addToast({ 
        type: 'success', 
        title: 'Customer created',
        description: 'New customer has been added to the database.',
        durationMs: 4000,
      });
      await reload();
      return created;
    } catch (e) {
      addToast({ 
        type: 'error', 
        title: 'Unable to create customer',
        description: parseSupabaseError(e, 'customer'),
        durationMs: 6000,
      });
      throw e;
    }
  };

  const handleSubmitEditCustomer = async (data: Omit<Contact, 'id'>) => {
    if (!canEdit || !editingCustomer) return;
    try {
      const changedFields = Object.fromEntries(
        Object.entries(data).filter(([key, value]) => {
          const previous = editingCustomer[key as keyof Contact];
          return JSON.stringify(previous ?? null) !== JSON.stringify(value ?? null);
        })
      ) as Partial<Contact>;
      if (Object.keys(changedFields).length === 0) return editingCustomer;

      if (!isMasterUserAccount(currentUser)) {
        await requestCustomerUpdate(editingCustomer.id, changedFields);
        addToast({
          type: 'success',
          title: 'Update request submitted',
          description: 'Your customer changes are waiting for Master User approval.',
          durationMs: 4000,
        });
        setShowEditCustomerModal(false);
        setEditingCustomer(null);
        return editingCustomer;
      }
      await updateContact(editingCustomer.id, changedFields);
      const updated = { ...editingCustomer, ...changedFields, id: editingCustomer.id };
      setCustomers(prev => prev.map(c => c.id === editingCustomer.id ? updated : c));
      setSelectedCustomerId(editingCustomer.id);
      addToast({ 
        type: 'success', 
        title: 'Customer updated',
        description: 'Customer information has been updated successfully.',
        durationMs: 4000,
      });
      await reload();
      window.dispatchEvent(new CustomEvent(CUSTOMER_UPDATED_EVENT, { detail: { contactId: editingCustomer.id } }));
      setShowEditCustomerModal(false);
      setEditingCustomer(null);
      return updated;
    } catch (e) {
      addToast({ 
        type: 'error', 
        title: 'Unable to update customer',
        description: parseSupabaseError(e, 'customer'),
        durationMs: 6000,
      });
      throw e;
    }
  };

  // Layout
  return (
    <div data-testid="customer-database-page" className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 p-2 dark:bg-slate-950 sm:p-3">
      <PageHeader
        compact
        eyebrow="Sales Database"
        title="Customer Database"
        subtitle="Search customers, maintain account details, assign agents, and review business history from one workspace."
        icon={<Users className="h-6 w-6 text-brand-blue" />}
        meta={
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {tabCounts[listTab].toLocaleString()} {listTab === 'customers' ? 'customers' : 'prospects'}
            </span>
            <span className="rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">
              {filterVisibility}
            </span>
            {selectedIds.size > 0 && (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                {selectedIds.size} selected
              </span>
            )}
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(
              <div
                role="tablist"
                aria-label="Customer database view"
                className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
              >
                {(['customers', 'prospects'] as const).map((tab) => {
                  const active = viewMode === 'customers' && listTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setViewMode('customers');
                        handleListTabChange(tab);
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue ${
                        active
                          ? 'bg-slate-900 text-white shadow-sm dark:bg-slate-700'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {tab === 'customers' ? <Users className="h-4 w-4" /> : <UserSearch className="h-4 w-4" />}
                      {tab === 'customers' ? 'Customers' : 'Prospects'}
                      <span className={`font-mono tabular-nums ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                        {tabCounts[tab].toLocaleString()}
                      </span>
                    </button>
                  );
                })}
                {canViewApprovals && <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'approvals'}
                  onClick={() => setViewMode('approvals')}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue ${
                    viewMode === 'approvals'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <ClipboardList className="h-4 w-4" />
                  Customer Detail Update Requests
                </button>}
              </div>
            )}
            {canAddCustomer && <button
              type="button"
              onClick={handleCreateNew}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-blue px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              <UserPlus className="h-4 w-4" />
              Add Customer
            </button>}
          </div>
        }
      />
      <HighLevelDeleteModal
        isOpen={showDeleteCustomerModal}
        onClose={() => setShowDeleteCustomerModal(false)}
        onConfirm={handleDeleteCustomer}
        title="Delete Customer"
        message={`${customers.find((customer) => customer.id === selectedCustomerId)?.company || 'This customer'} will be moved to Recycle Bin and can be restored later.`}
        confirmLabel="Delete Customer"
      />
      <div data-testid="customer-database-workspace" className="flex min-h-0 w-full min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <AddContactModal
        isOpen={showAddCustomerModal}
        onClose={() => setShowAddCustomerModal(false)}
        onSubmit={handleSubmitNewCustomer}
        mode="create"
      />

      <AddContactModal
        isOpen={showEditCustomerModal}
        onClose={() => {
          setShowEditCustomerModal(false);
          setEditingCustomer(null);
        }}
        onSubmit={handleSubmitEditCustomer}
        mode="edit"
        initialData={editingCustomer || undefined}
      />

      {/* Left Sidebar */}
      <CustomerListSidebar
        customers={tabCustomers}
        listTab={listTab}
        isLoading={isContactsLoading}
        selectedCustomerId={selectedCustomerId}
        onSelectCustomer={handleSelectCustomer}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        filterStatus={filterStatus}
        onFilterStatusChange={setFilterStatus}
        filterVisibility={filterVisibility}
        onFilterVisibilityChange={setFilterVisibility}
        selectedIds={selectedIds}
        onToggleSelection={handleToggleSelection}
        onToggleAll={handleToggleAll}
        onCreateNew={canAddCustomer ? handleCreateNew : undefined}
      />

      {/* Main Content (Detail Panel) */}
      <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
        {viewMode === 'approvals' && canViewApprovals ? (
          <ApprovalRequestsView
            currentUser={currentUser}
            initialRequestId={initialApprovalRequestId}
          />
        ) : selectedCustomerId ? (
          <CustomerDetailPanel
            contactId={selectedCustomerId}
            initialData={customers.find(c => c.id === selectedCustomerId)}
            initialConversationType={initialConversationType}
            initialActivityRef={initialActivityRef}
            initialDetailTab={selectedCustomerId === initialContactId ? initialDetailTab : undefined}
            onClose={() => setSelectedCustomerId(null)}
            onUpdate={handleUpdateContact}
            onEditContact={canEdit ? handleEditCustomer : undefined}
            onDeleteCustomer={canDelete ? () => setShowDeleteCustomerModal(true) : undefined}
            currentUser={currentUser}
          />
        ) : pendingContactResolution ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3" data-testid="customer-loading">
            <div className="animate-pulse flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-40 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded opacity-60" />
            </div>
            <p className="text-sm">Loading customer record…</p>
          </div>
        ) : (
          <EmptyState
            title="Select a customer"
            description="Choose a customer from the list to view account details, history, financial status, and related activity."
            icon={<Users className="h-8 w-8 text-slate-300 dark:text-slate-600" />}
          />
        )}

        {/* Floating Bulk Action Bar (Overlay) — only in customers view */}
        {viewMode === 'customers' && selectedIds.size > 0 && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-slate-900 text-white px-6 py-3 rounded-xl shadow-2xl flex items-center gap-6 z-50 animate-in slide-in-from-bottom-4">
            <div className="flex items-center gap-2 border-r border-slate-700 pr-4">
              <CheckSquare className="w-4 h-4 text-brand-blue" />
              <span className="font-bold">{selectedIds.size} Selected</span>
            </div>

            <div className="flex items-center gap-2">
              {isMasterUserAccount(currentUser) && (
                <button onClick={() => setShowAssignAgentModal(true)} className="p-2 hover:bg-slate-800 rounded-lg tooltip" title="Assign Agent">
                  <UserPlus className="w-4 h-4" />
                </button>
              )}
              {canEdit && <button onClick={() => setShowSetPriceGroupModal(true)} className="p-2 hover:bg-slate-800 rounded-lg tooltip" title="Set Price Group">
                <Tag className="w-4 h-4" />
              </button>}
              {canEdit && <button onClick={() => handleBulkHide(true)} className="p-2 hover:bg-slate-800 rounded-lg tooltip" title="Hide Customers">
                <EyeOff className="w-4 h-4" />
              </button>}
            </div>

            <button onClick={() => setSelectedIds(new Set())} className="ml-2 hover:text-slate-300">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Bulk Assign Agent Modal */}
        <BulkAssignAgentModal
          isOpen={showAssignAgentModal}
          onClose={() => setShowAssignAgentModal(false)}
          onAssign={handleBulkAssignAgent}
          selectedCount={selectedIds.size}
        />

        <BulkSetPriceGroupModal
          isOpen={showSetPriceGroupModal}
          onClose={() => setShowSetPriceGroupModal(false)}
          onSubmit={handleBulkSetPriceGroup}
          selectedCount={selectedIds.size}
        />
      </main>
      </div>
    </div>
  );
};

export default CustomerDatabase;
