import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import {
  MessengerConversation,
  facebookName,
  fetchCustomerFacebookProfiles,
  fetchMessengerConversations,
  linkCustomerFacebookProfile,
  unlinkCustomerFacebookProfile,
} from '../services/messengerInboxService';
import { shouldSuppressAuthError } from '../services/localApiAuth';
import { canPerformAction, canViewPage } from '../utils/actionPermissions';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';
import { useToast } from './ToastProvider';

interface CustomerFacebookProfilesProps {
  customerId: string;
}

const errorMessage = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Unable to update the Facebook profile.');

/** Facebook profiles of one customer. The Messenger Inbox shows the customer's name for them. */
const CustomerFacebookProfiles: React.FC<CustomerFacebookProfilesProps> = ({ customerId }) => {
  const { addToast } = useToast();
  const labelId = useId();
  const canView = canViewPage('communication-messenger-inbox');
  const canEdit = canPerformAction('can_edit', 'Customer Data');
  const [profiles, setProfiles] = useState<MessengerConversation[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [people, setPeople] = useState<MessengerConversation[]>([]);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(true);
  const [saving, setSaving] = useState(false);
  const customerIdRef = useRef(customerId);
  customerIdRef.current = customerId;

  useEffect(() => {
    if (!canView) return undefined;
    let cancelled = false;
    setProfiles(null);
    setLoadFailed(false);
    fetchCustomerFacebookProfiles(customerId)
      .then((rows) => {
        if (!cancelled) setProfiles(rows);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [canView, customerId]);

  // Search everyone who messaged the Page, by name or message.
  useEffect(() => {
    if (!canView || !canEdit) return undefined;
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      fetchMessengerConversations(query)
        .then((result) => {
          if (!cancelled) setPeople(result.conversations);
        })
        .catch(() => {
          if (!cancelled) setPeople([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, query ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canView, canEdit, query, profiles]);

  const options = useMemo<SearchableSelectOption[]>(() => {
    const linked = new Set((profiles ?? []).map((profile) => profile.id));
    return people
      .filter((person) => !linked.has(person.id))
      .map((person) => ({
        value: String(person.id),
        label: facebookName(person),
        description: [person.linked_customer_name && `Linked to ${person.linked_customer_name}`, person.last_message_text].filter(Boolean).join(' · '),
        image: person.profile_pic,
        // The server already matched the search, also inside older messages.
        keywords: [query],
      }));
  }, [people, profiles, query]);

  const save = useCallback(
    async (action: () => Promise<MessengerConversation[]>, message: string) => {
      setSaving(true);
      try {
        const rows = await action();
        if (customerIdRef.current === customerId) setProfiles(rows);
        addToast({ type: 'success', message });
      } catch (error) {
        if (!shouldSuppressAuthError(error)) addToast({ type: 'error', message: errorMessage(error) });
      } finally {
        setSaving(false);
      }
    },
    [addToast, customerId],
  );

  if (!canView) return null;

  return (
    <div>
      <span id={labelId} className="text-xs font-bold text-slate-400 uppercase">Facebook Profile</span>
      {loadFailed ? (
        <p role="alert" className="mt-1 text-sm text-rose-700 dark:text-rose-300">Unable to load the Facebook profile.</p>
      ) : (
        <div className="mt-1 space-y-2">
          {profiles?.length === 0 && !canEdit && <span>-</span>}
          {profiles?.map((profile) => (
            <div key={profile.id} className="flex items-center gap-2">
              <MessagesSquare className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium [overflow-wrap:anywhere]">{facebookName(profile)}</p>
                {profile.last_message_text && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{profile.last_message_text}</p>}
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  aria-label={`Remove Facebook profile ${facebookName(profile)}`}
                  onClick={() => void save(() => unlinkCustomerFacebookProfile(customerId, profile.id), 'Facebook profile removed.')}
                  className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          {canEdit && profiles && (
            <SearchableSelect
              value=""
              options={options}
              onChange={(value) => void save(() => linkCustomerFacebookProfile(customerId, Number(value)), 'Facebook profile linked.')}
              onSearch={setQuery}
              loading={searching}
              disabled={saving}
              placeholder={profiles.length ? 'Link another Facebook profile' : 'Link a Facebook profile'}
              searchPlaceholder="Search name or message"
              emptyMessage="No one who messaged the Facebook Page matches."
              ariaLabelledBy={labelId}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default CustomerFacebookProfiles;
