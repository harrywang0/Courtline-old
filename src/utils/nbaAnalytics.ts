import type {
  AlertEventType,
  Conference,
  GameLogEntry,
  LiveGame,
  LivePlayerBox,
  MilestoneAlert,
  NBAPlayer,
  NextTeamMatchup,
  NotificationSettings,
  OpponentHistoricalSplit,
  Position,
  ScopedStatSummary,
  StatScope,
  TrendMetricKey,
} from '../types/nba';

export interface PlayerFilterOptions {
  search: string;
  team: string;
  position: Position | 'ALL';
  conference: Conference | 'ALL';
  liveOnly: boolean;
  watchlistOnly: boolean;
  todaysGamesOnly?: boolean;
  availableTeams?: string[];
  liveTeams?: string[];
  favoritePlayerIds: string[];
  sortBy: 'ppg' | 'rpg' | 'apg' | 'tsPct' | 'per' | 'name';
  sortDir: 'asc' | 'desc';
  scope: StatScope;
}

export interface TodayTeamGameContext {
  gameId: string;
  opponent: string;
  home: boolean;
  status: LiveGame['status'];
  matchupLabel: string;
  statusLabel: string;
}

export interface RadarAxisPoint {
  axis: string;
  [playerId: string]: string | number;
}

export interface SeasonTrajectoryPoint {
  season: string;
  [playerId: string]: string | number;
}

export type FormMetricKey = 'pts' | 'reb' | 'ast' | 'tpm';

export const FORM_METRIC_ORDER: readonly FormMetricKey[] = ['pts', 'reb', 'ast', 'tpm'];

export const FORM_METRIC_SHORT_LABELS: Record<FormMetricKey, string> = {
  pts: 'PTS',
  reb: 'REB',
  ast: 'AST',
  tpm: '3PT',
};

export function toggleFormMetric(
  active: readonly FormMetricKey[],
  metric: FormMetricKey
): FormMetricKey[] {
  const nextSet = new Set<FormMetricKey>(active);
  if (nextSet.has(metric)) {
    nextSet.delete(metric);
  } else {
    nextSet.add(metric);
  }
  return FORM_METRIC_ORDER.filter((m) => nextSet.has(m));
}

export function formatCombinedFormAvgLabel(
  active: readonly FormMetricKey[],
  combinedAvg: number
): string {
  const tags = FORM_METRIC_ORDER.filter((m) => active.includes(m)).map(
    (m) => FORM_METRIC_SHORT_LABELS[m]
  );
  return `Combined ${tags.join(', ')} AVG: ${combinedAvg.toFixed(1)}`;
}

export interface HistoricalFormPoint {
  key: string;
  team?: string;
  opponent: string;
  home: boolean;
  venueCode: 'H' | 'A';
  venueLabel: 'Home' | 'Away';
  matchupLabel: string;
  tooltipTitle: string;
  date: string;
  result: 'W' | 'L';
  score: string;
  value: number;
  baseline: number;
  deltaFromAvg: number;
  isAboveAvg: boolean;
  pts: number;
  reb: number;
  ast: number;
  tpm: number;
  tpa: number;
}

export interface WorkloadEvaluationPoint {
  key: string;
  opponent: string;
  home: boolean;
  matchupLabel: string;
  date: string;
  result: 'W' | 'L';
  score: string;
  min: number;
  pts: number;
  reb: number;
  ast: number;
  tpm: number;
  tpa: number;
  plusMinus: number;
  isBackToBack: boolean;
  daysRest: number | null;
  restShortTag: string;
  restLabel: string;
  ptsPer36: number;
  impactScore: number;
}

export interface RestSplitMetrics {
  gp: number;
  ppg: number;
  rpg: number;
  apg: number;
  tpm: number;
  mpg: number;
  avgPlusMinus: number;
  fgPct: number;
  ptsPer36: number;
  avgDaysRest: number | null;
}

export interface BackToBackSplitSummary {
  totalGames: number;
  b2bGames: number;
  restedGames: number;
  overall: RestSplitMetrics;
  b2b: RestSplitMetrics | null;
  rested: RestSplitMetrics | null;
  ppgDelta: number | null;
  rpgDelta: number | null;
  apgDelta: number | null;
  mpgDelta: number | null;
  plusMinusDelta: number | null;
}

export interface PlayerVsTeamRow {
  key: string;
  label: string;
  unit: string;
  higherBetter: boolean;
  vsTeam: number | null;
  seasonAvg: number;
  careerAvg: number;
  baselineAvg: number;
  delta: number | null;
  isFavorable: boolean | null;
}

export const METRIC_LABELS: Record<TrendMetricKey, string> = {
  ppg: 'Points (PPG)',
  rpg: 'Rebounds (RPG)',
  apg: 'Assists (APG)',
  spg: 'Steals (SPG)',
  bpg: 'Blocks (BPG)',
  fgPct: 'Field Goal %',
  threePct: '3-Point %',
  tsPct: 'True Shooting %',
  per: 'Player Efficiency (PER)',
};

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function getRecentGamesWindow(player: NBAPlayer, count: number): GameLogEntry[] {
  const sourceGames =
    player.last20 && player.last20.length > 0 ? player.last20 : player.last10;
  if (count <= 0 || sourceGames.length === 0) return [];
  return sourceGames.slice(-count);
}

export function getPlayerSeasonThreePtAvg(player: NBAPlayer): number {
  if (typeof player.seasonStats.tpm === 'number' && Number.isFinite(player.seasonStats.tpm)) {
    return round1(player.seasonStats.tpm);
  }
  const sourceGames =
    player.last20 && player.last20.length > 0 ? player.last20 : player.last10;
  if (sourceGames.length === 0) return 0;
  const totalTpm = sourceGames.reduce((acc, g) => acc + g.tpm, 0);
  return round1(totalTpm / sourceGames.length);
}

export function computeRecentGamesSummary(
  games: GameLogEntry[],
  fallback: Pick<NBAPlayer['seasonStats'], 'ppg' | 'rpg' | 'apg' | 'spg' | 'bpg' | 'tov' | 'fgPct' | 'threePct' | 'tpm' | 'tsPct' | 'per' | 'plusMinus' | 'mpg'>,
  hasLiveData = false,
  scope: StatScope = 'last10'
): ScopedStatSummary {
  if (games.length === 0) {
    return {
      scope,
      hasLiveData,
      ppg: fallback.ppg,
      rpg: fallback.rpg,
      apg: fallback.apg,
      spg: fallback.spg,
      bpg: fallback.bpg,
      tov: fallback.tov,
      fgPct: fallback.fgPct,
      threePct: fallback.threePct,
      tpm: fallback.tpm ?? 0,
      tsPct: fallback.tsPct,
      per: fallback.per,
      plusMinus: fallback.plusMinus,
      mpg: fallback.mpg,
    };
  }

  const count = games.length;
  const sum = games.reduce(
    (acc, g) => ({
      pts: acc.pts + g.pts,
      reb: acc.reb + g.reb,
      ast: acc.ast + g.ast,
      stl: acc.stl + g.stl,
      blk: acc.blk + g.blk,
      tov: acc.tov + g.tov,
      fgm: acc.fgm + g.fgm,
      fga: acc.fga + g.fga,
      tpm: acc.tpm + g.tpm,
      tpa: acc.tpa + g.tpa,
      min: acc.min + g.min,
      pm: acc.pm + g.plusMinus,
    }),
    { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, min: 0, pm: 0 }
  );
  const fgPct = sum.fga > 0 ? round1((sum.fgm / sum.fga) * 100) : fallback.fgPct;
  const threePct = sum.tpa > 0 ? round1((sum.tpm / sum.tpa) * 100) : fallback.threePct;
  const tpm = round1(sum.tpm / count);
  const estFta = sum.pts > sum.fgm * 2 + sum.tpm ? (sum.pts - (sum.fgm * 2 + sum.tpm)) / 0.8 : 0;
  const tsDenom = 2 * (sum.fga + 0.44 * estFta);
  const tsPct = tsDenom > 0 ? clamp(round1((sum.pts / tsDenom) * 100), 40, 78) : fallback.tsPct;
  const ppg = round1(sum.pts / count);
  const rpg = round1(sum.reb / count);
  const apg = round1(sum.ast / count);
  const spg = round1(sum.stl / count);
  const bpg = round1(sum.blk / count);
  const tov = round1(sum.tov / count);
  const per = round1(clamp(ppg * 0.62 + rpg * 0.52 + apg * 0.65 + spg * 1.4 + bpg * 1.2 - tov * 0.75, 10, 38));

  return {
    scope,
    hasLiveData,
    ppg,
    rpg,
    apg,
    spg,
    bpg,
    tov,
    fgPct,
    threePct,
    tpm,
    tsPct,
    per,
    plusMinus: round1(sum.pm / count),
    mpg: round1(sum.min / count),
  };
}

export function getRecentGamesMetricAverage(
  summary: Pick<ScopedStatSummary, 'ppg' | 'rpg' | 'apg' | 'tpm'> | null,
  metric: FormMetricKey
): number {
  if (!summary) return 0;
  switch (metric) {
    case 'pts':
      return summary.ppg;
    case 'reb':
      return summary.rpg;
    case 'ast':
      return summary.apg;
    case 'tpm':
      return summary.tpm;
  }
}

export function getScopedStats(player: NBAPlayer, scope: StatScope): ScopedStatSummary {
  const fallbackSeasonTpm = getPlayerSeasonThreePtAvg(player);

  if (scope === 'career') {
    const c = player.careerStats;
    return {
      scope,
      hasLiveData: Boolean(player.liveBox),
      ppg: c.ppg,
      rpg: c.rpg,
      apg: c.apg,
      spg: c.spg,
      bpg: c.bpg,
      tov: c.tov,
      fgPct: c.fgPct,
      threePct: c.threePct,
      tpm: typeof c.tpm === 'number' && Number.isFinite(c.tpm) ? round1(c.tpm) : fallbackSeasonTpm,
      tsPct: c.tsPct,
      per: c.per,
      plusMinus: c.plusMinus,
      mpg: c.mpg,
    };
  }

  if (scope === 'last20' || scope === 'last10') {
    const sourceGames =
      scope === 'last20'
        ? (player.last20 && player.last20.length > 0 ? player.last20 : player.last10)
        : (player.last10.length > 0 ? player.last10 : (player.last20 ?? []).slice(-10));
    if (sourceGames.length > 0) {
      const games = scope === 'last10' ? sourceGames.slice(-10) : sourceGames.slice(-20);
      return computeRecentGamesSummary(games, player.seasonStats, Boolean(player.liveBox), scope);
    }
  }

  if (scope === 'live' && player.liveBox) {
    const b = player.liveBox;
    const fgPct = b.fga > 0 ? round1((b.fgm / b.fga) * 100) : 0;
    const threePct = b.tpa > 0 ? round1((b.tpm / b.tpa) * 100) : 0;
    const ftPts = Math.max(0, b.pts - (b.fgm * 2 + b.tpm));
    const tsDenom = 2 * (b.fga + 0.44 * (ftPts / 0.82));
    const tsPct = tsDenom > 0 ? clamp(round1((b.pts / tsDenom) * 100), 35, 85) : 0;
    const gameScore = round1(
      clamp(b.pts * 0.72 + b.reb * 0.6 + b.ast * 0.75 + b.stl * 1.5 + b.blk * 1.3 - b.tov * 0.9, 5, 42)
    );
    return {
      scope,
      hasLiveData: true,
      ppg: b.pts,
      rpg: b.reb,
      apg: b.ast,
      spg: b.stl,
      bpg: b.blk,
      tov: b.tov,
      fgPct,
      threePct,
      tpm: b.tpm,
      tsPct,
      per: gameScore,
      plusMinus: b.plusMinus,
      mpg: b.min,
    };
  }

  const s = player.seasonStats;
  return {
    scope,
    hasLiveData: Boolean(player.liveBox),
    ppg: s.ppg,
    rpg: s.rpg,
    apg: s.apg,
    spg: s.spg,
    bpg: s.bpg,
    tov: s.tov,
    fgPct: s.fgPct,
    threePct: s.threePct,
    tpm: fallbackSeasonTpm,
    tsPct: s.tsPct,
    per: s.per,
    plusMinus: s.plusMinus,
    mpg: s.mpg,
  };
}

export function computeRadarScoresForSummaries(
  summaries: { id: string; stats: ScopedStatSummary }[]
): RadarAxisPoint[] {
  const axes: { key: string; compute: (s: ScopedStatSummary) => number }[] = [
    { key: 'Scoring', compute: (s) => clamp(Math.round((s.ppg / 35) * 100), 15, 100) },
    { key: 'Playmaking', compute: (s) => clamp(Math.round((s.apg / 12) * 100), 12, 100) },
    { key: 'Rebounding', compute: (s) => clamp(Math.round((s.rpg / 14) * 100), 12, 100) },
    { key: 'Defense', compute: (s) => clamp(Math.round(((s.spg * 1.35 + s.bpg * 1.15) / 4.2) * 100), 18, 100) },
    { key: 'Efficiency', compute: (s) => clamp(Math.round(((s.tsPct - 46) / 24) * 100), 18, 100) },
    { key: 'Impact', compute: (s) => clamp(Math.round(((s.per - 10) / 24) * 100), 20, 100) },
  ];

  return axes.map((axis) => {
    const point: RadarAxisPoint = { axis: axis.key };
    for (const item of summaries) {
      point[item.id] = axis.compute(item.stats);
    }
    return point;
  });
}

export function computeRadarScores(players: NBAPlayer[], scope: StatScope): RadarAxisPoint[] {
  const summaries = players.map((p) => ({ id: p.id, stats: getScopedStats(p, scope) }));
  return computeRadarScoresForSummaries(summaries);
}

export function buildSeasonTrajectorySeries(
  players: NBAPlayer[],
  metric: TrendMetricKey
): SeasonTrajectoryPoint[] {
  const seasonSet = new Set<string>();
  for (const player of players) {
    for (const h of player.history) {
      if (h.season) seasonSet.add(h.season);
    }
  }
  const seasons =
    seasonSet.size > 0
      ? Array.from(seasonSet)
          .sort((a, b) => a.localeCompare(b))
          .slice(-6)
      : ['2021-22', '2022-23', '2023-24', '2024-25', '2025-26'];

  return seasons.map((season) => {
    const row: SeasonTrajectoryPoint = { season };
    for (const player of players) {
      const entry = player.history.find((h) => h.season === season);
      if (entry) {
        row[player.id] = entry[metric];
      }
    }
    return row;
  });
}

export function buildHistoricalFormSeries(
  games: GameLogEntry[],
  metric: FormMetricKey,
  baseline: number
): HistoricalFormPoint[] {
  return games.map((g, idx) => {
    const value = g[metric];
    const deltaFromAvg = round1(value - baseline);
    const isAboveAvg = value >= baseline;
    const matchupLabel = `${g.home ? 'vs' : '@'} ${g.opponent}`;
    const venueLabel = g.home ? 'Home' : 'Away';
    return {
      key: `${g.gameId}-${idx}`,
      team: g.team,
      opponent: g.opponent,
      home: g.home,
      venueCode: g.home ? 'H' : 'A',
      venueLabel,
      matchupLabel,
      tooltipTitle: `${matchupLabel} (${venueLabel}) · ${g.result} ${g.score}`,
      date: g.date,
      result: g.result,
      score: g.score,
      value,
      baseline,
      deltaFromAvg,
      isAboveAvg,
      pts: g.pts,
      reb: g.reb,
      ast: g.ast,
      tpm: g.tpm,
      tpa: g.tpa,
    };
  });
}

function formatRestTags(isBackToBack: boolean, daysRest: number | null | undefined): {
  restShortTag: string;
  restLabel: string;
} {
  if (isBackToBack) {
    return { restShortTag: 'B2B', restLabel: 'Back-to-Back (0d rest)' };
  }
  if (typeof daysRest === 'number' && daysRest >= 1) {
    return {
      restShortTag: `${daysRest}D`,
      restLabel: daysRest === 1 ? '1 day rest' : `${daysRest} days rest`,
    };
  }
  return { restShortTag: 'REST', restLabel: 'Rested' };
}

export function buildWorkloadEvaluationSeries(
  games: GameLogEntry[]
): WorkloadEvaluationPoint[] {
  return games.map((g, idx) => {
    const isBackToBack = Boolean(g.isBackToBack);
    const daysRest = g.daysRest ?? (isBackToBack ? 0 : null);
    const { restShortTag, restLabel } = formatRestTags(isBackToBack, daysRest);
    const ptsPer36 = g.min > 0 ? round1((g.pts / g.min) * 36) : 0;
    const impactScore = round1(
      g.pts +
        0.7 * g.reb +
        0.8 * g.ast +
        1.2 * g.stl +
        1.0 * g.blk -
        0.9 * g.tov +
        0.35 * g.plusMinus
    );

    return {
      key: `${g.gameId}-wl-${idx}`,
      opponent: g.opponent,
      home: g.home,
      matchupLabel: `${g.home ? 'vs' : '@'} ${g.opponent}`,
      date: g.date,
      result: g.result,
      score: g.score,
      min: g.min,
      pts: g.pts,
      reb: g.reb,
      ast: g.ast,
      tpm: g.tpm,
      tpa: g.tpa,
      plusMinus: g.plusMinus,
      isBackToBack,
      daysRest,
      restShortTag,
      restLabel,
      ptsPer36,
      impactScore,
    };
  });
}

function summarizeRestBucket(games: GameLogEntry[]): RestSplitMetrics {
  const gp = games.length;
  if (gp === 0) {
    return {
      gp: 0,
      ppg: 0,
      rpg: 0,
      apg: 0,
      tpm: 0,
      mpg: 0,
      avgPlusMinus: 0,
      fgPct: 0,
      ptsPer36: 0,
      avgDaysRest: null,
    };
  }
  let pts = 0;
  let reb = 0;
  let ast = 0;
  let tpm = 0;
  let min = 0;
  let pm = 0;
  let fgm = 0;
  let fga = 0;
  let restSum = 0;
  let restCount = 0;
  for (const g of games) {
    pts += g.pts;
    reb += g.reb;
    ast += g.ast;
    tpm += g.tpm;
    min += g.min;
    pm += g.plusMinus;
    fgm += g.fgm;
    fga += g.fga;
    const restVal = typeof g.daysRest === 'number' ? g.daysRest : g.isBackToBack ? 0 : null;
    if (restVal !== null) {
      restSum += restVal;
      restCount += 1;
    }
  }
  return {
    gp,
    ppg: round1(pts / gp),
    rpg: round1(reb / gp),
    apg: round1(ast / gp),
    tpm: round1(tpm / gp),
    mpg: round1(min / gp),
    avgPlusMinus: round1(pm / gp),
    fgPct: fga > 0 ? round1((fgm / fga) * 100) : 0,
    ptsPer36: min > 0 ? round1((pts / min) * 36) : 0,
    avgDaysRest: restCount > 0 ? round1(restSum / restCount) : null,
  };
}

export function computeBackToBackSplits(games: GameLogEntry[]): BackToBackSplitSummary {
  const b2bList = games.filter((g) => Boolean(g.isBackToBack));
  const restedList = games.filter((g) => !g.isBackToBack);

  const overall = summarizeRestBucket(games);
  const b2b = b2bList.length > 0 ? summarizeRestBucket(b2bList) : null;
  const rested = restedList.length > 0 ? summarizeRestBucket(restedList) : null;

  return {
    totalGames: games.length,
    b2bGames: b2bList.length,
    restedGames: restedList.length,
    overall,
    b2b,
    rested,
    ppgDelta: b2b && rested ? round1(b2b.ppg - rested.ppg) : null,
    rpgDelta: b2b && rested ? round1(b2b.rpg - rested.rpg) : null,
    apgDelta: b2b && rested ? round1(b2b.apg - rested.apg) : null,
    mpgDelta: b2b && rested ? round1(b2b.mpg - rested.mpg) : null,
    plusMinusDelta: b2b && rested ? round1(b2b.avgPlusMinus - rested.avgPlusMinus) : null,
  };
}

const COMPATIBLE_POSITIONS: Record<Position, Position[]> = {
  PG: ['SG', 'SF'],
  SG: ['PG', 'SF'],
  SF: ['PF', 'SG'],
  PF: ['C', 'SF'],
  C: ['PF', 'SF'],
};

function matchupImpactRank(player: NBAPlayer): number {
  return player.seasonStats.ppg + player.seasonStats.mpg * 0.35 + player.seasonStats.apg * 0.5 + player.seasonStats.rpg * 0.3;
}

export function findMatchupFromScoreboard(
  teamCode: string,
  games: LiveGame[]
): NextTeamMatchup | null {
  const liveGame = games.find(
    (g) => g.status === 'live' && (g.awayTeam === teamCode || g.homeTeam === teamCode)
  );
  const scheduledGame =
    liveGame ??
    games.find(
      (g) => g.status === 'scheduled' && (g.awayTeam === teamCode || g.homeTeam === teamCode)
    );
  if (!scheduledGame) return null;

  const isHome = scheduledGame.homeTeam === teamCode;
  const opponent = isHome ? scheduledGame.awayTeam : scheduledGame.homeTeam;
  return {
    team: teamCode,
    opponent,
    home: isHome,
    status: scheduledGame.status === 'live' ? 'live' : 'scheduled',
    eventId: scheduledGame.espnEventId,
    dateLabel: scheduledGame.gameDate ?? 'Today',
    clockOrTime:
      scheduledGame.status === 'live'
        ? `${scheduledGame.quarter} ${scheduledGame.clock}`.trim()
        : scheduledGame.quarter,
    arena: scheduledGame.arena,
    broadcast: scheduledGame.broadcast,
    teamScore:
      scheduledGame.status === 'live'
        ? isHome
          ? scheduledGame.homeScore
          : scheduledGame.awayScore
        : undefined,
    opponentScore:
      scheduledGame.status === 'live'
        ? isHome
          ? scheduledGame.awayScore
          : scheduledGame.homeScore
        : undefined,
    source: 'scoreboard',
  };
}

export function findDefaultMatchupCounterpart(
  primaryPlayer: NBAPlayer,
  opponentTeam: string,
  allPlayers: NBAPlayer[]
): NBAPlayer | null {
  const roster = allPlayers.filter(
    (p) => p.team === opponentTeam && p.id !== primaryPlayer.id
  );
  if (roster.length === 0) return null;

  const sortByImpact = (list: NBAPlayer[]) =>
    [...list].sort((a, b) => matchupImpactRank(b) - matchupImpactRank(a));

  const exactMatch = sortByImpact(
    roster.filter((p) => p.position === primaryPlayer.position)
  );
  if (exactMatch.length > 0) return exactMatch[0];

  for (const fallbackPos of COMPATIBLE_POSITIONS[primaryPlayer.position]) {
    const compat = sortByImpact(roster.filter((p) => p.position === fallbackPos));
    if (compat.length > 0) return compat[0];
  }

  return sortByImpact(roster)[0];
}

export function computeOpponentSplitFromGameLog(
  player: NBAPlayer,
  opponentTeam: string
): OpponentHistoricalSplit {
  const sourceGames =
    player.last20 && player.last20.length > 0 ? player.last20 : player.last10;
  const matching = sourceGames.filter((g) => g.opponent === opponentTeam);

  if (matching.length === 0) {
    return {
      espnId: player.espnId ?? player.id,
      opponent: opponentTeam,
      hasHistory: false,
      gamesPlayed: 0,
      seasonsSpan: 'No prior games logged',
      mpg: 0,
      ppg: 0,
      rpg: 0,
      apg: 0,
      spg: 0,
      bpg: 0,
      tov: 0,
      fgPct: 0,
      threePct: 0,
      tpm: 0,
      ftPct: 0,
      tsPct: 0,
      per: 0,
      bySeason: [],
      recentGames: [],
      source: 'none',
    };
  }

  const count = matching.length;
  const sum = matching.reduce(
    (acc, g) => ({
      pts: acc.pts + g.pts,
      reb: acc.reb + g.reb,
      ast: acc.ast + g.ast,
      stl: acc.stl + g.stl,
      blk: acc.blk + g.blk,
      tov: acc.tov + g.tov,
      fgm: acc.fgm + g.fgm,
      fga: acc.fga + g.fga,
      tpm: acc.tpm + g.tpm,
      tpa: acc.tpa + g.tpa,
      min: acc.min + g.min,
    }),
    { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, min: 0 }
  );

  const ppg = round1(sum.pts / count);
  const rpg = round1(sum.reb / count);
  const apg = round1(sum.ast / count);
  const spg = round1(sum.stl / count);
  const bpg = round1(sum.blk / count);
  const tov = round1(sum.tov / count);
  const mpg = round1(sum.min / count);
  const fgPct = sum.fga > 0 ? round1((sum.fgm / sum.fga) * 100) : player.seasonStats.fgPct;
  const threePct = sum.tpa > 0 ? round1((sum.tpm / sum.tpa) * 100) : player.seasonStats.threePct;
  const tpm = round1(sum.tpm / count);
  const estFta = sum.pts > sum.fgm * 2 + sum.tpm ? (sum.pts - (sum.fgm * 2 + sum.tpm)) / 0.8 : 0;
  const tsDenom = 2 * (sum.fga + 0.44 * estFta);
  const tsPct = tsDenom > 0 ? clamp(round1((sum.pts / tsDenom) * 100), 40, 82) : player.seasonStats.tsPct;
  const per = round1(clamp(ppg * 0.62 + rpg * 0.52 + apg * 0.65 + spg * 1.4 + bpg * 1.2 - tov * 0.75, 8, 38));

  return {
    espnId: player.espnId ?? player.id,
    opponent: opponentTeam,
    hasHistory: true,
    gamesPlayed: count,
    seasonsSpan: `Recent ${count}g vs ${opponentTeam}`,
    mpg,
    ppg,
    rpg,
    apg,
    spg,
    bpg,
    tov,
    fgPct,
    threePct,
    tpm,
    ftPct: player.seasonStats.ftPct,
    tsPct,
    per,
    bySeason: [
      {
        season: player.seasonStats.season,
        gp: count,
        mpg,
        ppg,
        rpg,
        apg,
        spg,
        bpg,
        tov,
        fgPct,
        threePct,
        tpm,
        ftPct: player.seasonStats.ftPct,
        tsPct,
        per,
      },
    ],
    recentGames: matching.slice(-6),
    source: 'gamelog',
  };
}

export function getEffectiveMatchupStats(
  player: NBAPlayer,
  split?: OpponentHistoricalSplit | null
): ScopedStatSummary & { isOpponentHistory: boolean; gamesVsOpponent: number } {
  if (split && split.hasHistory && split.gamesPlayed > 0) {
    const fallbackTpm =
      typeof split.tpm === 'number' && Number.isFinite(split.tpm)
        ? round1(split.tpm)
        : split.recentGames && split.recentGames.length > 0
          ? round1(split.recentGames.reduce((acc, g) => acc + g.tpm, 0) / split.recentGames.length)
          : getPlayerSeasonThreePtAvg(player);
    return {
      scope: 'career',
      hasLiveData: Boolean(player.liveBox),
      ppg: split.ppg,
      rpg: split.rpg,
      apg: split.apg,
      spg: split.spg,
      bpg: split.bpg,
      tov: split.tov,
      fgPct: split.fgPct,
      threePct: split.threePct,
      tpm: fallbackTpm,
      tsPct: split.tsPct,
      per: split.per,
      plusMinus: player.seasonStats.plusMinus,
      mpg: split.mpg,
      isOpponentHistory: true,
      gamesVsOpponent: split.gamesPlayed,
    };
  }
  const fallback = getScopedStats(player, 'season');
  return {
    ...fallback,
    isOpponentHistory: false,
    gamesVsOpponent: 0,
  };
}

export function buildOpponentComparisonTrajectory(
  items: { id: string; split?: OpponentHistoricalSplit | null }[],
  metric: TrendMetricKey
): SeasonTrajectoryPoint[] {
  const seasonSet = new Set<string>();
  for (const item of items) {
    for (const s of item.split?.bySeason ?? []) {
      if (s.season) seasonSet.add(s.season);
    }
  }
  const seasons = Array.from(seasonSet)
    .sort((a, b) => a.localeCompare(b))
    .slice(-5);

  return seasons.map((season) => {
    const row: SeasonTrajectoryPoint = { season };
    for (const item of items) {
      const entry = item.split?.bySeason.find((s) => s.season === season);
      if (entry) {
        row[item.id] = entry[metric];
      }
    }
    return row;
  });
}

export function buildPlayerVsTeamComparisonRows(
  player: NBAPlayer,
  split: OpponentHistoricalSplit | null | undefined,
  baselineScope: 'season' | 'career'
): PlayerVsTeamRow[] {
  const hasSplit = Boolean(split && split.hasHistory && split.gamesPlayed > 0);
  const s = player.seasonStats;
  const c = player.careerStats;

  const specs: {
    key: string;
    label: string;
    unit: string;
    higherBetter: boolean;
    vsTeam: number | null;
    seasonAvg: number;
    careerAvg: number;
  }[] = [
    { key: 'ppg', label: 'Points (PPG)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.ppg : null, seasonAvg: s.ppg, careerAvg: c.ppg },
    { key: 'rpg', label: 'Rebounds (RPG)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.rpg : null, seasonAvg: s.rpg, careerAvg: c.rpg },
    { key: 'apg', label: 'Assists (APG)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.apg : null, seasonAvg: s.apg, careerAvg: c.apg },
    { key: 'spg', label: 'Steals (SPG)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.spg : null, seasonAvg: s.spg, careerAvg: c.spg },
    { key: 'bpg', label: 'Blocks (BPG)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.bpg : null, seasonAvg: s.bpg, careerAvg: c.bpg },
    { key: 'fgPct', label: 'Field Goal %', unit: '%', higherBetter: true, vsTeam: hasSplit ? split!.fgPct : null, seasonAvg: s.fgPct, careerAvg: c.fgPct },
    { key: 'threePct', label: '3-Point %', unit: '%', higherBetter: true, vsTeam: hasSplit ? split!.threePct : null, seasonAvg: s.threePct, careerAvg: c.threePct },
    { key: 'ftPct', label: 'Free Throw %', unit: '%', higherBetter: true, vsTeam: hasSplit ? split!.ftPct : null, seasonAvg: s.ftPct, careerAvg: c.ftPct },
    { key: 'tsPct', label: 'True Shooting %', unit: '%', higherBetter: true, vsTeam: hasSplit ? split!.tsPct : null, seasonAvg: s.tsPct, careerAvg: c.tsPct },
    { key: 'per', label: 'Efficiency (PER)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.per : null, seasonAvg: s.per, careerAvg: c.per },
    { key: 'mpg', label: 'Minutes (MPG)', unit: '', higherBetter: true, vsTeam: hasSplit ? split!.mpg : null, seasonAvg: s.mpg, careerAvg: c.mpg },
    { key: 'tov', label: 'Turnovers', unit: '', higherBetter: false, vsTeam: hasSplit ? split!.tov : null, seasonAvg: s.tov, careerAvg: c.tov },
  ];

  return specs.map((spec) => {
    const baselineAvg = baselineScope === 'career' ? spec.careerAvg : spec.seasonAvg;
    const delta = spec.vsTeam !== null ? round1(spec.vsTeam - baselineAvg) : null;
    const isFavorable =
      delta === null ? null : spec.higherBetter ? delta >= 0 : delta <= 0;
    return {
      ...spec,
      baselineAvg,
      delta,
      isFavorable,
    };
  });
}

export function getRecentGamesAgainstOpponent(
  player: NBAPlayer,
  opponentTeam: string
): GameLogEntry[] {
  const sourceGames =
    player.last20 && player.last20.length > 0 ? player.last20 : player.last10;
  return [...sourceGames].filter((g) => g.opponent === opponentTeam).reverse();
}

export function getLastOpponentGames(
  player: NBAPlayer,
  opponentTeam: string,
  split?: OpponentHistoricalSplit | null,
  maxGames = 6
): GameLogEntry[] {
  if (split?.recentGames && split.recentGames.length > 0) {
    return split.recentGames.slice(-maxGames);
  }
  const sourceGames =
    player.last20 && player.last20.length > 0 ? player.last20 : player.last10;
  return sourceGames.filter((g) => g.opponent === opponentTeam).slice(-maxGames);
}

export function getAvailableDayTeams(games: LiveGame[]): string[] {
  const teams = new Set<string>();
  for (const g of games) {
    if (g.awayTeam) teams.add(g.awayTeam);
    if (g.homeTeam) teams.add(g.homeTeam);
  }
  return Array.from(teams);
}

export function getTodayGameMap(games: LiveGame[]): Record<string, TodayTeamGameContext> {
  const map: Record<string, TodayTeamGameContext> = {};
  for (const g of games) {
    const statusLabel =
      g.status === 'live'
        ? `Live ${g.quarter}${g.clock ? ` ${g.clock}` : ''}`.trim()
        : g.status === 'final'
          ? 'Final'
          : g.quarter || 'Today';

    if (g.awayTeam && !map[g.awayTeam]) {
      map[g.awayTeam] = {
        gameId: g.id,
        opponent: g.homeTeam,
        home: false,
        status: g.status,
        matchupLabel: `@ ${g.homeTeam}`,
        statusLabel,
      };
    }
    if (g.homeTeam && !map[g.homeTeam]) {
      map[g.homeTeam] = {
        gameId: g.id,
        opponent: g.awayTeam,
        home: true,
        status: g.status,
        matchupLabel: `vs ${g.awayTeam}`,
        statusLabel,
      };
    }
  }
  return map;
}

export function filterAndSortPlayers(
  players: NBAPlayer[],
  filters: PlayerFilterOptions
): NBAPlayer[] {
  const q = filters.search.trim().toLowerCase();
  const favSet = new Set(filters.favoritePlayerIds);
  const availSet =
    filters.todaysGamesOnly && filters.availableTeams && filters.availableTeams.length > 0
      ? new Set(filters.availableTeams)
      : null;
  const liveTeamSet =
    filters.liveOnly && filters.liveTeams && filters.liveTeams.length > 0
      ? new Set(filters.liveTeams)
      : null;

  const filtered = players.filter((player) => {
    if (availSet && !availSet.has(player.team)) return false;
    if (filters.team !== 'ALL' && player.team !== filters.team) return false;
    if (filters.position !== 'ALL' && player.position !== filters.position) return false;
    if (filters.conference !== 'ALL' && player.conference !== filters.conference) return false;
    if (filters.liveOnly && !player.liveBox && !(liveTeamSet && liveTeamSet.has(player.team))) {
      return false;
    }
    if (filters.watchlistOnly && !favSet.has(player.id)) return false;
    if (q) {
      const haystack = `${player.name} ${player.team} ${player.position} #${player.jersey}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (filters.sortBy === 'name') {
      const cmp = a.name.localeCompare(b.name);
      return filters.sortDir === 'asc' ? cmp : -cmp;
    }
    const sa = getScopedStats(a, filters.scope);
    const sb = getScopedStats(b, filters.scope);
    const diff = sa[filters.sortBy] - sb[filters.sortBy];
    if (diff === 0) return a.name.localeCompare(b.name);
    return filters.sortDir === 'asc' ? diff : -diff;
  });
}

export function isTripleDouble(box: Pick<LivePlayerBox, 'pts' | 'reb' | 'ast' | 'stl' | 'blk'>): boolean {
  const doubleDigitCats = [box.pts, box.reb, box.ast, box.stl, box.blk].filter((v) => v >= 10).length;
  return doubleDigitCats >= 3;
}

export function detectBoxScoreMilestones(
  prevBox: LivePlayerBox,
  nextBox: LivePlayerBox,
  player: Pick<NBAPlayer, 'id' | 'name' | 'team'>,
  now: Date = new Date()
): MilestoneAlert[] {
  const alerts: MilestoneAlert[] = [];
  const nowLabel = now.toISOString();

  if (!isTripleDouble(prevBox) && isTripleDouble(nextBox)) {
    alerts.push({
      id: `td-${player.id}-${nextBox.pts}-${nextBox.reb}-${nextBox.ast}`,
      playerId: player.id,
      playerName: player.name,
      team: player.team,
      eventType: 'triple_double',
      title: `Triple-Double: ${player.name}`,
      detail: `${nextBox.pts} PTS · ${nextBox.reb} REB · ${nextBox.ast} AST vs ${nextBox.opponent} (${nextBox.quarter} ${nextBox.clock}).`,
      createdAt: nowLabel,
      read: false,
    });
  }

  if (prevBox.pts < 40 && nextBox.pts >= 40) {
    alerts.push({
      id: `pts40-${player.id}-${nextBox.pts}`,
      playerId: player.id,
      playerName: player.name,
      team: player.team,
      eventType: 'forty_point',
      title: `40-Point Performance: ${player.name}`,
      detail: `Erupted for ${nextBox.pts} PTS (${nextBox.fgm}-${nextBox.fga} FG) against ${nextBox.opponent}.`,
      createdAt: nowLabel,
      read: false,
    });
  }

  return alerts;
}

export function shouldTriggerNotification(
  eventType: AlertEventType,
  playerId: string,
  settings: NotificationSettings,
  favoritePlayerIds: string[]
): boolean {
  if (settings.notifyWatchlistOnly && favoritePlayerIds.length > 0 && !favoritePlayerIds.includes(playerId)) {
    return false;
  }
  switch (eventType) {
    case 'close_game':
      return settings.notifyCloseGames;
    case 'overtime':
      return settings.notifyOvertime;
    case 'triple_double':
      return settings.notifyTripleDoubles;
    case 'forty_point':
      return settings.notifyFortyPointGames;
    case 'milestone':
      return settings.notifyCareerMilestones;
    case 'game_final':
      return settings.notifyCloseGames;
    default:
      return false;
  }
}

export function advanceLiveSimulationTick(
  games: LiveGame[],
  players: NBAPlayer[],
  tickIndex: number
): { games: LiveGame[]; players: NBAPlayer[]; newAlerts: MilestoneAlert[] } {
  const newAlerts: MilestoneAlert[] = [];
  // One live game advances per tick, taking turns. Pick it by id from the list of live games: comparing a
  // position in the full list against a position among live games only picks the wrong game whenever a
  // non-live game comes first.
  const liveGameIds = games.filter((g) => g.status === 'live').map((g) => g.id);
  const targetGameId = liveGameIds.length > 0 ? liveGameIds[tickIndex % liveGameIds.length] : null;
  const nextGames = games.map((game) => {
    if (game.status !== 'live' || game.id !== targetGameId) return game;

    const scoringAway = tickIndex % 2 === 0;
    const ptsAdded = tickIndex % 3 === 0 ? 3 : 2;
    const awayScore = scoringAway ? game.awayScore + ptsAdded : game.awayScore;
    const homeScore = !scoringAway ? game.homeScore + ptsAdded : game.homeScore;
    const margin = Math.abs(homeScore - awayScore);
    const isCloseGame = (game.quarter === 'Q4' || game.isOvertime) && margin <= 5;

    // Decrement clock cleanly
    const [minsRaw, secsRaw] = game.clock.split(':').map(Number);
    let totalSecs = (minsRaw || 0) * 60 + (secsRaw || 0);
    totalSecs = Math.max(12, totalSecs - 18);
    const nextClock = `${Math.floor(totalSecs / 60)}:${String(totalSecs % 60).padStart(2, '0')}`;

    const qScores = {
      away: [...game.quarterScores.away],
      home: [...game.quarterScores.home],
    };
    if (scoringAway && qScores.away.length > 0) {
      qScores.away[qScores.away.length - 1] += ptsAdded;
    } else if (!scoringAway && qScores.home.length > 0) {
      qScores.home[qScores.home.length - 1] += ptsAdded;
    }

    return {
      ...game,
      awayScore,
      homeScore,
      clock: nextClock,
      quarterScores: qScores,
      isCloseGame,
    };
  });

  const nextPlayers = players.map((player) => {
    if (!player.liveBox) return player;
    const activeGame = nextGames.find((g) => g.id === player.liveBox?.gameId);
    if (!activeGame || activeGame.status !== 'live') return player;

    const prevGame = games.find((g) => g.id === activeGame.id);
    if (!prevGame) return player;

    const teamScored =
      (player.team === activeGame.awayTeam && activeGame.awayScore > prevGame.awayScore) ||
      (player.team === activeGame.homeTeam && activeGame.homeScore > prevGame.homeScore);

    if (!teamScored) {
      return {
        ...player,
        liveBox: { ...player.liveBox, clock: activeGame.clock },
      };
    }

    const deltaPts =
      player.team === activeGame.awayTeam
        ? activeGame.awayScore - prevGame.awayScore
        : activeGame.homeScore - prevGame.homeScore;

    // Attribute basket to one star on the scoring team deterministically
    const teamLivePlayers = players.filter(
      (p) => p.team === player.team && p.liveBox?.gameId === activeGame.id
    );
    const scorerIdx = tickIndex % Math.max(1, teamLivePlayers.length);
    const isScorer = teamLivePlayers[scorerIdx]?.id === player.id;

    if (!isScorer) {
      return {
        ...player,
        liveBox: {
          ...player.liveBox,
          clock: activeGame.clock,
          ast: player.liveBox.ast + (tickIndex % 2 === 0 ? 1 : 0),
          reb: player.liveBox.reb + (tickIndex % 2 === 1 ? 1 : 0),
        },
      };
    }

    const prevBox = player.liveBox;
    const nextBox: LivePlayerBox = {
      ...prevBox,
      clock: activeGame.clock,
      pts: prevBox.pts + deltaPts,
      fgm: prevBox.fgm + 1,
      fga: prevBox.fga + 1,
      tpm: deltaPts === 3 ? prevBox.tpm + 1 : prevBox.tpm,
      tpa: deltaPts === 3 ? prevBox.tpa + 1 : prevBox.tpa,
      plusMinus: prevBox.plusMinus + deltaPts,
    };

    const detected = detectBoxScoreMilestones(prevBox, nextBox, player);
    newAlerts.push(...detected);

    return { ...player, liveBox: nextBox };
  });

  return { games: nextGames, players: nextPlayers, newAlerts };
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `id-${Date.now()}`;
}

export function sanitizeDisplayName(raw: string): string {
  const trimmed = raw.trim().slice(0, 80);
  return trimmed.length > 0 ? trimmed : 'Basketball Fan';
}

export function sanitizeComparisonName(raw: string): string {
  const trimmed = raw.trim().slice(0, 80);
  return trimmed.length > 0 ? trimmed : 'Custom Comparison';
}

export function sanitizeFavoritePlayerIds(ids: string[]): string[] {
  const unique = Array.from(
    new Set(ids.filter((id) => typeof id === 'string' && id.length >= 1 && id.length <= 64))
  );
  return unique.slice(0, 30);
}
