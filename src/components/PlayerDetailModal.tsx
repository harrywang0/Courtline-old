import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GitCompare, Star, X } from 'lucide-react';
import { NBA_TEAMS } from '../data/nbaTeams';
import type { NBAPlayer, TrendMetricKey } from '../types/nba';
import {
  buildHistoricalFormSeries,
  getScopedStats,
  METRIC_LABELS,
  type HistoricalFormPoint,
} from '../utils/nbaAnalytics';
import { PlayerAvatar } from './PlayerAvatar';

interface PlayerDetailModalProps {
  player: NBAPlayer;
  seasonLabel: string;
  isLoadingDetails?: boolean;
  isDark: boolean;
  isFavorite: boolean;
  isCompared: boolean;
  onClose: () => void;
  onToggleFavorite: (playerId: string) => void;
  onAddToCompare: (playerId: string) => void;
}

const TREND_METRICS: TrendMetricKey[] = ['ppg', 'rpg', 'apg', 'fgPct', 'threePct', 'tsPct', 'per'];
const GAME_METRICS: { key: 'pts' | 'reb' | 'ast'; label: string }[] = [
  { key: 'pts', label: 'Points' },
  { key: 'reb', label: 'Rebounds' },
  { key: 'ast', label: 'Assists' },
];

export const PlayerDetailModal: React.FC<PlayerDetailModalProps> = ({
  player,
  seasonLabel,
  isLoadingDetails = false,
  isDark,
  isFavorite,
  isCompared,
  onClose,
  onToggleFavorite,
  onAddToCompare,
}) => {
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('ppg');
  const [gameMetric, setGameMetric] = useState<'pts' | 'reb' | 'ast'>('pts');
  const [gameWindow, setGameWindow] = useState<10 | 20>(20);

  const teamInfo = NBA_TEAMS[player.team];
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isDark ? '#121821' : '#FFFFFF',
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0',
    borderRadius: '8px',
    color: isDark ? '#F1F5F9' : '#0F172A',
    fontSize: '12px',
  };

  const seasonBaseline = useMemo(() => {
    switch (gameMetric) {
      case 'pts':
        return player.seasonStats.ppg;
      case 'reb':
        return player.seasonStats.rpg;
      case 'ast':
        return player.seasonStats.apg;
    }
  }, [gameMetric, player.seasonStats]);

  const allRecentGames = useMemo(
    () => (player.last20 && player.last20.length > 0 ? player.last20 : player.last10),
    [player.last20, player.last10]
  );

  const windowedGames = useMemo(
    () => (gameWindow === 10 ? allRecentGames.slice(-10) : allRecentGames.slice(-20)),
    [allRecentGames, gameWindow]
  );

  const windowSummary = useMemo(
    () => getScopedStats(player, gameWindow === 10 ? 'last10' : 'last20'),
    [player, gameWindow]
  );

  const gameChartData = useMemo(
    () => buildHistoricalFormSeries(windowedGames, gameMetric, seasonBaseline),
    [windowedGames, gameMetric, seasonBaseline]
  );

  const gameChartLookup = useMemo(() => {
    const map = new Map<string, HistoricalFormPoint>();
    for (const point of gameChartData) {
      map.set(point.key, point);
    }
    return map;
  }, [gameChartData]);

  const aboveAvgCount = useMemo(
    () => gameChartData.filter((point) => point.isAboveAvg).length,
    [gameChartData]
  );
  const belowAvgCount = gameChartData.length - aboveAvgCount;

  const aboveBarFill = isDark ? '#10B981' : '#059669';
  const belowBarFill = isDark ? '#EF4444' : '#DC2626';
  const avgLineStroke = isDark ? '#E2E8F0' : '#334155';
  const homeTickColor = isDark ? '#38BDF8' : '#0369A1';
  const awayTickColor = isDark ? '#FBBF24' : '#B45309';
  const opponentTickColor = isDark ? '#E2E8F0' : '#0F172A';
  const selectedMetricLabel = GAME_METRICS.find((g) => g.key === gameMetric)?.label ?? 'Stat';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-detail-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-4xl max-h-screen sm:max-h-[90vh] overflow-y-auto sm:rounded-xl border border-slate-200 dark:border-white/10 bg-[#F8FAFC] dark:bg-[#0B0F14] shadow-2xl">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-white/95 dark:bg-[#121821]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-3.5 min-w-0">
            <PlayerAvatar
              team={player.team}
              jersey={player.jersey}
              name={player.name}
              headshotUrl={player.headshotUrl}
              size="md"
            />
            <div className="min-w-0">
              <h2
                id="player-detail-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white truncate"
              >
                {player.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {teamInfo ? `${teamInfo.city} ${teamInfo.name}` : player.team} · {player.position} · Age {player.age}
                {player.dataSource === 'espn' ? ' · Live ESPN Stats' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(player.id)}
              className={`min-h-[40px] px-3 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                isFavorite
                  ? 'border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]'
                  : 'border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} aria-hidden="true" />
              {isFavorite ? 'Watching' : 'Watch Player'}
            </button>
            <button
              type="button"
              onClick={() => {
                onAddToCompare(player.id);
                onClose();
              }}
              className="hidden sm:inline-flex min-h-[40px] px-3 text-xs font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
              {isCompared ? 'Open Compare' : 'Add to Compare'}
            </button>
            <button
              type="button"
              aria-label="Close player detail"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-3.5 sm:p-6 space-y-6">
          {isLoadingDetails && (
            <p className="text-xs font-mono text-[#EA580C]">
              Syncing multi-season ESPN career averages and last 20 game logs...
            </p>
          )}

          {/* Live Game Callout (if active tonight) */}
          {player.liveBox && (
            <div className="rounded-xl border border-[#EA580C]/35 bg-white dark:bg-[#121821] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-mono font-semibold text-[#EA580C]">
                  Live Tonight · {player.liveBox.quarter} {player.liveBox.clock} vs {player.liveBox.opponent}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                  {player.liveBox.min} MIN · {player.liveBox.fgm}-{player.liveBox.fga} FG · {player.liveBox.tpm}-{player.liveBox.tpa} 3PT
                </p>
              </div>
              <div className="flex items-center gap-5 font-mono tabular-nums">
                <div>
                  <span className="text-xl font-bold text-slate-900 dark:text-white block">{player.liveBox.pts}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">PTS</span>
                </div>
                <div>
                  <span className="text-xl font-semibold text-slate-800 dark:text-slate-200 block">{player.liveBox.reb}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">REB</span>
                </div>
                <div>
                  <span className="text-xl font-semibold text-slate-800 dark:text-slate-200 block">{player.liveBox.ast}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">AST</span>
                </div>
                <div>
                  <span className="text-xl font-semibold text-slate-800 dark:text-slate-200 block">{player.liveBox.stl}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">STL</span>
                </div>
                <div>
                  <span className="text-xl font-semibold text-slate-800 dark:text-slate-200 block">{player.liveBox.blk}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">BLK</span>
                </div>
              </div>
            </div>
          )}

          {/* Season vs Career Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: `${seasonLabel} PPG`, val: player.seasonStats.ppg.toFixed(1), sub: `Career ${player.careerStats.ppg.toFixed(1)}` },
              { label: `${seasonLabel} RPG`, val: player.seasonStats.rpg.toFixed(1), sub: `Career ${player.careerStats.rpg.toFixed(1)}` },
              { label: `${seasonLabel} APG`, val: player.seasonStats.apg.toFixed(1), sub: `Career ${player.careerStats.apg.toFixed(1)}` },
              { label: 'True Shooting', val: `${player.seasonStats.tsPct.toFixed(1)}%`, sub: `FG ${player.seasonStats.fgPct.toFixed(1)}%` },
              { label: 'PER', val: player.seasonStats.per.toFixed(1), sub: `USG ${player.seasonStats.usgPct.toFixed(1)}%` },
              { label: 'Career Points', val: player.careerPointsTotal.toLocaleString(), sub: `High ${player.careerHighPts} pts` },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-3.5"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {item.val}
                </p>
                <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {item.sub}
                </p>
              </div>
            ))}
          </div>

          {/* Chart 1: Multi-Season Historical Trend */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Multi-Season Historical Trend
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Season-by-season trajectory ({METRIC_LABELS[trendMetric]})
                </p>
              </div>
              <div role="group" aria-label="Historical trend metric" className="flex flex-wrap gap-1">
                {TREND_METRICS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTrendMetric(m)}
                    aria-pressed={trendMetric === m}
                    className={`min-h-[34px] px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      trendMetric === m
                        ? 'bg-[#EA580C] text-white'
                        : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {m === 'fgPct'
                      ? 'FG%'
                      : m === 'threePct'
                        ? '3P%'
                        : m === 'tsPct'
                          ? 'TS%'
                          : m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {player.history.length > 0 ? (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={player.history} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="courtlineArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#EA580C" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#EA580C" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis dataKey="season" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Area
                      type="monotone"
                      dataKey={trendMetric}
                      name={METRIC_LABELS[trendMetric]}
                      stroke="#EA580C"
                      strokeWidth={2.5}
                      fill="url(#courtlineArea)"
                      dot={{ r: 4, fill: '#EA580C', strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                No multi-season history recorded yet for this player.
              </p>
            )}
          </section>

          {/* Chart 2: Rolling Last 20 / Last 10 Game Form vs Season Average */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Last {windowedGames.length || gameWindow} Games Historical Form
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dashed line marks {seasonLabel} average ({seasonBaseline.toFixed(1)})
                  {windowedGames.length > 0 && (
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {' '}
                      · L{windowedGames.length} Avg: {windowSummary.ppg.toFixed(1)} PPG ·{' '}
                      {windowSummary.rpg.toFixed(1)} RPG · {windowSummary.apg.toFixed(1)} APG ·{' '}
                      {windowSummary.fgPct.toFixed(1)}% FG
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Game log window" className="inline-flex rounded-md bg-slate-100 dark:bg-white/5 p-0.5">
                  {([20, 10] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setGameWindow(w)}
                      aria-pressed={gameWindow === w}
                      className={`min-h-[32px] px-2.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                        gameWindow === w
                          ? 'bg-[#EA580C] text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Last {w}
                    </button>
                  ))}
                </div>

                <div role="group" aria-label="Recent games metric" className="flex flex-wrap gap-1">
                  {GAME_METRICS.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setGameMetric(m.key)}
                      aria-pressed={gameMetric === m.key}
                      className={`min-h-[34px] px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        gameMetric === m.key
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14]'
                          : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {gameChartData.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: aboveBarFill }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        Above Avg ({aboveAvgCount})
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: belowBarFill }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        Below Avg ({belowAvgCount})
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-4 border-t-2 border-dashed"
                        style={{ borderColor: avgLineStroke }}
                        aria-hidden="true"
                      />
                      <span>Avg ({seasonBaseline.toFixed(1)})</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold" style={{ color: homeTickColor }}>
                      HOME
                    </span>
                    <span className="text-slate-400 dark:text-slate-600">/</span>
                    <span className="font-semibold" style={{ color: awayTickColor }}>
                      AWAY
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto pb-1">
                  <div
                    className={`h-64 ${
                      gameChartData.length > 10
                        ? 'min-w-[680px] sm:min-w-0 w-full'
                        : 'min-w-[340px] sm:min-w-0 w-full'
                    }`}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={gameChartData} margin={{ top: 10, right: 12, left: -4, bottom: 18 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis
                          dataKey="key"
                          stroke={axisColor}
                          tickLine={false}
                          axisLine={false}
                          interval={0}
                          height={40}
                          tick={(tickProps: {
                            x?: string | number;
                            y?: string | number;
                            payload?: { value?: string | number };
                          }) => {
                            const { x = 0, y = 0, payload } = tickProps;
                            const key = payload?.value !== undefined ? String(payload.value) : '';
                            const pt = key ? gameChartLookup.get(key) : undefined;
                            if (!pt) return <g />;
                            return (
                              <g transform={`translate(${x},${y})`}>
                                <text
                                  x={0}
                                  y={12}
                                  textAnchor="middle"
                                  fill={opponentTickColor}
                                  fontSize={10}
                                  fontWeight={600}
                                  fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {pt.opponent}
                                </text>
                                <text
                                  x={0}
                                  y={25}
                                  textAnchor="middle"
                                  fill={pt.home ? homeTickColor : awayTickColor}
                                  fontSize={8}
                                  fontWeight={700}
                                  fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {pt.home ? 'HOME' : 'AWAY'}
                                </text>
                              </g>
                            );
                          }}
                        />
                        <YAxis width={34} stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip
                          cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' }}
                          wrapperStyle={{ zIndex: 20 }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0]?.payload as HistoricalFormPoint | undefined;
                            if (!pt) return null;
                            const deltaPrefix = pt.deltaFromAvg >= 0 ? '+' : '';
                            return (
                              <div className="rounded-lg border border-slate-200 dark:border-white/12 bg-white dark:bg-[#121821] px-2.5 py-2 shadow-lg text-xs max-w-[200px]">
                                <div className="flex items-center justify-between gap-2.5">
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {pt.matchupLabel}
                                  </span>
                                  <span
                                    className="font-mono text-[10px] font-bold uppercase"
                                    style={{ color: pt.home ? homeTickColor : awayTickColor }}
                                  >
                                    {pt.venueLabel}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {pt.result} {pt.score}
                                </p>
                                <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-white/10 flex items-baseline justify-between gap-3 font-mono tabular-nums">
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {pt.value} {selectedMetricLabel}
                                  </span>
                                  <span
                                    className="font-semibold whitespace-nowrap"
                                    style={{ color: pt.isAboveAvg ? aboveBarFill : belowBarFill }}
                                  >
                                    {deltaPrefix}
                                    {pt.deltaFromAvg.toFixed(1)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                  {seasonLabel} Avg: {pt.baseline.toFixed(1)}
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Bar
                          dataKey="value"
                          name={selectedMetricLabel}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={24}
                          isAnimationActive={false}
                        >
                          {gameChartData.map((entry) => (
                            <Cell
                              key={entry.key}
                              fill={entry.isAboveAvg ? aboveBarFill : belowBarFill}
                            />
                          ))}
                        </Bar>
                        <ReferenceLine
                          y={seasonBaseline}
                          stroke={avgLineStroke}
                          strokeDasharray="4 4"
                          strokeWidth={1.75}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Full Scrollable Last-20 Game Log Table */}
                <div className="overflow-x-auto max-h-96 overflow-y-auto pt-2 border-t border-slate-100 dark:border-white/8">
                  <table className="w-full min-w-[540px] text-xs">
                    <thead className="sticky top-0 bg-white dark:bg-[#121821]">
                      <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-white/8">
                        <th className="py-2 pr-2 text-left font-mono font-medium">#</th>
                        <th className="py-2 px-2 text-left font-medium">Date</th>
                        <th className="py-2 px-2 text-left font-medium">Matchup</th>
                        <th className="py-2 px-2 text-left font-medium">Result</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">MIN</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">PTS</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">REB</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">AST</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">STL</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">BLK</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">FG</th>
                        <th className="py-2 pl-2 text-right font-mono font-medium">3PT</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums divide-y divide-slate-100 dark:divide-white/5">
                      {[...windowedGames].reverse().map((g, idx) => (
                        <tr key={`${g.gameId}-${idx}`}>
                          <td className="py-2 pr-2 text-slate-400">{idx + 1}</td>
                          <td className="py-2 px-2 font-sans text-slate-600 dark:text-slate-400 whitespace-nowrap">{g.date}</td>
                          <td className="py-2 px-2 font-sans font-medium text-slate-900 dark:text-slate-200 whitespace-nowrap">
                            {g.home ? 'vs' : '@'} {g.opponent}
                          </td>
                          <td
                            className={`py-2 px-2 font-sans font-semibold whitespace-nowrap ${
                              g.result === 'W'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {g.result} {g.score}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-400">{g.min}</td>
                          <td className="py-2 px-2 text-right font-bold text-slate-900 dark:text-white">{g.pts}</td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">{g.reb}</td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">{g.ast}</td>
                          <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-400">{g.stl}</td>
                          <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-400">{g.blk}</td>
                          <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {g.fgm}-{g.fga}
                          </td>
                          <td className="py-2 pl-2 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {g.tpm}-{g.tpa}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                {isLoadingDetails
                  ? 'Loading last 20 ESPN game logs...'
                  : 'No recent regular-season games logged yet.'}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
