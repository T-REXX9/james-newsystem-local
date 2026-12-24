import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Clock, FileText, MessagesSquare, RefreshCw, Send } from 'lucide-react';
import { UserProfile } from '../types';
import {
  MESSENGER_MAX_TEXT_LENGTH,
  MessengerAttachment,
  MessengerConversation,
  MessengerMessage,
  facebookName,
  fetchMessengerConversations,
  fetchMessengerThread,
  isReplyWindowOpen,
  markMessengerConversationRead,
  sendMessengerReply,
} from '../services/messengerInboxService';
import { shouldSuppressAuthError } from '../services/localApiAuth';
import { canPerformAction } from '../utils/actionPermissions';
import { formatDateTime } from '../utils/formatUtils';
import { isMasterUserAccount } from '../constants';
import MessengerHistoryImport from './MessengerHistoryImport';
import SearchableSelect from './SearchableSelect';
import { useToast } from './ToastProvider';

interface MessengerInboxViewProps {
  currentUser: UserProfile | null;
}

const PAGE_LABEL = 'Messenger Inbox';
const POLL_INTERVAL_MS = 5000;
const HISTORY_KEY = 'messengerInbox';
const FALLBACK_NAME = 'Facebook customer';

const PAGE_SIZE = 300;

/** The linked customer's name, else the name on Facebook. */
const displayName = (conversation: MessengerConversation) => conversation.linked_customer_name || facebookName(conversation);

const newestId = (messages: MessengerMessage[]) => messages.reduce((newest, message) => Math.max(newest, message.id), 0);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'FB';

const timeLabel = (value: string | null): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
  }
  return formatDateTime(date).split(' ')[0];
};

const fullTimeLabel = (value: string | null): string => (value ? formatDateTime(value) : '');

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

interface AvatarProps {
  name: string;
  src: string | null;
  size?: 'sm' | 'md';
}

const Avatar: React.FC<AvatarProps> = ({ name, src, size = 'md' }) => {
  const [failed, setFailed] = useState(false);
  const sizeClass = size === 'sm' ? 'h-9 w-9 text-xs' : 'h-11 w-11 text-sm';
  if (src && !failed) {
    return <img src={src} alt="" onError={() => setFailed(true)} className={`${sizeClass} shrink-0 rounded-full object-cover`} />;
  }
  return (
    <span aria-hidden="true" className={`${sizeClass} grid shrink-0 place-items-center rounded-full bg-blue-100 font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-200`}>
      {initials(name)}
    </span>
  );
};

const AttachmentView: React.FC<{ attachment: MessengerAttachment; outgoing: boolean }> = ({ attachment, outgoing }) => {
  if (attachment.type === 'image' && attachment.url) {
    return (
      <a href={attachment.url} target="_blank" rel="noreferrer" className="block">
        <img src={attachment.url} alt="Photo from Messenger" className="max-h-64 max-w-full rounded-xl object-cover" />
      </a>
    );
  }
  const label = attachment.type === 'video' ? 'Video' : attachment.type === 'audio' ? 'Voice message' : attachment.type === 'unsupported' ? 'Attachment' : 'File';
  const linkClass = outgoing ? 'text-white underline' : 'text-blue-700 underline dark:text-blue-300';
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <FileText className="h-4 w-4 shrink-0" />
      {attachment.url ? (
        <a href={attachment.url} target="_blank" rel="noreferrer" className={linkClass}>Open {label.toLowerCase()}</a>
      ) : (
        <span>{label} (open it in Facebook)</span>
      )}
    </span>
  );
};

const MessageBubble: React.FC<{ message: MessengerMessage }> = ({ message }) => {
  const outgoing = message.direction === 'out';
  const meta = outgoing
    ? `${message.sent_by_name ? `Sent by ${message.sent_by_name}` : 'Sent from Facebook'}, ${fullTimeLabel(message.sent_at)}`
    : fullTimeLabel(message.sent_at);
  return (
    <li className={`flex ${outgoing ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex max-w-[min(80%,36rem)] min-w-0 flex-col ${outgoing ? 'items-end' : 'items-start'}`}>
        <div
          className={`min-w-0 space-y-2 rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
            outgoing
              ? 'rounded-br-md bg-blue-700 text-white'
              : 'rounded-bl-md border border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
          }`}
        >
          {message.text && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>}
          {message.attachments.map((attachment, index) => (
            <AttachmentView key={`${attachment.type}-${index}`} attachment={attachment} outgoing={outgoing} />
          ))}
        </div>
        <p className="mt-1 px-1 text-[11px] text-slate-500 dark:text-slate-400">{meta}</p>
      </div>
    </li>
  );
};

interface ConversationRowProps {
  conversation: MessengerConversation;
  selected: boolean;
  onSelect: (id: number) => void;
}

const ConversationRow: React.FC<ConversationRowProps> = ({ conversation, selected, onSelect }) => {
  const name = displayName(conversation);
  const unread = conversation.unread_count > 0;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(conversation.id)}
        aria-current={selected ? 'true' : undefined}
        className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
          selected ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
        }`}
      >
        <Avatar name={name} src={conversation.profile_pic} />
        <span className="min-w-0">
          <span className={`block truncate text-sm ${unread ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-slate-800 dark:text-slate-100'}`}>
            {name}
          </span>
          {conversation.linked_customer_name && (
            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{facebookName(conversation)} on Facebook</span>
          )}
          <span className={`block truncate text-xs ${unread ? 'font-semibold text-slate-700 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'}`}>
            {conversation.last_message_text || 'No messages yet'}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <span className="whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">{timeLabel(conversation.last_message_at)}</span>
          {unread && (
            <span className="min-w-[1.25rem] rounded-full bg-blue-700 px-1.5 text-center text-[11px] font-bold leading-5 text-white">
              <span className="sr-only">Unread messages: </span>
              {conversation.unread_count > 99 ? '99+' : conversation.unread_count}
            </span>
          )}
        </span>
      </button>
    </li>
  );
};

const readHistoryConversation = (): number | null => {
  const state = window.history.state as Record<string, unknown> | null;
  const entry = state?.[HISTORY_KEY] as { conversationId?: unknown } | undefined;
  return typeof entry?.conversationId === 'number' ? entry.conversationId : null;
};

export const MessengerInboxView: React.FC<MessengerInboxViewProps> = ({ currentUser }) => {
  const { addToast } = useToast();
  const canReply = canPerformAction('can_add', PAGE_LABEL);
  const [conversations, setConversations] = useState<MessengerConversation[]>([]);
  const [connected, setConnected] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(() => readHistoryConversation());
  const [messages, setMessages] = useState<MessengerMessage[]>([]);
  const [threadConversation, setThreadConversation] = useState<MessengerConversation | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const searchRef = useRef('');
  const limitRef = useRef(PAGE_SIZE);
  const selectedIdRef = useRef<number | null>(selectedId);
  const lastMessageIdRef = useRef(0);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadConversations = useCallback(async (showLoading: boolean) => {
    if (showLoading) setListLoading(true);
    const query = searchRef.current;
    const limit = limitRef.current;
    try {
      const result = await fetchMessengerConversations(query, limit);
      // A newer search is running; an older reply must not replace its results.
      if (query !== searchRef.current || limit !== limitRef.current) return;
      setConversations(result.conversations);
      setHasMore(Boolean(result.has_more));
      setConnected(result.connected);
      setListError(null);
    } catch (error) {
      if (query !== searchRef.current || limit !== limitRef.current || shouldSuppressAuthError(error)) return;
      setListError(errorMessage(error, 'Unable to load Messenger conversations.'));
    } finally {
      if (showLoading && query === searchRef.current && limit === limitRef.current) setListLoading(false);
    }
  }, []);

  const refreshList = useCallback(() => void loadConversations(false), [loadConversations]);

  const scrollToEnd = useCallback((force: boolean) => {
    const container = threadScrollRef.current;
    const nearBottom = !container || container.scrollHeight - container.scrollTop - container.clientHeight < 160;
    if (force || nearBottom) {
      requestAnimationFrame(() => {
        const target = threadScrollRef.current;
        if (target) target.scrollTop = target.scrollHeight;
      });
    }
  }, []);

  const loadNewMessages = useCallback(async () => {
    const conversationId = selectedIdRef.current;
    if (!conversationId) return;
    try {
      const thread = await fetchMessengerThread(conversationId, lastMessageIdRef.current);
      if (selectedIdRef.current !== conversationId) return;
      setThreadConversation(thread.conversation);
      if (thread.messages.length === 0) return;
      lastMessageIdRef.current = newestId(thread.messages);
      setMessages((current) => {
        const known = new Set(current.map((message) => message.id));
        // Imported history arrives after newer messages, so keep the order they were sent.
        return [...current, ...thread.messages.filter((message) => !known.has(message.id))].sort(
          (a, b) => (a.sent_at || '').localeCompare(b.sent_at || '') || a.id - b.id,
        );
      });
      scrollToEnd(false);
      if (thread.messages.some((message) => message.direction === 'in')) {
        void markMessengerConversationRead(conversationId).catch(() => undefined);
      }
    } catch {
      // The next poll tries again; a full reload shows the error.
    }
  }, [scrollToEnd]);

  // First load and search (debounced).
  useEffect(() => {
    searchRef.current = search;
    limitRef.current = PAGE_SIZE;
    const timer = window.setTimeout(() => void loadConversations(true), search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [search, loadConversations]);

  // Poll for new conversations and messages while the page is visible.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      void loadConversations(false);
      void loadNewMessages();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadConversations, loadNewMessages]);

  // Load the whole thread when a conversation opens.
  useEffect(() => {
    selectedIdRef.current = selectedId;
    lastMessageIdRef.current = 0;
    setMessages([]);
    setThreadConversation(null);
    setThreadError(null);
    setDraft('');
    if (!selectedId) return;
    let cancelled = false;
    setThreadLoading(true);
    fetchMessengerThread(selectedId)
      .then((thread) => {
        if (cancelled) return;
        setMessages(thread.messages);
        setThreadConversation(thread.conversation);
        lastMessageIdRef.current = newestId(thread.messages);
        scrollToEnd(true);
        if (thread.conversation.unread_count > 0) {
          setConversations((current) => current.map((item) => (item.id === selectedId ? { ...item, unread_count: 0 } : item)));
          void markMessengerConversationRead(selectedId).catch(() => undefined);
        }
      })
      .catch((error) => {
        if (cancelled || shouldSuppressAuthError(error)) return;
        setThreadError(errorMessage(error, 'Unable to load this conversation.'));
      })
      .finally(() => {
        if (!cancelled) setThreadLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, scrollToEnd]);

  // Browser Back closes the open conversation; Forward reopens it.
  useEffect(() => {
    const onPopState = () => setSelectedId(readHistoryConversation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const selectConversation = useCallback((id: number) => {
    if (selectedIdRef.current === id) return;
    const state = (window.history.state as Record<string, unknown> | null) || {};
    const nextState = { ...state, [HISTORY_KEY]: { conversationId: id } };
    if (selectedIdRef.current) {
      window.history.replaceState(nextState, '');
    } else {
      window.history.pushState(nextState, '');
    }
    setSelectedId(id);
  }, []);

  const closeConversation = useCallback(() => {
    if (readHistoryConversation() !== null) {
      window.history.back();
      return;
    }
    setSelectedId(null);
  }, []);

  const selected = useMemo(
    () => conversations.find((item) => item.id === selectedId) || (threadConversation?.id === selectedId ? threadConversation : null),
    [conversations, selectedId, threadConversation],
  );
  const windowOpen = selected ? isReplyWindowOpen(selected, now) : false;
  const trimmedDraft = draft.trim();
  const tooLong = draft.length > MESSENGER_MAX_TEXT_LENGTH;

  const handleSend = async () => {
    if (!selected || !trimmedDraft || tooLong || sending) return;
    setSending(true);
    try {
      await sendMessengerReply(selected.id, trimmedDraft);
      setDraft('');
      await Promise.all([loadNewMessages(), loadConversations(false)]);
      scrollToEnd(true);
      textareaRef.current?.focus();
    } catch (error) {
      if (shouldSuppressAuthError(error)) return;
      addToast({ type: 'error', message: errorMessage(error, 'Unable to send the message.') });
    } finally {
      setSending(false);
    }
  };

  if (!currentUser) return null;

  const replyBlockedReason = !canReply
    ? 'You can read this conversation but do not have permission to reply.'
    : !windowOpen
      ? 'Facebook only allows replies within 24 hours of the customer\'s last message. Wait for the customer to message again.'
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50 p-3 dark:bg-slate-950 md:p-5">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="mr-auto flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            <MessagesSquare className="h-7 w-7 text-blue-700" /> Messenger Inbox
          </h1>
          {isMasterUserAccount(currentUser) && <MessengerHistoryImport disabled={!connected} onProgress={refreshList} />}
          <button
            type="button"
            onClick={() => {
              void loadConversations(true);
              void loadNewMessages();
            }}
            disabled={listLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={listLoading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> Refresh
          </button>
        </header>

        {!connected && (
          <section role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>Facebook is not connected yet. The Master User can set it up on the Facebook Connection page.</p>
          </section>
        )}

        <div className="grid min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 md:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
          <section
            aria-label="Conversations"
            className={`min-h-0 flex-col border-slate-200 dark:border-slate-800 md:flex md:border-r ${selectedId ? 'hidden' : 'flex'}`}
          >
            <div className="border-b border-slate-100 p-3 dark:border-slate-800">
              <SearchableSelect
                value=""
                options={[]}
                onChange={() => undefined}
                inputOnly
                inputValue={search}
                onInputChange={setSearch}
                searchPlaceholder="Search name or message"
                inputAriaLabel="Search conversations"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {listLoading && conversations.length === 0 ? (
                <ul aria-label="Loading conversations" className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[0, 1, 2].map((row) => (
                    <li key={row} className="flex items-center gap-3 px-4 py-3">
                      <span className="h-11 w-11 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
                      <span className="flex-1 space-y-2">
                        <span className="block h-3 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                        <span className="block h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : listError ? (
                <div role="alert" className="space-y-3 p-6 text-center text-sm text-rose-700 dark:text-rose-300">
                  <p>{listError}</p>
                  <button type="button" onClick={() => void loadConversations(true)} className="rounded-lg border border-rose-200 px-3 py-1.5 font-semibold hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40">
                    Try again
                  </button>
                </div>
              ) : conversations.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {search.trim() ? 'No conversations match your search.' : 'No Messenger conversations yet. New messages to the Facebook Page appear here.'}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {conversations.map((conversation) => (
                    <ConversationRow key={conversation.id} conversation={conversation} selected={conversation.id === selectedId} onSelect={selectConversation} />
                  ))}
                  {hasMore && (
                    <li className="p-3">
                      <button
                        type="button"
                        disabled={listLoading}
                        onClick={() => {
                          limitRef.current += PAGE_SIZE;
                          void loadConversations(true);
                        }}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Show older conversations
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </div>
          </section>

          <section aria-label="Conversation" className={`min-h-0 flex-col md:flex ${selectedId ? 'flex' : 'hidden'}`}>
            {!selectedId ? (
              <div className="grid flex-1 place-items-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                <div>
                  <MessagesSquare className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
                  <p className="mt-3">Select a conversation to read and reply.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-3 border-b border-slate-100 px-3 py-3 dark:border-slate-800 md:px-5">
                  <button
                    type="button"
                    onClick={closeConversation}
                    aria-label="Back to conversations"
                    className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  {selected && <Avatar name={displayName(selected)} src={selected.profile_pic} size="sm" />}
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">{selected ? displayName(selected) : FALLBACK_NAME}</h2>
                    {selected?.linked_customer_name && (
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">{facebookName(selected)} on Facebook</p>
                    )}
                    {selected && (
                      <p className={`flex items-center gap-1 text-xs ${windowOpen ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        {windowOpen ? `Reply before ${fullTimeLabel(selected.reply_window_ends_at)}` : 'Reply time has ended'}
                      </p>
                    )}
                  </div>
                </div>

                <div ref={threadScrollRef} className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 px-3 py-4 dark:bg-slate-950/40 md:px-5">
                  {threadLoading && messages.length === 0 ? (
                    <div className="space-y-3" aria-label="Loading messages">
                      <div className="h-10 w-1/2 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
                      <div className="ml-auto h-10 w-2/5 animate-pulse rounded-2xl bg-blue-100 dark:bg-blue-950" />
                    </div>
                  ) : threadError ? (
                    <p role="alert" className="text-center text-sm text-rose-700 dark:text-rose-300">{threadError}</p>
                  ) : (
                    <ol className="space-y-3">
                      {messages.map((message) => (
                        <MessageBubble key={message.id} message={message} />
                      ))}
                    </ol>
                  )}
                </div>

                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleSend();
                  }}
                  className="border-t border-slate-100 p-3 dark:border-slate-800 md:p-4"
                >
                  {replyBlockedReason ? (
                    <p className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">{replyBlockedReason}</p>
                  ) : (
                    <div className="flex items-end gap-2">
                      <div className="min-w-0 flex-1">
                        <label htmlFor="messenger-reply" className="sr-only">Reply to {selected ? displayName(selected) : FALLBACK_NAME}</label>
                        <textarea
                          id="messenger-reply"
                          ref={textareaRef}
                          value={draft}
                          rows={2}
                          disabled={sending}
                          onChange={(event) => setDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              void handleSend();
                            }
                          }}
                          placeholder="Write a reply. Enter sends, Shift+Enter adds a new line."
                          aria-describedby={tooLong ? 'messenger-reply-error' : undefined}
                          aria-invalid={tooLong}
                          className={`block w-full resize-none rounded-xl border bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:ring-2 disabled:opacity-60 dark:bg-slate-950 dark:text-slate-100 ${
                            tooLong ? 'border-rose-400 focus:ring-rose-500/20' : 'border-slate-300 focus:border-blue-500 focus:ring-blue-500/20 dark:border-slate-700'
                          }`}
                        />
                        {tooLong && (
                          <p id="messenger-reply-error" className="mt-1 text-xs font-medium text-rose-600">
                            Messages can be up to {MESSENGER_MAX_TEXT_LENGTH} characters ({draft.length} now).
                          </p>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={!trimmedDraft || tooLong || sending}
                        className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" /> {sending ? 'Sending…' : 'Send'}
                      </button>
                    </div>
                  )}
                </form>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

export default MessengerInboxView;
