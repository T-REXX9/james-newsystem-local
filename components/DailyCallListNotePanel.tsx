import React, { useCallback, useEffect, useId, useState } from 'react';
import { MessageSquareText, Pencil } from 'lucide-react';
import {
  DAILY_CALL_LIST_NOTE_MAX_LENGTH,
  DailyCallListNote,
  DailyCallListNoteKey,
  fetchDailyCallListNotes,
  saveDailyCallListNote,
} from '../services/dailyCallListNoteService';
import { formatDateTime } from '../utils/formatUtils';

type NotesByList = Partial<Record<DailyCallListNoteKey, DailyCallListNote>>;

/** Loads the owner's per-list notes once and keeps them in sync after saves. */
export const useDailyCallListNotes = () => {
  const [notes, setNotes] = useState<NotesByList>({});

  useEffect(() => {
    let isMounted = true;
    fetchDailyCallListNotes()
      .then((loaded) => { if (isMounted) setNotes(loaded); })
      .catch(() => { /* Notes are supplementary; the list still works without them. */ });
    return () => { isMounted = false; };
  }, []);

  const saveNote = useCallback(async (listKey: DailyCallListNoteKey, text: string) => {
    const saved = await saveDailyCallListNote(listKey, text);
    setNotes((current) => ({ ...current, [listKey]: saved }));
    return saved;
  }, []);

  return { notes, saveNote };
};

interface DailyCallListNotePanelProps {
  listKey: DailyCallListNoteKey;
  listLabel: string;
  note?: DailyCallListNote;
  canEdit: boolean;
  toneClassName: string;
  onSave: (listKey: DailyCallListNoteKey, text: string) => Promise<unknown>;
}

const DailyCallListNotePanel: React.FC<DailyCallListNotePanelProps> = ({ listKey, listLabel, note, canEdit, toneClassName, onSave }) => {
  const textareaId = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const noteText = note?.note.trim() ?? '';

  useEffect(() => {
    setIsEditing(false);
    setError('');
  }, [listKey]);

  if (!noteText && !canEdit) return null;

  const startEditing = () => {
    setDraft(noteText);
    setError('');
    setIsEditing(true);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      await onSave(listKey, draft.trim());
      setIsEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the note.');
    } finally {
      setIsSaving(false);
    }
  };

  const meta = noteText && note?.updatedAt
    ? `Updated ${formatDateTime(note.updatedAt)}${note.updatedByName ? ` by ${note.updatedByName}` : ''}`
    : '';

  return (
    <section
      aria-label={`Note for ${listLabel}`}
      data-testid={`daily-call-list-note-${listKey}`}
      className={`border-b px-4 py-3 ${toneClassName}`}
    >
      {isEditing ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <label htmlFor={textareaId} className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Note for staff — {listLabel}
          </label>
          <textarea
            id={textareaId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape' && !isSaving) setIsEditing(false); }}
            maxLength={DAILY_CALL_LIST_NOTE_MAX_LENGTH}
            rows={3}
            autoFocus
            disabled={isSaving}
            placeholder="Instructions for staff working this list"
            aria-describedby={error ? `${textareaId}-error` : undefined}
            className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">{draft.length}/{DAILY_CALL_LIST_NOTE_MAX_LENGTH}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isSaving}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? 'Saving…' : 'Save note'}
              </button>
            </div>
          </div>
          {error && <p id={`${textareaId}-error`} role="alert" className="text-xs font-semibold text-red-700">{error}</p>}
        </form>
      ) : (
        <div className="flex items-start gap-3">
          <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {noteText ? (
              <>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Note for staff</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-slate-900">{noteText}</p>
                {meta && <p className="mt-1 text-xs text-slate-500">{meta}</p>}
              </>
            ) : (
              <p className="text-sm text-slate-500">No note for staff on this list yet.</p>
            )}
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={startEditing}
              aria-label={`${noteText ? 'Edit' : 'Add'} note for ${listLabel}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {noteText ? 'Edit note' : 'Add note'}
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export default DailyCallListNotePanel;
