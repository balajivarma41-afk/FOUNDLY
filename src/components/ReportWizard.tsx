import React, { useState, useRef } from 'react';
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
import { uploadCaseImageToStorage } from '../services/firestoreSync.ts';
import { compressImageFile } from '../utils/sound.ts';
import { LeafletMap } from './LeafletMap.tsx';

interface ReportWizardProps {
  initialType: CaseType;
  lang: LanguageCode;
  collectionPoints: CollectionPoint[];
  onCancel: () => void;
  onSubmitComplete: (
    newCase: CaseFile,
    intakeSummary: {
      modelUsed: string;
      confidence: number;
      secretVaultCount: number;
      embeddingDimensions: number;
      sensitiveRegionCount: number;
    }
  ) => Promise<void>;
  currentUserUid: string;
  currentUserName: string;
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

export const ReportWizard: React.FC<ReportWizardProps> = ({
  initialType,
  lang,
  collectionPoints,
  onCancel,
  onSubmitComplete,
  currentUserUid,
  currentUserName,
}) => {
  const [type, setType] = useState<CaseType>(initialType);
  const [step, setStep] = useState<1 | 2 | 3>(1);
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
  const [translatedEN, setTranslatedEN] = useState('');
  const [lat, setLat] = useState(37.8719);
  const [lng, setLng] = useState(-122.2585);
  const [address, setAddress] = useState('Central Campus Plaza');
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    const next: string[] = [...images];
    for (const file of Array.from(fileList)) {
      if (next.length >= 4) break;
      if (!file.type.startsWith('image/')) continue;
      try {
        const compressed = await compressImageFile(file);
        next.push(compressed);
      } catch {
        setError('Could not process one of the selected images.');
      }
    }
    setImages(next);
  };

  const toggleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Voice dictation is not supported in this browser. Type your description instead.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = reportLang === 'hi' ? 'hi-IN' : reportLang === 'te' ? 'te-IN' : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setIsListening(true);
      setError(null);
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setDescription((prev) => (prev ? `${prev} ${transcript}` : transcript));
          if (!title) {
            setTitle(transcript.slice(0, 64));
          }
        }
        setIsListening(false);
      };
      rec.onerror = () => {
        setIsListening(false);
      };
      rec.onend = () => {
        setIsListening(false);
      };
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const runInstantAiPreview = async () => {
    if (!title.trim() && !description.trim() && images.length === 0) {
      setError('Add a photo or short description first so Detective Foundly can inspect it.');
      return;
    }
    setError(null);
    setIsPreviewLoading(true);
    try {
      const resp = await agentApi.previewIntake({
        title: title.trim() || 'Item photo',
        description: description.trim() || 'Inspect uploaded image',
        language: reportLang,
        imageDataUrl: images[0],
      });
      const p = resp.preview;
      if (p.category) setCategory(p.category);
      if (p.brand) setBrand(p.brand);
      if (p.colors?.length) setColorsText(p.colors.join(', '));
      if (p.material) setMaterial(p.material);
      if (p.hasPersonalDocs) setSensitiveFlag(true);
      if (p.aiCaption) {
        setAiCaption(p.aiCaption);
        if (!title.trim()) setTitle(p.aiCaption.slice(0, 72));
      }
      if (p.translatedDescriptionEN) setTranslatedEN(p.translatedDescriptionEN);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI preview failed.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step !== 3 || isSubmitting) return;
    if (title.trim().length < 2 || description.trim().length < 4) {
      setError('Please provide a clear title and description (at least 4 characters).');
      return;
    }
    const itemDate = new Date(timestamp);
    if (Number.isNaN(itemDate.getTime())) {
      setError('Enter a valid date and time for the item.');
      setStep(2);
      return;
    }
    setError(null);
    setIsSubmitting(true);

    const caseId = `case-${Date.now().toString(36)}`;
    const caseNumber = `CASE-${Math.floor(1070 + Math.random() * 890)}`;
    const parsedSecrets = secretClues
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      let intakeSummary = {
        modelUsed: 'gemini-4-hydrogen + gemini-embedding-2',
        confidence: 90,
        secretVaultCount: parsedSecrets.length,
        embeddingDimensions: 768,
        sensitiveRegionCount: sensitiveFlag ? 1 : 0,
      };
      let extractedCategory = category;
      let extractedBrand = brand || 'Unbranded';
      let extractedMaterial = material || 'Mixed';
      let extractedColors = colorsText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      let finalSensitive = sensitiveFlag;
      let finalCaption = aiCaption || title.trim();
      let finalTranslated = translatedEN || description.trim();
      let keywords: string[] = [];

      try {
        const intakeResp = await agentApi.runIntake({
          caseId,
          type,
          title: title.trim(),
          description: description.trim(),
          language: reportLang,
          imageDataUrl: images[0],
          privateClues: parsedSecrets,
        });
        const ext = intakeResp.publicExtraction;
        extractedCategory = ext.category || category;
        extractedBrand = ext.brand || extractedBrand;
        extractedMaterial = ext.material || extractedMaterial;
        if (ext.colors?.length) extractedColors = ext.colors;
        finalSensitive = finalSensitive || ext.hasPersonalDocs;
        finalCaption = ext.aiCaption || finalCaption;
        finalTranslated = ext.translatedDescriptionEN || finalTranslated;
        keywords = ext.searchKeywords || [];
        intakeSummary = {
          modelUsed: intakeResp.modelUsed,
          confidence: ext.confidence,
          secretVaultCount: ext.secretVaultCount,
          embeddingDimensions: ext.embeddingDimensions,
          sensitiveRegionCount: ext.sensitiveRegionCount,
        };
      } catch (aiErr) {
        console.warn('Gemini intake fallback used:', aiErr);
        intakeSummary.modelUsed = 'Local fallback (Gemini unavailable)';
      }

      const uploadedUrls: string[] = [];
      if (!finalSensitive) {
        for (let idx = 0; idx < images.length; idx++) {
          const cloudUrl = await uploadCaseImageToStorage(currentUserUid, caseId, images[idx], idx);
          uploadedUrls.push(cloudUrl || images[idx]);
        }
      }

      const newCase: CaseFile = {
        id: caseId,
        caseNumber,
        type,
        ownerUid: currentUserUid,
        ownerName: currentUserName,
        visibility: 'public',
        status: 'open',
        title: title.trim(),
        description: description.trim(),
        translatedDescriptionEN: finalTranslated,
        category: extractedCategory,
        colors: extractedColors.length ? extractedColors : ['Unspecified'],
        brand: extractedBrand,
        material: extractedMaterial,
        imageUrls: uploadedUrls,
        sensitiveFlag: finalSensitive,
        sensitiveReason: finalSensitive
          ? 'Privacy Guard withheld photos from this public case.'
          : undefined,
        publicAttributes: {
          shape: 'Standard',
          size: 'Medium',
          condition: 'Reported',
          aiCaption: finalCaption,
        },
        location: {
          lat,
          lng,
          address: address.trim() || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          radiusMeters,
        },
        holdingLocation: type === 'found' ? holdingLocation : undefined,
        language: reportLang,
        timestamp: itemDate.toISOString(),
        createdAt: new Date().toISOString(),
        searchKeywords: keywords,
      };

      await onSubmitComplete(newCase, intakeSummary);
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
            Takes under 60 seconds. Detective Foundly starts investigating immediately on submit.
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
        <div className="flex items-center gap-3 text-xs font-mono">
          {[1, 2, 3].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStep(s as 1 | 2 | 3)}
              className={`cursor-pointer ${
                step === s
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              0{s}. {s === 1 ? 'Photo & Details' : s === 2 ? 'Map & Time' : 'Review & Vault'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-5 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form onSubmit={handleFinalSubmit} className="mt-6 space-y-6">
        {step === 1 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-6">
            {/* Photo Upload + Camera Capture */}
            <div>
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-slate-900 dark:text-white">
                  Photos (up to 4 · auto-compressed)
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Privacy Guard withholds flagged photos
                </span>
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
                      aria-label="Remove photo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {images.length < 4 && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-500 flex flex-col items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-amber-500 transition-colors cursor-pointer"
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
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>

            {/* Title & Language */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                  Item Title
                </label>
                <input
                  type="text"
                  required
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
                <label className="block text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                  Report Language
                </label>
                <select
                  value={reportLang}
                  onChange={(e) => setReportLang(e.target.value as LanguageCode)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="en">English (EN)</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                  <option value="te">తెలుగు (Telugu)</option>
                </select>
              </div>
            </div>

            {/* Description + Voice Dictation */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-sm font-semibold text-slate-900 dark:text-white">
                  Description (Voice or Text)
                </label>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    isListening
                      ? 'bg-red-500 text-white'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
                  }`}
                >
                  {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {isListening ? 'Listening...' : 'Speak Report'}
                </button>
              </div>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe where it was last seen, visible features, brand, or color. Speak in English, Hindi, or Telugu — Gemini translates automatically for cross-language matching."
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
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {aiCaption
                    ? `Here's what Detective Foundly sees: ${aiCaption}`
                    : 'Auto-extract category, colors, brand, material, and Privacy Guard status before submitting.'}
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
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Category
                </label>
                <select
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
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Brand
                </label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g., Bellroy, Apple"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Colors
                </label>
                <input
                  type="text"
                  value={colorsText}
                  onChange={(e) => setColorsText(e.target.value)}
                  placeholder="Navy, Black"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Material
                </label>
                <input
                  type="text"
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
                onClick={() => setStep(2)}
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
              <label className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-amber-500" />
                Click anywhere on the map to place the {type === 'lost' ? 'last-seen' : 'found'} pin
              </label>
              <div className="mt-3">
                <LeafletMap
                  center={[lat, lng]}
                  zoom={15}
                  mode="picker"
                  pickerRadiusMeters={radiusMeters}
                  onPickLocation={(newLat, newLng) => {
                    setLat(newLat);
                    setLng(newLng);
                  }}
                  className="h-72 w-full rounded-xl overflow-hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Landmark / Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g., Bancroft & Telegraph Bus Stop"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  About when?
                </label>
                <input
                  type="datetime-local"
                  value={timestamp}
                  onChange={(e) => setTimestamp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Uncertainty Radius
                </span>
                <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                  {radiusMeters}m
                </span>
              </div>
              <input
                type="range"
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
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Where is the item being held safely?
                </label>
                <select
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
                onClick={() => setStep(1)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (Number.isNaN(new Date(timestamp).getTime())) {
                    setError('Enter a valid date and time for the item.');
                    return;
                  }
                  setError(null);
                  setStep(3);
                }}
                className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Next: Secret Vault &amp; Submit
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-5">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Lock className="w-4 h-4 text-amber-500" />
                Secret-Detail Vault (Private · Never Shown Publicly)
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {type === 'found'
                  ? 'Add 1–3 hidden marks, stickers, contents, or scratches (one per line). Detective Foundly locks these server-side and uses them only to verify the true owner.'
                  : 'Optional: list private identifying details only you would know so Detective Foundly can verify matches faster.'}
              </p>
              <textarea
                rows={3}
                value={secretClues}
                onChange={(e) => setSecretClues(e.target.value)}
                placeholder={'Green dinosaur keychain inside pocket\nYellow Physics 7B notebook\nTiny scratch near bottom zipper'}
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
                  Withhold photos from the public case
                </strong>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Enable if any photo shows an ID card, passport, face, or financial card. Gemini Vision can also flag the first photo on submit.
                </span>
              </span>
            </label>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-sm space-y-1">
              <p className="font-semibold text-slate-900 dark:text-white">{title || 'Untitled item'}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {type.toUpperCase()} · {category} · {brand || 'Unbranded'} · {address} ({radiusMeters}m)
              </p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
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
                    Opening Case &amp; Running Stakeout...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Submit &amp; Dispatch Detective Foundly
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
