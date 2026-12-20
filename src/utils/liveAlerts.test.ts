import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GameBoxScorePayload, GameBoxScorePlayer, LiveGame, LivePlayerBox } from '../types/nba';
import {
  boxKey,
  careerMilestoneCrossed,
  detectGameAlerts,
  detectPlayerAlerts,
  formatAlertTime,
  pruneSnapshots,
  replaceGameSnapshot,
  shouldNotifyForGame,
  toLiveBox,
  type AlertPreferences,
} from './liveAlerts';

const NOW = new Date('2026-12-19T19:41:00Z');

const prefs = (over: Partial<AlertPreferences> = {}): AlertPreferences => ({
  notifyCloseGames: true,
  notifyOvertime: true,
  notifyTripleDoubles: true,
  notifyFortyPointGames: true,
  notifyCareerMilestones: true,
  notifyWatchlistOnly: false,
  favoriteTeam: 'DEN',
  favoritePlayerIds: [],
  ...over,
});

const game = (over: Partial<LiveGame> = {}): LiveGame => ({
  id: 'espn-1',
  espnEventId: '1',
  status: 'live',
  quarter: 'Q4',
  clock: '4:10',
  arena: 'Arena',
  broadcast: 'ESPN',
  awayTeam: 'DEN',
  homeTeam: 'OKC',
  awayScore: 100,
  homeScore: 108,
  quarterScores: { away: [], home: [] },
  leadChanges: 0,
  isCloseGame: false,
  isOvertime: false,
  lastPlay: '',
  source: 'espn',
  ...over,
});

const roster = [
  { id: 'nikola-jokic', team: 'DEN' },
  { id: 'luka-doncic', team: 'DAL' },
];

describe('detectGameAlerts', () => {
  it('only records a game the first time it is seen', () => {
    assert.deepEqual(detectGameAlerts(undefined, game({ isCloseGame: true }), NOW, prefs(), roster), []);
  });

  it('does not alert for a game that was not live before (scheduled, or already over)', () => {
    const closeNow = game({ isCloseGame: true });
    assert.deepEqual(detectGameAlerts(game({ status: 'scheduled' }), closeNow, NOW, prefs(), roster), []);
    assert.deepEqual(detectGameAlerts(game({ status: 'final' }), closeNow, NOW, prefs(), roster), []);
  });

  it('fires a close-game alert on the poll where the game becomes close, and not again while it stays close', () => {
    const before = game();
    const closing = game({ isCloseGame: true, awayScore: 104, homeScore: 106, clock: '2:48' });
    const alerts = detectGameAlerts(before, closing, NOW, prefs(), roster);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].eventType, 'close_game');
    assert.equal(alerts[0].id, 'close_game:espn-1');
    assert.equal(alerts[0].createdAt, NOW.toISOString());
    assert.match(alerts[0].detail, /OKC leads DEN 106-104 with 2:48 left in Q4/);
    assert.deepEqual(detectGameAlerts(closing, { ...closing, clock: '2:20' }, NOW, prefs(), roster), []);
  });

  it('fires an overtime alert when OT starts, and again for a second overtime', () => {
    const regulation = game({ isCloseGame: true, awayScore: 110, homeScore: 110, clock: '0:00' });
    const ot1 = game({ quarter: 'OT', isOvertime: true, isCloseGame: true, awayScore: 110, homeScore: 110, clock: '5:00' });
    const ot2 = { ...ot1, quarter: 'OT2' };
    const first = detectGameAlerts(regulation, ot1, NOW, prefs(), roster);
    assert.deepEqual(first.map((a) => a.id), ['overtime:espn-1:OT']);
    assert.deepEqual(detectGameAlerts(ot1, { ...ot1, clock: '3:00' }, NOW, prefs(), roster), []);
    assert.deepEqual(detectGameAlerts(ot1, ot2, NOW, prefs(), roster).map((a) => a.id), ['overtime:espn-1:OT2']);
  });

  it('announces the final of a close game or an overtime game, but not a blowout', () => {
    const live = game({ isCloseGame: true, awayScore: 99, homeScore: 101 });
    const closeFinal = game({ status: 'final', quarter: 'Final', awayScore: 99, homeScore: 102 });
    const otFinal = game({ status: 'final', quarter: 'Final/OT', isOvertime: true, awayScore: 120, homeScore: 131 });
    const blowout = game({ status: 'final', quarter: 'Final', awayScore: 90, homeScore: 120 });
    const closeAlert = detectGameAlerts(live, closeFinal, NOW, prefs(), roster);
    assert.equal(closeAlert[0].eventType, 'game_final');
    assert.match(closeAlert[0].detail, /OKC won by 3\./);
    assert.match(detectGameAlerts(live, otFinal, NOW, prefs(), roster)[0].detail, /in overtime/);
    assert.deepEqual(detectGameAlerts(game(), blowout, NOW, prefs(), roster), []);
  });

  it('respects the individual notification toggles', () => {
    const closing = game({ isCloseGame: true });
    assert.deepEqual(detectGameAlerts(game(), closing, NOW, prefs({ notifyCloseGames: false }), roster), []);
    const ot = game({ quarter: 'OT', isOvertime: true });
    assert.deepEqual(detectGameAlerts(game(), ot, NOW, prefs({ notifyOvertime: false }), roster), []);
  });
});

describe('shouldNotifyForGame with watchlist only', () => {
  const only = (over: Partial<AlertPreferences>) => prefs({ notifyWatchlistOnly: true, ...over });
  it('allows the favorite team and teams of watchlisted players, blocks the rest', () => {
    const dalLal = { awayTeam: 'LAL', homeTeam: 'DAL' };
    assert.equal(shouldNotifyForGame('close_game', { awayTeam: 'DEN', homeTeam: 'OKC' }, only({ favoriteTeam: 'DEN' }), roster), true);
    assert.equal(shouldNotifyForGame('close_game', dalLal, only({ favoriteTeam: 'DEN' }), roster), false);
    assert.equal(shouldNotifyForGame('close_game', dalLal, only({ favoriteTeam: 'DEN', favoritePlayerIds: ['luka-doncic'] }), roster), true);
  });
  it('does not block everything when nothing is being watched', () => {
    assert.equal(shouldNotifyForGame('close_game', { awayTeam: 'LAL', homeTeam: 'DAL' }, only({ favoriteTeam: '', favoritePlayerIds: [] }), roster), true);
  });
});

const row = (over: Partial<GameBoxScorePlayer> = {}): GameBoxScorePlayer => ({
  espnId: '3112335',
  playerId: 'nikola-jokic',
  name: 'Nikola Jokic',
  shortName: 'N. Jokic',
  team: 'DEN',
  jersey: '15',
  position: 'C',
  starter: true,
  didNotPlay: false,
  min: 33,
  pts: 30,
  reb: 9,
  ast: 8,
  stl: 1,
  blk: 0,
  tov: 2,
  fg: '11-18',
  threePt: '2-5',
  ft: '6-7',
  plusMinus: 4,
  ...over,
});

const payload = (...players: GameBoxScorePlayer[]): GameBoxScorePayload => ({
  gameId: 'espn-1',
  espnEventId: '1',
  source: 'espn',
  awayTeam: 'DEN',
  homeTeam: 'OKC',
  awayPlayers: players,
  homePlayers: [],
});

const run = (
  previous: Map<string, LivePlayerBox>,
  players: GameBoxScorePlayer[],
  over: { prefs?: AlertPreferences; career?: number | null } = {}
) =>
  detectPlayerAlerts({
    game: game(),
    payload: payload(...players),
    previous,
    prefs: over.prefs ?? prefs(),
    now: NOW,
    careerPointsBefore: () => over.career ?? null,
  });

describe('detectPlayerAlerts', () => {
  it('records a first look without alerting, even for a player already past 40', () => {
    const result = run(new Map(), [row({ pts: 46, reb: 12, ast: 11 })]);
    assert.deepEqual(result.alerts, []);
    assert.equal(result.snapshot.get(boxKey('espn-1', '3112335'))?.pts, 46);
  });

  it('fires a triple-double alert on the poll where the third category reaches 10', () => {
    const first = run(new Map(), [row({ reb: 10, ast: 9 })]);
    const second = run(first.snapshot, [row({ reb: 10, ast: 10 })]);
    assert.equal(second.alerts.length, 1);
    assert.equal(second.alerts[0].eventType, 'triple_double');
    assert.equal(second.alerts[0].id, 'triple_double:espn-1:nikola-jokic');
    assert.equal(second.alerts[0].createdAt, NOW.toISOString());
    const third = run(second.snapshot, [row({ reb: 10, ast: 11 })]);
    assert.deepEqual(third.alerts, [], 'no repeat after the threshold was crossed');
  });

  it('fires a 40-point alert once, with an id that does not depend on the exact score', () => {
    const first = run(new Map(), [row({ pts: 38, reb: 3, ast: 3 })]);
    const crossed = run(first.snapshot, [row({ pts: 41, reb: 3, ast: 3 })]);
    assert.deepEqual(crossed.alerts.map((a) => a.id), ['forty_point:espn-1:nikola-jokic']);
    assert.deepEqual(run(crossed.snapshot, [row({ pts: 43, reb: 3, ast: 3 })]).alerts, []);
  });

  it('skips players who did not play', () => {
    const result = run(new Map(), [row({ didNotPlay: true, pts: 0, reb: 0, ast: 0 })]);
    assert.equal(result.snapshot.size, 0);
  });

  it('respects toggles and watchlist-only', () => {
    const base = run(new Map(), [row({ pts: 38, reb: 3, ast: 3 })]).snapshot;
    const hot = [row({ pts: 41, reb: 3, ast: 3 })];
    assert.deepEqual(run(base, hot, { prefs: prefs({ notifyFortyPointGames: false }) }).alerts, []);
    assert.deepEqual(run(base, hot, { prefs: prefs({ notifyWatchlistOnly: true, favoritePlayerIds: ['luka-doncic'] }) }).alerts, []);
    assert.equal(run(base, hot, { prefs: prefs({ notifyWatchlistOnly: true, favoritePlayerIds: ['nikola-jokic'] }) }).alerts.length, 1);
  });

  it('fires a career milestone only when the real total is known and the line is crossed', () => {
    const first = run(new Map(), [row({ pts: 8, reb: 3, ast: 3 })], { career: 14_990 });
    assert.deepEqual(first.alerts, []);
    // 14,990 + 8 = 14,998 before; 14,990 + 12 = 15,002 after
    const crossed = run(first.snapshot, [row({ pts: 12, reb: 3, ast: 3 })], { career: 14_990 });
    assert.deepEqual(crossed.alerts.map((a) => a.id), ['milestone:nikola-jokic:15000']);
    assert.match(crossed.alerts[0].detail, /15,000 career points/);

    const unknownTotal = run(first.snapshot, [row({ pts: 12, reb: 3, ast: 3 })], { career: null });
    assert.deepEqual(unknownTotal.alerts, []);
    const toggledOff = run(first.snapshot, [row({ pts: 12, reb: 3, ast: 3 })], { career: 14_990, prefs: prefs({ notifyCareerMilestones: false }) });
    assert.deepEqual(toggledOff.alerts, []);
  });
});

describe('careerMilestoneCrossed', () => {
  it('returns the milestone passed, if any', () => {
    assert.equal(careerMilestoneCrossed(9_990, 10_005), 10_000);
    assert.equal(careerMilestoneCrossed(14_999, 15_000), 15_000);
    assert.equal(careerMilestoneCrossed(19_999, 25_001), 25_000);
  });
  it('returns null when nothing was passed', () => {
    assert.equal(careerMilestoneCrossed(9_000, 9_500), null);
    assert.equal(careerMilestoneCrossed(15_000, 15_002), null);
    assert.equal(careerMilestoneCrossed(2_000, 4_000), null);
    assert.equal(careerMilestoneCrossed(15_010, 15_005), null);
  });
});

describe('toLiveBox', () => {
  it('parses shooting splits and finds the opponent', () => {
    const box = toLiveBox(row({ fg: '11-18', threePt: '2-5' }), game());
    assert.deepEqual([box.fgm, box.fga, box.tpm, box.tpa], [11, 18, 2, 5]);
    assert.equal(box.opponent, 'OKC');
    assert.equal(toLiveBox(row({ team: 'OKC' }), game()).opponent, 'DEN');
  });
  it('treats malformed splits as zero', () => {
    const box = toLiveBox(row({ fg: '--', threePt: '' }), game());
    assert.deepEqual([box.fgm, box.fga, box.tpm, box.tpa], [0, 0, 0, 0]);
  });
});

describe('snapshot store helpers', () => {
  const box = toLiveBox(row(), game());
  it('replaceGameSnapshot swaps one game and leaves others alone', () => {
    const store = new Map<string, LivePlayerBox>([
      ['g1:a', box],
      ['g1:gone', box],
      ['g2:b', box],
    ]);
    replaceGameSnapshot(store, 'g1', new Map([['g1:a', box]]));
    assert.deepEqual([...store.keys()].sort(), ['g1:a', 'g2:b']);
  });
  it('pruneSnapshots drops games that are no longer live', () => {
    const store = new Map<string, LivePlayerBox>([['g1:a', box], ['g2:b', box]]);
    pruneSnapshots(store, new Set(['g2']));
    assert.deepEqual([...store.keys()], ['g2:b']);
  });
});

describe('formatAlertTime', () => {
  const fmt = (s: string) => formatAlertTime(s, NOW, { locale: 'en-US', timeZone: 'UTC' }).replace(/\u202f/g, ' ');
  it('shows just the time for today and the date for other days', () => {
    assert.equal(fmt('2026-12-19T19:30:00.000Z'), '7:30 PM');
    assert.equal(fmt('2026-12-18T02:05:00.000Z'), 'Dec 18, 2:05 AM');
  });
  it('shows older saved labels unchanged', () => {
    assert.equal(fmt('Just now'), 'Just now');
    assert.equal(fmt('2m ago'), '2m ago');
    assert.equal(fmt('2026-99-99T00:00:00Z'), '2026-99-99T00:00:00Z');
  });
});
