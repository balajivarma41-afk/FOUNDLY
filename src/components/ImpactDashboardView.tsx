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
import { Award, Flame, Loader2, Sparkles, TrendingUp } from 'lucide-react';
import type { CaseFile, PreventionTip, UserProfile } from '../types/foundly.ts';
import { agentApi } from '../services/agentApi.ts';
import { LeafletMap } from './LeafletMap.tsx';

interface ImpactDashboardViewProps {
  cases: CaseFile[];
  leaderboard: UserProfile[];
  preventionTips: PreventionTip[];
  onUpdateTips: (tips: PreventionTip[]) => void;
}

export const ImpactDashboardView: React.FC<ImpactDashboardViewProps> = ({
  cases,
  leaderboard,
  preventionTips,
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
    const privacyMasked = cases.filter((c) => c.sensitiveFlag).length;
    const recoveryRate = total > 0 ? `${Math.round((closed / total) * 100)}%` : '—';
    return { total, closed, activeWatch, privacyMasked, recoveryRate };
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
    const buckets = new Map<string, { label: string; reported: number; recovered: number }>();
    const sorted = [...cases].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    for (const c of sorted) {
      const d = new Date(c.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const label = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      const cur = buckets.get(key) || { label, reported: 0, recovered: 0 };
      cur.reported += 1;
      if (c.status === 'closed') cur.recovered += 1;
      buckets.set(key, cur);
    }
    return Array.from(buckets.values()).slice(-7);
  }, [cases]);

  const heatPoints = useMemo<Array<[number, number, number]>>(
    () =>
      cases.map((c) => [
        c.location.lat,
        c.location.lng,
        c.type === 'lost' ? 0.95 : 0.65,
      ]),
    [cases]
  );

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
      const topAddresses = Array.from(new Set(cases.map((c) => c.location.address))).slice(0, 6);
      const summary =
        cases.length > 0
          ? `Total cases: ${cases.length}. Top categories: ${categoryData
              .map((c) => `${c.name} (${c.count})`)
              .join(', ')}. Active hotspots: ${topAddresses.join(', ')}.`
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
          Live recovery funnel, hotspot heatmap, Gemini-generated prevention insights, and Good Samaritan Karma rankings.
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
            value: String(stats.privacyMasked),
            sub: 'Sensitive photos masked automatically',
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
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              No case data yet — submit a report to populate funnel metrics.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="value" fill="#FFB020" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Top Item Categories
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Active reports grouped by AI intake taxonomy
          </p>
          {categoryData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              No categories recorded yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <YAxis dataKey="name" type="category" width={78} tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" fill="#38BDF8" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-500" />
            Daily Report &amp; Recovery Volume
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Live case intake vs. closed handoffs by day
          </p>
          {activityTrend.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              Daily activity chart will populate as cases are filed.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activityTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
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
                    stroke="#FFB020"
                    fill="#FFB020"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="recovered"
                    name="Recovered"
                    stroke="#10B981"
                    fill="#10B981"
                    fillOpacity={0.22}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Hotspot Heatmap + Karma Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-500" />
                Loss Hotspot Heatmap
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live spatial density of reported lost and found locations
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">{cases.length} pins</span>
          </div>
          <LeafletMap
            center={mapCenter}
            zoom={15}
            mode="heatmap"
            heatPoints={heatPoints}
            markers={cases.map((c) => ({
              id: c.id,
              lat: c.location.lat,
              lng: c.location.lng,
              title: c.title,
              subtitle: c.location.address,
              tone: c.type,
            }))}
            className="h-80 w-full rounded-xl overflow-hidden"
          />
        </div>

        {/* Good Samaritan Karma Leaderboard */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" />
                Good Samaritan Leaderboard
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Karma points &amp; earned honesty badges
              </p>
            </div>
          </div>

          {leaderboard.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No community rankings recorded yet. Return an item through Safe Handoff to earn Good Samaritan Karma.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {[...leaderboard]
                .sort((a, b) => b.karma - a.karma)
                .map((member, idx) => (
                  <div key={member.uid} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400 w-6 tabular-nums">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {member.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {member.badges.join(' · ') || 'Foundly Member'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                        {member.karma} pts
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {member.itemsReturned} returned
                      </p>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Gemini AI Prevention Tips */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              AI Prevention Tips Generated from Live Data
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Synthesized by Gemini from live hotspot clusters and category drop patterns
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingTips}
            onClick={handleRefreshTips}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {refreshingTips ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Regenerate Tips with Gemini
          </button>
        </div>

        {tipsError && <p className="text-xs text-red-500">{tipsError}</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {preventionTips.map((tip, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1428] p-4 space-y-2"
            >
              <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">{tip.category}</p>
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
