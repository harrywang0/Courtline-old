import test from 'node:test';
import assert from 'node:assert/strict';
import { NBA_PLAYERS, INITIAL_LIVE_GAMES } from '../data/nbaPlayers';
import {
  advanceLiveSimulationTick,
  buildHistoricalFormSeries,
  buildOpponentComparisonTrajectory,
  buildPlayerVsTeamComparisonRows,
  buildSeasonTrajectorySeries,
  buildWorkloadEvaluationSeries,
  computeBackToBackSplits,
  computeRadarScores,
  computeRecentGamesSummary,
  detectBoxScoreMilestones,
  filterAndSortPlayers,
  findDefaultMatchupCounterpart,
  findMatchupFromScoreboard,
  FORM_METRIC_ORDER,
  formatCombinedFormAvgLabel,
  getAvailableDayTeams,
  getEffectiveMatchupStats,
  getLastOpponentGames,
  getPlayerSeasonThreePtAvg,
  getRecentGamesAgainstOpponent,
  getRecentGamesMetricAverage,
  getRecentGamesWindow,
  getScopedStats,
  getTodayGameMap,
  isTripleDouble,
  sanitizeFavoritePlayerIds,
  shouldTriggerNotification,
  toggleFormMetric,
} from './nbaAnalytics';

test('getScopedStats accurately switches between season, career, last20, last10, and live scopes', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic');
  assert.ok(jokic, 'Nikola Jokic must exist in dataset');
  assert.equal(jokic.last20?.length, 20, 'Fallback dataset should include 20 historical games');

  const season = getScopedStats(jokic, 'season');
  const career = getScopedStats(jokic, 'career');
  const last20 = getScopedStats(jokic, 'last20');
  const last10 = getScopedStats(jokic, 'last10');
  const live = getScopedStats(jokic, 'live');

  assert.equal(season.ppg, jokic.seasonStats.ppg);
  assert.equal(career.ppg, jokic.careerStats.ppg);
  assert.equal(live.hasLiveData, true);
  assert.equal(live.ppg, jokic.liveBox?.pts);
  assert.ok(last20.ppg > 10 && last20.ppg < 50, 'last20 ppg should be realistic average');
  assert.ok(last10.ppg > 10 && last10.ppg < 50, 'last10 ppg should be realistic average');
  assert.ok(last10.fgPct > 30 && last10.fgPct < 80, 'last10 fgPct should be valid percentage');
});

test('computeRadarScores normalizes all 6 axes into 0-100 range for multi-player comparisons', () => {
  const sample = NBA_PLAYERS.slice(0, 3);
  const radar = computeRadarScores(sample, 'season');
  assert.equal(radar.length, 6);
  for (const axis of radar) {
    for (const p of sample) {
      const score = Number(axis[p.id]);
      assert.ok(score >= 0 && score <= 100, `Expected ${axis.axis} for ${p.id} within 0-100, got ${score}`);
    }
  }
});

test('buildSeasonTrajectorySeries aligns seasons across players with differing rookie years', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  const wemby = NBA_PLAYERS.find((p) => p.id === 'victor-wembanyama')!;
  const series = buildSeasonTrajectorySeries([jokic, wemby], 'ppg');

  assert.equal(series.length, 5);
  assert.equal(series[0].season, '2021-22');
  assert.ok(typeof series[0]['nikola-jokic'] === 'number');
  assert.equal(series[0]['victor-wembanyama'], undefined);
  assert.ok(typeof series[4]['victor-wembanyama'] === 'number');
});

test('filterAndSortPlayers filters by search, conference, position, liveOnly, and sorts descending', () => {
  const results = filterAndSortPlayers(NBA_PLAYERS, {
    search: '',
    team: 'ALL',
    position: 'C',
    conference: 'West',
    liveOnly: true,
    watchlistOnly: false,
    favoritePlayerIds: [],
    sortBy: 'ppg',
    sortDir: 'desc',
    scope: 'season',
  });

  assert.ok(results.length >= 2);
  assert.ok(results.every((p) => p.position === 'C' && p.conference === 'West' && Boolean(p.liveBox)));
  assert.ok(results[0].seasonStats.ppg >= results[1].seasonStats.ppg);
});

test('detectBoxScoreMilestones triggers triple-double and 40-point alerts only on threshold crossing', () => {
  const prevBox = {
    gameId: 'dal-mil-live',
    opponent: 'DAL',
    quarter: 'Q4',
    clock: '4:00',
    min: 33,
    pts: 38,
    reb: 11,
    ast: 9,
    stl: 1,
    blk: 2,
    tov: 2,
    fgm: 15,
    fga: 22,
    tpm: 0,
    tpa: 1,
    plusMinus: 6,
    isPlaying: true,
  };
  const nextBox = { ...prevBox, pts: 40, ast: 10, fgm: 16, fga: 23 };
  assert.equal(isTripleDouble(prevBox), false);
  assert.equal(isTripleDouble(nextBox), true);

  const alerts = detectBoxScoreMilestones(prevBox, nextBox, {
    id: 'giannis-antetokounmpo',
    name: 'Giannis Antetokounmpo',
    team: 'MIL',
  });
  assert.equal(alerts.length, 2);
  assert.ok(alerts.some((a) => a.eventType === 'triple_double'));
  assert.ok(alerts.some((a) => a.eventType === 'forty_point'));

  // No duplicate alert on subsequent basket after crossing 40
  const afterBox = { ...nextBox, pts: 42 };
  const duplicateAlerts = detectBoxScoreMilestones(nextBox, afterBox, {
    id: 'giannis-antetokounmpo',
    name: 'Giannis Antetokounmpo',
    team: 'MIL',
  });
  assert.equal(duplicateAlerts.length, 0);
});

test('shouldTriggerNotification honors individual alert toggles and watchlist-only restriction', () => {
  const settings = {
    notifyCloseGames: true,
    notifyOvertime: false,
    notifyTripleDoubles: true,
    notifyFortyPointGames: true,
    notifyCareerMilestones: true,
    notifyWatchlistOnly: true,
  };

  assert.equal(shouldTriggerNotification('triple_double', 'nikola-jokic', settings, ['nikola-jokic']), true);
  assert.equal(shouldTriggerNotification('triple_double', 'luka-doncic', settings, ['nikola-jokic']), false);
  assert.equal(shouldTriggerNotification('overtime', 'nikola-jokic', settings, ['nikola-jokic']), false);
});

test('advanceLiveSimulationTick progresses live game scores and clocks cleanly', () => {
  const result = advanceLiveSimulationTick(INITIAL_LIVE_GAMES, NBA_PLAYERS, 0);
  assert.ok(result.games[0].awayScore > INITIAL_LIVE_GAMES[0].awayScore);
  assert.notEqual(result.games[0].clock, INITIAL_LIVE_GAMES[0].clock);
});

test('sanitizeFavoritePlayerIds enforces unique values and 30-item blueprint limit', () => {
  const raw = Array.from({ length: 45 }, (_, i) => `player-${i % 35}`);
  const sanitized = sanitizeFavoritePlayerIds(raw);
  assert.equal(sanitized.length, 30);
});

test('buildHistoricalFormSeries marks above/below average bars and home/away opponent metadata without dates on axis', () => {
  const sampleGames = [
    {
      gameId: 'g1',
      date: 'Nov 24',
      opponent: 'UTA',
      home: true,
      result: 'W' as const,
      score: '118-105',
      min: 36,
      pts: 28,
      reb: 8,
      ast: 9,
      stl: 1,
      blk: 0,
      tov: 3,
      fgm: 10,
      fga: 21,
      tpm: 3,
      tpa: 9,
      plusMinus: 10,
    },
    {
      gameId: 'g2',
      date: 'Nov 29',
      opponent: 'MEM',
      home: false,
      result: 'W' as const,
      score: '124-119',
      min: 38,
      pts: 38,
      reb: 10,
      ast: 11,
      stl: 2,
      blk: 1,
      tov: 4,
      fgm: 13,
      fga: 24,
      tpm: 5,
      tpa: 11,
      plusMinus: 6,
    },
  ];

  const series = buildHistoricalFormSeries(sampleGames, 'pts', 35.9);
  assert.equal(series.length, 2);

  // Game 1: Home vs UTA, 28 < 35.9 (below avg)
  assert.equal(series[0].opponent, 'UTA');
  assert.equal(series[0].home, true);
  assert.equal(series[0].venueCode, 'H');
  assert.equal(series[0].venueLabel, 'Home');
  assert.equal(series[0].matchupLabel, 'vs UTA');
  assert.equal(series[0].isAboveAvg, false);
  assert.equal(series[0].deltaFromAvg, -7.9);

  // Game 2: Away @ MEM, 38 >= 35.9 (above avg)
  assert.equal(series[1].opponent, 'MEM');
  assert.equal(series[1].home, false);
  assert.equal(series[1].venueCode, 'A');
  assert.equal(series[1].venueLabel, 'Away');
  assert.equal(series[1].matchupLabel, '@ MEM');
  assert.equal(series[1].isAboveAvg, true);
  assert.equal(series[1].deltaFromAvg, 2.1);

  // 3PT made (tpm) bar series compares each game's made threes against 3PT avg baseline
  const threeSeries = buildHistoricalFormSeries(sampleGames, 'tpm', 3.5);
  assert.equal(threeSeries[0].value, 3);
  assert.equal(threeSeries[0].isAboveAvg, false);
  assert.equal(threeSeries[0].deltaFromAvg, -0.5);
  assert.equal(threeSeries[0].tpm, 3);
  assert.equal(threeSeries[0].tpa, 9);
  assert.equal(threeSeries[1].value, 5);
  assert.equal(threeSeries[1].isAboveAvg, true);
  assert.equal(threeSeries[1].deltaFromAvg, 1.5);
  // Every point exposes all four form metrics simultaneously for multi-stat rendering
  assert.equal(threeSeries[0].pts, 28);
  assert.equal(threeSeries[0].reb, 8);
  assert.equal(threeSeries[0].ast, 9);
  assert.equal(threeSeries[0].tpm, 3);
});

test('toggleFormMetric supports turning on all four stats, preserving canonical order, and turning off any stat', () => {
  // Default: points only
  let active = ['pts'] as ('pts' | 'reb' | 'ast' | 'tpm')[];

  // Turn on 3PT, then Rebounds, then Assists -> always ordered pts, reb, ast, tpm
  active = toggleFormMetric(active, 'tpm');
  assert.deepEqual(active, ['pts', 'tpm']);

  active = toggleFormMetric(active, 'reb');
  assert.deepEqual(active, ['pts', 'reb', 'tpm']);

  active = toggleFormMetric(active, 'ast');
  assert.deepEqual(active, [...FORM_METRIC_ORDER]);

  // Turn off Points while keeping others active
  active = toggleFormMetric(active, 'pts');
  assert.deepEqual(active, ['reb', 'ast', 'tpm']);

  // Turn off remaining stats one by one all the way to empty
  active = toggleFormMetric(active, 'reb');
  active = toggleFormMetric(active, 'ast');
  active = toggleFormMetric(active, 'tpm');
  assert.deepEqual(active, []);

  // Re-enable single stat cleanly
  active = toggleFormMetric(active, 'ast');
  assert.deepEqual(active, ['ast']);

  // Combined label reflects whichever stats are toggled in canonical order without parentheses
  assert.equal(
    formatCombinedFormAvgLabel(['pts', 'reb', 'ast', 'tpm'], 55.2),
    'Combined PTS, REB, AST, 3PT AVG: 55.2'
  );
  assert.equal(
    formatCombinedFormAvgLabel(['tpm', 'pts'], 40.5),
    'Combined PTS, 3PT AVG: 40.5'
  );
  assert.equal(
    formatCombinedFormAvgLabel(['reb', 'ast'], 14.7),
    'Combined REB, AST AVG: 14.7'
  );
});

test('findMatchupFromScoreboard prioritizes live over scheduled and skips final games', () => {
  const denMatchup = findMatchupFromScoreboard('DEN', INITIAL_LIVE_GAMES);
  assert.ok(denMatchup);
  assert.equal(denMatchup.opponent, 'OKC');
  assert.equal(denMatchup.status, 'live');
  assert.equal(denMatchup.home, false);

  // MIN vs NYK in INITIAL_LIVE_GAMES is 'final' -> should return null so caller looks up next upcoming game
  const minMatchup = findMatchupFromScoreboard('MIN', INITIAL_LIVE_GAMES);
  assert.equal(minMatchup, null);

  // PHX vs CLE is 'scheduled' -> should return scheduled upcoming game
  const phxMatchup = findMatchupFromScoreboard('PHX', INITIAL_LIVE_GAMES);
  assert.ok(phxMatchup);
  assert.equal(phxMatchup.opponent, 'CLE');
  assert.equal(phxMatchup.status, 'scheduled');
});

test('findDefaultMatchupCounterpart picks top same-position player on opponent team', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  // OKC has Chet Holmgren (C) and Shai Gilgeous-Alexander (PG) -> must pick same position C (Chet Holmgren)
  const counterpart = findDefaultMatchupCounterpart(jokic, 'OKC', NBA_PLAYERS);
  assert.ok(counterpart);
  assert.equal(counterpart.team, 'OKC');
  assert.equal(counterpart.position, 'C');
  assert.equal(counterpart.id, 'chet-holmgren');

  // For a PG (Shai on OKC) facing DEN -> should pick DEN's top PG (Jamal Murray)
  const sga = NBA_PLAYERS.find((p) => p.id === 'shai-gilgeous-alexander')!;
  const denPg = findDefaultMatchupCounterpart(sga, 'DEN', NBA_PLAYERS);
  assert.ok(denPg);
  assert.equal(denPg.team, 'DEN');
  assert.equal(denPg.position, 'PG');
  assert.equal(denPg.id, 'jamal-murray');
});

test('getEffectiveMatchupStats and buildOpponentComparisonTrajectory use vs-opponent splits when available', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  const split = {
    espnId: '3112335',
    opponent: 'OKC',
    hasHistory: true,
    gamesPlayed: 11,
    seasonsSpan: '2023-24 – 2026-27',
    mpg: 35.8,
    ppg: 31.4,
    rpg: 13.2,
    apg: 9.8,
    spg: 1.5,
    bpg: 0.9,
    tov: 3.1,
    fgPct: 58.2,
    threePct: 39.4,
    ftPct: 83.0,
    tsPct: 66.5,
    per: 31.2,
    bySeason: [
      { season: '2024-25', gp: 4, mpg: 35.0, ppg: 29.5, rpg: 12.8, apg: 9.0, spg: 1.4, bpg: 0.8, tov: 3.0, fgPct: 57.0, threePct: 38.0, ftPct: 82.0, tsPct: 65.0, per: 30.1 },
      { season: '2025-26', gp: 4, mpg: 36.2, ppg: 32.8, rpg: 13.5, apg: 10.4, spg: 1.6, bpg: 1.0, tov: 3.2, fgPct: 59.1, threePct: 40.5, ftPct: 84.0, tsPct: 67.8, per: 32.0 },
    ],
    source: 'espn' as const,
  };

  const eff = getEffectiveMatchupStats(jokic, split);
  assert.equal(eff.isOpponentHistory, true);
  assert.equal(eff.gamesVsOpponent, 11);
  assert.equal(eff.ppg, 31.4);

  const traj = buildOpponentComparisonTrajectory([{ id: jokic.id, split }], 'ppg');
  assert.equal(traj.length, 2);
  assert.equal(traj[0].season, '2024-25');
  assert.equal(traj[0][jokic.id], 29.5);
  assert.equal(traj[1][jokic.id], 32.8);
});

test('getAvailableDayTeams, getTodayGameMap, and todaysGamesOnly default scoring leaders filter', () => {
  const dayTeams = getAvailableDayTeams(INITIAL_LIVE_GAMES);
  assert.ok(dayTeams.includes('DEN'));
  assert.ok(dayTeams.includes('OKC'));
  assert.ok(dayTeams.includes('PHX'));
  assert.ok(dayTeams.includes('CLE'));

  const gameMap = getTodayGameMap(INITIAL_LIVE_GAMES);
  assert.equal(gameMap['DEN']?.matchupLabel, '@ OKC');
  assert.equal(gameMap['OKC']?.matchupLabel, 'vs DEN');
  assert.equal(gameMap['DEN']?.status, 'live');
  assert.equal(gameMap['PHX']?.status, 'scheduled');

  // Restrict to a small 1-game slate (DEN vs OKC) and verify scoring leaders only include those teams
  const oneGameTeams = getAvailableDayTeams([INITIAL_LIVE_GAMES[0]]);
  const todaysLeaders = filterAndSortPlayers(NBA_PLAYERS, {
    search: '',
    team: 'ALL',
    position: 'ALL',
    conference: 'ALL',
    liveOnly: false,
    watchlistOnly: false,
    todaysGamesOnly: true,
    availableTeams: oneGameTeams,
    favoritePlayerIds: [],
    sortBy: 'ppg',
    sortDir: 'desc',
    scope: 'season',
  });

  assert.ok(todaysLeaders.length > 0);
  assert.ok(todaysLeaders.every((p) => oneGameTeams.includes(p.team)));
  for (let i = 1; i < todaysLeaders.length; i += 1) {
    assert.ok(todaysLeaders[i - 1].seasonStats.ppg >= todaysLeaders[i].seasonStats.ppg);
  }

  // Off-day fallback: empty availableTeams gracefully returns all players sorted by scoring
  const offDayFallback = filterAndSortPlayers(NBA_PLAYERS, {
    search: '',
    team: 'ALL',
    position: 'ALL',
    conference: 'ALL',
    liveOnly: false,
    watchlistOnly: false,
    todaysGamesOnly: true,
    availableTeams: [],
    favoritePlayerIds: [],
    sortBy: 'ppg',
    sortDir: 'desc',
    scope: 'season',
  });
  assert.equal(offDayFallback.length, NBA_PLAYERS.length);
});

test('buildPlayerVsTeamComparisonRows computes vs-team deltas and recent opponent games accurately', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  const split = {
    espnId: '3112335',
    opponent: 'OKC',
    hasHistory: true,
    gamesPlayed: 12,
    seasonsSpan: '2023-24 – 2026-27',
    mpg: 36.4,
    ppg: jokic.seasonStats.ppg + 4.2,
    rpg: jokic.seasonStats.rpg - 1.1,
    apg: jokic.seasonStats.apg + 0.8,
    spg: 1.5,
    bpg: 0.9,
    tov: Math.max(0.5, jokic.seasonStats.tov - 0.6),
    fgPct: 59.0,
    threePct: 41.0,
    ftPct: 84.0,
    tsPct: 67.2,
    per: 32.1,
    bySeason: [],
    source: 'espn' as const,
  };

  const rows = buildPlayerVsTeamComparisonRows(jokic, split, 'season');
  const ptsRow = rows.find((r) => r.key === 'ppg')!;
  const rebRow = rows.find((r) => r.key === 'rpg')!;
  const tovRow = rows.find((r) => r.key === 'tov')!;

  assert.equal(ptsRow.delta, 4.2);
  assert.equal(ptsRow.isFavorable, true);
  assert.equal(rebRow.delta, -1.1);
  assert.equal(rebRow.isFavorable, false);
  // Lower turnovers vs team than season average is favorable!
  assert.equal(tovRow.isFavorable, true);

  // Null split produces null vsTeam & delta without crashing
  const emptyRows = buildPlayerVsTeamComparisonRows(jokic, null, 'career');
  assert.equal(emptyRows[0].vsTeam, null);
  assert.equal(emptyRows[0].delta, null);
  assert.equal(emptyRows[0].baselineAvg, jokic.careerStats.ppg);

  // Recent meetings filter matches opponent games newest-first
  const targetOpp = jokic.last20?.[0]?.opponent ?? jokic.last10[0].opponent;
  const recentVsOpp = getRecentGamesAgainstOpponent(jokic, targetOpp);
  assert.ok(recentVsOpp.length >= 1);
  assert.ok(recentVsOpp.every((g) => g.opponent === targetOpp));
});

test('getRecentGamesWindow and computeRecentGamesSummary compute exact last-6-game averages', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  const last6 = getRecentGamesWindow(jokic, 6);
  assert.equal(last6.length, 6);
  assert.deepEqual(last6, jokic.last20!.slice(-6));

  const summary = computeRecentGamesSummary(last6, jokic.seasonStats, false);
  const expectedPpg = Math.round((last6.reduce((s, g) => s + g.pts, 0) / 6) * 10) / 10;
  const expectedRpg = Math.round((last6.reduce((s, g) => s + g.reb, 0) / 6) * 10) / 10;
  const expectedApg = Math.round((last6.reduce((s, g) => s + g.ast, 0) / 6) * 10) / 10;

  assert.equal(summary.ppg, expectedPpg);
  assert.equal(summary.rpg, expectedRpg);
  assert.equal(summary.apg, expectedApg);

  // Empty games array falls back cleanly to season stats
  const fallbackSummary = computeRecentGamesSummary([], jokic.seasonStats, false);
  assert.equal(fallbackSummary.ppg, jokic.seasonStats.ppg);

  // getLastOpponentGames prefers split.recentGames when available, else falls back to last20 vs opponent
  const splitGames = jokic.last20!.slice(0, 6).map((g, i) => ({
    ...g,
    gameId: `vs-uta-${i}`,
    opponent: 'UTA',
  }));
  const fromSplit = getLastOpponentGames(jokic, 'UTA', {
    espnId: '3112335',
    opponent: 'UTA',
    hasHistory: true,
    gamesPlayed: 6,
    seasonsSpan: '2025-26 – 2026-27',
    mpg: 35,
    ppg: 30,
    rpg: 12,
    apg: 9,
    spg: 1,
    bpg: 1,
    tov: 3,
    fgPct: 58,
    threePct: 38,
    ftPct: 82,
    tsPct: 65,
    per: 30,
    bySeason: [],
    recentGames: splitGames,
    source: 'espn',
  });
  assert.equal(fromSplit.length, 6);
  assert.equal(fromSplit[0].gameId, 'vs-uta-0');

  const localOpp = jokic.last20![0].opponent;
  const fromLocal = getLastOpponentGames(jokic, localOpp, null, 6);
  assert.ok(fromLocal.length >= 1);
  assert.ok(fromLocal.every((g) => g.opponent === localOpp));
});

test('buildWorkloadEvaluationSeries and computeBackToBackSplits evaluate +/-, minutes, and B2B fatigue splits', () => {
  const sampleGames = [
    {
      gameId: 'g1',
      date: 'Nov 10',
      opponent: 'OKC',
      home: true,
      result: 'W' as const,
      score: '120-110',
      min: 36,
      pts: 36,
      reb: 10,
      ast: 8,
      stl: 1,
      blk: 1,
      tov: 2,
      fgm: 12,
      fga: 20,
      tpm: 4,
      tpa: 8,
      plusMinus: 14,
      isBackToBack: false,
      daysRest: 2,
    },
    {
      gameId: 'g2',
      date: 'Nov 11',
      opponent: 'DEN',
      home: false,
      result: 'L' as const,
      score: '104-112',
      min: 32,
      pts: 24,
      reb: 6,
      ast: 5,
      stl: 1,
      blk: 0,
      tov: 4,
      fgm: 8,
      fga: 20,
      tpm: 2,
      tpa: 7,
      plusMinus: -8,
      isBackToBack: true,
      daysRest: 0,
    },
    {
      gameId: 'g3',
      date: 'Nov 14',
      opponent: 'UTA',
      home: true,
      result: 'W' as const,
      score: '118-106',
      min: 36,
      pts: 30,
      reb: 8,
      ast: 9,
      stl: 2,
      blk: 0,
      tov: 2,
      fgm: 10,
      fga: 20,
      tpm: 3,
      tpa: 8,
      plusMinus: 10,
      isBackToBack: false,
      daysRest: 2,
    },
  ];

  const series = buildWorkloadEvaluationSeries(sampleGames);
  assert.equal(series.length, 3);
  assert.equal(series[0].isBackToBack, false);
  assert.equal(series[0].restShortTag, '2D');
  assert.equal(series[0].ptsPer36, 36.0);
  assert.equal(series[1].isBackToBack, true);
  assert.equal(series[1].restShortTag, 'B2B');
  assert.equal(series[1].plusMinus, -8);
  assert.equal(series[1].min, 32);
  assert.equal(series[1].ptsPer36, 27.0);

  const splits = computeBackToBackSplits(sampleGames);
  assert.equal(splits.totalGames, 3);
  assert.equal(splits.b2bGames, 1);
  assert.equal(splits.restedGames, 2);
  assert.equal(splits.b2b?.ppg, 24.0);
  assert.equal(splits.b2b?.rpg, 6.0);
  assert.equal(splits.b2b?.apg, 5.0);
  assert.equal(splits.b2b?.tpm, 2.0);
  assert.equal(splits.b2b?.mpg, 32.0);
  assert.equal(splits.b2b?.avgPlusMinus, -8.0);
  assert.equal(splits.rested?.ppg, 33.0);
  assert.equal(splits.rested?.rpg, 9.0);
  assert.equal(splits.rested?.apg, 8.5);
  assert.equal(splits.rested?.tpm, 3.5);
  assert.equal(splits.rested?.mpg, 36.0);
  assert.equal(splits.rested?.avgPlusMinus, 12.0);
  assert.equal(splits.overall.avgDaysRest, 1.3);
  assert.equal(splits.b2b?.avgDaysRest, 0);
  assert.equal(splits.rested?.avgDaysRest, 2);
  assert.equal(splits.ppgDelta, -9.0);
  assert.equal(splits.rpgDelta, -3.0);
  assert.equal(splits.apgDelta, -3.5);
  assert.equal(splits.mpgDelta, -4.0);
  assert.equal(splits.plusMinusDelta, -20.0);

  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  assert.ok(getPlayerSeasonThreePtAvg(jokic) >= 0);
  assert.equal(getScopedStats(jokic, 'season').tpm, getPlayerSeasonThreePtAvg(jokic));
});

test('getRecentGamesMetricAverage computes L6 historical baseline across pts, reb, ast, and tpm', () => {
  const jokic = NBA_PLAYERS.find((p) => p.id === 'nikola-jokic')!;
  const sixGames = [30, 27, 38, 31, 32, 24].map((pts, i) => ({
    gameId: `den-${i}`,
    date: `Mar ${i + 1}`,
    opponent: 'DEN',
    home: i % 2 === 0,
    result: (i % 2 === 0 ? 'W' : 'L') as 'W' | 'L',
    score: '120-115',
    min: 36,
    pts,
    reb: 8 + i,
    ast: 6 + i,
    stl: 1,
    blk: 1,
    tov: 3,
    fgm: 10,
    fga: 20,
    tpm: 2 + (i % 3),
    tpa: 7,
    plusMinus: 4,
  }));

  const summary = computeRecentGamesSummary(sixGames, jokic.seasonStats, false);
  const ptsBaseline = getRecentGamesMetricAverage(summary, 'pts');
  const rebBaseline = getRecentGamesMetricAverage(summary, 'reb');
  const astBaseline = getRecentGamesMetricAverage(summary, 'ast');
  const tpmBaseline = getRecentGamesMetricAverage(summary, 'tpm');

  assert.equal(ptsBaseline, 30.3);
  assert.equal(rebBaseline, 10.5);
  assert.equal(astBaseline, 8.5);
  assert.equal(tpmBaseline, 3.0);

  const series = buildHistoricalFormSeries(sixGames, 'pts', ptsBaseline);
  assert.equal(series.filter((pt) => pt.isAboveAvg).length, 3); // 38, 31, 32 >= 30.3
  assert.equal(series.filter((pt) => !pt.isAboveAvg).length, 3); // 30, 27, 24 < 30.3
  assert.equal(series[0].baseline, 30.3);
  assert.equal(series[0].deltaFromAvg, -0.3);
  assert.equal(getRecentGamesMetricAverage(null, 'pts'), 0);
});



test('advanceLiveSimulationTick advances a live game even when a non-live game comes first in the list', () => {
  const live = INITIAL_LIVE_GAMES.find((g) => g.status === 'live')!;
  const scheduled = { ...INITIAL_LIVE_GAMES[0], id: 'sched-first', status: 'scheduled' as const };
  const games = [scheduled, { ...live }];
  const result = advanceLiveSimulationTick(games, [], 0);
  assert.equal(result.games[0].awayScore, scheduled.awayScore, 'the scheduled game must not move');
  assert.ok(
    result.games[1].awayScore + result.games[1].homeScore > live.awayScore + live.homeScore,
    'the live game must advance'
  );
});

test('advanceLiveSimulationTick takes turns between live games and tolerates having none', () => {
  const liveGames = INITIAL_LIVE_GAMES.filter((g) => g.status === 'live');
  assert.ok(liveGames.length >= 2, 'fixture needs two live games');
  const moved = (tick: number) =>
    advanceLiveSimulationTick(liveGames, [], tick).games.filter(
      (g, i) => g.awayScore + g.homeScore !== liveGames[i].awayScore + liveGames[i].homeScore
    ).map((g) => g.id);
  assert.deepEqual(moved(0), [liveGames[0].id]);
  assert.deepEqual(moved(1), [liveGames[1].id]);
  assert.deepEqual(moved(liveGames.length), [liveGames[0].id]);

  const none = advanceLiveSimulationTick([], [], 3);
  assert.deepEqual(none.games, []);
  assert.deepEqual(none.newAlerts, []);
});

test('detectBoxScoreMilestones stamps alerts with a real timestamp, not a fixed label', () => {
  const box = {
    gameId: 'g', opponent: 'DAL', quarter: 'Q4', clock: '4:00', min: 33, pts: 39, reb: 3, ast: 3, stl: 0, blk: 0,
    tov: 1, fgm: 14, fga: 20, tpm: 2, tpa: 5, plusMinus: 3, isPlaying: true,
  };
  const when = new Date('2026-12-19T19:41:00Z');
  const alerts = detectBoxScoreMilestones(box, { ...box, pts: 41 }, { id: 'p', name: 'P', team: 'MIL' }, when);
  assert.equal(alerts[0].createdAt, '2026-12-19T19:41:00.000Z');
});
