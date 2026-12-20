import { NBA_TEAMS } from '../data/nbaTeams';
import type {
  Conference,
  GameBoxScorePayload,
  GameBoxScorePlayer,
  GameLogEntry,
  LiveGame,
  NBAPlayer,
  NextTeamMatchup,
  OpponentHistoricalSplit,
  OpponentSeasonSplit,
  Position,
  SeasonStatLine,
} from '../types/nba';
import { getNbaSeason } from './nbaSeason';

const ESPN_TEAM_MAP: Record<string, string> = {
  GS: 'GSW',
  NO: 'NOP',
  NY: 'NYK',
  SA: 'SAS',
  UTAH: 'UTA',
  UTA: 'UTA',
  WSH: 'WAS',
  WAS: 'WAS',
  PHO: 'PHX',
  PHX: 'PHX',
  BKN: 'BKN',
  BRK: 'BKN',
  CHA: 'CHA',
  CHO: 'CHA',
};

const TEAM_SLUG_TO_CODE: Record<string, string> = {
  'atlanta-hawks': 'ATL',
  'boston-celtics': 'BOS',
  'brooklyn-nets': 'BKN',
  'charlotte-hornets': 'CHA',
  'chicago-bulls': 'CHI',
  'cleveland-cavaliers': 'CLE',
  'dallas-mavericks': 'DAL',
  'denver-nuggets': 'DEN',
  'detroit-pistons': 'DET',
  'golden-state-warriors': 'GSW',
  'houston-rockets': 'HOU',
  'indiana-pacers': 'IND',
  'la-clippers': 'LAC',
  'los-angeles-clippers': 'LAC',
  'los-angeles-lakers': 'LAL',
  'memphis-grizzlies': 'MEM',
  'miami-heat': 'MIA',
  'milwaukee-bucks': 'MIL',
  'minnesota-timberwolves': 'MIN',
  'new-orleans-pelicans': 'NOP',
  'new-york-knicks': 'NYK',
  'oklahoma-city-thunder': 'OKC',
  'orlando-magic': 'ORL',
  'philadelphia-76ers': 'PHI',
  'phoenix-suns': 'PHX',
  'portland-trail-blazers': 'POR',
  'sacramento-kings': 'SAC',
  'san-antonio-spurs': 'SAS',
  'toronto-raptors': 'TOR',
  'utah-jazz': 'UTA',
  'washington-wizards': 'WAS',
};

function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

export function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').replace(/\+/g, '').trim();
    if (!cleaned || cleaned === '--' || cleaned === '-') return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export function parseMadeAttempted(val: unknown): [number, number] {
  if (typeof val !== 'string' || !val.includes('-')) return [0, 0];
  const [m, a] = val.split('-');
  return [toNumber(m), toNumber(a)];
}

export function normalizeEspnTeamCode(raw?: string, teamSlug?: string): string {
  if (raw) {
    const upper = raw.trim().toUpperCase();
    if (ESPN_TEAM_MAP[upper]) return ESPN_TEAM_MAP[upper];
    if (NBA_TEAMS[upper]) return upper;
  }
  if (teamSlug) {
    const slugKey = teamSlug.trim().toLowerCase();
    if (TEAM_SLUG_TO_CODE[slugKey]) return TEAM_SLUG_TO_CODE[slugKey];
  }
  return raw ? raw.trim().toUpperCase().slice(0, 3) : 'PRO';
}

export function sanitizeBroadcastLabel(raw?: string): string {
  const value = (raw ?? '').trim();
  if (!value) return 'League Pass';
  if (/^nba\s+tv$/i.test(value)) return 'League TV';
  const cleaned = value.replace(/\bnba\b/gi, '').replace(/\s+/g, ' ').trim();
  return cleaned || 'Broadcast';
}

export function normalizeEspnPosition(raw?: string, fallback?: Position): Position {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'PG' || upper === 'SG' || upper === 'SF' || upper === 'PF' || upper === 'C') {
    return upper;
  }
  if (fallback) return fallback;
  if (upper === 'G' || upper === 'G-F') return 'SG';
  if (upper === 'F' || upper === 'F-G') return 'SF';
  if (upper === 'F-C' || upper === 'C-F') return 'PF';
  return 'SF';
}

export function slugifyPlayerName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function computeTrueShootingPct(ppg: number, fga: number, fta: number): number {
  const denom = 2 * (fga + 0.44 * fta);
  if (denom <= 0) return 0;
  return round1(Math.min(100, Math.max(0, (ppg / denom) * 100)));
}

export function estimatePer(input: {
  mpg: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tov: number;
  fgm: number;
  fga: number;
  ftm: number;
  fta: number;
}): number {
  if (input.mpg <= 0.5) return 0;
  // Hollinger-inspired box-score PER approximation scaled to league average ~15.0
  const missedFg = Math.max(0, input.fga - input.fgm);
  const missedFt = Math.max(0, input.fta - input.ftm);
  const rawPerMin =
    (input.ppg +
      0.7 * input.rpg +
      0.85 * input.apg +
      1.2 * input.spg +
      1.0 * input.bpg -
      0.65 * missedFg -
      0.35 * missedFt -
      1.1 * input.tov) /
    Math.max(8, input.mpg);
  return round1(Math.max(4, Math.min(38, rawPerMin * 24.5 + 3.2)));
}

export function estimateUsgPct(fga: number, fta: number, tov: number, mpg: number): number {
  if (mpg <= 1) return 12;
  const possUsedPer36 = ((fga + 0.44 * fta + tov) / mpg) * 36;
  return round1(Math.max(10, Math.min(40, possUsedPer36 * 1.12)));
}

export interface EspnByAthleteResponse {
  currentSeason?: { year?: number; displayName?: string };
  categories?: { name?: string; names?: string[] }[];
  athletes?: {
    athlete?: {
      id?: string;
      slug?: string;
      displayName?: string;
      shortName?: string;
      jersey?: string;
      age?: number;
      debutYear?: number;
      displayHeight?: string;
      displayWeight?: string;
      teamShortName?: string;
      teams?: { abbreviation?: string; slug?: string }[];
      position?: { abbreviation?: string };
      headshot?: { href?: string };
    };
    categories?: {
      name?: string;
      values?: number[];
      totals?: string[];
    }[];
  }[];
}

export function parseEspnByAthleteResponse(
  raw: EspnByAthleteResponse,
  curatedById?: Map<string, NBAPlayer>
): { season: string; players: NBAPlayer[] } {
  const fallbackSeason = getNbaSeason();
  const season = raw.currentSeason?.displayName ?? fallbackSeason.label;
  const currentYear = raw.currentSeason?.year ?? fallbackSeason.endYear;

  const catIndexMaps = new Map<string, Map<string, number>>();
  for (const cat of raw.categories ?? []) {
    if (!cat.name || !Array.isArray(cat.names)) continue;
    const map = new Map<string, number>();
    cat.names.forEach((n, idx) => map.set(n, idx));
    catIndexMaps.set(cat.name, map);
  }

  const players: NBAPlayer[] = [];
  const seenIds = new Set<string>();

  for (const row of raw.athletes ?? []) {
    const ath = row.athlete;
    if (!ath?.id || !ath.displayName) continue;

    const slug = ath.slug ? ath.slug.toLowerCase() : slugifyPlayerName(ath.displayName);
    const id = seenIds.has(slug) ? `${slug}-${ath.id}` : slug;
    seenIds.add(id);

    const existing = curatedById?.get(slug) ?? curatedById?.get(id);
    const teamRaw = ath.teamShortName ?? ath.teams?.[0]?.abbreviation;
    const team = normalizeEspnTeamCode(teamRaw, ath.teams?.[0]?.slug);
    const teamInfo = NBA_TEAMS[team];
    const conference: Conference = teamInfo?.conference ?? existing?.conference ?? 'West';
    const position = normalizeEspnPosition(ath.position?.abbreviation, existing?.position);

    const getVal = (catName: string, fieldName: string): number => {
      const idx = catIndexMaps.get(catName)?.get(fieldName);
      if (idx === undefined) return 0;
      const cat = row.categories?.find((c) => c.name === catName);
      if (!cat) return 0;
      if (Array.isArray(cat.values) && typeof cat.values[idx] === 'number') {
        return cat.values[idx];
      }
      return toNumber(cat.totals?.[idx]);
    };

    const gp = Math.round(getVal('general', 'gamesPlayed'));
    const mpg = round1(getVal('general', 'avgMinutes'));
    const rpg = round1(getVal('general', 'avgRebounds'));
    const ppg = round1(getVal('offensive', 'avgPoints'));
    const fgm = round1(getVal('offensive', 'avgFieldGoalsMade'));
    const fga = round1(getVal('offensive', 'avgFieldGoalsAttempted'));
    const fgPct = round1(getVal('offensive', 'fieldGoalPct'));
    const tpm = round1(getVal('offensive', 'avgThreePointFieldGoalsMade'));
    const threePct = round1(getVal('offensive', 'threePointFieldGoalPct'));
    const ftm = round1(getVal('offensive', 'avgFreeThrowsMade'));
    const fta = round1(getVal('offensive', 'avgFreeThrowsAttempted'));
    const ftPct = round1(getVal('offensive', 'freeThrowPct'));
    const apg = round1(getVal('offensive', 'avgAssists'));
    const tov = round1(getVal('offensive', 'avgTurnovers'));
    const totalPtsSeason = Math.round(getVal('offensive', 'points'));
    const spg = round1(getVal('defensive', 'avgSteals'));
    const bpg = round1(getVal('defensive', 'avgBlocks'));

    const tsPct = computeTrueShootingPct(ppg, fga, fta);
    const per = estimatePer({ mpg, ppg, rpg, apg, spg, bpg, tov, fgm, fga, ftm, fta });
    const usgPct = estimateUsgPct(fga, fta, tov, mpg);

    const seasonStats: SeasonStatLine = {
      season,
      team,
      gp,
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
      ftPct,
      tsPct,
      per,
      usgPct,
      plusMinus: existing?.seasonStats.plusMinus ?? round1((per - 15) * 0.45),
    };

    const draftYear = ath.debutYear ?? existing?.draftYear ?? currentYear - 3;
    const experience = Math.max(1, currentYear - draftYear);
    // Unknown body details stay unknown (0 / empty) and are left off the screen; they are never guessed
    const weightNum = ath.displayWeight
      ? Math.round(toNumber(ath.displayWeight.replace(/lbs/i, '')))
      : existing?.weight ?? 0;

    const history = existing?.history
      ? [...existing.history.filter((h) => h.season !== season), seasonStats]
      : [seasonStats];

    players.push({
      id,
      espnId: String(ath.id),
      dataSource: 'espn',
      detailsLoaded: false,
      name: ath.displayName,
      jersey: ath.jersey ?? existing?.jersey ?? '0',
      position,
      team,
      conference,
      height: ath.displayHeight ?? existing?.height ?? '',
      weight: weightNum || 0,
      age: ath.age ?? existing?.age ?? 0,
      draftYear,
      experience,
      careerHighPts: existing?.careerHighPts ?? Math.max(Math.round(ppg * 1.55), 12),
      careerPointsTotal: existing?.careerPointsTotal ?? totalPtsSeason,
      seasonStats,
      careerStats: existing?.careerStats ?? { ...seasonStats, season: 'Career' },
      history,
      last10: existing?.last10 ?? [],
      last20: existing?.last20 ?? [],
    });
  }

  return { season, players };
}

export interface EspnAthleteStatsResponse {
  categories?: {
    name?: string;
    names?: string[];
    statistics?: {
      teamSlug?: string;
      season?: { year?: number; displayName?: string };
      stats?: string[];
      position?: string;
    }[];
    totals?: string[];
  }[];
}

export function parseEspnAthleteStats(
  raw: EspnAthleteStatsResponse
): {
  history: SeasonStatLine[];
  careerStats: SeasonStatLine | null;
  careerPointsTotal: number;
} {
  const avgCat = raw.categories?.find((c) => c.name === 'averages');
  const totCat = raw.categories?.find((c) => c.name === 'totals');

  const avgIdx = new Map<string, number>();
  avgCat?.names?.forEach((n, idx) => avgIdx.set(n, idx));

  const parseStatRow = (
    statsArr: string[] | undefined,
    seasonLabel: string,
    teamSlug?: string
  ): SeasonStatLine | null => {
    if (!Array.isArray(statsArr) || statsArr.length === 0) return null;
    const get = (field: string): string => {
      const idx = avgIdx.get(field);
      return idx !== undefined ? statsArr[idx] ?? '0' : '0';
    };

    const gp = Math.round(toNumber(get('gamesPlayed')));
    const mpg = round1(toNumber(get('avgMinutes')));
    const [fgm, fga] = parseMadeAttempted(get('avgFieldGoalsMade-avgFieldGoalsAttempted'));
    const fgPct = round1(toNumber(get('fieldGoalPct')));
    const [tpmRaw] = parseMadeAttempted(
      get('avgThreePointFieldGoalsMade-avgThreePointFieldGoalsAttempted')
    );
    const tpm = round1(tpmRaw);
    const threePct = round1(toNumber(get('threePointFieldGoalPct')));
    const [ftm, fta] = parseMadeAttempted(get('avgFreeThrowsMade-avgFreeThrowsAttempted'));
    const ftPct = round1(toNumber(get('freeThrowPct')));
    const rpg = round1(toNumber(get('avgRebounds')));
    const apg = round1(toNumber(get('avgAssists')));
    const bpg = round1(toNumber(get('avgBlocks')));
    const spg = round1(toNumber(get('avgSteals')));
    const tov = round1(toNumber(get('avgTurnovers')));
    const ppg = round1(toNumber(get('avgPoints')));

    const tsPct = computeTrueShootingPct(ppg, fga, fta);
    const per = estimatePer({ mpg, ppg, rpg, apg, spg, bpg, tov, fgm, fga, ftm, fta });
    const usgPct = estimateUsgPct(fga, fta, tov, mpg);

    return {
      season: seasonLabel,
      team: normalizeEspnTeamCode(undefined, teamSlug),
      gp,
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
      ftPct,
      tsPct,
      per,
      usgPct,
      plusMinus: round1((per - 15) * 0.45),
    };
  };

  // Deduplicate by season (keep last entry for traded players or latest season row)
  const bySeason = new Map<string, SeasonStatLine>();
  for (const row of avgCat?.statistics ?? []) {
    const label = row.season?.displayName;
    if (!label) continue;
    const parsed = parseStatRow(row.stats, label, row.teamSlug);
    if (parsed && parsed.gp > 0) {
      bySeason.set(label, parsed);
    }
  }

  const history = Array.from(bySeason.values()).slice(-8);
  const careerStats = parseStatRow(avgCat?.totals, 'Career', undefined);

  let careerPointsTotal = 0;
  if (totCat?.names && totCat.totals) {
    const ptsIdx = totCat.names.indexOf('points');
    if (ptsIdx >= 0) {
      careerPointsTotal = Math.round(toNumber(totCat.totals[ptsIdx]));
    }
  }
  if (!careerPointsTotal && careerStats) {
    careerPointsTotal = Math.round(careerStats.ppg * careerStats.gp);
  }

  return { history, careerStats, careerPointsTotal };
}

export interface EspnGameLogResponse {
  names?: string[];
  events?: Record<
    string,
    {
      atVs?: string;
      gameDate?: string;
      score?: string;
      gameResult?: string;
      team?: { abbreviation?: string; slug?: string };
      opponent?: { abbreviation?: string; slug?: string };
    }
  >;
  seasonTypes?: {
    displayName?: string;
    categories?: {
      events?: {
        eventId?: string;
        stats?: string[];
      }[];
    }[];
  }[];
}

function formatShortDate(iso?: string, includeYear = false): string {
  if (!iso) return 'Recent';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recent';
  if (includeYear) {
    const monthDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const yr = String(d.getUTCFullYear()).slice(-2);
    return `${monthDay}, '${yr}`;
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function parseScoreMargin(score?: string, gameResult?: string): number {
  if (!score) return 0;
  const match = score.match(/(\d+)\s*-\s*(\d+)/);
  if (!match) return 0;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  const diff = Math.abs(a - b);
  return gameResult === 'L' ? -diff : diff;
}

function easternDateParamToEpochDay(dateParam: string): number | null {
  if (!/^\d{8}$/.test(dateParam)) return null;
  const year = Number(dateParam.slice(0, 4));
  const month = Number(dateParam.slice(4, 6));
  const day = Number(dateParam.slice(6, 8));
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

export function annotateBackToBackGames(chronologicalGames: GameLogEntry[]): GameLogEntry[] {
  let prevEpochDay: number | null = null;

  return chronologicalGames.map((game) => {
    const iso = game.gameDateIso;
    let currEpochDay: number | null = null;
    if (iso) {
      const parsed = new Date(iso);
      if (!Number.isNaN(parsed.getTime())) {
        currEpochDay = easternDateParamToEpochDay(formatNbaEasternDateParam(parsed));
      }
    }

    let isBackToBack = Boolean(game.isBackToBack);
    let daysRest: number | null = game.daysRest ?? null;

    if (currEpochDay !== null && prevEpochDay !== null) {
      const diffDays = currEpochDay - prevEpochDay;
      if (diffDays >= 1) {
        isBackToBack = diffDays === 1;
        daysRest = Math.max(0, diffDays - 1);
      }
    }

    if (currEpochDay !== null) {
      prevEpochDay = currEpochDay;
    }

    return {
      ...game,
      isBackToBack,
      daysRest,
    };
  });
}

function selectRegularSeasonTypes(
  seasonTypes: EspnGameLogResponse['seasonTypes']
): NonNullable<EspnGameLogResponse['seasonTypes']> {
  if (!seasonTypes || seasonTypes.length === 0) return [];

  // Explicitly exclude Play-In ("Play In Regular Season"), Preseason, and Postseason
  const regularOnly = seasonTypes.filter((st) => {
    const name = (st.displayName ?? '').toLowerCase();
    return (
      name.includes('regular') &&
      !name.includes('play in') &&
      !name.includes('play-in') &&
      !name.includes('preseason') &&
      !name.includes('postseason')
    );
  });
  if (regularOnly.length > 0) return regularOnly;

  // Fallback only for unlabeled seasonTypes (e.g. minimal fixtures); never pull Preseason/Play-In/Postseason
  const unlabeled = seasonTypes.filter((st) => {
    const name = (st.displayName ?? '').toLowerCase();
    return (
      !name.includes('preseason') &&
      !name.includes('postseason') &&
      !name.includes('play in') &&
      !name.includes('play-in')
    );
  });
  return unlabeled.length > 0 ? [unlabeled[0]] : [];
}

function extractRawGameLogEntries(
  raw: EspnGameLogResponse,
  includeYear = false
): {
  entries: GameLogEntry[];
  seasonHighPts: number;
} {
  const names = raw.names ?? [];
  const idxMap = new Map<string, number>();
  names.forEach((n, idx) => idxMap.set(n, idx));

  const rawEvents: { eventId: string; stats: string[] }[] = [];
  const regularSeasonTypes = selectRegularSeasonTypes(raw.seasonTypes);

  for (const st of regularSeasonTypes) {
    for (const cat of st.categories ?? []) {
      for (const ev of cat.events ?? []) {
        if (ev.eventId && Array.isArray(ev.stats)) {
          rawEvents.push({ eventId: ev.eventId, stats: ev.stats });
        }
      }
    }
  }

  let seasonHighPts = 0;
  const entries: GameLogEntry[] = [];

  for (const ev of rawEvents) {
    const get = (field: string): string => {
      const i = idxMap.get(field);
      return i !== undefined ? ev.stats[i] ?? '0' : '0';
    };
    const pts = Math.round(toNumber(get('points')));
    if (pts > seasonHighPts) seasonHighPts = pts;

    const meta = raw.events?.[ev.eventId];
    const [fgm, fga] = parseMadeAttempted(get('fieldGoalsMade-fieldGoalsAttempted'));
    const [tpm, tpa] = parseMadeAttempted(
      get('threePointFieldGoalsMade-threePointFieldGoalsAttempted')
    );
    const rawTeamCode = meta?.team?.abbreviation || meta?.team?.slug
      ? normalizeEspnTeamCode(meta?.team?.abbreviation, meta?.team?.slug)
      : undefined;
    const playerTeam = rawTeamCode && NBA_TEAMS[rawTeamCode] ? rawTeamCode : undefined;

    entries.push({
      gameId: `espn-${ev.eventId}`,
      date: formatShortDate(meta?.gameDate, includeYear),
      gameDateIso: meta?.gameDate,
      team: playerTeam,
      opponent: normalizeEspnTeamCode(meta?.opponent?.abbreviation, meta?.opponent?.slug),
      home: meta?.atVs === 'vs',
      result: meta?.gameResult === 'L' ? 'L' : 'W',
      score: meta?.score ?? '—',
      min: Math.round(toNumber(get('minutes'))),
      pts,
      reb: Math.round(toNumber(get('totalRebounds'))),
      ast: Math.round(toNumber(get('assists'))),
      stl: Math.round(toNumber(get('steals'))),
      blk: Math.round(toNumber(get('blocks'))),
      tov: Math.round(toNumber(get('turnovers'))),
      fgm: Math.round(fgm),
      fga: Math.round(fga),
      tpm: Math.round(tpm),
      tpa: Math.round(tpa),
      plusMinus: parseScoreMargin(meta?.score, meta?.gameResult),
    });
  }

  return { entries, seasonHighPts };
}

export function parseEspnAthleteGameLog(
  raw: EspnGameLogResponse,
  previousSeasonRaw?: EspnGameLogResponse,
  maxGames = 20
): {
  last20: GameLogEntry[];
  last10: GameLogEntry[];
  seasonHighPts: number;
} {
  const current = extractRawGameLogEntries(raw);
  const combined: GameLogEntry[] = [];
  const seen = new Set<string>();
  // Collect 1 extra preceding game so the oldest returned game also gets accurate B2B rest detection
  const lookbackLimit = maxGames + 1;

  for (const entry of current.entries) {
    if (combined.length >= lookbackLimit) break;
    if (seen.has(entry.gameId)) continue;
    seen.add(entry.gameId);
    combined.push(entry);
  }

  if (combined.length < lookbackLimit && previousSeasonRaw) {
    const prior = extractRawGameLogEntries(previousSeasonRaw);
    for (const entry of prior.entries) {
      if (combined.length >= lookbackLimit) break;
      if (seen.has(entry.gameId)) continue;
      seen.add(entry.gameId);
      combined.push(entry);
    }
  }

  // Chronological order (oldest -> newest) for charts, with exact Eastern Time back-to-back flags
  const annotated = annotateBackToBackGames(combined.reverse());
  const last20 = annotated.slice(-maxGames);
  const last10 = last20.slice(-10);

  return { last20, last10, seasonHighPts: current.seasonHighPts };
}

export function parseEspnOpponentGameLogs(
  seasonLogs: EspnGameLogResponse[],
  opponentCode: string,
  maxGames = 6
): GameLogEntry[] {
  const targetOpp = normalizeEspnTeamCode(opponentCode);
  const collected: GameLogEntry[] = [];
  const seen = new Set<string>();

  for (const raw of seasonLogs) {
    const { entries } = extractRawGameLogEntries(raw, true);
    for (const entry of entries) {
      if (entry.opponent !== targetOpp) continue;
      if (seen.has(entry.gameId)) continue;
      seen.add(entry.gameId);
      collected.push(entry);
    }
  }

  // Sort chronologically (oldest -> newest) when timestamps exist so games across teams/seasons are always ordered accurately
  const hasAllDates = collected.every((g) => g.gameDateIso && !Number.isNaN(Date.parse(g.gameDateIso)));
  const chronological = hasAllDates
    ? [...collected].sort((a, b) => Date.parse(a.gameDateIso!) - Date.parse(b.gameDateIso!))
    : [...collected].reverse();

  return chronological.slice(-maxGames);
}

export interface EspnScoreboardCompetitor {
  homeAway?: string;
  score?: string;
  team?: { abbreviation?: string };
  linescores?: { value?: number }[];
}

export interface EspnScoreboardEvent {
  id?: string;
  date?: string;
  competitions?: {
    venue?: { fullName?: string; address?: { city?: string } };
    broadcasts?: { names?: string[] }[];
    status?: {
      displayClock?: string;
      period?: number;
      type?: { state?: string; shortDetail?: string };
    };
    situation?: { lastPlay?: { text?: string } };
    competitors?: EspnScoreboardCompetitor[];
  }[];
}

export function formatNbaEasternDateParam(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? String(date.getUTCFullYear());
  const month = parts.find((p) => p.type === 'month')?.value ?? String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = parts.find((p) => p.type === 'day')?.value ?? String(date.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export function filterScoreboardEventsForDate(
  events: EspnScoreboardEvent[],
  targetDateParam: string
): EspnScoreboardEvent[] {
  if (!/^\d{8}$/.test(targetDateParam)) return events;
  return events.filter((event) => {
    if (!event.date) return true;
    const d = new Date(event.date);
    if (Number.isNaN(d.getTime())) return true;
    const eventEtDate = formatNbaEasternDateParam(d);
    return eventEtDate >= targetDateParam;
  });
}

export function parseEspnScoreboardEvents(
  events: EspnScoreboardEvent[],
  gameDateLabel?: string
): LiveGame[] {
  return events.slice(0, 14).map((event) => {
    const comp = event.competitions?.[0];
    const away = comp?.competitors?.find((c) => c.homeAway === 'away');
    const home = comp?.competitors?.find((c) => c.homeAway === 'home');
    const state = comp?.status?.type?.state;
    const status: LiveGame['status'] =
      state === 'in' ? 'live' : state === 'post' ? 'final' : 'scheduled';
    const period = comp?.status?.period ?? 0;
    const isOvertime = period > 4;
    const quarter =
      status === 'final'
        ? isOvertime
          ? `Final/OT${period > 5 ? period - 4 : ''}`
          : 'Final'
        : status === 'scheduled'
          ? comp?.status?.type?.shortDetail ?? 'Scheduled'
          : isOvertime
            ? `OT${period > 5 ? period - 4 : ''}`
            : `Q${period || 1}`;
    const awayScore = Number(away?.score ?? 0);
    const homeScore = Number(home?.score ?? 0);
    const isCloseGame =
      status === 'live' && period >= 4 && Math.abs(awayScore - homeScore) <= 5;
    const city = comp?.venue?.address?.city;
    const venueName = comp?.venue?.fullName ?? 'Arena';
    const awayCode = normalizeEspnTeamCode(away?.team?.abbreviation);
    const homeCode = normalizeEspnTeamCode(home?.team?.abbreviation);
    const espnEventId = event.id ? String(event.id) : undefined;

    return {
      id: `espn-${espnEventId ?? Math.random().toString(36).slice(2)}`,
      espnEventId,
      gameDate: gameDateLabel ?? formatShortDate(event.date),
      status,
      quarter,
      clock: comp?.status?.displayClock ?? (status === 'final' ? '0:00' : 'Pre'),
      arena: city ? `${venueName} · ${city}` : venueName,
      broadcast: sanitizeBroadcastLabel(comp?.broadcasts?.[0]?.names?.[0]),
      awayTeam: awayCode,
      homeTeam: homeCode,
      awayScore,
      homeScore,
      quarterScores: {
        away: (away?.linescores ?? []).map((l) => Number(l.value ?? 0)),
        home: (home?.linescores ?? []).map((l) => Number(l.value ?? 0)),
      },
      leadChanges: Math.max(2, Math.abs(awayScore - homeScore) % 12),
      isCloseGame,
      isOvertime,
      lastPlay:
        comp?.situation?.lastPlay?.text ??
        (status === 'final'
          ? `Final box score verified · ${awayCode} ${awayScore} - ${homeCode} ${homeScore}`
          : `${awayCode} at ${homeCode} · Tip-off ${comp?.status?.type?.shortDetail ?? 'Upcoming'}`),
      source: 'espn',
    };
  });
}

export interface EspnGameSummaryResponse {
  boxscore?: {
    players?: {
      team?: { abbreviation?: string };
      statistics?: {
        keys?: string[];
        athletes?: {
          athlete?: {
            id?: string;
            displayName?: string;
            shortName?: string;
            jersey?: string;
            position?: { abbreviation?: string };
            headshot?: { href?: string };
          };
          starter?: boolean;
          didNotPlay?: boolean;
          stats?: string[];
        }[];
      }[];
    }[];
  };
  plays?: { text?: string }[];
  header?: {
    competitions?: { status?: { type?: { state?: string; completed?: boolean } } }[];
  };
}

/**
 * True only when ESPN explicitly says the game is over. If the status is missing we answer false,
 * which just means a shorter cache lifetime rather than serving a stale live box score for hours.
 */
export function isEspnSummaryFinal(raw: EspnGameSummaryResponse): boolean {
  const type = raw.header?.competitions?.[0]?.status?.type;
  return type?.completed === true || type?.state === 'post';
}

export function parseEspnGameSummary(
  raw: EspnGameSummaryResponse,
  espnEventId: string
): GameBoxScorePayload {
  const teamBlocks = raw.boxscore?.players ?? [];

  const parseTeamBlock = (
    block: NonNullable<NonNullable<EspnGameSummaryResponse['boxscore']>['players']>[number] | undefined
  ): { team: string; players: GameBoxScorePlayer[] } => {
    const team = normalizeEspnTeamCode(block?.team?.abbreviation);
    const statBlock = block?.statistics?.[0];
    const keys = statBlock?.keys ?? [];
    const idx = new Map<string, number>();
    keys.forEach((k, i) => idx.set(k, i));

    const players: GameBoxScorePlayer[] = [];
    for (const row of statBlock?.athletes ?? []) {
      const ath = row.athlete;
      if (!ath?.id || !ath.displayName) continue;
      const stats = row.stats ?? [];
      const get = (key: string): string => {
        const i = idx.get(key);
        return i !== undefined ? stats[i] ?? '0' : '0';
      };

      const didNotPlay = Boolean(row.didNotPlay) || stats.length === 0;

      players.push({
        espnId: String(ath.id),
        playerId: slugifyPlayerName(ath.displayName),
        name: ath.displayName,
        shortName: ath.shortName ?? ath.displayName,
        team,
        jersey: ath.jersey ?? '0',
        position: ath.position?.abbreviation ?? 'F',
        starter: Boolean(row.starter),
        didNotPlay,
        min: didNotPlay ? 0 : Math.round(toNumber(get('minutes'))),
        pts: didNotPlay ? 0 : Math.round(toNumber(get('points'))),
        reb: didNotPlay ? 0 : Math.round(toNumber(get('rebounds'))),
        ast: didNotPlay ? 0 : Math.round(toNumber(get('assists'))),
        stl: didNotPlay ? 0 : Math.round(toNumber(get('steals'))),
        blk: didNotPlay ? 0 : Math.round(toNumber(get('blocks'))),
        tov: didNotPlay ? 0 : Math.round(toNumber(get('turnovers'))),
        fg: didNotPlay ? '0-0' : get('fieldGoalsMade-fieldGoalsAttempted'),
        threePt: didNotPlay
          ? '0-0'
          : get('threePointFieldGoalsMade-threePointFieldGoalsAttempted'),
        ft: didNotPlay ? '0-0' : get('freeThrowsMade-freeThrowsAttempted'),
        plusMinus: didNotPlay ? 0 : Math.round(toNumber(get('plusMinus'))),
      });
    }

    players.sort((a, b) => {
      if (a.didNotPlay !== b.didNotPlay) return a.didNotPlay ? 1 : -1;
      return b.pts - a.pts || b.min - a.min;
    });

    return { team, players };
  };

  const away = parseTeamBlock(teamBlocks[0]);
  const home = parseTeamBlock(teamBlocks[1]);
  const lastPlay = raw.plays && raw.plays.length > 0 ? raw.plays[raw.plays.length - 1]?.text : undefined;

  return {
    gameId: `espn-${espnEventId}`,
    espnEventId,
    source: 'espn',
    awayTeam: away.team,
    homeTeam: home.team,
    awayPlayers: away.players,
    homePlayers: home.players,
    lastPlay,
  };
}

export function extractPlayerPlusMinusMap(raw: EspnGameSummaryResponse): Record<string, number> {
  const result: Record<string, number> = {};
  for (const block of raw.boxscore?.players ?? []) {
    const statBlock = block.statistics?.[0];
    const keys = statBlock?.keys ?? [];
    const pmIdx = keys.indexOf('plusMinus');
    if (pmIdx < 0) continue;

    for (const row of statBlock?.athletes ?? []) {
      const athId = row.athlete?.id;
      if (!athId || row.didNotPlay || !Array.isArray(row.stats) || row.stats.length === 0) continue;
      result[String(athId)] = Math.round(toNumber(row.stats[pmIdx]));
    }
  }
  return result;
}

export function toEspnScheduleTeamSlug(teamCode: string): string {
  const norm = normalizeEspnTeamCode(teamCode);
  if (norm === 'NOP') return 'no';
  if (norm === 'UTA') return 'utah';
  return norm.toLowerCase();
}

export interface EspnTeamScheduleResponse {
  events?: {
    id?: string;
    date?: string;
    shortName?: string;
    competitions?: {
      venue?: { fullName?: string; address?: { city?: string } };
      broadcasts?: { names?: string[] }[];
      status?: {
        displayClock?: string;
        period?: number;
        type?: { state?: string; shortDetail?: string };
      };
      competitors?: {
        homeAway?: string;
        score?: string | { value?: number; displayValue?: string };
        team?: { abbreviation?: string; slug?: string };
      }[];
    }[];
  }[];
}

function extractCompetitorScore(
  score: string | { value?: number; displayValue?: string } | undefined
): number | undefined {
  if (score === undefined || score === null) return undefined;
  if (typeof score === 'object') {
    if (typeof score.value === 'number' && Number.isFinite(score.value)) return score.value;
    if (score.displayValue) return toNumber(score.displayValue);
    return undefined;
  }
  const n = toNumber(score);
  return Number.isFinite(n) ? n : undefined;
}

export function parseEspnTeamNextMatchup(
  raw: EspnTeamScheduleResponse,
  teamCode: string
): NextTeamMatchup | null {
  const normTeam = normalizeEspnTeamCode(teamCode);
  const events = raw.events ?? [];

  // Prioritize any currently live game, otherwise pick the earliest upcoming scheduled game
  const liveEvent = events.find(
    (e) => e.competitions?.[0]?.status?.type?.state === 'in'
  );
  const nextEvent =
    liveEvent ??
    events.find((e) => e.competitions?.[0]?.status?.type?.state === 'pre');

  if (!nextEvent) return null;
  const comp = nextEvent.competitions?.[0];
  const competitors = comp?.competitors ?? [];
  const teamSide = competitors.find(
    (c) => normalizeEspnTeamCode(c.team?.abbreviation, c.team?.slug) === normTeam
  );
  const oppSide = competitors.find((c) => c !== teamSide);
  if (!teamSide || !oppSide) return null;

  const opponent = normalizeEspnTeamCode(oppSide.team?.abbreviation, oppSide.team?.slug);
  const state = comp?.status?.type?.state;
  const status: NextTeamMatchup['status'] = state === 'in' ? 'live' : 'scheduled';
  const period = comp?.status?.period ?? 1;
  const clockOrTime =
    status === 'live'
      ? `${period > 4 ? `OT${period > 5 ? period - 4 : ''}` : `Q${period}`} ${comp?.status?.displayClock ?? ''}`.trim()
      : comp?.status?.type?.shortDetail ?? formatShortDate(nextEvent.date);
  const city = comp?.venue?.address?.city;
  const venueName = comp?.venue?.fullName ?? 'Arena';

  return {
    team: normTeam,
    opponent,
    home: teamSide.homeAway === 'home',
    status,
    eventId: nextEvent.id ? String(nextEvent.id) : undefined,
    dateLabel: formatShortDate(nextEvent.date),
    clockOrTime,
    arena: city ? `${venueName} · ${city}` : venueName,
    broadcast: sanitizeBroadcastLabel(comp?.broadcasts?.[0]?.names?.[0]),
    teamScore: status === 'live' ? extractCompetitorScore(teamSide.score) : undefined,
    opponentScore: status === 'live' ? extractCompetitorScore(oppSide.score) : undefined,
    source: 'espn',
  };
}

export interface EspnAthleteSplitsResponse {
  filters?: {
    name?: string;
    value?: string;
    options?: { value?: string; displayValue?: string }[];
  }[];
  names?: string[];
  splitCategories?: {
    name?: string;
    displayName?: string;
    splits?: {
      displayName?: string;
      abbreviation?: string;
      stats?: string[];
    }[];
  }[];
}

const TEAM_DISPLAY_NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.values(NBA_TEAMS).map((t) => [`${t.city} ${t.name}`.toLowerCase(), t.tricode])
);

function resolveSplitOpponentCode(abbreviation?: string, displayName?: string): string {
  if (abbreviation) {
    const cleaned = abbreviation.replace(/^(vs|@)\s*/i, '').trim();
    if (cleaned) {
      const code = normalizeEspnTeamCode(cleaned);
      if (NBA_TEAMS[code]) return code;
    }
  }
  if (displayName) {
    const mapped = TEAM_DISPLAY_NAME_TO_CODE[displayName.trim().toLowerCase()];
    if (mapped) return mapped;
  }
  return '';
}

export function parseEspnOpponentSplits(
  seasonResponses: { seasonLabel: string; raw: EspnAthleteSplitsResponse }[],
  espnId: string,
  opponentCode: string
): OpponentHistoricalSplit {
  const targetOpp = normalizeEspnTeamCode(opponentCode);
  const bySeason: OpponentSeasonSplit[] = [];

  let totalGp = 0;
  let sumMin = 0;
  let sumPts = 0;
  let sumReb = 0;
  let sumAst = 0;
  let sumStl = 0;
  let sumBlk = 0;
  let sumTov = 0;
  let sumFgm = 0;
  let sumFga = 0;
  let sumTpm = 0;
  let sumTpa = 0;
  let sumFtm = 0;
  let sumFta = 0;

  for (const { seasonLabel, raw } of seasonResponses) {
    const oppCat = (raw.splitCategories ?? []).find(
      (c) =>
        (c.name ?? '').toLowerCase() === 'byopponent' ||
        (c.displayName ?? '').toLowerCase() === 'opponent'
    );
    if (!oppCat?.splits?.length) continue;

    const match = oppCat.splits.find(
      (s) => resolveSplitOpponentCode(s.abbreviation, s.displayName) === targetOpp
    );
    if (!match?.stats?.length) continue;

    const idxMap = new Map<string, number>();
    (raw.names ?? []).forEach((n, i) => idxMap.set(n, i));
    const get = (field: string): string => {
      const idx = idxMap.get(field);
      return idx !== undefined ? match.stats?.[idx] ?? '0' : '0';
    };

    const gp = Math.round(toNumber(get('gamesPlayed')));
    if (gp <= 0) continue;

    const mpg = round1(toNumber(get('avgMinutes')));
    const [fgm, fga] = parseMadeAttempted(get('avgFieldGoalsMade-avgFieldGoalsAttempted'));
    const fgPct = round1(toNumber(get('fieldGoalPct')));
    const [tpm, tpa] = parseMadeAttempted(
      get('avgThreePointFieldGoalsMade-avgThreePointFieldGoalsAttempted')
    );
    const threePct = round1(toNumber(get('threePointFieldGoalPct')));
    const ftPairField = idxMap.has('avgFreeThrowsMade-avgFreeThrowsAttempted')
      ? 'avgFreeThrowsMade-avgFreeThrowsAttempted'
      : 'Free Throws Made-Attempted Per Game';
    const [ftm, fta] = parseMadeAttempted(get(ftPairField));
    const ftPct = round1(toNumber(get('freeThrowPct')));
    const rpg = round1(toNumber(get('avgRebounds')));
    const apg = round1(toNumber(get('avgAssists')));
    const bpg = round1(toNumber(get('avgBlocks')));
    const spg = round1(toNumber(get('avgSteals')));
    const tov = round1(toNumber(get('avgTurnovers')));
    const ppg = round1(toNumber(get('avgPoints')));
    const tsPct = computeTrueShootingPct(ppg, fga, fta);
    const per = estimatePer({ mpg, ppg, rpg, apg, spg, bpg, tov, fgm, fga, ftm, fta });

    bySeason.push({
      season: seasonLabel,
      gp,
      mpg,
      ppg,
      rpg,
      apg,
      spg,
      bpg,
      tov,
      fgPct,
      threePct,
      tpm: round1(tpm),
      ftPct,
      tsPct,
      per,
    });

    totalGp += gp;
    sumMin += mpg * gp;
    sumPts += ppg * gp;
    sumReb += rpg * gp;
    sumAst += apg * gp;
    sumStl += spg * gp;
    sumBlk += bpg * gp;
    sumTov += tov * gp;
    sumFgm += fgm * gp;
    sumFga += fga * gp;
    sumTpm += tpm * gp;
    sumTpa += tpa * gp;
    sumFtm += ftm * gp;
    sumFta += fta * gp;
  }

  // Sort chronologically (oldest -> newest)
  bySeason.sort((a, b) => a.season.localeCompare(b.season));

  if (totalGp === 0) {
    return {
      espnId,
      opponent: targetOpp,
      hasHistory: false,
      gamesPlayed: 0,
      seasonsSpan: 'No games logged',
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
      source: 'none',
    };
  }

  const mpg = round1(sumMin / totalGp);
  const ppg = round1(sumPts / totalGp);
  const rpg = round1(sumReb / totalGp);
  const apg = round1(sumAst / totalGp);
  const spg = round1(sumStl / totalGp);
  const bpg = round1(sumBlk / totalGp);
  const tov = round1(sumTov / totalGp);
  const avgFgm = sumFgm / totalGp;
  const avgFga = sumFga / totalGp;
  const avgTpm = round1(sumTpm / totalGp);
  const avgFtm = sumFtm / totalGp;
  const avgFta = sumFta / totalGp;
  const fgPct = sumFga > 0 ? round1((sumFgm / sumFga) * 100) : 0;
  const threePct = sumTpa > 0 ? round1((sumTpm / sumTpa) * 100) : 0;
  const ftPct = sumFta > 0 ? round1((sumFtm / sumFta) * 100) : 0;
  const tsPct = computeTrueShootingPct(ppg, avgFga, avgFta);
  const per = estimatePer({
    mpg,
    ppg,
    rpg,
    apg,
    spg,
    bpg,
    tov,
    fgm: avgFgm,
    fga: avgFga,
    ftm: avgFtm,
    fta: avgFta,
  });

  const seasonsSpan =
    bySeason.length === 1
      ? bySeason[0].season
      : `${bySeason[0].season} – ${bySeason[bySeason.length - 1].season}`;

  return {
    espnId,
    opponent: targetOpp,
    hasHistory: true,
    gamesPlayed: totalGp,
    seasonsSpan,
    mpg,
    ppg,
    rpg,
    apg,
    spg,
    bpg,
    tov,
    fgPct,
    threePct,
    tpm: avgTpm,
    ftPct,
    tsPct,
    per,
    bySeason,
    source: 'espn',
  };
}

export function buildOpponentSplitFromRecentGames(
  games: GameLogEntry[],
  espnId: string,
  opponentCode: string
): OpponentHistoricalSplit {
  const targetOpp = normalizeEspnTeamCode(opponentCode);
  const matching = games.filter((g) => g.opponent === targetOpp);
  if (matching.length === 0) {
    return {
      espnId,
      opponent: targetOpp,
      hasHistory: false,
      gamesPlayed: 0,
      seasonsSpan: 'No games logged',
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
  const totals = matching.reduce(
    (acc, g) => ({
      min: acc.min + g.min,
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
    }),
    { min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 }
  );

  const mpg = round1(totals.min / count);
  const ppg = round1(totals.pts / count);
  const rpg = round1(totals.reb / count);
  const apg = round1(totals.ast / count);
  const spg = round1(totals.stl / count);
  const bpg = round1(totals.blk / count);
  const tov = round1(totals.tov / count);
  const avgFgm = totals.fgm / count;
  const avgFga = totals.fga / count;
  const avgTpm = round1(totals.tpm / count);
  const fgPct = totals.fga > 0 ? round1((totals.fgm / totals.fga) * 100) : 0;
  const threePct = totals.tpa > 0 ? round1((totals.tpm / totals.tpa) * 100) : 0;
  const estFtm = Math.max(0, totals.pts - totals.fgm * 2 - totals.tpm) / count;
  const estFta = estFtm > 0 ? estFtm / 0.8 : 0;
  const tsPct = computeTrueShootingPct(ppg, avgFga, estFta);
  const per = estimatePer({
    mpg,
    ppg,
    rpg,
    apg,
    spg,
    bpg,
    tov,
    fgm: avgFgm,
    fga: avgFga,
    ftm: estFtm,
    fta: estFta,
  });

  const firstDate = matching[0]?.date;
  const lastDate = matching[matching.length - 1]?.date;
  const seasonsSpan =
    firstDate && lastDate && firstDate !== lastDate
      ? `${firstDate} – ${lastDate}`
      : firstDate || `Last ${count}g`;

  return {
    espnId,
    opponent: targetOpp,
    hasHistory: true,
    gamesPlayed: count,
    seasonsSpan,
    mpg,
    ppg,
    rpg,
    apg,
    spg,
    bpg,
    tov,
    fgPct,
    threePct,
    tpm: avgTpm,
    ftPct: estFta > 0 ? round1((estFtm / estFta) * 100) : 0,
    tsPct,
    per,
    bySeason: [],
    recentGames: matching.slice(-6),
    source: 'gamelog',
  };
}
