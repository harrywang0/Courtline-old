import type {
  GameLogEntry,
  LiveGame,
  LivePlayerBox,
  MilestoneAlert,
  NBAPlayer,
  Position,
  SeasonStatLine,
} from '../types/nba';
import { NBA_TEAMS } from './nbaTeams';

interface PlayerSeed {
  id: string;
  name: string;
  jersey: string;
  position: Position;
  team: string;
  height: string;
  weight: number;
  age: number;
  draftYear: number;
  careerHighPts: number;
  careerPointsTotal: number;
  current: Omit<SeasonStatLine, 'season' | 'team'>;
  career: Omit<SeasonStatLine, 'season' | 'team'>;
  trendSlope: { ppg: number; rpg: number; apg: number; tsPct: number };
  liveBox?: LivePlayerBox;
}

const SEASONS = ['2021-22', '2022-23', '2023-24', '2024-25', '2025-26'] as const;

/** Season the bundled player snapshot describes. Shown whenever live ESPN data is unavailable. */
export const FALLBACK_SEASON_LABEL: string = SEASONS[SEASONS.length - 1];
const OPPONENTS = ['BOS', 'DEN', 'OKC', 'LAL', 'MIL', 'NYK', 'DAL', 'MIN', 'CLE', 'GSW', 'PHX', 'MIA', 'PHI', 'SAC', 'ORL', 'IND', 'HOU', 'MEM', 'SAS', 'LAC'];
const GAME_SCHEDULE: { label: string; iso: string; isBackToBack: boolean; daysRest: number | null }[] = [
  { label: 'Oct 24', iso: '2026-10-25T00:00:00Z', isBackToBack: false, daysRest: null },
  { label: 'Oct 26', iso: '2026-10-27T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Oct 29', iso: '2026-10-30T00:00:00Z', isBackToBack: false, daysRest: 2 },
  { label: 'Oct 31', iso: '2026-11-01T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 02', iso: '2026-11-03T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 04', iso: '2026-11-05T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 05', iso: '2026-11-06T00:00:00Z', isBackToBack: true, daysRest: 0 },
  { label: 'Nov 08', iso: '2026-11-09T00:00:00Z', isBackToBack: false, daysRest: 2 },
  { label: 'Nov 10', iso: '2026-11-11T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 13', iso: '2026-11-14T00:00:00Z', isBackToBack: false, daysRest: 2 },
  { label: 'Nov 16', iso: '2026-11-17T00:00:00Z', isBackToBack: false, daysRest: 2 },
  { label: 'Nov 18', iso: '2026-11-19T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 19', iso: '2026-11-20T00:00:00Z', isBackToBack: true, daysRest: 0 },
  { label: 'Nov 22', iso: '2026-11-23T00:00:00Z', isBackToBack: false, daysRest: 2 },
  { label: 'Nov 24', iso: '2026-11-25T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 26', iso: '2026-11-27T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Nov 29', iso: '2026-11-30T00:00:00Z', isBackToBack: false, daysRest: 2 },
  { label: 'Dec 01', iso: '2026-12-02T00:00:00Z', isBackToBack: false, daysRest: 1 },
  { label: 'Dec 02', iso: '2026-12-03T00:00:00Z', isBackToBack: true, daysRest: 0 },
  { label: 'Dec 06', iso: '2026-12-07T00:00:00Z', isBackToBack: false, daysRest: 3 },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function buildHistory(seed: PlayerSeed): SeasonStatLine[] {
  const rand = seededRand(hashString(seed.id + '-hist'));
  const rookieYear = seed.draftYear;
  const activeSeasons = SEASONS.filter((s) => {
    const startYear = Number(s.slice(0, 4));
    return startYear >= rookieYear;
  });
  const total = activeSeasons.length;

  return activeSeasons.map((season, idx) => {
    const stepsBack = total - 1 - idx;
    if (stepsBack === 0) {
      return {
        season,
        team: seed.team,
        ...seed.current,
      };
    }
    const jitter = () => (rand() - 0.5) * 1.4;
    const ppg = Math.max(6.2, round1(seed.current.ppg - stepsBack * seed.trendSlope.ppg + jitter()));
    const rpg = Math.max(1.8, round1(seed.current.rpg - stepsBack * seed.trendSlope.rpg + jitter() * 0.5));
    const apg = Math.max(0.8, round1(seed.current.apg - stepsBack * seed.trendSlope.apg + jitter() * 0.5));
    const spg = Math.max(0.3, round1(seed.current.spg + (rand() - 0.5) * 0.35));
    const bpg = Math.max(0.1, round1(seed.current.bpg + (rand() - 0.5) * 0.35));
    const fgPct = Math.min(68, Math.max(39, round1(seed.current.fgPct - stepsBack * 0.4 + (rand() - 0.5) * 2.2)));
    const threePct = Math.min(46, Math.max(24, round1(seed.current.threePct - stepsBack * 0.3 + (rand() - 0.5) * 2.8)));
    const ftPct = Math.min(94, Math.max(58, round1(seed.current.ftPct + (rand() - 0.5) * 2.4)));
    const tsPct = Math.min(70, Math.max(50, round1(seed.current.tsPct - stepsBack * seed.trendSlope.tsPct + (rand() - 0.5) * 1.8)));
    const per = Math.max(12.5, round1(seed.current.per - stepsBack * 0.7 + (rand() - 0.5) * 1.4));
    const gp = Math.min(82, Math.max(48, Math.round(64 + rand() * 16)));
    const mpg = Math.min(39.5, Math.max(24.0, round1(seed.current.mpg - stepsBack * 0.6 + (rand() - 0.5) * 1.5)));
    return {
      season,
      team: seed.team,
      gp,
      mpg,
      ppg,
      rpg,
      apg,
      spg,
      bpg,
      tov: Math.max(1.0, round1(seed.current.tov + (rand() - 0.5) * 0.5)),
      fgPct,
      threePct,
      ftPct,
      tsPct,
      per,
      usgPct: Math.min(38, Math.max(16, round1(seed.current.usgPct - stepsBack * 0.4 + (rand() - 0.5) * 1.6))),
      plusMinus: round1(seed.current.plusMinus + (rand() - 0.5) * 3.4),
    };
  });
}

function buildLast20(seed: PlayerSeed): GameLogEntry[] {
  const rand = seededRand(hashString(seed.id + '-last20'));
  return GAME_SCHEDULE.map((sched, idx) => {
    let opp = OPPONENTS[(hashString(seed.id) + idx * 3) % OPPONENTS.length];
    if (opp === seed.team) {
      opp = OPPONENTS[(hashString(seed.id) + idx * 3 + 1) % OPPONENTS.length];
    }
    const home = (idx + hashString(seed.id)) % 2 === 0;
    const swing = (rand() - 0.46) * 2;
    const pts = Math.max(6, Math.round(seed.current.ppg + swing * Math.max(4.5, seed.current.ppg * 0.24)));
    const reb = Math.max(1, Math.round(seed.current.rpg + (rand() - 0.48) * Math.max(3, seed.current.rpg * 0.4)));
    const ast = Math.max(0, Math.round(seed.current.apg + (rand() - 0.48) * Math.max(2.5, seed.current.apg * 0.42)));
    const stl = Math.max(0, Math.round(seed.current.spg + (rand() - 0.5) * 1.8));
    const blk = Math.max(0, Math.round(seed.current.bpg + (rand() - 0.5) * 1.6));
    const tov = Math.max(0, Math.round(seed.current.tov + (rand() - 0.5) * 2.2));
    const fga = Math.max(7, Math.round(pts / (seed.current.fgPct / 50) + (rand() - 0.5) * 4));
    const fgm = Math.min(fga, Math.max(2, Math.round(fga * (seed.current.fgPct / 100) + (rand() - 0.5) * 2.5)));
    const tpa = seed.current.threePct > 30 ? Math.max(1, Math.round(fga * 0.38)) : Math.max(0, Math.round(fga * 0.14));
    const tpm = Math.min(tpa, Math.min(fgm, Math.max(0, Math.round(tpa * (seed.current.threePct / 100) + (rand() - 0.45) * 1.6))));
    const win = rand() < (NBA_TEAMS[seed.team]?.wins ?? 12) / 24;
    const teamPts = Math.round(108 + rand() * 19);
    const margin = Math.max(1, Math.round(2 + rand() * 14));
    const oppPts = win ? teamPts - margin : teamPts + margin;
    const plusMinus = win ? Math.round(margin * 0.65 + (rand() - 0.35) * 10) : Math.round(-margin * 0.65 + (rand() - 0.65) * 10);

    return {
      gameId: `${seed.id}-g${idx + 1}`,
      date: sched.label,
      gameDateIso: sched.iso,
      isBackToBack: sched.isBackToBack,
      daysRest: sched.daysRest,
      opponent: opp,
      home,
      result: win ? 'W' : 'L',
      score: `${teamPts}-${oppPts}`,
      min: Math.min(44, Math.max(22, Math.round(seed.current.mpg + (rand() - 0.5) * 6))),
      pts,
      reb,
      ast,
      stl,
      blk,
      tov,
      fgm,
      fga,
      tpm,
      tpa,
      plusMinus,
    };
  });
}

const PLAYER_SEEDS: PlayerSeed[] = [
  {
    id: 'nikola-jokic', name: 'Nikola Jokic', jersey: '15', position: 'C', team: 'DEN', height: '6-11', weight: 284, age: 31, draftYear: 2015, careerHighPts: 56, careerPointsTotal: 15842,
    current: { gp: 22, mpg: 36.4, ppg: 30.2, rpg: 13.1, apg: 10.4, spg: 1.6, bpg: 0.9, tov: 3.1, fgPct: 57.4, threePct: 43.2, ftPct: 82.8, tsPct: 66.2, per: 32.8, usgPct: 30.8, plusMinus: 11.4 },
    career: { gp: 718, mpg: 31.6, ppg: 21.8, rpg: 10.9, apg: 7.2, spg: 1.3, bpg: 0.7, tov: 2.9, fgPct: 55.9, threePct: 36.1, ftPct: 82.6, tsPct: 64.1, per: 28.4, usgPct: 27.6, plusMinus: 7.9 },
    trendSlope: { ppg: 1.3, rpg: 0.3, apg: 0.7, tsPct: 0.6 },
    liveBox: { gameId: 'den-okc-live', opponent: 'OKC', quarter: 'Q4', clock: '2:48', min: 34, pts: 33, reb: 14, ast: 11, stl: 2, blk: 1, tov: 2, fgm: 13, fga: 20, tpm: 3, tpa: 5, plusMinus: 6, isPlaying: true },
  },
  {
    id: 'shai-gilgeous-alexander', name: 'Shai Gilgeous-Alexander', jersey: '2', position: 'PG', team: 'OKC', height: '6-6', weight: 195, age: 28, draftYear: 2018, careerHighPts: 54, careerPointsTotal: 11620,
    current: { gp: 24, mpg: 34.5, ppg: 31.4, rpg: 5.5, apg: 6.4, spg: 2.1, bpg: 1.1, tov: 2.4, fgPct: 53.2, threePct: 36.8, ftPct: 89.4, tsPct: 64.5, per: 31.1, usgPct: 33.4, plusMinus: 12.1 },
    career: { gp: 446, mpg: 33.2, ppg: 24.4, rpg: 4.9, apg: 5.2, spg: 1.5, bpg: 0.8, tov: 2.4, fgPct: 50.4, threePct: 35.4, ftPct: 86.1, tsPct: 61.3, per: 24.8, usgPct: 29.5, plusMinus: 5.6 },
    trendSlope: { ppg: 1.8, rpg: 0.2, apg: 0.4, tsPct: 1.0 },
    liveBox: { gameId: 'den-okc-live', opponent: 'DEN', quarter: 'Q4', clock: '2:48', min: 35, pts: 37, reb: 6, ast: 7, stl: 3, blk: 1, tov: 1, fgm: 14, fga: 24, tpm: 2, tpa: 5, plusMinus: 3, isPlaying: true },
  },
  {
    id: 'giannis-antetokounmpo', name: 'Giannis Antetokounmpo', jersey: '34', position: 'PF', team: 'MIL', height: '6-11', weight: 243, age: 32, draftYear: 2013, careerHighPts: 64, careerPointsTotal: 20488,
    current: { gp: 23, mpg: 35.1, ppg: 31.8, rpg: 12.2, apg: 6.1, spg: 0.9, bpg: 1.5, tov: 3.3, fgPct: 60.8, threePct: 26.5, ftPct: 65.4, tsPct: 64.9, per: 31.6, usgPct: 34.8, plusMinus: 7.4 },
    career: { gp: 834, mpg: 32.8, ppg: 23.9, rpg: 9.9, apg: 4.9, spg: 1.1, bpg: 1.3, tov: 3.0, fgPct: 55.1, threePct: 28.4, ftPct: 69.8, tsPct: 61.4, per: 26.1, usgPct: 30.8, plusMinus: 6.2 },
    trendSlope: { ppg: 0.6, rpg: 0.2, apg: 0.2, tsPct: 0.4 },
    liveBox: { gameId: 'dal-mil-live', opponent: 'DAL', quarter: 'Q4', clock: '5:12', min: 32, pts: 38, reb: 13, ast: 6, stl: 1, blk: 2, tov: 3, fgm: 15, fga: 22, tpm: 0, tpa: 1, plusMinus: 8, isPlaying: true },
  },
  {
    id: 'luka-doncic', name: 'Luka Doncic', jersey: '77', position: 'PG', team: 'DAL', height: '6-7', weight: 230, age: 27, draftYear: 2018, careerHighPts: 73, careerPointsTotal: 12890,
    current: { gp: 22, mpg: 36.8, ppg: 30.8, rpg: 8.8, apg: 9.3, spg: 1.7, bpg: 0.5, tov: 3.7, fgPct: 48.6, threePct: 37.9, ftPct: 79.4, tsPct: 61.4, per: 29.2, usgPct: 35.2, plusMinus: 6.8 },
    career: { gp: 444, mpg: 34.9, ppg: 28.8, rpg: 8.7, apg: 8.4, spg: 1.2, bpg: 0.5, tov: 4.0, fgPct: 47.2, threePct: 35.1, ftPct: 75.3, tsPct: 59.4, per: 26.4, usgPct: 35.6, plusMinus: 4.5 },
    trendSlope: { ppg: 0.8, rpg: 0.1, apg: 0.3, tsPct: 0.7 },
    liveBox: { gameId: 'dal-mil-live', opponent: 'MIL', quarter: 'Q4', clock: '5:12', min: 34, pts: 34, reb: 9, ast: 10, stl: 2, blk: 0, tov: 4, fgm: 12, fga: 24, tpm: 5, tpa: 11, plusMinus: -4, isPlaying: true },
  },
  {
    id: 'jayson-tatum', name: 'Jayson Tatum', jersey: '0', position: 'PF', team: 'BOS', height: '6-8', weight: 210, age: 28, draftYear: 2017, careerHighPts: 60, careerPointsTotal: 13640,
    current: { gp: 24, mpg: 35.9, ppg: 28.6, rpg: 8.9, apg: 5.7, spg: 1.3, bpg: 0.7, tov: 2.7, fgPct: 47.1, threePct: 38.4, ftPct: 83.6, tsPct: 61.2, per: 25.4, usgPct: 30.5, plusMinus: 9.8 },
    career: { gp: 560, mpg: 34.4, ppg: 23.6, rpg: 7.3, apg: 3.7, spg: 1.1, bpg: 0.7, tov: 2.5, fgPct: 46.2, threePct: 37.6, ftPct: 84.2, tsPct: 58.9, per: 21.1, usgPct: 28.9, plusMinus: 6.4 },
    trendSlope: { ppg: 0.7, rpg: 0.4, apg: 0.6, tsPct: 0.6 },
    liveBox: { gameId: 'lal-bos-live', opponent: 'LAL', quarter: 'OT', clock: '1:42', min: 41, pts: 35, reb: 10, ast: 7, stl: 2, blk: 1, tov: 2, fgm: 12, fga: 24, tpm: 5, tpa: 11, plusMinus: 4, isPlaying: true },
  },
  {
    id: 'lebron-james', name: 'LeBron James', jersey: '23', position: 'SF', team: 'LAL', height: '6-9', weight: 250, age: 41, draftYear: 2003, careerHighPts: 61, careerPointsTotal: 42412,
    current: { gp: 23, mpg: 34.2, ppg: 23.8, rpg: 7.8, apg: 8.9, spg: 1.1, bpg: 0.6, tov: 3.4, fgPct: 51.8, threePct: 39.2, ftPct: 76.5, tsPct: 61.4, per: 24.1, usgPct: 28.1, plusMinus: 4.3 },
    career: { gp: 1534, mpg: 37.8, ppg: 27.0, rpg: 7.5, apg: 7.4, spg: 1.5, bpg: 0.8, tov: 3.5, fgPct: 50.6, threePct: 35.0, ftPct: 73.7, tsPct: 59.0, per: 27.0, usgPct: 31.4, plusMinus: 7.1 },
    trendSlope: { ppg: -1.1, rpg: 0.1, apg: 0.5, tsPct: 0.2 },
    liveBox: { gameId: 'lal-bos-live', opponent: 'BOS', quarter: 'OT', clock: '1:42', min: 39, pts: 29, reb: 9, ast: 11, stl: 1, blk: 1, tov: 3, fgm: 11, fga: 20, tpm: 3, tpa: 7, plusMinus: 2, isPlaying: true },
  },
  {
    id: 'anthony-davis', name: 'Anthony Davis', jersey: '3', position: 'C', team: 'LAL', height: '6-10', weight: 253, age: 33, draftYear: 2012, careerHighPts: 59, careerPointsTotal: 19120,
    current: { gp: 23, mpg: 35.4, ppg: 27.9, rpg: 12.4, apg: 3.4, spg: 1.3, bpg: 2.3, tov: 2.1, fgPct: 55.2, threePct: 32.1, ftPct: 80.5, tsPct: 63.1, per: 28.9, usgPct: 29.4, plusMinus: 5.5 },
    career: { gp: 781, mpg: 34.5, ppg: 24.3, rpg: 10.7, apg: 2.6, spg: 1.3, bpg: 2.3, tov: 2.0, fgPct: 52.4, threePct: 29.9, ftPct: 79.6, tsPct: 59.8, per: 26.8, usgPct: 28.5, plusMinus: 4.8 },
    trendSlope: { ppg: 0.9, rpg: 0.4, apg: 0.2, tsPct: 0.6 },
    liveBox: { gameId: 'lal-bos-live', opponent: 'BOS', quarter: 'OT', clock: '1:42', min: 40, pts: 31, reb: 15, ast: 3, stl: 1, blk: 3, tov: 2, fgm: 13, fga: 23, tpm: 1, tpa: 3, plusMinus: 1, isPlaying: true },
  },
  {
    id: 'victor-wembanyama', name: 'Victor Wembanyama', jersey: '1', position: 'C', team: 'SAS', height: '7-4', weight: 235, age: 22, draftYear: 2023, careerHighPts: 50, careerPointsTotal: 3420,
    current: { gp: 23, mpg: 33.4, ppg: 26.4, rpg: 11.3, apg: 4.2, spg: 1.4, bpg: 3.9, tov: 3.1, fgPct: 49.4, threePct: 36.2, ftPct: 83.4, tsPct: 61.5, per: 27.6, usgPct: 31.2, plusMinus: 6.4 },
    career: { gp: 152, mpg: 31.5, ppg: 23.8, rpg: 10.9, apg: 4.0, spg: 1.3, bpg: 3.8, tov: 3.4, fgPct: 47.9, threePct: 34.4, ftPct: 81.4, tsPct: 59.1, per: 25.2, usgPct: 31.6, plusMinus: 2.8 },
    trendSlope: { ppg: 2.6, rpg: 0.4, apg: 0.3, tsPct: 2.1 },
    liveBox: { gameId: 'gsw-sas-live', opponent: 'GSW', quarter: 'Q3', clock: '4:15', min: 25, pts: 24, reb: 11, ast: 4, stl: 2, blk: 5, tov: 2, fgm: 9, fga: 17, tpm: 3, tpa: 7, plusMinus: 7, isPlaying: true },
  },
  {
    id: 'stephen-curry', name: 'Stephen Curry', jersey: '30', position: 'PG', team: 'GSW', height: '6-2', weight: 185, age: 38, draftYear: 2009, careerHighPts: 62, careerPointsTotal: 25410,
    current: { gp: 21, mpg: 31.8, ppg: 24.8, rpg: 4.8, apg: 6.5, spg: 1.2, bpg: 0.4, tov: 2.8, fgPct: 46.2, threePct: 41.8, ftPct: 92.6, tsPct: 63.4, per: 23.1, usgPct: 29.8, plusMinus: 6.9 },
    career: { gp: 1012, mpg: 34.1, ppg: 24.7, rpg: 4.7, apg: 6.4, spg: 1.5, bpg: 0.2, tov: 3.1, fgPct: 47.2, threePct: 42.5, ftPct: 91.1, tsPct: 62.6, per: 23.6, usgPct: 29.1, plusMinus: 7.4 },
    trendSlope: { ppg: -0.9, rpg: 0.0, apg: 0.2, tsPct: 0.1 },
    liveBox: { gameId: 'gsw-sas-live', opponent: 'SAS', quarter: 'Q3', clock: '4:15', min: 24, pts: 26, reb: 4, ast: 6, stl: 1, blk: 0, tov: 2, fgm: 9, fga: 18, tpm: 6, tpa: 12, plusMinus: -3, isPlaying: true },
  },
  {
    id: 'anthony-edwards', name: 'Anthony Edwards', jersey: '5', position: 'SG', team: 'MIN', height: '6-4', weight: 225, age: 25, draftYear: 2020, careerHighPts: 53, careerPointsTotal: 9180,
    current: { gp: 24, mpg: 36.1, ppg: 28.4, rpg: 5.7, apg: 4.9, spg: 1.4, bpg: 0.6, tov: 2.9, fgPct: 46.5, threePct: 40.4, ftPct: 83.2, tsPct: 60.8, per: 23.8, usgPct: 32.1, plusMinus: 5.9 },
    career: { gp: 378, mpg: 34.7, ppg: 24.1, rpg: 5.3, apg: 4.3, spg: 1.4, bpg: 0.6, tov: 2.9, fgPct: 44.9, threePct: 36.5, ftPct: 80.1, tsPct: 57.6, per: 19.8, usgPct: 30.2, plusMinus: 3.5 },
    trendSlope: { ppg: 1.7, rpg: 0.2, apg: 0.3, tsPct: 1.1 },
  },
  {
    id: 'jalen-brunson', name: 'Jalen Brunson', jersey: '11', position: 'PG', team: 'NYK', height: '6-2', weight: 190, age: 30, draftYear: 2018, careerHighPts: 61, careerPointsTotal: 8940,
    current: { gp: 24, mpg: 35.0, ppg: 26.7, rpg: 3.2, apg: 7.8, spg: 0.9, bpg: 0.2, tov: 2.2, fgPct: 49.1, threePct: 40.6, ftPct: 85.4, tsPct: 61.9, per: 24.6, usgPct: 30.4, plusMinus: 7.2 },
    career: { gp: 492, mpg: 29.2, ppg: 18.2, rpg: 3.2, apg: 5.0, spg: 0.7, bpg: 0.1, tov: 1.8, fgPct: 48.9, threePct: 39.2, ftPct: 82.8, tsPct: 59.2, per: 19.5, usgPct: 24.8, plusMinus: 3.9 },
    trendSlope: { ppg: 2.2, rpg: 0.0, apg: 0.8, tsPct: 0.9 },
  },
  {
    id: 'karl-anthony-towns', name: 'Karl-Anthony Towns', jersey: '32', position: 'C', team: 'NYK', height: '7-0', weight: 248, age: 31, draftYear: 2015, careerHighPts: 62, careerPointsTotal: 14780,
    current: { gp: 23, mpg: 34.1, ppg: 25.6, rpg: 12.8, apg: 3.5, spg: 0.9, bpg: 0.9, tov: 2.6, fgPct: 54.4, threePct: 43.6, ftPct: 86.2, tsPct: 65.8, per: 26.2, usgPct: 27.6, plusMinus: 7.6 },
    career: { gp: 642, mpg: 33.9, ppg: 23.1, rpg: 11.0, apg: 3.2, spg: 0.8, bpg: 1.3, tov: 2.9, fgPct: 52.6, threePct: 40.2, ftPct: 84.1, tsPct: 62.6, per: 24.0, usgPct: 27.2, plusMinus: 3.1 },
    trendSlope: { ppg: 0.6, rpg: 0.7, apg: 0.1, tsPct: 0.8 },
  },
  {
    id: 'donovan-mitchell', name: 'Donovan Mitchell', jersey: '45', position: 'SG', team: 'CLE', height: '6-3', weight: 215, age: 30, draftYear: 2017, careerHighPts: 71, careerPointsTotal: 13210,
    current: { gp: 24, mpg: 32.8, ppg: 25.4, rpg: 4.8, apg: 5.1, spg: 1.6, bpg: 0.4, tov: 2.3, fgPct: 47.4, threePct: 39.8, ftPct: 84.8, tsPct: 60.9, per: 23.9, usgPct: 30.8, plusMinus: 10.6 },
    career: { gp: 541, mpg: 34.2, ppg: 24.8, rpg: 4.4, apg: 4.7, spg: 1.4, bpg: 0.3, tov: 2.7, fgPct: 45.2, threePct: 36.9, ftPct: 84.2, tsPct: 57.6, per: 21.0, usgPct: 31.1, plusMinus: 5.2 },
    trendSlope: { ppg: 0.1, rpg: 0.1, apg: 0.2, tsPct: 0.7 },
  },
  {
    id: 'evan-mobley', name: 'Evan Mobley', jersey: '4', position: 'PF', team: 'CLE', height: '6-11', weight: 215, age: 25, draftYear: 2021, careerHighPts: 41, careerPointsTotal: 4580,
    current: { gp: 24, mpg: 31.4, ppg: 19.2, rpg: 9.4, apg: 3.2, spg: 1.0, bpg: 1.8, tov: 1.9, fgPct: 57.6, threePct: 38.1, ftPct: 77.4, tsPct: 64.1, per: 23.4, usgPct: 22.8, plusMinus: 9.4 },
    career: { gp: 278, mpg: 32.6, ppg: 16.4, rpg: 9.0, apg: 2.9, spg: 0.9, bpg: 1.6, tov: 1.9, fgPct: 55.2, threePct: 29.8, ftPct: 71.2, tsPct: 59.8, per: 19.4, usgPct: 20.9, plusMinus: 5.8 },
    trendSlope: { ppg: 1.1, rpg: 0.2, apg: 0.2, tsPct: 1.4 },
  },
  {
    id: 'kevin-durant', name: 'Kevin Durant', jersey: '35', position: 'PF', team: 'PHX', height: '6-11', weight: 240, age: 38, draftYear: 2007, careerHighPts: 55, careerPointsTotal: 30640,
    current: { gp: 20, mpg: 35.8, ppg: 27.1, rpg: 6.4, apg: 4.3, spg: 0.9, bpg: 1.3, tov: 2.9, fgPct: 52.8, threePct: 42.1, ftPct: 86.2, tsPct: 64.4, per: 24.4, usgPct: 29.5, plusMinus: 5.1 },
    career: { gp: 1126, mpg: 36.7, ppg: 27.2, rpg: 7.0, apg: 4.4, spg: 1.1, bpg: 1.1, tov: 3.2, fgPct: 50.2, threePct: 38.9, ftPct: 88.4, tsPct: 62.0, per: 25.0, usgPct: 30.1, plusMinus: 6.8 },
    trendSlope: { ppg: -0.4, rpg: -0.2, apg: -0.1, tsPct: 0.2 },
  },
  {
    id: 'devin-booker', name: 'Devin Booker', jersey: '1', position: 'SG', team: 'PHX', height: '6-6', weight: 206, age: 30, draftYear: 2015, careerHighPts: 70, careerPointsTotal: 16210,
    current: { gp: 24, mpg: 36.4, ppg: 26.2, rpg: 4.2, apg: 6.9, spg: 1.1, bpg: 0.4, tov: 2.6, fgPct: 47.9, threePct: 36.8, ftPct: 89.2, tsPct: 60.4, per: 22.1, usgPct: 29.8, plusMinus: 4.8 },
    career: { gp: 676, mpg: 34.3, ppg: 24.4, rpg: 4.0, apg: 5.1, spg: 0.9, bpg: 0.3, tov: 3.0, fgPct: 46.5, threePct: 35.8, ftPct: 87.3, tsPct: 58.1, per: 20.0, usgPct: 29.7, plusMinus: 2.1 },
    trendSlope: { ppg: 0.2, rpg: 0.0, apg: 0.6, tsPct: 0.4 },
  },
  {
    id: 'jaylen-brown', name: 'Jaylen Brown', jersey: '7', position: 'SG', team: 'BOS', height: '6-6', weight: 223, age: 30, draftYear: 2016, careerHighPts: 50, careerPointsTotal: 11420,
    current: { gp: 22, mpg: 34.8, ppg: 24.9, rpg: 6.2, apg: 4.4, spg: 1.3, bpg: 0.5, tov: 2.5, fgPct: 48.2, threePct: 36.4, ftPct: 76.2, tsPct: 58.4, per: 20.6, usgPct: 29.2, plusMinus: 8.2 },
    career: { gp: 602, mpg: 30.5, ppg: 19.1, rpg: 5.3, apg: 2.5, spg: 1.0, bpg: 0.4, tov: 2.2, fgPct: 48.0, threePct: 36.3, ftPct: 72.4, tsPct: 57.3, per: 17.5, usgPct: 26.2, plusMinus: 4.7 },
    trendSlope: { ppg: 0.5, rpg: 0.2, apg: 0.4, tsPct: 0.3 },
    liveBox: { gameId: 'lal-bos-live', opponent: 'LAL', quarter: 'OT', clock: '1:42', min: 39, pts: 26, reb: 7, ast: 5, stl: 2, blk: 0, tov: 2, fgm: 10, fga: 21, tpm: 2, tpa: 6, plusMinus: 3, isPlaying: true },
  },
  {
    id: 'paolo-banchero', name: 'Paolo Banchero', jersey: '5', position: 'PF', team: 'ORL', height: '6-10', weight: 250, age: 24, draftYear: 2022, careerHighPts: 50, careerPointsTotal: 5490,
    current: { gp: 21, mpg: 35.4, ppg: 27.4, rpg: 8.4, apg: 5.6, spg: 0.9, bpg: 0.7, tov: 3.1, fgPct: 47.8, threePct: 35.2, ftPct: 75.8, tsPct: 58.9, per: 22.8, usgPct: 32.0, plusMinus: 5.4 },
    career: { gp: 212, mpg: 34.5, ppg: 23.1, rpg: 7.2, apg: 4.9, spg: 0.9, bpg: 0.6, tov: 3.0, fgPct: 45.2, threePct: 33.1, ftPct: 73.6, tsPct: 55.6, per: 19.1, usgPct: 30.2, plusMinus: 2.2 },
    trendSlope: { ppg: 2.1, rpg: 0.5, apg: 0.6, tsPct: 1.5 },
  },
  {
    id: 'franz-wagner', name: 'Franz Wagner', jersey: '22', position: 'SF', team: 'ORL', height: '6-10', weight: 220, age: 25, draftYear: 2021, careerHighPts: 38, careerPointsTotal: 6120,
    current: { gp: 24, mpg: 33.6, ppg: 24.6, rpg: 5.8, apg: 5.7, spg: 1.6, bpg: 0.5, tov: 2.2, fgPct: 47.4, threePct: 34.9, ftPct: 86.4, tsPct: 58.6, per: 22.9, usgPct: 29.4, plusMinus: 8.1 },
    career: { gp: 302, mpg: 32.2, ppg: 19.1, rpg: 5.0, apg: 3.8, spg: 1.1, bpg: 0.4, tov: 1.9, fgPct: 47.6, threePct: 33.1, ftPct: 85.2, tsPct: 57.6, per: 18.2, usgPct: 24.8, plusMinus: 3.9 },
    trendSlope: { ppg: 2.0, rpg: 0.3, apg: 0.7, tsPct: 0.5 },
  },
  {
    id: 'tyrese-maxey', name: 'Tyrese Maxey', jersey: '0', position: 'PG', team: 'PHI', height: '6-2', weight: 200, age: 26, draftYear: 2020, careerHighPts: 52, careerPointsTotal: 6820,
    current: { gp: 22, mpg: 37.2, ppg: 26.8, rpg: 3.6, apg: 6.1, spg: 1.8, bpg: 0.4, tov: 2.1, fgPct: 45.6, threePct: 37.1, ftPct: 87.2, tsPct: 58.2, per: 21.4, usgPct: 30.2, plusMinus: 2.8 },
    career: { gp: 336, mpg: 32.1, ppg: 19.6, rpg: 3.1, apg: 4.5, spg: 0.9, bpg: 0.3, tov: 1.5, fgPct: 46.7, threePct: 38.8, ftPct: 86.2, tsPct: 58.8, per: 18.2, usgPct: 24.4, plusMinus: 2.9 },
    trendSlope: { ppg: 2.4, rpg: 0.1, apg: 0.6, tsPct: 0.3 },
  },
  {
    id: 'joel-embiid', name: 'Joel Embiid', jersey: '21', position: 'C', team: 'PHI', height: '7-0', weight: 280, age: 32, draftYear: 2014, careerHighPts: 70, careerPointsTotal: 12950,
    current: { gp: 15, mpg: 32.4, ppg: 27.4, rpg: 9.8, apg: 4.8, spg: 1.0, bpg: 1.6, tov: 3.2, fgPct: 50.8, threePct: 36.2, ftPct: 88.6, tsPct: 63.2, per: 28.1, usgPct: 34.4, plusMinus: 5.9 },
    career: { gp: 462, mpg: 31.9, ppg: 27.8, rpg: 11.1, apg: 3.7, spg: 0.9, bpg: 1.7, tov: 3.4, fgPct: 50.4, threePct: 34.2, ftPct: 82.9, tsPct: 61.6, per: 28.4, usgPct: 35.1, plusMinus: 7.3 },
    trendSlope: { ppg: -0.9, rpg: -0.3, apg: 0.2, tsPct: -0.2 },
  },
  {
    id: 'ja-morant', name: 'Ja Morant', jersey: '12', position: 'PG', team: 'MEM', height: '6-2', weight: 174, age: 27, draftYear: 2019, careerHighPts: 52, careerPointsTotal: 7190,
    current: { gp: 20, mpg: 30.8, ppg: 23.6, rpg: 4.6, apg: 8.6, spg: 1.2, bpg: 0.4, tov: 3.4, fgPct: 47.4, threePct: 33.4, ftPct: 82.1, tsPct: 57.9, per: 23.6, usgPct: 31.4, plusMinus: 7.4 },
    career: { gp: 302, mpg: 31.8, ppg: 22.6, rpg: 4.8, apg: 7.6, spg: 1.0, bpg: 0.3, tov: 3.3, fgPct: 47.2, threePct: 31.9, ftPct: 76.2, tsPct: 56.1, per: 21.8, usgPct: 30.9, plusMinus: 3.8 },
    trendSlope: { ppg: -0.2, rpg: -0.1, apg: 0.5, tsPct: 0.5 },
  },
  {
    id: 'alperen-sengun', name: 'Alperen Sengun', jersey: '28', position: 'C', team: 'HOU', height: '6-11', weight: 243, age: 24, draftYear: 2021, careerHighPts: 45, careerPointsTotal: 4920,
    current: { gp: 24, mpg: 31.8, ppg: 21.2, rpg: 10.6, apg: 5.4, spg: 1.3, bpg: 1.2, tov: 2.4, fgPct: 53.6, threePct: 31.5, ftPct: 74.8, tsPct: 59.8, per: 24.4, usgPct: 27.8, plusMinus: 7.9 },
    career: { gp: 268, mpg: 28.4, ppg: 16.8, rpg: 8.7, apg: 4.2, spg: 1.0, bpg: 0.9, tov: 2.4, fgPct: 53.1, threePct: 29.4, ftPct: 71.8, tsPct: 58.6, per: 21.1, usgPct: 24.6, plusMinus: 2.4 },
    trendSlope: { ppg: 2.3, rpg: 0.8, apg: 0.6, tsPct: 0.7 },
  },
  {
    id: 'kyrie-irving', name: 'Kyrie Irving', jersey: '11', position: 'SG', team: 'DAL', height: '6-2', weight: 195, age: 34, draftYear: 2011, careerHighPts: 60, careerPointsTotal: 18420,
    current: { gp: 23, mpg: 35.2, ppg: 24.6, rpg: 4.7, apg: 5.3, spg: 1.3, bpg: 0.4, tov: 1.9, fgPct: 49.8, threePct: 43.2, ftPct: 90.4, tsPct: 62.6, per: 22.8, usgPct: 27.6, plusMinus: 5.7 },
    career: { gp: 782, mpg: 34.4, ppg: 23.7, rpg: 4.1, apg: 5.6, spg: 1.3, bpg: 0.4, tov: 2.5, fgPct: 47.6, threePct: 39.5, ftPct: 88.7, tsPct: 58.7, per: 22.4, usgPct: 29.5, plusMinus: 4.3 },
    trendSlope: { ppg: -0.3, rpg: 0.0, apg: 0.0, tsPct: 0.6 },
    liveBox: { gameId: 'dal-mil-live', opponent: 'MIL', quarter: 'Q4', clock: '5:12', min: 32, pts: 23, reb: 4, ast: 6, stl: 1, blk: 0, tov: 1, fgm: 9, fga: 17, tpm: 3, tpa: 6, plusMinus: -2, isPlaying: true },
  },
  {
    id: 'damian-lillard', name: 'Damian Lillard', jersey: '0', position: 'PG', team: 'MIL', height: '6-2', weight: 195, age: 36, draftYear: 2012, careerHighPts: 71, careerPointsTotal: 22480,
    current: { gp: 22, mpg: 35.4, ppg: 25.4, rpg: 4.5, apg: 7.4, spg: 1.1, bpg: 0.2, tov: 2.7, fgPct: 44.8, threePct: 37.9, ftPct: 92.1, tsPct: 61.5, per: 22.2, usgPct: 28.4, plusMinus: 5.1 },
    career: { gp: 896, mpg: 36.2, ppg: 25.1, rpg: 4.2, apg: 6.7, spg: 1.0, bpg: 0.3, tov: 2.8, fgPct: 43.8, threePct: 37.2, ftPct: 89.8, tsPct: 59.1, per: 22.5, usgPct: 29.6, plusMinus: 3.4 },
    trendSlope: { ppg: -0.7, rpg: 0.0, apg: 0.1, tsPct: 0.3 },
    liveBox: { gameId: 'dal-mil-live', opponent: 'DAL', quarter: 'Q4', clock: '5:12', min: 33, pts: 24, reb: 4, ast: 8, stl: 1, blk: 0, tov: 2, fgm: 8, fga: 17, tpm: 4, tpa: 9, plusMinus: 6, isPlaying: true },
  },
  {
    id: 'trae-young', name: 'Trae Young', jersey: '11', position: 'PG', team: 'ATL', height: '6-1', weight: 164, age: 28, draftYear: 2018, careerHighPts: 56, careerPointsTotal: 11840,
    current: { gp: 23, mpg: 36.0, ppg: 23.4, rpg: 3.4, apg: 11.8, spg: 1.3, bpg: 0.2, tov: 4.2, fgPct: 42.4, threePct: 35.6, ftPct: 88.2, tsPct: 57.6, per: 21.8, usgPct: 30.1, plusMinus: 1.9 },
    career: { gp: 468, mpg: 34.4, ppg: 25.3, rpg: 3.5, apg: 9.7, spg: 1.0, bpg: 0.2, tov: 4.2, fgPct: 43.5, threePct: 35.5, ftPct: 87.3, tsPct: 58.0, per: 22.0, usgPct: 32.8, plusMinus: 1.4 },
    trendSlope: { ppg: -0.8, rpg: -0.1, apg: 0.6, tsPct: -0.2 },
  },
  {
    id: 'lamelo-ball', name: 'LaMelo Ball', jersey: '1', position: 'PG', team: 'CHA', height: '6-7', weight: 180, age: 25, draftYear: 2020, careerHighPts: 50, careerPointsTotal: 5310,
    current: { gp: 21, mpg: 33.8, ppg: 29.1, rpg: 5.2, apg: 7.4, spg: 1.4, bpg: 0.3, tov: 3.9, fgPct: 44.1, threePct: 36.9, ftPct: 85.4, tsPct: 57.8, per: 23.4, usgPct: 35.6, plusMinus: -1.4 },
    career: { gp: 236, mpg: 32.1, ppg: 21.4, rpg: 6.1, apg: 7.4, spg: 1.5, bpg: 0.3, tov: 3.4, fgPct: 42.9, threePct: 37.3, ftPct: 83.6, tsPct: 55.4, per: 19.6, usgPct: 29.2, plusMinus: -1.8 },
    trendSlope: { ppg: 2.2, rpg: -0.2, apg: 0.1, tsPct: 0.8 },
  },
  {
    id: 'cade-cunningham', name: 'Cade Cunningham', jersey: '2', position: 'PG', team: 'DET', height: '6-6', weight: 220, age: 25, draftYear: 2021, careerHighPts: 43, careerPointsTotal: 4920,
    current: { gp: 23, mpg: 35.4, ppg: 24.4, rpg: 6.9, apg: 9.2, spg: 1.0, bpg: 0.8, tov: 4.1, fgPct: 46.2, threePct: 37.4, ftPct: 82.8, tsPct: 57.4, per: 21.5, usgPct: 31.6, plusMinus: 2.4 },
    career: { gp: 214, mpg: 33.6, ppg: 20.9, rpg: 5.3, apg: 7.1, spg: 1.0, bpg: 0.6, tov: 3.6, fgPct: 43.9, threePct: 34.4, ftPct: 85.2, tsPct: 53.9, per: 17.6, usgPct: 29.5, plusMinus: -3.2 },
    trendSlope: { ppg: 1.8, rpg: 0.6, apg: 1.0, tsPct: 1.5 },
  },
  {
    id: 'tyrese-haliburton', name: 'Tyrese Haliburton', jersey: '0', position: 'PG', team: 'IND', height: '6-5', weight: 185, age: 26, draftYear: 2020, careerHighPts: 44, careerPointsTotal: 6180,
    current: { gp: 24, mpg: 34.2, ppg: 19.8, rpg: 3.8, apg: 9.4, spg: 1.4, bpg: 0.6, tov: 2.0, fgPct: 46.8, threePct: 38.2, ftPct: 86.1, tsPct: 60.2, per: 21.9, usgPct: 23.6, plusMinus: 3.8 },
    career: { gp: 322, mpg: 32.8, ppg: 17.8, rpg: 3.7, apg: 8.8, spg: 1.5, bpg: 0.6, tov: 2.2, fgPct: 47.6, threePct: 39.2, ftPct: 85.4, tsPct: 60.9, per: 20.8, usgPct: 21.8, plusMinus: 2.4 },
    trendSlope: { ppg: 0.5, rpg: 0.0, apg: 0.3, tsPct: 0.2 },
  },
  {
    id: 'bam-adebayo', name: 'Bam Adebayo', jersey: '13', position: 'C', team: 'MIA', height: '6-9', weight: 255, age: 29, draftYear: 2017, careerHighPts: 41, careerPointsTotal: 9640,
    current: { gp: 23, mpg: 34.6, ppg: 18.4, rpg: 10.2, apg: 4.8, spg: 1.4, bpg: 1.0, tov: 2.2, fgPct: 50.4, threePct: 33.8, ftPct: 77.2, tsPct: 57.6, per: 20.4, usgPct: 23.2, plusMinus: 3.6 },
    career: { gp: 558, mpg: 30.8, ppg: 15.8, rpg: 8.9, apg: 3.6, spg: 1.1, bpg: 0.9, tov: 2.1, fgPct: 54.1, threePct: 27.6, ftPct: 75.6, tsPct: 59.8, per: 19.8, usgPct: 21.8, plusMinus: 3.4 },
    trendSlope: { ppg: 0.3, rpg: 0.2, apg: 0.4, tsPct: -0.3 },
  },
  {
    id: 'tyler-herro', name: 'Tyler Herro', jersey: '14', position: 'SG', team: 'MIA', height: '6-5', weight: 195, age: 26, draftYear: 2019, careerHighPts: 41, careerPointsTotal: 6780,
    current: { gp: 23, mpg: 34.8, ppg: 24.1, rpg: 5.4, apg: 5.1, spg: 0.8, bpg: 0.2, tov: 2.4, fgPct: 47.6, threePct: 41.2, ftPct: 87.6, tsPct: 62.1, per: 21.2, usgPct: 27.9, plusMinus: 4.1 },
    career: { gp: 346, mpg: 31.8, ppg: 18.9, rpg: 5.0, apg: 3.8, spg: 0.7, bpg: 0.2, tov: 2.2, fgPct: 44.6, threePct: 39.0, ftPct: 87.2, tsPct: 56.6, per: 16.5, usgPct: 26.2, plusMinus: 1.8 },
    trendSlope: { ppg: 1.2, rpg: 0.1, apg: 0.3, tsPct: 1.5 },
  },
  {
    id: 'scottie-barnes', name: 'Scottie Barnes', jersey: '4', position: 'PF', team: 'TOR', height: '6-7', weight: 237, age: 25, draftYear: 2021, careerHighPts: 35, careerPointsTotal: 4680,
    current: { gp: 20, mpg: 34.0, ppg: 21.4, rpg: 8.6, apg: 6.8, spg: 1.4, bpg: 1.3, tov: 2.9, fgPct: 48.2, threePct: 34.8, ftPct: 79.4, tsPct: 57.9, per: 21.8, usgPct: 27.1, plusMinus: 1.2 },
    career: { gp: 264, mpg: 34.8, ppg: 17.5, rpg: 7.6, apg: 5.2, spg: 1.2, bpg: 1.1, tov: 2.3, fgPct: 47.5, threePct: 32.1, ftPct: 76.9, tsPct: 55.6, per: 18.4, usgPct: 22.8, plusMinus: 0.4 },
    trendSlope: { ppg: 1.5, rpg: 0.4, apg: 0.8, tsPct: 0.9 },
  },
  {
    id: 'cam-thomas', name: 'Cam Thomas', jersey: '24', position: 'SG', team: 'BKN', height: '6-3', weight: 210, age: 25, draftYear: 2021, careerHighPts: 47, careerPointsTotal: 4210,
    current: { gp: 21, mpg: 32.6, ppg: 24.7, rpg: 3.4, apg: 3.6, spg: 0.8, bpg: 0.2, tov: 2.4, fgPct: 45.4, threePct: 38.6, ftPct: 87.9, tsPct: 59.4, per: 19.6, usgPct: 31.2, plusMinus: -1.8 },
    career: { gp: 246, mpg: 24.4, ppg: 16.4, rpg: 2.7, apg: 2.3, spg: 0.6, bpg: 0.2, tov: 1.6, fgPct: 44.3, threePct: 36.2, ftPct: 86.2, tsPct: 56.4, per: 16.2, usgPct: 27.6, plusMinus: -2.5 },
    trendSlope: { ppg: 3.6, rpg: 0.2, apg: 0.5, tsPct: 1.2 },
  },
  {
    id: 'coby-white', name: 'Coby White', jersey: '0', position: 'PG', team: 'CHI', height: '6-5', weight: 195, age: 26, draftYear: 2019, careerHighPts: 42, careerPointsTotal: 5940,
    current: { gp: 24, mpg: 33.4, ppg: 20.6, rpg: 3.8, apg: 5.2, spg: 1.1, bpg: 0.2, tov: 2.3, fgPct: 45.8, threePct: 39.2, ftPct: 86.4, tsPct: 59.8, per: 17.8, usgPct: 24.8, plusMinus: 0.6 },
    career: { gp: 398, mpg: 28.4, ppg: 14.9, rpg: 3.6, apg: 3.8, spg: 0.7, bpg: 0.2, tov: 1.8, fgPct: 43.4, threePct: 37.5, ftPct: 84.8, tsPct: 55.6, per: 14.2, usgPct: 22.4, plusMinus: -1.9 },
    trendSlope: { ppg: 2.1, rpg: 0.1, apg: 0.6, tsPct: 1.2 },
  },
  {
    id: 'jordan-poole', name: 'Jordan Poole', jersey: '13', position: 'PG', team: 'WAS', height: '6-4', weight: 194, age: 27, draftYear: 2019, careerHighPts: 43, careerPointsTotal: 6720,
    current: { gp: 22, mpg: 31.2, ppg: 20.8, rpg: 2.9, apg: 5.1, spg: 1.6, bpg: 0.4, tov: 3.1, fgPct: 43.6, threePct: 39.4, ftPct: 88.4, tsPct: 58.1, per: 17.4, usgPct: 27.6, plusMinus: -4.8 },
    career: { gp: 404, mpg: 27.6, ppg: 16.6, rpg: 2.6, apg: 3.8, spg: 0.9, bpg: 0.3, tov: 2.4, fgPct: 42.2, threePct: 34.8, ftPct: 87.9, tsPct: 56.2, per: 14.8, usgPct: 26.4, plusMinus: -2.4 },
    trendSlope: { ppg: 0.4, rpg: 0.0, apg: 0.3, tsPct: 0.5 },
  },
  {
    id: 'james-harden', name: 'James Harden', jersey: '1', position: 'PG', team: 'LAC', height: '6-5', weight: 220, age: 37, draftYear: 2009, careerHighPts: 61, careerPointsTotal: 27180,
    current: { gp: 24, mpg: 34.4, ppg: 21.8, rpg: 6.8, apg: 8.7, spg: 1.5, bpg: 0.7, tov: 3.9, fgPct: 41.8, threePct: 36.2, ftPct: 88.8, tsPct: 58.9, per: 21.4, usgPct: 28.4, plusMinus: 4.1 },
    career: { gp: 1124, mpg: 34.7, ppg: 24.0, rpg: 5.6, apg: 7.2, spg: 1.5, bpg: 0.6, tov: 3.7, fgPct: 44.0, threePct: 36.4, ftPct: 86.2, tsPct: 60.9, per: 24.1, usgPct: 29.4, plusMinus: 5.9 },
    trendSlope: { ppg: -0.4, rpg: 0.2, apg: -0.3, tsPct: -0.4 },
  },
  {
    id: 'domantas-sabonis', name: 'Domantas Sabonis', jersey: '11', position: 'C', team: 'SAC', height: '6-10', weight: 240, age: 30, draftYear: 2016, careerHighPts: 42, careerPointsTotal: 10290,
    current: { gp: 23, mpg: 35.8, ppg: 20.9, rpg: 13.4, apg: 6.8, spg: 0.8, bpg: 0.5, tov: 3.0, fgPct: 61.2, threePct: 41.5, ftPct: 79.2, tsPct: 67.4, per: 25.1, usgPct: 23.1, plusMinus: 4.6 },
    career: { gp: 634, mpg: 30.8, ppg: 16.2, rpg: 10.6, apg: 5.0, spg: 0.8, bpg: 0.5, tov: 2.6, fgPct: 56.1, threePct: 34.4, ftPct: 73.1, tsPct: 61.2, per: 21.1, usgPct: 22.8, plusMinus: 2.9 },
    trendSlope: { ppg: 0.5, rpg: 0.4, apg: 0.3, tsPct: 1.3 },
  },
  {
    id: 'deaaron-fox', name: "De'Aaron Fox", jersey: '5', position: 'PG', team: 'SAC', height: '6-3', weight: 185, age: 28, draftYear: 2017, careerHighPts: 60, careerPointsTotal: 11410,
    current: { gp: 24, mpg: 36.4, ppg: 26.8, rpg: 5.0, apg: 6.3, spg: 1.8, bpg: 0.4, tov: 2.9, fgPct: 48.6, threePct: 35.1, ftPct: 81.4, tsPct: 58.6, per: 22.4, usgPct: 31.2, plusMinus: 3.4 },
    career: { gp: 528, mpg: 33.4, ppg: 21.6, rpg: 3.9, apg: 6.1, spg: 1.4, bpg: 0.4, tov: 2.8, fgPct: 47.2, threePct: 33.6, ftPct: 74.2, tsPct: 55.9, per: 19.2, usgPct: 28.4, plusMinus: 0.6 },
    trendSlope: { ppg: 1.0, rpg: 0.2, apg: 0.1, tsPct: 0.6 },
  },
  {
    id: 'zion-williamson', name: 'Zion Williamson', jersey: '1', position: 'PF', team: 'NOP', height: '6-6', weight: 284, age: 26, draftYear: 2019, careerHighPts: 43, careerPointsTotal: 5410,
    current: { gp: 16, mpg: 31.4, ppg: 24.2, rpg: 7.4, apg: 5.2, spg: 1.2, bpg: 0.9, tov: 3.0, fgPct: 56.8, threePct: 31.2, ftPct: 71.4, tsPct: 61.2, per: 24.6, usgPct: 30.8, plusMinus: 1.8 },
    career: { gp: 226, mpg: 31.7, ppg: 24.6, rpg: 6.6, apg: 4.3, spg: 1.0, bpg: 0.6, tov: 2.8, fgPct: 58.6, threePct: 33.1, ftPct: 69.6, tsPct: 62.9, per: 24.9, usgPct: 29.8, plusMinus: 2.3 },
    trendSlope: { ppg: -0.2, rpg: 0.3, apg: 0.4, tsPct: -0.4 },
  },
  {
    id: 'lauri-markkanen', name: 'Lauri Markkanen', jersey: '23', position: 'PF', team: 'UTA', height: '7-0', weight: 240, age: 29, draftYear: 2017, careerHighPts: 49, careerPointsTotal: 8140,
    current: { gp: 21, mpg: 32.4, ppg: 21.8, rpg: 6.9, apg: 2.4, spg: 0.8, bpg: 0.5, tov: 1.6, fgPct: 47.4, threePct: 39.6, ftPct: 88.2, tsPct: 62.1, per: 19.8, usgPct: 25.4, plusMinus: -2.4 },
    career: { gp: 446, mpg: 30.4, ppg: 18.4, rpg: 7.3, apg: 1.6, spg: 0.7, bpg: 0.5, tov: 1.5, fgPct: 46.1, threePct: 37.8, ftPct: 87.1, tsPct: 59.6, per: 18.0, usgPct: 23.1, plusMinus: -1.2 },
    trendSlope: { ppg: 1.1, rpg: -0.2, apg: 0.2, tsPct: 0.7 },
  },
  {
    id: 'anfernee-simons', name: 'Anfernee Simons', jersey: '1', position: 'SG', team: 'POR', height: '6-3', weight: 200, age: 27, draftYear: 2018, careerHighPts: 45, careerPointsTotal: 5620,
    current: { gp: 22, mpg: 33.1, ppg: 20.4, rpg: 3.1, apg: 5.2, spg: 0.8, bpg: 0.2, tov: 2.4, fgPct: 43.9, threePct: 38.4, ftPct: 90.2, tsPct: 58.2, per: 16.8, usgPct: 26.8, plusMinus: -3.1 },
    career: { gp: 364, mpg: 26.8, ppg: 14.8, rpg: 2.6, apg: 3.4, spg: 0.5, bpg: 0.1, tov: 1.8, fgPct: 43.3, threePct: 38.4, ftPct: 88.2, tsPct: 56.4, per: 14.2, usgPct: 23.4, plusMinus: -3.8 },
    trendSlope: { ppg: 0.9, rpg: 0.1, apg: 0.4, tsPct: 0.3 },
  },
  {
    id: 'jalen-williams', name: 'Jalen Williams', jersey: '8', position: 'SF', team: 'OKC', height: '6-5', weight: 211, age: 25, draftYear: 2022, careerHighPts: 36, careerPointsTotal: 3410,
    current: { gp: 24, mpg: 32.8, ppg: 22.1, rpg: 6.1, apg: 5.3, spg: 2.0, bpg: 0.8, tov: 2.1, fgPct: 51.8, threePct: 40.2, ftPct: 82.4, tsPct: 61.6, per: 22.4, usgPct: 26.4, plusMinus: 10.2 },
    career: { gp: 210, mpg: 31.4, ppg: 17.8, rpg: 4.8, apg: 4.4, spg: 1.4, bpg: 0.6, tov: 1.8, fgPct: 52.8, threePct: 39.8, ftPct: 81.6, tsPct: 61.2, per: 18.8, usgPct: 22.6, plusMinus: 6.8 },
    trendSlope: { ppg: 2.8, rpg: 0.6, apg: 0.7, tsPct: 0.7 },
    liveBox: { gameId: 'den-okc-live', opponent: 'DEN', quarter: 'Q4', clock: '2:48', min: 32, pts: 21, reb: 7, ast: 5, stl: 2, blk: 1, tov: 1, fgm: 8, fga: 15, tpm: 2, tpa: 4, plusMinus: 4, isPlaying: true },
  },
  {
    id: 'jamal-murray', name: 'Jamal Murray', jersey: '27', position: 'PG', team: 'DEN', height: '6-4', weight: 215, age: 29, draftYear: 2016, careerHighPts: 50, careerPointsTotal: 9120,
    current: { gp: 21, mpg: 34.4, ppg: 20.6, rpg: 4.2, apg: 6.4, spg: 1.2, bpg: 0.5, tov: 2.1, fgPct: 46.4, threePct: 40.4, ftPct: 85.2, tsPct: 58.1, per: 19.2, usgPct: 25.8, plusMinus: 6.8 },
    career: { gp: 512, mpg: 31.0, ppg: 17.7, rpg: 3.8, apg: 4.6, spg: 1.0, bpg: 0.4, tov: 2.1, fgPct: 45.4, threePct: 38.2, ftPct: 86.7, tsPct: 56.2, per: 17.2, usgPct: 24.8, plusMinus: 4.1 },
    trendSlope: { ppg: 0.3, rpg: 0.1, apg: 0.3, tsPct: 0.3 },
    liveBox: { gameId: 'den-okc-live', opponent: 'OKC', quarter: 'Q4', clock: '2:48', min: 34, pts: 24, reb: 4, ast: 7, stl: 1, blk: 0, tov: 2, fgm: 9, fga: 18, tpm: 4, tpa: 8, plusMinus: 5, isPlaying: true },
  },
  {
    id: 'chet-holmgren', name: 'Chet Holmgren', jersey: '7', position: 'C', team: 'OKC', height: '7-1', weight: 208, age: 24, draftYear: 2022, careerHighPts: 36, careerPointsTotal: 2210,
    current: { gp: 19, mpg: 30.2, ppg: 18.4, rpg: 9.1, apg: 2.6, spg: 0.9, bpg: 2.8, tov: 1.7, fgPct: 53.2, threePct: 39.1, ftPct: 80.4, tsPct: 64.1, per: 22.9, usgPct: 22.6, plusMinus: 10.8 },
    career: { gp: 138, mpg: 30.0, ppg: 17.1, rpg: 8.3, apg: 2.5, spg: 0.8, bpg: 2.5, tov: 1.6, fgPct: 53.0, threePct: 37.9, ftPct: 79.6, tsPct: 63.4, per: 21.4, usgPct: 21.9, plusMinus: 8.4 },
    trendSlope: { ppg: 1.3, rpg: 0.8, apg: 0.2, tsPct: 0.7 },
    liveBox: { gameId: 'den-okc-live', opponent: 'DEN', quarter: 'Q4', clock: '2:48', min: 30, pts: 18, reb: 10, ast: 2, stl: 1, blk: 3, tov: 1, fgm: 7, fga: 13, tpm: 2, tpa: 5, plusMinus: 1, isPlaying: true },
  },
  {
    id: 'darius-garland', name: 'Darius Garland', jersey: '10', position: 'PG', team: 'CLE', height: '6-1', weight: 192, age: 26, draftYear: 2019, careerHighPts: 51, careerPointsTotal: 6420,
    current: { gp: 24, mpg: 31.2, ppg: 21.1, rpg: 2.9, apg: 7.2, spg: 1.3, bpg: 0.2, tov: 2.4, fgPct: 49.4, threePct: 43.1, ftPct: 91.2, tsPct: 63.4, per: 21.8, usgPct: 26.2, plusMinus: 9.2 },
    career: { gp: 356, mpg: 33.4, ppg: 18.8, rpg: 2.7, apg: 6.7, spg: 1.2, bpg: 0.1, tov: 3.0, fgPct: 45.6, threePct: 39.2, ftPct: 86.9, tsPct: 57.4, per: 17.6, usgPct: 26.2, plusMinus: 2.8 },
    trendSlope: { ppg: 0.8, rpg: 0.0, apg: 0.2, tsPct: 1.6 },
  },
  {
    id: 'jalen-johnson', name: 'Jalen Johnson', jersey: '1', position: 'PF', team: 'ATL', height: '6-8', weight: 219, age: 24, draftYear: 2021, careerHighPts: 31, careerPointsTotal: 2560,
    current: { gp: 24, mpg: 36.2, ppg: 20.4, rpg: 10.2, apg: 5.5, spg: 1.5, bpg: 1.1, tov: 2.6, fgPct: 51.2, threePct: 35.4, ftPct: 75.8, tsPct: 59.1, per: 20.9, usgPct: 24.4, plusMinus: 3.1 },
    career: { gp: 196, mpg: 24.8, ppg: 12.6, rpg: 6.6, apg: 2.9, spg: 0.9, bpg: 0.7, tov: 1.5, fgPct: 51.0, threePct: 34.4, ftPct: 72.1, tsPct: 58.2, per: 17.4, usgPct: 19.6, plusMinus: 1.2 },
    trendSlope: { ppg: 3.8, rpg: 1.6, apg: 1.1, tsPct: 0.8 },
  },
  {
    id: 'julius-randle', name: 'Julius Randle', jersey: '30', position: 'PF', team: 'MIN', height: '6-9', weight: 250, age: 32, draftYear: 2014, careerHighPts: 57, careerPointsTotal: 12840,
    current: { gp: 24, mpg: 33.4, ppg: 21.1, rpg: 7.4, apg: 4.6, spg: 0.7, bpg: 0.3, tov: 2.9, fgPct: 49.2, threePct: 36.4, ftPct: 80.2, tsPct: 59.4, per: 19.6, usgPct: 27.2, plusMinus: 3.8 },
    career: { gp: 682, mpg: 32.1, ppg: 19.2, rpg: 9.3, apg: 3.8, spg: 0.7, bpg: 0.4, tov: 2.9, fgPct: 47.1, threePct: 33.6, ftPct: 75.2, tsPct: 55.9, per: 18.4, usgPct: 27.1, plusMinus: 1.2 },
    trendSlope: { ppg: -0.4, rpg: -0.4, apg: 0.1, tsPct: 0.7 },
  },
  {
    id: 'jaren-jackson-jr', name: 'Jaren Jackson Jr.', jersey: '13', position: 'PF', team: 'MEM', height: '6-10', weight: 242, age: 27, draftYear: 2018, careerHighPts: 44, careerPointsTotal: 6780,
    current: { gp: 23, mpg: 29.8, ppg: 22.8, rpg: 6.1, apg: 2.1, spg: 1.3, bpg: 2.1, tov: 2.1, fgPct: 51.4, threePct: 37.2, ftPct: 81.4, tsPct: 61.4, per: 23.1, usgPct: 29.4, plusMinus: 6.8 },
    career: { gp: 382, mpg: 28.4, ppg: 18.2, rpg: 5.6, apg: 1.5, spg: 1.0, bpg: 2.0, tov: 1.9, fgPct: 46.8, threePct: 35.1, ftPct: 79.4, tsPct: 58.1, per: 18.9, usgPct: 25.8, plusMinus: 3.9 },
    trendSlope: { ppg: 1.5, rpg: 0.2, apg: 0.2, tsPct: 1.1 },
  },
  {
    id: 'pascal-siakam', name: 'Pascal Siakam', jersey: '43', position: 'PF', team: 'IND', height: '6-8', weight: 245, age: 32, draftYear: 2016, careerHighPts: 52, careerPointsTotal: 10940,
    current: { gp: 24, mpg: 33.8, ppg: 21.4, rpg: 7.2, apg: 3.8, spg: 0.9, bpg: 0.5, tov: 1.8, fgPct: 53.8, threePct: 41.2, ftPct: 78.4, tsPct: 62.6, per: 21.2, usgPct: 24.8, plusMinus: 4.4 },
    career: { gp: 598, mpg: 31.1, ppg: 17.9, rpg: 6.6, apg: 3.6, spg: 0.9, bpg: 0.6, tov: 2.0, fgPct: 49.9, threePct: 33.9, ftPct: 77.2, tsPct: 57.6, per: 18.4, usgPct: 24.4, plusMinus: 3.6 },
    trendSlope: { ppg: -0.2, rpg: -0.1, apg: -0.1, tsPct: 1.2 },
  },
  {
    id: 'jalen-green', name: 'Jalen Green', jersey: '4', position: 'SG', team: 'HOU', height: '6-4', weight: 186, age: 24, draftYear: 2021, careerHighPts: 42, careerPointsTotal: 5410,
    current: { gp: 24, mpg: 33.2, ppg: 21.6, rpg: 4.8, apg: 3.4, spg: 1.0, bpg: 0.4, tov: 2.3, fgPct: 44.1, threePct: 36.8, ftPct: 83.4, tsPct: 56.8, per: 17.6, usgPct: 28.4, plusMinus: 4.8 },
    career: { gp: 274, mpg: 32.8, ppg: 20.1, rpg: 4.3, apg: 3.3, spg: 0.8, bpg: 0.3, tov: 2.3, fgPct: 42.6, threePct: 34.4, ftPct: 80.1, tsPct: 54.6, per: 15.2, usgPct: 27.4, plusMinus: -2.6 },
    trendSlope: { ppg: 0.8, rpg: 0.2, apg: 0.1, tsPct: 0.7 },
  },
];

export const NBA_PLAYERS: NBAPlayer[] = PLAYER_SEEDS.map((seed) => {
  const teamInfo = NBA_TEAMS[seed.team];
  const last20 = buildLast20(seed);
  const avgTpm =
    last20.length > 0
      ? round1(last20.reduce((acc, g) => acc + g.tpm, 0) / last20.length)
      : 0;
  const careerTpm =
    seed.current.ppg > 0
      ? round1(avgTpm * (seed.career.ppg / seed.current.ppg))
      : avgTpm;
  return {
    id: seed.id,
    name: seed.name,
    jersey: seed.jersey,
    position: seed.position,
    team: seed.team,
    conference: teamInfo?.conference ?? 'West',
    height: seed.height,
    weight: seed.weight,
    age: seed.age,
    draftYear: seed.draftYear,
    experience: Math.max(1, 2026 - seed.draftYear),
    careerHighPts: seed.careerHighPts,
    careerPointsTotal: seed.careerPointsTotal,
    seasonStats: { season: '2025-26', team: seed.team, ...seed.current, tpm: seed.current.tpm ?? avgTpm },
    careerStats: { season: 'Career', team: seed.team, ...seed.career, tpm: seed.career.tpm ?? careerTpm },
    history: buildHistory(seed),
    last10: last20.slice(-10),
    last20,
    liveBox: seed.liveBox,
  };
});

export const INITIAL_LIVE_GAMES: LiveGame[] = [
  {
    id: 'den-okc-live',
    status: 'live',
    quarter: 'Q4',
    clock: '2:48',
    arena: 'Paycom Center · Oklahoma City',
    broadcast: 'TNT',
    awayTeam: 'DEN',
    homeTeam: 'OKC',
    awayScore: 112,
    homeScore: 114,
    quarterScores: { away: [29, 27, 30, 26], home: [31, 28, 27, 28] },
    leadChanges: 14,
    isCloseGame: true,
    isOvertime: false,
    lastPlay: 'S. Gilgeous-Alexander step-back 18ft jumper (37 PTS)',
    source: 'live-feed',
  },
  {
    id: 'lal-bos-live',
    status: 'live',
    quarter: 'OT',
    clock: '1:42',
    arena: 'TD Garden · Boston',
    broadcast: 'National TV',
    awayTeam: 'LAL',
    homeTeam: 'BOS',
    awayScore: 121,
    homeScore: 123,
    quarterScores: { away: [28, 30, 27, 29, 7], home: [31, 26, 29, 28, 9] },
    leadChanges: 18,
    isCloseGame: true,
    isOvertime: true,
    lastPlay: 'J. Tatum pull-up three from left wing (35 PTS, 10 REB)',
    source: 'live-feed',
  },
  {
    id: 'dal-mil-live',
    status: 'live',
    quarter: 'Q4',
    clock: '5:12',
    arena: 'Fiserv Forum · Milwaukee',
    broadcast: 'League TV',
    awayTeam: 'DAL',
    homeTeam: 'MIL',
    awayScore: 101,
    homeScore: 106,
    quarterScores: { away: [24, 29, 26, 22], home: [27, 28, 29, 22] },
    leadChanges: 9,
    isCloseGame: true,
    isOvertime: false,
    lastPlay: 'G. Antetokounmpo driving dunk + foul (38 PTS, 13 REB)',
    source: 'live-feed',
  },
  {
    id: 'gsw-sas-live',
    status: 'live',
    quarter: 'Q3',
    clock: '4:15',
    arena: 'Frost Bank Center · San Antonio',
    broadcast: 'League Pass',
    awayTeam: 'GSW',
    homeTeam: 'SAS',
    awayScore: 78,
    homeScore: 84,
    quarterScores: { away: [26, 28, 24], home: [29, 30, 25] },
    leadChanges: 7,
    isCloseGame: false,
    isOvertime: false,
    lastPlay: 'V. Wembanyama blocks layup, transition alley-oop (5 BLK)',
    source: 'live-feed',
  },
  {
    id: 'min-nyk-final',
    status: 'final',
    quarter: 'Final',
    clock: '0:00',
    arena: 'Madison Square Garden · New York',
    broadcast: 'National TV',
    awayTeam: 'MIN',
    homeTeam: 'NYK',
    awayScore: 109,
    homeScore: 116,
    quarterScores: { away: [26, 28, 29, 26], home: [30, 29, 27, 30] },
    leadChanges: 6,
    isCloseGame: false,
    isOvertime: false,
    lastPlay: 'Final — J. Brunson 31 PTS, 9 AST; K. Towns 28 PTS, 14 REB',
    source: 'live-feed',
  },
  {
    id: 'phx-cle-sched',
    status: 'scheduled',
    quarter: '8:30 PM ET',
    clock: 'Pre',
    arena: 'Rocket Arena · Cleveland',
    broadcast: 'League TV',
    awayTeam: 'PHX',
    homeTeam: 'CLE',
    awayScore: 0,
    homeScore: 0,
    quarterScores: { away: [], home: [] },
    leadChanges: 0,
    isCloseGame: false,
    isOvertime: false,
    lastPlay: 'Starting lineups confirmed — K. Durant vs D. Mitchell',
    source: 'live-feed',
  },
];

export const INITIAL_ALERTS: MilestoneAlert[] = [
  {
    id: 'alert-jokic-td',
    playerId: 'nikola-jokic',
    playerName: 'Nikola Jokic',
    team: 'DEN',
    eventType: 'triple_double',
    title: 'Triple-Double Recorded',
    detail: '33 PTS · 14 REB · 11 AST in Q4 at OKC (13-20 FG, +6).',
    createdAt: '2m ago',
    read: false,
  },
  {
    id: 'alert-lal-bos-ot',
    playerId: 'jayson-tatum',
    playerName: 'LAL at BOS',
    team: 'BOS',
    eventType: 'overtime',
    title: 'Overtime Thriller in Boston',
    detail: 'Lakers 121, Celtics 123 with 1:42 remaining in OT.',
    createdAt: '4m ago',
    read: false,
  },
  {
    id: 'alert-giannis-watch',
    playerId: 'giannis-antetokounmpo',
    playerName: 'Giannis Antetokounmpo',
    team: 'MIL',
    eventType: 'milestone',
    title: 'Approaching 40-Point Game',
    detail: '38 PTS · 13 REB · 6 AST on 15-22 FG with 5:12 left in Q4 vs DAL.',
    createdAt: '6m ago',
    read: false,
  },
  {
    id: 'alert-den-okc-close',
    playerId: 'shai-gilgeous-alexander',
    playerName: 'DEN at OKC',
    team: 'OKC',
    eventType: 'close_game',
    title: 'Close Game Alert — 2-Point Margin',
    detail: 'OKC leads DEN 114-112 with 2:48 remaining in Q4.',
    createdAt: '9m ago',
    read: true,
  },
];
