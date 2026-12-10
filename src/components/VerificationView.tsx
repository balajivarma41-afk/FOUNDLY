import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import type { CaseFile, CaseMatch, VerificationQuestion } from '../types/foundly.ts';
import { agentApi, type VerifySubmitResponse } from '../services/agentApi.ts';

interface VerificationViewProps {
  match: CaseMatch;
  lostCase: CaseFile;
  foundCase: CaseFile;
  onBack: () => void;
  onVerificationPassed: (payload: {
    match: CaseMatch;
    score: number;
    suspicion: number;
    qrToken: string;
    pin: string;
  }) => void;
  onFraudEvent: (detail: string, severity: 'medium' | 'high') => void;
}

export const VerificationView: React.FC<VerificationViewProps> = ({
  match,
  lostCase,
  foundCase,
  onBack,
  onVerificationPassed,
  onFraudEvent,
}) => {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [verificationId, setVerificationId] = useState('');
  const [questions, setQuestions] = useState<VerificationQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [currentText, setCurrentText] = useState('');
  const [result, setResult] = useState<VerifySubmitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQuestions = async () => {
    setLoading(true);
    setVerificationId('');
    setQuestions([]);
    setError(null);
    setResult(null);
    setCurrentIdx(0);
    setAnswers([]);
    setCurrentText('');

    try {
      const resp = await agentApi.startVerification({
        matchId: match.id,
        foundCaseId: foundCase.id,
        foundTitle: foundCase.title,
        foundPublicSummary: foundCase.translatedDescriptionEN || foundCase.description,
        lostReportDescription: lostCase.translatedDescriptionEN || lostCase.description,
      });
      setVerificationId(resp.verificationId);
      setQuestions(resp.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start verification interrogation.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQuestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id]);

  const submitAnswerAndAdvance = async (answerVal: string) => {
    const cleaned = answerVal.trim();
    if (!cleaned || submitting) return;

    const updatedAnswers = [...answers, cleaned];

    if (currentIdx + 1 < questions.length) {
      setAnswers(updatedAnswers);
      setCurrentText('');
      setCurrentIdx((i) => i + 1);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const graded = await agentApi.submitVerification({
        verificationId,
        answers: updatedAnswers,
      });
      setResult(graded);
      if (graded.result === 'passed' && graded.handoffCredentials) {
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.65 } });
        onVerificationPassed({
          match,
          score: graded.overallScore,
          suspicion: graded.suspicionScore,
          qrToken: graded.handoffCredentials.qrToken,
          pin: graded.handoffCredentials.pin,
        });
      } else if (graded.result === 'locked' || graded.suspicionScore >= 40) {
        onFraudEvent(
          `Verification ${graded.result} on ${foundCase.caseNumber}: score ${graded.overallScore}/100, suspicion ${graded.suspicionScore}/100.`,
          graded.result === 'locked' ? 'high' : 'medium'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Grading failed. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeQ = questions[currentIdx];
  const progressPct = questions.length
    ? Math.round(((result ? questions.length : currentIdx) / questions.length) * 100)
    : 0;

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8">
      <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <p className="text-xs font-mono text-amber-600 dark:text-amber-400">
              DYNAMIC INTERROGATION · {foundCase.caseNumber}
            </p>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Ownership Verification with Detective Foundly
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
          <Lock className="w-3.5 h-3.5 text-amber-500" />
          Secret Vault
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-5">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5">
          <span>
            {result
              ? 'Interrogation Complete'
              : questions.length
                ? `Question ${currentIdx + 1} of ${questions.length}`
                : 'Preparing private vault questions...'}
          </span>
          <span className="font-mono tabular-nums">{progressPct}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-amber-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {error && (
        <div className="mt-6 rounded-xl border border-red-500/40 bg-red-500/10 p-5 text-sm text-red-700 dark:text-red-300 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Verification Interrupted</p>
            <p className="mt-1 text-xs">{error}</p>
          </div>
        </div>
      )}

      {loading && (
        <div className="mt-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-8 text-center space-y-3">
          <Loader2 className="w-7 h-7 text-amber-500 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Detective Foundly is crafting bespoke verification questions...
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pulling private details from the server-only Secret Vault and adding plausible fraud-shield decoys.
          </p>
        </div>
      )}

      {!loading && !result && activeQ && (
        <div className="mt-6 space-y-4">
          {answers.map((ans, idx) => (
            <div key={idx} className="space-y-2 opacity-70">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 max-w-[85%]">
                <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                  Detective Foundly · Q{idx + 1}
                </p>
                <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">{questions[idx]?.q}</p>
              </div>
              <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 p-3.5 max-w-[80%] ml-auto text-sm text-slate-900 dark:text-amber-100">
                {ans}
              </div>
            </div>
          ))}

          <motion.div
            key={activeQ.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-amber-500/40 bg-white dark:bg-[#11192F] p-6 space-y-4"
          >
            <p className="text-xs font-mono text-amber-600 dark:text-amber-400">
              Detective Foundly · Question {currentIdx + 1} of {questions.length}
            </p>
            <p className="text-base font-semibold text-slate-900 dark:text-white leading-relaxed">
              {activeQ.q}
            </p>

            {activeQ.options && activeQ.options.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {activeQ.options.map((opt, oIdx) => (
                  <button
                    key={oIdx}
                    type="button"
                    disabled={submitting}
                    onClick={() => submitAnswerAndAdvance(opt)}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] hover:border-amber-500 hover:bg-amber-500/10 px-4 py-3 text-sm text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                  >
                    {opt}
                  </button>
                ))}
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitAnswerAndAdvance(currentText);
                }}
                className="space-y-3"
              >
                <textarea
                  rows={3}
                  value={currentText}
                  onChange={(e) => setCurrentText(e.target.value)}
                  placeholder="Describe it naturally in your own words — Detective Foundly evaluates meaning, not exact wording."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submitting || !currentText.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Grading Semantically...
                    </>
                  ) : currentIdx + 1 === questions.length ? (
                    'Submit Answers for Verification'
                  ) : (
                    'Next Question'
                  )}
                </button>
              </form>
            )}
          </motion.div>
        </div>
      )}

      {submitting && (
        <div className="mt-6 rounded-xl ai-shimmer p-5 text-center text-sm font-medium text-amber-700 dark:text-amber-300">
          Detective Foundly is semantically evaluating your responses and checking Fraud Shield signals...
        </div>
      )}

      {result && (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="mt-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-5"
        >
          <div className="flex items-start gap-4">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                result.result === 'passed'
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              {result.result === 'passed' ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : (
                <ShieldAlert className="w-6 h-6" />
              )}
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                {result.result === 'passed'
                  ? 'Ownership Verified — Safe Handoff Cleared'
                  : result.result === 'locked'
                    ? 'Fraud Shield Lockout Active (24 Hours)'
                    : 'Not Quite a Match Yet'}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {result.feedback}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 border-y border-slate-100 dark:border-slate-800 py-4 text-center">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Semantic Match</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {result.overallScore}%
              </p>
              <p className="text-[11px] text-slate-400">Pass &ge; 75%</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Suspicion Score</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {result.suspicionScore}%
              </p>
              <p className="text-[11px] text-slate-400">Safe &lt; 40%</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Attempts Used</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {result.attempts}/{result.maxAttempts}
              </p>
              <p className="text-[11px] text-slate-400">Fraud Shield</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Return to Case File
            </button>
            {result.result === 'failed' && (
              <button
                type="button"
                onClick={loadQuestions}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Try Fresh Questions ({result.maxAttempts - result.attempts} left)
              </button>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
};
