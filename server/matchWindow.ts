import type { CaseFile } from '../src/types/foundly.ts';

export const MAX_MATCH_DISTANCE_METERS = 20_000;
const DAY_MS = 86_400_000;
const MATCH_WINDOW_DAYS = 30;
const EARTH_RADIUS_METERS = 6_371_000;
const DEGREE = Math.PI / 180;

export function matchWindow(report: Pick<CaseFile, 'type' | 'timestamp' | 'location'>) {
  const when = Date.parse(report.timestamp);
  if (!Number.isFinite(when)) return null;
  const start = report.type === 'found' ? when - MATCH_WINDOW_DAYS * DAY_MS : when;
  const end = report.type === 'found' ? when : when + MATCH_WINDOW_DAYS * DAY_MS;
  const { lat, lng } = report.location;
  const angle = MAX_MATCH_DISTANCE_METERS / EARTH_RADIUS_METERS;
  const latDelta = angle / DEGREE;
  const minLat = Math.max(-90, lat - latDelta);
  const maxLat = Math.min(90, lat + latDelta);

  let longitudeRanges: Array<[number, number]> = [[-180, 180]];
  if (minLat > -90 && maxLat < 90) {
    const delta = Math.asin(Math.sin(angle) / Math.cos(lat * DEGREE)) / DEGREE;
    const minLng = lng - delta;
    const maxLng = lng + delta;
    if (minLng < -180) {
      longitudeRanges = [[-180, maxLng], [minLng + 360, 180]];
    } else if (maxLng > 180) {
      longitudeRanges = [[minLng, 180], [-180, maxLng - 360]];
    } else {
      longitudeRanges = [[minLng, maxLng]];
    }
  }
  return {
    minTimestamp: new Date(start).toISOString(), maxTimestamp: new Date(end).toISOString(),
    minLat, maxLat, longitudeRanges,
  };
}
