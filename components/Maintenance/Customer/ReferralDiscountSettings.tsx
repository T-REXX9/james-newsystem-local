// Case 195: owner controls for the referral discount (name, percent, validity, start/stop).
import React, { useCallback, useEffect, useState } from 'react';
import { Save, UserPlus } from 'lucide-react';
import { useToast } from '../../ToastProvider';
import {
  DEFAULT_REFERRAL_DISCOUNT_SETTINGS,
  ReferralDiscountSettings as Settings,
  getReferralDiscountSettings,
  updateReferralDiscountSettings,
} from '../../../services/referralDiscountService';
import { shouldSuppressAuthError } from '../../../services/localApiAuth';

const inputClass =
  'mt-2 block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white';

const ReferralDiscountSettings: React.FC = () => {
  const { addToast } = useToast();
  const [form, setForm] = useState<Settings>(DEFAULT_REFERRAL_DISCOUNT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setForm(await getReferralDiscountSettings());
      setHasChanges(false);
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({
        type: 'error',
        title: 'Unable to load referral discount settings',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setHasChanges(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      setForm(await updateReferralDiscountSettings({ ...form, name: form.name.trim() }));
      setHasChanges(false);
      addToast({ type: 'success', title: 'Referral discount settings saved' });
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({
        type: 'error',
        title: 'Unable to save referral discount settings',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-gray-50 dark:bg-gray-900" role="status">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-brand-blue"></div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-gray-50 p-6 dark:bg-gray-900">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-emerald-600 p-3 text-white">
              <UserPlus className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Referral Discount</h1>
              <p className="mt-1 max-w-xl text-sm text-slate-500 dark:text-slate-400">
                A customer who refers a new customer gets this discount once, after the new customer's first Order Slip or Invoice.
                It is taken after the VIP discount.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={!hasChanges || saving}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 dark:bg-slate-800/70">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {form.active ? 'Running' : 'Stopped'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {form.active
                  ? 'Staff are reminded when a customer has a referral discount.'
                  : 'No referral discount is offered until you start it again.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.active}
              aria-label="Referral discount running"
              onClick={() => update('active', !form.active)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                form.active ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  form.active ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <label className="block md:col-span-3">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Discount Name</span>
              <input
                type="text"
                maxLength={80}
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                className={inputClass}
              />
              <span className="mt-1 block text-xs text-slate-500">Shown on the Sales Inquiry, Order Slip and Invoice.</span>
            </label>
            <label className="block">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Discount Percent (%)</span>
              <input
                type="number"
                min={0.01}
                max={100}
                step={1}
                value={form.percentage}
                onChange={(event) => update('percentage', Number(event.target.value))}
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Validity (months)</span>
              <input
                type="number"
                min={1}
                max={120}
                step={1}
                value={form.validity_months}
                onChange={(event) => update('validity_months', Number(event.target.value))}
                className={inputClass}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ReferralDiscountSettings;
