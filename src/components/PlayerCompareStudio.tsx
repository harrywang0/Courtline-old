import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { Bookmark, Trash2 } from 'lucide-react';
import { NBA_TEAMS, NBA_TEAM_LIST } from '../data/nbaTeams';
import { useIsMobileViewport } from '../hooks/useIsMobileViewport';
import type {
  NBAPlayer,
  NextTeamMatchup,
  OpponentHistoricalSplit,
  SavedComparisonPreset,
  StatScope,
  TrendMetricKey,
} from '../types/nba';
import { getResponsiveChartLayout, toggleInspectedItem } from '../utils/chartLayout';
import {
  buildHistoricalFormSeries,
  buildPlayerVsTeamComparisonRows,
  computeOpponentSplitFromGameLog,
  computeRadarScoresForSummaries,
  computeRecentGamesSummary,
  FORM_METRIC_ORDER,
  formatCombinedFormAvgLabel,
  getEffectiveMatchupStats,
  getLastOpponentGames,
  getRecentGamesMetricAverage,
  getScopedStats,
  METRIC_LABELS,
  toggleFormMetric,
  type FormMetricKey,
  type HistoricalFormPoint,
} from '../utils/nbaAnalytics';
import { CenteredChartInspector } from './CenteredChartInspector';
import { PlayerAvatar } from './PlayerAvatar';

interface PlayerCompareStudioProps {
  players: NBAPlayer[];
  seasonLabel: string;
  isLoadingHistory?: boolean;
  focusPlayer: NBAPlayer | null;
  focusMatchup: NextTeamMatchup | null;
  isLoadingMatchup?: boolean;
  savedComparisons: SavedComparisonPreset[];
  isDark: boolean;
  isSignedIn: boolean;
  onSelectFocusPlayer: (playerId: string) => void;
  onSaveComparison: (name: string, playerIds: string[], scope: StatScope) => void;
  onDeleteComparison: (id: string) => void;
  onSelectPlayerDetail: (player: NBAPlayer) => void;
}

const COMPARE_METRICS: TrendMetricKey[] = ['ppg', 'rpg', 'apg', 'tsPct', 'threePct', 'per'];
const FORM_METRICS: { key: FormMetricKey; label: string; shortLabel: string }[] = [
  { key: 'pts', label: 'Points', shortLabel: 'PTS' },
  { key: 'reb', label: 'Rebounds', shortLabel: 'REB' },
  { key: 'ast', label: 'Assists', shortLabel: 'AST' },
  { key: 'tpm', label: '3PT', shortLabel: '3PT' },
];

function formatSignedDelta(delta: number | null, unit = ''): string {
  if (delta === null) return '—';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)}${unit}`;
}

export const PlayerCompareStudio: React.FC<PlayerCompareStudioProps> = ({
  players,
  seasonLabel,
  isLoadingHistory = false,
  focusPlayer,
  focusMatchup,
  savedComparisons,
  isDark,
  isSignedIn,
  onSelectFocusPlayer,
  onSaveComparison,
  onDeleteComparison,
  onSelectPlayerDetail,
}) => {
  const isMobile = useIsMobileViewport();
  const [baselineScope, setBaselineScope] = useState<'season' | 'career'>('season');
  const [customOpponent, setCustomOpponent] = useState<string | null>(null);
  const [selectedFormMetrics, setSelectedFormMetrics] = useState<FormMetricKey[]>(['pts']);
  const [chartMode, setChartMode] = useState<'bars' | 'trend'>('bars');
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('ppg');
  const [presetName, setPresetName] = useState('');
  const [saveError, setSaveError] = useState('');
  const [selectedLast6Key, setSelectedLast6Key] = useState<string | null>(null);
  const [selectedBarMetric, setSelectedBarMetric] = useState<string | null>(null);
  const [selectedSeasonTrend, setSelectedSeasonTrend] = useState<string | null>(null);
  const compareChartLayout = useMemo(() => getResponsiveChartLayout(isMobile, 6), [isMobile]);

  // Cache of fetched ESPN multi-season opponent splits keyed by `${espnId}:${opponent}`
  const [opponentSplits, setOpponentSplits] = useState<Record<string, OpponentHistoricalSplit>>({});
  const [loadingSplitKeys, setLoadingSplitKeys] = useState<Record<string, boolean>>({});
  const splitRequestsRef = useRef<Set<string>>(new Set());

  // Reset custom opponent whenever focus player changes so we always default to their current/next matchup
  useEffect(() => {
    setCustomOpponent(null);
    setSelectedLast6Key(null);
    setSelectedBarMetric(null);
    setSelectedSeasonTrend(null);
  }, [focusPlayer?.id]);

  // Active opponent team: custom team if explicitly picked, else current/next game opponent
  const activeOpponent = useMemo(() => {
    if (customOpponent && customOpponent !== focusPlayer?.team) {
      return customOpponent;
    }
    if (focusMatchup?.opponent && focusMatchup.opponent !== focusPlayer?.team) {
      return focusMatchup.opponent;
    }
    return NBA_TEAM_LIST.find((t) => t.tricode !== focusPlayer?.team)?.tricode ?? 'BOS';
  }, [customOpponent, focusMatchup, focusPlayer?.team]);

  // Fetch live multi-season ESPN split for focusPlayer vs activeOpponent
  useEffect(() => {
    if (!focusPlayer?.espnId || !activeOpponent || activeOpponent === focusPlayer.team) return;
    const key = `${focusPlayer.espnId}:${activeOpponent}`;
    if (opponentSplits[key] || splitRequestsRef.current.has(key)) return;

    splitRequestsRef.current.add(key);
    setLoadingSplitKeys((prev) => ({ ...prev, [key]: true }));

    fetch(
      `/api/nba/player/${encodeURIComponent(focusPlayer.espnId)}/vs/${encodeURIComponent(activeOpponent)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OpponentHistoricalSplit | null) => {
        if (data && typeof data.gamesPlayed === 'number') {
          setOpponentSplits((prev) => ({ ...prev, [key]: data }));
        }
      })
      .catch(() => {
        // Fallback to recent game-log split handled below
      })
      .finally(() => {
        splitRequestsRef.current.delete(key);
        setLoadingSplitKeys((prev) => {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        });
      });
  }, [focusPlayer?.espnId, focusPlayer?.team, activeOpponent, opponentSplits]);

  const splitKey =
    focusPlayer?.espnId && activeOpponent ? `${focusPlayer.espnId}:${activeOpponent}` : '';
  const isSplitLoading = Boolean(splitKey && loadingSplitKeys[splitKey]);

  const activeSplit = useMemo<OpponentHistoricalSplit | null>(() => {
    if (!focusPlayer || !activeOpponent || activeOpponent === focusPlayer.team) return null;
    const fetched = splitKey ? opponentSplits[splitKey] : undefined;
    if (fetched) return fetched;
    const localSplit = computeOpponentSplitFromGameLog(focusPlayer, activeOpponent);
    return localSplit.hasHistory ? localSplit : null;
  }, [focusPlayer, activeOpponent, splitKey, opponentSplits]);

  const hasHistory = Boolean(activeSplit && activeSplit.hasHistory && activeSplit.gamesPlayed > 0);

  const baselineStats = useMemo(
    () => (focusPlayer ? getScopedStats(focusPlayer, baselineScope) : null),
    [focusPlayer, baselineScope]
  );

  const vsTeamStats = useMemo(
    () => (focusPlayer ? getEffectiveMatchupStats(focusPlayer, activeSplit) : null),
    [focusPlayer, activeSplit]
  );

  const comparisonRows = useMemo(
    () =>
      focusPlayer
        ? buildPlayerVsTeamComparisonRows(focusPlayer, activeSplit, baselineScope)
        : [],
    [focusPlayer, activeSplit, baselineScope]
  );

  // Last 6 historical games of focusPlayer vs activeOpponent (fetched across seasons & prior teams from ESPN)
  const last6Games = useMemo(
    () => (focusPlayer ? getLastOpponentGames(focusPlayer, activeOpponent, activeSplit, 6) : []),
    [focusPlayer, activeOpponent, activeSplit]
  );

  const hasPriorTeamGames = useMemo(
    () => last6Games.some((g) => Boolean(g.team && focusPlayer?.team && g.team !== focusPlayer.team)),
    [last6Games, focusPlayer?.team]
  );

  const last6Summary = useMemo(
    () =>
      focusPlayer
        ? computeRecentGamesSummary(last6Games, focusPlayer.seasonStats, Boolean(focusPlayer.liveBox))
        : null,
    [focusPlayer, last6Games]
  );

  const orderedSelectedFormMetrics = useMemo<FormMetricKey[]>(
    () => FORM_METRIC_ORDER.filter((key) => selectedFormMetrics.includes(key)),
    [selectedFormMetrics]
  );
  const isSingleFormMetric = orderedSelectedFormMetrics.length === 1;
  const isAllFormMetrics = orderedSelectedFormMetrics.length === FORM_METRIC_ORDER.length;
  const primaryFormMetric: FormMetricKey = orderedSelectedFormMetrics[0] ?? 'pts';

  const last6Baselines = useMemo<Record<FormMetricKey, number>>(
    () => ({
      pts: getRecentGamesMetricAverage(last6Summary, 'pts'),
      reb: getRecentGamesMetricAverage(last6Summary, 'reb'),
      ast: getRecentGamesMetricAverage(last6Summary, 'ast'),
      tpm: getRecentGamesMetricAverage(last6Summary, 'tpm'),
    }),
    [last6Summary]
  );

  const last6Baseline = last6Baselines[primaryFormMetric];
  const combinedLast6Baseline = useMemo(
    () =>
      Math.round(
        orderedSelectedFormMetrics.reduce((sum, key) => sum + last6Baselines[key], 0) * 10
      ) / 10,
    [orderedSelectedFormMetrics, last6Baselines]
  );

  const last6BaselineLabel = `L${last6Games.length || 6} Historical Avg`;

  const last6ChartData = useMemo(
    () => buildHistoricalFormSeries(last6Games, primaryFormMetric, last6Baseline),
    [last6Games, primaryFormMetric, last6Baseline]
  );

  const last6ChartLookup = useMemo(() => {
    const map = new Map<string, HistoricalFormPoint>();
    for (const pt of last6ChartData) {
      map.set(pt.key, pt);
    }
    return map;
  }, [last6ChartData]);

  const last6AboveCount = useMemo(
    () => last6ChartData.filter((pt) => pt.isAboveAvg).length,
    [last6ChartData]
  );
  const last6BelowCount = last6ChartData.length - last6AboveCount;

  const baselineLabel = baselineScope === 'season' ? `${seasonLabel} Avg` : 'Career Avg';

  // Grouped bar chart comparing vs Opponent Team against Season / Career Baseline
  const barChartData = useMemo(() => {
    if (!vsTeamStats || !baselineStats) return [];
    const cats: { metric: string; key: 'ppg' | 'rpg' | 'apg' | 'tpm' | 'per' | 'mpg' }[] = [
      { metric: 'PPG', key: 'ppg' },
      { metric: 'RPG', key: 'rpg' },
      { metric: 'APG', key: 'apg' },
      { metric: '3PT', key: 'tpm' },
      { metric: 'PER', key: 'per' },
      { metric: 'MPG', key: 'mpg' },
    ];
    return cats.map((c) => ({
      metric: c.metric,
      vsTeam: hasHistory ? vsTeamStats[c.key] : 0,
      baseline: baselineStats[c.key],
    }));
  }, [vsTeamStats, baselineStats, hasHistory]);

  // Season-by-season trend vs activeOpponent
  const seasonTrendData = useMemo(() => {
    if (!activeSplit || activeSplit.bySeason.length === 0) return [];
    return activeSplit.bySeason.map((entry) => ({
      season: entry.season,
      gp: entry.gp,
      value: entry[trendMetric],
    }));
  }, [activeSplit, trendMetric]);

  const baselineMetricRefValue = useMemo(() => {
    if (!baselineStats) return 0;
    return baselineStats[trendMetric];
  }, [baselineStats, trendMetric]);

  // Radar overlaying Player vs Opponent Team against Player's Season / Career Baseline
  const radarData = useMemo(() => {
    if (!vsTeamStats || !baselineStats) return [];
    return computeRadarScoresForSummaries([
      { id: 'vsTeam', stats: vsTeamStats },
      { id: 'baseline', stats: baselineStats },
    ]);
  }, [vsTeamStats, baselineStats]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!focusPlayer) return;
    const trimmed = presetName.trim();
    if (trimmed.length < 2) {
      setSaveError('Enter a name (at least 2 characters) to save this matchup.');
      return;
    }
    setSaveError('');
    // Encode [playerId, `team-${opponent}`] to stay 100% compatible with Firestore validation rules
    onSaveComparison(trimmed, [focusPlayer.id, `team-${activeOpponent}`], baselineScope);
    setPresetName('');
  };

  const handleLoadPreset = (preset: SavedComparisonPreset) => {
    const firstId = preset.playerIds[0];
    const secondId = preset.playerIds[1];
    if (firstId && players.some((p) => p.id === firstId)) {
      onSelectFocusPlayer(firstId);
    }
    if (secondId?.startsWith('team-')) {
      const opp = secondId.slice(5);
      if (NBA_TEAMS[opp]) {
        setCustomOpponent(opp);
      }
    } else if (secondId) {
      const legacySecond = players.find((p) => p.id === secondId);
      if (legacySecond) {
        setCustomOpponent(legacySecond.team);
      }
    }
    if (preset.statScope === 'career') {
      setBaselineScope('career');
    } else {
      setBaselineScope('season');
    }
  };

  const gridStroke = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const aboveBarFill = isDark ? '#10B981' : '#059669';
  const belowBarFill = isDark ? '#EF4444' : '#DC2626';
  const avgLineStroke = isDark ? '#E2E8F0' : '#334155';
  const homeTickColor = isDark ? '#38BDF8' : '#0369A1';
  const awayTickColor = isDark ? '#FBBF24' : '#B45309';
  const opponentTickColor = isDark ? '#E2E8F0' : '#0F172A';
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
  const selectedFormMetricLabel = FORM_METRICS.find((m) => m.key === primaryFormMetric)?.label ?? 'Points';
  const selectedColumnTint = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
  const selectedBarStroke = isDark ? '#F8FAFC' : '#0F172A';

  const renderLast6BarSegment =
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
      const isDimmed = Boolean(selectedLast6Key && payload.key !== selectedLast6Key);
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
          data-compare-form-bar-metric={segment}
          data-compare-form-bar-key={payload.key}
        />
      );
    };

  useEffect(() => {
    setSelectedLast6Key(null);
    setSelectedBarMetric(null);
    setSelectedSeasonTrend(null);
  }, [activeOpponent]);

  useEffect(() => {
    if (selectedFormMetrics.length === 0) {
      setSelectedLast6Key(null);
    }
  }, [selectedFormMetrics.length]);

  useEffect(() => {
    setSelectedSeasonTrend(null);
  }, [trendMetric]);

  const inspectedLast6Point = useMemo(
    () => (selectedLast6Key ? last6ChartLookup.get(selectedLast6Key) ?? null : null),
    [last6ChartLookup, selectedLast6Key]
  );

  const inspectedBarMetricPoint = useMemo(
    () => (selectedBarMetric ? barChartData.find((d) => d.metric === selectedBarMetric) ?? null : null),
    [barChartData, selectedBarMetric]
  );

  const inspectedSeasonPoint = useMemo(
    () => (selectedSeasonTrend ? seasonTrendData.find((d) => d.season === selectedSeasonTrend) ?? null : null),
    [seasonTrendData, selectedSeasonTrend]
  );

  if (!focusPlayer) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-10 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Loading NBA player roster...
        </p>
      </div>
    );
  }

  const playerTeamInfo = NBA_TEAMS[focusPlayer.team];
  const oppTeamInfo = NBA_TEAMS[activeOpponent];
  const playerLastName = focusPlayer.name.split(' ').slice(-1)[0];

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-slate-900 dark:text-white">
          Player vs Team Matchup
        </h1>
        <p className="mt-0.5 text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-snug">
          Game history &amp; opponent splits.
        </p>
      </div>

      {/* First Window: Selected Player Profile & Last 6 Games History */}
      <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] overflow-hidden">
        {/* Player Identity Header + Season Avg Summary Window (matches Players tab) */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-slate-200 dark:border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectPlayerDetail(focusPlayer)}
              className="flex items-center gap-3.5 text-left group min-w-0"
            >
              <PlayerAvatar
                team={focusPlayer.team}
                jersey={focusPlayer.jersey}
                name={focusPlayer.name}
                headshotUrl={focusPlayer.headshotUrl}
                size="md"
              />
              <div className="min-w-0">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-[#EA580C] transition-colors truncate leading-none">
                  {focusPlayer.name}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                  {playerTeamInfo ? `${playerTeamInfo.city} ${playerTeamInfo.name}` : focusPlayer.team} ·{' '}
                  {focusPlayer.position} · #{focusPlayer.jersey} · Age {focusPlayer.age}
                  {focusPlayer.dataSource === 'espn' ? ' · Live ESPN Stats' : ''}
                </p>
              </div>
            </button>
          </div>

          <div
            data-testid="matchup-season-avg-card"
            className="w-full lg:w-[460px] xl:w-[510px] shrink-0 h-[94px] sm:h-[96px] rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0B0F14]/70 px-3 sm:px-3.5 py-2 flex flex-col justify-center gap-1"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                {seasonLabel} Avg
              </p>
              <span className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap leading-none">
                {focusPlayer.seasonStats.gp} GP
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
                    {focusPlayer.seasonStats.ppg.toFixed(1)}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                    Car {focusPlayer.careerStats.ppg.toFixed(1)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none">
                    RPG
                  </p>
                  <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                    {focusPlayer.seasonStats.rpg.toFixed(1)}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                    Car {focusPlayer.careerStats.rpg.toFixed(1)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none">
                    APG
                  </p>
                  <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                    {focusPlayer.seasonStats.apg.toFixed(1)}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap leading-none">
                    Car {focusPlayer.careerStats.apg.toFixed(1)}
                  </p>
                </div>
              </div>

              {/* Efficiency: True Shooting with 3PT% and FG% underneath */}
              <div
                data-testid="matchup-efficiency-card"
                className="col-span-4 border-l border-slate-200 dark:border-white/10 pl-2.5 sm:pl-3 font-mono tabular-nums min-w-0"
              >
                <p className="text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 leading-none truncate">
                  <span className="sm:hidden">TS%</span>
                  <span className="hidden sm:inline">True Shooting</span>
                </p>
                <p className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-none">
                  {focusPlayer.seasonStats.tsPct.toFixed(1)}%
                </p>
                <div className="mt-1 space-y-0.5 text-[10px] sm:text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 leading-none">
                  <p className="whitespace-nowrap">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">3PT%</span>{' '}
                    {focusPlayer.seasonStats.threePct.toFixed(1)}%
                  </p>
                  <p className="whitespace-nowrap">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">FG%</span>{' '}
                    {focusPlayer.seasonStats.fgPct.toFixed(1)}%
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-3.5 sm:px-5 pt-2.5 pb-4 sm:pt-3.5 sm:pb-5 space-y-3.5 sm:space-y-4">
          {/* Live Game Callout (if active tonight) */}
          {focusPlayer.liveBox && (
            <div className="rounded-lg border border-[#EA580C]/35 bg-slate-50/70 dark:bg-[#0B0F14]/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <p className="text-xs font-mono font-semibold text-[#EA580C]">
                  Live Tonight · {focusPlayer.liveBox.quarter} {focusPlayer.liveBox.clock} vs {focusPlayer.liveBox.opponent}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {focusPlayer.liveBox.min} MIN · {focusPlayer.liveBox.fgm}-{focusPlayer.liveBox.fga} FG ·{' '}
                  {focusPlayer.liveBox.tpm}-{focusPlayer.liveBox.tpa} 3PT
                </p>
              </div>
              <div className="flex items-center gap-5 font-mono tabular-nums">
                <div>
                  <span className="text-lg font-bold text-slate-900 dark:text-white block">{focusPlayer.liveBox.pts}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">PTS</span>
                </div>
                <div>
                  <span className="text-lg font-semibold text-slate-800 dark:text-slate-200 block">{focusPlayer.liveBox.reb}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">REB</span>
                </div>
                <div>
                  <span className="text-lg font-semibold text-slate-800 dark:text-slate-200 block">{focusPlayer.liveBox.ast}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">AST</span>
                </div>
                <div>
                  <span className="text-lg font-semibold text-slate-800 dark:text-slate-200 block">{focusPlayer.liveBox.stl}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">STL</span>
                </div>
                <div>
                  <span className="text-lg font-semibold text-slate-800 dark:text-slate-200 block">{focusPlayer.liveBox.blk}</span>
                  <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">BLK</span>
                </div>
              </div>
            </div>
          )}

          {/* Last 6 Games vs Opponent Team History (Chart + 6-Game Box Score Log) */}
          <div
            className={`${
              focusPlayer.liveBox ? 'pt-3 border-t border-slate-100 dark:border-white/8 ' : ''
            }space-y-2.5 sm:space-y-3`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
              <div>
                <h3 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                  Last {last6Games.length || 6} Games vs {activeOpponent} History
                </h3>
                <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
                  {isSingleFormMetric
                    ? `Dashed line marks ${last6BaselineLabel} (${last6Baseline.toFixed(1)})`
                    : orderedSelectedFormMetrics.length > 1
                      ? formatCombinedFormAvgLabel(orderedSelectedFormMetrics, combinedLast6Baseline)
                      : 'Toggle any stat below to display on chart'}
                  {last6Games.length > 0 && last6Summary && (
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {' '}
                      · L{last6Games.length} vs {activeOpponent}: {last6Summary.ppg.toFixed(1)} PPG ·{' '}
                      {last6Summary.rpg.toFixed(1)} RPG · {last6Summary.apg.toFixed(1)} APG ·{' '}
                      {last6Summary.tpm.toFixed(1)} 3PT · {last6Summary.fgPct.toFixed(1)}% FG
                    </span>
                  )}
                </p>
              </div>

              <div role="group" aria-label="Last 6 games stats" className="flex flex-wrap gap-1">
                {FORM_METRICS.map((m) => {
                  const isActive = selectedFormMetrics.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setSelectedFormMetrics((prev) => toggleFormMetric(prev, m.key))}
                      aria-pressed={isActive}
                      data-testid={`compare-form-metric-toggle-${m.key}`}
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
                  data-testid="compare-form-metric-toggle-all"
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

            {last6ChartData.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left: Single-Stat Green/Red or Multi-Stat Stacked Bar Chart vs L6 Historical Average */}
                <div className="lg:col-span-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[10px] sm:text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {isSingleFormMetric ? (
                        <>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-xs"
                              style={{ backgroundColor: aboveBarFill }}
                              aria-hidden="true"
                            />
                            <span className="text-slate-800 dark:text-slate-200 font-semibold">
                              Above ({last6AboveCount})
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-xs"
                              style={{ backgroundColor: belowBarFill }}
                              aria-hidden="true"
                            />
                            <span className="text-slate-800 dark:text-slate-200 font-semibold">
                              Below ({last6BelowCount})
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block w-3.5 border-t-2 border-dashed"
                              style={{ borderColor: avgLineStroke }}
                              aria-hidden="true"
                            />
                            <span>L{last6Games.length || 6} Avg ({last6Baseline.toFixed(1)})</span>
                          </span>
                        </>
                      ) : orderedSelectedFormMetrics.length > 1 ? (
                        <>
                          {orderedSelectedFormMetrics.map((metricKey) => {
                            const meta = FORM_METRICS.find((g) => g.key === metricKey)!;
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
                                  ({last6Baselines[metricKey].toFixed(1)})
                                </span>
                              </span>
                            );
                          })}
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block w-3.5 border-t-2 border-dashed"
                              style={{ borderColor: avgLineStroke }}
                              aria-hidden="true"
                            />
                            <span>L{last6Games.length || 6} Avg ({combinedLast6Baseline.toFixed(1)})</span>
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          All stats hidden
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold" style={{ color: homeTickColor }}>
                        {isMobile ? 'H' : 'HOME'}
                      </span>
                      <span className="text-slate-400 dark:text-slate-600">/</span>
                      <span className="font-semibold" style={{ color: awayTickColor }}>
                        {isMobile ? 'A' : 'AWAY'}
                      </span>
                    </div>
                  </div>

                  {orderedSelectedFormMetrics.length > 0 ? (
                    <>
                      <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        Tap a bar to inspect
                      </p>

                      <div className="h-48 sm:h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart
                            key={`compare-form-chart-${orderedSelectedFormMetrics.join('-')}`}
                            data={last6ChartData}
                            barCategoryGap="8%"
                            margin={isMobile ? { top: 8, right: 6, left: -8, bottom: 10 } : { top: 8, right: 8, left: -12, bottom: 14 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                            <XAxis
                              dataKey="key"
                              stroke={axisColor}
                              tickLine={false}
                              axisLine={false}
                              interval={0}
                              height={hasPriorTeamGames ? (isMobile ? 48 : 52) : isMobile ? 38 : 42}
                              tick={(tickProps: {
                                x?: string | number;
                                y?: string | number;
                                payload?: { value?: string | number };
                              }) => {
                                const { x = 0, y = 0, payload } = tickProps;
                                const key = payload?.value !== undefined ? String(payload.value) : '';
                                const pt = key ? last6ChartLookup.get(key) : undefined;
                                if (!pt) return <g />;
                                const isSelected = pt.key === selectedLast6Key;
                                const isDifferentTeam = Boolean(pt.team && pt.team !== focusPlayer.team);
                                return (
                                  <g
                                    transform={`translate(${x},${y})`}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`Inspect ${pt.matchupLabel}${isDifferentTeam && pt.team ? ` with ${pt.team}` : ''} (${pt.date})`}
                                    data-compare-tick-key={pt.key}
                                    data-compare-tick-team={pt.team ?? ''}
                                    style={{ cursor: 'pointer', outline: 'none' }}
                                    onClick={() => setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key))}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key));
                                      }
                                    }}
                                  >
                                    <rect x={-18} y={0} width={36} height={hasPriorTeamGames ? 46 : 34} fill="transparent" />
                                    <text
                                      x={0}
                                      y={13}
                                      textAnchor="middle"
                                      fill={isSelected ? '#EA580C' : opponentTickColor}
                                      fontSize={isMobile ? 11 : 11.5}
                                      fontWeight={isSelected ? 800 : 700}
                                      fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                    >
                                      {pt.opponent}
                                    </text>
                                    <text
                                      x={0}
                                      y={27}
                                      textAnchor="middle"
                                      fill={pt.home ? homeTickColor : awayTickColor}
                                      fontSize={9.5}
                                      fontWeight={700}
                                      fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                    >
                                      {isMobile ? (pt.home ? 'H' : 'A') : pt.home ? 'HOME' : 'AWAY'}
                                    </text>
                                    {hasPriorTeamGames && pt.team && (
                                      <text
                                        x={0}
                                        y={40}
                                        textAnchor="middle"
                                        fill={isDifferentTeam ? '#EA580C' : axisColor}
                                        fontSize={9}
                                        fontWeight={isDifferentTeam ? 700 : 500}
                                        fontFamily="JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                      >
                                        {isMobile ? pt.team : `w/${pt.team}`}
                                      </text>
                                    )}
                                  </g>
                                );
                              }}
                            />
                            <YAxis
                              width={isMobile ? 28 : 34}
                              stroke={axisColor}
                              fontSize={isMobile ? 10 : 11}
                              tickLine={false}
                              axisLine={false}
                            />
                            {isSingleFormMetric ? (
                              <>
                                <Bar
                                  dataKey="value"
                                  name={selectedFormMetricLabel}
                                  radius={[4, 4, 0, 0]}
                                  maxBarSize={isMobile ? 34 : 38}
                                  isAnimationActive={false}
                                  cursor="pointer"
                                  onClick={(_barData, index) => {
                                    const pt = typeof index === 'number' ? last6ChartData[index] : undefined;
                                    if (pt) {
                                      setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key));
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
                                    const pt = typeof index === 'number' ? last6ChartData[index] : undefined;
                                    if (!pt) return <g />;
                                    const isSelected = pt.key === selectedLast6Key;
                                    return (
                                      <rect
                                        x={x}
                                        y={y}
                                        width={width}
                                        height={height}
                                        rx={4}
                                        fill={isSelected ? selectedColumnTint : 'transparent'}
                                        style={{ cursor: 'pointer' }}
                                        onClick={() => setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key))}
                                      />
                                    );
                                  }}
                                >
                                  {last6ChartData.map((entry) => {
                                    const isSelected = entry.key === selectedLast6Key;
                                    return (
                                      <Cell
                                        key={entry.key}
                                        fill={entry.isAboveAvg ? aboveBarFill : belowBarFill}
                                        fillOpacity={selectedLast6Key && !isSelected ? 0.42 : 1}
                                        stroke={isSelected ? selectedBarStroke : 'none'}
                                        strokeWidth={isSelected ? 1.75 : 0}
                                      />
                                    );
                                  })}
                                </Bar>
                                <ReferenceLine
                                  y={last6Baseline}
                                  stroke={avgLineStroke}
                                  strokeDasharray="4 4"
                                  strokeWidth={1.75}
                                />
                              </>
                            ) : (
                              <>
                                {orderedSelectedFormMetrics.map((metricKey, metricIdx) => {
                                  const meta = FORM_METRICS.find((g) => g.key === metricKey)!;
                                  return (
                                    <Bar
                                      key={metricKey}
                                      dataKey={metricKey}
                                      stackId="compareForm"
                                      name={meta.label}
                                      fill={formMetricColors[metricKey]}
                                      maxBarSize={isMobile ? 34 : 38}
                                      isAnimationActive={false}
                                      cursor="pointer"
                                      shape={renderLast6BarSegment(metricKey, formMetricColors[metricKey])}
                                      onClick={(_barData, index) => {
                                        const pt = typeof index === 'number' ? last6ChartData[index] : undefined;
                                        if (pt) {
                                          setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key));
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
                                              const pt = typeof index === 'number' ? last6ChartData[index] : undefined;
                                              if (!pt) return <g />;
                                              const isSelected = pt.key === selectedLast6Key;
                                              return (
                                                <rect
                                                  x={x}
                                                  y={y}
                                                  width={width}
                                                  height={height}
                                                  rx={4}
                                                  fill={isSelected ? selectedColumnTint : 'transparent'}
                                                  style={{ cursor: 'pointer' }}
                                                  onClick={() => setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key))}
                                                />
                                              );
                                            }
                                          : undefined
                                      }
                                    />
                                  );
                                })}
                                <ReferenceLine
                                  y={combinedLast6Baseline}
                                  stroke={avgLineStroke}
                                  strokeDasharray="4 4"
                                  strokeWidth={1.75}
                                />
                              </>
                            )}
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    </>
                  ) : (
                    <div
                      data-testid="compare-form-empty-selection"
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

                  {inspectedLast6Point && orderedSelectedFormMetrics.length > 0 && (
                    <CenteredChartInspector
                      testId="compare-form-inspector"
                      ariaLabel={`${inspectedLast6Point.matchupLabel} matchup game details`}
                      closeLabel="Close matchup game inspector"
                      maxWidthClass="w-[min(90vw,300px)]"
                      onClose={() => setSelectedLast6Key(null)}
                    >
                      <div className="pr-7 flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">
                          {inspectedLast6Point.matchupLabel}
                        </span>
                        <span
                          className="font-mono text-[10px] font-bold uppercase"
                          style={{ color: inspectedLast6Point.home ? homeTickColor : awayTickColor }}
                        >
                          {inspectedLast6Point.venueLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {inspectedLast6Point.date}
                        {inspectedLast6Point.team && inspectedLast6Point.team !== focusPlayer.team
                          ? ` · w/ ${inspectedLast6Point.team}`
                          : ''}{' '}
                        · {inspectedLast6Point.result} {inspectedLast6Point.score}
                      </p>
                      {isSingleFormMetric ? (
                        <>
                          <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 flex items-baseline justify-between gap-3 font-mono tabular-nums">
                            <span className="text-base font-bold text-slate-900 dark:text-white">
                              {inspectedLast6Point.value} {selectedFormMetricLabel}
                              {primaryFormMetric === 'tpm' && (
                                <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                                  ({inspectedLast6Point.tpm}-{inspectedLast6Point.tpa})
                                </span>
                              )}
                            </span>
                            <span
                              className="font-semibold whitespace-nowrap"
                              style={{ color: inspectedLast6Point.isAboveAvg ? aboveBarFill : belowBarFill }}
                            >
                              {inspectedLast6Point.deltaFromAvg >= 0 ? '+' : ''}
                              {inspectedLast6Point.deltaFromAvg.toFixed(1)}
                            </span>
                          </div>
                          <p className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {last6BaselineLabel}: {inspectedLast6Point.baseline.toFixed(1)}
                          </p>
                        </>
                      ) : (
                        <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 space-y-1.5 font-mono tabular-nums text-xs">
                          {orderedSelectedFormMetrics.map((metricKey) => {
                            const meta = FORM_METRICS.find((g) => g.key === metricKey)!;
                            const val = inspectedLast6Point[metricKey];
                            const base = last6Baselines[metricKey];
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
                                        ({inspectedLast6Point.tpm}-{inspectedLast6Point.tpa})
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
                            const totalVal = orderedSelectedFormMetrics.reduce(
                              (sum, key) => sum + inspectedLast6Point[key],
                              0
                            );
                            const totalDelta = Math.round((totalVal - combinedLast6Baseline) * 10) / 10;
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
                                    avg {combinedLast6Baseline.toFixed(1)}
                                  </span>
                                  <span
                                    className="font-semibold min-w-[36px] text-right"
                                    style={{ color: totalVal >= combinedLast6Baseline ? aboveBarFill : belowBarFill }}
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
                </div>

                {/* Right: Compact Last 6 Games Box Score Log */}
                <div className="lg:col-span-7 overflow-x-auto">
                  <table className="w-full min-w-[500px] text-xs">
                    <thead>
                      <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-white/10">
                        <th className="py-2 pr-2 text-left font-medium">Date</th>
                        <th className="py-2 px-2 text-left font-medium">Matchup</th>
                        <th className="py-2 px-2 text-left font-medium">Result</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">MIN</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">PTS</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">REB</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">AST</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">STL</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">BLK</th>
                        <th className="py-2 px-1.5 text-right font-mono font-medium">FG</th>
                        <th className="py-2 pl-1.5 text-right font-mono font-medium">3PT</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums divide-y divide-slate-100 dark:divide-white/8">
                      {[...last6Games].reverse().map((g, idx) => (
                        <tr key={`${g.gameId}-${idx}`}>
                          <td className="py-2 pr-2 font-sans text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {g.date}
                          </td>
                          <td className="py-2 px-2 font-sans font-medium text-slate-900 dark:text-slate-200 whitespace-nowrap">
                            {g.home ? 'vs' : '@'} {g.opponent}
                            {g.team && g.team !== focusPlayer.team && (
                              <span
                                className="ml-1.5 font-mono text-[10px] font-semibold text-[#EA580C]"
                                title={`Played with ${g.team}`}
                              >
                                ({g.team})
                              </span>
                            )}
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
                          <td className="py-2 px-1.5 text-right text-slate-600 dark:text-slate-400">{g.min}</td>
                          <td className="py-2 px-1.5 text-right font-bold text-slate-900 dark:text-white">{g.pts}</td>
                          <td className="py-2 px-1.5 text-right text-slate-700 dark:text-slate-300">{g.reb}</td>
                          <td className="py-2 px-1.5 text-right text-slate-700 dark:text-slate-300">{g.ast}</td>
                          <td className="py-2 px-1.5 text-right text-slate-600 dark:text-slate-400">{g.stl}</td>
                          <td className="py-2 px-1.5 text-right text-slate-600 dark:text-slate-400">{g.blk}</td>
                          <td className="py-2 px-1.5 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {g.fgm}-{g.fga}
                          </td>
                          <td className="py-2 pl-1.5 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {g.tpm}-{g.tpa}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                {isSplitLoading || isLoadingHistory
                  ? `Loading last 6 ESPN games for ${focusPlayer.name} vs ${activeOpponent}...`
                  : `${focusPlayer.name} has no prior regular-season games logged against ${oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : activeOpponent}.`}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Primary Visuals: Historical vs Opponent Averages/Trend + Impact Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-3.5 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 mb-3 sm:mb-4">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {chartMode === 'bars'
                  ? `${playerLastName} vs ${activeOpponent} — Historical Averages`
                  : `${playerLastName} vs ${activeOpponent} — Season-by-Season`}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                {isSplitLoading || isLoadingHistory
                  ? `Syncing ESPN splits vs ${activeOpponent}...`
                  : hasHistory
                    ? `${activeSplit!.gamesPlayed} GP (${activeSplit!.seasonsSpan}) compared against ${baselineLabel}`
                    : `No multi-season games on file vs ${activeOpponent} yet`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Chart mode"
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10"
              >
                <button
                  type="button"
                  onClick={() => setChartMode('bars')}
                  aria-pressed={chartMode === 'bars'}
                  className={`min-h-[36px] sm:min-h-[34px] px-2.5 text-xs font-semibold rounded-md transition-colors ${
                    chartMode === 'bars'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  vs Baseline
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('trend')}
                  aria-pressed={chartMode === 'trend'}
                  className={`min-h-[36px] sm:min-h-[34px] px-2.5 text-xs font-semibold rounded-md transition-colors ${
                    chartMode === 'trend'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  By Season
                </button>
              </div>

              {chartMode === 'trend' && (
                <>
                  <label htmlFor="trend-metric-select" className="sr-only">
                    Select trend metric
                  </label>
                  <select
                    id="trend-metric-select"
                    value={trendMetric}
                    onChange={(e) => setTrendMetric(e.target.value as TrendMetricKey)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
                  >
                    {COMPARE_METRICS.map((m) => (
                      <option key={m} value={m}>
                        {METRIC_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          <div className="h-[235px] sm:h-[310px] w-full">
            {chartMode === 'bars' ? (
              hasHistory ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={barChartData}
                    barGap={compareChartLayout.compareChart.barGap}
                    barCategoryGap={compareChartLayout.compareChart.barCategoryGap}
                    margin={compareChartLayout.compareChart.margin}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="metric"
                      tick={{ fill: axisColor, fontSize: compareChartLayout.compareChart.axisFontSize }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={compareChartLayout.compareChart.yAxisWidth}
                      tick={{ fill: axisColor, fontSize: compareChartLayout.compareChart.axisFontSize }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Legend wrapperStyle={{ fontSize: isMobile ? '11px' : '12px' }} />
                    <Bar
                      dataKey="vsTeam"
                      name={`${playerLastName} vs ${activeOpponent}`}
                      fill="#EA580C"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={compareChartLayout.compareChart.maxBarSize}
                      isAnimationActive={false}
                      cursor="pointer"
                      onClick={(_data, index) => {
                        const row = typeof index === 'number' ? barChartData[index] : undefined;
                        if (row) {
                          setSelectedBarMetric((prev) => toggleInspectedItem(prev, row.metric));
                        }
                      }}
                    />
                    <Bar
                      dataKey="baseline"
                      name={baselineLabel}
                      fill="#3B82F6"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={compareChartLayout.compareChart.maxBarSize}
                      isAnimationActive={false}
                      cursor="pointer"
                      onClick={(_data, index) => {
                        const row = typeof index === 'number' ? barChartData[index] : undefined;
                        if (row) {
                          setSelectedBarMetric((prev) => toggleInspectedItem(prev, row.metric));
                        }
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 text-center px-4">
                  {isSplitLoading
                    ? `Loading historical splits vs ${activeOpponent}...`
                    : `${focusPlayer.name} has no prior regular-season games logged against ${oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : activeOpponent} in the last 5 seasons.`}
                </div>
              )
            ) : seasonTrendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={seasonTrendData}
                  margin={compareChartLayout.compareChart.margin}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="season"
                    minTickGap={16}
                    tick={{ fill: axisColor, fontSize: compareChartLayout.compareChart.axisFontSize }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    width={compareChartLayout.compareChart.yAxisWidth}
                    tick={{ fill: axisColor, fontSize: compareChartLayout.compareChart.axisFontSize }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Legend wrapperStyle={{ fontSize: isMobile ? '11px' : '12px' }} />
                  <ReferenceLine
                    y={baselineMetricRefValue}
                    stroke="#3B82F6"
                    strokeDasharray="4 4"
                    label={{
                      value: `${isMobile ? 'Avg' : baselineLabel}: ${baselineMetricRefValue.toFixed(1)}`,
                      position: 'insideTopRight',
                      fill: '#3B82F6',
                      fontSize: isMobile ? 10 : 11,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    name={`${METRIC_LABELS[trendMetric]} vs ${activeOpponent}`}
                    stroke="#EA580C"
                    strokeWidth={2.5}
                    activeDot={false}
                    dot={(dotProps: {
                      cx?: number;
                      cy?: number;
                      payload?: { season?: string };
                    }) => {
                      const { cx, cy, payload } = dotProps;
                      const season = payload?.season;
                      if (typeof cx !== 'number' || typeof cy !== 'number' || !season) {
                        return <g key={`cmp-empty-${cx}-${cy}`} />;
                      }
                      const isSelected = season === selectedSeasonTrend;
                      return (
                        <g
                          key={`cmp-dot-${season}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setSelectedSeasonTrend((prev) => toggleInspectedItem(prev, season))}
                        >
                          <circle cx={cx} cy={cy} r={12} fill="transparent" />
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isSelected ? 5.5 : isMobile ? 3.5 : 4}
                            fill="#EA580C"
                            stroke={isSelected ? selectedBarStroke : 'none'}
                            strokeWidth={isSelected ? 1.75 : 0}
                          />
                        </g>
                      );
                    }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 text-center px-4">
                {isSplitLoading
                  ? `Loading season-by-season splits vs ${activeOpponent}...`
                  : `No multi-season history available vs ${activeOpponent}.`}
              </div>
            )}
          </div>

          {chartMode === 'bars' && inspectedBarMetricPoint && (
            <CenteredChartInspector
              testId="compare-bars-inspector"
              ariaLabel={`${inspectedBarMetricPoint.metric} comparison details`}
              closeLabel="Close comparison metric inspector"
              maxWidthClass="w-[min(90vw,280px)]"
              onClose={() => setSelectedBarMetric(null)}
            >
              <p className="pr-7 font-semibold text-sm text-slate-900 dark:text-white">
                {inspectedBarMetricPoint.metric} — vs {activeOpponent}
              </p>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 grid grid-cols-2 gap-3 font-mono tabular-nums">
                <div>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">vs {activeOpponent}</p>
                  <p className="text-base font-bold text-[#EA580C]">
                    {inspectedBarMetricPoint.vsTeam.toFixed(1)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">{baselineLabel}</p>
                  <p className="text-base font-bold text-blue-500">
                    {inspectedBarMetricPoint.baseline.toFixed(1)}
                  </p>
                </div>
              </div>
            </CenteredChartInspector>
          )}

          {chartMode === 'trend' && inspectedSeasonPoint && (
            <CenteredChartInspector
              testId="compare-season-inspector"
              ariaLabel={`${inspectedSeasonPoint.season} split details`}
              closeLabel="Close season trend inspector"
              maxWidthClass="w-[min(90vw,280px)]"
              onClose={() => setSelectedSeasonTrend(null)}
            >
              <p className="pr-7 font-semibold text-sm text-slate-900 dark:text-white">
                {inspectedSeasonPoint.season} vs {activeOpponent}
              </p>
              <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {inspectedSeasonPoint.gp} GP
              </p>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 flex items-baseline justify-between gap-3 font-mono tabular-nums">
                <span className="text-base font-bold text-[#EA580C]">
                  {inspectedSeasonPoint.value.toFixed(1)} {METRIC_LABELS[trendMetric]}
                </span>
                <span className="text-[11px] text-blue-500 font-semibold">
                  {baselineLabel}: {baselineMetricRefValue.toFixed(1)}
                </span>
              </div>
            </CenteredChartInspector>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-3.5 sm:p-5 flex flex-col">
          <div className="mb-2 sm:mb-3">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Matchup Profile Radar
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              {hasHistory
                ? `Normalized 0–100 rating · vs ${activeOpponent} overlaid on ${baselineLabel}`
                : `Normalized 0–100 rating · ${baselineLabel} profile`}
            </p>
          </div>

          <div className="h-[250px] sm:h-[310px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart
                cx="50%"
                cy="50%"
                outerRadius={compareChartLayout.radarChart.outerRadius}
                data={radarData}
              >
                <PolarGrid stroke={gridStroke} />
                <PolarAngleAxis
                  dataKey="axis"
                  tick={{ fill: axisColor, fontSize: compareChartLayout.radarChart.angleFontSize }}
                />
                <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                <Legend wrapperStyle={{ fontSize: isMobile ? '11px' : '12px' }} />
                <Radar
                  name={baselineLabel}
                  dataKey="baseline"
                  stroke="#3B82F6"
                  fill="#3B82F6"
                  fillOpacity={0.14}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                {hasHistory && (
                  <Radar
                    name={`${playerLastName} vs ${activeOpponent}`}
                    dataKey="vsTeam"
                    stroke="#EA580C"
                    fill="#EA580C"
                    fillOpacity={0.24}
                    strokeWidth={2.5}
                    isAnimationActive={false}
                  />
                )}
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Statistical Breakdown vs Opponent (Compact Left) + Season History, Recent Meetings & Saved Matchups (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Compact 5-Column Player vs Team Breakdown Table */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {focusPlayer.name} vs {oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : activeOpponent}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Historical averages vs {activeOpponent} compared to baselines.
              </p>
            </div>
            {hasHistory && (
              <span className="font-mono text-xs font-semibold text-[#EA580C] tabular-nums">
                {activeSplit!.gamesPlayed} GP · {activeSplit!.seasonsSpan}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-2 text-left font-medium">Category</th>
                  <th className="py-2.5 px-2 text-right font-semibold text-[#EA580C] whitespace-nowrap">
                    vs {activeOpponent}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {seasonLabel}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    Career
                  </th>
                  <th className="py-2.5 pl-2 pr-4 text-right font-medium whitespace-nowrap">
                    Diff
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/8">
                {comparisonRows.map((row) => (
                  <tr key={row.key}>
                    <td className="py-2.5 pl-4 pr-2 text-slate-700 dark:text-slate-300 font-medium whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {row.vsTeam !== null ? `${row.vsTeam.toFixed(1)}${row.unit}` : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.seasonAvg.toFixed(1)}
                      {row.unit}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {row.careerAvg.toFixed(1)}
                      {row.unit}
                    </td>
                    <td
                      className={`py-2.5 pl-2 pr-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        row.delta === null
                          ? 'text-slate-400'
                          : row.isFavorable
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedDelta(row.delta, row.unit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Season-by-Season History + Recent Meetings + Saved Matchups */}
        <div className="lg:col-span-7 space-y-6">
          {/* Season-by-Season Breakdown vs Opponent */}
          {activeSplit && activeSplit.bySeason.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10">
                <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Season-by-Season History vs {activeOpponent}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Annual ESPN matchup splits for {focusPlayer.name} against {oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : activeOpponent}.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pl-4 pr-2 text-left font-medium">Season</th>
                      <th className="py-2.5 px-2 text-right font-medium">GP</th>
                      <th className="py-2.5 px-2 text-right font-medium">MPG</th>
                      <th className="py-2.5 px-2 text-right font-medium">PPG</th>
                      <th className="py-2.5 px-2 text-right font-medium">RPG</th>
                      <th className="py-2.5 px-2 text-right font-medium">APG</th>
                      <th className="py-2.5 px-2 text-right font-medium">FG%</th>
                      <th className="py-2.5 px-2 text-right font-medium">3P%</th>
                      <th className="py-2.5 pl-2 pr-4 text-right font-medium">TS%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/8 font-mono tabular-nums">
                    {[...activeSplit.bySeason].reverse().map((entry) => (
                      <tr key={entry.season}>
                        <td className="py-2.5 pl-4 pr-2 font-sans font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {entry.season}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {entry.gp}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {entry.mpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-bold text-[#EA580C]">
                          {entry.ppg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-200">
                          {entry.rpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-200">
                          {entry.apg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {entry.fgPct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {entry.threePct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right text-slate-700 dark:text-slate-200">
                          {entry.tsPct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Saved Matchup Presets */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                Saved Matchups
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isSignedIn
                  ? 'Synced to your Firebase cloud profile'
                  : 'Saved locally · Sign in to sync across devices'}
              </p>
            </div>

            <form onSubmit={handleSave} className="space-y-2">
              <label
                htmlFor="preset-name"
                className="text-xs font-medium text-slate-600 dark:text-slate-300 block"
              >
                Save current player vs team scout
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="preset-name"
                  type="text"
                  value={presetName}
                  onChange={(e) => {
                    setPresetName(e.target.value);
                    if (saveError) setSaveError('');
                  }}
                  placeholder={`e.g. ${playerLastName} vs ${activeOpponent}`}
                  maxLength={80}
                  className="flex-1 min-h-[42px] px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-3.5 rounded-lg bg-[#EA580C] text-white text-xs font-semibold hover:bg-[#DC4F08] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                  Save
                </button>
              </div>
              {saveError && (
                <p role="alert" className="text-xs text-rose-500">
                  {saveError}
                </p>
              )}
            </form>

            <div className="divide-y divide-slate-100 dark:divide-white/8">
              {savedComparisons.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No saved matchups yet. Bookmark any player vs opponent split for instant lookup.
                </p>
              ) : (
                savedComparisons.map((preset) => {
                  const p1 = players.find((p) => p.id === preset.playerIds[0]);
                  const rawSecond = preset.playerIds[1] ?? '';
                  const oppLabel = rawSecond.startsWith('team-')
                    ? rawSecond.slice(5)
                    : players.find((p) => p.id === rawSecond)?.team ?? '';
                  const summaryLine = p1
                    ? oppLabel
                      ? `${p1.name} vs ${oppLabel}`
                      : p1.name
                    : preset.playerIds.join(' vs ');

                  return (
                    <div
                      key={preset.id}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleLoadPreset(preset)}
                        className="text-left min-w-0 flex-1 group"
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-[#EA580C] truncate">
                          {preset.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {summaryLine} · {preset.updatedAt}
                        </p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete saved matchup ${preset.name}`}
                        onClick={() => onDeleteComparison(preset.id)}
                        className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-rose-500 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
