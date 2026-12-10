import React, { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Radar,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  AgentLogStep,
  CaseFile,
  CaseMatch,
  ChatMessage,
  GroundedSource,
  HandoffRecord,
  LanguageCode,
} from '../types/foundly.ts';
import { agentApi, type PrivateReportDetails } from '../services/agentApi.ts';
import { t } from '../i18n/translations.ts';
import { ItemVisual } from './ItemVisual.tsx';
import { LeafletMap } from './LeafletMap.tsx';

interface CaseDetailViewProps {
  caseFile: CaseFile;
  currentUid: string;
  lang: LanguageCode;
  allCases: CaseFile[];
  matches: CaseMatch[];
  logs: AgentLogStep[];
  handoff?: HandoffRecord;
  onBack: () => void;
  onRunStakeoutScan: (caseFile: CaseFile) => Promise<void>;
  onStartVerification: (match: CaseMatch) => void;
  onRejectMatch: (matchId: string) => void;
  onOpenHandoff: (handoffId: string) => void;
}

const RadialGauge: React.FC<{ score: number }> = ({ score }) => {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference;

  return (
    <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
      <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          className="text-slate-200 dark:text-slate-800"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="#FFB020"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
        {score}%
      </span>
    </div>
  );
};

export const CaseDetailView: React.FC<CaseDetailViewProps> = ({
  caseFile,
  currentUid,
  lang,
  allCases,
  matches,
  logs,
  handoff,
  onBack,
  onRunStakeoutScan,
  onStartVerification,
  onRejectMatch,
  onOpenHandoff,
}) => {
  const ownReport = currentUid === caseFile.ownerUid;
  const canScan = ownReport && caseFile.publicationVersion === 2 && (caseFile.status === 'open' || caseFile.status === 'matched');
  const [isScanning, setIsScanning] = useState(false);
  const [privateDetails, setPrivateDetails] = useState<PrivateReportDetails>();
  const [privateOpen, setPrivateOpen] = useState(false);
  const [privateError, setPrivateError] = useState('');
  const [photoRequest, setPhotoRequest] = useState<{ index: number }>();
  const photoIndex = photoRequest?.index;
  const [photo, setPhoto] = useState<{ index: number; dataUrl?: string; error?: string }>();

  useEffect(() => {
    if (!privateOpen || !photoRequest) return;
    const { index: photoIndex } = photoRequest;
    const controller = new AbortController();
    void agentApi.readPrivatePhoto(caseFile.id, photoIndex, controller.signal)
      .then(({ imageDataUrl }) => {
        if (!controller.signal.aborted) setPhoto({ index: photoIndex, dataUrl: imageDataUrl });
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhoto({ index: photoIndex, error: 'Could not load this private photo.' });
      });
    return () => controller.abort();
  }, [caseFile.id, photoRequest, privateOpen]);

  async function showPrivateDetails() {
    setPrivateError('');
    setPrivateOpen(true);
    try {
      const { details } = await agentApi.readPrivateReport(caseFile.id);
      setPrivateDetails(details);
    } catch (error) {
      setPrivateError(error instanceof Error ? error.message : 'Could not load your original report.');
    }
  }

  // Ask Detective Foundly multi-turn chatbot state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([
    {
      id: 'init-detective',
      role: 'model',
      text: 'Ask about safe recovery steps. Keep private details and handoff codes out of chat.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Google Search Grounding state
  const [groundingQuery, setGroundingQuery] = useState(
    'Transit lost and found offices near me'
  );
  const [groundingAnswer, setGroundingAnswer] = useState<string | null>(null);
  const [groundingSources, setGroundingSources] = useState<GroundedSource[]>([]);
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingError, setGroundingError] = useState<string | null>(null);

  const relatedMatches = matches.filter(
    (m) => (m.lostCaseId === caseFile.id || m.foundCaseId === caseFile.id) && m.status !== 'rejected'
  );
  const caseLogs = logs
    .filter((l) => l.caseId === caseFile.id)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const handleStakeout = async () => {
    setIsScanning(true);
    try {
      await onRunStakeoutScan(caseFile);
    } finally {
      setIsScanning(false);
    }
  };

  const sendDetectiveChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = chatInput.trim();
    if (!msg || chatLoading) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: msg,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...chatHistory, userMsg];
    setChatHistory(nextHistory);
    setChatInput('');
    setChatLoading(true);
    try {
      const resp = await agentApi.chat({
        mode: 'detective',

        history: chatHistory
          .filter((m) => m.role === 'user' || m.role === 'model')
          .slice(-10)
          .map((m) => ({ role: m.role as 'user' | 'model', text: m.text })),
        message: msg,
      });
      setChatHistory((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: resp.reply,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setChatHistory((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: err instanceof Error ? err.message : 'Unable to reach Detective Foundly right now.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const runSearchGrounding = async () => {
    if (!groundingQuery.trim() || groundingLoading) return;
    setGroundingLoading(true);
    setGroundingError(null);
    try {
      const resp = await agentApi.searchGrounding({
        query: groundingQuery.trim(),
      });
      setGroundingAnswer(resp.answer);
      setGroundingSources(resp.sources || []);
    } catch (err) {
      setGroundingError(err instanceof Error ? err.message : 'Search grounding lookup failed.');
    } finally {
      setGroundingLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {ownReport && caseFile.publicationVersion !== 2 && (
        <p className="rounded-lg border border-slate-400 p-3">This earlier report is visible to you. File a new report to enable matching and verification.</p>
      )}
      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="mt-1 rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
            aria-label="Back to cases"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-amber-600 dark:text-amber-400">{caseFile.caseNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="uppercase">{caseFile.type}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">Status: {caseFile.status}</span>
              <span aria-hidden="true">·</span>
              <span>{caseFile.category}</span>
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
              {caseFile.title}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {handoff && (
            <button
              type="button"
              onClick={() => onOpenHandoff(handoff.id)}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Open Safe Handoff
            </button>
          )}
          {canScan && (
          <button
            type="button"
            disabled={isScanning}
            onClick={handleStakeout}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radar className="w-4 h-4" />}
            {isScanning ? 'Running Deep Match Scan...' : 'Run Stakeout Match Scan'}
          </button>
          )}
        </div>
      </div>

      {/* 3-Column Hero Investigation Layout */}
      {ownReport && caseFile.publicationVersion === 2 && (
        <section className="rounded-xl border border-slate-300 p-4 dark:border-slate-700">
          <button type="button" aria-expanded={privateOpen} aria-controls="original-report-details"
            className="rounded border border-slate-400 px-3 py-2"
            onClick={() => {
              if (!privateOpen) {
                void showPrivateDetails();
                return;
              }
              setPrivateOpen(false);
              setPhotoRequest(undefined);
              setPhoto(undefined);
            }}>
            {privateOpen ? 'Hide my original report' : 'View my original report'}
          </button>
          <div id="original-report-details" hidden={!privateOpen}>
            {privateError && <p role="alert" className="mt-2 text-red-700 dark:text-red-300">{privateError}</p>}
            {privateOpen && !privateError && !privateDetails && <p role="status" className="mt-2">Loading private report…</p>}
            {privateDetails && (
              <dl className="mt-3 grid gap-1">
                <dt className="font-semibold">Your title</dt>
                <dd>{privateDetails.title}</dd>
                <dt className="font-semibold">Your description</dt>
                <dd className="whitespace-pre-line">{privateDetails.description}</dd>
                <dt className="font-semibold">Your saved location</dt>
                <dd>{privateDetails.location.address} ({privateDetails.location.lat}, {privateDetails.location.lng})</dd>
                <dt className="font-semibold">Private photos</dt>
                <dd>{privateDetails.photoCount} stored</dd>
              </dl>
            )}
            {privateDetails && privateDetails.photoCount > 0 && (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-2" aria-label="Choose an uploaded image" role="group">
                  {Array.from({ length: privateDetails.photoCount }, (_, index) => (
                    <button key={index} type="button" aria-pressed={photoIndex === index}
                      className="rounded border border-slate-400 px-3 py-2 aria-pressed:bg-amber-400 aria-pressed:text-slate-950"
                      onClick={() => {
                        if (photoIndex === index && !photo?.error) return;
                        setPhoto(undefined);
                        setPhotoRequest({ index });
                      }}>
                      Photo {index + 1}
                    </button>
                  ))}
                </div>
                {photoIndex !== undefined && photo?.index !== photoIndex && <p role="status">Loading private photo…</p>}
                {photo?.error && <p role="alert" className="text-red-700 dark:text-red-300">{photo.error}</p>}
                {photo?.dataUrl && <img src={photo.dataUrl} alt={'Your private uploaded photo ' + (photo.index + 1)}
                  className="max-h-72 max-w-full rounded object-contain" />}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (4 cols): Item Details, Map, Google Search Grounding */}
        <div className="lg:col-span-4 space-y-5">
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F]">
            <ItemVisual item={caseFile} className="h-56 w-full" />
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {caseFile.description}
              </p>
              {caseFile.translatedDescriptionEN &&
                caseFile.translatedDescriptionEN !== caseFile.description && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                      English Translation (Cross-Language Index)
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {caseFile.translatedDescriptionEN}
                    </p>
                  </div>
                )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Brand</dt>
                  <dd className="font-medium text-slate-900 dark:text-white mt-0.5">{caseFile.brand || 'Unbranded'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Material</dt>
                  <dd className="font-medium text-slate-900 dark:text-white mt-0.5">{caseFile.material || 'Mixed'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Colors</dt>
                  <dd className="font-medium text-slate-900 dark:text-white mt-0.5">{caseFile.colors.join(', ')}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Vault Privacy</dt>
                  <dd className="font-medium text-amber-600 dark:text-amber-400 mt-0.5 inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Server-Locked
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Case Location Map */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-500" />
                {caseFile.location.address}
              </span>
              <span className="font-mono text-slate-500 tabular-nums">
                ±{caseFile.location.radiusMeters}m
              </span>
            </div>
            <LeafletMap
              center={[caseFile.location.lat, caseFile.location.lng]}
              zoom={15}
              markers={[
                {
                  id: caseFile.id,
                  lat: caseFile.location.lat,
                  lng: caseFile.location.lng,
                  title: caseFile.title,
                  subtitle: caseFile.location.address,
                  tone: caseFile.type,
                  radiusMeters: caseFile.location.radiusMeters,
                },
              ]}
              className="h-52 w-full rounded-lg overflow-hidden"
            />
          </div>

          {/* Google Search Grounding Local Intelligence */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <Globe className="w-4 h-4 text-amber-500" />
              Live Web Intel (Google Search Grounding)
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Check real-world transit lost &amp; found offices, route termini, or item specs via Gemini Search Grounding.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Search for local lost and found offices"
                maxLength={500}
                value={groundingQuery}
                onChange={(e) => setGroundingQuery(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={groundingLoading || !currentUid}
                onClick={runSearchGrounding}
                className="shrink-0 rounded-lg bg-slate-900 dark:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {groundingLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
              </button>
            </div>
            {groundingError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{groundingError}</p>}
            {groundingAnswer && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {groundingAnswer}
                </p>
                {groundingSources.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-slate-500">Verified Sources</p>
                    {groundingSources.map((s, idx) => (
                      <a
                        key={idx}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 hover:underline truncate"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{s.title}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* CENTER COLUMN (4 cols): Detective's Notebook Timeline + Ask Detective Chat */}
        <div className="lg:col-span-4 space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  <span lang={lang}>{t(lang, 'detectiveNotebook')}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Live transparent timeline of reasoning, evidence &amp; confidence
                </p>
              </div>
              <span className="font-mono text-xs text-amber-600 dark:text-amber-400 tabular-nums">
                {caseLogs.length} entries
              </span>
            </div>

            {isScanning && (
              <div className="mt-4 rounded-lg ai-shimmer p-3 text-xs font-medium text-amber-700 dark:text-amber-300">
                Detective Foundly is comparing visual signals and running high-thinking travel plausibility...
              </div>
            )}

            <div className="mt-5 space-y-5">
              {caseLogs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Click &ldquo;Run Stakeout Match Scan&rdquo; to trigger live autonomous investigation steps.
                </p>
              ) : (
                caseLogs.map((step, idx) => (
                  <motion.div
                    key={step.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    className="relative pl-5 pb-4 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0 last:pb-0"
                  >
                    <div className="absolute left-0 top-1.5 w-2 h-2 rounded-full bg-amber-500" />
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="uppercase">{step.stepType}</span>
                      <span>
                        {new Date(step.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                      {step.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {step.detail}
                    </p>

                    {/* Confidence bar */}
                    <div className="mt-2.5 flex items-center gap-2.5">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-500 rounded-full"
                          style={{ width: `${step.confidence}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {step.confidence}%
                      </span>
                    </div>

                    {step.evidence?.length > 0 && (
                      <ul className="mt-2 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {step.evidence.map((ev, eIdx) => (
                          <li key={eIdx}>· {ev}</li>
                        ))}
                      </ul>
                    )}
                    {step.modelUsed && (
                      <p className="mt-1.5 text-[10px] font-mono text-slate-400 dark:text-slate-500">
                        Engine: {step.modelUsed}
                      </p>
                    )}
                  </motion.div>
                ))
              )}
            </div>
          </div>

          {/* Ask Detective Foundly Multi-Turn Gemini Chatbot */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 flex flex-col">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
              <MessageSquare className="w-4 h-4 text-amber-500" />
              Ask Detective Foundly (Live Multi-Turn Chat)
            </div>
            <div className="mt-3 max-h-56 overflow-y-auto space-y-2.5 pr-1">
              {chatHistory.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-amber-500/15 text-slate-900 dark:text-amber-100 ml-6'
                      : 'bg-slate-100 dark:bg-[#0B1020] text-slate-700 dark:text-slate-300 mr-4'
                  }`}
                >
                  {m.text}
                </div>
              ))}
              {chatLoading && (
                <div className="rounded-lg ai-shimmer px-3 py-2 text-xs text-amber-600 dark:text-amber-300 mr-6">
                  Detective Foundly is analyzing your question...
                </div>
              )}
            </div>
            <form onSubmit={sendDetectiveChat} className="mt-3 flex gap-2">
              <input
                type="text"
                aria-label="Message for Foundly"
                maxLength={1500}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask about match confidence or next steps..."
                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatLoading || !currentUid || !chatInput.trim()}
                className="shrink-0 rounded-lg bg-amber-500 px-3 py-2 text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>

        {/* RIGHT COLUMN (4 cols): Evidence Board */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  <span lang={lang}>{t(lang, 'evidenceBoard')}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Explainable 5-signal match scores
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {relatedMatches.length} candidate{relatedMatches.length === 1 ? '' : 's'}
              </span>
            </div>

            {relatedMatches.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Potential matches
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No matches are visible on this report. Foundly checks eligible reports when new ones are filed.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-5">
                {relatedMatches.map((match) => {
                  const counterpartId =
                    match.lostCaseId === caseFile.id ? match.foundCaseId : match.lostCaseId;
                  const counterpart = allCases.find((c) => c.id === counterpartId);

                  const signals = [
                    { label: 'Appearance traits (35%)', value: match.scores.visual },
                    { label: 'Text similarity (25%)', value: match.scores.semantic },
                    { label: 'Location (15%)', value: match.scores.location },
                    { label: 'Plausibility (15%)', value: match.scores.plausibility },
                    { label: 'Time (10%)', value: match.scores.time },
                  ];

                  return (
                    <div
                      key={match.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0D1428] p-4 space-y-4"
                    >
                      <div className="flex items-center gap-3.5">
                        <RadialGauge score={match.scores.overall} />
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                            {counterpart?.caseNumber || counterpartId} ·{' '}
                            {match.tier === 'match' ? 'HIGH MATCH' : 'POSSIBLE WATCH'}
                          </p>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-2">
                            {counterpart?.title || 'Matched Counterpart Report'}
                          </h3>
                          {counterpart && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {counterpart.location.address}
                            </p>
                          )}
                        </div>
                      </div>

                      {counterpart && <ItemVisual item={counterpart} className="h-32 w-full rounded-lg" />}

                      {/* Signal Breakdown Bars */}
                      <div className="space-y-2">
                        {signals.map((sig) => (
                          <div key={sig.label} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-600 dark:text-slate-400">{sig.label}</span>
                              <span className="font-mono font-medium text-slate-900 dark:text-slate-200 tabular-nums">
                                {sig.value}/100
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-amber-500"
                                style={{ width: `${sig.value}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Plain-Language Reasoning */}
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Why I think these match
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {match.explanation}
                        </p>
                        {match.plausibilityNote && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                            Travel check: {match.plausibilityNote}
                          </p>
                        )}
                      </div>

                      {/* Decision Actions */}
                      <div className="pt-2 flex flex-col gap-2">
                        {(match.status === 'verified' || match.status === 'completed') && (
                          <button
                            type="button"
                            onClick={() => onOpenHandoff(match.handoffId || match.id)}
                            className="rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                          >
                            Open Safe Handoff
                          </button>
                        )}
                        {(match.status === 'suggested' || match.status === 'verifying') && (
                          <>
                            {match.lostOwnerUid === currentUid && (
                              <button
                                type="button"
                                onClick={() => onStartVerification(match)}
                                className="rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                              >
                                Verify ownership
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onRejectMatch(match.id)}
                              className="rounded-lg border border-slate-400 px-3 py-2 text-xs font-medium"
                            >
                              Dismiss match
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* AI Transparency Note */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1529] p-4 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <p lang={lang}>{t(lang, 'aiTransparency')}</p>
          </div>
        </div>
      </div>
    </div>
    </MotionConfig>
  );
};
