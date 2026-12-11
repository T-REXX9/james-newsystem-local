import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardList, MessageSquareText, X } from 'lucide-react';
import { DailyCallCustomerRow, UserProfile, VipTierConfig } from '../types';
import DailyCallCustomerDetailExpansion from './DailyCallCustomerDetailExpansion';
import CustomerStarIndicator from './CustomerStarIndicator';
import { getVipStandingSummary } from '../utils/vipStanding';
import { DEFAULT_VIP_TIER_CONFIG } from '../utils/vipTierConfig';
import { getVipTierConfig } from '../services/vipTierSettingsService';
import { DO_NOT_CONTACT_LABEL } from '../utils/dailyCallBlockedCustomer';
import type { DetailTabId } from './DailyCallCustomerDetailExpansion';
import type { DailyCallScript } from '../services/dailyCallScriptService';
import type { DailyCallQaFolder } from '../services/dailyCallQaService';
import DailyCallQaQuickAnswer from './DailyCallQaQuickAnswer';
import { DAILY_CALL_SCRIPT_COLOR_LABELS, DAILY_CALL_SCRIPT_LIST_LABELS, DAILY_CALL_SCRIPT_SWATCHES } from '../utils/dailyCallScriptSlot';

interface DailyCallCustomerDetailModalProps {
  isOpen: boolean;
  customer: DailyCallCustomerRow | null;
  currentUser: UserProfile | null;
  onClose: () => void;
  footerActions?: React.ReactNode;
  initialTab?: DetailTabId;
  initialActivityRef?: string;
  /** Deep link: item to bring into view on the opened tab (e.g. an incident report). */
  initialFocusId?: string;
  viewOnlyDoNotContact?: boolean;
  /** The owner's call script for this customer's list and color, if one is set. */
  callScript?: DailyCallScript | null;
  /** The owner's Q&A answers, searchable while on a call. */
  qaFolders?: DailyCallQaFolder[];
}

const focusableSelector =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
const vipBadgeIconUrl = new URL('../vip-svgrepo-com.svg', import.meta.url).href;

const DailyCallCustomerDetailModal: React.FC<DailyCallCustomerDetailModalProps> = ({
  isOpen,
  customer,
  currentUser,
  onClose,
  footerActions,
  initialTab = 'overview',
  initialActivityRef,
  initialFocusId,
  viewOnlyDoNotContact = false,
  callScript = null,
  qaFolders,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusedElementRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const [vipConfig, setVipConfig] = useState<VipTierConfig>(DEFAULT_VIP_TIER_CONFIG);

  useEffect(() => {
    if (!isOpen) return;
    void getVipTierConfig().then(setVipConfig).catch(() => setVipConfig(DEFAULT_VIP_TIER_CONFIG));
  }, [isOpen]);

  const vipStanding = customer
    ? getVipStandingSummary('', customer.lastMonthOrder, vipConfig)
    : null;

  useEffect(() => {
    if (!isOpen) return;

    previousFocusedElementRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab' || !modalRef.current) return;
      const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(focusableSelector);
      if (focusableElements.length === 0) return;

      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement as HTMLElement | null;

      if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }

      if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocusedElementRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen || !customer) return null;

  return createPortal(
    <div
      data-testid="customer-detail-backdrop"
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/60 p-2 backdrop-blur-sm animate-fadeIn sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[94vh] w-[96vw] max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Customer Detail</p>
              <h2 id={titleId} className="mt-1 flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
                <ClipboardList className="h-4 w-4 text-blue-600" />
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span className="flex min-w-0 items-center gap-1 truncate"><span className="truncate">{customer.shopName}</span><CustomerStarIndicator customerId={customer.id} isStarred={customer.isStarred} /></span>
                  {vipStanding?.badgeVisible && (
                    <img
                      src={vipBadgeIconUrl}
                      alt={`${vipStanding.tierLabel} badge`}
                      className="flex-shrink-0"
                      style={{ width: '19.2px', height: '19.2px' }}
                    />
                  )}
                </span>
              </h2>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800"
              aria-label="Close customer detail modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-2 sm:p-4">
          {viewOnlyDoNotContact && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              {DO_NOT_CONTACT_LABEL} — view only. Contact and sales inquiry actions are disabled.
            </div>
          )}
          {callScript?.script.trim() && (
            <details open data-testid="customer-detail-call-script" className="mb-3 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 dark:border-blue-900 dark:bg-blue-950/40">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded text-xs font-bold uppercase tracking-wide text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-100 [&::-webkit-details-marker]:hidden">
                <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
                Call script
                <span className="inline-flex items-center gap-1.5 font-semibold normal-case tracking-normal text-blue-800 dark:text-blue-200">
                  <span className={`h-3 w-3 shrink-0 rounded ${DAILY_CALL_SCRIPT_SWATCHES[callScript.colorKey]}`} aria-hidden="true" />
                  {DAILY_CALL_SCRIPT_LIST_LABELS[callScript.listKey]}
                  {callScript.colorKey !== 'all' && ` · ${DAILY_CALL_SCRIPT_COLOR_LABELS[callScript.colorKey].label} (${DAILY_CALL_SCRIPT_COLOR_LABELS[callScript.colorKey].note.toLowerCase()})`}
                </span>
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-900 dark:text-slate-100">{callScript.script.trim()}</p>
            </details>
          )}
          {qaFolders && <DailyCallQaQuickAnswer key={customer.id} folders={qaFolders} />}
          <DailyCallCustomerDetailExpansion
            customer={customer}
            currentUser={currentUser}
            initialTab={initialTab}
            initialActivityRef={initialActivityRef}
            initialFocusId={initialFocusId}
            viewOnlyDoNotContact={viewOnlyDoNotContact}
            vipConfig={vipConfig}
          />
        </div>

        <footer className="border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/50 sm:px-6">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {footerActions}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-100 dark:hover:bg-slate-600"
            >
              Close
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
};

export default React.memo(DailyCallCustomerDetailModal);
