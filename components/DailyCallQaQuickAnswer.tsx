import React, { useMemo, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';
import { DailyCallQaAttachmentList } from './DailyCallQaAttachments';
import type { DailyCallQaAttachment, DailyCallQaFolder } from '../services/dailyCallQaService';

interface DailyCallQaQuickAnswerProps {
  folders: DailyCallQaFolder[];
}

/** Lets staff find the owner's answer to a customer question while on a call. */
const DailyCallQaQuickAnswer: React.FC<DailyCallQaQuickAnswerProps> = ({ folders }) => {
  const [selectedId, setSelectedId] = useState('');

  const { options, subjectsById } = useMemo(() => {
    const nextOptions: SearchableSelectOption[] = [];
    const nextSubjects = new Map<string, { folderName: string; question: string; answer: string; attachments: DailyCallQaAttachment[] }>();
    for (const folder of folders) {
      for (const subject of folder.subjects) {
        const value = String(subject.id);
        nextOptions.push({ value, label: subject.question, keywords: [folder.name, subject.answer] });
        nextSubjects.set(value, { folderName: folder.name, question: subject.question, answer: subject.answer, attachments: subject.attachments ?? [] });
      }
    }
    return { options: nextOptions, subjectsById: nextSubjects };
  }, [folders]);

  if (options.length === 0) return null;
  const selected = subjectsById.get(selectedId) ?? null;

  return (
    <section
      aria-labelledby="customer-detail-qa-title"
      data-testid="customer-detail-qa"
      className="mb-3 rounded-lg border border-violet-200 bg-violet-50/70 px-3 py-2 dark:border-violet-900 dark:bg-violet-950/40"
    >
      <h3 id="customer-detail-qa-title" className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-violet-900 dark:text-violet-100">
        <MessagesSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
        Customer questions
      </h3>
      <SearchableSelect
        className="mt-2"
        value={selectedId}
        options={options}
        onChange={setSelectedId}
        placeholder="What is the customer asking?"
        searchPlaceholder="Search questions or answers"
        emptyMessage="No matching question"
      />
      {selected && (
        <div data-testid="customer-detail-qa-answer" className="mt-2 rounded-md border border-violet-200 bg-white px-3 py-2 dark:border-violet-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">{selected.folderName}</p>
          <p className="mt-0.5 break-words text-sm font-bold text-slate-900 dark:text-white">{selected.question}</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200">{selected.answer}</p>
          {selected.attachments.length > 0 && (
            <div className="mt-2"><DailyCallQaAttachmentList attachments={selected.attachments} /></div>
          )}
        </div>
      )}
    </section>
  );
};

export default DailyCallQaQuickAnswer;
