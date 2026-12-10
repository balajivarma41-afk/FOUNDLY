import React, { useState } from 'react';
import confetti from 'canvas-confetti';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  CheckCircle2,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
  Award,
} from 'lucide-react';
import type { CaseFile, ChatMessage, CollectionPoint, HandoffRecord } from '../types/foundly.ts';
import { agentApi } from '../services/agentApi.ts';
import { LeafletMap } from './LeafletMap.tsx';

interface HandoffViewProps {
  handoff: HandoffRecord;
  currentUid: string;
  lostCase?: CaseFile;
  foundCase?: CaseFile;
  collectionPoint?: CollectionPoint;
  onBack: () => void;
  onConfirmSide: (handoffId: string, side: 'owner' | 'finder') => Promise<boolean>;
}

export const HandoffView: React.FC<HandoffViewProps> = ({
  handoff,
  currentUid,
  lostCase,
  foundCase,
  collectionPoint,
  onBack,
  onConfirmSide,
}) => {
  const canConfirmOwner = currentUid === handoff.ownerUid;
  const canConfirmFinder = currentUid === handoff.finderUid;
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'med-welcome',
      role: 'model',
      text: `Safe Handoff Protocol initialized for ${lostCase?.caseNumber || handoff.lostCaseId}. Recommended location: ${handoff.meetupSuggestion}. Never share private phone numbers or home addresses—verify the 6-digit PIN (${handoff.pin}) in person at the counter.`,
      timestamp: new Date().toISOString(),
    },
  ]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const handleConfirm = async (side: 'owner' | 'finder') => {
    if (confirming) return;
    setConfirming(true);
    try {
      if (await onConfirmSide(handoff.id, side)) {
        confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
      }
    } finally {
      setConfirming(false);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    const userMsg: ChatMessage = {
      id: `h-u-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };
    const next = [...messages, userMsg];
    setMessages(next);
    setDraft('');
    setSending(true);

    try {
      const resp = await agentApi.chat({
        mode: 'mediator',
        context: `Handoff for "${lostCase?.title || foundCase?.title || 'Verified item'}" at ${handoff.meetupSuggestion}. PIN ${handoff.pin}. Owner confirmed: ${handoff.confirmedByOwner}, Finder confirmed: ${handoff.confirmedByFinder}.`,
        history: next
          .filter((m) => m.role === 'user' || m.role === 'model')
          .slice(-12)
          .map((m) => ({ role: m.role as 'user' | 'model', text: m.text })),
        message: text,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `h-m-${Date.now()}`,
          role: 'model',
          text: resp.reply,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `h-err-${Date.now()}`,
          role: 'model',
          text: err instanceof Error ? err.message : 'AI Mediator could not reply right now.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const mapLat = collectionPoint?.lat ?? foundCase?.location.lat ?? 37.8716;
  const mapLng = collectionPoint?.lng ?? foundCase?.location.lng ?? -122.2595;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
              SAFE HANDOFF PROTOCOL · {handoff.status.toUpperCase()}
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {lostCase?.title || foundCase?.title || 'Verified Item Exchange'}
            </h1>
          </div>
        </div>
        {handoff.status === 'completed' && (
          <div className="inline-flex items-center gap-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-3.5 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
            <Award className="w-4 h-4" />
            Handoff Confirmed
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: QR Code, 6-Digit PIN, Dual Confirmation */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 text-center space-y-5">
            <div className="inline-flex p-4 rounded-xl bg-white border border-slate-200">
              <QRCodeSVG value={`foundly://handoff/${handoff.qrToken}/${handoff.pin}`} size={168} />
            </div>

            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">One-Time 6-Digit Handover PIN</p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-amber-600 dark:text-amber-400 tabular-nums">
                {handoff.pin}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-400">Token: {handoff.qrToken}</p>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3 text-left">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Owner and Finder Confirmation
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={confirming || handoff.confirmedByOwner || handoff.status !== 'active' || !canConfirmOwner}
                  onClick={() => handleConfirm('owner')}
                  className={`rounded-lg px-3.5 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                    handoff.confirmedByOwner
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40'
                      : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {handoff.confirmedByOwner
                    ? 'Owner Confirmed'
                    : canConfirmOwner
                      ? 'I Received It (Owner)'
                      : 'Awaiting Owner'}
                </button>
                <button
                  type="button"
                  disabled={confirming || handoff.confirmedByFinder || handoff.status !== 'active' || !canConfirmFinder}
                  onClick={() => handleConfirm('finder')}
                  className={`rounded-lg px-3.5 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                    handoff.confirmedByFinder
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white hover:border-amber-500'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {handoff.confirmedByFinder
                    ? 'Finder Confirmed'
                    : canConfirmFinder
                      ? 'I Handed It Over'
                      : 'Awaiting Finder'}
                </button>
              </div>
            </div>
          </div>

          {/* Meetup Location Map */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {collectionPoint?.name || 'Verified Public Exchange Point'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {collectionPoint ? `${collectionPoint.address} · ${collectionPoint.hours}` : handoff.meetupSuggestion}
                </p>
              </div>
            </div>
            <LeafletMap
              center={[mapLat, mapLng]}
              zoom={16}
              markers={[
                {
                  id: collectionPoint?.id || 'handoff-point',
                  lat: mapLat,
                  lng: mapLng,
                  title: collectionPoint?.name || 'Safe Handoff Point',
                  subtitle: handoff.meetupSuggestion,
                  tone: 'point',
                },
              ]}
              className="h-52 w-full rounded-lg overflow-hidden"
            />
          </div>
        </div>

        {/* Right: Multi-Turn In-App Chat with AI Safe Mediator */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] flex flex-col h-[560px]">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-500 flex items-center justify-center">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Safe Handoff Chat · AI Mediator
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Private contact info stays masked · Detective Foundly advises safe practices
                </p>
              </div>
            </div>
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-auto bg-amber-500 text-slate-950 font-medium'
                    : 'bg-slate-100 dark:bg-[#0B1020] text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <p className="text-[10px] font-mono opacity-70 mb-1">
                  {m.role === 'user' ? 'You' : 'Detective Foundly (Safe Mediator)'}
                </p>
                {m.text}
              </div>
            ))}
            {sending && (
              <div className="max-w-[75%] rounded-xl ai-shimmer px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
                Mediator is preparing a safe response...
              </div>
            )}
          </div>

          <form
            onSubmit={sendMessage}
            className="p-4 border-t border-slate-100 dark:border-slate-800 flex gap-2.5"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Coordinate pickup time or ask Detective Foundly for safe handoff advice..."
              className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
