import type {
  GameBoxScorePayload,
  GameBoxScorePlayer,
  LiveGame,
  LivePlayerBox,
  MilestoneAlert,
  NBAPlayer,
  UserPreferencesState,
} from '../types/nba';
import { detectBoxScoreMilestones, shouldTriggerNotification } from './nbaAnalytics';

/**
 * Alert detection from real data. Everything here compares two observations of the same thing
 * (a game, a player's box score line) and reports what changed between them.
 *
 * Two rules keep the alerts honest:
 *  - The first time something is seen it is only recorded, never alerted. Opening the app during a game
 *    must not announce a triple-double from an hour ago as if it just happened.
 *  - Alert ids are built from the game and player, so the same event can never be added twice, even if
 *    two polls overlap or the page is reloaded.
 */

export type AlertPreferences = Pick<
  UserPreferencesState,
  | 'notifyCloseGames'
  | 'notifyOvertime'
  | 'notifyTripleDoubles'
  | 'notifyFortyPointGames'
  | 'notifyCareerMilestones'
  | 'notifyWatchlistOnly'
  | 'favoriteTeam'
  | 'favoritePlayerIds'
>;

/** A final score this close (or any overtime game) is worth a "final" alert; blowouts are not. */
export const CLOSE_FINAL_MARGIN = 5;
/** Career point milestones: 10,000, 15,000, 20,000, ... */
export const CAREER_MILESTONE_STEP = 5000;
export const CAREER_MILESTONE_FIRST = 10_000;

function scoreLine(game: LiveGame): string {
  const { awayTeam, homeTeam, awayScore, homeScore } = game;
  if (awayScore === homeScore) return `Tied ${awayScore}-${homeScore}`;
  return awayScore > homeScore
    ? `${awayTeam} leads ${homeTeam} ${awayScore}-${homeScore}`
    : `${homeTeam} leads ${awayTeam} ${homeScore}-${awayScore}`;
}

function gameAlertBase(game: LiveGame, now: Date) {
  return {
    // Game alerts belong to no single player; the alert list shows "TEAM · AWAY at HOME"
    playerId: '',
    playerName: `${game.awayTeam} at ${game.homeTeam}`,
    team: game.homeTeam,
    createdAt: now.toISOString(),
    read: false,
  };
}

/**
 * Whether a game-level alert is wanted. With "watchlist only" on, a game counts when it involves the
 * favorite team or the team of any watchlisted player.
 */
export function shouldNotifyForGame(
  eventType: MilestoneAlert['eventType'],
  game: Pick<LiveGame, 'awayTeam' | 'homeTeam'>,
  prefs: AlertPreferences,
  roster: Pick<NBAPlayer, 'id' | 'team'>[]
): boolean {
  if (!shouldTriggerNotification(eventType, '', { ...prefs, notifyWatchlistOnly: false }, [])) return false;
  if (!prefs.notifyWatchlistOnly) return true;
  const watching = prefs.favoritePlayerIds.length > 0 || Boolean(prefs.favoriteTeam);
  if (!watching) return true;
  const teams = new Set([game.awayTeam, game.homeTeam]);
  if (prefs.favoriteTeam && teams.has(prefs.favoriteTeam)) return true;
  const watched = new Set(prefs.favoritePlayerIds);
  return roster.some((p) => watched.has(p.id) && teams.has(p.team));
}

/** Close game, overtime and final-score alerts, from two consecutive looks at the same game. */
export function detectGameAlerts(
  prev: LiveGame | undefined,
  next: LiveGame,
  now: Date,
  prefs: AlertPreferences,
  roster: Pick<NBAPlayer, 'id' | 'team'>[]
): MilestoneAlert[] {
  // Never seen before: record it, don't announce it
  if (!prev || prev.status !== 'live') return [];

  const alerts: MilestoneAlert[] = [];
  const base = gameAlertBase(next, now);
  const matchup = `${next.awayTeam} at ${next.homeTeam}`;

  if (next.status === 'live') {
    if (!prev.isCloseGame && next.isCloseGame) {
      alerts.push({
        ...base,
        id: `close_game:${next.id}`,
        eventType: 'close_game',
        title: `Close Game: ${matchup}`,
        detail: `${scoreLine(next)} with ${next.clock} left in ${next.quarter}.`,
      });
    }
    if (next.isOvertime && (!prev.isOvertime || prev.quarter !== next.quarter)) {
      alerts.push({
        ...base,
        id: `overtime:${next.id}:${next.quarter}`,
        eventType: 'overtime',
        title: `${next.quarter === 'OT' ? 'Overtime' : next.quarter}: ${matchup}`,
        detail: `${scoreLine(next)} · ${next.quarter} ${next.clock}.`,
      });
    }
  } else if (next.status === 'final') {
    const margin = Math.abs(next.homeScore - next.awayScore);
    if (margin <= CLOSE_FINAL_MARGIN || next.isOvertime) {
      const winner = next.homeScore > next.awayScore ? next.homeTeam : next.awayTeam;
      alerts.push({
        ...base,
        id: `game_final:${next.id}`,
        eventType: 'game_final',
        title: `Final: ${next.awayTeam} ${next.awayScore}, ${next.homeTeam} ${next.homeScore}`,
        detail: `${winner} won by ${margin}${next.isOvertime ? ' in overtime' : ''}.`,
      });
    }
  }

  return alerts.filter((a) => shouldNotifyForGame(a.eventType, next, prefs, roster));
}

function parseMadeAttempted(value: string): [number, number] {
  const m = /^(\d+)-(\d+)$/.exec(value.trim());
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
}

/** Adapt an ESPN box-score row to the box shape the milestone detector already understands. */
export function toLiveBox(player: GameBoxScorePlayer, game: LiveGame): LivePlayerBox {
  const [fgm, fga] = parseMadeAttempted(player.fg);
  const [tpm, tpa] = parseMadeAttempted(player.threePt);
  const isHome = player.team === game.homeTeam;
  return {
    gameId: game.id,
    opponent: isHome ? game.awayTeam : game.homeTeam,
    quarter: game.quarter,
    clock: game.clock,
    min: player.min,
    pts: player.pts,
    reb: player.reb,
    ast: player.ast,
    stl: player.stl,
    blk: player.blk,
    tov: player.tov,
    fgm,
    fga,
    tpm,
    tpa,
    plusMinus: player.plusMinus,
    isPlaying: !player.didNotPlay,
  };
}

/** The career-point milestone (10,000, 15,000, ...) passed by going from `from` to `to` career points, if any. */
export function careerMilestoneCrossed(from: number, to: number): number | null {
  if (!(to > from) || from < 0) return null;
  const reached = Math.floor(to / CAREER_MILESTONE_STEP) * CAREER_MILESTONE_STEP;
  if (reached < CAREER_MILESTONE_FIRST) return null;
  return reached > from ? reached : null;
}

export interface PlayerAlertInput {
  game: LiveGame;
  payload: GameBoxScorePayload;
  /** Last seen box line per `${gameId}:${espnId}`. Missing means "first look". */
  previous: ReadonlyMap<string, LivePlayerBox>;
  prefs: AlertPreferences;
  now: Date;
  /**
   * Career points BEFORE tonight's game for a player, or null when not reliably known. Only totals loaded
   * from ESPN count; the bundled snapshot is out of date.
   */
  careerPointsBefore: (player: GameBoxScorePlayer) => number | null;
}

export interface PlayerAlertResult {
  alerts: MilestoneAlert[];
  /** The new box lines for this game, to be stored as `previous` for the next poll. */
  snapshot: Map<string, LivePlayerBox>;
}

export const boxKey = (gameId: string, espnId: string): string => `${gameId}:${espnId}`;

/** Triple-double, 40-point and career-milestone alerts from one game's box score versus the previous poll. */
export function detectPlayerAlerts(input: PlayerAlertInput): PlayerAlertResult {
  const { game, payload, previous, prefs, now } = input;
  const snapshot = new Map<string, LivePlayerBox>();
  const alerts: MilestoneAlert[] = [];
  const watched = new Set(prefs.favoritePlayerIds);

  for (const player of [...payload.awayPlayers, ...payload.homePlayers]) {
    if (player.didNotPlay) continue;
    const key = boxKey(game.id, player.espnId);
    const next = toLiveBox(player, game);
    snapshot.set(key, next);

    const before = previous.get(key);
    if (!before) continue; // first look: baseline only

    const who = { id: player.playerId, name: player.name, team: player.team };
    const found: MilestoneAlert[] = detectBoxScoreMilestones(before, next, who, now).map((a) => ({
      ...a,
      // One per player per game, whatever the exact stat line was when it happened
      id: `${a.eventType}:${game.id}:${player.playerId}`,
    }));

    if (prefs.notifyCareerMilestones) {
      const careerBefore = input.careerPointsBefore(player);
      if (careerBefore !== null && careerBefore > 0) {
        const crossed = careerMilestoneCrossed(careerBefore + before.pts, careerBefore + next.pts);
        if (crossed !== null) {
          found.push({
            id: `milestone:${player.playerId}:${crossed}`,
            playerId: player.playerId,
            playerName: player.name,
            team: player.team,
            eventType: 'milestone',
            title: `Career Milestone: ${player.name}`,
            detail: `Passed ${crossed.toLocaleString('en-US')} career points against ${next.opponent}.`,
            createdAt: now.toISOString(),
            read: false,
          });
        }
      }
    }

    for (const alert of found) {
      if (!shouldTriggerNotification(alert.eventType, alert.playerId, { ...prefs }, [...watched])) continue;
      alerts.push(alert);
    }
  }

  return { alerts, snapshot };
}

/** Replace everything stored for one game with its new snapshot, so players who left the box score don't linger. */
export function replaceGameSnapshot(
  store: Map<string, LivePlayerBox>,
  gameId: string,
  snapshot: ReadonlyMap<string, LivePlayerBox>
): void {
  const prefix = `${gameId}:`;
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
  for (const [key, box] of snapshot) store.set(key, box);
}

/** Forget snapshots for games that are no longer live, so the store can't grow across a long session. */
export function pruneSnapshots(store: Map<string, LivePlayerBox>, liveGameIds: ReadonlySet<string>): void {
  for (const key of [...store.keys()]) {
    const gameId = key.slice(0, key.indexOf(':'));
    if (!liveGameIds.has(gameId)) store.delete(key);
  }
}

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T/;

/**
 * Display text for an alert's time. New alerts store an ISO timestamp, which reads as "7:41 PM" today or
 * "Dec 18, 7:41 PM" otherwise. Alerts saved by older versions hold fixed text like "Just now", which was
 * already wrong the moment it was saved, so that text is shown as it is.
 */
export function formatAlertTime(
  createdAt: string,
  now: Date = new Date(),
  options: { locale?: string; timeZone?: string } = {}
): string {
  if (!ISO_TIMESTAMP.test(createdAt)) return createdAt;
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return createdAt;
  const { locale, timeZone } = options;
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(date);
  if (dayKey(date) === dayKey(now)) return time;
  const day = new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric' }).format(date);
  return `${day}, ${time}`;
}
