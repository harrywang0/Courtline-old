import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight, GitCompare, Search, Star } from 'lucide-react';
import { NBA_TEAM_LIST } from '../data/nbaTeams';
import type { Conference, LiveGame, NBAPlayer, Position, StatScope } from '../types/nba';
import {
  filterAndSortPlayers,
  getAvailableDayTeams,
  getScopedStats,
  getTodayGameMap,
} from '../utils/nbaAnalytics';
import { PlayerAvatar } from './PlayerAvatar';

interface PlayerDirectoryProps {
  players: NBAPlayer[];
  games: LiveGame[];
  seasonLabel: string;
  rosterSource: 'espn' | 'cached';
  defaultScope: StatScope;
  favoritePlayerIds: string[];
  comparedPlayerIds: string[];
  onSelectPlayer: (player: NBAPlayer) => void;
  onToggleFavorite: (playerId: string) => void;
  onAddToCompare: (playerId: string) => void;
}

const POSITIONS: (Position | 'ALL')[] = ['ALL', 'PG', 'SG', 'SF', 'PF', 'C'];
const PAGE_SIZE = 50;

export const PlayerDirectory: React.FC<PlayerDirectoryProps> = ({
  players,
  games,
  seasonLabel,
  rosterSource,
  defaultScope,
  favoritePlayerIds,
  comparedPlayerIds,
  onSelectPlayer,
  onToggleFavorite,
  onAddToCompare,
}) => {
  const [search, setSearch] = useState('');
  const [team, setTeam] = useState('ALL');
  const [position, setPosition] = useState<Position | 'ALL'>('ALL');
  const [conference, setConference] = useState<Conference | 'ALL'>('ALL');
  const [todaysGamesOnly, setTodaysGamesOnly] = useState(true);
  const [liveOnly, setLiveOnly] = useState(false);
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [scope, setScope] = useState<StatScope>(defaultScope);
  const [sortBy, setSortBy] = useState<'ppg' | 'rpg' | 'apg' | 'tsPct' | 'per' | 'name'>('ppg');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const availableTeams = useMemo(() => getAvailableDayTeams(games), [games]);
  const liveTeams = useMemo(
    () => getAvailableDayTeams(games.filter((g) => g.status === 'live')),
    [games]
  );
  const todayGameMap = useMemo(() => getTodayGameMap(games), [games]);
  const hasGamesToday = games.length > 0 && availableTeams.length > 0;
  const effectiveTodaysGamesOnly = todaysGamesOnly && hasGamesToday;

  const { playingTodayTeams, offTodayTeams } = useMemo(() => {
    const availSet = new Set(availableTeams);
    return {
      playingTodayTeams: NBA_TEAM_LIST.filter((t) => availSet.has(t.tricode)),
      offTodayTeams: NBA_TEAM_LIST.filter((t) => !availSet.has(t.tricode)),
    };
  }, [availableTeams]);

  const scopes: { id: StatScope; label: string }[] = useMemo(
    () => [
      { id: 'season', label: seasonLabel },
      { id: 'career', label: 'Career' },
      { id: 'last20', label: 'Last 20' },
      { id: 'last10', label: 'Last 10' },
      { id: 'live', label: 'Live' },
    ],
    [seasonLabel]
  );

  const filteredPlayers = useMemo(
    () =>
      filterAndSortPlayers(players, {
        search,
        team,
        position,
        conference,
        todaysGamesOnly: effectiveTodaysGamesOnly,
        availableTeams,
        liveTeams,
        liveOnly,
        watchlistOnly,
        favoritePlayerIds,
        sortBy,
        sortDir,
        scope,
      }),
    [
      players,
      search,
      team,
      position,
      conference,
      effectiveTodaysGamesOnly,
      availableTeams,
      liveTeams,
      liveOnly,
      watchlistOnly,
      favoritePlayerIds,
      sortBy,
      sortDir,
      scope,
    ]
  );

  // Reset pagination when filters or sort change
  useEffect(() => {
    setPage(1);
  }, [
    search,
    team,
    position,
    conference,
    effectiveTodaysGamesOnly,
    liveOnly,
    watchlistOnly,
    scope,
    sortBy,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedPlayers = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredPlayers.slice(start, start + PAGE_SIZE);
  }, [filteredPlayers, safePage]);

  const handleSort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  const handleTeamChange = (nextTeam: string) => {
    setTeam(nextTeam);
    if (nextTeam !== 'ALL' && effectiveTodaysGamesOnly && !availableTeams.includes(nextTeam)) {
      setTodaysGamesOnly(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setTeam('ALL');
    setPosition('ALL');
    setConference('ALL');
    setTodaysGamesOnly(true);
    setLiveOnly(false);
    setWatchlistOnly(false);
    setSortBy('ppg');
    setSortDir('desc');
  };

  const hasNonDefaultFilters = Boolean(
    search ||
      team !== 'ALL' ||
      position !== 'ALL' ||
      conference !== 'ALL' ||
      liveOnly ||
      watchlistOnly ||
      (hasGamesToday && !todaysGamesOnly)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            {effectiveTodaysGamesOnly ? "Today's Scoring Leaders" : 'NBA Player Stats Directory'}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {effectiveTodaysGamesOnly
              ? `Top scorers across today's ${games.length} available ${games.length === 1 ? 'game' : 'games'} (${availableTeams.length} teams) · Ranked by ${scope === 'live' ? 'Live PTS' : `${seasonLabel} PPG`}.`
              : rosterSource === 'espn'
                ? `Live ESPN Stats · ${players.length} active players across all 30 franchises · Switch between ${seasonLabel} averages, career history, last 20 or 10 games, and live box scores.`
                : `All 30 franchises · ${players.length} players · Switch between ${seasonLabel} averages, career history, last 20 or 10 games, and live box scores.`}
          </p>
        </div>

        {/* Stat Scope Segmented Control */}
        <div
          role="group"
          aria-label="Stat timeframe"
          className="inline-flex items-center p-1 rounded-lg bg-slate-200/80 dark:bg-white/5 border border-slate-200 dark:border-white/10 self-start"
        >
          {scopes.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              aria-pressed={scope === item.id}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === item.id
                  ? 'bg-white dark:bg-[#1C2636] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <label htmlFor="player-search" className="sr-only">
              Search NBA players or teams
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="player-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search any NBA player, team, or jersey..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#EA580C]"
            />
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="team-filter" className="sr-only">
              Filter by NBA team
            </label>
            <select
              id="team-filter"
              value={team}
              onChange={(e) => handleTeamChange(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
            >
              <option value="ALL">
                {effectiveTodaysGamesOnly
                  ? `All ${availableTeams.length} Teams Playing Today`
                  : 'All 30 Teams'}
              </option>
              {hasGamesToday ? (
                <>
                  <optgroup label={`Playing Today (${playingTodayTeams.length})`}>
                    {playingTodayTeams.map((t) => (
                      <option key={t.tricode} value={t.tricode}>
                        {t.tricode} — {t.city} {t.name} ({todayGameMap[t.tricode]?.matchupLabel})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={`Off Today (${offTodayTeams.length})`}>
                    {offTodayTeams.map((t) => (
                      <option key={t.tricode} value={t.tricode}>
                        {t.tricode} — {t.city} {t.name}
                      </option>
                    ))}
                  </optgroup>
                </>
              ) : (
                NBA_TEAM_LIST.map((t) => (
                  <option key={t.tricode} value={t.tricode}>
                    {t.tricode} — {t.city} {t.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="conf-filter" className="sr-only">
              Filter by conference
            </label>
            <select
              id="conf-filter"
              value={conference}
              onChange={(e) => setConference(e.target.value as Conference | 'ALL')}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
            >
              <option value="ALL">Both Conferences</option>
              <option value="East">Eastern</option>
              <option value="West">Western</option>
            </select>
          </div>

          <div className="lg:col-span-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveOnly((v) => !v)}
              aria-pressed={liveOnly}
              className={`flex-1 min-h-[44px] px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                liveOnly
                  ? 'border-[#EA580C] bg-[#EA580C] text-white'
                  : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5'
              }`}
            >
              Live Now
            </button>
            <button
              type="button"
              onClick={() => setWatchlistOnly((v) => !v)}
              aria-pressed={watchlistOnly}
              className={`flex-1 min-h-[44px] px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                watchlistOnly
                  ? 'border-[#EA580C] bg-[#EA580C] text-white'
                  : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5'
              }`}
            >
              Watchlist
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-white/8">
          <div className="flex flex-wrap items-center gap-3">
            {hasGamesToday && (
              <div
                role="group"
                aria-label="Game slate filter"
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10"
              >
                <button
                  type="button"
                  onClick={() => {
                    setTodaysGamesOnly(true);
                    if (team !== 'ALL' && !availableTeams.includes(team)) {
                      setTeam('ALL');
                    }
                  }}
                  aria-pressed={effectiveTodaysGamesOnly}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    effectiveTodaysGamesOnly
                      ? 'bg-[#EA580C] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Today&apos;s Games ({games.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTodaysGamesOnly(false)}
                  aria-pressed={!effectiveTodaysGamesOnly}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    !effectiveTodaysGamesOnly
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14] shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  All Players
                </button>
              </div>
            )}

            <div role="group" aria-label="Position filter" className="flex flex-wrap items-center gap-1.5">
              {POSITIONS.map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPosition(pos)}
                  aria-pressed={position === pos}
                  className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    position === pos
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14]'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {pos === 'ALL' ? 'All Pos' : pos}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              {filteredPlayers.length === 0
                ? 'Showing 0'
                : `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, filteredPlayers.length)} of ${filteredPlayers.length}`}
            </span>
            {hasNonDefaultFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-semibold text-[#EA580C] hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredPlayers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-10 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            {effectiveTodaysGamesOnly
              ? "No matching players in today's available games"
              : 'No matching players found'}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {effectiveTodaysGamesOnly
              ? 'This player or filter may belong to a team that is off today. Switch to All Players to search all 30 franchises.'
              : 'Adjust your team, position, or live game filters to view the full NBA roster.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {effectiveTodaysGamesOnly && (
              <button
                type="button"
                onClick={() => setTodaysGamesOnly(false)}
                className="min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors"
              >
                Show All 30 Teams
              </button>
            )}
            <button
              type="button"
              onClick={resetFilters}
              className={`min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
                effectiveTodaysGamesOnly
                  ? 'border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                  : 'bg-[#EA580C] text-white hover:bg-[#DC4F08]'
              }`}
            >
              Clear All Filters
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Desktop High-Density Tabular Stats Grid */}
          <div className="hidden md:block rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-5 pr-2 text-left font-medium w-10">#</th>
                  <th className="py-3 px-3 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Player
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('ppg')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      {scope === 'live' ? 'PTS' : 'PPG'}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('rpg')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      {scope === 'live' ? 'REB' : 'RPG'}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('apg')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      {scope === 'live' ? 'AST' : 'APG'}
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right font-medium">FG%</th>
                  <th className="py-3 px-3 text-right font-medium">3P%</th>
                  <th className="py-3 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('tsPct')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      TS%
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('per')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      PER
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 pl-3 pr-5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/8">
                {pagedPlayers.map((player, idx) => {
                  const stats = getScopedStats(player, scope);
                  const isFav = favoritePlayerIds.includes(player.id);
                  const isCompared = comparedPlayerIds.includes(player.id);
                  const todayGame = todayGameMap[player.team];
                  const rankNum = (safePage - 1) * PAGE_SIZE + idx + 1;

                  return (
                    <tr
                      key={player.id}
                      className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3 pl-5 pr-2 font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                        {rankNum}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-3">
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
                              onClick={() => onSelectPlayer(player)}
                              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#EA580C] dark:hover:text-[#F97316] transition-colors text-left block truncate"
                            >
                              {player.name}
                            </button>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {player.team} · {player.position} · {player.seasonStats.gp} GP
                              {todayGame ? (
                                <span
                                  className={
                                    todayGame.status === 'live'
                                      ? 'text-[#EA580C] font-medium'
                                      : 'text-slate-600 dark:text-slate-300 font-medium'
                                  }
                                >
                                  {' '}
                                  · {todayGame.matchupLabel} ({todayGame.statusLabel})
                                </span>
                              ) : player.liveBox ? (
                                <span className="text-[#EA580C] font-medium">
                                  {' '}
                                  · Live {player.liveBox.quarter}
                                </span>
                              ) : null}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {stats.ppg.toFixed(1)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {stats.rpg.toFixed(1)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {stats.apg.toFixed(1)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {stats.fgPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {stats.threePct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {stats.tsPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-200">
                        {stats.per.toFixed(1)}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            aria-label={`Open matchup for ${player.name}`}
                            onClick={() => onAddToCompare(player.id)}
                            className={`min-h-[36px] px-2.5 text-xs font-medium rounded-md border transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                              isCompared
                                ? 'border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]'
                                : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/25'
                            }`}
                          >
                            <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
                            {isCompared ? 'In Matchup' : 'Matchup'}
                          </button>
                          <button
                            type="button"
                            aria-label={
                              isFav ? `Remove ${player.name} from watchlist` : `Watch ${player.name}`
                            }
                            onClick={() => onToggleFavorite(player.id)}
                            className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md border transition-colors ${
                              isFav
                                ? 'border-[#EA580C]/40 text-[#EA580C] bg-[#EA580C]/10'
                                : 'border-slate-200 dark:border-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Touch-Friendly Card List */}
          <div className="md:hidden space-y-3">
            {pagedPlayers.map((player, idx) => {
              const stats = getScopedStats(player, scope);
              const isFav = favoritePlayerIds.includes(player.id);
              const todayGame = todayGameMap[player.team];
              const rankNum = (safePage - 1) * PAGE_SIZE + idx + 1;
              return (
                <div
                  key={player.id}
                  className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectPlayer(player)}
                      className="flex items-center gap-3 min-w-0 text-left flex-1"
                    >
                      <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500 w-5 shrink-0">
                        #{rankNum}
                      </span>
                      <PlayerAvatar
                        team={player.team}
                        jersey={player.jersey}
                        name={player.name}
                        headshotUrl={player.headshotUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {player.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {player.team} · {player.position}
                          {todayGame
                            ? ` · ${todayGame.matchupLabel} (${todayGame.statusLabel})`
                            : player.liveBox
                              ? ' · Live'
                              : ` · ${player.seasonStats.gp} GP`}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-label={isFav ? `Unwatch ${player.name}` : `Watch ${player.name}`}
                      onClick={() => onToggleFavorite(player.id)}
                      className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border ${
                        isFav
                          ? 'border-[#EA580C]/40 text-[#EA580C] bg-[#EA580C]/10'
                          : 'border-slate-200 dark:border-white/10 text-slate-400'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-2.5 border-t border-slate-100 dark:border-white/8 font-mono tabular-nums text-center">
                    <div>
                      <span className="block text-sm font-bold text-slate-900 dark:text-white">
                        {stats.ppg.toFixed(1)}
                      </span>
                      <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        PTS
                      </span>
                    </div>
                    <div>
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {stats.rpg.toFixed(1)}
                      </span>
                      <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        REB
                      </span>
                    </div>
                    <div>
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {stats.apg.toFixed(1)}
                      </span>
                      <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        AST
                      </span>
                    </div>
                    <div>
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {stats.tsPct.toFixed(1)}%
                      </span>
                      <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        TS%
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectPlayer(player)}
                      className="flex-1 min-h-[44px] text-xs font-semibold rounded-lg bg-slate-100 dark:bg-white/5 text-slate-900 dark:text-white"
                    >
                      View Trends
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToCompare(player.id)}
                      className="flex-1 min-h-[44px] text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200"
                    >
                      Matchup
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-[#EA580C]/50 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                Previous
              </button>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-[#EA580C]/50 transition-colors"
              >
                Next
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
