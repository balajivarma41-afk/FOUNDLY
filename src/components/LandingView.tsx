import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Clock,
  Lock,
  Play,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import type { CaseFile, CaseMatch, LanguageCode } from '../types/foundly.ts';
import { GENERATED_ASSETS } from '../data/seedData.ts';
import { t } from '../i18n/translations.ts';
import { ItemVisual } from './ItemVisual.tsx';

interface LandingViewProps {
  lang: LanguageCode;
  cases: CaseFile[];
  matches: CaseMatch[];
  loading: boolean;
  onStartReport: (type: 'lost' | 'found') => void;
  onStartJudgeMode: () => void;
  onOpenCase: (caseId: string) => void;
  onNavigate: (tab: 'cases' | 'browse' | 'impact' | 'points') => void;
  onOpenPrivacy: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  lang,
  cases,
  matches,
  loading,
  onStartReport,
  onStartJudgeMode,
  onOpenCase,
  onNavigate,
  onOpenPrivacy,
}) => {
  const [pointer, setPointer] = useState({ x: 50, y: 45 });

  const recoveredCount = cases.filter((c) => c.status === 'closed').length;
  const recoveryRate =
    cases.length > 0 ? Math.round((recoveredCount / cases.length) * 100) : 0;
  const activeStakeouts = cases.filter(
    (c) => c.type === 'lost' && c.status !== 'closed' && c.status !== 'expired'
  ).length;
  const foundOpenCount = cases.filter(
    (c) => c.type === 'found' && c.status !== 'closed' && c.status !== 'expired'
  ).length;
  const featuredCases = cases.slice(0, 3);
  const heroSpotlightCase = cases[0];
  const heroSpotlightMatch = heroSpotlightCase
    ? matches.find(
        (m) =>
          m.lostCaseId === heroSpotlightCase.id ||
          m.foundCaseId === heroSpotlightCase.id
      )
    : undefined;

  const steps = [
    {
      num: '01',
      title: 'Intake & Secret-Detail Vault',
      desc: 'Upload a photo or speak in English, Hindi, or Telugu. Gemini separates public traits from private hidden marks stored strictly on the server.',
      icon: Lock,
    },
    {
      num: '02',
      title: 'Stakeout & Multi-Signal Match',
      desc: 'Every lost report becomes an autonomous watch. Foundly scores visual, semantic, time, distance, and deep travel plausibility signals.',
      icon: Radar,
    },
    {
      num: '03',
      title: 'Dynamic Trap Interrogation',
      desc: 'Claimants answer custom questions generated from the Secret Vault, including plausible decoy traps graded semantically by Gemini.',
      icon: ShieldCheck,
    },
    {
      num: '04',
      title: 'Safe Handoff & Karma',
      desc: 'Verified owners receive a one-time QR code, 6-digit PIN, safe Collection Point guidance, and AI-mediated chat to close the case.',
      icon: CheckCircle2,
    },
  ];

  return (
    <div
      className="relative"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        setPointer({ x, y });
      }}
    >
      {/* Subtle magnifying-glass ambient spotlight in dark mode */}
      <div
        className="pointer-events-none fixed inset-0 z-0 opacity-0 dark:opacity-100 transition-opacity duration-300"
        style={{
          background: `radial-gradient(520px circle at ${pointer.x}% ${pointer.y}%, rgba(255, 176, 32, 0.065), transparent 60%)`,
        }}
      />

      <div className="relative z-10 mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-14">
        {/* Hero Section: 2-column balanced split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2">
            <div>
              <p className="text-xs font-medium tracking-wide text-amber-600 dark:text-amber-400">
                Autonomous Gemini Investigation · Secret-Detail Vault · Safe Handoff
              </p>
              <h1
                className="mt-4 font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)' }}
              >
                {t(lang, 'tagline')}
              </h1>
              <p className="mt-5 text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                {t(lang, 'heroSub')}
              </p>

              {/* Primary CTAs */}
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onStartReport('lost')}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  {t(lang, 'ctaLost')}
                </button>
                <button
                  type="button"
                  onClick={() => onStartReport('found')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131B31] px-5 py-3 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:border-amber-500/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t(lang, 'ctaFound')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* Interactive Walkthrough & Browse links */}
              <div className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onStartJudgeMode}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Interactive Walkthrough
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('browse')}
                  className="text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-300 underline-offset-4 hover:underline transition-colors cursor-pointer"
                >
                  Browse Public Listings ({cases.length})
                </button>
              </div>
            </div>

            <p className="mt-8 text-xs text-slate-500 dark:text-slate-400">
              Open loop: Intake · Investigate · Match · Interrogate · Notify · Handoff · Close
            </p>
          </div>

          {/* Right Hero Visual with Animated Magnifying Glass Scan */}
          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[340px] lg:min-h-[440px] bg-[#0F172A]">
            <img
              src={GENERATED_ASSETS.hero}
              alt="Detective Foundly investigation desk with magnifying lens scanning everyday lost items"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1020]/90 via-[#0B1020]/25 to-transparent" />

            {/* Animated Magnifying Glass Sweep */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/4 left-1/4 w-28 h-28 rounded-full border-2 border-amber-400/80 shadow-[0_0_40px_rgba(255,176,32,0.35)] flex items-center justify-center bg-amber-400/5 backdrop-blur-[1px]"
              animate={{
                x: [0, 145, 70, -25, 0],
                y: [0, 35, 110, 55, 0],
              }}
              transition={{
                duration: 12,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
            >
              <div className="w-16 h-16 rounded-full border border-dashed border-amber-300/60" />
            </motion.div>

            {/* Caption Bar with Live Spotlight or Onboarding CTA */}
            <div className="absolute inset-x-0 bottom-0 p-5 flex items-end justify-between gap-4">
              {heroSpotlightCase ? (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-amber-300">
                      {heroSpotlightCase.caseNumber} ·{' '}
                      {heroSpotlightMatch
                        ? `ACTIVE MATCH ${heroSpotlightMatch.scores.overall}%`
                        : heroSpotlightCase.type === 'lost'
                          ? 'STAKEOUT ARMED'
                          : 'FOUND & VAULTED'}
                    </p>
                    <p className="mt-1 text-sm font-medium text-white truncate">
                      {heroSpotlightCase.title} — {heroSpotlightCase.location.address}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCase(heroSpotlightCase.id)}
                    className="shrink-0 rounded-lg bg-white/15 hover:bg-white/25 backdrop-blur px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Inspect Case
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <p className="text-xs font-mono text-amber-300">
                      {loading ? 'SYNCING LIVE DESK...' : 'DETECTIVE FOUNDLY READY'}
                    </p>
                    <p className="mt-1 text-sm font-medium text-white">
                      File a lost or found report to trigger autonomous matching and secret-detail verification.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartReport('lost')}
                    className="shrink-0 rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    File First Report
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Full-Width 4-Column Live KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-slate-200 dark:border-slate-800/80 py-6">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Items Recovered</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
              {recoveredCount}
            </p>
            <p className="mt-0.5 text-xs text-emerald-600 dark:text-emerald-400">
              {cases.length > 0 ? `${recoveryRate}% live recovery rate` : 'Verified dual-confirmation closures'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Open Found Items</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
              {foundOpenCount}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Protected by Secret-Detail Vault
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Active Stakeout Watches</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
              {activeStakeouts}
            </p>
            <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">
              Auto-scanning every new report
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Matched Leads</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
              {matches.length}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Zero secret vault disclosures
            </p>
          </div>
        </section>

        {/* 4-Step Autonomous Loop */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                How Detective Foundly works every case
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Every decision is logged transparently in the Detective&apos;s Notebook so claimants and finders can inspect the evidence.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('cases')}
              className="text-sm font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              Open My Cases <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {steps.map((step, idx) => {
              const Icon = step.icon;
              return (
                <motion.div
                  key={step.num}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.06, duration: 0.28 }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-amber-600 dark:text-amber-400">
                        {step.num}.
                      </span>
                      <Icon className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                    </div>
                    <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-white">
                      {step.title}
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* Live Active Investigations */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Active Investigations on the Desk
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Click any public case file to inspect its Detective&apos;s Notebook, Evidence Board, and ownership verification flow.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('browse')}
              className="text-sm font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              Browse all {cases.length} cases <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {featuredCases.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-[#11192F]/70 p-10 text-center space-y-4">
              <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {loading ? 'Loading live cases from Firestore...' : 'No public cases on the desk yet'}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Lost something or found an unclaimed item? Report it now and Detective Foundly will arm a live Stakeout watch immediately.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onStartReport('lost')}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  {t(lang, 'ctaLost')}
                </button>
                <button
                  type="button"
                  onClick={() => onStartReport('found')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                >
                  {t(lang, 'ctaFound')}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {featuredCases.map((item) => {
                const caseMatch = matches.find(
                  (m) => m.lostCaseId === item.id || m.foundCaseId === item.id
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenCase(item.id)}
                    className="group text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] hover:border-amber-500/60 transition-colors cursor-pointer flex flex-col"
                  >
                    <ItemVisual item={item} className="h-44 w-full" />
                    <div className="p-5 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                          <span>{item.caseNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{item.type}</span>
                          {caseMatch && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                {caseMatch.scores.overall}% Match
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors line-clamp-1">
                          {item.title}
                        </h3>
                        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                          {item.translatedDescriptionEN || item.description}
                        </p>
                      </div>
                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 truncate max-w-[70%]">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{item.location.address}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0 font-mono">
                          <Clock className="w-3.5 h-3.5" />
                          {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Footer & AI Transparency Notice */}
        <footer className="pt-8 border-t border-slate-200 dark:border-slate-800/80 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-start gap-2.5 max-w-2xl">
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <p>{t(lang, 'aiTransparency')}</p>
          </div>
          <div className="flex items-center gap-5 shrink-0">
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="hover:text-slate-900 dark:hover:text-white underline-offset-4 hover:underline cursor-pointer"
            >
              Privacy &amp; Ethics Policy
            </button>
            <button
              type="button"
              onClick={() => onNavigate('impact')}
              className="hover:text-slate-900 dark:hover:text-white underline-offset-4 hover:underline cursor-pointer"
            >
              Impact Analytics
            </button>
            <span>Foundly Detective Platform</span>
          </div>
        </footer>
      </div>
    </div>
  );
};
