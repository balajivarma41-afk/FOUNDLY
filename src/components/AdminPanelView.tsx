import React, { useRef, useState } from 'react';
import { Archive, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuditLogEntry, CaseFile, HandoffDisposition, HandoffRecord } from '../types/foundly.ts';

interface AdminPanelViewProps {
  cases: CaseFile[];
  auditLogs: AuditLogEntry[];
  handoffReviews: HandoffRecord[];
  onRefreshHandoffs: () => Promise<void>;
  onResolveHandoff: (handoffId: string, disposition: HandoffDisposition) => Promise<void>;
  isAdmin: boolean;
  isSignedIn: boolean;
  onSignIn: () => void;
  onReturnHome: () => void;
  onArchiveCase: (caseId: string) => void;
  onOpenCase: (caseId: string) => void;
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  cases,
  auditLogs,
  handoffReviews,
  onRefreshHandoffs,
  onResolveHandoff,
  isAdmin,
  isSignedIn,
  onSignIn,
  onReturnHome,
  onArchiveCase,
  onOpenCase,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');

  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  async function reviewAction(action: () => Promise<void>, focusHeading = false) {
    setReviewBusy(true);
    setReviewError('');
    try {
      await action();
      if (focusHeading) reviewHeading.current?.focus();
    } catch {
      setReviewError('Could not update the review queue. Refresh it before trying again.');
    } finally {
      setReviewBusy(false);
    }
  }

  // Hard defense-in-depth authorization gate: never render audit logs or moderation controls to non-admins
  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 sm:px-6 py-20 text-center space-y-5">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500">
          <Lock className="w-7 h-7" />
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Administrator Access Required
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          The Fraud Shield audit log and moderation console are restricted to verified Foundly administrators.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {!isSignedIn && (
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              Sign In with Admin Google Account
            </button>
          )}
          <button
            type="button"
            onClick={onReturnHome}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
          >
            Return to Home
          </button>
        </div>
      </div>
    );
  }

  const visibleLogs = auditLogs.filter(
    (l) => severityFilter === 'all' || l.severity === severityFilter
  );

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs font-mono text-amber-600 dark:text-amber-400">
            VERIFIED ADMINISTRATOR CONSOLE · FRAUD SHIELD &amp; PRIVACY GUARD
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Moderation &amp; Security Audit Panel
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Archive published reports and review security events.
          </p>
        </div>

      </div>

      <section className="rounded-xl border border-slate-300 p-5 space-y-4 dark:border-slate-700"
        aria-labelledby="staff-review-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="staff-review-heading" tabIndex={-1} ref={reviewHeading} className="font-display text-lg font-semibold">
            Handoffs awaiting staff review
          </h2>
          <button type="button" disabled={reviewBusy} className="rounded border border-slate-400 px-3 py-2"
            onClick={() => void reviewAction(onRefreshHandoffs)}>
            Refresh review queue
          </button>
        </div>
        <p>Confirm physical custody with the participants before resolving a handoff.</p>
        <p role="alert" className={reviewError ? 'text-red-700 dark:text-red-300' : 'sr-only'}>{reviewError}</p>
        {handoffReviews.length === 0 && <p>There are no handoffs awaiting review.</p>}
        {handoffReviews.map((item) => (
          <div key={item.id} className="space-y-2 border-t border-slate-300 pt-3 dark:border-slate-700">
            <p>{item.meetupSuggestion}</p>
            <p>Owner receipt {item.confirmedByOwner ? 'recorded' : 'pending'} · Finder delivery {item.confirmedByFinder ? 'recorded' : 'pending'}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="rounded border border-slate-400 px-3 py-2"
                onClick={() => onOpenCase(item.lostCaseId)}>Open lost report</button>
              <button type="button" className="rounded border border-slate-400 px-3 py-2"
                onClick={() => onOpenCase(item.foundCaseId)}>Open found report</button>
              <button type="button" disabled={reviewBusy} className="rounded border border-slate-400 px-3 py-2"
                onClick={() => void reviewAction(() => onResolveHandoff(item.id, 'return-to-matching'), true)}>
                Return reports to matching
              </button>
              <button type="button" disabled={reviewBusy} className="rounded bg-amber-500 px-3 py-2 text-slate-950"
                onClick={() => void reviewAction(() => onResolveHandoff(item.id, 'mark-completed'), true)}>
                Record completed pickup
              </button>
            </div>
          </div>
        ))}
      </section>

      {/* Fraud Shield Audit Log */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-500" />
              Fraud Shield &amp; Security Audit Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Records staff moderation and recovery security events
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0B1020] p-1">
            {(['all', 'high', 'medium', 'low'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-3 py-1 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                  severityFilter === sev
                    ? 'bg-white dark:bg-[#1D2847] text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {visibleLogs.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No security audit events recorded for this filter yet.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                  <th className="py-2.5 pr-4 font-medium">Event</th>
                  <th className="py-2.5 pr-4 font-medium">Severity</th>
                  <th className="py-2.5 pr-4 font-medium">Actor</th>
                  <th className="py-2.5 font-medium">Audit Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {visibleLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-3 pr-4 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {new Date(entry.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 pr-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {entry.eventType}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`font-mono uppercase font-semibold ${
                          entry.severity === 'high'
                            ? 'text-red-500'
                            : entry.severity === 'medium'
                              ? 'text-amber-500'
                              : 'text-emerald-500'
                        }`}
                      >
                        {entry.severity}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {entry.actorLabel || entry.actorUid}
                    </td>
                    <td className="py-3 text-slate-600 dark:text-slate-400 max-w-xl">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Case Moderation Queue */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            Active Reports Moderation Queue
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Set or clear Privacy Guard flags and archive expired or duplicate case files
          </p>
        </div>

        <div className="overflow-x-auto">
          {cases.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No case files in the database yet.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Case</th>
                  <th className="py-2.5 pr-4 font-medium">Item</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Photos</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {cases.slice(0, 25).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-3 pr-4 font-mono font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                      <button type="button" onClick={() => onOpenCase(c.id)} className="hover:underline cursor-pointer">
                        {c.caseNumber}
                      </button>
                    </td>
                    <td className="py-3 pr-4 text-slate-900 dark:text-white max-w-xs truncate">{c.title}</td>
                    <td className="py-3 pr-4 font-mono capitalize text-slate-600 dark:text-slate-300">
                      {c.status}
                    </td>
                    <td className="py-3 pr-4 font-mono">
                      Private
                    </td>
                    <td className="py-3 text-right whitespace-nowrap space-x-2">

                      {(c.status === 'open' || c.status === 'matched') && (
                        <button
                          type="button"
                          onClick={() => onArchiveCase(c.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-red-500 cursor-pointer"
                        >
                          <Archive className="w-3 h-3" />
                          Expire
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
