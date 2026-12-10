import type { CaseType } from '../types/foundly.ts';

export type Route =
  | { view: 'landing' | 'cases' | 'browse' | 'impact' | 'points' | 'admin' }
  | { view: 'report'; type: CaseType }
  | { view: 'case_detail'; caseId: string }
  | { view: 'verify'; matchId: string }
  | { view: 'handoff'; handoffId: string };

export function readRoute(path: string): Route {
  const [page, value, extra] = path.replace(/^\/|\/$/g, '').split('/');
  if (extra !== undefined) return { view: 'landing' };
  if (value === undefined) {
    if (page === 'cases' || page === 'browse' || page === 'impact' || page === 'points' || page === 'admin') {
      return { view: page };
    }
    return { view: 'landing' };
  }
  if (page === 'report' && (value === 'lost' || value === 'found')) return { view: 'report', type: value };
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) return { view: 'landing' };
  if (page === 'cases') return { view: 'case_detail', caseId: value };
  if (page === 'verify') return { view: 'verify', matchId: value };
  if (page === 'handoff') return { view: 'handoff', handoffId: value };
  return { view: 'landing' };
}

export function routePath(route: Route): string {
  switch (route.view) {
    case 'landing': return '/';
    case 'report': return '/report/' + route.type;
    case 'case_detail': return '/cases/' + route.caseId;
    case 'verify': return '/verify/' + route.matchId;
    case 'handoff': return '/handoff/' + route.handoffId;
    default: return '/' + route.view;
  }
}
