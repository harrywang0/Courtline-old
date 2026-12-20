import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Pause, Play, RefreshCw, Star } from 'lucide-react';
import { NBA_TEAMS } from '../data/nbaTeams';
import type {
  GameBoxScorePayload,
  GameBoxScorePlayer,
  LiveGame,
  NBAPlayer,
} from '../types/nba';
import { PlayerAvatar } from './PlayerAvatar';

interface LiveGameCenterProps {
  games: LiveGame[];
  players: NBAPlayer[];
  seasonLabel: string;
  isLiveRunning: boolean;
  isSyncingEspn: boolean;
  espnSourceActive: boolean;
  /** Live scores could not be loaded, so the games shown are bundled samples rather than real results. */
  isSampleData: boolean;
  demoMode: boolean;
  onToggleDemo: () => void;
  favoritePlayerIds: string[];
  expandedGameId: string | null;
  boxTeamTab: 'all' | 'away' | 'home';
  boxScoreMap: Record<string, GameBoxScorePayload>;
  selectedPlayerId?: string | null;
  onToggleExpandedGame: (gameId: string) => void;
  onClearExpandedGame: () => void;
  onChangeBoxTeamTab: (tab: 'all' | 'away' | 'home') => void;
  onCacheBoxScore: (eventId: string, payload: GameBoxScorePayload) => void;
  onToggleLiveFeed: () => void;
  onRefreshScoreboard: () => void;
  onSelectPlayer: (player: NBAPlayer) => void;
  onSelectBoxScorePlayer: (player: GameBoxScorePlayer) => void;
  onToggleFavorite: (playerId: string) => void;
  onComparePlayers: (playerIds: string[]) => void;
}

export const LiveGameCenter: React.FC<LiveGameCenterProps> = ({
  games,
  players,
  seasonLabel,
  isLiveRunning,
  isSyncingEspn,
  espnSourceActive,
  isSampleData,
  demoMode,
  onToggleDemo,
  favoritePlayerIds,
  expandedGameId,
  boxTeamTab,
  boxScoreMap,
  selectedPlayerId = null,
  onToggleExpandedGame,
  onClearExpandedGame,
  onChangeBoxTeamTab,
  onCacheBoxScore,
  onToggleLiveFeed,
  onRefreshScoreboard,
  onSelectPlayer,
  onSelectBoxScorePlayer,
  onToggleFavorite,
  onComparePlayers,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [loadingBoxId, setLoadingBoxId] = useState<string | null>(null);
  const boxScoreMapRef = useRef(boxScoreMap);
  boxScoreMapRef.current = boxScoreMap;

  // Clear expanded selection only if a previously expanded game is no longer on the slate
  useEffect(() => {
    if (expandedGameId && games.length > 0 && !games.some((g) => g.id === expandedGameId)) {
      onClearExpandedGame();
    }
  }, [games, expandedGameId, onClearExpandedGame]);

  const activeGame = useMemo(
    () => (expandedGameId ? games.find((g) => g.id === expandedGameId) ?? null : null),
    [games, expandedGameId]
  );

  // Fetch real ESPN game box score on demand for the currently expanded live/final ESPN game
  useEffect(() => {
    const eventId = activeGame?.espnEventId;
    if (!activeGame || !eventId || activeGame.status === 'scheduled') return;
    if (boxScoreMapRef.current[eventId] && activeGame.status === 'final') return;

    let cancelled = false;
    setLoadingBoxId(eventId);
    fetch(`/api/nba/game/${encodeURIComponent(eventId)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Boxscore fetch failed'))))
      .then((data: GameBoxScorePayload) => {
        if (!cancelled && data.source === 'espn') {
          onCacheBoxScore(eventId, data);
        }
      })
      .catch(() => {
        // Fallback to roster view silently
      })
      .finally(() => {
        if (!cancelled) setLoadingBoxId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeGame?.id, activeGame?.espnEventId, activeGame?.status, activeGame?.awayScore, activeGame?.homeScore, onCacheBoxScore]);

  const liveGamesCount = useMemo(
    () => games.filter((g) => g.status === 'live').length,
    [games]
  );
  const scheduledGamesCount = useMemo(
    () => games.filter((g) => g.status === 'scheduled').length,
    [games]
  );
  const finalGamesCount = useMemo(
    () => games.filter((g) => g.status === 'final').length,
    [games]
  );
  const closeGamesCount = useMemo(
    () => games.filter((g) => g.isCloseGame).length,
    [games]
  );

  const livePlayers = useMemo(
    () =>
      players
        .filter((p) => Boolean(p.liveBox))
        .sort((a, b) => (b.liveBox?.pts ?? 0) - (a.liveBox?.pts ?? 0)),
    [players]
  );

  const topSeasonScorers = useMemo(
    () => [...players].sort((a, b) => b.seasonStats.ppg - a.seasonStats.ppg).slice(0, 4),
    [players]
  );

  const scoringLeader = livePlayers[0] ?? topSeasonScorers[0];

  const handleToggleGame = (gameId: string) => {
    onToggleExpandedGame(gameId);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Editorial Night-Game Arena Hero Strip */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-[#0B0F14] text-white">
        {!heroImgFailed ? (
          <img
            src="/src/assets/images/hero_arena_hardwood_1796684257038.jpg"
            alt="Dark-lit basketball arena hardwood court under night spotlights"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#121821] via-[#1C2636] to-[#0B0F14]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B0F14]/95 via-[#0B0F14]/80 to-[#0B0F14]/45" />

        <div className="relative z-10 px-4 py-4 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-300">
              <span>{seasonLabel} Regular Season</span>
              <span aria-hidden="true">·</span>
              <span>
                {espnSourceActive ? 'Live Feed' : isSampleData ? 'Sample Games (feed unavailable)' : 'Connecting to live feed...'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#F97316]">
                {liveGamesCount > 0
                  ? `${liveGamesCount} Live Now`
                  : scheduledGamesCount > 0
                    ? `${scheduledGamesCount} Scheduled Today`
                    : finalGamesCount > 0
                      ? `${finalGamesCount} Final Today`
                      : 'No Games Today'}
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-[1.04] text-white">
              Scoreboard &amp; Real-Time Box Scores
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-snug">
              Tap any game to view live box scores.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={onToggleLiveFeed}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {isLiveRunning ? (
                <>
                  <Pause className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Pause Auto-Sync
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Resume Sync
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onRefreshScoreboard}
              disabled={isSyncingEspn}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg border border-white/20 bg-white/5 text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${isSyncingEspn ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Sync Now
            </button>
          </div>
        </div>

        {isSampleData && (
          <div
            role="status"
            data-testid="sample-data-notice"
            className="relative z-10 border-t border-amber-400/30 bg-amber-500/15 px-4 py-2.5 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100"
          >
            <p className="min-w-0">
              {demoMode
                ? 'Demo running: the scores below are simulated, not real games.'
                : "Live scores aren't available right now, so these are sample games, not real results. Real scores return on their own once they load."}
            </p>
            <button
              type="button"
              onClick={onToggleDemo}
              className="inline-flex items-center justify-center min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg border border-amber-300/50 text-amber-50 hover:bg-amber-400/20 transition-colors whitespace-nowrap shrink-0"
            >
              {demoMode ? 'Stop demo' : 'Run demo'}
            </button>
          </div>
        )}

        {/* Compact Full-Width 4-Column Live KPI Strip */}
        <div
          data-testid="live-kpi-strip"
          className="relative z-10 border-t border-white/10 bg-[#0B0F14]/75 backdrop-blur-sm grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-white/10"
        >
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 min-w-0">
            <p className="text-[11px] leading-tight text-slate-400 truncate">
              {liveGamesCount > 0 ? 'Games In Progress' : "Today's Slate"}
            </p>
            <p className="mt-0.5 font-mono text-base sm:text-lg font-semibold tabular-nums leading-tight text-white whitespace-nowrap">
              {liveGamesCount > 0 ? liveGamesCount : games.length}{' '}
              <span className="text-[11px] font-sans font-normal text-slate-400">
                {liveGamesCount > 0
                  ? `/ ${games.length} slate`
                  : games.length === 1
                    ? 'game today'
                    : 'games today'}
              </span>
            </p>
          </div>
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 min-w-0">
            <p className="text-[11px] leading-tight text-slate-400 truncate">
              {liveGamesCount > 0
                ? 'Clutch Games (≤ 5)'
                : scheduledGamesCount > 0
                  ? 'Upcoming Today'
                  : 'Finals Today'}
            </p>
            <p className="mt-0.5 font-mono text-base sm:text-lg font-semibold tabular-nums leading-tight text-[#F97316]">
              {liveGamesCount > 0
                ? closeGamesCount
                : scheduledGamesCount > 0
                  ? scheduledGamesCount
                  : finalGamesCount}
            </p>
          </div>
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 min-w-0">
            <p className="text-[11px] leading-tight text-slate-400 truncate">
              {livePlayers.length > 0 ? 'Live Scoring Leader' : `${seasonLabel} Scoring Leader`}
            </p>
            {scoringLeader ? (
              <div className="mt-0.5 flex items-baseline gap-1.5 min-w-0 leading-tight">
                <span className="font-mono text-base sm:text-lg font-semibold tabular-nums text-[#F97316] shrink-0">
                  {scoringLeader.liveBox
                    ? scoringLeader.liveBox.pts
                    : scoringLeader.seasonStats.ppg.toFixed(1)}
                </span>
                <span className="text-[11px] font-medium text-white truncate">
                  {scoringLeader.name.split(' ')[0][0]}. {scoringLeader.name.split(' ').slice(-1)[0]}
                </span>
              </div>
            ) : (
              <p className="mt-0.5 font-mono text-base text-white leading-tight">—</p>
            )}
          </div>
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 min-w-0">
            <p className="text-[11px] leading-tight text-slate-400 truncate">Active Players</p>
            <p className="mt-0.5 font-mono text-base sm:text-lg font-semibold tabular-nums leading-tight text-white whitespace-nowrap">
              {players.length}{' '}
              <span className="text-[11px] font-sans font-normal text-slate-400">/ 30 Teams</span>
            </p>
          </div>
        </div>
      </section>

      {/* Expandable Inline Slate */}
      <section className="space-y-2 sm:space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
          <h2 className="font-display text-2xl font-bold tracking-tight leading-tight text-slate-900 dark:text-slate-100">
            Today&apos;s Slate
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any game card to expand live box score
          </span>
        </div>

        {games.length === 0 && !espnSourceActive && !isSampleData ? (
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-8 text-center">
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400 font-mono">
              Loading today&apos;s games...
            </p>
          </div>
        ) : games.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-8 text-center space-y-2">
            <p className="text-base font-semibold text-slate-900 dark:text-white">
              No games scheduled today
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Today&apos;s slate is clear. Explore the Players or Matchup tabs to inspect upcoming matchups and season stats.
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {games.map((game) => {
            const awayInfo = NBA_TEAMS[game.awayTeam];
            const homeInfo = NBA_TEAMS[game.homeTeam];
            const isExpanded = expandedGameId === game.id;
            const awayLeading = game.awayScore > game.homeScore;
            const homeLeading = game.homeScore > game.awayScore;

            const gameBoxScore = game.espnEventId ? boxScoreMap[game.espnEventId] ?? null : null;
            const isBoxLoading = Boolean(loadingBoxId && game.espnEventId === loadingBoxId && !gameBoxScore);

            const quarterCount = Math.max(
              4,
              game.quarterScores.away.length,
              game.quarterScores.home.length
            );
            const quarterHeaders = Array.from({ length: quarterCount }, (_, idx) =>
              idx < 4 ? `Q${idx + 1}` : `OT${idx - 3 === 1 ? '' : idx - 3}`
            );

            const visibleEspnBoxPlayers = gameBoxScore
              ? (() => {
                  const away = gameBoxScore.awayPlayers.filter((p) => !p.didNotPlay);
                  const home = gameBoxScore.homePlayers.filter((p) => !p.didNotPlay);
                  if (boxTeamTab === 'away') return away;
                  if (boxTeamTab === 'home') return home;
                  return [...away, ...home].sort((a, b) => b.pts - a.pts || b.min - a.min);
                })()
              : [];

            const fallbackRosterPlayers = isExpanded && !gameBoxScore
              ? players
                  .filter(
                    (p) =>
                      p.liveBox?.gameId === game.id ||
                      p.team === game.awayTeam ||
                      p.team === game.homeTeam
                  )
                  .sort((a, b) => {
                    const aPts = a.liveBox?.pts ?? a.seasonStats.ppg;
                    const bPts = b.liveBox?.pts ?? b.seasonStats.ppg;
                    return bPts - aPts;
                  })
                  .slice(0, 12)
              : [];

            const compareTopTwo = () => {
              if (visibleEspnBoxPlayers.length >= 2) {
                const matchedIds = visibleEspnBoxPlayers
                  .map((bp) => players.find((p) => p.espnId === bp.espnId || p.id === bp.playerId)?.id)
                  .filter((id): id is string => Boolean(id));
                if (matchedIds.length >= 2) {
                  const ordered =
                    selectedPlayerId && matchedIds.includes(selectedPlayerId)
                      ? [selectedPlayerId, ...matchedIds.filter((id) => id !== selectedPlayerId)]
                      : matchedIds;
                  onComparePlayers(ordered.slice(0, 2));
                  return;
                }
              }
              if (fallbackRosterPlayers.length >= 2) {
                const ids = fallbackRosterPlayers.map((p) => p.id);
                const ordered =
                  selectedPlayerId && ids.includes(selectedPlayerId)
                    ? [selectedPlayerId, ...ids.filter((id) => id !== selectedPlayerId)]
                    : ids;
                onComparePlayers(ordered.slice(0, 2));
              }
            };

            return (
              <div
                key={game.id}
                className={`rounded-xl border transition-colors overflow-hidden ${
                  isExpanded
                    ? 'lg:col-span-2 border-[#EA580C] bg-white dark:bg-[#151D28]'
                    : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] hover:border-slate-300 dark:hover:border-white/20'
                }`}
              >
                {/* Clickable Matchup Header */}
                <button
                  type="button"
                  onClick={() => handleToggleGame(game.id)}
                  aria-expanded={isExpanded}
                  className="w-full text-left p-4 sm:p-5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#EA580C]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        game.status === 'live'
                          ? 'text-[#EA580C]'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {game.status === 'live'
                        ? `Live · ${game.quarter} ${game.clock}`
                        : game.gameDate && game.status === 'final'
                          ? `${game.quarter} · ${game.gameDate}`
                          : game.quarter}
                    </span>

                    <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 min-w-0">
                      {game.isCloseGame && (
                        <span className="truncate text-[#EA580C] font-medium">Clutch</span>
                      )}
                      <span className="inline-flex items-center gap-1 font-medium text-[#EA580C] shrink-0">
                        <span className="hidden sm:inline">
                          {isExpanded ? 'Hide Box Score' : 'Box Score'}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-6">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-7 h-7 rounded-md flex items-center justify-center font-mono text-[11px] font-semibold text-white shrink-0"
                          style={{ backgroundColor: awayInfo?.primaryColor ?? '#334155' }}
                        >
                          {game.awayTeam}
                        </span>
                        <span
                          className={`text-sm truncate ${
                            awayLeading || game.status === 'scheduled'
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'font-medium text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {awayInfo ? `${awayInfo.city} ${awayInfo.name}` : game.awayTeam}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-xl tabular-nums shrink-0 ${
                          awayLeading
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'font-medium text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {game.status === 'scheduled' ? '—' : game.awayScore}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-7 h-7 rounded-md flex items-center justify-center font-mono text-[11px] font-semibold text-white shrink-0"
                          style={{ backgroundColor: homeInfo?.primaryColor ?? '#334155' }}
                        >
                          {game.homeTeam}
                        </span>
                        <span
                          className={`text-sm truncate ${
                            homeLeading || game.status === 'scheduled'
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'font-medium text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {homeInfo ? `${homeInfo.city} ${homeInfo.name}` : game.homeTeam}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-xl tabular-nums shrink-0 ${
                          homeLeading
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'font-medium text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {game.status === 'scheduled' ? '—' : game.homeScore}
                      </span>
                    </div>
                  </div>

                  {!isExpanded && (
                    <p className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/8 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {game.lastPlay}
                    </p>
                  )}
                </button>

                {/* Inline Expanded Live Box Score & Quarter Breakdown */}
                {isExpanded && (
                  <div className="border-t border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-[#0F151E]">
                    {/* Arena + Quarter Scoring Strip */}
                    <div className="px-4 sm:px-5 py-4 border-b border-slate-200/80 dark:border-white/10 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{game.arena}</span>
                        <span className="font-mono tabular-nums">
                          {game.source === 'espn'
                            ? 'Box Score'
                            : `${game.leadChanges} lead changes`}
                          {game.isOvertime ? ' · Overtime' : ''}
                        </span>
                      </div>

                      {game.status !== 'scheduled' && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                                <th className="py-1.5 text-left font-medium">Team</th>
                                {quarterHeaders.map((q) => (
                                  <th key={q} className="py-1.5 text-right font-mono font-medium">
                                    {q}
                                  </th>
                                ))}
                                <th className="py-1.5 text-right font-mono font-semibold text-slate-900 dark:text-white">
                                  T
                                </th>
                              </tr>
                            </thead>
                            <tbody className="font-mono tabular-nums divide-y divide-slate-200/60 dark:divide-white/5">
                              <tr>
                                <td className="py-1.5 font-sans font-semibold text-slate-900 dark:text-slate-100">
                                  {game.awayTeam}
                                </td>
                                {quarterHeaders.map((q, i) => (
                                  <td key={q} className="py-1.5 text-right text-slate-600 dark:text-slate-300">
                                    {game.quarterScores.away[i] ?? '—'}
                                  </td>
                                ))}
                                <td className="py-1.5 text-right font-bold text-slate-900 dark:text-white">
                                  {game.awayScore}
                                </td>
                              </tr>
                              <tr>
                                <td className="py-1.5 font-sans font-semibold text-slate-900 dark:text-slate-100">
                                  {game.homeTeam}
                                </td>
                                {quarterHeaders.map((q, i) => (
                                  <td key={q} className="py-1.5 text-right text-slate-600 dark:text-slate-300">
                                    {game.quarterScores.home[i] ?? '—'}
                                  </td>
                                ))}
                                <td className="py-1.5 text-right font-bold text-slate-900 dark:text-white">
                                  {game.homeScore}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Player Box Score Toolbar + List */}
                    <div className="p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <h3 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                            {gameBoxScore
                              ? game.status === 'live'
                                ? 'Live Box Score'
                                : 'Final Box Score'
                              : `Matchup Leaders · ${seasonLabel} Averages`}
                          </h3>
                          {gameBoxScore && (
                            <div
                              role="group"
                              aria-label="Filter box score by team"
                              className="inline-flex items-center gap-1"
                            >
                              {(
                                [
                                  { id: 'all', label: 'Top Leaders' },
                                  { id: 'away', label: game.awayTeam },
                                  { id: 'home', label: game.homeTeam },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => onChangeBoxTeamTab(tab.id)}
                                  aria-pressed={boxTeamTab === tab.id}
                                  className={`min-h-[34px] px-2.5 text-xs font-semibold rounded-md transition-colors ${
                                    boxTeamTab === tab.id
                                      ? 'bg-[#EA580C] text-white'
                                      : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {(visibleEspnBoxPlayers.length >= 1 || fallbackRosterPlayers.length >= 1) && (
                          <button
                            type="button"
                            onClick={compareTopTwo}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                          >
                            Scout vs Opponent
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {isBoxLoading ? (
                        <p className="text-sm text-slate-500 dark:text-slate-400 py-6 font-mono">
                          Loading live box score...
                        </p>
                      ) : gameBoxScore && visibleEspnBoxPlayers.length > 0 ? (
                        <div className="divide-y divide-slate-200/70 dark:divide-white/8">
                          {visibleEspnBoxPlayers.slice(0, 14).map((bp) => {
                            const matched = players.find(
                              (p) => p.espnId === bp.espnId || p.id === bp.playerId
                            );
                            const favId = matched?.id ?? bp.playerId;
                            const isFav = favoritePlayerIds.includes(favId);

                            return (
                              <div
                                key={`${bp.team}-${bp.espnId}`}
                                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <PlayerAvatar
                                    team={bp.team}
                                    jersey={bp.jersey}
                                    name={bp.name}
                                    size="sm"
                                  />
                                  <div className="min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => onSelectBoxScorePlayer(bp)}
                                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#EA580C] dark:hover:text-[#F97316] transition-colors truncate block text-left"
                                    >
                                      {bp.name}
                                    </button>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                      {bp.team} · {bp.position} · {bp.min} MIN · {bp.fg} FG · {bp.threePt} 3PT
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-4">
                                  <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
                                    <div className="text-right">
                                      <span className="block font-bold text-sm text-slate-900 dark:text-white">
                                        {bp.pts}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">PTS</span>
                                    </div>
                                    <div className="text-right">
                                      <span className="block font-semibold text-sm text-slate-800 dark:text-slate-200">
                                        {bp.reb}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">REB</span>
                                    </div>
                                    <div className="text-right">
                                      <span className="block font-semibold text-sm text-slate-800 dark:text-slate-200">
                                        {bp.ast}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">AST</span>
                                    </div>
                                    <div className="hidden sm:block text-right">
                                      <span className="block font-semibold text-sm text-slate-700 dark:text-slate-300">
                                        {bp.stl}/{bp.blk}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">S/B</span>
                                    </div>
                                    <div className="text-right">
                                      <span
                                        className={`block font-semibold text-sm ${
                                          bp.plusMinus >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                      >
                                        {bp.plusMinus > 0 ? '+' : ''}
                                        {bp.plusMinus}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">+/-</span>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    aria-label={
                                      isFav ? `Remove ${bp.name} from watchlist` : `Watch ${bp.name}`
                                    }
                                    onClick={() => onToggleFavorite(favId)}
                                    className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border transition-colors ${
                                      isFav
                                        ? 'border-[#EA580C]/40 text-[#EA580C] bg-[#EA580C]/10'
                                        : 'border-slate-200 dark:border-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : fallbackRosterPlayers.length === 0 ? (
                        <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                          Live box score player lines will populate once tip-off begins.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200/70 dark:divide-white/8">
                          {fallbackRosterPlayers.map((player) => {
                            const box = player.liveBox;
                            const isFav = favoritePlayerIds.includes(player.id);
                            return (
                              <div
                                key={player.id}
                                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <PlayerAvatar
                                    team={player.team}
                                    jersey={player.jersey}
                                    name={player.name}
                                    size="sm"
                                  />
                                  <div className="min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => onSelectPlayer(player)}
                                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#EA580C] dark:hover:text-[#F97316] transition-colors truncate block text-left"
                                    >
                                      {player.name}
                                    </button>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                      {player.team} · {player.position}
                                      {box
                                        ? ` · ${box.min} MIN · ${box.fgm}-${box.fga} FG`
                                        : ` · ${seasonLabel} Avg`}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-4">
                                  <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
                                    <div className="text-right">
                                      <span className="block font-bold text-sm text-slate-900 dark:text-white">
                                        {box ? box.pts : player.seasonStats.ppg.toFixed(1)}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">
                                        {box ? 'PTS' : 'PPG'}
                                      </span>
                                    </div>
                                    <div className="text-right">
                                      <span className="block font-semibold text-sm text-slate-800 dark:text-slate-200">
                                        {box ? box.reb : player.seasonStats.rpg.toFixed(1)}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">
                                        {box ? 'REB' : 'RPG'}
                                      </span>
                                    </div>
                                    <div className="text-right">
                                      <span className="block font-semibold text-sm text-slate-800 dark:text-slate-200">
                                        {box ? box.ast : player.seasonStats.apg.toFixed(1)}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">
                                        {box ? 'AST' : 'APG'}
                                      </span>
                                    </div>
                                    <div className="text-right">
                                      <span className="block font-semibold text-sm text-slate-800 dark:text-slate-200">
                                        {player.seasonStats.tsPct.toFixed(1)}%
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">TS%</span>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    aria-label={
                                      isFav ? `Remove ${player.name} from watchlist` : `Watch ${player.name}`
                                    }
                                    onClick={() => onToggleFavorite(player.id)}
                                    className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border transition-colors ${
                                      isFav
                                        ? 'border-[#EA580C]/40 text-[#EA580C] bg-[#EA580C]/10'
                                        : 'border-slate-200 dark:border-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        )}
      </section>

      {/* League Leaders Strip (Live Performers if games in progress, else Top Season Scorers) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {livePlayers.length > 0 ? 'Active Night Performers' : `${seasonLabel} League Scoring Leaders`}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any player to inspect live career &amp; 20-game trends
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {(livePlayers.length > 0 ? livePlayers.slice(0, 4) : topSeasonScorers).map((player) => {
            const b = player.liveBox;
            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onSelectPlayer(player)}
                className="text-left rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-4 hover:border-[#EA580C]/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold text-[#EA580C]">
                    {b ? `${b.quarter} ${b.clock}` : `${player.seasonStats.gp} GP`}
                  </span>
                  <span>{b ? `vs ${b.opponent}` : `${player.seasonStats.tsPct.toFixed(1)}% TS`}</span>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <PlayerAvatar
                    team={player.team}
                    jersey={player.jersey}
                    name={player.name}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {player.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {player.team} · {player.position}
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/8 grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div>
                    <span className="text-lg font-bold text-slate-900 dark:text-white block">
                      {b ? b.pts : player.seasonStats.ppg.toFixed(1)}
                    </span>
                    <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      {b ? 'PTS' : 'PPG'}
                    </span>
                  </div>
                  <div>
                    <span className="text-lg font-semibold text-slate-800 dark:text-slate-200 block">
                      {b ? b.reb : player.seasonStats.rpg.toFixed(1)}
                    </span>
                    <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      {b ? 'REB' : 'RPG'}
                    </span>
                  </div>
                  <div>
                    <span className="text-lg font-semibold text-slate-800 dark:text-slate-200 block">
                      {b ? b.ast : player.seasonStats.apg.toFixed(1)}
                    </span>
                    <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      {b ? 'AST' : 'APG'}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
