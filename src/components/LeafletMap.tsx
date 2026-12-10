import React, { useCallback, useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.heat';

export interface MapMarkerItem {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  tone?: 'lost' | 'found' | 'point' | 'match';
  radiusMeters?: number;
}

interface LeafletMapProps {
  center: [number, number];
  zoom?: number;
  markers?: MapMarkerItem[];
  mode?: 'markers' | 'picker' | 'heatmap';
  pickerPosition?: [number, number];
  pickerRadiusMeters?: number;
  heatPoints?: Array<[number, number, number]>;
  onPickLocation?: (lat: number, lng: number) => void;
  onSelectMarker?: (id: string) => void;
  className?: string;
}

const NO_MARKERS: MapMarkerItem[] = [];
const NO_HEAT_POINTS: Array<[number, number, number]> = [];

function getMarkerColor(tone?: MapMarkerItem['tone']) {
  switch (tone) {
    case 'lost':
      return '#F97316';
    case 'found':
      return '#10B981';
    case 'point':
      return '#FFB020';
    case 'match':
      return '#38BDF8';
    default:
      return '#FFB020';
  }
}

export const LeafletMap: React.FC<LeafletMapProps> = ({
  center,
  zoom = 15,
  markers = NO_MARKERS,
  mode = 'markers',
  pickerPosition,
  pickerRadiusMeters = 300,
  heatPoints = NO_HEAT_POINTS,
  onPickLocation,
  onSelectMarker,
  className = 'h-72 w-full rounded-xl overflow-hidden',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const heatLayerRef = useRef<L.Layer | null>(null);
  const [centerLat, centerLng] = center;
  const [pinLat, pinLng] = pickerPosition ?? [];

  const pickLocation = useCallback((point: L.LatLng) => {
    const { lat, lng } = point.wrap();
    onPickLocation?.(Number(lat.toFixed(5)), Number(lng.toFixed(5)));
  }, [onPickLocation]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      scrollWheelZoom: false,
      zoomAnimation: animate,
      fadeAnimation: animate,
      markerZoomAnimation: animate,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Force resize pass after mount for flex/modal containers
    const timer = window.setTimeout(() => map.invalidateSize(), 180);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      heatLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const viewZoom = mode === 'picker' ? map.getZoom() : zoom;
    map.setView([centerLat, centerLng], viewZoom, { animate: false });
  }, [centerLat, centerLng, mode, zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== 'picker') return;

    const handleClick = (e: L.LeafletMouseEvent) => pickLocation(e.latlng);
    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [mode, pickLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (heatLayerRef.current) {
      map.removeLayer(heatLayerRef.current);
      heatLayerRef.current = null;
    }

    if (mode === 'picker') {
      if (pinLat === undefined || pinLng === undefined) return;
      L.circle([pinLat, pinLng], {
        radius: pickerRadiusMeters,
        color: '#FFB020',
        fillColor: '#FFB020',
        fillOpacity: 0.16,
        weight: 2,
      }).addTo(group);

      L.circleMarker([pinLat, pinLng], {
        radius: 8,
        color: '#0B1020',
        weight: 2,
        fillColor: '#FFB020',
        fillOpacity: 1,
      }).addTo(group);
      return;
    }

    if (mode === 'heatmap' && heatPoints.length > 0) {
      const heatFn = (L as unknown as { heatLayer?: (pts: Array<[number, number, number]>, opts: Record<string, unknown>) => L.Layer }).heatLayer;
      if (typeof heatFn === 'function') {
        const layer = heatFn(heatPoints, {
          radius: 30,
          blur: 22,
          maxZoom: 17,
          gradient: { 0.25: '#38BDF8', 0.55: '#FFB020', 0.85: '#F97316', 1.0: '#EF4444' },
        });
        layer.addTo(map);
        heatLayerRef.current = layer;
      }
    }

    for (const m of markers) {
      const color = getMarkerColor(m.tone);
      if (m.radiusMeters && m.radiusMeters > 0 && mode === 'markers') {
        L.circle([m.lat, m.lng], {
          radius: m.radiusMeters,
          color,
          fillColor: color,
          fillOpacity: 0.1,
          weight: 1,
        }).addTo(group);
      }

      const dot = document.createElement('span');
      dot.className = 'absolute inset-1 rounded-full border-2 border-slate-950';
      dot.style.backgroundColor = color;
      const marker = L.marker([m.lat, m.lng], {
        title: m.title,
        icon: L.divIcon({ className: 'map-result-marker', html: dot, iconSize: [24, 24] }),
      });

      const popupEl = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = m.title;
      popupEl.appendChild(strong);
      if (m.subtitle) {
        const sub = document.createElement('div');
        sub.style.fontSize = '12px';
        sub.style.marginTop = '2px';
        sub.style.opacity = '0.85';
        sub.textContent = m.subtitle;
        popupEl.appendChild(sub);
      }

      if (onSelectMarker) {
        marker.on('click', () => onSelectMarker(m.id));
        marker.on('keydown', (event: L.LeafletKeyboardEvent) => {
          const { key } = event.originalEvent;
          if (key !== 'Enter' && key !== ' ') return;
          event.originalEvent.preventDefault();
          onSelectMarker(m.id);
        });
      } else {
        marker.bindPopup(popupEl);
      }
      marker.addTo(group);
      marker.getElement()?.setAttribute('aria-label', m.title);
    }
  }, [markers, mode, pinLat, pinLng, pickerRadiusMeters, heatPoints, onSelectMarker]);

  return (
    <>
      <div
        ref={containerRef}
        role="region"
        aria-label={mode === 'picker' ? 'Report location map' : 'OpenStreetMap'}
        aria-describedby={mode === 'picker' ? 'map-picker-help' : undefined}
        className={`border border-slate-200 dark:border-slate-800 ${className}`}
      />
      {mode === 'picker' && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p id="map-picker-help" className="text-xs text-slate-600 dark:text-slate-400">
            Select a point on the map, or focus the map and pan with the arrow keys to use its center.
          </p>
          <button
            type="button"
            onClick={() => {
              if (mapRef.current) pickLocation(mapRef.current.getCenter());
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            Use map center
          </button>
        </div>
      )}
    </>
  );
};
