import React, { useState } from 'react';
import { ArrowUpRight, MapPin, Plus, Radar } from 'lucide-react';
import type { CaseFile, CaseMatch, CaseStatus } from '../types/foundly.ts';
import { ItemVisual } from './ItemVisual.tsx';

interface MyCasesKanbanProps {
  cases: CaseFile[];
  matches: CaseMatch[];
  currentUserUid: string;
  onOpenCase: (caseId: string) => void;
  onNewReport: (type: 'lost' | 'found') => void;
}

const COLUMNS: { status: CaseStatus; label: string; tone: string }[] = [
  { status: 'open', label: 'Open / Stakeout', tone: 'text-sky-500' },
  { status: 'matched', label: 'Matched', tone: 'text-amber-500' },
  { status: 'verifying', label: 'Verifying', tone: 'text-violet-400' },
  { status: 'handoff', label: 'Safe Handoff', tone: 'text-emerald-500' },
  { status: 'closed', label: 'Closed', tone: 'text-slate-400' },
];

export const MyCasesKanban: React.FC<MyCasesKanbanProps> = ({
  cases,
  matches,
  currentUserUid,
  onOpenCase,
  onNewReport,
}) => {
  const [scope, setScope] = useState<'all' | 'mine' | 'lost' | 'found'>('all');

  const filtered = cases.filter((c) => {
    if (scope === 'mine') return c.ownerUid === currentUserUid;
    if (scope === 'lost') return c.type === 'lost';
    if (scope === 'found') return c.type === 'found';
    return true;
  });

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Case Investigation Board
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Track every case file across Detective Foundly&apos;s autonomous recovery pipeline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#121A32] p-1 border border-slate-200 dark:border-slate-800">
            {(
              [
                ['all', 'All Active'],
                ['mine', 'My Reports'],
                ['lost', 'Lost'],
                ['found', 'Found'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setScope(key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  scope === key
                    ? 'bg-white dark:bg-[#1D2847] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNewReport('lost')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Case
          </button>
        </div>
      </div>

      {/* Kanban Columns */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
        {COLUMNS.map((col) => {
          const colCases = filtered.filter((c) => c.status === col.status);
          return (
            <div
              key={col.status}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1529] p-3.5 min-h-[320px]"
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800/80">
                <h2 className={`text-xs font-semibold tracking-wide ${col.tone}`}>{col.label}</h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {colCases.length}
                </span>
              </div>

              <div className="space-y-3">
                {colCases.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-500">
                    No cases in this stage
                  </p>
                ) : (
                  colCases.map((item) => {
                    const matchCount = matches.filter(
                      (m) => m.lostCaseId === item.id || m.foundCaseId === item.id
                    ).length;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onOpenCase(item.id)}
                        className="group w-full text-left rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131C35] hover:border-amber-500/60 transition-colors cursor-pointer"
                      >
                        <ItemVisual item={item} className="h-24 w-full" />
                        <div className="p-3">
                          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            <span>{item.caseNumber}</span>
                            <span
                              className={
                                item.type === 'lost'
                                  ? 'text-orange-500 font-semibold'
                                  : 'text-emerald-500 font-semibold'
                              }
                            >
                              {item.type.toUpperCase()}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 group-hover:text-amber-600 dark:group-hover:text-amber-400">
                            {item.title}
                          </p>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1 truncate max-w-[75%]">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">{item.location.address}</span>
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
                          </div>
                          {matchCount > 0 && (
                            <p className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono text-amber-600 dark:text-amber-400 flex items-center gap-1">
                              <Radar className="w-3 h-3" />
                              {matchCount} live match{matchCount > 1 ? 'es' : ''}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
