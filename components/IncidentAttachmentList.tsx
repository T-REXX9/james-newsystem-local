import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Film, Loader2, Paperclip, Play, X } from 'lucide-react';
import {
  getIncidentAttachmentKind,
  isIncidentApiAttachment,
  resolveIncidentAttachmentDisplayUrl,
} from '../services/incidentAttachmentService';

/** Loads one saved attachment (with auth for API files) and frees the blob URL on unmount. */
const useAttachmentSource = (url: string, enabled: boolean) => {
  const [state, setState] = useState<{ src: string; error: boolean }>({ src: '', error: false });

  useEffect(() => {
    if (!enabled) return undefined;
    if (!isIncidentApiAttachment(url)) {
      setState({ src: url, error: false });
      return undefined;
    }
    const controller = new AbortController();
    let objectUrl = '';
    resolveIncidentAttachmentDisplayUrl(url, controller.signal)
      .then((resolved) => {
        objectUrl = resolved;
        setState({ src: resolved, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ src: '', error: true });
      });
    return () => {
      controller.abort();
      if (objectUrl.startsWith('blob:')) URL.revokeObjectURL(objectUrl);
    };
  }, [url, enabled]);

  return state;
};

interface ViewerProps {
  url: string;
  kind: 'image' | 'video';
  label: string;
  onClose: () => void;
}

const AttachmentViewer: React.FC<ViewerProps> = ({ url, kind, label, onClose }) => {
  const { src, error } = useAttachmentSource(url, true);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => document.removeEventListener('keydown', handleKey, true);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[12000] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        aria-label="Close preview"
        autoFocus
      >
        <X className="h-5 w-5" />
      </button>
      <div className="flex max-h-full max-w-full items-center justify-center" onClick={(event) => event.stopPropagation()}>
        {error ? (
          <p className="flex items-center gap-2 text-sm text-white"><AlertCircle className="h-4 w-4" /> Unable to load this attachment.</p>
        ) : !src ? (
          <Loader2 className="h-8 w-8 animate-spin text-white" aria-label="Loading attachment" />
        ) : kind === 'video' ? (
          <video src={src} controls autoPlay className="max-h-[85dvh] max-w-full rounded-lg bg-black" />
        ) : (
          <img src={src} alt={label} className="max-h-[85dvh] max-w-full rounded-lg object-contain" />
        )}
      </div>
    </div>,
    document.body
  );
};

const AttachmentTile: React.FC<{ url: string; index: number }> = ({ url, index }) => {
  const kind = getIncidentAttachmentKind(url);
  const label = `${kind === 'video' ? 'Video' : 'Picture'} ${index + 1}`;
  const [open, setOpen] = useState(false);
  // Only pictures load inline; videos are fetched when opened.
  const { src, error } = useAttachmentSource(url, kind === 'image');

  if (kind === 'other') {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-blue hover:underline">
        <Paperclip className="h-3.5 w-3.5" aria-hidden="true" /> Attachment {index + 1}
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative h-20 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 hover:border-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-800"
        aria-label={`Open ${label}`}
        title={label}
      >
        {kind === 'image' ? (
          src ? (
            <img src={src} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-slate-400">
              {error ? <AlertCircle className="h-5 w-5" aria-hidden="true" /> : <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            </span>
          )
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1 bg-slate-800 text-white">
            <Play className="h-6 w-6" aria-hidden="true" />
            <span className="flex items-center gap-1 text-[11px]"><Film className="h-3 w-3" aria-hidden="true" /> Video</span>
          </span>
        )}
      </button>
      {open && <AttachmentViewer url={url} kind={kind} label={label} onClose={() => setOpen(false)} />}
    </>
  );
};

const IncidentAttachmentList: React.FC<{ attachments: string[] }> = ({ attachments }) => (
  <div className="flex flex-wrap gap-2">
    {attachments.map((attachment, index) => (
      <AttachmentTile key={`${attachment}-${index}`} url={attachment} index={index} />
    ))}
  </div>
);

export default IncidentAttachmentList;
