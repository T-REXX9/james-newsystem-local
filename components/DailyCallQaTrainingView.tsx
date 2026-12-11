import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, FolderPlus, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import ConfirmModal from './ConfirmModal';
import { DailyCallQaAttachmentList, DailyCallQaAttachmentPicker, useDailyCallQaAttachmentUploads } from './DailyCallQaAttachments';
import {
  DAILY_CALL_QA_LIMITS,
  DailyCallQaAttachment,
  DailyCallQaFolder,
  DailyCallQaMoveDirection,
  DailyCallQaSubject,
  createDailyCallQaFolder,
  createDailyCallQaSubject,
  deleteDailyCallQaFolder,
  deleteDailyCallQaSubject,
  fetchDailyCallQaPlaybook,
  markDailyCallQaSubjectRead,
  moveDailyCallQaFolder,
  moveDailyCallQaSubject,
  renameDailyCallQaFolder,
  updateDailyCallQaSubject,
} from '../services/dailyCallQaService';
import { formatDateTime } from '../utils/formatUtils';
import { focusSelector, focusWhenReady } from '../utils/focusTarget';

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

const secondaryButton = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';
const primaryButton = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50';
const iconButton = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800';
const fieldClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-950 dark:text-white';

interface FolderNameFormProps {
  initialName: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<unknown>;
  onCancel: () => void;
}

const FolderNameForm: React.FC<FolderNameFormProps> = ({ initialName, submitLabel, onSubmit, onCancel }) => {
  const inputId = useId();
  const [name, setName] = useState(initialName);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      await onSubmit(name.trim());
    } catch (saveError) {
      setError(errorMessage(saveError, 'Unable to save the folder.'));
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2 dark:border-blue-900 dark:bg-blue-950/30">
      <label htmlFor={inputId} className="text-xs font-bold text-slate-700 dark:text-slate-200">Folder name</label>
      <input
        id={inputId}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape' && !isSaving) onCancel(); }}
        maxLength={DAILY_CALL_QA_LIMITS.folderName}
        autoFocus
        disabled={isSaving}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={fieldClass}
      />
      {error && <p id={`${inputId}-error`} role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={isSaving} className={secondaryButton}>Cancel</button>
        <button type="submit" disabled={isSaving || !name.trim()} className={primaryButton}>{isSaving ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );
};

type SaveSubject = (question: string, answer: string, attachments: DailyCallQaAttachment[]) => Promise<unknown>;

interface SubjectFormProps {
  initialQuestion: string;
  initialAnswer: string;
  initialAttachments: DailyCallQaAttachment[];
  submitLabel: string;
  onSubmit: SaveSubject;
  onCancel: () => void;
}

const SubjectForm: React.FC<SubjectFormProps> = ({ initialQuestion, initialAnswer, initialAttachments, submitLabel, onSubmit, onCancel }) => {
  const formId = useId();
  const [question, setQuestion] = useState(initialQuestion);
  const [answer, setAnswer] = useState(initialAnswer);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const uploads = useDailyCallQaAttachmentUploads(initialAttachments);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (uploads.isUploading) return;
    if (uploads.hasFailed) {
      setError('Retry or remove the files that failed to upload.');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      await onSubmit(question.trim(), answer.trim(), uploads.attachments);
    } catch (saveError) {
      setError(errorMessage(saveError, 'Unable to save the subject.'));
      setIsSaving(false);
    }
  };

  const cancelOnEscape = (event: React.KeyboardEvent) => { if (event.key === 'Escape' && !isSaving) onCancel(); };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-3 dark:border-blue-900 dark:bg-blue-950/30">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${formId}-question`} className="text-xs font-bold text-slate-700 dark:text-slate-200">Customer question</label>
        <input
          id={`${formId}-question`}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={cancelOnEscape}
          maxLength={DAILY_CALL_QA_LIMITS.question}
          autoFocus
          disabled={isSaving}
          className={fieldClass}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${formId}-answer`} className="text-xs font-bold text-slate-700 dark:text-slate-200">Answer for staff</label>
        <textarea
          id={`${formId}-answer`}
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
          onKeyDown={cancelOnEscape}
          maxLength={DAILY_CALL_QA_LIMITS.answer}
          rows={5}
          disabled={isSaving}
          aria-describedby={`${formId}-count`}
          className={`${fieldClass} resize-y`}
        />
        <span id={`${formId}-count`} className="text-xs text-slate-500 dark:text-slate-400">{answer.length}/{DAILY_CALL_QA_LIMITS.answer}</span>
      </div>
      <DailyCallQaAttachmentPicker
        items={uploads.items}
        notice={uploads.notice}
        disabled={isSaving}
        onAddFiles={uploads.addFiles}
        onRemove={uploads.removeItem}
        onRetry={uploads.retryItem}
      />
      {error && <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={isSaving} className={secondaryButton}>Cancel</button>
        <button type="submit" disabled={isSaving || uploads.isUploading || !question.trim() || !answer.trim()} className={primaryButton}>
          {isSaving ? 'Saving…' : uploads.isUploading ? 'Uploading…' : submitLabel}
        </button>
      </div>
    </form>
  );
};

interface SubjectCardProps {
  subject: DailyCallQaSubject;
  index: number;
  total: number;
  canEdit: boolean;
  isEditing: boolean;
  isBusy: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSave: SaveSubject;
  onMove: (direction: DailyCallQaMoveDirection) => void;
  onDelete: () => void;
  onMarkRead: () => void;
}

const SubjectCard: React.FC<SubjectCardProps> = ({
  subject, index, total, canEdit, isEditing, isBusy, onEdit, onCancelEdit, onSave, onMove, onDelete, onMarkRead,
}) => {
  if (isEditing) {
    return (
      <li>
        <SubjectForm
          initialQuestion={subject.question}
          initialAnswer={subject.answer}
          initialAttachments={subject.attachments}
          submitLabel="Save changes"
          onSubmit={onSave}
          onCancel={onCancelEdit}
        />
      </li>
    );
  }

  const isRead = Boolean(subject.readAt);
  return (
    <li
      data-testid={`qa-subject-${subject.id}`}
      data-focus-id={`subject-${subject.id}`}
      className={`flex min-w-0 flex-col gap-2 rounded-lg border bg-white p-3 dark:bg-slate-900 ${!canEdit && isRead ? 'border-emerald-200 dark:border-emerald-900' : 'border-slate-200 dark:border-slate-700'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="min-w-0 flex-1 break-words text-sm font-bold text-slate-900 dark:text-white">
          <span className="text-slate-500 dark:text-slate-400">{index + 1}. </span>{subject.question}
        </h4>
        {!canEdit && !isRead && subject.version > 1 && (
          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Updated</span>
        )}
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200">{subject.answer}</p>
      <DailyCallQaAttachmentList attachments={subject.attachments} />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {canEdit ? (
          <>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {subject.updatedAt ? `Updated ${formatDateTime(subject.updatedAt)}${subject.updatedByName ? ` by ${subject.updatedByName}` : ''}` : ''}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => onMove('up')} disabled={isBusy || index === 0} aria-label={`Move "${subject.question}" up`} className={iconButton}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => onMove('down')} disabled={isBusy || index === total - 1} aria-label={`Move "${subject.question}" down`} className={iconButton}>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={onEdit} disabled={isBusy} className={secondaryButton}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit
              </button>
              <button type="button" onClick={onDelete} disabled={isBusy} aria-label={`Delete "${subject.question}"`} className={`${iconButton} text-rose-600 dark:text-rose-400`}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </>
        ) : isRead ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Read {formatDateTime(subject.readAt)}
          </span>
        ) : (
          <button type="button" onClick={onMarkRead} disabled={isBusy} className={primaryButton}>
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {isBusy ? 'Saving…' : 'Mark as read'}
          </button>
        )}
      </div>
    </li>
  );
};

type PendingDelete = { kind: 'folder'; id: number; label: string } | { kind: 'subject'; id: number; label: string };

interface DailyCallQaTrainingViewProps {
  /** Master users write the Q&A; everyone else reads it and marks answers as read. */
  canEdit: boolean;
  /** Deep link (Staff Activity): open the folder holding this subject and bring the subject into view. */
  initialSubjectId?: string;
  /** Deep link: open this folder. */
  initialFolderId?: string;
}

const DailyCallQaTrainingView: React.FC<DailyCallQaTrainingViewProps> = ({ canEdit, initialSubjectId, initialFolderId }) => {
  const [folders, setFolders] = useState<DailyCallQaFolder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [folderForm, setFolderForm] = useState<'new' | 'rename' | null>(null);
  const [subjectForm, setSubjectForm] = useState<'new' | number | null>(null);
  const [busyKey, setBusyKey] = useState('');
  const [actionError, setActionError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setLoadError('');
    fetchDailyCallQaPlaybook()
      .then((loaded) => { if (isMounted) setFolders(loaded); })
      .catch((error: unknown) => { if (isMounted) setLoadError(errorMessage(error, 'Unable to load the Q&A.')); })
      .finally(() => { if (isMounted) setIsLoading(false); });
    return () => { isMounted = false; };
  }, [reloadKey]);

  /** Re-reads the playbook after a change, keeping the current screen in place. */
  const refresh = useCallback(async () => {
    setFolders(await fetchDailyCallQaPlaybook());
  }, []);

  const runAction = useCallback(async (key: string, action: () => Promise<unknown>) => {
    setBusyKey(key);
    setActionError('');
    try {
      await action();
    } catch (error) {
      setActionError(errorMessage(error, 'That change could not be saved.'));
    } finally {
      setBusyKey('');
    }
  }, []);

  const selectedFolder = folders.find((folder) => folder.id === selectedFolderId) ?? folders[0] ?? null;

  // Deep link: select the linked folder (or the one holding the linked subject), then flash the target.
  const linkedFolderId = useMemo(() => {
    if (initialSubjectId) {
      return folders.find((folder) => folder.subjects.some((subject) => String(subject.id) === initialSubjectId))?.id ?? null;
    }
    return initialFolderId ? folders.find((folder) => String(folder.id) === initialFolderId)?.id ?? null : null;
  }, [folders, initialFolderId, initialSubjectId]);
  useEffect(() => {
    if (linkedFolderId !== null) setSelectedFolderId(linkedFolderId);
  }, [linkedFolderId]);
  useEffect(() => {
    if (linkedFolderId === null) return undefined;
    const target = initialSubjectId ? `subject-${initialSubjectId}` : `folder-${linkedFolderId}`;
    return focusWhenReady(() => document.querySelector(focusSelector(target)));
  }, [initialSubjectId, linkedFolderId]);
  const selectedFolderIndex = selectedFolder ? folders.indexOf(selectedFolder) : -1;
  const totalSubjects = folders.reduce((sum, folder) => sum + folder.subjects.length, 0);
  const totalRead = folders.reduce((sum, folder) => sum + folder.subjects.filter((subject) => subject.readAt).length, 0);

  const selectFolder = (folderId: number) => {
    setSelectedFolderId(folderId);
    setFolderForm(null);
    setSubjectForm(null);
    setActionError('');
  };

  const replaceSubject = (saved: DailyCallQaSubject) => {
    setFolders((current) => current.map((folder) => (
      folder.id !== saved.folderId ? folder : { ...folder, subjects: folder.subjects.map((subject) => (subject.id === saved.id ? saved : subject)) }
    )));
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      if (pendingDelete.kind === 'folder') {
        await deleteDailyCallQaFolder(pendingDelete.id);
        if (selectedFolderId === pendingDelete.id) setSelectedFolderId(null);
      } else {
        await deleteDailyCallQaSubject(pendingDelete.id);
      }
      await refresh();
    } catch (error) {
      setActionError(errorMessage(error, 'Unable to delete.'));
    }
  };

  if (isLoading) {
    return <p role="status" className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading Q&amp;A…</p>;
  }

  if (loadError) {
    return (
      <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
        <span>{loadError}</span>
        <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs font-bold text-red-800 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:bg-slate-900 dark:text-red-200">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </button>
      </div>
    );
  }

  const readPercent = totalSubjects > 0 ? Math.round((totalRead / totalSubjects) * 100) : 0;

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4">
      {!canEdit && totalSubjects > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-bold text-slate-900 dark:text-white">You have read {totalRead} of {totalSubjects} answers</span>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{readPercent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Q&A answers read"
            aria-valuemin={0}
            aria-valuemax={totalSubjects}
            aria-valuenow={totalRead}
            className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
          >
            <div className="h-full rounded-full bg-emerald-500 transition-[width] motion-reduce:transition-none" style={{ width: `${readPercent}%` }} />
          </div>
        </div>
      )}

      {actionError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{actionError}</p>
      )}

      {folders.length === 0 && folderForm !== 'new' ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-slate-600">
          <p className="text-sm font-bold text-slate-900 dark:text-white">No Q&amp;A yet</p>
          <p className="max-w-[48ch] text-sm text-slate-500 dark:text-slate-400">
            {canEdit
              ? 'Create a folder such as "Pricing", then add the questions customers ask and the answer staff should give.'
              : 'The owner has not added any customer questions yet.'}
          </p>
          {canEdit && (
            <button type="button" onClick={() => setFolderForm('new')} className={primaryButton}>
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
              New folder
            </button>
          )}
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <nav aria-label="Q&A folders" className="flex min-w-0 flex-col gap-2">
            <ul className="flex flex-col gap-1.5">
              {folders.map((folder) => {
                const isSelected = folder.id === selectedFolder?.id;
                const readCount = folder.subjects.filter((subject) => subject.readAt).length;
                const isComplete = !canEdit && folder.subjects.length > 0 && readCount === folder.subjects.length;
                return (
                  <li key={folder.id} data-focus-id={`folder-${folder.id}`} className="rounded-lg">
                    <button
                      type="button"
                      onClick={() => selectFolder(folder.id)}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isSelected ? 'border-blue-600 bg-blue-50 font-bold text-blue-900 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-100' : 'border-slate-200 bg-white font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'}`}
                    >
                      <span className="min-w-0 break-words">{folder.name}</span>
                      <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold ${isComplete ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        {isComplete && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        {canEdit ? `${folder.subjects.length}` : `${readCount}/${folder.subjects.length}`}
                        <span className="sr-only">{canEdit ? ' subjects' : ' read'}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {canEdit && (folderForm === 'new' ? (
              <FolderNameForm
                initialName=""
                submitLabel="Create folder"
                onCancel={() => setFolderForm(null)}
                onSubmit={async (name) => {
                  const created = await createDailyCallQaFolder(name);
                  setFolders((current) => [...current, created]);
                  setSelectedFolderId(created.id);
                  setFolderForm(null);
                }}
              />
            ) : (
              <button type="button" onClick={() => { setFolderForm('new'); setSubjectForm(null); }} className={secondaryButton}>
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                New folder
              </button>
            ))}
          </nav>

          {selectedFolder && (
            <section aria-labelledby="qa-folder-title" className="flex min-w-0 flex-col gap-3">
              {folderForm === 'rename' ? (
                <FolderNameForm
                  initialName={selectedFolder.name}
                  submitLabel="Save name"
                  onCancel={() => setFolderForm(null)}
                  onSubmit={async (name) => {
                    await renameDailyCallQaFolder(selectedFolder.id, name);
                    setFolders((current) => current.map((folder) => (folder.id === selectedFolder.id ? { ...folder, name } : folder)));
                    setFolderForm(null);
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="qa-folder-title" className="min-w-0 break-words text-base font-extrabold text-slate-900 dark:text-white">{selectedFolder.name}</h3>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" disabled={Boolean(busyKey) || selectedFolderIndex === 0} onClick={() => void runAction('folder-move', async () => { await moveDailyCallQaFolder(selectedFolder.id, 'up'); await refresh(); })} aria-label={`Move folder "${selectedFolder.name}" up`} className={iconButton}>
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button type="button" disabled={Boolean(busyKey) || selectedFolderIndex === folders.length - 1} onClick={() => void runAction('folder-move', async () => { await moveDailyCallQaFolder(selectedFolder.id, 'down'); await refresh(); })} aria-label={`Move folder "${selectedFolder.name}" down`} className={iconButton}>
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button type="button" disabled={Boolean(busyKey)} onClick={() => { setFolderForm('rename'); setSubjectForm(null); }} className={secondaryButton}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Rename
                      </button>
                      <button type="button" disabled={Boolean(busyKey)} onClick={() => setPendingDelete({ kind: 'folder', id: selectedFolder.id, label: selectedFolder.name })} aria-label={`Delete folder "${selectedFolder.name}"`} className={`${iconButton} text-rose-600 dark:text-rose-400`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {selectedFolder.subjects.length === 0 && subjectForm !== 'new' && (
                <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-sm text-slate-500 dark:border-slate-600 dark:text-slate-400">
                  No questions in this folder yet.
                </p>
              )}

              <ol className="flex flex-col gap-2">
                {selectedFolder.subjects.map((subject, index) => (
                  <SubjectCard
                    key={subject.id}
                    subject={subject}
                    index={index}
                    total={selectedFolder.subjects.length}
                    canEdit={canEdit}
                    isEditing={subjectForm === subject.id}
                    isBusy={Boolean(busyKey)}
                    onEdit={() => { setSubjectForm(subject.id); setFolderForm(null); }}
                    onCancelEdit={() => setSubjectForm(null)}
                    onSave={async (question, answer, attachments) => {
                      replaceSubject(await updateDailyCallQaSubject(subject.id, question, answer, attachments));
                      setSubjectForm(null);
                    }}
                    onMove={(direction) => void runAction(`subject-${subject.id}`, async () => { await moveDailyCallQaSubject(subject.id, direction); await refresh(); })}
                    onDelete={() => setPendingDelete({ kind: 'subject', id: subject.id, label: subject.question })}
                    onMarkRead={() => void runAction(`read-${subject.id}`, async () => { replaceSubject(await markDailyCallQaSubjectRead(subject.id)); })}
                  />
                ))}
              </ol>

              {canEdit && (subjectForm === 'new' ? (
                <SubjectForm
                  initialQuestion=""
                  initialAnswer=""
                  initialAttachments={[]}
                  submitLabel="Add question"
                  onCancel={() => setSubjectForm(null)}
                  onSubmit={async (question, answer, attachments) => {
                    const created = await createDailyCallQaSubject(selectedFolder.id, question, answer, attachments);
                    setFolders((current) => current.map((folder) => (folder.id === created.folderId ? { ...folder, subjects: [...folder.subjects, created] } : folder)));
                    setSubjectForm(null);
                  }}
                />
              ) : (
                <div>
                  <button type="button" onClick={() => { setSubjectForm('new'); setFolderForm(null); }} className={secondaryButton}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add question
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      <ConfirmModal
        isOpen={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        variant="danger"
        title={pendingDelete?.kind === 'folder' ? 'Delete folder?' : 'Delete question?'}
        message={pendingDelete?.kind === 'folder'
          ? `"${pendingDelete.label}" and every question in it will be removed for all staff.`
          : `"${pendingDelete?.label ?? ''}" will be removed for all staff.`}
        confirmLabel="Delete"
      />
    </div>
  );
};

export default DailyCallQaTrainingView;
