import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Receipt, Trash2, X } from 'lucide-react';
import { useToast } from '../../ToastProvider';
import {
  PaymentTermRecord,
  createPaymentTerm,
  deletePaymentTerm,
  fetchPaymentTerms,
  updatePaymentTerm,
} from '../../../services/paymentTermLocalApiService';
import { canPerformAction } from '../../../utils/actionPermissions';
import { shouldSuppressAuthError } from '../../../services/localApiAuth';
import { focusSelector, focusWhenReady } from '../../../utils/focusTarget';

const PaymentTermForm: React.FC<{
  initialData?: PaymentTermRecord | null;
  onClose: () => void;
  onSuccess: () => void;
  canSave: boolean;
}> = ({ initialData, onClose, onSuccess, canSave }) => {
  const { addToast } = useToast();
  const [name, setName] = useState(initialData?.name || '');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!canSave || !trimmed) return;

    setLoading(true);
    try {
      if (initialData?.id) {
        await updatePaymentTerm(initialData.id, trimmed);
      } else {
        await createPaymentTerm(trimmed);
      }
      addToast({
        type: 'success',
        title: initialData?.id ? 'Payment term updated' : 'Payment term created',
        description: initialData?.id
          ? 'Payment term has been updated successfully.'
          : 'New payment term has been added successfully.',
        durationMs: 4000,
      });
      onSuccess();
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      console.error('Error saving payment term:', error);
      addToast({
        type: 'error',
        title: initialData?.id ? 'Unable to update payment term' : 'Unable to create payment term',
        description: error instanceof Error ? error.message : 'An unexpected error occurred.',
        durationMs: 6000,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="payment-term-name" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Payment Term</label>
        <input
          id="payment-term-name"
          required
          autoFocus
          type="text"
          maxLength={225}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 block w-full rounded-md border-gray-300 bg-white p-2 text-sm shadow-sm focus:border-blue-500 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700"
          placeholder="e.g. 30days PDC"
        />
      </div>
      <div className="flex justify-end gap-3 pt-4">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading || !canSave}
          className="rounded-md border border-transparent bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50"
        >
          {loading ? 'Saving...' : 'Save'}
        </button>
      </div>
    </form>
  );
};

/** `initialFocusId`: deep link (Staff Activity) to the term to bring into view. */
export default function PaymentTerms({ initialFocusId }: { initialFocusId?: string } = {}) {
  const canAdd = canPerformAction('can_add');
  const canEdit = canPerformAction('can_edit');
  const canDelete = canPerformAction('can_delete');
  const { addToast } = useToast();
  const [data, setData] = useState<PaymentTermRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PaymentTermRecord | null>(null);

  useEffect(() => {
    if (!initialFocusId || loading) return undefined;
    return focusWhenReady(() => document.querySelector(focusSelector(`term-${initialFocusId}`)), 3000);
  }, [initialFocusId, loading]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchPaymentTerms());
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      console.error('Error fetching payment terms:', error);
      addToast({
        type: 'error',
        title: 'Unable to load payment terms',
        description: error instanceof Error ? error.message : 'An unexpected error occurred.',
        durationMs: 6000,
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDelete = async (term: PaymentTermRecord) => {
    if (!canDelete) return;
    if (!confirm(`Delete payment term "${term.name}"? Customers already using it keep their current terms.`)) return;

    try {
      await deletePaymentTerm(term.id);
      addToast({
        type: 'success',
        title: 'Payment term deleted',
        description: 'Payment term has been removed successfully.',
        durationMs: 4000,
      });
      void loadData();
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      console.error('Error deleting payment term:', error);
      addToast({
        type: 'error',
        title: 'Unable to delete payment term',
        description: error instanceof Error ? error.message : 'An unexpected error occurred.',
        durationMs: 6000,
      });
    }
  };

  return (
    <div className="h-full flex flex-col bg-gray-50 dark:bg-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-800">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Payment Terms</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Terms listed here can be selected on customer records.
          </p>
        </div>
        {canAdd && (
          <button
            type="button"
            onClick={() => {
              setEditingItem(null);
              setIsModalOpen(true);
            }}
            className="flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <Plus size={18} />
            Add New
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col overflow-hidden p-6">
        <div className="flex flex-1 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <div className="flex-1 overflow-x-auto overflow-y-auto">
            <table className="w-full">
              <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-900/50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Payment Term
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {loading ? (
                  <tr>
                    <td colSpan={2} className="px-6 py-8 text-center text-gray-500">Loading...</td>
                  </tr>
                ) : data.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="px-6 py-12 text-center text-gray-500">
                      <div className="flex flex-col items-center gap-2">
                        <Receipt size={20} />
                        <span>No payment terms found</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  data.map((term) => (
                    <tr key={term.id} data-focus-id={`term-${term.id}`} className="transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50">
                      <td className="break-words px-6 py-4 text-sm text-gray-900 dark:text-gray-100">{term.name}</td>
                      <td className="px-6 py-4 text-right text-sm font-medium">
                        <div className="flex justify-end gap-2">
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Edit ${term.name}`}
                              onClick={() => {
                                setEditingItem(term);
                                setIsModalOpen(true);
                              }}
                              className="rounded p-1 text-blue-600 transition-colors hover:text-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-400 dark:hover:text-blue-300"
                            >
                              <Edit2 size={16} />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              aria-label={`Delete ${term.name}`}
                              onClick={() => void handleDelete(term)}
                              className="rounded p-1 text-red-600 transition-colors hover:text-red-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-400 dark:hover:text-red-300"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="payment-term-dialog-title" className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-xl dark:bg-gray-800">
            <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50 px-6 py-4 dark:border-gray-700 dark:bg-gray-900/50">
              <h3 id="payment-term-dialog-title" className="text-lg font-semibold text-gray-900 dark:text-white">
                {editingItem ? 'Edit Payment Term' : 'Add New Payment Term'}
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setIsModalOpen(false)}
                className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-6">
              <PaymentTermForm
                initialData={editingItem}
                onClose={() => setIsModalOpen(false)}
                onSuccess={() => {
                  setIsModalOpen(false);
                  void loadData();
                }}
                canSave={editingItem ? canEdit : canAdd}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
