import { useEffect, useRef, useState, type FormEvent } from 'react';
import { agentApi, type VerifyStartResponse, type VerifySubmitResponse } from '../services/agentApi.ts';
import type { HandoffRecord } from '../types/foundly.ts';

interface VerificationViewProps {
  matchId: string;
  onBack: () => void;
  onVerificationPassed: (handoff: HandoffRecord) => void;
}

export function VerificationView({ matchId, onBack, onVerificationPassed }: VerificationViewProps) {
  const [session, setSession] = useState<VerifyStartResponse>();
  const [result, setResult] = useState<VerifySubmitResponse>();
  const [answer, setAnswer] = useState('');
  const [request, setRequest] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const answerField = useRef<HTMLTextAreaElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const pendingAnswer = useRef<{ value: string; requestId: string }>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    void agentApi.startVerification(matchId, controller.signal)
      .then((next) => { if (!controller.signal.aborted) setSession(next); })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not begin verification.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [matchId, request]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !answer.trim() || saving || result) return;
    const value = answer.trim();
    const previous = pendingAnswer.current;
    const requestId = previous?.value === value ? previous.requestId : crypto.randomUUID();
    pendingAnswer.current = { value, requestId };
    setSaving(true);
    setError('');
    try {
      const next = await agentApi.submitVerification(session.verificationId, [value], requestId);
      if (next.result === 'passed' && next.handoff) {
        onVerificationPassed(next.handoff);
        return;
      }
      if (next.result === 'passed') throw new Error('The handoff could not be loaded. Please try again.');
      pendingAnswer.current = undefined;
      setResult(next);
      setAnswer('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answer.');
    } finally {
      setSaving(false);
    }
  }

  function reload() {
    setSession(undefined);
    setResult(undefined);
    setAnswer('');
    setError('');
    setLoading(true);
    setRequest((value) => value + 1);
  }

  const question = session?.questions[0];
  useEffect(() => {
    if (question && request > 0) answerField.current?.focus();
  }, [question, request]);
  useEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result]);

  const panel = 'rounded-xl border border-slate-300 bg-white p-6 space-y-4 dark:border-slate-700 dark:bg-[#11192F]';
  const button = 'rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60';

  return (
    <section className="mx-auto max-w-2xl px-4 py-8 space-y-5" aria-labelledby="verification-title">
      <button type="button" className="rounded border border-slate-400 px-3 py-2" onClick={onBack}>Back to cases</button>
      <h1 id="verification-title" className="font-display text-2xl font-bold">Verify ownership</h1>
      <p role="status" className={loading || saving ? undefined : 'sr-only'}>
        {loading ? 'Loading the ownership question…' : saving ? 'Checking your answer…' : ''}
      </p>
      <p role="alert" className={error ? 'text-red-700 dark:text-red-300' : 'sr-only'}>{error}</p>
      {!loading && !session && (
        <button type="button" className={button} onClick={reload}>Try again</button>
      )}
      {question && !result && (
        <form className={panel} onSubmit={(event) => void submit(event)}>
          <p id="ownership-attempts">
            {Math.max(session.maxAttempts - session.attemptsUsed, 0)} attempts remaining
          </p>
          <label className="block font-semibold" htmlFor="ownership-answer">{question.q}</label>
          <textarea id="ownership-answer" ref={answerField} rows={3} maxLength={240}
            aria-describedby="ownership-attempts" autoComplete="off" required
            value={answer} onChange={(event) => setAnswer(event.target.value)}
            className="block w-full rounded-lg border border-slate-400 bg-white p-3 dark:bg-[#0B1020]" />
          <button type="submit" className={button} disabled={!answer.trim() || saving}>
            {saving ? 'Checking…' : 'Check my answer'}
          </button>
        </form>
      )}
      {result && (
        <div className={panel}>
          <h2 ref={resultHeading} tabIndex={-1} className="text-lg font-semibold">{result.feedback}</h2>
          {result.lockedUntil && <p>Try again after {new Date(result.lockedUntil).toLocaleString()}.</p>}
          {result.result === 'failed' && (
            <button type="button" className={button} onClick={reload}>Answer again</button>
          )}
        </div>
      )}
    </section>
  );
}
