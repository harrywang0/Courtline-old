export type Conference = 'East' | 'West';
export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export type StatScope = 'season' | 'career' | 'last20' | 'last10' | 'live';
export type TrendMetricKey =
  | 'ppg'
  | 'rpg'
  | 'apg'
  | 'spg'
  | 'bpg'
  | 'fgPct'
  | 'threePct'
  | 'tsPct'
  | 'per';

export type AlertEventType =
  | 'close_game'
  | 'overtime'
  | 'triple_double'
  | 'forty_point'
  | 'milestone'
  | 'game_final';

export interface TeamInfo {
  tricode: string;
  city: string;
  name: string;
  conference: Conference;
  division: string;
  primaryColor: string;
  secondaryColor: string;
  wins: number;
  losses: number;
}

export interface SeasonStatLine {
  season: string;
  team: string;
  gp: number;
  mpg: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tov: number;
  fgPct: number;
  threePct: number;
  tpm?: number;
  ftPct: number;
  tsPct: number;
  per: number;
  usgPct: number;
  plusMinus: number;
}

export interface GameLogEntry {
  gameId: string;
  date: string;
  team?: string;
  opponent: string;
  home: boolean;
  result: 'W' | 'L';
  score: string;
  min: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  plusMinus: number;
  gameDateIso?: string;
  isBackToBack?: boolean;
  daysRest?: number | null;
}

export interface LivePlayerBox {
  gameId: string;
  opponent: string;
  quarter: string;
  clock: string;
  min: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  plusMinus: number;
  isPlaying: boolean;
}

export interface NBAPlayer {
  id: string;
  espnId?: string;
  headshotUrl?: string;
  dataSource?: 'espn' | 'cached';
  detailsLoaded?: boolean;
  /** Built from a single box-score line because the player was missing from the roster feed. Its season
   * line covers that one game until the player's real stats load. */
  isPlaceholder?: boolean;
  name: string;
  jersey: string;
  position: Position;
  team: string;
  conference: Conference;
  height: string;
  weight: number;
  age: number;
  draftYear: number;
  experience: number;
  careerHighPts: number;
  careerPointsTotal: number;
  seasonStats: SeasonStatLine;
  careerStats: SeasonStatLine;
  history: SeasonStatLine[];
  last10: GameLogEntry[];
  last20?: GameLogEntry[];
  liveBox?: LivePlayerBox;
}

export interface GameBoxScorePlayer {
  espnId: string;
  playerId: string;
  name: string;
  shortName: string;
  team: string;
  jersey: string;
  position: string;
  headshotUrl?: string;
  starter: boolean;
  didNotPlay: boolean;
  min: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  fg: string;
  threePt: string;
  ft: string;
  plusMinus: number;
}

export interface GameBoxScorePayload {
  gameId: string;
  espnEventId: string;
  source: 'espn';
  awayTeam: string;
  homeTeam: string;
  awayPlayers: GameBoxScorePlayer[];
  homePlayers: GameBoxScorePlayer[];
  lastPlay?: string;
}

export interface LiveGame {
  id: string;
  espnEventId?: string;
  gameDate?: string;
  status: 'live' | 'final' | 'scheduled';
  quarter: string;
  clock: string;
  arena: string;
  broadcast: string;
  awayTeam: string;
  homeTeam: string;
  awayScore: number;
  homeScore: number;
  quarterScores: {
    away: number[];
    home: number[];
  };
  leadChanges: number;
  isCloseGame: boolean;
  isOvertime: boolean;
  lastPlay: string;
  source: 'espn' | 'live-feed';
}

export interface MilestoneAlert {
  id: string;
  playerId: string;
  playerName: string;
  team: string;
  eventType: AlertEventType;
  title: string;
  detail: string;
  /** ISO timestamp for alerts created by the app. Older saved alerts may hold a label like "Just now". */
  createdAt: string;
  read: boolean;
  /** Produced by the demo simulation, never by real games. Never saved, never sent as a browser notification. */
  demo?: boolean;
}

export interface NotificationSettings {
  notifyCloseGames: boolean;
  notifyOvertime: boolean;
  notifyTripleDoubles: boolean;
  notifyFortyPointGames: boolean;
  notifyCareerMilestones: boolean;
  notifyWatchlistOnly: boolean;
}

export interface UserPreferencesState extends NotificationSettings {
  theme: 'dark' | 'light';
  defaultStatScope: StatScope;
  favoriteTeam: string;
  favoritePlayerIds: string[];
}

export interface SavedComparisonPreset {
  id: string;
  name: string;
  playerIds: string[];
  statScope: StatScope;
  updatedAt: string;
}

export interface ScopedStatSummary {
  scope: StatScope;
  hasLiveData: boolean;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tov: number;
  fgPct: number;
  threePct: number;
  tpm: number;
  tsPct: number;
  per: number;
  plusMinus: number;
  mpg: number;
}

export interface NextTeamMatchup {
  team: string;
  opponent: string;
  home: boolean;
  status: 'live' | 'scheduled';
  eventId?: string;
  dateLabel: string;
  clockOrTime: string;
  arena: string;
  broadcast: string;
  teamScore?: number;
  opponentScore?: number;
  source: 'espn' | 'scoreboard';
}

export interface OpponentSeasonSplit {
  season: string;
  gp: number;
  mpg: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tov: number;
  fgPct: number;
  threePct: number;
  tpm?: number;
  ftPct: number;
  tsPct: number;
  per: number;
}

export interface OpponentHistoricalSplit {
  espnId: string;
  opponent: string;
  hasHistory: boolean;
  gamesPlayed: number;
  seasonsSpan: string;
  mpg: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tov: number;
  fgPct: number;
  threePct: number;
  tpm?: number;
  ftPct: number;
  tsPct: number;
  per: number;
  bySeason: OpponentSeasonSplit[];
  recentGames?: GameLogEntry[];
  source: 'espn' | 'gamelog' | 'none';
}
