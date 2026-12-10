import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessagesSquare, RefreshCw, X } from 'lucide-react';
import SearchableSelect from './SearchableSelect';
import { DailyCallQaAttachmentList } from './DailyCallQaAttachments';
import { DailyCallQaFolder, fetchDailyCallQaPlaybook } from '../services/dailyCallQaService';

const QA_MODAL_HISTORY_KEY = '__jamesQaModal';
const focusableSelector = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

const historyRecord = (state: unknown): Record<string, unknown> => (
  state && typeof state === 'object' ? state as Record<string, unknown> : {}
);

/** Top-bar button that opens every owner Q&A answer, searchable, from any page. */
const DailyCallQaLauncher: React.FC = () => {
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [folders, setFolders] = useState<DailyCallQaFolder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const open = () => {
    if (isOpen) return;
    const state = historyRecord(window.history.state);
    window.history.pushState({ ...state, [QA_MODAL_HISTORY_KEY]: true }, '', window.location.href);
    setQuery('');
    setIsOpen(true);
  };

  /** Consumes only the history entry this modal pushed; popstate then closes it. */
  const close = useCallback(() => {
    if (historyRecord(window.history.state)[QA_MODAL_HISTORY_KEY]) {
      window.history.back();
      return;
    }
    setIsOpen(false);
  }, []);

  useEffect(() => {
    const syncWithHistory = (event: PopStateEvent) => {
      setIsOpen(Boolean(historyRecord(event.state)[QA_MODAL_HISTORY_KEY]));
    };
    window.addEventListener('popstate', syncWithHistory);
    return () => window.removeEventListener('popstate', syncWithHistory);
  }, []);

  // Reload on each open so staff always see the owner's latest answers.
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    setIsLoading(true);
    setLoadError('');
    fetchDailyCallQaPlaybook()
      .then((loaded) => { if (isMounted) setFolders(loaded); })
      .catch((error: unknown) => { if (isMounted) setLoadError(error instanceof Error ? error.message : 'Unable to load the Q&A.'); })
      .finally(() => { if (isMounted) setIsLoading(false); });
    return () => { isMounted = false; };
  }, [isOpen, reloadKey]);

  useEffect(() => {
    if (!isOpen) return;
    const trigger = triggerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab' || !modalRef.current) return;
      const focusable = modalRef.current.querySelectorAll<HTMLElement>(focusableSelector);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      trigger?.focus();
    };
  }, [isOpen, close]);

  // Focus search once answers are loaded (the field is disabled until then).
  useEffect(() => {
    if (!isOpen || isLoading) return;
    const frame = window.requestAnimationFrame(() => {
      const input = modalRef.current?.querySelector<HTMLInputElement>('input:not(:disabled)');
      (input ?? modalRef.current?.querySelector<HTMLElement>('button'))?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, isLoading]);

  const trimmedQuery = query.trim().toLowerCase();
  const visibleFolders = useMemo(() => {
    const withSubjects = folders.filter((folder) => folder.subjects.length > 0);
    if (!trimmedQuery) return withSubjects;
    return withSubjects
      .map((folder) => {
        if (folder.name.toLowerCase().includes(trimmedQuery)) return folder;
        const subjects = folder.subjects.filter((subject) => (
          subject.question.toLowerCase().includes(trimmedQuery) || subject.answer.toLowerCase().includes(trimmedQuery)
        ));
        return { ...folder, subjects };
      })
      .filter((folder) => folder.subjects.length > 0);
  }, [folders, trimmedQuery]);
  const hasAnySubjects = folders.some((folder) => folder.subjects.length > 0);

  const modal = isOpen ? createPortal(
    <div
      data-testid="qa-launcher-backdrop"
      className="fixed inset-0 z-[2100] flex items-center justify-center bg-slate-900/60 p-2 backdrop-blur-sm sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <MessagesSquare className="h-5 w-5 shrink-0 text-violet-600" aria-hidden="true" />
              Customer Q&amp;A
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">What to say when a customer asks.</p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close customer Q&A"
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-5">
          <SearchableSelect
            inputOnly
            value=""
            options={[]}
            onChange={() => {}}
            inputValue={query}
            onInputChange={setQuery}
            searchPlaceholder="Search questions or answers"
            inputAriaLabel="Search customer Q&A"
            disabled={isLoading || Boolean(loadError) || !hasAnySubjects}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5" aria-live="polite">
          {isLoading ? (
            <p role="status" className="py-6 text-sm text-slate-500 dark:text-slate-400">Loading Q&amp;A…</p>
          ) : loadError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <span>{loadError}</span>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs font-bold text-red-800 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:bg-slate-900 dark:text-red-200">
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
            </div>
          ) : !hasAnySubjects ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">The owner has not added any customer questions yet.</p>
          ) : visibleFolders.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No question matches “{query.trim()}”.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {visibleFolders.map((folder) => (
                <section key={folder.id} aria-label={folder.name} className="min-w-0">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300">{folder.name}</h3>
                  <ul className="flex flex-col gap-2">
                    {folder.subjects.map((subject) => (
                      <li key={subject.id} data-testid={`qa-launcher-subject-${subject.id}`} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50">
                        <p className="break-words text-sm font-bold text-slate-900 dark:text-white">{subject.question}</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200">{subject.answer}</p>
                        {subject.attachments.length > 0 && (
                          <div className="mt-2"><DailyCallQaAttachmentList attachments={subject.attachments} /></div>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title="Customer Q&A"
        aria-label="Customer Q&A"
        className={`relative rounded-full p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${isOpen ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
      >
        <MessagesSquare className="h-5 w-5" aria-hidden="true" />
      </button>
      {modal}
    </>
  );
};

export default DailyCallQaLauncher;
