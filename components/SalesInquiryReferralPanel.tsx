import React, { useMemo, useState } from 'react';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';
import type { CustomerReferral, ReferralDiscountSettings } from '../services/referralDiscountService';
import { formatDate as formatDisplayDate } from '../utils/formatUtils';

// Case 195: note the new customers this customer referred, and remind staff
// when a one-time referral discount is available to switch on.

type SalesInquiryReferralPanelProps = {
  settings: ReferralDiscountSettings;
  referrals: CustomerReferral[];
  customerOptions: SearchableSelectOption[];
  selectedReferralId: number | null;
  onSelectReferral: (referralId: number | null) => void;
  onAddReferral: (referredCustomerId: string) => Promise<void>;
  onRemoveReferral: (referralId: number) => Promise<void>;
  toggleDisabled: boolean;
  canNote: boolean;
};

const DOCUMENT_LABEL: Record<string, string> = {
  sales_order: 'SO',
  order_slip: 'Order Slip',
  invoice: 'Invoice',
};

const statusText = (referral: CustomerReferral): string => {
  switch (referral.status) {
    case 'waiting':
      return 'Waiting for first Order Slip / Invoice';
    case 'available':
      return `Available until ${formatDisplayDate(referral.expires_date || '')}`;
    case 'used':
      return `Used on ${DOCUMENT_LABEL[referral.used_document_type || ''] || 'document'} ${referral.used_document_no || ''}`.trim();
    default:
      return `Expired ${formatDisplayDate(referral.expires_date || '')}`;
  }
};

const statusClass: Record<CustomerReferral['status'], string> = {
  waiting: 'bg-[#f2f2f2] text-[#555]',
  available: 'bg-[#e6f4e7] text-[#2e7d32]',
  used: 'bg-[#e8eef4] text-[#29475f]',
  expired: 'bg-[#fbe9e9] text-[#b23b3b]',
};

const SalesInquiryReferralPanel: React.FC<SalesInquiryReferralPanelProps> = ({
  settings,
  referrals,
  customerOptions,
  selectedReferralId,
  onSelectReferral,
  onAddReferral,
  onRemoveReferral,
  toggleDisabled,
  canNote,
}) => {
  const [referredCustomerId, setReferredCustomerId] = useState('');
  const [busy, setBusy] = useState(false);

  const available = useMemo(
    () => referrals
      .filter((referral) => referral.status === 'available')
      .sort((a, b) => String(a.expires_date || '').localeCompare(String(b.expires_date || ''))),
    [referrals]
  );
  const selected = referrals.find((referral) => referral.id === selectedReferralId) || null;
  const offer = selected || available[0] || null;
  const showReminder = selectedReferralId !== null || (settings.active && offer !== null);
  const referredIds = useMemo(() => new Set(referrals.map((referral) => referral.referred_customer_id)), [referrals]);
  const addOptions = useMemo(
    () => customerOptions.filter((option) => !referredIds.has(option.value)),
    [customerOptions, referredIds]
  );

  const handleAdd = async () => {
    if (!referredCustomerId || busy) return;
    setBusy(true);
    try {
      await onAddReferral(referredCustomerId);
      setReferredCustomerId('');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (referralId: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await onRemoveReferral(referralId);
    } finally {
      setBusy(false);
    }
  };

  const isOn = selectedReferralId !== null;

  return (
    <div data-jpeg-export-ignore className="mt-3 flex flex-col gap-2 text-[13px] text-[#29475f]">
      {showReminder && offer && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#cfe3d0] bg-[#f3faf3] px-3 py-2">
          <p className="min-w-0 flex-1 break-words">
            <strong>{settings.name}</strong> {isOn ? 'applied' : 'available'} ({settings.percentage}%): referred{' '}
            <strong>{offer.referred_company || 'customer'}</strong>
            {offer.expires_date ? `, valid until ${formatDisplayDate(offer.expires_date)}` : ''}. One-time use.
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <span id="referral-discount-toggle-label">Use {settings.name}</span>
            <button
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-labelledby="referral-discount-toggle-label"
              disabled={toggleDisabled}
              onClick={() => onSelectReferral(isOn ? null : offer.id)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5d82a2] disabled:cursor-not-allowed disabled:opacity-50 ${isOn ? 'bg-[#4caf50]' : 'bg-[#c9c9c9]'}`}
            >
              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${isOn ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </button>
            <span className="min-w-[28px] font-semibold">{isOn ? 'ON' : 'OFF'}</span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-[4px] border border-[#e3e3e3] bg-[#fafafa] px-3 py-2">
        <span className="shrink-0 font-semibold" id="referred-customers-label">Referred customers:</span>
        {referrals.length === 0 && <span className="text-[#777]">None noted</span>}
        <ul className="flex min-w-0 flex-wrap gap-2" aria-labelledby="referred-customers-label">
          {referrals.map((referral) => (
            <li key={referral.id} className="flex min-w-0 items-center gap-1 rounded-full border border-[#dcdcdc] bg-white py-0.5 pl-3 pr-1">
              <span className="min-w-0 break-words">{referral.referred_company || 'Customer'}</span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${statusClass[referral.status]}`}>{statusText(referral)}</span>
              {canNote && referral.status !== 'used' && (
                <button
                  type="button"
                  onClick={() => void handleRemove(referral.id)}
                  disabled={busy || referral.id === selectedReferralId}
                  aria-label={`Remove referral of ${referral.referred_company || 'customer'}`}
                  title={referral.id === selectedReferralId ? 'Switch the discount off first' : 'Remove'}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#999] hover:bg-[#f2f2f2] hover:text-[#c84848] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5d82a2] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
        {canNote && (
          <div className="ml-auto flex min-w-[260px] flex-1 items-center gap-2 sm:flex-none">
            <div className="min-w-0 flex-1 sm:w-[260px]">
              <SearchableSelect
                value={referredCustomerId}
                options={addOptions}
                onChange={setReferredCustomerId}
                placeholder="Note a referred customer..."
                searchPlaceholder="Search customer..."
                emptyMessage="No customer found"
                disabled={busy}
                inputAriaLabel="Referred customer"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleAdd()}
              disabled={!referredCustomerId || busy}
              className="shrink-0 rounded-[4px] bg-[#5d82a2] px-3 py-[7px] text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Saving...' : 'Add'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default SalesInquiryReferralPanel;
