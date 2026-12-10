import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  FastForward,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { GENERATED_ASSETS } from '../data/assetPaths.ts';
import { JUDGE_MODE_SCRIPT } from '../data/seedData.ts';
import { playMatchPing } from '../utils/sound.ts';
import { ModalDialog } from './ModalDialog.tsx';

interface JudgeModeOverlayProps {
  soundEnabled: boolean;
  onClose: () => void;
  onInspectRealCase: (caseId: string) => void;
}

export const JudgeModeOverlay: React.FC<JudgeModeOverlayProps> = ({
  soundEnabled,
  onClose,
  onInspectRealCase,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const finished = elapsed >= 60;

  const visibleSteps = JUDGE_MODE_SCRIPT.filter((s) => elapsed >= s.second);
  const activeStep = visibleSteps[visibleSteps.length - 1] ?? JUDGE_MODE_SCRIPT[0];

  useEffect(() => {
    if (!playing || finished) return;
    const interval = window.setInterval(() => {
      setElapsed((previous) => Math.min(60, previous + speed));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [playing, finished, speed]);

  useEffect(() => {
    if (elapsed === 19 || elapsed === 20) {
      playMatchPing(soundEnabled);
    }
  }, [elapsed, soundEnabled]);

  const jumpNextStage = () => {
    const next = JUDGE_MODE_SCRIPT.find((s) => s.second > elapsed);
    if (next) {
      setElapsed(next.second);
    } else {
      setElapsed(60);
    }
  };

  const restart = () => {
    setElapsed(0);
    setPlaying(true);
  };

  return (
    <ModalDialog
      onClose={onClose}
      labelledBy="judge-mode-heading"
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_1.5rem)] w-[calc(100%_-_1.5rem)] max-w-5xl overflow-y-auto rounded-2xl border border-amber-500/35 bg-[#0B1020] text-slate-100 shadow-2xl backdrop:bg-slate-950/85"
    >
      <div>
        {/* Top Judge Control Strip */}
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#0E162B]">
          <div>
            <p className="text-[11px] font-mono text-amber-400">
              JUDGE MODE · 60-SECOND AUTONOMOUS DETECTIVE LOOP (OFFLINE-RESILIENT)
            </p>
            <h2 id="judge-mode-heading" className="font-display text-lg font-bold text-white">
              Case Walkthrough: Lost Navy Waxed-Canvas Backpack &rarr; Recovered in 1.8 hrs
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-amber-400 tabular-nums mr-2">
              {finished ? '01:00' : `00:${String(elapsed).padStart(2, '0')}`} / 01:00
            </span>
            <button
              type="button"
              onClick={() => finished ? restart() : setPlaying((previous) => !previous)}
              className="rounded-lg border border-slate-700 p-2 text-slate-200 hover:border-amber-500 cursor-pointer"
              aria-label={finished ? 'Replay demo' : playing ? 'Pause demo' : 'Play demo'}
            >
              {playing && !finished ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
              aria-label={`Playback speed: ${speed}x`}
              className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-200 hover:border-amber-500 cursor-pointer"
            >
              {speed}x
            </button>
            <button
              type="button"
              onClick={jumpNextStage}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500 cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5" />
              Next Step
            </button>
            <button
              type="button"
              onClick={restart}
              className="rounded-lg border border-slate-700 p-2 text-slate-200 hover:border-amber-500 cursor-pointer"
              aria-label="Restart demo"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Close Judge Mode"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Progress Track */}
        <div className="h-1 bg-slate-800 w-full" aria-hidden="true">
          <div
            className="h-full bg-amber-500 transition-all duration-500"
            style={{ width: `${(elapsed / 60) * 100}%` }}
          />
        </div>

        {/* Narrator Banner */}
        <div className="px-6 py-4 bg-amber-500/10 border-b border-amber-500/20">
          <p role="status" className="text-sm font-medium text-amber-100 leading-relaxed">{activeStep.narrator}</p>
        </div>

        {/* Main Split: Left Evidence & Stage Artifact | Right Live Detective's Notebook */}
        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 max-h-[65vh] overflow-y-auto">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#121B33]">
              <img
                src={GENERATED_ASSETS.backpack}
                alt="Navy waxed-canvas backpack in Judge Mode demo"
                referrerPolicy="no-referrer"
                className="h-44 w-full object-cover"
              />
              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono text-amber-400">
                  <span>CASE-1041 &harr; CASE-1042</span>
                  <span>{activeStep.stage.toUpperCase()}</span>
                </div>
                <p className="text-sm font-semibold text-white">
                  Navy Waxed-Canvas Commuter Backpack
                </p>
                <p className="text-xs text-slate-400">
                  Lost: Bancroft &amp; Telegraph (9:15 AM) &rarr; Found: Northgate 51B Terminus (10:50 AM)
                </p>
              </div>
            </div>

            {/* Stage-specific live artifact card */}
            {elapsed >= 9 && elapsed < 44 && (
              <div className="rounded-xl border border-slate-800 bg-[#121B33] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  Secret-Detail Vault (Server-Only)
                </p>
                <p className="text-xs text-slate-300">
                  Public listing hides 4 private verification proofs. Interrogation traps impostors with a false &ldquo;red star sticker&rdquo; decoy while accepting natural descriptions of the green dinosaur keychain.
                </p>
                {elapsed >= 19 && (
                  <div className="grid grid-cols-5 gap-1.5 pt-2 border-t border-slate-800 text-center font-mono text-[11px]">
                    {[
                      ['VIS', '95'],
                      ['SEM', '92'],
                      ['TIME', '100'],
                      ['LOC', '84'],
                      ['PLAU', '96'],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded bg-[#0B1020] py-1.5">
                        <div className="text-slate-400 text-[10px]">{k}</div>
                        <div className="text-amber-400 font-bold">{v}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {elapsed >= 44 && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-center gap-4">
                <div className="p-2 bg-white rounded-lg shrink-0">
                  <QRCodeSVG value="foundly://handoff/FND-DEMO-739204/739204" size={88} />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-mono text-emerald-300 flex items-center gap-1">
                    {elapsed >= 55 ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    {elapsed >= 55 ? 'CASE CLOSED · +100 KARMA' : 'SAFE HANDOFF CLEARED'}
                  </p>
                  <p className="font-mono text-2xl font-bold tracking-widest text-white">739204</p>
                  <p className="text-xs text-slate-300">Northgate Partner Safe-Drop Counter</p>
                </div>
              </div>
            )}
          </div>

          {/* Live Detective's Notebook */}
          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#10182E] p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-display text-base font-bold text-white">
                Live Detective&apos;s Notebook
              </h3>
              <span className="font-mono text-xs text-amber-400 tabular-nums">
                {visibleSteps.length} / {JUDGE_MODE_SCRIPT.length} steps
              </span>
            </div>

            <div className="space-y-3.5">
                {visibleSteps.map((s) => (
                  <div
                    key={s.second}
                    className="rounded-lg border border-slate-800 bg-[#0B1020] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-amber-400 uppercase">{s.notebookStep.stepType}</span>
                      <span className="text-slate-400 tabular-nums">
                        Confidence {s.notebookStep.confidence}%
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white">{s.notebookStep.title}</p>
                    <p className="text-xs text-slate-300 leading-relaxed">{s.notebookStep.detail}</p>
                    <p className="text-[11px] font-mono text-slate-400">
                      {s.notebookStep.evidence.join(' · ')}
                    </p>
                  </div>
                ))}
            </div>
          </div>
        </div>

        {/* Bottom Action Footer */}
        <div className="px-6 py-3.5 border-t border-slate-800 bg-[#0E162B] flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-400">
            Want to test this live with Gemini right now? Open CASE-1041 and click &ldquo;This looks like mine&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onInspectRealCase('case-1041');
            }}
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            Inspect Live CASE-1041 Now
          </button>
        </div>
      </div>
    </ModalDialog>
  );
};
