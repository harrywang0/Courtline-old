import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeTrueShootingPct,
  normalizeEspnPosition,
  normalizeEspnTeamCode,
  parseEspnAthleteGameLog,
  parseEspnAthleteStats,
  parseEspnByAthleteResponse,
  parseEspnGameSummary,
  parseEspnOpponentSplits,
  parseEspnScoreboardEvents,
  parseEspnTeamNextMatchup,
  toEspnScheduleTeamSlug,
} from './espnParsers';

describe('ESPN NBA API Parsers', () => {
  it('normalizes ESPN team codes and slugs into standard 3-letter NBA tricodes', () => {
    assert.equal(normalizeEspnTeamCode('SA'), 'SAS');
    assert.equal(normalizeEspnTeamCode('GS'), 'GSW');
    assert.equal(normalizeEspnTeamCode('NY'), 'NYK');
    assert.equal(normalizeEspnTeamCode('NO'), 'NOP');
    assert.equal(normalizeEspnTeamCode('UTAH'), 'UTA');
    assert.equal(normalizeEspnTeamCode('WSH'), 'WAS');
    assert.equal(normalizeEspnTeamCode(undefined, 'los-angeles-lakers'), 'LAL');
    assert.equal(normalizeEspnPosition('G'), 'SG');
    assert.equal(normalizeEspnPosition('F', 'PF'), 'PF');
    assert.equal(normalizeEspnPosition('C'), 'C');
  });

  it('computes accurate True Shooting percentage', () => {
    // 35.9 / (2 * (25.3 + 0.44 * 9.7)) = 35.9 / 59.136 = 60.7%
    const ts = computeTrueShootingPct(35.9, 25.3, 9.7);
    assert.equal(ts, 60.7);
    assert.equal(computeTrueShootingPct(0, 0, 0), 0);
  });

  it('parses ESPN byathlete payload into normalized NBAPlayer entries', () => {
    const sample = {
      currentSeason: { year: 2027, displayName: '2026-27' },
      categories: [
        { name: 'general', names: ['gamesPlayed', 'avgMinutes', 'avgRebounds'] },
        {
          name: 'offensive',
          names: [
            'avgPoints',
            'avgFieldGoalsMade',
            'avgFieldGoalsAttempted',
            'fieldGoalPct',
            'threePointFieldGoalPct',
            'avgFreeThrowsMade',
            'avgFreeThrowsAttempted',
            'freeThrowPct',
            'avgAssists',
            'avgTurnovers',
            'points',
          ],
        },
        { name: 'defensive', names: ['avgSteals', 'avgBlocks'] },
      ],
      athletes: [
        {
          athlete: {
            id: '3945274',
            slug: 'luka-doncic',
            displayName: 'Luka Doncic',
            jersey: '77',
            age: 27,
            debutYear: 2018,
            teamShortName: 'LAL',
            position: { abbreviation: 'PG' },
            headshot: { href: 'https://a.espncdn.com/i/headshots/nba/players/full/3945274.png' },
          },
          categories: [
            { name: 'general', values: [21, 36.5, 6.8] },
            { name: 'offensive', values: [35.9, 11.5, 25.3, 45.4, 35.2, 8.3, 9.7, 86.2, 7.9, 4.9, 753] },
            { name: 'defensive', values: [1.9, 0.6] },
          ],
        },
      ],
    };

    const parsed = parseEspnByAthleteResponse(sample);
    assert.equal(parsed.season, '2026-27');
    assert.equal(parsed.players.length, 1);
    const p = parsed.players[0];
    assert.equal(p.id, 'luka-doncic');
    assert.equal(p.espnId, '3945274');
    assert.equal(p.team, 'LAL');
    assert.equal(p.conference, 'West');
    assert.equal(p.seasonStats.ppg, 35.9);
    assert.equal(p.seasonStats.tsPct, 60.7);
    assert.ok(p.seasonStats.per > 20);
  });

  it('parses ESPN multi-season athlete stats and career totals', () => {
    const raw = {
      categories: [
        {
          name: 'averages',
          names: [
            'gamesPlayed',
            'avgMinutes',
            'avgFieldGoalsMade-avgFieldGoalsAttempted',
            'fieldGoalPct',
            'threePointFieldGoalPct',
            'avgFreeThrowsMade-avgFreeThrowsAttempted',
            'freeThrowPct',
            'avgRebounds',
            'avgAssists',
            'avgBlocks',
            'avgSteals',
            'avgTurnovers',
            'avgPoints',
          ],
          statistics: [
            {
              teamSlug: 'los-angeles-lakers',
              season: { year: 2026, displayName: '2025-26' },
              stats: ['64', '35.8', '10.8-22.8', '47.6', '36.6', '7.9-10.1', '78.0', '7.7', '8.3', '0.5', '1.6', '4.0', '33.5'],
            },
            {
              teamSlug: 'los-angeles-lakers',
              season: { year: 2027, displayName: '2026-27' },
              stats: ['21', '36.5', '11.5-25.3', '45.4', '35.2', '8.3-9.7', '86.2', '6.8', '7.9', '0.6', '1.9', '4.9', '35.9'],
            },
          ],
          totals: ['535', '35.1', '9.9-21.1', '46.8', '35.2', '6.5-8.5', '76.0', '8.4', '8.2', '0.5', '1.3', '4.0', '29.5'],
        },
        {
          name: 'totals',
          names: ['points'],
          totals: ['15774'],
        },
      ],
    };

    const parsed = parseEspnAthleteStats(raw);
    assert.equal(parsed.history.length, 2);
    assert.equal(parsed.history[0].season, '2025-26');
    assert.equal(parsed.history[1].ppg, 35.9);
    assert.equal(parsed.careerStats?.ppg, 29.5);
    assert.equal(parsed.careerPointsTotal, 15774);
  });

  it('parses ESPN recent game logs in chronological order', () => {
    const raw = {
      names: [
        'minutes',
        'fieldGoalsMade-fieldGoalsAttempted',
        'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
        'totalRebounds',
        'assists',
        'blocks',
        'steals',
        'turnovers',
        'points',
      ],
      events: {
        '401937101': {
          atVs: '@',
          gameDate: '2026-12-07T00:00:00.000+00:00',
          score: '117-113',
          gameResult: 'W',
          opponent: { abbreviation: 'OKC' },
        },
        '401937050': {
          atVs: 'vs',
          gameDate: '2026-12-05T00:00:00.000+00:00',
          score: '122-110',
          gameResult: 'W',
          opponent: { abbreviation: 'SA' },
        },
      },
      seasonTypes: [
        {
          categories: [
            {
              events: [
                { eventId: '401937101', stats: ['37', '8-22', '3-10', '10', '8', '0', '1', '3', '27'] },
                { eventId: '401937050', stats: ['35', '14-24', '5-11', '9', '11', '1', '2', '2', '41'] },
              ],
            },
          ],
        },
      ],
    };

    const parsed = parseEspnAthleteGameLog(raw);
    assert.equal(parsed.seasonHighPts, 41);
    assert.equal(parsed.last20.length, 2);
    assert.equal(parsed.last10.length, 2);
    // Chronological order: Dec 5 first, Dec 7 second
    assert.equal(parsed.last20[0].opponent, 'SAS');
    assert.equal(parsed.last20[0].pts, 41);
    assert.equal(parsed.last20[1].opponent, 'OKC');
    assert.equal(parsed.last20[1].pts, 27);

    // Top up to 20 games using previous season when current season has < 20 games
    const priorEvents: Record<string, { atVs: string; gameDate: string; score: string; gameResult: string; opponent: { abbreviation: string } }> = {};
    const priorList = [];
    for (let i = 1; i <= 25; i++) {
      const id = `prev-${i}`;
      priorEvents[id] = {
        atVs: 'vs',
        gameDate: `2026-04-${String(Math.min(28, i)).padStart(2, '0')}T00:00:00.000+00:00`,
        score: '110-100',
        gameResult: 'W',
        opponent: { abbreviation: 'DEN' },
      };
      priorList.push({ eventId: id, stats: ['34', '10-20', '3-8', '8', '7', '1', '1', '2', String(20 + i)] });
    }
    const priorRaw = {
      names: raw.names,
      events: priorEvents,
      seasonTypes: [{ displayName: '2025-26 Regular Season', categories: [{ events: priorList }] }],
    };
    const merged = parseEspnAthleteGameLog(raw, priorRaw, 20);
    assert.equal(merged.last20.length, 20);
    assert.equal(merged.last10.length, 10);
    assert.equal(merged.last20[19].opponent, 'OKC');
    assert.equal(merged.last20[18].opponent, 'SAS');
  });

  it('parses ESPN game summary box scores and scoreboard events', () => {
    const games = parseEspnScoreboardEvents([
      {
        id: '401937096',
        date: '2026-12-06T23:00Z',
        competitions: [
          {
            venue: { fullName: 'Target Center', address: { city: 'Minneapolis' } },
            broadcasts: [{ names: ['ESPN'] }],
            status: { displayClock: '0:00', period: 4, type: { state: 'post', shortDetail: 'Final' } },
            competitors: [
              { homeAway: 'away', score: '112', team: { abbreviation: 'PHX' }, linescores: [{ value: 28 }, { value: 29 }, { value: 26 }, { value: 29 }] },
              { homeAway: 'home', score: '118', team: { abbreviation: 'MIN' }, linescores: [{ value: 30 }, { value: 31 }, { value: 27 }, { value: 30 }] },
            ],
          },
        ],
      },
    ]);
    assert.equal(games[0].espnEventId, '401937096');
    assert.equal(games[0].status, 'final');
    assert.equal(games[0].awayTeam, 'PHX');

    const summary = parseEspnGameSummary(
      {
        boxscore: {
          players: [
            {
              team: { abbreviation: 'PHX' },
              statistics: [
                {
                  keys: [
                    'minutes',
                    'points',
                    'fieldGoalsMade-fieldGoalsAttempted',
                    'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
                    'freeThrowsMade-freeThrowsAttempted',
                    'rebounds',
                    'assists',
                    'turnovers',
                    'steals',
                    'blocks',
                    'plusMinus',
                  ],
                  athletes: [
                    {
                      athlete: { id: '3155526', displayName: 'Dillon Brooks', shortName: 'D. Brooks', jersey: '3', position: { abbreviation: 'F' } },
                      starter: true,
                      didNotPlay: false,
                      stats: ['36', '32', '14-24', '3-6', '1-1', '2', '0', '3', '0', '0', '-6'],
                    },
                  ],
                },
              ],
            },
            {
              team: { abbreviation: 'MIN' },
              statistics: [{ keys: ['minutes', 'points'], athletes: [] }],
            },
          ],
        },
      },
      '401937096'
    );
    assert.equal(summary.awayTeam, 'PHX');
    assert.equal(summary.awayPlayers.length, 1);
    assert.equal(summary.awayPlayers[0].pts, 32);
    assert.equal(summary.awayPlayers[0].plusMinus, -6);
    assert.equal(summary.awayPlayers[0].fg, '14-24');
  });

  it('parses ESPN team schedule to find live or next upcoming matchup and maps team slugs', () => {
    assert.equal(toEspnScheduleTeamSlug('NOP'), 'no');
    assert.equal(toEspnScheduleTeamSlug('UTA'), 'utah');
    assert.equal(toEspnScheduleTeamSlug('LAL'), 'lal');

    const next = parseEspnTeamNextMatchup(
      {
        events: [
          {
            id: '401900001',
            date: '2026-12-05T03:00Z',
            competitions: [
              {
                status: { type: { state: 'post', shortDetail: 'Final' } },
                competitors: [
                  { homeAway: 'away', team: { abbreviation: 'OKC' } },
                  { homeAway: 'home', team: { abbreviation: 'LAL' } },
                ],
              },
            ],
          },
          {
            id: '401937115',
            date: '2026-12-11T03:00Z',
            competitions: [
              {
                venue: { fullName: 'Crypto.com Arena', address: { city: 'Los Angeles' } },
                broadcasts: [{ names: ['Spectrum SportsNet'] }],
                status: { type: { state: 'pre', shortDetail: '12/10 - 10:00 PM EST' } },
                competitors: [
                  { homeAway: 'away', team: { abbreviation: 'UTAH' } },
                  { homeAway: 'home', team: { abbreviation: 'LAL' } },
                ],
              },
            ],
          },
        ],
      },
      'LAL'
    );

    assert.ok(next);
    assert.equal(next.team, 'LAL');
    assert.equal(next.opponent, 'UTA');
    assert.equal(next.home, true);
    assert.equal(next.status, 'scheduled');
    assert.equal(next.clockOrTime, '12/10 - 10:00 PM EST');
  });

  it('aggregates weighted multi-season ESPN vs-opponent splits accurately', () => {
    const names = [
      'gamesPlayed',
      'avgMinutes',
      'avgFieldGoalsMade-avgFieldGoalsAttempted',
      'fieldGoalPct',
      'avgThreePointFieldGoalsMade-avgThreePointFieldGoalsAttempted',
      'threePointFieldGoalPct',
      'Free Throws Made-Attempted Per Game',
      'freeThrowPct',
      'avgOffensiveRebounds',
      'avgDefensiveRebounds',
      'avgRebounds',
      'avgAssists',
      'avgBlocks',
      'avgSteals',
      'avgFouls',
      'avgTurnovers',
      'avgPoints',
    ];

    const split = parseEspnOpponentSplits(
      [
        {
          seasonLabel: '2026-27',
          raw: {
            names,
            splitCategories: [
              {
                name: 'byOpponent',
                splits: [
                  {
                    displayName: 'Utah Jazz',
                    abbreviation: 'vs UTAH',
                    stats: ['2', '35.0', '10.0-20.0', '50.0', '4.0-10.0', '40.0', '6.0-8.0', '75.0', '1.0', '7.0', '8.0', '9.0', '0.5', '1.5', '2.0', '3.0', '30.0'],
                  },
                ],
              },
            ],
          },
        },
        {
          seasonLabel: '2025-26',
          raw: {
            names,
            splitCategories: [
              {
                name: 'byOpponent',
                splits: [
                  {
                    displayName: 'Utah Jazz',
                    abbreviation: 'vs UTAH',
                    stats: ['2', '37.0', '12.0-20.0', '60.0', '6.0-10.0', '60.0', '6.0-6.0', '100.0', '1.0', '9.0', '10.0', '11.0', '0.5', '1.5', '2.0', '3.0', '36.0'],
                  },
                ],
              },
            ],
          },
        },
      ],
      '3945274',
      'UTA'
    );

    assert.equal(split.hasHistory, true);
    assert.equal(split.opponent, 'UTA');
    assert.equal(split.gamesPlayed, 4);
    assert.equal(split.ppg, 33.0);
    assert.equal(split.rpg, 9.0);
    assert.equal(split.apg, 10.0);
    assert.equal(split.fgPct, 55.0);
    assert.equal(split.threePct, 50.0);
    assert.equal(split.seasonsSpan, '2025-26 – 2026-27');
    assert.equal(split.bySeason.length, 2);
  });
});
