import React, { useEffect, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import {
  DailyCallQaFolder,
  DailyCallQaStaffProgress,
  fetchDailyCallQaPlaybook,
  fetchDailyCallQaProgress,
} from '../services/dailyCallQaService';
import { formatDateTime } from '../utils/formatUtils';

const percentOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Owner view: which staff have read the current version of each Q&A answer. */
const DailyCallQaProgressView: React.FC = () => {
  const [folders, setFolders] = useState<DailyCallQaFolder[]>([]);
  const [staff, setStaff] = useState<DailyCallQaStaffProgress[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [expandedUserId, setExpandedUserId] = useState<number | null>(null);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setLoadError('');
    Promise.all([fetchDailyCallQaPlaybook(), fetchDailyCallQaProgress()])
      .then(([loadedFolders, loadedStaff]) => {
        if (!isMounted) return;
        setFolders(loadedFolders);
        setStaff(loadedStaff);
      })
      .catch((error: unknown) => {
        if (isMounted) setLoadError(error instanceof Error ? error.message : 'Unable to load staff progress.');
      })
      .finally(() => { if (isMounted) setIsLoading(false); });
    return () => { isMounted = false; };
  }, [reloadKey]);

  if (isLoading) {
    return <p role="status" className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading staff progress…</p>;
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

  const totalSubjects = folders.reduce((sum, folder) => sum + folder.subjects.length, 0);

  if (totalSubjects === 0) {
    return (
      <p className="m-4 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-600 dark:text-slate-400">
        Add questions in Q&amp;A Training to start tracking staff progress.
      </p>
    );
  }

  if (staff.length === 0) {
    return (
      <p className="m-4 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-600 dark:text-slate-400">
        No active sales staff found.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Staff progress</h3>
        <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>
      <div className="min-w-0 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <tr>
              <th scope="col" className="px-3 py-2">Staff</th>
              <th scope="col" className="px-3 py-2">Overall</th>
              {folders.map((folder) => (
                <th key={folder.id} scope="col" className="px-3 py-2">{folder.name}</th>
              ))}
              <th scope="col" className="px-3 py-2"><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            {staff.map((member) => {
              const readCount = folders.reduce((sum, folder) => sum + folder.subjects.filter((subject) => member.reads[subject.id]).length, 0);
              const percent = percentOf(readCount, totalSubjects);
              const isExpanded = expandedUserId === member.userId;
              const detailId = `qa-progress-detail-${member.userId}`;
              return (
                <React.Fragment key={member.userId}>
                  <tr className="border-t border-slate-200 dark:border-slate-700">
                    <th scope="row" className="px-3 py-2 text-left font-semibold text-slate-900 dark:text-white">{member.name}</th>
                    <td className="px-3 py-2">
                      <div className="flex min-w-[8rem] items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
                          <div className={`h-full rounded-full ${percent === 100 ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${percent}%` }} />
                        </div>
                        <span className="shrink-0 text-xs font-bold text-slate-700 dark:text-slate-200">{readCount}/{totalSubjects}</span>
                      </div>
                    </td>
                    {folders.map((folder) => {
                      const folderRead = folder.subjects.filter((subject) => member.reads[subject.id]).length;
                      const isDone = folder.subjects.length > 0 && folderRead === folder.subjects.length;
                      return (
                        <td key={folder.id} className={`px-3 py-2 text-xs font-semibold ${isDone ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}`}>
                          {folderRead}/{folder.subjects.length}{isDone && <span className="sr-only"> complete</span>}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setExpandedUserId(isExpanded ? null : member.userId)}
                        aria-expanded={isExpanded}
                        aria-controls={detailId}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-300 dark:hover:bg-slate-800"
                      >
                        Details
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${isExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr id={detailId} className="bg-slate-50/70 dark:bg-slate-800/40">
                      <td colSpan={folders.length + 3} className="px-3 py-3">
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                          {folders.filter((folder) => folder.subjects.length > 0).map((folder) => (
                            <div key={folder.id} className="min-w-0">
                              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{folder.name}</p>
                              <ul className="mt-1 flex flex-col gap-1">
                                {folder.subjects.map((subject) => {
                                  const readAt = member.reads[subject.id];
                                  return (
                                    <li key={subject.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 text-xs">
                                      <span className="min-w-0 break-words text-slate-800 dark:text-slate-200">{subject.question}</span>
                                      <span className={`shrink-0 font-semibold ${readAt ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                        {readAt ? `Read ${formatDateTime(readAt)}` : 'Not read'}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default DailyCallQaProgressView;
