import { useEffect, useRef, useState, type FormEvent } from 'react';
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

const panel = 'rounded-xl border border-slate-300 bg-white p-6 space-y-4 dark:border-slate-700 dark:bg-[#11192F]';
const button = 'rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60';
const secondary = 'rounded border border-slate-400 px-3 py-2 disabled:opacity-60';

export function HandoffView({ handoffId, currentUid, summary, points, onBack }: HandoffViewProps) {
  const [record, setRecord] = useState<HandoffRecord>();
  const [credential, setCredential] = useState('');
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const statusHeading = useRef<HTMLHeadingElement>(null);
  const focusStatus = useRef(false);
  const savedOwner = summary?.confirmedByOwner;
  const savedFinder = summary?.confirmedByFinder;
  const savedStatus = summary?.status;
  const savedReview = summary?.reviewRequested;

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
  }, [handoffId, request, savedOwner, savedFinder, savedStatus, savedReview]);

  useEffect(() => {
    if (!record?.credentialExpiresAt) return;
    const expires = Date.parse(record.credentialExpiresAt);
    if (!Number.isFinite(expires) || expires <= Date.now()) return;
    const timer = window.setTimeout(() => setNow(Date.now()), expires - Date.now());
    return () => window.clearTimeout(timer);
  }, [record?.credentialExpiresAt]);

  useEffect(() => {
    if (!focusStatus.current || busy) return;
    focusStatus.current = false;
    statusHeading.current?.focus();
  }, [record, busy]);

  const closedSummary = summary && (summary.status !== 'active' || summary.reviewRequested) ? summary : undefined;
  const handoff = closedSummary ?? record ?? summary;
  const isOwner = currentUid === handoff?.ownerUid;
  const isFinder = currentUid === handoff?.finderUid;
  const active = handoff?.status === 'active' && !handoff.reviewRequested;
  const anyConfirmation = handoff?.confirmedByOwner || handoff?.confirmedByFinder;
  const expired = Boolean(handoff?.credentialExpiresAt && Date.parse(handoff.credentialExpiresAt) <= now);
  const point = points.find((item) => item.id === handoff?.collectionPointId);

  async function update(kind: 'confirm' | 'cancel') {
    if (!active || busy || (!isOwner && !isFinder)) return;
    setBusy(true);
    setError('');
    try {
      const result = kind === 'cancel'
        ? await agentApi.cancelHandoff(handoffId)
        : await agentApi.confirmHandoff(handoffId, isFinder ? credential.trim() : undefined);
      focusStatus.current = true;
      setRecord(result.handoff);
      setCredential('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the handoff.');
    } finally {
      setBusy(false);
    }
  }

  const refresh = () => {
    setError('');
    setRequest((value) => value + 1);
  };

  const status = handoff?.status === 'completed'
    ? handoff.confirmedByOwner && handoff.confirmedByFinder
      ? 'Handoff completed. Both reports are closed.'
      : 'Staff recorded the handoff as complete. Both reports are closed.'
    : handoff?.status === 'cancelled'
      ? 'Handoff cancelled. The reports are available for matching again.'
      : handoff?.reviewRequested
        ? 'Staff review requested. The reports are still reserved.'
        : '';

  return (
    <section className="mx-auto max-w-2xl px-4 py-8 space-y-5" aria-labelledby="handoff-title">
      <button type="button" className={secondary} onClick={onBack}>Back to cases</button>
      <h1 id="handoff-title" className="font-display text-2xl font-bold">Safe handoff</h1>
      <p role="alert" className={error ? 'text-red-700 dark:text-red-300' : 'sr-only'}>{error}</p>
      <p role="status" className={!handoff && !error || active && expired ? undefined : 'sr-only'}>
        {!handoff && !error ? 'Loading your handoff…' : active && expired ? 'Your pickup code expired.' : ''}
      </p>
      {!handoff && error && <button type="button" className={button} onClick={refresh}>Retry</button>}
      {handoff && (
        <>
          {active && (
            <div className={panel}>
              <h2 className="text-lg font-semibold">Meeting details</h2>
              <p>{handoff.meetupSuggestion}</p>
              {point && <p>{point.name} · {point.address} · {point.hours}</p>}
              <p>Meet at a staffed public location. Share the handoff code in person at pickup.</p>
              {handoff.reservationExpiresAt && (
                <p>An unconfirmed handoff expires {new Date(handoff.reservationExpiresAt).toLocaleString()}.</p>
              )}
            </div>
          )}
          <div className={panel}>
            <h2 tabIndex={-1} ref={statusHeading} className="text-lg font-semibold">{status || 'Confirm pickup'}</h2>
            <ul className="list-disc pl-5" aria-live="polite">
              <li>Owner {handoff.confirmedByOwner ? 'confirmed receipt' : 'confirmation pending'}</li>
              <li>Finder {handoff.confirmedByFinder ? 'confirmed delivery' : 'confirmation pending'}</li>
            </ul>
            {active && isOwner && !handoff.confirmedByFinder && (
              expired || !handoff.pin
                ? <button type="button" onClick={refresh} className={secondary}>Refresh pickup code</button>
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
            {active && ((isOwner && !handoff.confirmedByOwner) || (isFinder && !handoff.confirmedByFinder)) && (
              <form className="space-y-3" onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                void update('confirm');
              }}>
                {isFinder && (
                  <div className="space-y-1">
                    <label className="block font-semibold" htmlFor="handoff-credential">Pickup PIN or scanned QR code</label>
                    <input id="handoff-credential" value={credential} onChange={(event) => setCredential(event.target.value)}
                      required maxLength={200} autoComplete="off" spellCheck={false}
                      className="w-full rounded-lg border border-slate-400 p-3 dark:bg-[#0B1020]" />
                  </div>
                )}
                <button type="submit" className={button} disabled={busy || (isFinder && !credential.trim())}>
                  {isOwner ? 'Confirm receipt' : 'Confirm delivery'}
                </button>
              </form>
            )}
            {active && (isOwner || isFinder) && (
              <div className="space-y-2 border-t border-slate-300 pt-3 dark:border-slate-700">
                <p>{anyConfirmation ? 'Staff can help resolve a partially confirmed pickup.' : 'Cancelling releases both reports for matching.'}</p>
                <button type="button" className={secondary} disabled={busy} onClick={() => void update('cancel')}>
                  {anyConfirmation ? 'Request staff review' : 'Cancel handoff'}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
