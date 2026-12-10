import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  Lock,
  MapPin,
  Mic,
  MicOff,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { CaseFile, CaseType, CollectionPoint, LanguageCode } from '../types/foundly.ts';
import { agentApi } from '../services/agentApi.ts';
import { compressImageFile } from '../utils/sound.ts';
import { LeafletMap } from './LeafletMap.tsx';

interface ReportWizardProps {
  initialType: CaseType;
  lang: LanguageCode;
  collectionPoints: CollectionPoint[];
  onCancel: () => void;
  onSubmitComplete: (newCase: CaseFile) => void;
}

const CATEGORIES = [
  'Bags',
  'Wallets',
  'Electronics',
  'Keys',
  'Documents',
  'Drinkware',
  'Eyewear',
  'Umbrellas',
  'Accessories',
];

interface SpeechSession {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const STEPS = ['Photo & Details', 'Location & Time', 'Review & Private Clues'] as const;
type ReportStep = 1 | 2 | 3;

const CAMPUS_CENTER: [number, number] = [37.8719, -122.2585];

export const ReportWizard: React.FC<ReportWizardProps> = ({
  initialType,
  lang,
  collectionPoints,
  onCancel,
  onSubmitComplete,
}) => {
  const [type, setType] = useState<CaseType>(initialType);
  const [step, setStep] = useState<ReportStep>(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [reportLang, setReportLang] = useState<LanguageCode>(lang);
  const [images, setImages] = useState<string[]>([]);
  const [category, setCategory] = useState('Bags');
  const [brand, setBrand] = useState('');
  const [colorsText, setColorsText] = useState('');
  const [material, setMaterial] = useState('');
  const [secretClues, setSecretClues] = useState('');
  const [sensitiveFlag, setSensitiveFlag] = useState(false);
  const [aiCaption, setAiCaption] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [address, setAddress] = useState('');
  const [radiusMeters, setRadiusMeters] = useState(350);
  const [timestamp, setTimestamp] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [holdingLocation, setHoldingLocation] = useState('with finder');

  const [isListening, setIsListening] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attemptIds = useRef(new Map<string, string>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speechRef = useRef<SpeechSession | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);

  const colors = colorsText.split(',').map((color) => color.trim()).filter(Boolean);
  const lat = Number(latitude);
  const lng = Number(longitude);
  const validCoordinates = Boolean(latitude && longitude) &&
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const pin: [number, number] | undefined = validCoordinates ? [lat, lng] : undefined;

  useEffect(() => {
    if (previousStep.current !== step) stepHeadingRef.current?.focus();
    previousStep.current = step;
  }, [step]);

  useEffect(() => () => {
    const session = speechRef.current;
    speechRef.current = null;
    session?.abort();
  }, []);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    const next: string[] = [];
    for (const file of Array.from(fileList).slice(0, 4 - images.length)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const compressed = await compressImageFile(file);
        next.push(compressed);
      } catch {
        setError('Could not process one of the selected images.');
      }
    }
    setImages((previous) => [...previous, ...next].slice(0, 4));
  };

  const toggleVoiceInput = () => {
    if (speechRef.current) {
      speechRef.current.stop();
      return;
    }

    const browser = window as Window & {
      SpeechRecognition?: new () => SpeechSession;
      webkitSpeechRecognition?: new () => SpeechSession;
    };
    const SpeechRecognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice dictation is unavailable in this browser. Type your description instead.');
      return;
    }

    const session = new SpeechRecognition();
    const finish = () => {
      if (speechRef.current !== session) return;
      speechRef.current = null;
      setIsListening(false);
    };
    session.lang = reportLang === 'hi' ? 'hi-IN' : reportLang === 'te' ? 'te-IN' : 'en-US';
    session.interimResults = false;
    session.maxAlternatives = 1;
    session.onresult = (event) => {
      if (speechRef.current !== session) return;
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setDescription((previous) => [previous, transcript].filter(Boolean).join(' ').slice(0, 2000));
        setTitle((previous) => previous || transcript.slice(0, 140));
      }
    };
    session.onerror = () => {
      if (speechRef.current === session) setError('Voice dictation failed. Type your description instead.');
      finish();
    };
    session.onend = finish;
    speechRef.current = session;
    try {
      session.start();
      setIsListening(true);
      setError(null);
    } catch {
      finish();
      setError('Voice dictation failed to start. Type your description instead.');
    }
  };

  const pickLocation = useCallback((newLat: number, newLng: number) => {
    setLatitude(String(newLat));
    setLongitude(String(newLng));
  }, []);

  const runInstantAiPreview = async () => {
    if (!title.trim() && !description.trim()) {
      setError('Enter a title or description to preview item details.');
      return;
    }
    setError(null);
    setIsPreviewLoading(true);
    try {
      const resp = await agentApi.previewIntake({
        title: title.trim(),
        description: description.trim(),
        language: reportLang,
      });
      const p = resp.preview;
      if (p.category && CATEGORIES.includes(p.category)) setCategory(p.category);
      if (p.brand) setBrand(p.brand.slice(0, 80));
      if (p.colors?.length) setColorsText(p.colors.filter((color) => color.length <= 24).slice(0, 6).join(', '));
      if (p.material) setMaterial(p.material.slice(0, 80));
      if (p.hasPersonalDocs) setSensitiveFlag(true);
      const caption = p.aiCaption;
      if (caption) {
        setAiCaption(caption);
        setTitle((previous) => previous.trim() ? previous : caption.slice(0, 140));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI preview failed.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const goToStep = (nextStep: ReportStep) => {
    if (isSubmitting || nextStep === step) return;
    if (nextStep > step) {
      if (title.trim().length < 2 || description.trim().length < 4) {
        setStep(1);
        setError('Enter a title of at least 2 characters and a description of at least 4 characters.');
        return;
      }
      if (colors.length > 6 || colors.some((color) => color.length > 24)) {
        setStep(1);
        setError('Enter up to six colors, each no longer than 24 characters.');
        return;
      }
      if (nextStep === 3 && !validCoordinates) {
        setStep(2);
        setError('Choose a pin on the map or enter a valid latitude and longitude.');
        return;
      }
      if (nextStep === 3) {
        if (address.trim().length < 2) {
          setStep(2);
          setError('Enter a landmark or general area of at least 2 characters.');
          return;
        }
        const time = Date.parse(timestamp);
        if (!Number.isFinite(time) || time < 0 || time >= Date.now() + 300_000) {
          setStep(2);
          setError('Enter a valid date and time in the past.');
          return;
        }
      }
    }
    const session = speechRef.current;
    speechRef.current = null;
    session?.abort();
    setIsListening(false);
    setError(null);
    setStep(nextStep);
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step !== 3 || isSubmitting) return;
    const privateClues = [...new Set(secretClues.split('\n').map((line) => line.trim()).filter(Boolean))];
    if (type === 'found' && privateClues.length === 0) {
      setError('Add at least one private clue the owner would know.');
      return;
    }

    if (privateClues.length > 8 || privateClues.some((clue) => clue.length < 4 || clue.length > 240)) {
      setError('Use up to eight clues, with 4 to 240 characters per clue.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const report = {
        type,
        title: title.trim(),
        description: description.trim(),
        language: reportLang,
        category,
        brand: brand.trim(),
        material: material.trim(),
        colors,
        location: { lat, lng, address: address.trim(), radiusMeters },
        holdingLocation: type === 'found' ? holdingLocation : undefined,
        timestamp: new Date(timestamp).toISOString(),
        images,
        privateClues,
        sensitiveFlag,
      };
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(report)));
      const fingerprint = btoa(String.fromCharCode(...new Uint8Array(hash)));
      const caseId = attemptIds.current.get(fingerprint) ?? crypto.randomUUID();
      attemptIds.current.set(fingerprint, caseId);
      const { case: newCase } = await agentApi.submitCase({ caseId, ...report });
      onSubmitComplete(newCase);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open case file.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-8">
      <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Open a New Case File
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Add an item description, a location, and any private verification clues.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      {/* Report Type Segmented Selector */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#121A32] p-1 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setType('lost')}
            aria-pressed={type === 'lost'}
            disabled={isSubmitting}
            className={`px-4 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              type === 'lost'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            I Lost Something
          </button>
          <button
            type="button"
            onClick={() => setType('found')}
            aria-pressed={type === 'found'}
            disabled={isSubmitting}
            className={`px-4 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              type === 'found'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            I Found Something
          </button>
        </div>

        {/* Step Indicator */}
        <nav aria-label="Report steps" className="flex flex-wrap items-center gap-3 text-xs font-mono">
          {([1, 2, 3] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => goToStep(s)}
              aria-current={step === s ? 'step' : undefined}
              disabled={isSubmitting}
              className={`cursor-pointer ${
                step === s
                  ? 'text-amber-800 dark:text-amber-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {s}. {STEPS[s - 1]}
            </button>
          ))}
        </nav>
      </div>

      {error && (
        <div role="alert" className="mt-5 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <p className="sr-only" role="status">{isSubmitting ? 'Saving report.' : ''}</p>

      <form onSubmit={handleFinalSubmit} className="mt-6 space-y-4">
        <h2
          ref={stepHeadingRef}
          tabIndex={-1}
          className="scroll-mt-24 font-display text-lg font-semibold text-slate-900 dark:text-white"
        >
          Step {step} of {STEPS.length}. {STEPS[step - 1]}
        </h2>
        {step === 1 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-6">
            {/* Photo Upload + Camera Capture */}
            <div>
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Photos (up to 4)
                </p>
                <p id="report-photos-hint" className="text-xs text-slate-600 dark:text-slate-400">
                  Photos stay private. Avoid photographing personal information.
                </p>
              </div>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {images.map((src, i) => (
                  <div
                    key={i}
                    className="relative h-28 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700"
                  >
                    <img src={src} alt={`Upload ${i + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-950/80 text-white flex items-center justify-center cursor-pointer"
                      aria-label={`Remove photo ${i + 1}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {images.length < 4 && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-describedby="report-photos-hint"
                    className="h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-500 flex flex-col items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <Upload className="w-4 h-4" />
                      <Camera className="w-4 h-4" />
                    </div>
                    <span>Upload / Camera</span>
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {/* Title & Language */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="report-title" className="block text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                  Item Title
                </label>
                <input
                  id="report-title"
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    type === 'lost'
                      ? 'e.g., Navy blue canvas backpack'
                      : 'e.g., Brown leather wallet found near library'
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="report-language" className="block text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                  Report Language
                </label>
                <select
                  id="report-language"
                  value={reportLang}
                  onChange={(e) => setReportLang(e.target.value as LanguageCode)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="en" lang="en">English</option>
                  <option value="hi" lang="hi">हिन्दी</option>
                  <option value="te" lang="te">తెలుగు</option>
                </select>
              </div>
            </div>

            {/* Description + Voice Dictation */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="report-description" className="text-sm font-semibold text-slate-900 dark:text-white">
                  Description (Voice or Text)
                </label>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    isListening
                      ? 'bg-red-700 text-white'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
                  }`}
                >
                  {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {isListening ? 'Stop dictation' : 'Speak report'}
                </button>
              </div>
              <span className="sr-only" role="status">{isListening ? 'Listening for dictation.' : ''}</span>
              <textarea
                id="report-description"
                rows={4}
                required
                minLength={4}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe where it was last seen and any visible features, brand, or color."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            {/* Instant Low-Latency AI Preview */}
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  Instant AI Intake Preview (Low-Latency)
                </p>
                <p role="status" className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isPreviewLoading
                    ? 'Scanning the report.'
                    : aiCaption || 'Preview suggested category, colors, brand, and material before submitting.'}
                </p>
              </div>
              <button
                type="button"
                disabled={isPreviewLoading}
                onClick={runInstantAiPreview}
                className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {isPreviewLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Scanning...
                  </>
                ) : (
                  'Run Fast AI Preview'
                )}
              </button>
            </div>

            {/* Editable Extracted Public Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="report-category" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Category
                </label>
                <select
                  id="report-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="report-brand" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Brand
                </label>
                <input
                  type="text"
                  id="report-brand"
                  maxLength={80}
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g., Bellroy, Apple"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="report-colors" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Colors
                </label>
                <input
                  type="text"
                  id="report-colors"
                  value={colorsText}
                  onChange={(e) => setColorsText(e.target.value)}
                  placeholder="Navy, Black"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="report-material" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Material
                </label>
                <input
                  type="text"
                  id="report-material"
                  maxLength={80}
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                  placeholder="Canvas, Leather"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Next: Pin Location &amp; Time
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                {type === 'lost' ? 'Where did you last see it?' : 'Where did you find it?'}
              </h3>
              <p id="report-coordinates-hint" className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Enter coordinates or select a point on the map. The public listing shows only an approximate location.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="report-latitude" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Latitude
                  </label>
                  <input
                    id="report-latitude"
                    type="number"
                    inputMode="decimal"
                    min={-90}
                    max={90}
                    step="any"
                    required
                    value={latitude}
                    onChange={(event) => setLatitude(event.target.value)}
                    aria-describedby="report-coordinates-hint"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="report-longitude" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Longitude
                  </label>
                  <input
                    id="report-longitude"
                    type="number"
                    inputMode="decimal"
                    min={-180}
                    max={180}
                    step="any"
                    required
                    value={longitude}
                    onChange={(event) => setLongitude(event.target.value)}
                    aria-describedby="report-coordinates-hint"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="mt-3">
                <LeafletMap
                  center={pin ?? CAMPUS_CENTER}
                  zoom={15}
                  mode="picker"
                  pickerPosition={pin}
                  pickerRadiusMeters={radiusMeters}
                  onPickLocation={pickLocation}
                  className="h-72 w-full rounded-xl overflow-hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="report-address" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Landmark or general area
                </label>
                <input
                  type="text"
                  id="report-address"
                  required
                  minLength={2}
                  maxLength={240}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g., Central Campus Plaza"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="report-time" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  About when?
                </label>
                <input
                  id="report-time"
                  type="datetime-local"
                  required
                  value={timestamp}
                  onChange={(e) => setTimestamp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="report-radius" className="font-medium text-slate-600 dark:text-slate-300">
                  Uncertainty radius
                </label>
                <span aria-hidden="true" className="font-mono font-semibold text-amber-800 dark:text-amber-400 tabular-nums">
                  {radiusMeters} m
                </span>
              </div>
              <input
                id="report-radius"
                type="range"
                aria-valuetext={`${radiusMeters} meters`}
                min={100}
                max={2500}
                step={50}
                value={radiusMeters}
                onChange={(e) => setRadiusMeters(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>

            {type === 'found' && (
              <div>
                <label htmlFor="report-holding-location" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Where is the item being held safely?
                </label>
                <select
                  id="report-holding-location"
                  value={holdingLocation}
                  onChange={(e) => setHoldingLocation(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                >
                  <option value="with finder">With me (Safe Public Meetup via Foundly)</option>
                  {collectionPoints.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      Dropped at: {cp.name} ({cp.address})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Next: Review &amp; Private Clues
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-5">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
              <label htmlFor="report-clues" className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                Private verification clues {type === 'found' ? '(required)' : '(optional)'}
              </label>
              <p id="report-clues-hint" className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Give a short, specific answer only the owner would know. Enter up to eight clues, one per line.
                Clues stay private and help Foundly verify ownership.
              </p>
              <textarea
                id="report-clues"
                rows={3}
                required={type === 'found'}
                disabled={isSubmitting}
                aria-describedby="report-clues-hint"
                value={secretClues}
                onChange={(e) => setSecretClues(e.target.value)}
                placeholder="e.g., Green dinosaur keychain inside the front pocket"
                className="mt-3 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={sensitiveFlag}
                disabled={isSubmitting}
                onChange={(e) => setSensitiveFlag(e.target.checked)}
                className="mt-1 accent-amber-500"
              />
              <span className="text-sm text-slate-700 dark:text-slate-300">
                <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                  Flag this report as sensitive
                </strong>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Flag reports that include a face, identity document, or other personal information.
                </span>
              </span>
            </label>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-sm space-y-1">
              <p lang={reportLang} className="font-semibold text-slate-900 dark:text-white">{title}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {type.toUpperCase()} · {category} · {brand || 'Unbranded'} · {address.trim() || 'Selected location'} ({radiusMeters} m)
              </p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => goToStep(2)}
                disabled={isSubmitting}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 disabled:opacity-60 cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving report…
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Submit report
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
};
