import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  annotateBackToBackGames,
  buildOpponentSplitFromRecentGames,
  computeTrueShootingPct,
  extractPlayerPlusMinusMap,
  filterScoreboardEventsForDate,
  formatNbaEasternDateParam,
  normalizeEspnPosition,
  normalizeEspnTeamCode,
  parseEspnAthleteGameLog,
  parseEspnAthleteStats,
  parseEspnByAthleteResponse,
  parseEspnGameSummary,
  parseEspnOpponentGameLogs,
  parseEspnOpponentSplits,
  parseEspnScoreboardEvents,
  parseEspnTeamNextMatchup,
  sanitizeBroadcastLabel,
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
            'avgThreePointFieldGoalsMade',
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
            { name: 'offensive', values: [35.9, 11.5, 25.3, 45.4, 3.8, 35.2, 8.3, 9.7, 86.2, 7.9, 4.9, 753] },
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
    assert.equal(p.seasonStats.tpm, 3.8);
    assert.equal(p.seasonStats.tsPct, 60.7);
    assert.ok(p.seasonStats.per > 20);
    assert.equal(p.headshotUrl, undefined);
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
            'avgThreePointFieldGoalsMade-avgThreePointFieldGoalsAttempted',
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
              stats: ['64', '35.8', '10.8-22.8', '47.6', '3.9-10.6', '36.6', '7.9-10.1', '78.0', '7.7', '8.3', '0.5', '1.6', '4.0', '33.5'],
            },
            {
              teamSlug: 'los-angeles-lakers',
              season: { year: 2027, displayName: '2026-27' },
              stats: ['21', '36.5', '11.5-25.3', '45.4', '3.8-10.8', '35.2', '8.3-9.7', '86.2', '6.8', '7.9', '0.6', '1.9', '4.9', '35.9'],
            },
          ],
          totals: ['535', '35.1', '9.9-21.1', '46.8', '3.1-8.8', '35.2', '6.5-8.5', '76.0', '8.4', '8.2', '0.5', '1.3', '4.0', '29.5'],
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
    assert.equal(parsed.history[1].tpm, 3.8);
    assert.equal(parsed.careerStats?.ppg, 29.5);
    assert.equal(parsed.careerStats?.tpm, 3.1);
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
    assert.equal(split.tpm, 5.0);
    assert.equal(split.seasonsSpan, '2025-26 – 2026-27');
    assert.equal(split.bySeason.length, 2);
  });

  it('excludes yesterday games while preserving today games including late-night ET tipoffs', () => {
    // 2026-12-08T22:00Z is 5:00 PM EST on Dec 8
    assert.equal(formatNbaEasternDateParam(new Date('2026-12-08T22:00:00Z')), '20261208');
    // 2026-12-09T03:00Z is 10:00 PM EST on Dec 8 (still Dec 8 in NBA Eastern time!)
    assert.equal(formatNbaEasternDateParam(new Date('2026-12-09T03:00:00Z')), '20261208');
    // 2026-12-08T02:00Z is 9:00 PM EST on Dec 7 (yesterday!)
    assert.equal(formatNbaEasternDateParam(new Date('2026-12-08T02:00:00Z')), '20261207');

    const filtered = filterScoreboardEventsForDate(
      [
        { id: 'yesterday-late', date: '2026-12-08T02:00:00Z' },
        { id: 'today-early', date: '2026-12-09T00:00:00Z' },
        { id: 'today-late', date: '2026-12-09T03:30:00Z' },
      ],
      '20261208'
    );

    assert.deepEqual(
      filtered.map((e) => e.id),
      ['today-early', 'today-late']
    );
  });

  it('extracts up to last 6 games against a specific opponent across multiple ESPN seasons chronologically', () => {
    const names = [
      'minutes',
      'fieldGoalsMade-fieldGoalsAttempted',
      'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
      'totalRebounds',
      'assists',
      'steals',
      'blocks',
      'turnovers',
      'points',
    ];
    const season2027 = {
      names,
      events: {
        '901': { atVs: 'vs', gameDate: '2026-11-24T00:00Z', score: '109-94', gameResult: 'W', opponent: { abbreviation: 'UTAH' } },
        '902': { atVs: '@', gameDate: '2026-11-20T00:00Z', score: '115-100', gameResult: 'W', opponent: { abbreviation: 'DEN' } },
        '903': { atVs: '@', gameDate: '2026-11-10T00:00Z', score: '122-118', gameResult: 'W', opponent: { abbreviation: 'UTA' } },
      },
      seasonTypes: [
        {
          displayName: '2026-27 Regular Season',
          categories: [
            {
              events: [
                { eventId: '901', stats: ['35', '10-20', '3-9', '6', '8', '1', '0', '3', '28'] },
                { eventId: '902', stats: ['36', '12-22', '4-10', '9', '10', '2', '1', '2', '34'] },
                { eventId: '903', stats: ['38', '14-25', '5-11', '8', '11', '1', '0', '4', '40'] },
              ],
            },
          ],
        },
      ],
    };

    const season2026 = {
      names,
      events: {
        '801': { atVs: 'vs', gameDate: '2026-03-14T00:00Z', score: '118-105', gameResult: 'W', opponent: { abbreviation: 'UTAH' } },
        '802': { atVs: '@', gameDate: '2026-02-02T00:00Z', score: '102-110', gameResult: 'L', opponent: { abbreviation: 'UTAH' } },
        '803': { atVs: 'vs', gameDate: '2025-12-18T00:00Z', score: '125-112', gameResult: 'W', opponent: { abbreviation: 'UTAH' } },
        '804': { atVs: '@', gameDate: '2025-11-05T00:00Z', score: '111-99', gameResult: 'W', opponent: { abbreviation: 'UTAH' } },
        '805': { atVs: 'vs', gameDate: '2025-10-28T00:00Z', score: '114-102', gameResult: 'W', opponent: { abbreviation: 'UTAH' } },
      },
      seasonTypes: [
        {
          displayName: '2025-26 Regular Season',
          categories: [
            {
              events: [
                { eventId: '801', stats: ['36', '11-20', '4-9', '7', '9', '2', '0', '2', '33'] },
                { eventId: '802', stats: ['34', '8-19', '2-8', '5', '7', '1', '0', '4', '22'] },
                { eventId: '803', stats: ['37', '13-24', '5-10', '10', '12', '1', '1', '3', '37'] },
                { eventId: '804', stats: ['35', '10-18', '3-7', '8', '9', '1', '0', '2', '30'] },
                { eventId: '805', stats: ['33', '9-17', '2-6', '6', '8', '0', '0', '3', '25'] },
              ],
            },
          ],
        },
      ],
    };

    const games = parseEspnOpponentGameLogs([season2027, season2026], 'UTA', 6);
    assert.equal(games.length, 6);
    assert.ok(games.every((g) => g.opponent === 'UTA'));
    // Chronological order: oldest (804) -> newest (901), skipping 805 beyond cap of 6 and skipping DEN (902)
    assert.deepEqual(
      games.map((g) => g.gameId),
      ['espn-804', 'espn-803', 'espn-802', 'espn-801', 'espn-903', 'espn-901']
    );
    assert.equal(games[5].pts, 28);
    assert.equal(games[5].home, true);
    assert.match(games[5].date, /'26$/);
  });

  it('detects back-to-back games accurately across NBA Eastern Time tipoffs and extracts player +/- maps', () => {
    // Game 1: Dec 4 10:00 PM ET (2026-12-05T03:00:00Z)
    // Game 2: Dec 5 7:30 PM ET  (2026-12-06T00:30:00Z) -> consecutive ET days = Back-to-Back (0 days rest)!
    // Game 3: Dec 7 8:00 PM ET  (2026-12-08T01:00:00Z) -> 2 calendar days later = 1 day rest (not B2B)
    const base = {
      date: 'Dec 4',
      opponent: 'DEN',
      home: true,
      result: 'W' as const,
      score: '115-108',
      min: 35,
      pts: 30,
      reb: 8,
      ast: 7,
      stl: 1,
      blk: 0,
      tov: 2,
      fgm: 11,
      fga: 21,
      tpm: 3,
      tpa: 8,
      plusMinus: 7,
    };

    const annotated = annotateBackToBackGames([
      { ...base, gameId: 'g1', gameDateIso: '2026-12-05T03:00:00.000+00:00' },
      { ...base, gameId: 'g2', gameDateIso: '2026-12-06T00:30:00.000+00:00' },
      { ...base, gameId: 'g3', gameDateIso: '2026-12-08T01:00:00.000+00:00' },
    ]);

    assert.equal(annotated[0].isBackToBack, false);
    assert.equal(annotated[0].daysRest, null);
    assert.equal(annotated[1].isBackToBack, true);
    assert.equal(annotated[1].daysRest, 0);
    assert.equal(annotated[2].isBackToBack, false);
    assert.equal(annotated[2].daysRest, 1);

    const pmMap = extractPlayerPlusMinusMap({
      boxscore: {
        players: [
          {
            team: { abbreviation: 'LAL' },
            statistics: [
              {
                keys: ['minutes', 'points', 'plusMinus'],
                athletes: [
                  { athlete: { id: '3945274' }, didNotPlay: false, stats: ['37', '34', '+12'] },
                  { athlete: { id: '1966' }, didNotPlay: false, stats: ['35', '25', '-4'] },
                  { athlete: { id: '9999' }, didNotPlay: true, stats: [] },
                ],
              },
            ],
          },
        ],
      },
    });

    assert.equal(pmMap['3945274'], 12);
    assert.equal(pmMap['1966'], -4);
    assert.equal(pmMap['9999'], undefined);
  });

  it('ignores Play In Regular Season and Preseason while capturing games played on prior teams across seasons', () => {
    const names = [
      'minutes',
      'fieldGoalsMade-fieldGoalsAttempted',
      'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
      'totalRebounds',
      'assists',
      'steals',
      'blocks',
      'turnovers',
      'points',
    ];

    // Season with Play-In listed BEFORE Regular Season (the exact ESPN ordering that used to drop Regular Season)
    const season2025 = {
      names,
      events: {
        'playin-1': {
          atVs: 'vs',
          gameDate: '2025-04-16T00:00Z',
          score: '105-98',
          gameResult: 'W',
          team: { abbreviation: 'DAL' },
          opponent: { abbreviation: 'SAC' },
        },
        'reg-25-a': {
          atVs: 'vs',
          gameDate: '2025-04-01T00:00Z',
          score: '113-109',
          gameResult: 'W',
          team: { abbreviation: 'DAL' },
          opponent: { abbreviation: 'BKN' },
        },
        'reg-25-b': {
          atVs: '@',
          gameDate: '2025-03-24T00:00Z',
          score: '120-101',
          gameResult: 'W',
          team: { abbreviation: 'DAL' },
          opponent: { abbreviation: 'BKN' },
        },
        'pre-25': {
          atVs: 'vs',
          gameDate: '2024-10-10T00:00Z',
          score: '110-100',
          gameResult: 'W',
          team: { abbreviation: 'LAL' },
          opponent: { abbreviation: 'BKN' },
        },
      },
      seasonTypes: [
        {
          displayName: '2024-25 Play In Regular Season',
          categories: [
            {
              events: [{ eventId: 'playin-1', stats: ['35', '10-20', '1-3', '10', '3', '1', '2', '2', '24'] }],
            },
          ],
        },
        {
          displayName: '2024-25 Regular Season',
          categories: [
            {
              events: [
                { eventId: 'reg-25-a', stats: ['34', '11-21', '1-4', '12', '4', '1', '3', '2', '28'] },
                { eventId: 'reg-25-b', stats: ['32', '9-17', '0-2', '11', '3', '2', '2', '1', '22'] },
              ],
            },
          ],
        },
        {
          displayName: '2024-25 Preseason',
          categories: [
            {
              events: [{ eventId: 'pre-25', stats: ['20', '6-10', '0-1', '6', '1', '0', '1', '1', '14'] }],
            },
          ],
        },
      ],
    };

    // Earlier season on a different team (LAL), also with Play-In listed before Regular Season
    const season2024 = {
      names,
      events: {
        'playin-24': {
          atVs: '@',
          gameDate: '2024-04-16T00:00Z',
          score: '110-106',
          gameResult: 'W',
          team: { abbreviation: 'LAL' },
          opponent: { abbreviation: 'NO' },
        },
        'reg-24-a': {
          atVs: '@',
          gameDate: '2024-03-31T00:00Z',
          score: '116-104',
          gameResult: 'W',
          team: { abbreviation: 'LAL' },
          opponent: { abbreviation: 'BKN' },
        },
        'reg-24-b': {
          atVs: 'vs',
          gameDate: '2024-01-20T00:00Z',
          score: '130-112',
          gameResult: 'L',
          team: { abbreviation: 'LAL' },
          opponent: { abbreviation: 'BKN' },
        },
      },
      seasonTypes: [
        {
          displayName: '2023-24 Play In Regular Season',
          categories: [
            {
              events: [{ eventId: 'playin-24', stats: ['38', '8-16', '0-1', '15', '2', '1', '3', '2', '20'] }],
            },
          ],
        },
        {
          displayName: '2023-24 Regular Season',
          categories: [
            {
              events: [
                { eventId: 'reg-24-a', stats: ['36', '9-15', '1-2', '14', '3', '1', '3', '2', '24'] },
                { eventId: 'reg-24-b', stats: ['35', '10-19', '0-2', '12', '4', '1', '2', '3', '26'] },
              ],
            },
          ],
        },
      ],
    };

    const games = parseEspnOpponentGameLogs([season2025, season2024], 'BKN', 6);
    assert.equal(games.length, 4);
    assert.deepEqual(
      games.map((g) => `${g.gameId}:${g.team}`),
      ['espn-reg-24-b:LAL', 'espn-reg-24-a:LAL', 'espn-reg-25-b:DAL', 'espn-reg-25-a:DAL']
    );

    // Preseason-only log should not emit preseason games
    const preseasonOnly = {
      names,
      events: {
        'pre-only': {
          atVs: 'vs',
          gameDate: '2026-10-12T00:00Z',
          score: '131-122',
          gameResult: 'W',
          team: { abbreviation: 'WSH' },
          opponent: { abbreviation: 'BKN' },
        },
      },
      seasonTypes: [
        {
          displayName: '2026-27 Preseason',
          categories: [
            {
              events: [{ eventId: 'pre-only', stats: ['22', '5-12', '2-5', '2', '7', '1', '0', '2', '15'] }],
            },
          ],
        },
      ],
    };
    assert.equal(parseEspnOpponentGameLogs([preseasonOnly], 'BKN', 6).length, 0);

    // Fallback split summary from prior-team games
    const fallbackSplit = buildOpponentSplitFromRecentGames(games, '6583', 'BKN');
    assert.equal(fallbackSplit.hasHistory, true);
    assert.equal(fallbackSplit.gamesPlayed, 4);
    assert.equal(fallbackSplit.ppg, 25.0);
    assert.equal(fallbackSplit.recentGames?.length, 4);
  });

  it('sanitizes broadcast labels to remove NBA verbiage', () => {
    assert.equal(sanitizeBroadcastLabel('NBA League Pass'), 'League Pass');
    assert.equal(sanitizeBroadcastLabel('NBA TV'), 'League TV');
    assert.equal(sanitizeBroadcastLabel('ESPN'), 'ESPN');
    assert.equal(sanitizeBroadcastLabel(''), 'League Pass');
    assert.equal(sanitizeBroadcastLabel(undefined), 'League Pass');
  });
});
