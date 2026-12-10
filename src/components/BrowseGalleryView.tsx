import React, { useMemo, useState } from 'react';
import {
  Grid3X3,
  Map as MapIcon,
  MapPin,
  Search,
} from 'lucide-react';
import type { CaseFile } from '../types/foundly.ts';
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
  const publicCases = useMemo(() => cases.filter((item) => item.visibility === 'public'), [cases]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    publicCases.forEach((item) => set.add(item.category));
    return Array.from(set);
  }, [publicCases]);

  const indexedCases = useMemo(() => publicCases.map((item) => ({
    item,
    distanceKm: haversineDistanceMeters(...CAMPUS_CENTER, item.location.lat, item.location.lng) / 1000,
    text: [
      item.title, item.description, item.translatedDescriptionEN, item.category, item.brand,
      item.material, ...item.colors, item.location.address,
    ].join(' ').toLowerCase(),
  })), [publicCases]);

  const filtered = useMemo(() => {
    const terms = queryText.toLowerCase().split(/\s+/).filter(Boolean);
    return indexedCases
      .filter(({ item, distanceKm, text }) =>
        (typeFilter === 'all' || item.type === typeFilter) &&
        (categoryFilter === 'All' || item.category === categoryFilter) &&
        distanceKm <= maxRadiusKm &&
        terms.every((term) => text.includes(term))
      )
      .map(({ item }) => item);
  }, [indexedCases, typeFilter, categoryFilter, maxRadiusKm, queryText]);

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Public Lost &amp; Found Gallery
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Search public reports by item details or approximate location.
          </p>
        </div>

        <div role="group" aria-label="Results view" className="inline-flex rounded-lg bg-slate-100 dark:bg-[#121A32] p-1 border border-slate-200 dark:border-slate-800 self-start">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-pressed={viewMode === 'grid'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              viewMode === 'grid'
                ? 'bg-white dark:bg-[#1D2847] text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            Gallery
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            aria-pressed={viewMode === 'map'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              viewMode === 'map'
                ? 'bg-white dark:bg-[#1D2847] text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            Map View
          </button>
        </div>
      </div>

      {/* Search and filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 space-y-4">
        <div role="search">
          <label htmlFor="browse-search" className="block text-sm font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
            Search listings
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-600 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="browse-search"
              type="search"
              value={queryText}
              onChange={(event) => setQueryText(event.target.value)}
              placeholder="e.g., navy bag or white earbuds"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Report type" className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-[#0B1020] p-1">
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
                  aria-pressed={typeFilter === k}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    typeFilter === k
                      ? 'bg-white dark:bg-[#1A2542] text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <label htmlFor="browse-category" className="sr-only">Item category</label>
            <select
              id="browse-category"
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

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
            <label htmlFor="browse-radius">
              Distance from campus <span aria-hidden="true">≤ {maxRadiusKm} km</span>
            </label>
            <input
              id="browse-radius"
              type="range"
              aria-valuetext={`Within ${maxRadiusKm} kilometers`}
              min={1}
              max={10}
              value={maxRadiusKm}
              onChange={(e) => setMaxRadiusKm(Number(e.target.value))}
              className="w-28 accent-amber-500"
            />
            <span role="status" className="font-mono tabular-nums">{filtered.length} shown</span>
          </div>
        </div>

      </div>

      <h2 className="sr-only">Search results</h2>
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
          onSelectMarker={onOpenCase}
          className="h-[540px] w-full rounded-xl overflow-hidden"
        />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] py-16 text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            No matching items within this filter
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Try a different search, distance, or category.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filtered.map((item) => {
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
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                      <span>
                        {item.caseNumber} · {item.category}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 group-hover:text-amber-800 dark:group-hover:text-amber-400">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {item.translatedDescriptionEN || item.description}
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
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
