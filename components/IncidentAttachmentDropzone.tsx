import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Film, ImagePlus, Loader2, RotateCcw, X } from 'lucide-react';
import {
  getIncidentAttachmentKind,
  INCIDENT_ATTACHMENT_ACCEPT,
  INCIDENT_ATTACHMENT_MAX_FILES,
  uploadIncidentAttachment,
  validateIncidentAttachmentFile,
} from '../services/incidentAttachmentService';

export interface IncidentAttachmentUpload {
  id: string;
  file: File;
  kind: 'image' | 'video' | 'other';
  previewUrl: string;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  url?: string;
  error?: string;
}

const hasFiles = (dataTransfer: DataTransfer | null): boolean =>
  Boolean(dataTransfer && Array.from(dataTransfer.types || []).includes('Files'));

let uploadSequence = 0;

/**
 * Uploads picture/video evidence as soon as it is added (browse, drop or paste),
 * so the report only needs the saved URLs when it is submitted.
 */
export const useIncidentAttachmentUploads = (contactId: string) => {
  const [items, setItems] = useState<IncidentAttachmentUpload[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const controllersRef = useRef(new Map<string, AbortController>());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patchItem = useCallback((id: string, patch: Partial<IncidentAttachmentUpload>) => {
    setItems((previous) => previous.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const startUpload = useCallback((item: IncidentAttachmentUpload) => {
    const controller = new AbortController();
    controllersRef.current.set(item.id, controller);
    uploadIncidentAttachment(contactId, item.file, {
      signal: controller.signal,
      onProgress: (progress) => patchItem(item.id, { progress }),
    })
      .then(({ url }) => patchItem(item.id, { status: 'done', progress: 1, url }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        patchItem(item.id, {
          status: 'error',
          error: error instanceof Error ? error.message : 'Upload failed. Please try again.',
        });
      })
      .finally(() => controllersRef.current.delete(item.id));
  }, [contactId, patchItem]);

  const addFiles = useCallback((files: File[]) => {
    if (files.length === 0) return;
    const rejected: string[] = [];
    const room = INCIDENT_ATTACHMENT_MAX_FILES - itemsRef.current.length;
    const accepted: IncidentAttachmentUpload[] = [];
    files.forEach((file) => {
      const reason = validateIncidentAttachmentFile(file);
      if (reason) {
        rejected.push(reason);
        return;
      }
      if (accepted.length >= room) {
        rejected.push(`Only ${INCIDENT_ATTACHMENT_MAX_FILES} files can be attached to one report.`);
        return;
      }
      uploadSequence += 1;
      // Pasted screenshots arrive as "image.png"; give each a distinct name.
      const named = file.name && file.name !== 'image.png'
        ? file
        : new File([file], `pasted-${Date.now()}-${uploadSequence}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: file.type });
      const kind = getIncidentAttachmentKind(named.name, named.type);
      accepted.push({
        id: `att-${Date.now()}-${uploadSequence}`,
        file: named,
        kind,
        previewUrl: kind === 'other' ? '' : URL.createObjectURL(named),
        status: 'uploading',
        progress: 0,
      });
    });
    setNotice(rejected.length > 0 ? Array.from(new Set(rejected)).join(' ') : null);
    if (accepted.length === 0) return;
    setItems((previous) => [...previous, ...accepted]);
    accepted.forEach(startUpload);
  }, [startUpload]);

  const removeItem = useCallback((id: string) => {
    controllersRef.current.get(id)?.abort();
    setItems((previous) => {
      const target = previous.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return previous.filter((item) => item.id !== id);
    });
  }, []);

  const retryItem = useCallback((id: string) => {
    const target = itemsRef.current.find((item) => item.id === id);
    if (!target) return;
    const reset = { ...target, status: 'uploading' as const, progress: 0, error: undefined };
    patchItem(id, reset);
    startUpload(reset);
  }, [patchItem, startUpload]);

  const reset = useCallback(() => {
    controllersRef.current.forEach((controller) => controller.abort());
    controllersRef.current.clear();
    itemsRef.current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
    setItems([]);
    setNotice(null);
  }, []);

  // Abort uploads and free previews if the component unmounts mid-upload.
  useEffect(() => () => {
    controllersRef.current.forEach((controller) => controller.abort());
    itemsRef.current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
  }, []);

  return {
    items,
    notice,
    addFiles,
    removeItem,
    retryItem,
    reset,
    uploadedUrls: items.filter((item) => item.status === 'done' && item.url).map((item) => item.url as string),
    isUploading: items.some((item) => item.status === 'uploading'),
    hasFailed: items.some((item) => item.status === 'error'),
  };
};

/** Collects pasted files (screenshots, copied photos/videos) while `active`. */
export const usePasteFiles = (active: boolean, onFiles: (files: File[]) => void) => {
  const handlerRef = useRef(onFiles);
  handlerRef.current = onFiles;

  useEffect(() => {
    if (!active) return undefined;
    const handlePaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length === 0) return; // plain text paste stays untouched
      event.preventDefault();
      handlerRef.current(files);
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [active]);
};

/** Accept dropped files anywhere inside `container` props, and report drag state. */
export const useFileDropTarget = (onFiles: (files: File[]) => void, disabled = false) => {
  const [isDragging, setIsDragging] = useState(false);
  const depthRef = useRef(0);

  const handlers = {
    onDragEnter: (event: React.DragEvent) => {
      if (disabled || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depthRef.current += 1;
      setIsDragging(true);
    },
    onDragOver: (event: React.DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
    },
    onDragLeave: (event: React.DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      depthRef.current = Math.max(0, depthRef.current - 1);
      if (depthRef.current === 0) setIsDragging(false);
    },
    onDrop: (event: React.DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depthRef.current = 0;
      setIsDragging(false);
      if (!disabled) onFiles(Array.from(event.dataTransfer.files || []));
    },
  };

  return { isDragging, handlers };
};

const formatSize = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

interface IncidentAttachmentDropzoneProps {
  items: IncidentAttachmentUpload[];
  notice: string | null;
  isDragging: boolean;
  disabled?: boolean;
  onAddFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  /** Unique file-input id when more than one dropzone can be on screen. */
  inputId?: string;
}

const IncidentAttachmentDropzone: React.FC<IncidentAttachmentDropzoneProps> = ({
  items,
  notice,
  isDragging,
  disabled = false,
  onAddFiles,
  onRemove,
  onRetry,
  inputId = 'incident-attachment-input',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = inputId.replace(/input$/, 'hint');
  const isFull = items.length >= INCIDENT_ATTACHMENT_MAX_FILES;

  return (
    <div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple
        accept={INCIDENT_ATTACHMENT_ACCEPT}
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
        aria-describedby={hintId}
        className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-5 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 ${
          isDragging
            ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-900/20'
            : 'border-gray-300 hover:border-blue-400 hover:bg-gray-50 dark:border-gray-600 dark:hover:border-blue-500 dark:hover:bg-gray-700/40'
        }`}
      >
        <ImagePlus className={`h-6 w-6 ${isDragging ? 'text-blue-600 dark:text-blue-300' : 'text-gray-400'}`} aria-hidden="true" />
        <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
          {isDragging ? 'Drop files to attach' : 'Drag & drop, paste, or click to choose files'}
        </span>
        <span id={hintId} className="text-xs text-gray-500 dark:text-gray-400">
          Pictures or videos from the client, up to 100 MB each ({INCIDENT_ATTACHMENT_MAX_FILES} max)
        </span>
      </button>

      {notice && (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-red-600 dark:text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      {items.length > 0 && (
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2" aria-label="Attached files">
          {items.map((item) => (
            <li
              key={item.id}
              className={`relative min-w-0 overflow-hidden rounded-lg border bg-gray-50 dark:bg-gray-900/40 ${
                item.status === 'error' ? 'border-red-300 dark:border-red-700' : 'border-gray-200 dark:border-gray-700'
              }`}
            >
              <div className="relative aspect-[4/3] bg-gray-100 dark:bg-gray-800">
                {item.kind === 'image' && item.previewUrl ? (
                  <img src={item.previewUrl} alt="" className="h-full w-full object-cover" />
                ) : item.kind === 'video' && item.previewUrl ? (
                  <>
                    <video src={item.previewUrl} muted preload="metadata" className="h-full w-full object-cover" />
                    <Film className="absolute bottom-1.5 left-1.5 h-4 w-4 text-white drop-shadow" aria-hidden="true" />
                  </>
                ) : null}
                {item.status === 'uploading' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                    <Loader2 className="h-5 w-5 animate-spin text-white" aria-hidden="true" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  disabled={disabled}
                  className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
                  aria-label={`Remove ${item.file.name}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="px-2 py-1.5">
                <p className="truncate text-xs font-medium text-gray-700 dark:text-gray-200" title={item.file.name}>
                  {item.file.name}
                </p>
                {item.status === 'error' ? (
                  <div className="mt-0.5 flex items-center justify-between gap-1">
                    <p className="min-w-0 truncate text-[11px] text-red-600 dark:text-red-400" title={item.error}>
                      {item.error || 'Upload failed'}
                    </p>
                    <button
                      type="button"
                      onClick={() => onRetry(item.id)}
                      disabled={disabled}
                      className="shrink-0 rounded p-0.5 text-red-600 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-400 dark:hover:bg-red-900/30"
                      aria-label={`Retry ${item.file.name}`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : item.status === 'uploading' ? (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)} aria-label={`Uploading ${item.file.name}`}>
                    <div className="h-full bg-blue-600 transition-[width]" style={{ width: `${Math.max(4, Math.round(item.progress * 100))}%` }} />
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{formatSize(item.file.size)}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default IncidentAttachmentDropzone;
