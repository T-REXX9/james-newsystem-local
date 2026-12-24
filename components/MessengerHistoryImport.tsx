import React, { useEffect, useRef, useState } from 'react';
import { History } from 'lucide-react';
import { MessengerImport, fetchMessengerImport, runMessengerImportStep } from '../services/messengerInboxService';
import { shouldSuppressAuthError } from '../services/localApiAuth';

/** Facebook allows two conversation requests per second; stay well below it. */
const PAUSE_MS = 1000;

interface MessengerHistoryImportProps {
  disabled: boolean;
  onProgress: () => void;
}

const count = (value: number, one: string, many: string) => `${value.toLocaleString()} ${value === 1 ? one : many}`;

/** Master User only: copies past Page conversations into the inbox, batch by batch. */
const MessengerHistoryImport: React.FC<MessengerHistoryImportProps> = ({ disabled, onProgress }) => {
  const [progress, setProgress] = useState<MessengerImport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finishedNow, setFinishedNow] = useState(false);
  const runningRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetchMessengerImport()
      .then((latest) => {
        if (!cancelled && !runningRef.current) setProgress(latest);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      runningRef.current = false;
    };
  }, []);

  const unfinished = progress !== null && progress.status !== 'done';

  const start = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setError(null);
    setFinishedNow(false);
    try {
      while (runningRef.current) {
        const next = await runMessengerImportStep();
        setProgress(next);
        onProgress();
        if (next.status !== 'running') {
          setFinishedNow(next.status === 'done');
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, PAUSE_MS));
      }
    } catch (failure) {
      if (!shouldSuppressAuthError(failure)) {
        setError(failure instanceof Error && failure.message ? failure.message : 'The import stopped. Try again.');
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  const summary = progress
    ? `${count(progress.conversations_checked, 'conversation', 'conversations')} checked, ${count(progress.people_added, 'person', 'people')} and ${count(progress.messages_added, 'message', 'messages')} added${progress.conversations_skipped ? `, ${progress.conversations_skipped.toLocaleString()} skipped` : ''}.`
    : '';
  const problem = error || (!running && progress?.status === 'stopped' ? progress.error : null);
  const lead = running ? 'Importing. Keep this page open.' : finishedNow ? 'Import finished.' : 'Import not finished.';

  return (
    <>
      <button
        type="button"
        disabled={disabled && !running}
        onClick={() => {
          if (running) runningRef.current = false;
          else void start();
        }}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
      >
        <History className="h-4 w-4" /> {running ? 'Stop import' : unfinished ? 'Continue import' : 'Import past conversations'}
      </button>
      {(running || finishedNow || unfinished || problem) && (
        <div className="order-last w-full text-sm text-slate-600 dark:text-slate-300">
          {(running || finishedNow || unfinished) && <p role="status">{lead} {summary}</p>}
          {problem && <p role="alert" className="text-rose-700 dark:text-rose-300">{problem}</p>}
        </div>
      )}
    </>
  );
};

export default MessengerHistoryImport;
