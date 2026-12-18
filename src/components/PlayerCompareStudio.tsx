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
import { Bookmark, RotateCcw, Trash2 } from 'lucide-react';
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
  getEffectiveMatchupStats,
  getLastOpponentGames,
  getScopedStats,
  METRIC_LABELS,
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
const FORM_METRICS: { key: 'pts' | 'reb' | 'ast' | 'tpm'; label: string }[] = [
  { key: 'pts', label: 'Points' },
  { key: 'reb', label: 'Rebounds' },
  { key: 'ast', label: 'Assists' },
  { key: 'tpm', label: '3PT' },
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
  isLoadingMatchup = false,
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
  const [formMetric, setFormMetric] = useState<'pts' | 'reb' | 'ast' | 'tpm'>('pts');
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

  const isUsingScheduledMatchup = Boolean(
    focusMatchup && activeOpponent === focusMatchup.opponent
  );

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

  // Last 6 historical games of focusPlayer vs activeOpponent (fetched across seasons from ESPN)
  const last6Games = useMemo(
    () => (focusPlayer ? getLastOpponentGames(focusPlayer, activeOpponent, activeSplit, 6) : []),
    [focusPlayer, activeOpponent, activeSplit]
  );

  const last6Summary = useMemo(
    () =>
      focusPlayer
        ? computeRecentGamesSummary(last6Games, focusPlayer.seasonStats, Boolean(focusPlayer.liveBox))
        : null,
    [focusPlayer, last6Games]
  );

  const last6Baseline = useMemo(() => {
    if (!baselineStats) return 0;
    switch (formMetric) {
      case 'pts':
        return baselineStats.ppg;
      case 'reb':
        return baselineStats.rpg;
      case 'ast':
        return baselineStats.apg;
      case 'tpm':
        return baselineStats.tpm;
    }
  }, [baselineStats, formMetric]);

  const last6ChartData = useMemo(
    () => buildHistoricalFormSeries(last6Games, formMetric, last6Baseline),
    [last6Games, formMetric, last6Baseline]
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

  // Focus player selector choices (top 150 active players by PPG + currently selected player)
  const focusPlayerChoices = useMemo(
    () => [...players].sort((a, b) => b.seasonStats.ppg - a.seasonStats.ppg).slice(0, 150),
    [players]
  );

  // Opponent team choices (all 29 opposing franchises, with current/next game opponent first)
  const opponentTeamChoices = useMemo(() => {
    const others = NBA_TEAM_LIST.filter((t) => t.tricode !== focusPlayer?.team);
    if (!focusMatchup?.opponent) return others;
    return [...others].sort((a, b) => {
      if (a.tricode === focusMatchup.opponent) return -1;
      if (b.tricode === focusMatchup.opponent) return 1;
      return a.city.localeCompare(b.city);
    });
  }, [focusPlayer?.team, focusMatchup?.opponent]);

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
  const selectedFormMetricLabel = FORM_METRICS.find((m) => m.key === formMetric)?.label ?? 'Points';
  const selectedColumnTint = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
  const selectedBarStroke = isDark ? '#F8FAFC' : '#0F172A';

  useEffect(() => {
    setSelectedLast6Key(null);
    setSelectedBarMetric(null);
    setSelectedSeasonTrend(null);
  }, [activeOpponent]);

  useEffect(() => {
    setSelectedLast6Key(null);
  }, [formMetric]);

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
  const ptsRow = comparisonRows.find((r) => r.key === 'ppg');
  const rebRow = comparisonRows.find((r) => r.key === 'rpg');
  const astRow = comparisonRows.find((r) => r.key === 'apg');
  const tsRow = comparisonRows.find((r) => r.key === 'tsPct');

  return (
    <div className="space-y-6">
      {/* Header + Baseline Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            Player vs Team Matchup
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Selected player profile, last 6 games historical form, and multi-season splits against their upcoming opponent.
          </p>
        </div>

        <div
          role="group"
          aria-label="Baseline comparison scope"
          className="inline-flex shrink-0 items-center p-1 rounded-lg bg-slate-200/80 dark:bg-white/5 border border-slate-200 dark:border-white/10 self-start"
        >
          <button
            type="button"
            onClick={() => setBaselineScope('season')}
            aria-pressed={baselineScope === 'season'}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              baselineScope === 'season'
                ? 'bg-[#EA580C] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            vs {seasonLabel} Avg
          </button>
          <button
            type="button"
            onClick={() => setBaselineScope('career')}
            aria-pressed={baselineScope === 'career'}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              baselineScope === 'career'
                ? 'bg-[#EA580C] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            vs Career Avg
          </button>
        </div>
      </div>

      {/* First Window: Selected Player Profile & Last 6 Games Historical Form (mirrors Players tab detail modal) */}
      <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] overflow-hidden">
        {/* Player Identity Header + Player / Opponent Selectors */}
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-white/10 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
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

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <label
                htmlFor="compare-focus-player"
                className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Player:
              </label>
              <select
                id="compare-focus-player"
                value={focusPlayer.id}
                onChange={(e) => {
                  if (e.target.value) onSelectFocusPlayer(e.target.value);
                }}
                className="min-h-[40px] max-w-[215px] px-2.5 rounded-lg border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#0B0F14] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
              >
                {!focusPlayerChoices.some((p) => p.id === focusPlayer.id) && (
                  <option value={focusPlayer.id}>
                    {focusPlayer.name} ({focusPlayer.team} · {focusPlayer.position})
                  </option>
                )}
                {focusPlayerChoices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.team} · {p.position})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <label
                htmlFor="compare-opponent-team"
                className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Opponent:
              </label>
              <select
                id="compare-opponent-team"
                value={activeOpponent}
                onChange={(e) => {
                  const next = e.target.value;
                  if (focusMatchup && next === focusMatchup.opponent) {
                    setCustomOpponent(null);
                  } else {
                    setCustomOpponent(next);
                  }
                }}
                className="min-h-[40px] max-w-[225px] px-2.5 rounded-lg border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#0B0F14] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
              >
                {opponentTeamChoices.map((t) => {
                  const isNext = focusMatchup?.opponent === t.tricode;
                  const tag = isNext
                    ? focusMatchup?.status === 'live'
                      ? ' (Live Now)'
                      : ' (Next Game)'
                    : '';
                  return (
                    <option key={t.tricode} value={t.tricode}>
                      {t.tricode} — {t.city} {t.name}
                      {tag}
                    </option>
                  );
                })}
              </select>
            </div>

            {customOpponent && focusMatchup && (
              <button
                type="button"
                onClick={() => setCustomOpponent(null)}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset to Next Game
              </button>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Live Game Callout (if active tonight) */}
          {focusPlayer.liveBox && (
            <div className="rounded-lg border border-[#EA580C]/35 bg-slate-50/70 dark:bg-[#0B0F14]/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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

          {/* Season vs Career Summary Strip (exact match with PlayerDetailModal) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: `${seasonLabel} PPG`, val: focusPlayer.seasonStats.ppg.toFixed(1), sub: `Career ${focusPlayer.careerStats.ppg.toFixed(1)}` },
              { label: `${seasonLabel} RPG`, val: focusPlayer.seasonStats.rpg.toFixed(1), sub: `Career ${focusPlayer.careerStats.rpg.toFixed(1)}` },
              { label: `${seasonLabel} APG`, val: focusPlayer.seasonStats.apg.toFixed(1), sub: `Career ${focusPlayer.careerStats.apg.toFixed(1)}` },
              { label: 'True Shooting', val: `${focusPlayer.seasonStats.tsPct.toFixed(1)}%`, sub: `FG ${focusPlayer.seasonStats.fgPct.toFixed(1)}%` },
              { label: 'PER', val: focusPlayer.seasonStats.per.toFixed(1), sub: `USG ${focusPlayer.seasonStats.usgPct.toFixed(1)}%` },
              { label: 'Career Points', val: focusPlayer.careerPointsTotal.toLocaleString(), sub: `High ${focusPlayer.careerHighPts} pts` },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0B0F14]/70 p-3"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {item.val}
                </p>
                <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {item.sub}
                </p>
              </div>
            ))}
          </div>

          {/* Last 6 Games vs Opponent Team Historical Form (Green/Red Chart + 6-Game Box Score Log) */}
          <div className="pt-4 border-t border-slate-100 dark:border-white/8 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Last {last6Games.length || 6} Games vs {activeOpponent} Historical Form
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dashed line marks {baselineLabel} ({last6Baseline.toFixed(1)})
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

              <div role="group" aria-label="Last 6 games metric" className="flex flex-wrap gap-1">
                {FORM_METRICS.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setFormMetric(m.key)}
                    aria-pressed={formMetric === m.key}
                    className={`min-h-[34px] px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      formMetric === m.key
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14]'
                        : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {last6ChartData.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left: Green/Red Bar Chart vs Season Average */}
                <div className="lg:col-span-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[10px] sm:text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
                        <span>Avg ({last6Baseline.toFixed(1)})</span>
                      </span>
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

                  <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    Tap a bar to inspect
                  </p>

                  <div className="h-48 sm:h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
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
                          height={isMobile ? 38 : 42}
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
                            return (
                              <g
                                transform={`translate(${x},${y})`}
                                role="button"
                                tabIndex={0}
                                aria-label={`Inspect ${pt.matchupLabel} (${pt.date})`}
                                data-compare-tick-key={pt.key}
                                style={{ cursor: 'pointer', outline: 'none' }}
                                onClick={() => setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedLast6Key((prev) => toggleInspectedItem(prev, pt.key));
                                  }
                                }}
                              >
                                <rect x={-16} y={0} width={32} height={34} fill="transparent" />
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
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>

                  {inspectedLast6Point && (
                    <CenteredChartInspector
                      testId="compare-form-inspector"
                      ariaLabel={`${inspectedLast6Point.matchupLabel} matchup game details`}
                      closeLabel="Close matchup game inspector"
                      maxWidthClass="w-[min(90vw,280px)]"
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
                        {inspectedLast6Point.date} · {inspectedLast6Point.result} {inspectedLast6Point.score}
                      </p>
                      <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/10 flex items-baseline justify-between gap-3 font-mono tabular-nums">
                        <span className="text-base font-bold text-slate-900 dark:text-white">
                          {inspectedLast6Point.value} {selectedFormMetricLabel}
                          {formMetric === 'tpm' && (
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
                        {baselineLabel}: {inspectedLast6Point.baseline.toFixed(1)}
                      </p>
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

      {/* Active Player vs Opponent Team Matchup Summary */}
      <section className="rounded-xl border border-[#EA580C]/35 bg-white dark:bg-[#121821] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono">
              <span className="font-bold text-[#EA580C]">
                {isUsingScheduledMatchup && focusMatchup
                  ? focusMatchup.status === 'live'
                    ? `LIVE MATCHUP · ${focusMatchup.clockOrTime}`
                    : `NEXT UPCOMING GAME · ${focusMatchup.clockOrTime}`
                  : isLoadingMatchup && !customOpponent
                    ? 'LOADING NEXT MATCHUP...'
                    : 'HISTORICAL TEAM SCOUT'}
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-slate-600 dark:text-slate-300 font-semibold">
                {isSplitLoading
                  ? `Syncing ESPN splits vs ${activeOpponent}...`
                  : hasHistory
                    ? `${activeSplit!.gamesPlayed} GP vs ${activeOpponent} (${activeSplit!.seasonsSpan})`
                    : `0 prior games logged vs ${activeOpponent}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                {focusPlayer.name}
              </span>
              <span className="font-mono text-base sm:text-lg font-bold text-[#EA580C] px-0.5">
                {isUsingScheduledMatchup && focusMatchup ? (focusMatchup.home ? 'vs' : '@') : 'vs'}
              </span>
              <div className="inline-flex items-center gap-2 min-w-0">
                <span
                  className="w-7 h-7 rounded-md flex items-center justify-center font-mono text-[11px] font-bold text-white shrink-0"
                  style={{ backgroundColor: oppTeamInfo?.primaryColor ?? '#334155' }}
                >
                  {activeOpponent}
                </span>
                <span className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                  {oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : activeOpponent}
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isUsingScheduledMatchup && focusMatchup
                ? `${playerTeamInfo ? `${playerTeamInfo.city} ${playerTeamInfo.name}` : focusPlayer.team} (${focusMatchup.home ? 'Home' : 'Away'}) · ${focusMatchup.arena} · ${focusMatchup.broadcast}`
                : `Scouting ${focusPlayer.name}'s multi-season ESPN splits against ${oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : activeOpponent}.`}
              {isUsingScheduledMatchup &&
              focusMatchup?.status === 'live' &&
              focusMatchup.teamScore !== undefined &&
              focusMatchup.opponentScore !== undefined
                ? ` · Live ${focusMatchup.team} ${focusMatchup.teamScore}–${focusMatchup.opponentScore} ${activeOpponent}`
                : ''}
            </p>
          </div>
        </div>

        {/* 4-Column Player vs Opponent Team Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100 dark:border-white/8">
          {[
            { title: `PPG vs ${activeOpponent}`, row: ptsRow, unit: '' },
            { title: `RPG vs ${activeOpponent}`, row: rebRow, unit: '' },
            { title: `APG vs ${activeOpponent}`, row: astRow, unit: '' },
            { title: `TS% vs ${activeOpponent}`, row: tsRow, unit: '%' },
          ].map((kpi) => {
            const val = kpi.row?.vsTeam;
            const delta = kpi.row?.delta ?? null;
            const fav = kpi.row?.isFavorable;
            const baseVal = kpi.row?.baselineAvg ?? 0;

            return (
              <div
                key={kpi.title}
                className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0B0F14]/70 p-3.5"
              >
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {kpi.title}
                </p>
                <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                  <span className="text-xl font-bold text-slate-900 dark:text-white">
                    {isSplitLoading && !hasHistory
                      ? '…'
                      : val !== null && val !== undefined
                        ? `${val.toFixed(1)}${kpi.unit}`
                        : '—'}
                  </span>
                  {delta !== null && (
                    <span
                      className={`text-xs font-semibold ${
                        fav
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedDelta(delta, kpi.unit)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {baselineLabel}: {baseVal.toFixed(1)}
                  {kpi.unit}
                </p>
              </div>
            );
          })}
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
