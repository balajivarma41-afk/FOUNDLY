import React, { useEffect, useRef } from 'react';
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
  pickerRadiusMeters?: number;
  heatPoints?: Array<[number, number, number]>;
  onPickLocation?: (lat: number, lng: number) => void;
  onSelectMarker?: (id: string) => void;
  className?: string;
}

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
  markers = [],
  mode = 'markers',
  pickerRadiusMeters = 300,
  heatPoints = [],
  onPickLocation,
  onSelectMarker,
  className = 'h-72 w-full rounded-xl overflow-hidden',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const heatLayerRef = useRef<L.Layer | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      scrollWheelZoom: false,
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
    map.setView(center, zoom, { animate: true });
  }, [center[0], center[1], zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (mode === 'picker' && onPickLocation) {
        onPickLocation(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
      }
    };
    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [mode, onPickLocation]);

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
      const [lat, lng] = center;
      L.circle([lat, lng], {
        radius: pickerRadiusMeters,
        color: '#FFB020',
        fillColor: '#FFB020',
        fillOpacity: 0.16,
        weight: 2,
      }).addTo(group);

      L.circleMarker([lat, lng], {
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

      const circle = L.circleMarker([m.lat, m.lng], {
        radius: m.tone === 'point' ? 9 : 7,
        color: '#0B1020',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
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

      circle.bindPopup(popupEl);
      if (onSelectMarker) {
        circle.on('click', () => onSelectMarker(m.id));
      }
      circle.addTo(group);
    }
  }, [markers, mode, center[0], center[1], pickerRadiusMeters, heatPoints, onSelectMarker]);

  return (
    <div
      ref={containerRef}
      className={`border border-slate-200 dark:border-slate-800 ${className}`}
      aria-label="Interactive OpenStreetMap view"
    />
  );
};
