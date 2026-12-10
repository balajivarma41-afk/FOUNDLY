import React, { useMemo, useState } from 'react';
import {
  Grid3X3,
  Loader2,
  Map as MapIcon,
  MapPin,
  Search,
  Sparkles,
} from 'lucide-react';
import type { CaseFile } from '../types/foundly.ts';
import { agentApi } from '../services/agentApi.ts';
import { haversineDistanceMeters } from '../utils/scoring.ts';
import { ItemVisual } from './ItemVisual.tsx';
import { LeafletMap } from './LeafletMap.tsx';

interface BrowseGalleryViewProps {
  cases: CaseFile[];
  onOpenCase: (caseId: string) => void;
}

const CAMPUS_CENTER: [number, number] = [37.8719, -122.2595];

export const BrowseGalleryView: React.FC<BrowseGalleryViewProps> = ({ cases, onOpenCase }) => {
  const [queryText, setQueryText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState<'found' | 'lost' | 'all'>('found');
  const [maxRadiusKm, setMaxRadiusKm] = useState(5);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  const [semanticRanks, setSemanticRanks] = useState<Record<string, number> | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchInfo, setSearchInfo] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    cases.forEach((c) => set.add(c.category));
    return Array.from(set);
  }, [cases]);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const list = cases.filter((c) => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (categoryFilter !== 'All' && c.category !== categoryFilter) return false;
      const distKm =
        haversineDistanceMeters(CAMPUS_CENTER[0], CAMPUS_CENTER[1], c.location.lat, c.location.lng) /
        1000;
      if (distKm > maxRadiusKm) return false;

      if (!semanticRanks && q) {
        const haystack =
          `${c.title} ${c.description} ${c.translatedDescriptionEN || ''} ${c.category} ${c.brand} ${c.colors.join(' ')} ${c.location.address}`.toLowerCase();
        return haystack.includes(q);
      }
      return true;
    });

    if (semanticRanks) {
      return [...list].sort((a, b) => (semanticRanks[b.id] ?? 0) - (semanticRanks[a.id] ?? 0));
    }
    return list;
  }, [cases, typeFilter, categoryFilter, maxRadiusKm, queryText, semanticRanks]);

  const runSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryText.trim();
    if (!q) {
      setSemanticRanks(null);
      setSearchInfo(null);
      return;
    }
    setSearching(true);
    setSearchInfo(null);
    try {
      const resp = await agentApi.semanticSearch({
        query: q,
        cases: cases.map((c) => ({
          id: c.id,
          text: `${c.title}. ${c.translatedDescriptionEN || c.description}. ${c.category} ${c.brand} ${c.colors.join(' ')} ${c.material}`,
        })),
      });
      const rankMap: Record<string, number> = {};
      resp.ranked.forEach((r) => {
        rankMap[r.id] = r.score;
      });
      setSemanticRanks(rankMap);
      setSearchInfo(`Semantic vector ranking active (${resp.modelUsed})`);
    } catch {
      setSemanticRanks(null);
      setSearchInfo('Using instant local keyword filter.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Public Lost &amp; Found Gallery
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Sensitive IDs and bank cards are automatically masked by Privacy Guard. Secret vault details are never shown here.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#121A32] p-1 border border-slate-200 dark:border-slate-800 self-start">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              viewMode === 'grid'
                ? 'bg-white dark:bg-[#1D2847] text-slate-900 dark:text-white'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            Gallery
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              viewMode === 'map'
                ? 'bg-white dark:bg-[#1D2847] text-slate-900 dark:text-white'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            Map View
          </button>
        </div>
      </div>

      {/* Semantic Search Bar & Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 space-y-4">
        <form onSubmit={runSemanticSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value);
                if (!e.target.value.trim()) {
                  setSemanticRanks(null);
                  setSearchInfo(null);
                }
              }}
              placeholder='Try semantic search: "navy commuter bag near bus" or "white earbuds soda hall"'
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Semantic Search
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0B1020] p-1">
              {(
                [
                  ['found', 'Found Items'],
                  ['lost', 'Lost Reports'],
                  ['all', 'All'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTypeFilter(k)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    typeFilter === k
                      ? 'bg-white dark:bg-[#1A2542] text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Categories' : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>Radius: &le; {maxRadiusKm} km</span>
            <input
              type="range"
              min={1}
              max={10}
              value={maxRadiusKm}
              onChange={(e) => setMaxRadiusKm(Number(e.target.value))}
              className="w-28 accent-amber-500"
            />
            <span className="font-mono tabular-nums">{filtered.length} shown</span>
          </div>
        </div>

        {searchInfo && <p className="text-xs font-mono text-amber-600 dark:text-amber-400">{searchInfo}</p>}
      </div>

      {/* Grid vs Map View */}
      {viewMode === 'map' ? (
        <LeafletMap
          center={CAMPUS_CENTER}
          zoom={15}
          markers={filtered.map((c) => ({
            id: c.id,
            lat: c.location.lat,
            lng: c.location.lng,
            title: `${c.caseNumber}: ${c.title}`,
            subtitle: `${c.type.toUpperCase()} · ${c.location.address}`,
            tone: c.type,
            radiusMeters: c.location.radiusMeters,
          }))}
          onSelectMarker={(id) => onOpenCase(id)}
          className="h-[540px] w-full rounded-xl overflow-hidden"
        />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] py-16 text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            No matching items within this filter
          </p>
          <p className="mt-1 text-xs text-slate-500">Try widening the radius or switching category to All.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filtered.map((item) => {
            const semScore = semanticRanks?.[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenCase(item.id)}
                className="group text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] hover:border-amber-500/60 transition-colors cursor-pointer flex flex-col"
              >
                <ItemVisual item={item} className="h-40 w-full" />
                <div className="p-4 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        {item.caseNumber} · {item.category}
                      </span>
                      {semScore !== undefined && (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold tabular-nums">
                          {semScore}% rel
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 group-hover:text-amber-600 dark:group-hover:text-amber-400">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {item.translatedDescriptionEN || item.description}
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 truncate max-w-[75%]">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{item.location.address}</span>
                    </span>
                    <span className="capitalize font-mono">{item.status}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
