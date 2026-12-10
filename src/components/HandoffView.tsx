import { useEffect, useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { agentApi } from '../services/agentApi.ts';
import type { CollectionPoint, HandoffRecord } from '../types/foundly.ts';

interface HandoffViewProps {
  handoffId: string;
  currentUid: string;
  summary?: HandoffRecord;
  points: CollectionPoint[];
  onBack: () => void;
}

export function HandoffView({ handoffId, currentUid, summary, points, onBack }: HandoffViewProps) {
  const [record, setRecord] = useState<HandoffRecord>();
  const [credential, setCredential] = useState('');
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const savedOwner = summary?.confirmedByOwner;
  const savedFinder = summary?.confirmedByFinder;
  const savedStatus = summary?.status;

  useEffect(() => {
    const controller = new AbortController();
    void agentApi.readHandoff(handoffId, controller.signal)
      .then(({ handoff }) => {
        if (controller.signal.aborted) return;
        setRecord(handoff);
        setNow(Date.now());
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the handoff.');
      });
    return () => controller.abort();
  }, [handoffId, request, savedOwner, savedFinder, savedStatus]);

  useEffect(() => {
    if (!record?.credentialExpiresAt) return;
    const expires = Date.parse(record.credentialExpiresAt);
    if (!Number.isFinite(expires) || expires <= Date.now()) return;
    const timer = window.setTimeout(() => setNow(Date.now()), expires - Date.now());
    return () => window.clearTimeout(timer);
  }, [record?.credentialExpiresAt]);

  const handoff = record ?? summary;
  const isOwner = currentUid === handoff?.ownerUid;
  const isFinder = currentUid === handoff?.finderUid;
  const expired = Boolean(handoff?.credentialExpiresAt && Date.parse(handoff.credentialExpiresAt) <= now);
  const point = points.find((item) => item.id === handoff?.collectionPointId);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!handoff || busy || (!isOwner && !isFinder)) return;
    setBusy(true);
    setError('');
    try {
      const result = await agentApi.confirmHandoff(handoffId, isFinder ? credential.trim() : undefined);
      setRecord(result.handoff);
      setCredential('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not confirm the handoff.');
    } finally {
      setBusy(false);
    }
  }

  const panel = 'rounded-xl border border-slate-300 bg-white p-6 space-y-4 dark:border-slate-700 dark:bg-[#11192F]';
  const button = 'rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60';
  const refresh = () => {
    setError('');
    setRequest((value) => value + 1);
  };

  return (
    <section className="mx-auto max-w-2xl px-4 py-8 space-y-5" aria-labelledby="handoff-title">
      <button type="button" className="rounded border border-slate-400 px-3 py-2" onClick={onBack}>Back to cases</button>
      <h1 id="handoff-title" className="font-display text-2xl font-bold">Safe handoff</h1>
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      {!handoff && (error
        ? <button type="button" className={button} onClick={refresh}>Retry</button>
        : <p role="status">Loading your handoff…</p>)}
      {handoff && (
        <>
          <div className={panel}>
            <h2 className="text-lg font-semibold">Meeting details</h2>
            <p>{handoff.meetupSuggestion}</p>
            {point && <p>{point.name} · {point.address} · {point.hours}</p>}
            <p>Meet at a staffed public location. Share the handoff code in person at pickup.</p>
          </div>
          <div className={panel}>
            <h2 className="text-lg font-semibold">Confirm pickup</h2>
            <ul className="list-disc pl-5" aria-live="polite">
              <li>Owner {handoff.confirmedByOwner ? 'confirmed receipt' : 'confirmation pending'}</li>
              <li>Finder {handoff.confirmedByFinder ? 'confirmed delivery' : 'confirmation pending'}</li>
            </ul>
            {handoff.status === 'completed' && <p role="status">Handoff completed. Both reports are closed.</p>}
            {handoff.status === 'cancelled' && <p role="status">This handoff was cancelled.</p>}
            {handoff.status === 'active' && isOwner && !handoff.confirmedByFinder && (
              expired || !handoff.pin
                ? <div>
                    {expired && <p>Your pickup code expired.</p>}
                    <button type="button" onClick={refresh} className="rounded border border-slate-400 px-3 py-2">Refresh pickup code</button>
                  </div>
                : <div className="space-y-2">
                    <p>Give this one-time code to the finder at pickup.</p>
                    <p className="text-lg font-semibold">Pickup PIN <span className="font-mono tracking-wider">{handoff.pin}</span></p>
                    {handoff.qrToken && (
                      <QRCodeSVG
                        title="One-time pickup QR code. Use the PIN above as a text alternative."
                        value={'foundly://handoff/' + handoff.id + '/' + handoff.qrToken}
                        size={144}
                        marginSize={3}
                      />
                    )}
                    {handoff.credentialExpiresAt && <p>Expires {new Date(handoff.credentialExpiresAt).toLocaleString()}.</p>}
                  </div>
            )}
            {handoff.status === 'active' && ((isOwner && !handoff.confirmedByOwner) || (isFinder && !handoff.confirmedByFinder)) && (
              <form className="space-y-3" onSubmit={(event) => void confirm(event)}>
                {isFinder && (
                  <div className="space-y-1">
                    <label className="block font-semibold" htmlFor="handoff-credential">Pickup PIN or scanned QR code</label>
                    <input id="handoff-credential" value={credential} onChange={(event) => setCredential(event.target.value)}
                      required maxLength={200} autoComplete="off" spellCheck={false}
                      className="w-full rounded-lg border border-slate-400 p-3 dark:bg-[#0B1020]" />
                  </div>
                )}
                <button type="submit" className={button} disabled={busy || (isFinder && !credential.trim())}>
                  {busy ? 'Confirming…' : isOwner ? 'Confirm receipt' : 'Confirm delivery'}
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </section>
  );
}
