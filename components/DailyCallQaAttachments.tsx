import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ExternalLink, FileText, Film, Image as ImageIcon, Loader2, Paperclip, Play, RotateCcw, X } from 'lucide-react';
import { useFileDropTarget } from './IncidentAttachmentDropzone';
import {
  DAILY_CALL_QA_ATTACHMENT_ACCEPT,
  DAILY_CALL_QA_ATTACHMENT_MAX_FILES,
  DailyCallQaAttachment,
  DailyCallQaAttachmentKind,
  getDailyCallQaAttachmentKind,
  loadDailyCallQaAttachmentBlobUrl,
  uploadDailyCallQaAttachment,
  validateDailyCallQaAttachmentFile,
} from '../services/dailyCallQaService';

const VIEWER_HISTORY_KEY = '__jamesQaAttachmentViewer';

const historyRecord = (state: unknown): Record<string, unknown> => (
  state && typeof state === 'object' ? state as Record<string, unknown> : {}
);

const formatSize = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const kindIcon = (kind: DailyCallQaAttachmentKind) => (
  kind === 'image' ? ImageIcon : kind === 'video' ? Film : kind === 'pdf' ? FileText : Paperclip
);

const kindLabel = (kind: DailyCallQaAttachmentKind) => (
  kind === 'image' ? 'Picture' : kind === 'video' ? 'Video' : kind === 'pdf' ? 'PDF' : 'File'
);

/** Fetches a saved attachment with auth once `enabled`, and frees the blob URL afterwards. */
const useAttachmentBlob = (url: string, enabled: boolean) => {
  const [state, setState] = useState<{ src: string; error: boolean }>({ src: '', error: false });

  useEffect(() => {
    if (!enabled || !url) return undefined;
    const controller = new AbortController();
    let objectUrl = '';
    setState({ src: '', error: false });
    loadDailyCallQaAttachmentBlobUrl(url, controller.signal)
      .then((resolved) => {
        objectUrl = resolved;
        setState({ src: resolved, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ src: '', error: true });
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, enabled]);

  return state;
};

/** True once the element has scrolled near the viewport (always true without IntersectionObserver). */
const useNearViewport = <T extends Element>() => {
  const ref = useRef<T>(null);
  const [isNear, setIsNear] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (isNear || !ref.current) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setIsNear(true);
    }, { rootMargin: '200px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [isNear]);

  return { ref, isNear };
};

interface ViewerProps {
  attachment: DailyCallQaAttachment;
  kind: DailyCallQaAttachmentKind;
  onClosed: () => void;
}

/**
 * Full-screen preview. It owns one history entry, so browser Back, Escape and the
 * close button all close it without closing the page or Q&A dialog underneath.
 */
const AttachmentViewer: React.FC<ViewerProps> = ({ attachment, kind, onClosed }) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const { src, error } = useAttachmentBlob(attachment.url, true);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  const close = useCallback(() => {
    if (historyRecord(window.history.state)[VIEWER_HISTORY_KEY]) {
      window.history.back();
      return;
    }
    onClosedRef.current();
  }, []);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const state = historyRecord(window.history.state);
    if (!state[VIEWER_HISTORY_KEY]) {
      window.history.pushState({ ...state, [VIEWER_HISTORY_KEY]: true }, '', window.location.href);
    }
    const handlePopState = (event: PopStateEvent) => {
      if (!historyRecord(event.state)[VIEWER_HISTORY_KEY]) onClosedRef.current();
    };
    // Capture phase so the Q&A dialog underneath does not also react to Escape/Tab.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      event.stopPropagation();
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button, a[href]'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [close]);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[12000] flex flex-col bg-black/85 p-3 sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 pb-3 text-white">
        <h2 id={titleId} className="min-w-0 break-words text-sm font-semibold">{attachment.name}</h2>
        <div className="flex shrink-0 items-center gap-2">
          {src && (
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              download={kind === 'pdf' ? undefined : attachment.name}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              {kind === 'pdf' ? 'Open in new tab' : 'Download'}
            </a>
          )}
          <button
            type="button"
            onClick={close}
            autoFocus
            aria-label="Close preview"
            className="rounded-full bg-white/10 p-2 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        {error ? (
          <p role="alert" className="flex items-center gap-2 text-sm text-white"><AlertCircle className="h-4 w-4" aria-hidden="true" /> Unable to load this file.</p>
        ) : !src ? (
          <Loader2 className="h-8 w-8 animate-spin text-white motion-reduce:animate-none" aria-label="Loading file" />
        ) : kind === 'video' ? (
          <video src={src} controls autoPlay className="max-h-full max-w-full rounded-lg bg-black" />
        ) : kind === 'pdf' ? (
          <iframe src={src} title={attachment.name} className="h-full w-full max-w-5xl rounded-lg bg-white" />
        ) : (
          <img src={src} alt={attachment.name} className="max-h-full max-w-full rounded-lg object-contain" />
        )}
      </div>
    </div>,
    document.body,
  );
};

const AttachmentTile: React.FC<{ attachment: DailyCallQaAttachment }> = ({ attachment }) => {
  const kind = getDailyCallQaAttachmentKind(attachment.name || attachment.filename, attachment.mime);
  const [isOpen, setIsOpen] = useState(false);
  const { ref, isNear } = useNearViewport<HTMLButtonElement>();
  // Only pictures load a thumbnail; videos and PDFs load when opened.
  const thumb = useAttachmentBlob(attachment.url, kind === 'image' && isNear);
  const Icon = kindIcon(kind);

  return (
    <li className="min-w-0">
      <button
        ref={ref}
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`Open ${kindLabel(kind).toLowerCase()} ${attachment.name}`}
        className="flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-left hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900"
      >
        <span className={`relative flex aspect-[4/3] w-full items-center justify-center ${kind === 'video' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300'}`}>
          {kind === 'image' && thumb.src ? (
            <img src={thumb.src} alt="" className="h-full w-full object-cover" />
          ) : kind === 'image' && !thumb.error ? (
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : kind === 'image' ? (
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          ) : kind === 'video' ? (
            <Play className="h-7 w-7" aria-hidden="true" />
          ) : (
            <Icon className="h-7 w-7" aria-hidden="true" />
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1 px-2 py-1.5">
          <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          <span className="min-w-0 truncate text-xs font-semibold text-slate-700 dark:text-slate-200" title={attachment.name}>{attachment.name}</span>
        </span>
      </button>
      {isOpen && <AttachmentViewer attachment={attachment} kind={kind} onClosed={() => setIsOpen(false)} />}
    </li>
  );
};

/** Saved pictures, videos and PDFs on a Q&A answer; each opens in a preview. */
export const DailyCallQaAttachmentList: React.FC<{ attachments: DailyCallQaAttachment[] }> = ({ attachments }) => {
  if (attachments.length === 0) return null;
  return (
    <ul aria-label="Attachments" className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
      {attachments.map((attachment) => <AttachmentTile key={attachment.filename} attachment={attachment} />)}
    </ul>
  );
};

export interface DailyCallQaAttachmentItem {
  id: string;
  name: string;
  kind: DailyCallQaAttachmentKind;
  bytes: number;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  file?: File;
  attachment?: DailyCallQaAttachment;
  error?: string;
}

let uploadSequence = 0;

const savedItem = (attachment: DailyCallQaAttachment): DailyCallQaAttachmentItem => ({
  id: `saved-${attachment.filename}`,
  name: attachment.name,
  kind: getDailyCallQaAttachmentKind(attachment.name || attachment.filename, attachment.mime),
  bytes: attachment.bytes,
  status: 'done',
  progress: 1,
  attachment,
});

/** Keeps the form's attachments: the saved ones plus new files, uploaded as soon as they are added. */
export const useDailyCallQaAttachmentUploads = (initial: DailyCallQaAttachment[]) => {
  const [items, setItems] = useState<DailyCallQaAttachmentItem[]>(() => initial.map(savedItem));
  const [notice, setNotice] = useState('');
  const controllersRef = useRef(new Map<string, AbortController>());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patchItem = useCallback((id: string, patch: Partial<DailyCallQaAttachmentItem>) => {
    setItems((previous) => previous.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const startUpload = useCallback((id: string, file: File) => {
    const controller = new AbortController();
    controllersRef.current.set(id, controller);
    uploadDailyCallQaAttachment(file, { signal: controller.signal, onProgress: (progress) => patchItem(id, { progress }) })
      .then((attachment) => patchItem(id, { status: 'done', progress: 1, attachment, bytes: attachment.bytes || file.size }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        patchItem(id, { status: 'error', error: error instanceof Error ? error.message : 'Upload failed. Please try again.' });
      })
      .finally(() => controllersRef.current.delete(id));
  }, [patchItem]);

  const addFiles = useCallback((files: File[]) => {
    if (files.length === 0) return;
    const rejected: string[] = [];
    const room = DAILY_CALL_QA_ATTACHMENT_MAX_FILES - itemsRef.current.length;
    const accepted: DailyCallQaAttachmentItem[] = [];
    files.forEach((file) => {
      const reason = validateDailyCallQaAttachmentFile(file);
      if (reason) {
        rejected.push(reason);
        return;
      }
      if (accepted.length >= room) {
        rejected.push(`Only ${DAILY_CALL_QA_ATTACHMENT_MAX_FILES} files can be attached to one question.`);
        return;
      }
      uploadSequence += 1;
      accepted.push({
        id: `new-${Date.now()}-${uploadSequence}`,
        name: file.name,
        kind: getDailyCallQaAttachmentKind(file.name, file.type),
        bytes: file.size,
        status: 'uploading',
        progress: 0,
        file,
      });
    });
    setNotice(Array.from(new Set(rejected)).join(' '));
    if (accepted.length === 0) return;
    setItems((previous) => [...previous, ...accepted]);
    accepted.forEach((item) => startUpload(item.id, item.file as File));
  }, [startUpload]);

  const removeItem = useCallback((id: string) => {
    controllersRef.current.get(id)?.abort();
    setItems((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const retryItem = useCallback((id: string) => {
    const target = itemsRef.current.find((item) => item.id === id);
    if (!target?.file) return;
    patchItem(id, { status: 'uploading', progress: 0, error: undefined });
    startUpload(id, target.file);
  }, [patchItem, startUpload]);

  useEffect(() => () => {
    controllersRef.current.forEach((controller) => controller.abort());
  }, []);

  return {
    items,
    notice,
    addFiles,
    removeItem,
    retryItem,
    attachments: items.flatMap((item) => (item.status === 'done' && item.attachment ? [item.attachment] : [])),
    isUploading: items.some((item) => item.status === 'uploading'),
    hasFailed: items.some((item) => item.status === 'error'),
  };
};

interface PickerProps {
  items: DailyCallQaAttachmentItem[];
  notice: string;
  disabled?: boolean;
  onAddFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
}

/** Owner form control: choose or drop pictures, videos and PDFs to show with the answer. */
export const DailyCallQaAttachmentPicker: React.FC<PickerProps> = ({ items, notice, disabled = false, onAddFiles, onRemove, onRetry }) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const isFull = items.length >= DAILY_CALL_QA_ATTACHMENT_MAX_FILES;
  const { isDragging, handlers } = useFileDropTarget(onAddFiles, disabled || isFull);

  return (
    <div {...handlers} className="flex flex-col gap-1.5">
      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Attachments</span>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple
        accept={DAILY_CALL_QA_ATTACHMENT_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled || isFull}
        onChange={(event) => {
          onAddFiles(Array.from(event.target.files || []));
          event.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || isFull}
        aria-describedby={`${inputId}-hint`}
        className={`flex w-full flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed px-3 py-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 ${
          isDragging
            ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-900/20'
            : 'border-slate-300 bg-white hover:border-blue-400 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-950 dark:hover:border-blue-500 dark:hover:bg-slate-900'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
          <Paperclip className="h-4 w-4" aria-hidden="true" />
          {isDragging ? 'Drop files to attach' : 'Attach picture, video or PDF'}
        </span>
        <span id={`${inputId}-hint`} className="text-xs text-slate-500 dark:text-slate-400">
          Drag & drop or click. Up to 100 MB each, {DAILY_CALL_QA_ATTACHMENT_MAX_FILES} files max.
        </span>
      </button>

      {notice && (
        <p role="alert" className="flex items-start gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      {items.length > 0 && (
        <ul aria-label="Attached files" className="flex flex-col gap-1.5">
          {items.map((item) => {
            const Icon = kindIcon(item.kind);
            return (
              <li
                key={item.id}
                className={`flex min-w-0 items-center gap-2 rounded-lg border bg-white px-2.5 py-1.5 dark:bg-slate-900 ${item.status === 'error' ? 'border-red-300 dark:border-red-800' : 'border-slate-200 dark:border-slate-700'}`}
              >
                <Icon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100" title={item.name}>{item.name}</p>
                  {item.status === 'uploading' ? (
                    <div
                      role="progressbar"
                      aria-label={`Uploading ${item.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(item.progress * 100)}
                      className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                    >
                      <div className="h-full bg-blue-600 transition-[width] motion-reduce:transition-none" style={{ width: `${Math.max(4, Math.round(item.progress * 100))}%` }} />
                    </div>
                  ) : item.status === 'error' ? (
                    <p className="break-words text-[11px] text-red-700 dark:text-red-300">{item.error || 'Upload failed'}</p>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{kindLabel(item.kind)} · {formatSize(item.bytes)}</p>
                  )}
                </div>
                {item.status === 'error' && item.file && (
                  <button
                    type="button"
                    onClick={() => onRetry(item.id)}
                    disabled={disabled}
                    aria-label={`Retry ${item.name}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-red-700 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  disabled={disabled}
                  aria-label={`Remove ${item.name}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
