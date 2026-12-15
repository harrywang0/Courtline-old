import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { Star } from 'lucide-react';
import { NBA_TEAMS } from '../data/nbaTeams';
import { useIsMobileViewport } from '../hooks/useIsMobileViewport';
import type { NBAPlayer, TrendMetricKey } from '../types/nba';
import { getResponsiveChartLayout, toggleInspectedItem } from '../utils/chartLayout';
import {
  buildHistoricalFormSeries,
  buildWorkloadEvaluationSeries,
  computeBackToBackSplits,
  FORM_METRIC_ORDER,
  formatCombinedFormAvgLabel,
  getPlayerSeasonThreePtAvg,
  getScopedStats,
  METRIC_LABELS,
  toggleFormMetric,
  type FormMetricKey,
  type HistoricalFormPoint,
  type WorkloadEvaluationPoint,
} from '../utils/nbaAnalytics';
import { CenteredChartInspector } from './CenteredChartInspector';
import { PlayerAvatar } from './PlayerAvatar';

interface PlayerDetailModalProps {
  player: NBAPlayer;
  seasonLabel: string;
  previousScreenLabel?: string;
  isLoadingDetails?: boolean;
  isDark: boolean;
  isFavorite: boolean;
  isCompared: boolean;
  onClose: () => void;
  onToggleFavorite: (playerId: string) => void;
  onAddToCompare: (playerId: string) => void;
}

const TREND_METRICS: TrendMetricKey[] = ['ppg', 'rpg', 'apg', 'fgPct', 'threePct', 'tsPct', 'per'];
const GAME_METRICS: { key: FormMetricKey; label: string; shortLabel: string }[] = [
  { key: 'pts', label: 'Points', shortLabel: 'PTS' },
  { key: 'reb', label: 'Rebounds', shortLabel: 'REB' },
  { key: 'ast', label: 'Assists', shortLabel: 'AST' },
  { key: 'tpm', label: '3PT', shortLabel: '3PT' },
];

export const PlayerDetailModal: React.FC<PlayerDetailModalProps> = ({
  player,
  seasonLabel,
  isLoadingDetails = false,
  isDark,
  isFavorite,
  onToggleFavorite,
}) => {
  const isMobile = useIsMobileViewport();
  const hasManualWindowRef = useRef(false);
  const formScrollRef = useRef<HTMLDivElement | null>(null);
  const workloadScrollRef = useRef<HTMLDivElement | null>(null);
  const [formContainerWidth, setFormContainerWidth] = useState<number>(0);
  const [workloadContainerWidth, setWorkloadContainerWidth] = useState<number>(0);
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('ppg');
  const [selectedFormMetrics, setSelectedFormMetrics] = useState<FormMetricKey[]>(['pts']);
  const [gameWindow, setGameWindow] = useState<10 | 20>(() => (isMobile ? 10 : 20));
  const [selectedTrendSeason, setSelectedTrendSeason] = useState<string | null>(null);
  const [selectedFormKey, setSelectedFormKey] = useState<string | null>(null);
  const [selectedWorkloadKey, setSelectedWorkloadKey] = useState<string | null>(null);

  useEffect(() => {
    if (!hasManualWindowRef.current) {
      setGameWindow(isMobile ? 10 : 20);
    }
  }, [isMobile]);

  useEffect(() => {
    const observeWidth = (
      el: HTMLDivElement | null,
      setter: React.Dispatch<React.SetStateAction<number>>
    ) => {
      if (!el) return () => {};
      const update = () => {
        const w = Math.round(el.clientWidth);
        if (w > 0) setter((prev) => (prev === w ? prev : w));
      };
      update();
      if (typeof ResizeObserver === 'undefined') return () => {};
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    };

    const cleanupForm = observeWidth(formScrollRef.current, setFormContainerWidth);
    const cleanupWorkload = observeWidth(workloadScrollRef.current, setWorkloadContainerWidth);
    return () => {
      cleanupForm();
      cleanupWorkload();
    };
  }, [player.id, selectedFormMetrics.length]);

  useEffect(() => {
    setSelectedTrendSeason(null);
    setSelectedFormKey(null);
    setSelectedWorkloadKey(null);
  }, [player.id]);

  useEffect(() => {
    setSelectedFormKey(null);
    setSelectedWorkloadKey(null);
  }, [gameWindow]);

  useEffect(() => {
    if (selectedFormMetrics.length === 0) {
      setSelectedFormKey(null);
    }
  }, [selectedFormMetrics.length]);

  const handleSelectGameWindow = (w: 10 | 20) => {
    hasManualWindowRef.current = true;
    setGameWindow(w);
  };

  const teamInfo = NBA_TEAMS[player.team];
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';

  const seasonBaselines = useMemo<Record<FormMetricKey, number>>(
    () => ({
      pts: player.seasonStats.ppg,
      reb: player.seasonStats.rpg,
      ast: player.seasonStats.apg,
      tpm: getPlayerSeasonThreePtAvg(player),
    }),
    [player]
  );

  const orderedSelectedFormMetrics = useMemo<FormMetricKey[]>(
    () => FORM_METRIC_ORDER.filter((key) => selectedFormMetrics.includes(key)),
    [selectedFormMetrics]
  );
  const isSingleFormMetric = orderedSelectedFormMetrics.length === 1;
  const isAllFormMetrics = orderedSelectedFormMetrics.length === FORM_METRIC_ORDER.length;
  const primaryFormMetric: FormMetricKey = orderedSelectedFormMetrics[0] ?? 'pts';
  const seasonBaseline = seasonBaselines[primaryFormMetric];
  const combinedBaseline = useMemo(
    () =>
      Math.round(
        orderedSelectedFormMetrics.reduce((sum, key) => sum + seasonBaselines[key], 0) * 10
      ) / 10,
    [orderedSelectedFormMetrics, seasonBaselines]
  );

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
    () => buildHistoricalFormSeries(windowedGames, primaryFormMetric, seasonBaseline),
    [windowedGames, primaryFormMetric, seasonBaseline]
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

  const workloadChartData = useMemo(
    () => buildWorkloadEvaluationSeries(windowedGames),
    [windowedGames]
  );

  const workloadLookup = useMemo(() => {
    const map = new Map<string, WorkloadEvaluationPoint>();
    for (const point of workloadChartData) {
      map.set(point.key, point);
    }
    return map;
  }, [workloadChartData]);

  const b2bSplits = useMemo(
    () => computeBackToBackSplits(windowedGames),
    [windowedGames]
  );

  const plusMinusDomain = useMemo<[number, number]>(() => {
    if (workloadChartData.length === 0) return [-15, 15];
    let maxAbs = 10;
    for (const pt of workloadChartData) {
      maxAbs = Math.max(maxAbs, Math.abs(pt.plusMinus));
    }
    const bound = Math.ceil((maxAbs + 2) / 5) * 5;
    return [-bound, bound];
  }, [workloadChartData]);

  const aboveBarFill = isDark ? '#10B981' : '#059669';
  const belowBarFill = isDark ? '#EF4444' : '#DC2626';
  const avgLineStroke = isDark ? '#E2E8F0' : '#334155';
  const homeTickColor = isDark ? '#38BDF8' : '#0369A1';
  const awayTickColor = isDark ? '#FBBF24' : '#B45309';
  const opponentTickColor = isDark ? '#E2E8F0' : '#0F172A';
  const minLineStroke = isDark ? '#38BDF8' : '#0284C7';
  const ptsBarFill = '#EA580C';
  const rebBarFill = isDark ? '#38BDF8' : '#0284C7';
  const astBarFill = isDark ? '#10B981' : '#059669';
  const tpmBarFill = isDark ? '#A855F7' : '#7C3AED';
  const formMetricColors: Record<FormMetricKey, string> = {
    pts: ptsBarFill,
    reb: rebBarFill,
    ast: astBarFill,
    tpm: tpmBarFill,
  };
  const pmLineStroke = isDark ? '#CBD5E1' : '#475569';
  const b2bAccent = isDark ? '#F59E0B' : '#D97706';
  const b2bBarBorder = isDark ? '#FACC15' : '#B45309';
  const restMutedColor = isDark ? '#64748B' : '#94A3B8';
  const selectedMetricLabel = GAME_METRICS.find((g) => g.key === primaryFormMetric)?.label ?? 'Stat';

  const renderWorkloadBarSegment =
    (segment: 'pts' | 'reb' | 'ast', fillColor: string) =>
    (shapeProps: {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      payload?: WorkloadEvaluationPoint;
    }) => {
      const { x = 0, y = 0, width = 0, height = 0, payload } = shapeProps;
      if (!payload || width <= 0 || height <= 0) {
        return <g />;
      }

      const activeSegments: ('pts' | 'reb' | 'ast')[] = [];
      if (payload.pts > 0) activeSegments.push('pts');
      if (payload.reb > 0) activeSegments.push('reb');
      if (payload.ast > 0) activeSegments.push('ast');

      const isBottom = activeSegments[0] === segment;
      const isTop = activeSegments[activeSegments.length - 1] === segment;
      const isDimmed = Boolean(selectedWorkloadKey && payload.key !== selectedWorkloadKey);
      const opacity = isDimmed ? 0.42 : 1;
      const r = isTop ? Math.min(4, width / 2, height) : 0;

      const fillPath = isTop
        ? `M ${x},${y + height} L ${x},${y + r} Q ${x},${y} ${x + r},${y} L ${x + width - r},${y} Q ${x + width},${y} ${x + width},${y + r} L ${x + width},${y + height} Z`
        : `M ${x},${y} L ${x + width},${y} L ${x + width},${y + height} L ${x},${y + height} Z`;

      let b2bBorderPath: string | null = null;
      if (payload.isBackToBack) {
        const inset = 1;
        const x0 = x + inset;
        const x1 = x + width - inset;
        const yTop = isTop ? y + inset : y;
        const yBot = isBottom ? y + height - inset : y + height;
        const br = isTop ? Math.min(4, (x1 - x0) / 2, Math.max(0, yBot - yTop)) : 0;

        if (isTop && isBottom) {
          b2bBorderPath = `M ${x0},${yBot} L ${x0},${yTop + br} Q ${x0},${yTop} ${x0 + br},${yTop} L ${x1 - br},${yTop} Q ${x1},${yTop} ${x1},${yTop + br} L ${x1},${yBot} Z`;
        } else if (isTop) {
          b2bBorderPath = `M ${x0},${yBot} L ${x0},${yTop + br} Q ${x0},${yTop} ${x0 + br},${yTop} L ${x1 - br},${yTop} Q ${x1},${yTop} ${x1},${yTop + br} L ${x1},${yBot}`;
        } else if (isBottom) {
          b2bBorderPath = `M ${x0},${yTop} L ${x0},${yBot} L ${x1},${yBot} L ${x1},${yTop}`;
        } else {
          b2bBorderPath = `M ${x0},${yTop} L ${x0},${yBot} M ${x1},${yTop} L ${x1},${yBot}`;
        }
      }

      return (
        <g opacity={opacity} data-workload-bar-b2b={payload.isBackToBack ? 'true' : undefined}>
          <path d={fillPath} fill={fillColor} />
          {b2bBorderPath && (
            <path
              d={b2bBorderPath}
              fill="none"
              stroke={b2bBarBorder}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="butt"
              data-testid={isTop ? `b2b-bar-border-${payload.key}` : undefined}
            />
          )}
        </g>
      );
    };

  const renderFormBarSegment =
    (segment: FormMetricKey, fillColor: string) =>
    (shapeProps: {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      payload?: HistoricalFormPoint;
    }) => {
      const { x = 0, y = 0, width = 0, height = 0, payload } = shapeProps;
      if (!payload || width <= 0 || height <= 0) {
        return <g />;
      }

      const activeNonZero = orderedSelectedFormMetrics.filter((m) => payload[m] > 0);
      const isTop = activeNonZero[activeNonZero.length - 1] === segment;
      const isDimmed = Boolean(selectedFormKey && payload.key !== selectedFormKey);
      const opacity = isDimmed ? 0.42 : 1;
      const r = isTop ? Math.min(4, width / 2, height) : 0;

      const fillPath = isTop
        ? `M ${x},${y + height} L ${x},${y + r} Q ${x},${y} ${x + r},${y} L ${x + width - r},${y} Q ${x + width},${y} ${x + width},${y + r} L ${x + width},${y + height} Z`
        : `M ${x},${y} L ${x + width},${y} L ${x + width},${y + height} L ${x},${y + height} Z`;

      return (
        <path
          d={fillPath}
          fill={fillColor}
          opacity={opacity}
          data-form-bar-metric={segment}
          data-form-bar-key={payload.key}
        />
      );
    };

  const formatSigned = (n: number, decimals = 0) => {
    const fixed = decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
    return n > 0 ? `+${fixed}` : fixed;
  };

  const chartLayout = useMemo(
    () =>
      getResponsiveChartLayout(
        isMobile,
        Math.max(gameChartData.length, workloadChartData.length),
        formContainerWidth,
        workloadContainerWidth
      ),
    [isMobile, gameChartData.length, workloadChartData.length, formContainerWidth, workloadContainerWidth]
  );

  const selectedColumnTint = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
  const selectedBarStroke = isDark ? '#F8FAFC' : '#0F172A';

  const inspectedTrendPoint = useMemo(
    () => (selectedTrendSeason ? player.history.find((h) => h.season === selectedTrendSeason) ?? null : null),
    [player.history, selectedTrendSeason]
  );
  const inspectedFormPoint = useMemo(
    () => (selectedFormKey ? gameChartLookup.get(selectedFormKey) ?? null : null),
    [gameChartLookup, selectedFormKey]
  );
  const inspectedWorkloadPoint = useMemo(
    () => (selectedWorkloadKey ? workloadLookup.get(selectedWorkloadKey) ?? null : null),
    [workloadLookup, selectedWorkloadKey]
  );

  const formatTrendValue = (metric: TrendMetricKey, val: number) => {
    const isPct = metric === 'fgPct' || metric === 'threePct' || metric === 'tsPct';
    return `${val.toFixed(1)}${isPct ? '%' : ''}`;
  };

  return (
    <div className="space-y-4">
      {/* Player Profile Header Card */}
      <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <PlayerAvatar
            team={player.team}
            jersey={player.jersey}
            name={player.name}
            headshotUrl={player.headshotUrl}
            size="lg"
          />
          <div className="min-w-0">
            <h1
              id="player-detail-heading"
              className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white truncate leading-none"
            >
              {player.name}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
              {teamInfo ? `${teamInfo.city} ${teamInfo.name}` : player.team} · {player.position} · #{player.jersey} · Age {player.age} · {player.height} · {player.weight} lbs
              {player.dataSource === 'espn' ? ' · Live ESPN Stats' : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onToggleFavorite(player.id)}
          aria-label={isFavorite ? `Remove ${player.name} from watchlist` : `Watch ${player.name}`}
          aria-pressed={isFavorite}
          title={isFavorite ? 'Watching' : 'Watch Player'}
          data-testid="player-header-watch-star"
          className={`w-10 h-10 shrink-0 rounded-lg inline-flex items-center justify-center transition-colors ${
            isFavorite
              ? 'text-[#EA580C] hover:bg-[#EA580C]/10'
              : 'text-slate-400 dark:text-slate-500 hover:text-[#EA580C] hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <Star className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>
      </section>

      <div className="space-y-4">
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

          {/* Compact Overview Row: Combined Season Avg + True Shooting / 3PT% / FG% alongside equal-sized Multi-Season Historical Trend */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-stretch" data-testid="player-summary-strip">
            {/* Window 1: Combined Season Avg + True Shooting with 3PT% & FG% below */}
            <div
              data-testid="season-avg-card"
              className="h-[94px] sm:h-[96px] rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] px-3 sm:px-3.5 py-2 flex flex-col justify-center gap-1"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                  {seasonLabel} Avg
                </p>
                <span className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap leading-none">
                  {player.seasonStats.gp} GP
                </span>
              </div>

              <div className="grid grid-cols-12 items-center gap-2">
                {/* Season Averages: PPG / RPG / APG */}
                <div className="col-span-8 grid grid-cols-3 gap-1.5 sm:gap-2 font-mono tabular-nums">
                  <div className="min-w-0">
                    <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none">
                      PPG
                    </p>
                    <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                      {player.seasonStats.ppg.toFixed(1)}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                      Car {player.careerStats.ppg.toFixed(1)}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none">
                      RPG
                    </p>
                    <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                      {player.seasonStats.rpg.toFixed(1)}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                      Car {player.careerStats.rpg.toFixed(1)}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none">
                      APG
                    </p>
                    <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                      {player.seasonStats.apg.toFixed(1)}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                      Car {player.careerStats.apg.toFixed(1)}
                    </p>
                  </div>
                </div>

                {/* Efficiency: True Shooting with 3PT% and FG% underneath */}
                <div
                  data-testid="efficiency-card"
                  className="col-span-4 border-l border-slate-200 dark:border-white/10 pl-2.5 sm:pl-3 font-mono tabular-nums min-w-0"
                >
                  <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none truncate">
                    <span className="sm:hidden">TS%</span>
                    <span className="hidden sm:inline">True Shooting</span>
                  </p>
                  <p className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                    {player.seasonStats.tsPct.toFixed(1)}%
                  </p>
                  <div className="mt-1 space-y-0.5 text-[10px] sm:text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 leading-none">
                    <p className="whitespace-nowrap">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">3PT%</span>{' '}
                      {player.seasonStats.threePct.toFixed(1)}%
                    </p>
                    <p className="whitespace-nowrap">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">FG%</span>{' '}
                      {player.seasonStats.fgPct.toFixed(1)}%
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Window 2: Multi-Season Historical Trend (same size as Season Avg window) */}
            <section
              aria-label="Multi-Season Historical Trend"
              data-testid="multi-season-trend-card"
              className="h-[94px] sm:h-[96px] rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] px-3 sm:px-3.5 py-1.5 sm:py-2 flex flex-col justify-between gap-0.5 overflow-hidden"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 shrink-0">
                <h3 className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 leading-none truncate">
                  Multi-Season Historical Trend
                </h3>
                <div
                  role="group"
                  aria-label="Historical trend metric"
                  className="grid grid-cols-7 sm:flex sm:items-center gap-1 w-full sm:w-auto shrink-0"
                >
                  {TREND_METRICS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTrendMetric(m)}
                      aria-pressed={trendMetric === m}
                      className={`h-[17px] sm:h-[18px] px-0.5 sm:px-1.5 text-[9px] sm:text-[9.5px] font-semibold rounded transition-colors whitespace-nowrap text-center leading-none ${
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
                <div className="flex-1 min-h-0 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={player.history} margin={{ top: 2, right: 8, left: -2, bottom: 2 }}>
                      <defs>
                        <linearGradient id="courtlineArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#EA580C" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#EA580C" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis
                        dataKey="season"
                        stroke={axisColor}
                        fontSize={isMobile ? 8 : 8.5}
                        height={14}
                        minTickGap={14}
                        padding={{ left: 10, right: 10 }}
                        tickLine={false}
                        axisLine={false}
                        tick={(tickProps: {
                          x?: string | number;
                          y?: string | number;
                          payload?: { value?: string | number };
                        }) => {
                          const { x = 0, y = 0, payload } = tickProps;
                          const season = payload?.value !== undefined ? String(payload.value) : '';
                          const isSelected = season === selectedTrendSeason;
                          return (
                            <g
                              transform={`translate(${x},${y})`}
                              style={{ cursor: 'pointer', outline: 'none' }}
                              onClick={() => setSelectedTrendSeason((prev) => toggleInspectedItem(prev, season))}
                            >
                              <text
                                x={0}
                                y={7}
                                textAnchor="middle"
                                fill={isSelected ? '#EA580C' : axisColor}
                                fontSize={isMobile ? 8 : 8.5}
                                fontWeight={isSelected ? 700 : 500}
                              >
                                {season}
                              </text>
                            </g>
                          );
                        }}
                      />
                      <YAxis
                        stroke={axisColor}
                        fontSize={isMobile ? 8 : 8.5}
                        width={28}
                        tickCount={2}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Area
                        type="monotone"
                        dataKey={trendMetric}
                        name={METRIC_LABELS[trendMetric]}
                        stroke="#EA580C"
                        strokeWidth={2}
                        fill="url(#courtlineArea)"
                        activeDot={false}
                        dot={(dotProps: {
                          cx?: number;
                          cy?: number;
                          payload?: { season?: string };
                        }) => {
                          const { cx, cy, payload } = dotProps;
                          const season = payload?.season;
                          if (typeof cx !== 'number' || typeof cy !== 'number' || !season) {
                            return <g key={`trend-empty-${cx}-${cy}`} />;
                          }
                          const isSelected = season === selectedTrendSeason;
                          return (
                            <g
                              key={`trend-dot-${season}`}
                              style={{ cursor: 'pointer' }}
                              onClick={() => setSelectedTrendSeason((prev) => toggleInspectedItem(prev, season))}
                            >
                              <circle cx={cx} cy={cy} r={11} fill="transparent" />
                              <circle
                                cx={cx}
                                cy={cy}
                                r={isSelected ? 4 : 2.5}
                                fill="#EA580C"
                                stroke={isSelected ? (isDark ? '#FFFFFF' : '#0F172A') : 'none'}
                                strokeWidth={isSelected ? 1.5 : 0}
                              />
                            </g>
                          );
                        }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 my-auto text-center">
                  No multi-season history yet.
                </p>
              )}
            </section>
          </div>

          {/* Chart 2: Rolling Last 20 / Last 10 Game Form vs Season Average */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-3 sm:p-5 space-y-3 sm:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div>
                <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  Last {windowedGames.length || gameWindow} Games Historical Form
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                  {isSingleFormMetric
                    ? `Dashed line: ${seasonLabel} avg (${seasonBaseline.toFixed(1)})`
                    : selectedFormMetrics.length > 1
                      ? formatCombinedFormAvgLabel(selectedFormMetrics, combinedBaseline)
                      : 'Toggle any stat below to display on chart'}
                  {windowedGames.length > 0 && (
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {' '}
                      · L{windowedGames.length}: {windowSummary.ppg.toFixed(1)} PPG ·{' '}
                      {windowSummary.rpg.toFixed(1)} RPG · {windowSummary.apg.toFixed(1)} APG ·{' '}
                      {windowSummary.tpm.toFixed(1)} 3PT
                      <span className="hidden sm:inline"> · {windowSummary.fgPct.toFixed(1)}% FG</span>
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Game log window" className="inline-flex rounded-md bg-slate-100 dark:bg-white/5 p-0.5">
                  {([10, 20] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => handleSelectGameWindow(w)}
                      aria-pressed={gameWindow === w}
                      className={`min-h-[36px] sm:min-h-[32px] px-2.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                        gameWindow === w
                          ? 'bg-[#EA580C] text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Last {w}
                    </button>
                  ))}
                </div>

                <div role="group" aria-label="Recent games stats" className="flex flex-wrap gap-1">
                  {GAME_METRICS.map((m) => {
                    const isActive = selectedFormMetrics.includes(m.key);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setSelectedFormMetrics((prev) => toggleFormMetric(prev, m.key))}
                        aria-pressed={isActive}
                        data-testid={`form-metric-toggle-${m.key}`}
                        className={`min-h-[34px] px-2 sm:px-2.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1 sm:gap-1.5 ${
                          isActive
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14]'
                            : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <span
                          className="inline-block w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                          style={{
                            backgroundColor: formMetricColors[m.key],
                            opacity: isActive ? 1 : 0.45,
                          }}
                          aria-hidden="true"
                        />
                        {m.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFormMetrics(isAllFormMetrics ? ['pts'] : [...FORM_METRIC_ORDER])
                    }
                    aria-pressed={isAllFormMetrics}
                    aria-label={isAllFormMetrics ? 'Reset to Points only' : 'Toggle all 4 stats on'}
                    data-testid="form-metric-toggle-all"
                    className={`min-h-[34px] px-2 sm:px-2.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      isAllFormMetrics
                        ? 'bg-[#EA580C] text-white'
                        : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    All
                  </button>
                </div>
              </div>
            </div>

            {gameChartData.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[10px] sm:text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1">
                    {isSingleFormMetric ? (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-xs"
                            style={{ backgroundColor: aboveBarFill }}
                            aria-hidden="true"
                          />
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            Above ({aboveAvgCount})
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-xs"
                            style={{ backgroundColor: belowBarFill }}
                            aria-hidden="true"
                          />
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            Below ({belowAvgCount})
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block w-3.5 sm:w-4 border-t-2 border-dashed"
                            style={{ borderColor: avgLineStroke }}
                            aria-hidden="true"
                          />
                          <span>Avg ({seasonBaseline.toFixed(1)})</span>
                        </span>
                      </>
                    ) : selectedFormMetrics.length > 1 ? (
                      <>
                        {selectedFormMetrics.map((metricKey) => {
                          const meta = GAME_METRICS.find((g) => g.key === metricKey)!;
                          return (
                            <span key={metricKey} className="inline-flex items-center gap-1.5">
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-xs"
                                style={{ backgroundColor: formMetricColors[metricKey] }}
                                aria-hidden="true"
                              />
                              <span className="text-slate-800 dark:text-slate-200 font-semibold">
                                {isMobile ? meta.shortLabel : meta.label}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                ({seasonBaselines[metricKey].toFixed(1)})
                              </span>
                            </span>
                          );
                        })}
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block w-3.5 sm:w-4 border-t-2 border-dashed"
                            style={{ borderColor: avgLineStroke }}
                            aria-hidden="true"
                          />
                          <span>Avg ({combinedBaseline.toFixed(1)})</span>
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        All stats hidden
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 sm:gap-3">
                    <span className="font-semibold" style={{ color: homeTickColor }}>
                      {isMobile ? 'H' : 'HOME'}
                    </span>
                    <span className="text-slate-400 dark:text-slate-600">/</span>
                    <span className="font-semibold" style={{ color: awayTickColor }}>
                      {isMobile ? 'A' : 'AWAY'}
                    </span>
                  </div>
                </div>

                {selectedFormMetrics.length > 0 ? (
                  <>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      <span>Tap a bar to inspect</span>
                      {chartLayout.formChart.requiresHorizontalScroll && <span>Swipe chart ← →</span>}
                    </div>

                    <div
                      ref={formScrollRef}
                      data-testid="historical-form-chart-scroll"
                      className={chartLayout.formChart.requiresHorizontalScroll ? 'overflow-x-auto touch-pan-x pb-1 -mx-1 px-1' : 'pb-1'}
                    >
                      <div
                        className="h-56 sm:h-64 w-full"
                        style={
                          chartLayout.formChart.minWidthPx
                            ? { minWidth: `${chartLayout.formChart.minWidthPx}px` }
                            : undefined
                        }
                      >
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart
                            key={`form-chart-${orderedSelectedFormMetrics.join('-')}`}
                            data={gameChartData}
                            barCategoryGap={chartLayout.formChart.barCategoryGap}
                            margin={chartLayout.formChart.margin}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                            <XAxis
                              dataKey="key"
                              stroke={axisColor}
                              tickLine={false}
                              axisLine={false}
                              interval={0}
                              height={chartLayout.formChart.xAxisHeight}
                              tick={(tickProps: {
                                x?: string | number;
                                y?: string | number;
                                payload?: { value?: string | number };
                              }) => {
                                const { x = 0, y = 0, payload } = tickProps;
                                const key = payload?.value !== undefined ? String(payload.value) : '';
                                const pt = key ? gameChartLookup.get(key) : undefined;
                                if (!pt) return <g />;
                                const isSelected = pt.key === selectedFormKey;
                                return (
                                  <g
                                    transform={`translate(${x},${y})`}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`Inspect ${pt.matchupLabel} (${pt.date})`}
                                    data-form-tick-key={pt.key}
                                    style={{ cursor: 'pointer', outline: 'none' }}
                                    onClick={() => setSelectedFormKey((prev) => toggleInspectedItem(prev, pt.key))}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setSelectedFormKey((prev) => toggleInspectedItem(prev, pt.key));
                                      }
                                    }}
                                  >
                                    <rect x={-16} y={0} width={32} height={34} fill="transparent" />
                                    <text
                                      x={0}
                                      y={13}
                                      textAnchor="middle"
                                      fill={isSelected ? '#EA580C' : opponentTickColor}
                                      fontSize={chartLayout.formChart.xTickFontSize}
                                      fontWeight={isSelected ? 800 : 700}
                                      fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                    >
                                      {pt.opponent}
                                    </text>
                                    <text
                                      x={0}
                                      y={isMobile ? 27 : 28}
                                      textAnchor="middle"
                                      fill={pt.home ? homeTickColor : awayTickColor}
                                      fontSize={chartLayout.formChart.subTickFontSize}
                                      fontWeight={700}
                                      fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                    >
                                      {chartLayout.formChart.compactVenueLabel
                                        ? pt.home
                                          ? 'H'
                                          : 'A'
                                        : pt.home
                                          ? 'HOME'
                                          : 'AWAY'}
                                    </text>
                                  </g>
                                );
                              }}
                            />
                            <YAxis
                              width={chartLayout.formChart.yAxisWidth}
                              stroke={axisColor}
                              fontSize={chartLayout.formChart.axisFontSize}
                              tickLine={false}
                              axisLine={false}
                            />
                            {isSingleFormMetric ? (
                              <>
                                <Bar
                                  dataKey="value"
                                  name={selectedMetricLabel}
                                  radius={[4, 4, 0, 0]}
                                  barSize={chartLayout.formChart.barSize}
                                  maxBarSize={chartLayout.formChart.maxBarSize}
                                  isAnimationActive={false}
                                  cursor="pointer"
                                  onClick={(_barData, index) => {
                                    const pt = typeof index === 'number' ? gameChartData[index] : undefined;
                                    if (pt) {
                                      setSelectedFormKey((prev) => toggleInspectedItem(prev, pt.key));
                                    }
                                  }}
                                  background={(bgProps: {
                                    x?: number;
                                    y?: number;
                                    width?: number;
                                    height?: number;
                                    index?: number;
                                  }) => {
                                    const { x = 0, y = 0, width = 0, height = 0, index } = bgProps;
                                    const pt = typeof index === 'number' ? gameChartData[index] : undefined;
                                    if (!pt) return <g />;
                                    const isSelected = pt.key === selectedFormKey;
                                    return (
                                      <rect
                                        x={x}
                                        y={y}
                                        width={width}
                                        height={height}
                                        rx={4}
                                        fill={isSelected ? selectedColumnTint : 'transparent'}
                                        style={{ cursor: 'pointer' }}
                                        onClick={() => setSelectedFormKey((prev) => toggleInspectedItem(prev, pt.key))}
                                      />
                                    );
                                  }}
                                >
                                  {gameChartData.map((entry) => {
                                    const isSelected = entry.key === selectedFormKey;
                                    return (
                                      <Cell
                                        key={entry.key}
                                        fill={entry.isAboveAvg ? aboveBarFill : belowBarFill}
                                        fillOpacity={selectedFormKey && !isSelected ? 0.42 : 1}
                                        stroke={isSelected ? selectedBarStroke : 'none'}
                                        strokeWidth={isSelected ? 1.75 : 0}
                                      />
                                    );
                                  })}
                                </Bar>
                                <ReferenceLine
                                  y={seasonBaseline}
                                  stroke={avgLineStroke}
                                  strokeDasharray="4 4"
                                  strokeWidth={1.75}
                                />
                              </>
                            ) : (
                              <>
                                {orderedSelectedFormMetrics.map((metricKey, metricIdx) => {
                                  const meta = GAME_METRICS.find((g) => g.key === metricKey)!;
                                  return (
                                    <Bar
                                      key={metricKey}
                                      dataKey={metricKey}
                                      stackId="form"
                                      name={meta.label}
                                      fill={formMetricColors[metricKey]}
                                      barSize={chartLayout.formChart.barSize}
                                      maxBarSize={chartLayout.formChart.maxBarSize}
                                      isAnimationActive={false}
                                      cursor="pointer"
                                      shape={renderFormBarSegment(metricKey, formMetricColors[metricKey])}
                                      onClick={(_barData, index) => {
                                        const pt = typeof index === 'number' ? gameChartData[index] : undefined;
                                        if (pt) {
                                          setSelectedFormKey((prev) => toggleInspectedItem(prev, pt.key));
                                        }
                                      }}
                                      background={
                                        metricIdx === 0
                                          ? (bgProps: {
                                              x?: number;
                                              y?: number;
                                              width?: number;
                                              height?: number;
                                              index?: number;
                                            }) => {
                                              const { x = 0, y = 0, width = 0, height = 0, index } = bgProps;
                                              const pt = typeof index === 'number' ? gameChartData[index] : undefined;
                                              if (!pt) return <g />;
                                              const isSelected = pt.key === selectedFormKey;
                                              return (
                                                <rect
                                                  x={x}
                                                  y={y}
                                                  width={width}
                                                  height={height}
                                                  rx={4}
                                                  fill={isSelected ? selectedColumnTint : 'transparent'}
                                                  style={{ cursor: 'pointer' }}
                                                  onClick={() => setSelectedFormKey((prev) => toggleInspectedItem(prev, pt.key))}
                                                />
                                              );
                                            }
                                          : undefined
                                      }
                                    />
                                  );
                                })}
                                <ReferenceLine
                                  y={combinedBaseline}
                                  stroke={avgLineStroke}
                                  strokeDasharray="4 4"
                                  strokeWidth={1.75}
                                />
                              </>
                            )}
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </>
                ) : (
                  <div
                    data-testid="historical-form-empty-selection"
                    className="h-44 sm:h-52 rounded-lg border border-dashed border-slate-200 dark:border-white/10 flex flex-col items-center justify-center gap-2.5 px-4 text-center"
                  >
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      All stats are turned off. Select any stat above to plot it.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedFormMetrics(['pts'])}
                        className="px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14]"
                      >
                        Show Points
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedFormMetrics([...FORM_METRIC_ORDER])}
                        className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#EA580C] text-white"
                      >
                        Show All 4 Stats
                      </button>
                    </div>
                  </div>
                )}

                {inspectedFormPoint && selectedFormMetrics.length > 0 && (
                  <CenteredChartInspector
                    testId="historical-form-inspector"
                    ariaLabel={`${inspectedFormPoint.matchupLabel} historical form details`}
                    closeLabel="Close historical form inspector"
                    maxWidthClass="w-[min(90vw,300px)]"
                    onClose={() => setSelectedFormKey(null)}
                  >
                    <div className="pr-7 flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">
                        {inspectedFormPoint.matchupLabel}
                      </span>
                      <span
                        className="font-mono text-[10px] font-bold uppercase"
                        style={{ color: inspectedFormPoint.home ? homeTickColor : awayTickColor }}
                      >
                        {inspectedFormPoint.venueLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {inspectedFormPoint.date} · {inspectedFormPoint.result} {inspectedFormPoint.score}
                    </p>
                    {isSingleFormMetric ? (
                      <>
                        <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 flex items-baseline justify-between gap-3 font-mono tabular-nums">
                          <span className="text-base font-bold text-slate-900 dark:text-white">
                            {inspectedFormPoint.value} {selectedMetricLabel}
                            {primaryFormMetric === 'tpm' && (
                              <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                                ({inspectedFormPoint.tpm}-{inspectedFormPoint.tpa})
                              </span>
                            )}
                          </span>
                          <span
                            className="font-semibold whitespace-nowrap"
                            style={{ color: inspectedFormPoint.isAboveAvg ? aboveBarFill : belowBarFill }}
                          >
                            {inspectedFormPoint.deltaFromAvg >= 0 ? '+' : ''}
                            {inspectedFormPoint.deltaFromAvg.toFixed(1)}
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {seasonLabel} Avg: {inspectedFormPoint.baseline.toFixed(1)}
                        </p>
                      </>
                    ) : (
                      <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 space-y-1.5 font-mono tabular-nums text-xs">
                        {selectedFormMetrics.map((metricKey) => {
                          const meta = GAME_METRICS.find((g) => g.key === metricKey)!;
                          const val = inspectedFormPoint[metricKey];
                          const base = seasonBaselines[metricKey];
                          const delta = Math.round((val - base) * 10) / 10;
                          const above = val >= base;
                          return (
                            <div key={metricKey} className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-sans font-medium">
                                <span
                                  className="inline-block w-2 h-2 rounded-full"
                                  style={{ backgroundColor: formMetricColors[metricKey] }}
                                  aria-hidden="true"
                                />
                                {meta.label}
                              </span>
                              <div className="flex items-baseline gap-2">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {val}
                                  {metricKey === 'tpm' && (
                                    <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                      ({inspectedFormPoint.tpm}-{inspectedFormPoint.tpa})
                                    </span>
                                  )}
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                  avg {base.toFixed(1)}
                                </span>
                                <span
                                  className="font-semibold min-w-[36px] text-right"
                                  style={{ color: above ? aboveBarFill : belowBarFill }}
                                >
                                  {delta >= 0 ? '+' : ''}
                                  {delta.toFixed(1)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        {(() => {
                          const totalVal = selectedFormMetrics.reduce(
                            (sum, key) => sum + inspectedFormPoint[key],
                            0
                          );
                          const totalDelta = Math.round((totalVal - combinedBaseline) * 10) / 10;
                          return (
                            <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-white/10 flex items-center justify-between gap-2">
                              <span className="font-sans font-semibold text-slate-900 dark:text-white">
                                Combined Total
                              </span>
                              <div className="flex items-baseline gap-2">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {totalVal}
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                  avg {combinedBaseline.toFixed(1)}
                                </span>
                                <span
                                  className="font-semibold min-w-[36px] text-right"
                                  style={{ color: totalVal >= combinedBaseline ? aboveBarFill : belowBarFill }}
                                >
                                  {totalDelta >= 0 ? '+' : ''}
                                  {totalDelta.toFixed(1)}
                                </span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </CenteredChartInspector>
                )}

                {/* Full Scrollable Last-20 Game Log Table */}
                <div className="overflow-x-auto max-h-96 overflow-y-auto pt-2 border-t border-slate-100 dark:border-white/8">
                  <table className="w-full min-w-[600px] text-xs">
                    <thead className="sticky top-0 bg-white dark:bg-[#121821]">
                      <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-white/8">
                        <th className="py-2 pr-2 text-left font-mono font-medium">#</th>
                        <th className="py-2 px-2 text-left font-medium">Date</th>
                        <th className="py-2 px-2 text-left font-medium">Matchup</th>
                        <th className="py-2 px-2 text-left font-medium">Result</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">MIN</th>
                        <th className="py-2 px-2 text-right font-mono font-medium">+/-</th>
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
                          <td className="py-2 px-2 font-sans text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            <span>{g.date}</span>
                            {g.isBackToBack && (
                              <span className="ml-1.5 font-mono text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                                B2B
                              </span>
                            )}
                          </td>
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
                          <td
                            className={`py-2 px-2 text-right font-semibold ${
                              g.plusMinus > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : g.plusMinus < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {formatSigned(g.plusMinus)}
                          </td>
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

          {/* Chart 3: Workload, +/- & Back-to-Back Evaluation */}
          <section
            aria-label="Workload, plus-minus, and back-to-back evaluation"
            className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-3 sm:p-5 space-y-3 sm:space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div>
                <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  Workload, +/- &amp; Back-to-Back Evaluation
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                  Stacked PTS/REB/AST with +/- trend, minutes below opponent, and B2B splits across the last{' '}
                  {workloadChartData.length || gameWindow} games
                </p>
              </div>
              <div role="group" aria-label="Workload evaluation window" className="inline-flex rounded-md bg-slate-100 dark:bg-white/5 p-0.5 self-start sm:self-auto">
                {([10, 20] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => handleSelectGameWindow(w)}
                    aria-pressed={gameWindow === w}
                    className={`min-h-[36px] sm:min-h-[32px] px-2.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                      gameWindow === w
                        ? 'bg-[#EA580C] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Last {w}
                  </button>
                ))}
              </div>
            </div>

            {workloadChartData.length > 0 ? (
              <>
                {/* B2B vs Rested Summary Split Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="workload-split-strip">
                  <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1219] p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Back-to-Back ({b2bSplits.b2bGames} GP)
                      </p>
                      {b2bSplits.plusMinusDelta !== null && (
                        <span
                          className={`font-mono text-[10px] font-bold tabular-nums ${
                            b2bSplits.plusMinusDelta >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatSigned(b2bSplits.plusMinusDelta, 1)} +/-
                        </span>
                      )}
                    </div>
                    {b2bSplits.b2b ? (
                      <>
                        <div className="mt-1.5 grid grid-cols-4 gap-2 font-mono tabular-nums">
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.b2b.ppg.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">PPG</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.b2b.rpg.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">RPG</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.b2b.apg.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">APG</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.b2b.tpm.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">3PT</p>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {b2bSplits.b2b.mpg.toFixed(1)} MIN ·{' '}
                          <span
                            className={
                              b2bSplits.b2b.avgPlusMinus >= 0
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-rose-600 dark:text-rose-400 font-semibold'
                            }
                          >
                            {formatSigned(b2bSplits.b2b.avgPlusMinus, 1)} +/-
                          </span>
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-1.5 font-mono text-xl font-bold text-slate-400 dark:text-slate-500">
                          —
                        </p>
                        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          No B2B games in window
                        </p>
                      </>
                    )}
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1219] p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Rested Games ({b2bSplits.restedGames} GP)
                      </p>
                      {b2bSplits.ppgDelta !== null && (
                        <span
                          className={`font-mono text-[10px] font-semibold tabular-nums ${
                            b2bSplits.ppgDelta >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          B2B {formatSigned(b2bSplits.ppgDelta, 1)} PTS
                        </span>
                      )}
                    </div>
                    {b2bSplits.rested ? (
                      <>
                        <div className="mt-1.5 grid grid-cols-4 gap-2 font-mono tabular-nums">
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.rested.ppg.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">PPG</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.rested.rpg.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">RPG</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.rested.apg.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">APG</p>
                          </div>
                          <div>
                            <p className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                              {b2bSplits.rested.tpm.toFixed(1)}
                            </p>
                            <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">3PT</p>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {b2bSplits.rested.mpg.toFixed(1)} MIN ·{' '}
                          <span
                            className={
                              b2bSplits.rested.avgPlusMinus >= 0
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-rose-600 dark:text-rose-400 font-semibold'
                            }
                          >
                            {formatSigned(b2bSplits.rested.avgPlusMinus, 1)} +/-
                          </span>
                        </p>
                      </>
                    ) : (
                      <p className="mt-1.5 font-mono text-xl font-bold text-slate-400">—</p>
                    )}
                  </div>
                </div>

                {/* Legend Strip */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[10px] sm:text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: ptsBarFill }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        {isMobile ? 'PTS' : 'Points (PTS)'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: rebBarFill }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        {isMobile ? 'REB' : 'Rebounds (REB)'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs"
                        style={{ backgroundColor: astBarFill }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        {isMobile ? 'AST' : 'Assists (AST)'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-3.5 sm:w-4 border-t-2"
                        style={{ borderColor: pmLineStroke }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        {isMobile ? '+/-' : 'Plus/Minus (+/-)'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs border-2"
                        style={{ borderColor: b2bBarBorder, backgroundColor: 'transparent' }}
                        aria-hidden="true"
                      />
                      <span className="font-semibold" style={{ color: b2bAccent }}>
                        {isMobile ? 'B2B' : 'Back-to-Back (B2B)'}
                      </span>
                    </span>
                  </div>
                  <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                    Left Axis: PTS+REB+AST · Right Axis: +/-
                  </span>
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  <span>{isMobile ? 'Tap a bar · L: PRA · R: +/-' : 'Tap a bar to inspect game workload & rest'}</span>
                  {chartLayout.workloadChart.requiresHorizontalScroll && <span>Swipe chart ← →</span>}
                </div>

                {/* Dual-Axis ComposedChart: Stacked PTS/REB/AST Bars + +/- Line + Minutes Below Opponent */}
                <div
                  ref={workloadScrollRef}
                  data-testid="workload-chart-scroll"
                  className={chartLayout.workloadChart.requiresHorizontalScroll ? 'overflow-x-auto touch-pan-x pb-1 -mx-1 px-1' : 'pb-1'}
                >
                  <div
                    className="h-64 sm:h-80 w-full"
                    style={
                      chartLayout.workloadChart.minWidthPx
                        ? { minWidth: `${chartLayout.workloadChart.minWidthPx}px` }
                        : undefined
                    }
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={workloadChartData}
                        barCategoryGap={chartLayout.workloadChart.barCategoryGap}
                        margin={chartLayout.workloadChart.margin}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis
                          dataKey="key"
                          stroke={axisColor}
                          tickLine={false}
                          axisLine={false}
                          interval={0}
                          height={chartLayout.workloadChart.xAxisHeight}
                          tick={(tickProps: {
                            x?: string | number;
                            y?: string | number;
                            payload?: { value?: string | number };
                          }) => {
                            const { x = 0, y = 0, payload } = tickProps;
                            const key = payload?.value !== undefined ? String(payload.value) : '';
                            const pt = key ? workloadLookup.get(key) : undefined;
                            if (!pt) return <g />;
                            const isSelected = pt.key === selectedWorkloadKey;
                            return (
                              <g
                                transform={`translate(${x},${y})`}
                                role="button"
                                tabIndex={0}
                                aria-label={`Inspect workload ${pt.matchupLabel} (${pt.date})`}
                                data-workload-tick-key={pt.key}
                                style={{ cursor: 'pointer', outline: 'none' }}
                                onClick={() => setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, pt.key))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, pt.key));
                                  }
                                }}
                              >
                                <rect x={-16} y={0} width={32} height={46} fill="transparent" />
                                <text
                                  x={0}
                                  y={isMobile ? 12 : 13}
                                  textAnchor="middle"
                                  fill={isSelected ? '#EA580C' : opponentTickColor}
                                  fontSize={chartLayout.workloadChart.xTickFontSize}
                                  fontWeight={isSelected ? 800 : 700}
                                  fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {pt.opponent}
                                </text>
                                <text
                                  x={0}
                                  y={isMobile ? 26 : 28}
                                  textAnchor="middle"
                                  fill={minLineStroke}
                                  fontSize={chartLayout.workloadChart.minTickFontSize}
                                  fontWeight={600}
                                  fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {pt.min}m
                                </text>
                                <text
                                  x={0}
                                  y={isMobile ? 39 : 42}
                                  textAnchor="middle"
                                  fill={pt.isBackToBack ? b2bAccent : restMutedColor}
                                  fontSize={chartLayout.workloadChart.restTickFontSize}
                                  fontWeight={pt.isBackToBack ? 800 : 600}
                                  fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {pt.restShortTag}
                                </text>
                              </g>
                            );
                          }}
                        />
                        <YAxis
                          yAxisId="left"
                          width={chartLayout.workloadChart.leftYAxisWidth}
                          stroke={axisColor}
                          fontSize={chartLayout.workloadChart.axisFontSize}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          width={chartLayout.workloadChart.rightYAxisWidth}
                          domain={plusMinusDomain}
                          stroke={pmLineStroke}
                          fontSize={chartLayout.workloadChart.axisFontSize}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(val: number) => (val > 0 ? `+${val}` : String(val))}
                        />
                        <ReferenceLine
                          yAxisId="right"
                          y={0}
                          stroke={avgLineStroke}
                          strokeDasharray="4 4"
                          strokeWidth={1.25}
                        />
                        <Bar
                          yAxisId="left"
                          dataKey="pts"
                          stackId="box"
                          name="Points"
                          fill={ptsBarFill}
                          barSize={chartLayout.workloadChart.barSize}
                          maxBarSize={chartLayout.workloadChart.maxBarSize}
                          isAnimationActive={false}
                          cursor="pointer"
                          shape={renderWorkloadBarSegment('pts', ptsBarFill)}
                          onClick={(_barData, index) => {
                            const pt = typeof index === 'number' ? workloadChartData[index] : undefined;
                            if (pt) {
                              setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, pt.key));
                            }
                          }}
                          background={(bgProps: {
                            x?: number;
                            y?: number;
                            width?: number;
                            height?: number;
                            index?: number;
                          }) => {
                            const { x = 0, y = 0, width = 0, height = 0, index } = bgProps;
                            const pt = typeof index === 'number' ? workloadChartData[index] : undefined;
                            if (!pt) return <g />;
                            const isSelected = pt.key === selectedWorkloadKey;
                            return (
                              <rect
                                x={x}
                                y={y}
                                width={width}
                                height={height}
                                rx={4}
                                fill={isSelected ? selectedColumnTint : 'transparent'}
                                style={{ cursor: 'pointer' }}
                                onClick={() => setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, pt.key))}
                              />
                            );
                          }}
                        />
                        <Bar
                          yAxisId="left"
                          dataKey="reb"
                          stackId="box"
                          name="Rebounds"
                          fill={rebBarFill}
                          barSize={chartLayout.workloadChart.barSize}
                          maxBarSize={chartLayout.workloadChart.maxBarSize}
                          isAnimationActive={false}
                          cursor="pointer"
                          shape={renderWorkloadBarSegment('reb', rebBarFill)}
                          onClick={(_barData, index) => {
                            const pt = typeof index === 'number' ? workloadChartData[index] : undefined;
                            if (pt) {
                              setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, pt.key));
                            }
                          }}
                        />
                        <Bar
                          yAxisId="left"
                          dataKey="ast"
                          stackId="box"
                          name="Assists"
                          fill={astBarFill}
                          barSize={chartLayout.workloadChart.barSize}
                          maxBarSize={chartLayout.workloadChart.maxBarSize}
                          isAnimationActive={false}
                          cursor="pointer"
                          shape={renderWorkloadBarSegment('ast', astBarFill)}
                          onClick={(_barData, index) => {
                            const pt = typeof index === 'number' ? workloadChartData[index] : undefined;
                            if (pt) {
                              setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, pt.key));
                            }
                          }}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="plusMinus"
                          name="Plus/Minus"
                          stroke={pmLineStroke}
                          strokeWidth={2}
                          isAnimationActive={false}
                          activeDot={false}
                          dot={(dotProps: {
                            cx?: number;
                            cy?: number;
                            payload?: WorkloadEvaluationPoint;
                          }) => {
                            const { cx, cy, payload } = dotProps;
                            if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                              return <g key={`empty-${cx}-${cy}`} />;
                            }
                            const fill = payload.plusMinus >= 0 ? aboveBarFill : belowBarFill;
                            const isSelected = payload.key === selectedWorkloadKey;
                            const baseRadius = payload.isBackToBack
                              ? chartLayout.workloadChart.b2bDotRadius
                              : chartLayout.workloadChart.dotRadius;
                            return (
                              <g
                                key={`pm-dot-${payload.key}`}
                                style={{ cursor: 'pointer' }}
                                onClick={() => setSelectedWorkloadKey((prev) => toggleInspectedItem(prev, payload.key))}
                              >
                                <circle cx={cx} cy={cy} r={10} fill="transparent" />
                                <circle
                                  cx={cx}
                                  cy={cy}
                                  r={isSelected ? baseRadius + 1.5 : baseRadius}
                                  fill={fill}
                                  stroke={
                                    isSelected
                                      ? selectedBarStroke
                                      : payload.isBackToBack
                                        ? b2bAccent
                                        : isDark
                                          ? '#121821'
                                          : '#FFFFFF'
                                  }
                                  strokeWidth={isSelected || payload.isBackToBack ? 2 : 1.5}
                                />
                              </g>
                            );
                          }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {inspectedWorkloadPoint && (
                  <CenteredChartInspector
                    testId="workload-inspector"
                    ariaLabel={`${inspectedWorkloadPoint.matchupLabel} workload details`}
                    closeLabel="Close workload inspector"
                    maxWidthClass="w-[min(92vw,320px)]"
                    onClose={() => setSelectedWorkloadKey(null)}
                  >
                    <div className="pr-7 flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">
                        {inspectedWorkloadPoint.matchupLabel}
                      </span>
                      <span
                        className="font-mono text-[10px] font-bold uppercase"
                        style={{ color: inspectedWorkloadPoint.isBackToBack ? b2bAccent : axisColor }}
                      >
                        {inspectedWorkloadPoint.isBackToBack ? 'BACK-TO-BACK' : inspectedWorkloadPoint.restLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {inspectedWorkloadPoint.date} · {inspectedWorkloadPoint.result} {inspectedWorkloadPoint.score}
                    </p>

                    <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 grid grid-cols-4 gap-2 text-center font-mono tabular-nums">
                      <div>
                        <p className="text-base font-bold leading-tight" style={{ color: ptsBarFill }}>
                          {inspectedWorkloadPoint.pts}
                        </p>
                        <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">PTS</p>
                      </div>
                      <div>
                        <p className="text-base font-bold leading-tight" style={{ color: rebBarFill }}>
                          {inspectedWorkloadPoint.reb}
                        </p>
                        <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">REB</p>
                      </div>
                      <div>
                        <p className="text-base font-bold leading-tight" style={{ color: astBarFill }}>
                          {inspectedWorkloadPoint.ast}
                        </p>
                        <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">AST</p>
                      </div>
                      <div>
                        <p className="text-base font-bold leading-tight text-slate-900 dark:text-white">
                          {inspectedWorkloadPoint.pts + inspectedWorkloadPoint.reb + inspectedWorkloadPoint.ast}
                        </p>
                        <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">PRA</p>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-white/10 grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400">Plus/Minus</span>
                      <span
                        className="text-right font-bold"
                        style={{ color: inspectedWorkloadPoint.plusMinus >= 0 ? aboveBarFill : belowBarFill }}
                      >
                        {formatSigned(inspectedWorkloadPoint.plusMinus)}
                      </span>

                      <span className="text-slate-500 dark:text-slate-400">3PT Made</span>
                      <span className="text-right font-bold text-slate-900 dark:text-white">
                        {inspectedWorkloadPoint.tpm}-{inspectedWorkloadPoint.tpa}
                      </span>

                      <span className="text-slate-500 dark:text-slate-400">Minutes</span>
                      <span className="text-right font-bold" style={{ color: minLineStroke }}>
                        {inspectedWorkloadPoint.min} MIN
                      </span>

                      <span className="text-slate-500 dark:text-slate-400">Days Rest</span>
                      <span
                        className="text-right font-semibold text-slate-700 dark:text-slate-300"
                        style={{ color: inspectedWorkloadPoint.isBackToBack ? b2bAccent : undefined }}
                      >
                        {inspectedWorkloadPoint.isBackToBack
                          ? '0 Days (B2B)'
                          : typeof inspectedWorkloadPoint.daysRest === 'number'
                            ? inspectedWorkloadPoint.daysRest === 1
                              ? '1 Day'
                              : `${inspectedWorkloadPoint.daysRest} Days`
                            : '—'}
                      </span>
                    </div>
                  </CenteredChartInspector>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                {isLoadingDetails
                  ? 'Loading workload, +/- and back-to-back game logs...'
                  : 'No recent regular-season games logged yet.'}
              </p>
            )}
          </section>

          {inspectedTrendPoint && (
            <CenteredChartInspector
              testId="trend-inspector-readout"
              ariaLabel={`${inspectedTrendPoint.season} multi-season stats`}
              closeLabel={`Close ${inspectedTrendPoint.season} season inspector`}
              maxWidthClass="w-[min(90vw,300px)]"
              onClose={() => setSelectedTrendSeason(null)}
            >
              <div className="pr-7">
                <p className="font-semibold text-sm text-slate-900 dark:text-white">
                  {inspectedTrendPoint.season} Season
                </p>
                <p className="mt-0.5 text-[11px] font-mono text-[#EA580C] font-bold">
                  {METRIC_LABELS[trendMetric]}: {formatTrendValue(trendMetric, inspectedTrendPoint[trendMetric])}
                </p>
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{inspectedTrendPoint.ppg.toFixed(1)}</p>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">PPG</p>
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{inspectedTrendPoint.rpg.toFixed(1)}</p>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">RPG</p>
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{inspectedTrendPoint.apg.toFixed(1)}</p>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">APG</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{inspectedTrendPoint.fgPct.toFixed(1)}%</p>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">FG%</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{inspectedTrendPoint.tsPct.toFixed(1)}%</p>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">TS%</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{inspectedTrendPoint.per.toFixed(1)}</p>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">PER</p>
                </div>
              </div>
            </CenteredChartInspector>
          )}
      </div>
    </div>
  );
};
