import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bookmark, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { NBA_TEAMS } from '../data/nbaTeams';
import type {
  NBAPlayer,
  NextTeamMatchup,
  OpponentHistoricalSplit,
  SavedComparisonPreset,
  ScopedStatSummary,
  StatScope,
  TrendMetricKey,
} from '../types/nba';
import {
  buildOpponentComparisonTrajectory,
  buildSeasonTrajectorySeries,
  computeOpponentSplitFromGameLog,
  computeRadarScoresForSummaries,
  getEffectiveMatchupStats,
  getScopedStats,
  METRIC_LABELS,
} from '../utils/nbaAnalytics';
import { PlayerAvatar } from './PlayerAvatar';

type CompareViewScope = 'vsMatchup' | StatScope;

interface PlayerCompareStudioProps {
  players: NBAPlayer[];
  seasonLabel: string;
  isLoadingHistory?: boolean;
  selectedPlayerIds: string[];
  focusPlayer: NBAPlayer | null;
  focusMatchup: NextTeamMatchup | null;
  isLoadingMatchup?: boolean;
  hasCustomComparison?: boolean;
  savedComparisons: SavedComparisonPreset[];
  isDark: boolean;
  isSignedIn: boolean;
  onChangeSelectedIds: (ids: string[]) => void;
  onSelectFocusPlayer: (playerId: string) => void;
  onResetToMatchupDefault: () => void;
  onSaveComparison: (name: string, playerIds: string[], scope: StatScope) => void;
  onDeleteComparison: (id: string) => void;
  onSelectPlayerDetail: (player: NBAPlayer) => void;
}

const SERIES_COLORS = ['#EA580C', '#3B82F6', '#10B981', '#A855F7'];

const COMPARE_METRICS: TrendMetricKey[] = ['ppg', 'rpg', 'apg', 'tsPct', 'threePct', 'per'];

export const PlayerCompareStudio: React.FC<PlayerCompareStudioProps> = ({
  players,
  seasonLabel,
  isLoadingHistory = false,
  selectedPlayerIds,
  focusPlayer,
  focusMatchup,
  isLoadingMatchup = false,
  hasCustomComparison = false,
  savedComparisons,
  isDark,
  isSignedIn,
  onChangeSelectedIds,
  onSelectFocusPlayer,
  onResetToMatchupDefault,
  onSaveComparison,
  onDeleteComparison,
  onSelectPlayerDetail,
}) => {
  const [scope, setScope] = useState<CompareViewScope>('vsMatchup');
  const [chartMode, setChartMode] = useState<'bars' | 'trend'>('bars');
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('ppg');
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerValue, setPickerValue] = useState('');
  const [presetName, setPresetName] = useState('');
  const [saveError, setSaveError] = useState('');

  // Cache of fetched ESPN multi-season opponent splits keyed by `${espnId}:${opponent}`
  const [opponentSplits, setOpponentSplits] = useState<Record<string, OpponentHistoricalSplit>>({});
  const [loadingSplitKeys, setLoadingSplitKeys] = useState<Record<string, boolean>>({});
  const splitRequestsRef = useRef<Set<string>>(new Set());

  const scopes: { id: CompareViewScope; label: string }[] = useMemo(
    () => [
      { id: 'vsMatchup', label: 'vs Matchup History' },
      { id: 'season', label: `${seasonLabel} Season` },
      { id: 'career', label: 'Career' },
      { id: 'last20', label: 'Last 20' },
      { id: 'last10', label: 'Last 10' },
      { id: 'live', label: 'Live' },
    ],
    [seasonLabel]
  );

  const selectedPlayers = useMemo(
    () =>
      selectedPlayerIds
        .map((id) => players.find((p) => p.id === id))
        .filter((p): p is NBAPlayer => Boolean(p)),
    [players, selectedPlayerIds]
  );

  // Determine the target opponent team for each compared player in the active matchup
  const targetOpponentByPlayerId = useMemo(() => {
    const map: Record<string, string> = {};
    const primary = focusPlayer ?? selectedPlayers[0];
    const secondary = selectedPlayers[1];

    for (const player of selectedPlayers) {
      if (focusMatchup) {
        if (player.team === focusMatchup.team) {
          map[player.id] = focusMatchup.opponent;
        } else if (player.team === focusMatchup.opponent) {
          map[player.id] = focusMatchup.team;
        } else {
          map[player.id] = focusMatchup.opponent;
        }
      } else if (primary && secondary) {
        map[player.id] = player.id === primary.id ? secondary.team : primary.team;
      } else {
        map[player.id] = player.team;
      }
    }
    return map;
  }, [selectedPlayers, focusPlayer, focusMatchup]);

  // Fetch live multi-season ESPN opponent splits for every compared player vs their target opponent
  useEffect(() => {
    for (const player of selectedPlayers) {
      const opp = targetOpponentByPlayerId[player.id];
      if (!opp || opp === player.team || !player.espnId) continue;

      const key = `${player.espnId}:${opp}`;
      if (opponentSplits[key] || splitRequestsRef.current.has(key)) continue;

      splitRequestsRef.current.add(key);
      setLoadingSplitKeys((prev) => ({ ...prev, [key]: true }));

      fetch(`/api/nba/player/${encodeURIComponent(player.espnId)}/vs/${encodeURIComponent(opp)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: OpponentHistoricalSplit | null) => {
          if (data && typeof data.gamesPlayed === 'number') {
            setOpponentSplits((prev) => ({ ...prev, [key]: data }));
          }
        })
        .catch(() => {
          // Graceful fallback to recent game-log opponent split
        })
        .finally(() => {
          splitRequestsRef.current.delete(key);
          setLoadingSplitKeys((prev) => {
            const copy = { ...prev };
            delete copy[key];
            return copy;
          });
        });
    }
  }, [selectedPlayers, targetOpponentByPlayerId, opponentSplits]);

  // Resolve the active split object per player (live ESPN multi-season split -> game log fallback)
  const resolvedSplitsByPlayerId = useMemo(() => {
    const map: Record<string, OpponentHistoricalSplit | null> = {};
    for (const player of selectedPlayers) {
      const opp = targetOpponentByPlayerId[player.id];
      if (!opp || opp === player.team) {
        map[player.id] = null;
        continue;
      }
      const key = player.espnId ? `${player.espnId}:${opp}` : '';
      const fetched = key ? opponentSplits[key] : undefined;
      if (fetched) {
        map[player.id] = fetched;
      } else {
        const localSplit = computeOpponentSplitFromGameLog(player, opp);
        map[player.id] = localSplit.hasHistory ? localSplit : null;
      }
    }
    return map;
  }, [selectedPlayers, targetOpponentByPlayerId, opponentSplits]);

  const isAnySplitLoading = useMemo(
    () =>
      selectedPlayers.some((player) => {
        const opp = targetOpponentByPlayerId[player.id];
        return Boolean(player.espnId && opp && loadingSplitKeys[`${player.espnId}:${opp}`]);
      }),
    [selectedPlayers, targetOpponentByPlayerId, loadingSplitKeys]
  );

  // Compute effective ScopedStatSummary per player based on active scope
  const playerSummaries = useMemo(() => {
    return selectedPlayers.map((player) => {
      const opp = targetOpponentByPlayerId[player.id] ?? '';
      const split = resolvedSplitsByPlayerId[player.id];
      if (scope === 'vsMatchup') {
        const eff = getEffectiveMatchupStats(player, split);
        return {
          player,
          targetOpponent: opp,
          split,
          stats: eff as ScopedStatSummary,
          isOpponentHistory: eff.isOpponentHistory,
          gamesVsOpponent: eff.gamesVsOpponent,
        };
      }
      return {
        player,
        targetOpponent: opp,
        split,
        stats: getScopedStats(player, scope),
        isOpponentHistory: false,
        gamesVsOpponent: split?.gamesPlayed ?? 0,
      };
    });
  }, [selectedPlayers, targetOpponentByPlayerId, resolvedSplitsByPlayerId, scope]);

  const radarData = useMemo(
    () =>
      computeRadarScoresForSummaries(
        playerSummaries.map((item) => ({ id: item.player.id, stats: item.stats }))
      ),
    [playerSummaries]
  );

  // Grouped Bar Chart data comparing core counting stats directly
  const countingBarData = useMemo(() => {
    const categories: { metric: string; key: 'ppg' | 'rpg' | 'apg' | 'per' }[] = [
      { metric: 'PPG', key: 'ppg' },
      { metric: 'RPG', key: 'rpg' },
      { metric: 'APG', key: 'apg' },
      { metric: 'PER', key: 'per' },
    ];
    return categories.map((cat) => {
      const row: Record<string, string | number> = { metric: cat.metric };
      for (const item of playerSummaries) {
        row[item.player.id] = item.stats[cat.key];
      }
      return row;
    });
  }, [playerSummaries]);

  // Season-by-season trajectory (vs matchup opponent when in vsMatchup scope, else overall career)
  const trajectoryData = useMemo(() => {
    if (scope === 'vsMatchup') {
      const oppSeries = buildOpponentComparisonTrajectory(
        playerSummaries.map((item) => ({ id: item.player.id, split: item.split })),
        trendMetric
      );
      if (oppSeries.length > 0) return oppSeries;
    }
    return buildSeasonTrajectorySeries(selectedPlayers, trendMetric);
  }, [scope, playerSummaries, selectedPlayers, trendMetric]);

  const availableToAdd = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return players
      .filter((p) => !selectedPlayerIds.includes(p.id))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q))
      .sort((a, b) => {
        // Surface players on the matchup opponent team first when not searching
        if (!q && focusMatchup) {
          const aOpp = a.team === focusMatchup.opponent ? 1 : 0;
          const bOpp = b.team === focusMatchup.opponent ? 1 : 0;
          if (aOpp !== bOpp) return bOpp - aOpp;
          if (focusPlayer) {
            const aSamePos = a.position === focusPlayer.position ? 1 : 0;
            const bSamePos = b.position === focusPlayer.position ? 1 : 0;
            if (aSamePos !== bSamePos) return bSamePos - aSamePos;
          }
        }
        return b.seasonStats.ppg - a.seasonStats.ppg;
      })
      .slice(0, 140);
  }, [players, selectedPlayerIds, pickerSearch, focusMatchup, focusPlayer]);

  // Opposing roster options for quick same-position / opponent swap on Player 2
  const opponentRosterOptions = useMemo(() => {
    if (!focusMatchup) return [];
    return players
      .filter((p) => p.team === focusMatchup.opponent)
      .sort((a, b) => {
        if (focusPlayer) {
          const aPos = a.position === focusPlayer.position ? 1 : 0;
          const bPos = b.position === focusPlayer.position ? 1 : 0;
          if (aPos !== bPos) return bPos - aPos;
        }
        return b.seasonStats.ppg - a.seasonStats.ppg;
      });
  }, [players, focusMatchup, focusPlayer]);

  const focusPlayerChoices = useMemo(
    () => [...players].sort((a, b) => b.seasonStats.ppg - a.seasonStats.ppg).slice(0, 150),
    [players]
  );

  const statRows = useMemo(() => {
    const rows: {
      label: string;
      unit: string;
      higherBetter: boolean;
      seasonKey?: keyof ScopedStatSummary;
      values: { playerId: string; value: number; seasonBaseline?: number }[];
    }[] = [
      {
        label: 'Points (PPG)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.ppg,
          seasonBaseline: s.player.seasonStats.ppg,
        })),
      },
      {
        label: 'Rebounds (RPG)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.rpg,
          seasonBaseline: s.player.seasonStats.rpg,
        })),
      },
      {
        label: 'Assists (APG)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.apg,
          seasonBaseline: s.player.seasonStats.apg,
        })),
      },
      {
        label: 'Steals (SPG)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.spg,
          seasonBaseline: s.player.seasonStats.spg,
        })),
      },
      {
        label: 'Blocks (BPG)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.bpg,
          seasonBaseline: s.player.seasonStats.bpg,
        })),
      },
      {
        label: 'Field Goal %',
        unit: '%',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.fgPct,
          seasonBaseline: s.player.seasonStats.fgPct,
        })),
      },
      {
        label: '3-Point %',
        unit: '%',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.threePct,
          seasonBaseline: s.player.seasonStats.threePct,
        })),
      },
      {
        label: 'True Shooting %',
        unit: '%',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.tsPct,
          seasonBaseline: s.player.seasonStats.tsPct,
        })),
      },
      {
        label: 'Efficiency (PER)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.per,
          seasonBaseline: s.player.seasonStats.per,
        })),
      },
      {
        label: 'Minutes (MPG)',
        unit: '',
        higherBetter: true,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.mpg,
          seasonBaseline: s.player.seasonStats.mpg,
        })),
      },
      {
        label: 'Turnovers',
        unit: '',
        higherBetter: false,
        values: playerSummaries.map((s) => ({
          playerId: s.player.id,
          value: s.stats.tov,
          seasonBaseline: s.player.seasonStats.tov,
        })),
      },
    ];

    return rows;
  }, [playerSummaries]);

  const handleAddPlayer = () => {
    if (!pickerValue || selectedPlayerIds.length >= 4) return;
    if (!selectedPlayerIds.includes(pickerValue)) {
      onChangeSelectedIds([...selectedPlayerIds, pickerValue]);
    }
    setPickerValue('');
  };

  const handleSwapCounterpart = (newOpponentPlayerId: string) => {
    if (!focusPlayer || !newOpponentPlayerId) return;
    const rest = selectedPlayerIds.slice(2).filter((id) => id !== newOpponentPlayerId);
    onChangeSelectedIds([focusPlayer.id, newOpponentPlayerId, ...rest]);
  };

  const handleRemovePlayer = (id: string) => {
    if (selectedPlayerIds.length <= 2) return;
    onChangeSelectedIds(selectedPlayerIds.filter((pid) => pid !== id));
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) {
      setSaveError('Enter a name for this comparison.');
      return;
    }
    if (selectedPlayers.length < 2) {
      setSaveError('Select at least 2 players to save.');
      return;
    }
    setSaveError('');
    const persistScope: StatScope = scope === 'vsMatchup' ? 'career' : scope;
    onSaveComparison(trimmed, selectedPlayerIds, persistScope);
    setPresetName('');
  };

  const gridStroke = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isDark ? '#121821' : '#FFFFFF',
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0',
    borderRadius: '8px',
    color: isDark ? '#F1F5F9' : '#0F172A',
    fontSize: '12px',
  };

  const primaryTeamInfo = focusMatchup ? NBA_TEAMS[focusMatchup.team] : null;
  const oppTeamInfo = focusMatchup ? NBA_TEAMS[focusMatchup.opponent] : null;
  const secondPlayer = selectedPlayers[1] ?? null;

  return (
    <div className="space-y-6">
      {/* Header + Scope Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            Matchup Comparison Studio
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Centered on your last selected player against their same-position counterpart in the current or next upcoming game, focused on historical averages vs that opponent.
          </p>
        </div>

        <div
          role="group"
          aria-label="Comparison stat scope"
          className="inline-flex flex-wrap lg:flex-nowrap shrink-0 items-center p-1 rounded-lg bg-slate-200/80 dark:bg-white/5 border border-slate-200 dark:border-white/10 self-start"
        >
          {scopes.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              aria-pressed={scope === item.id}
              className={`min-h-[38px] px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === item.id
                  ? item.id === 'vsMatchup'
                    ? 'bg-[#EA580C] text-white shadow-xs'
                    : 'bg-white dark:bg-[#1C2636] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Current / Next Matchup Context Banner */}
      <section className="rounded-xl border border-[#EA580C]/35 bg-white dark:bg-[#121821] p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono">
              <span className="font-bold text-[#EA580C]">
                {focusMatchup
                  ? focusMatchup.status === 'live'
                    ? `LIVE MATCHUP · ${focusMatchup.clockOrTime}`
                    : `NEXT UPCOMING GAME · ${focusMatchup.clockOrTime}`
                  : isLoadingMatchup
                    ? 'SYNCING NEXT MATCHUP FROM ESPN...'
                    : 'SAME-POSITION MATCHUP'}
              </span>
              {focusPlayer && (
                <>
                  <span className="text-slate-400 dark:text-slate-600">·</span>
                  <span className="text-slate-600 dark:text-slate-300 font-semibold">
                    Position: {focusPlayer.position}
                    {secondPlayer ? ` vs ${secondPlayer.position}` : ''}
                  </span>
                </>
              )}
            </div>

            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {focusMatchup ? (
                <>
                  {primaryTeamInfo ? `${primaryTeamInfo.city} ${primaryTeamInfo.name}` : focusMatchup.team}{' '}
                  <span className="text-[#EA580C] font-mono text-xl sm:text-2xl">
                    {focusMatchup.home ? 'vs' : '@'}
                  </span>{' '}
                  {oppTeamInfo ? `${oppTeamInfo.city} ${oppTeamInfo.name}` : focusMatchup.opponent}
                  {focusMatchup.status === 'live' &&
                    focusMatchup.teamScore !== undefined &&
                    focusMatchup.opponentScore !== undefined && (
                      <span className="ml-2.5 font-mono text-xl text-slate-700 dark:text-slate-200 tabular-nums">
                        ({focusMatchup.teamScore}–{focusMatchup.opponentScore})
                      </span>
                    )}
                </>
              ) : focusPlayer ? (
                `${focusPlayer.name} (${focusPlayer.team} · ${focusPlayer.position})`
              ) : (
                'NBA Matchup Comparison'
              )}
            </h2>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {focusMatchup
                ? `${focusMatchup.home ? 'Home' : 'Away'} · ${focusMatchup.arena} · ${focusMatchup.broadcast}`
                : 'Select any player across Live or Players to automatically load their current or next game matchup.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2">
              <label
                htmlFor="focus-player-select"
                className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Focus Player:
              </label>
              <select
                id="focus-player-select"
                value={focusPlayer?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelectFocusPlayer(e.target.value);
                }}
                className="min-h-[40px] max-w-[210px] px-2.5 rounded-lg border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#0B0F14] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
              >
                {focusPlayer && !focusPlayerChoices.some((p) => p.id === focusPlayer.id) && (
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

            {hasCustomComparison && (
              <button
                type="button"
                onClick={onResetToMatchupDefault}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset to Matchup
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Selected Players Cards + Matchup Splits Summary */}
      <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {playerSummaries.map((item, idx) => {
            const { player, stats, targetOpponent, split, isOpponentHistory, gamesVsOpponent } = item;
            const color = SERIES_COLORS[idx % SERIES_COLORS.length];
            const splitKey = player.espnId && targetOpponent ? `${player.espnId}:${targetOpponent}` : '';
            const isSplitLoading = Boolean(splitKey && loadingSplitKeys[splitKey]);
            const ptsDeltaVsSeason = Math.round((stats.ppg - player.seasonStats.ppg) * 10) / 10;
            const isPrimary = focusPlayer?.id === player.id;
            const isCounterpartSlot = idx === 1 && !hasCustomComparison && Boolean(focusMatchup);

            return (
              <div
                key={player.id}
                className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0B0F14]/70 p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-1.5 h-10 rounded-xs shrink-0"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <PlayerAvatar
                        team={player.team}
                        jersey={player.jersey}
                        name={player.name}
                        headshotUrl={player.headshotUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectPlayerDetail(player)}
                          className="text-sm font-semibold text-slate-900 dark:text-white hover:text-[#EA580C] truncate block text-left"
                        >
                          {player.name}
                        </button>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {player.team} · {player.position} · #{player.jersey}
                        </p>
                      </div>
                    </div>

                    {selectedPlayers.length > 2 && (
                      <button
                        type="button"
                        aria-label={`Remove ${player.name} from comparison`}
                        onClick={() => handleRemovePlayer(player.id)}
                        className="min-w-[36px] min-h-[36px] -mr-1.5 -mt-1.5 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Role + Historical vs Opponent Context */}
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                      {isPrimary
                        ? `Last Selected · vs ${targetOpponent}`
                        : isCounterpartSlot
                          ? focusPlayer && focusPlayer.position === player.position
                            ? `Same Pos (${player.position}) · vs ${targetOpponent}`
                            : `Matchup (${player.position}) · vs ${targetOpponent}`
                          : `vs ${targetOpponent}`}
                    </span>
                    {scope === 'vsMatchup' && (
                      <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {isSplitLoading
                          ? 'Syncing...'
                          : isOpponentHistory
                            ? `${gamesVsOpponent} GP`
                            : 'Season Avg'}
                      </span>
                    )}
                  </div>

                  {/* Quick swap for opposing team counterpart */}
                  {idx === 1 && opponentRosterOptions.length > 1 && (
                    <select
                      aria-label={`Swap ${focusMatchup?.opponent ?? 'opponent'} player`}
                      value={player.id}
                      onChange={(e) => handleSwapCounterpart(e.target.value)}
                      className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] text-[11px] text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#EA580C]"
                    >
                      {opponentRosterOptions.map((op) => (
                        <option key={op.id} value={op.id}>
                          Swap {op.team}: {op.name} ({op.position} · {op.seasonStats.ppg.toFixed(1)} PPG)
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-white/8">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {stats.ppg.toFixed(1)} PTS
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {stats.rpg.toFixed(1)} REB
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {stats.apg.toFixed(1)} AST
                    </span>
                  </div>

                  {scope === 'vsMatchup' && (
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400 truncate">
                        {isOpponentHistory && split
                          ? split.seasonsSpan
                          : `0 career GP vs ${targetOpponent}`}
                      </span>
                      {isOpponentHistory && (
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            ptsDeltaVsSeason >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {ptsDeltaVsSeason >= 0 ? '+' : ''}
                          {ptsDeltaVsSeason.toFixed(1)} vs avg
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {selectedPlayers.length < 4 && (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-white/15 p-3.5 flex flex-col justify-center gap-2">
              <label htmlFor="add-compare-player" className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Add player to matchup ({selectedPlayers.length}/4)
              </label>
              <input
                type="search"
                aria-label="Filter players to add"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Filter by name or team..."
                className="w-full min-h-[34px] px-2.5 rounded-md border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#EA580C]"
              />
              <div className="flex items-center gap-2">
                <select
                  id="add-compare-player"
                  value={pickerValue}
                  onChange={(e) => setPickerValue(e.target.value)}
                  className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="">Select NBA player...</option>
                  {availableToAdd.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.team} · {p.position})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddPlayer}
                  disabled={!pickerValue}
                  aria-label="Add selected player to comparison"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] disabled:opacity-40 transition-colors shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Hero Charts Split: Historical Avg vs Opponent Bar/Trend + Impact Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Historical Matchup Chart */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {scope === 'vsMatchup'
                  ? chartMode === 'bars'
                    ? 'Historical Avg vs Matchup Opponent'
                    : 'Season-by-Season History vs Opponent'
                  : chartMode === 'bars'
                    ? `Head-to-Head Output (${scopes.find((s) => s.id === scope)?.label})`
                    : 'Multi-Season Career Trajectory'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAnySplitLoading || isLoadingHistory
                  ? 'Syncing live multi-season ESPN opponent splits...'
                  : scope === 'vsMatchup'
                    ? playerSummaries
                        .map(
                          (item) =>
                            `${item.player.name.split(' ').slice(-1)[0]} vs ${item.targetOpponent} (${item.isOpponentHistory ? `${item.gamesVsOpponent} GP` : 'Season Avg'})`
                        )
                        .join(' · ')
                    : `${METRIC_LABELS[trendMetric]} across recent NBA seasons`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Chart display mode"
                className="inline-flex rounded-md bg-slate-100 dark:bg-white/5 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setChartMode('bars')}
                  aria-pressed={chartMode === 'bars'}
                  className={`min-h-[32px] px-2.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                    chartMode === 'bars'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Averages
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('trend')}
                  aria-pressed={chartMode === 'trend'}
                  className={`min-h-[32px] px-2.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                    chartMode === 'trend'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  By Season
                </button>
              </div>
            </div>
          </div>

          {chartMode === 'trend' && (
            <div role="group" aria-label="Trajectory metric" className="flex flex-wrap gap-1">
              {COMPARE_METRICS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTrendMetric(m)}
                  aria-pressed={trendMetric === m}
                  className={`min-h-[32px] px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    trendMetric === m
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14]'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m === 'tsPct' ? 'TS%' : m === 'threePct' ? '3P%' : m.toUpperCase()}
                </button>
              ))}
            </div>
          )}

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'bars' ? (
                <BarChart data={countingBarData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="metric" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {playerSummaries.map((item, idx) => (
                    <Bar
                      key={item.player.id}
                      dataKey={item.player.id}
                      name={
                        scope === 'vsMatchup'
                          ? `${item.player.name.split(' ').slice(-1)[0]} vs ${item.targetOpponent}`
                          : item.player.name
                      }
                      fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              ) : (
                <LineChart data={trajectoryData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="season" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {playerSummaries.map((item, idx) => (
                    <Line
                      key={item.player.id}
                      type="monotone"
                      dataKey={item.player.id}
                      name={
                        scope === 'vsMatchup'
                          ? `${item.player.name.split(' ').slice(-1)[0]} vs ${item.targetOpponent}`
                          : item.player.name
                      }
                      stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                      activeDot={{ r: 6 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>

        {/* 6-Axis Skill Radar */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 space-y-3">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {scope === 'vsMatchup' ? 'Matchup Impact Radar' : 'Impact Profile Radar'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Normalized 0–100 rating ({scopes.find((s) => s.id === scope)?.label})
            </p>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="74%">
                <PolarGrid stroke={gridStroke} />
                <PolarAngleAxis dataKey="axis" tick={{ fill: axisColor, fontSize: 12 }} />
                <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                {playerSummaries.map((item, idx) => (
                  <Radar
                    key={item.player.id}
                    name={
                      scope === 'vsMatchup'
                        ? `${item.player.name.split(' ').slice(-1)[0]} vs ${item.targetOpponent}`
                        : item.player.name
                    }
                    dataKey={item.player.id}
                    stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                    fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                    fillOpacity={0.18}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                ))}
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Head-to-Head Matrix + Saved Presets Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Head-to-Head Matchup Stat Breakdown */}
        <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-white/10">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {scope === 'vsMatchup'
                ? 'Head-to-Head Historical Averages vs Opponent'
                : 'Head-to-Head Stat Breakdown'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {scope === 'vsMatchup'
                ? 'Category leader highlighted in orange · Season baseline shown underneath each split'
                : 'Category leader highlighted in orange for each metric'}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-5 pr-3 text-left font-medium">Category</th>
                  {playerSummaries.map((item, idx) => (
                    <th
                      key={item.player.id}
                      className="py-3 px-4 text-right font-semibold text-slate-900 dark:text-slate-100"
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span
                          className="inline-block w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                          aria-hidden="true"
                        />
                        <span>{item.player.name.split(' ').slice(-1)[0]}</span>
                      </div>
                      {scope === 'vsMatchup' && (
                        <div className="text-[10px] font-mono font-normal text-slate-500 dark:text-slate-400">
                          vs {item.targetOpponent} ({item.isOpponentHistory ? `${item.gamesVsOpponent} GP` : 'Season'})
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/8 font-mono tabular-nums">
                {scope === 'vsMatchup' && (
                  <tr className="bg-slate-50/70 dark:bg-white/[0.02]">
                    <td className="py-2.5 pl-5 pr-3 font-sans text-xs font-medium text-slate-600 dark:text-slate-400">
                      Career Sample vs Opp
                    </td>
                    {playerSummaries.map((item) => (
                      <td
                        key={item.player.id}
                        className="py-2.5 px-4 text-right text-xs text-slate-600 dark:text-slate-300"
                      >
                        {item.isOpponentHistory ? `${item.gamesVsOpponent} GP` : '0 GP (Season)'}
                      </td>
                    ))}
                  </tr>
                )}
                {statRows.map((row) => {
                  const bestVal = row.higherBetter
                    ? Math.max(...row.values.map((v) => v.value))
                    : Math.min(...row.values.map((v) => v.value));

                  return (
                    <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pl-5 pr-3 font-sans text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                        {row.label}
                      </td>
                      {row.values.map((item) => {
                        const isBest = item.value === bestVal;
                        return (
                          <td
                            key={item.playerId}
                            className={`py-3 px-4 text-right text-xs sm:text-sm ${
                              isBest
                                ? 'font-bold text-[#EA580C]'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div>
                              {item.value.toFixed(1)}
                              {row.unit}
                            </div>
                            {scope === 'vsMatchup' && item.seasonBaseline !== undefined && (
                              <div className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                                avg {item.seasonBaseline.toFixed(1)}
                                {row.unit}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Save & Load Custom Comparison Presets */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 space-y-5">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Saved Comparisons
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSignedIn
                ? 'Synced securely to your cloud account'
                : 'Saved locally · Sign in to sync across devices'}
            </p>
          </div>

          <form onSubmit={handleSaveSubmit} className="space-y-2.5">
            <label htmlFor="comparison-preset-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Save current matchup
            </label>
            <div className="flex gap-2">
              <input
                id="comparison-preset-name"
                type="text"
                maxLength={80}
                value={presetName}
                onChange={(e) => {
                  setPresetName(e.target.value);
                  if (saveError) setSaveError('');
                }}
                placeholder="e.g. LAL vs UTA PG Duel"
                className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#EA580C]"
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-lg bg-[#EA580C] text-white text-sm font-semibold hover:bg-[#DC4F08] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Bookmark className="w-4 h-4" aria-hidden="true" />
                Save
              </button>
            </div>
            {saveError && (
              <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {saveError}
              </p>
            )}
          </form>

          <div className="divide-y divide-slate-100 dark:divide-white/8 border-t border-slate-100 dark:border-white/8">
            {savedComparisons.length === 0 ? (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                No saved comparisons yet. Name and save any matchup above.
              </p>
            ) : (
              savedComparisons.map((preset) => {
                const presetPlayers = preset.playerIds
                  .map((id) => players.find((p) => p.id === id))
                  .filter((p): p is NBAPlayer => Boolean(p));

                return (
                  <div
                    key={preset.id}
                    className="py-3.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangeSelectedIds(preset.playerIds);
                        setScope(preset.statScope);
                      }}
                      className="text-left min-w-0 flex-1 group"
                    >
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#EA580C] transition-colors truncate">
                        {preset.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {presetPlayers.map((p) => p.name.split(' ').slice(-1)[0]).join(' vs ')} · {preset.updatedAt}
                      </p>
                    </button>

                    <button
                      type="button"
                      aria-label={`Delete saved comparison ${preset.name}`}
                      onClick={() => onDeleteComparison(preset.id)}
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 transition-colors shrink-0"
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
  );
};
