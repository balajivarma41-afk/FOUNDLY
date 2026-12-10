import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Flame, Loader2, Sparkles, TrendingUp } from 'lucide-react';
import type { CaseFile, PreventionTip } from '../types/foundly.ts';
import { agentApi } from '../services/agentApi.ts';
import { LeafletMap } from './LeafletMap.tsx';

interface ImpactDashboardViewProps {
  cases: CaseFile[];
  preventionTips: PreventionTip[];
  canRequestTips: boolean;
  onUpdateTips: (tips: PreventionTip[]) => void;
}

function DataTable({ title, columns, rows }: {
  title: string;
  columns: string[];
  rows: Array<[string, ...number[]]>;
}) {
  return (
    <details className="mt-3 rounded border border-slate-400 p-3 dark:border-slate-600">
      <summary className="cursor-pointer text-sm font-semibold">{title} data</summary>
      <table className="mt-2 w-full text-left text-sm">
        <caption className="sr-only">{title}</caption>
        <thead className="border-b border-slate-300 dark:border-slate-600">
          <tr>
            {columns.map((column) => <th scope="col" key={column} className="px-1 py-2">{column}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
          {rows.map(([label, ...counts]) => (
            <tr key={label}>
              <th scope="row" className="px-1 py-2 font-medium">{label}</th>
              {counts.map((count, index) => <td key={columns[index + 1]} className="px-1 py-2 tabular-nums">{count}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

const AXIS_TICK = { fontSize: 11, fill: 'currentColor' };

export const ImpactDashboardView: React.FC<ImpactDashboardViewProps> = ({
  cases,
  preventionTips,
  canRequestTips,
  onUpdateTips,
}) => {
  const [refreshingTips, setRefreshingTips] = useState(false);
  const [tipsError, setTipsError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const total = cases.length;
    const closed = cases.filter((c) => c.status === 'closed').length;
    const activeWatch = cases.filter(
      (c) => c.type === 'lost' && c.status !== 'closed' && c.status !== 'expired'
    ).length;
    const privacyFlagged = cases.filter((c) => c.sensitiveFlag).length;
    const recoveryRate = total > 0 ? `${Math.round((closed / total) * 100)}%` : '—';
    return { total, closed, activeWatch, privacyFlagged, recoveryRate };
  }, [cases]);

  const categoryData = useMemo(() => {
    const counts = new Map<string, number>();
    cases.forEach((c) => counts.set(c.category, (counts.get(c.category) ?? 0) + 1));
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
  }, [cases]);

  const funnelData = useMemo(() => {
    const total = cases.length;
    const matchedOrBeyond = cases.filter((c) =>
      ['matched', 'verifying', 'handoff', 'closed'].includes(c.status)
    ).length;
    const verifiedOrBeyond = cases.filter((c) => ['handoff', 'closed'].includes(c.status)).length;
    const closed = cases.filter((c) => c.status === 'closed').length;
    return [
      { stage: 'Reported', value: total },
      { stage: 'Matched', value: matchedOrBeyond },
      { stage: 'Verified', value: verifiedOrBeyond },
      { stage: 'Recovered', value: closed },
    ];
  }, [cases]);

  const activityTrend = useMemo(() => {
    const buckets = new Map<string, { date: string; label: string; reported: number; recovered: number }>();
    const sorted = [...cases].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    for (const c of sorted) {
      const d = new Date(c.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const label = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      const cur = buckets.get(key) || { date: key, label, reported: 0, recovered: 0 };
      cur.reported += 1;
      if (c.status === 'closed') cur.recovered += 1;
      buckets.set(key, cur);
    }
    return Array.from(buckets.values()).slice(-7);
  }, [cases]);

  const heatPoints = useMemo<Array<[number, number, number]>>(
    () =>
      cases.map((c) => [c.location.lat, c.location.lng, 1]),
    [cases]
  );

  const areaData = useMemo(() => {
    const counts = new Map<string, { lost: number; found: number }>();
    for (const { type, location } of cases) {
      const { lat, lng } = location;
      const area = `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lng).toFixed(2)}° ${lng < 0 ? 'W' : 'E'}`;
      const count = counts.get(area) ?? { lost: 0, found: 0 };
      count[type] += 1;
      counts.set(area, count);
    }
    return Array.from(counts, ([area, { lost, found }]) => ({ area, lost, found, total: lost + found }))
      .sort((left, right) => right.total - left.total);
  }, [cases]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (cases.length === 0) return [37.8716, -122.2605];
    const lat = cases.reduce((acc, c) => acc + c.location.lat, 0) / cases.length;
    const lng = cases.reduce((acc, c) => acc + c.location.lng, 0) / cases.length;
    return [lat, lng];
  }, [cases]);

  const handleRefreshTips = async () => {
    setRefreshingTips(true);
    setTipsError(null);
    try {
      const summary =
        cases.length > 0
          ? `Total cases: ${cases.length}. Top categories: ${categoryData
              .map((c) => `${c.name} (${c.count})`)
              .join(', ')}.`
          : 'Fresh campus lost-and-found deployment. Generate high-impact general campus loss prevention tips for electronics, bags, keys, and student IDs.';
      const resp = await agentApi.generatePreventionTips(summary);
      if (resp.tips?.length) {
        onUpdateTips(resp.tips);
      }
    } catch (err) {
      setTipsError(err instanceof Error ? err.message : 'Unable to refresh Gemini tips right now.');
    } finally {
      setRefreshingTips(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Impact &amp; Hotspot Intelligence
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Public report counts, recovery stages, and approximate locations.
        </p>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Recovery Rate',
            value: stats.recoveryRate,
            sub: `${stats.closed} of ${stats.total} cases closed`,
          },
          {
            label: 'Active Stakeouts',
            value: String(stats.activeWatch),
            sub: 'Open lost reports under live watch',
          },
          {
            label: 'Total Cases Indexed',
            value: String(stats.total),
            sub: 'Multilingual EN · HI · TE',
          },
          {
            label: 'Privacy Guard Protections',
            value: String(stats.privacyFlagged),
            sub: 'Cases flagged by Privacy Guard',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className="mt-1.5 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Recovery Pipeline Funnel
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Cases progressing through autonomous stages
          </p>
          {cases.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-600 dark:text-slate-400">
              No case data yet — submit a report to populate funnel metrics.
            </div>
          ) : (
            <div className="h-56 min-w-0 text-slate-700 dark:text-slate-300">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelData} aria-label="Recovery stages chart">
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="stage" tick={AXIS_TICK} />
                  <YAxis allowDecimals={false} tick={AXIS_TICK} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="value" fill="#A65C00" isAnimationActive={false} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          {cases.length > 0 && <DataTable title="Recovery stages" columns={['Stage', 'Reports']}
            rows={funnelData.map(({ stage, value }) => [stage, value])} />}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Top Item Categories
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Public reports by item category
          </p>
          {categoryData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-600 dark:text-slate-400">
              No categories recorded yet.
            </div>
          ) : (
            <div className="h-56 min-w-0 text-slate-700 dark:text-slate-300">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryData} layout="vertical" aria-label="Item categories chart">
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis type="number" allowDecimals={false} tick={AXIS_TICK} />
                  <YAxis dataKey="name" type="category" width={78} tick={AXIS_TICK} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" fill="#027A98" isAnimationActive={false} radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          {categoryData.length > 0 && <DataTable title="Item categories" columns={['Category', 'Reports']}
            rows={categoryData.map(({ name, count }) => [name, count])} />}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-500" />
            Daily Report &amp; Recovery Volume
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Closed reports grouped by the date the report was filed
          </p>
          {activityTrend.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-600 dark:text-slate-400">
              Daily activity chart will populate as cases are filed.
            </div>
          ) : (
            <div className="h-56 min-w-0 text-slate-700 dark:text-slate-300">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activityTrend} aria-label="Daily reports and recoveries chart">
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="label" tick={AXIS_TICK} />
                  <YAxis allowDecimals={false} tick={AXIS_TICK} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="reported"
                    name="Reported"
                    stroke="#A65C00"
                    fill="none"
                    strokeWidth={3}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="recovered"
                    name="Recovered"
                    stroke="#167B51"
                    fill="none"
                    strokeWidth={3}
                    strokeDasharray="5 4"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
          {activityTrend.length > 0 && (
            <>
              <p className="text-xs text-slate-600 dark:text-slate-400">Solid line: reported. Dashed line: recovered.</p>
              <DataTable title="Daily reports and recoveries" columns={['Report date', 'Reported', 'Recovered']}
                rows={activityTrend.map(({ date, reported, recovered }) => [date, reported, recovered])} />
            </>
          )}
        </div>
      </div>

      <section aria-labelledby="hotspot-title"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 space-y-3">
        <h2 id="hotspot-title" className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Flame className="w-4 h-4 text-amber-700 dark:text-amber-400" />
          Loss hotspot heatmap
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Public reports grouped by the approximate locations shown on listings.
        </p>
        {areaData.length ? (
          <>
            <DataTable title="Reports by approximate area" columns={['Area', 'Lost', 'Found', 'Total']}
              rows={areaData.map(({ area, lost, found, total }) => [area, lost, found, total])} />
            <LeafletMap
              center={mapCenter}
              zoom={15}
              mode="heatmap"
              heatPoints={heatPoints}
              className="h-80 w-full rounded-xl overflow-hidden"
            />
          </>
        ) : <p className="text-sm text-slate-600 dark:text-slate-400">No reported locations yet.</p>}
      </section>

      {/* Gemini AI Prevention Tips */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              AI Prevention Tips Generated from Live Data
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Suggestions based on report counts and item categories
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingTips || !canRequestTips}
            onClick={handleRefreshTips}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {refreshingTips ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Regenerate Tips with Gemini
          </button>
        </div>

        <p role="status" className="sr-only">{refreshingTips ? 'Generating prevention tips.' : ''}</p>
        {tipsError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{tipsError}</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {preventionTips.map((tip, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1428] p-4 space-y-2"
            >
              <p className="text-[11px] font-mono text-amber-800 dark:text-amber-400">{tip.category}</p>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{tip.title}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{tip.insight}</p>
              <p className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200">
                Tip: {tip.action}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
