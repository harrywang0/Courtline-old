import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { NBA_PLAYERS } from './src/data/nbaPlayers';
import {
  buildOpponentSplitFromRecentGames,
  extractPlayerPlusMinusMap,
  filterScoreboardEventsForDate,
  formatNbaEasternDateParam,
  normalizeEspnTeamCode,
  parseEspnAthleteGameLog,
  parseEspnAthleteStats,
  parseEspnByAthleteResponse,
  parseEspnGameSummary,
  parseEspnOpponentGameLogs,
  parseEspnOpponentSplits,
  parseEspnScoreboardEvents,
  parseEspnTeamNextMatchup,
  toEspnScheduleTeamSlug,
  type EspnAthleteSplitsResponse,
  type EspnAthleteStatsResponse,
  type EspnByAthleteResponse,
  type EspnGameLogResponse,
  type EspnGameSummaryResponse,
  type EspnScoreboardEvent,
  type EspnTeamScheduleResponse,
} from './src/utils/espnParsers';
import type { NBAPlayer } from './src/types/nba';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface CacheEntry<T> {
  fetchedAt: number;
  payload: T;
}

const SCOREBOARD_TTL_MS = 20_000;
const PLAYERS_TTL_MS = 10 * 60_000;
const PLAYER_DETAIL_TTL_MS = 5 * 60_000;
const GAME_BOXSCORE_TTL_MS = 25_000;
const EVENT_PLUS_MINUS_TTL_MS = 6 * 60 * 60_000;
const TEAM_NEXT_GAME_TTL_MS = 5 * 60_000;
const OPPONENT_SPLIT_TTL_MS = 15 * 60_000;

const scoreboardCache = new Map<string, CacheEntry<unknown>>();
let playersCache: CacheEntry<unknown> | null = null;
const playerDetailCache = new Map<string, CacheEntry<unknown>>();
const gameSummaryCache = new Map<string, CacheEntry<unknown>>();
const eventPlusMinusCache = new Map<string, CacheEntry<Record<string, number>>>();
const teamNextGameCache = new Map<string, CacheEntry<unknown>>();
const opponentSplitCache = new Map<string, CacheEntry<unknown>>();

const curatedById = new Map<string, NBAPlayer>(NBA_PLAYERS.map((p) => [p.id, p]));

async function getEventPlusMinusMap(eventId: string): Promise<Record<string, number> | null> {
  const now = Date.now();
  const cached = eventPlusMinusCache.get(eventId);
  if (cached && now - cached.fetchedAt < EVENT_PLUS_MINUS_TTL_MS) {
    return cached.payload;
  }
  try {
    const summaryRaw = await fetchJsonWithTimeout<EspnGameSummaryResponse>(
      `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`,
      3500
    );
    const pmMap = extractPlayerPlusMinusMap(summaryRaw);
    eventPlusMinusCache.set(eventId, { fetchedAt: now, payload: pmMap });
    return pmMap;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === 'production';

  // 1. Live NBA Scoreboard (today's games only — never show yesterday's games)
  app.get('/api/nba/scoreboard', async (req, res) => {
    const requestedDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateParam = /^\d{8}$/.test(requestedDate)
      ? requestedDate
      : formatNbaEasternDateParam(new Date());

    const now = Date.now();
    const cached = scoreboardCache.get(dateParam);
    if (cached && now - cached.fetchedAt < SCOREBOARD_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    try {
      const todayData = await fetchJsonWithTimeout<{ events?: EspnScoreboardEvent[] }>(
        `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dateParam}`,
        5000
      );
      const validEvents = filterScoreboardEventsForDate(todayData.events ?? [], dateParam);
      const games = parseEspnScoreboardEvents(validEvents);

      const payload = {
        source: 'espn' as const,
        date: dateParam,
        fetchedAt: new Date().toISOString(),
        games,
      };
      scoreboardCache.set(dateParam, { fetchedAt: now, payload });
      res.json(payload);
    } catch {
      res.json({
        source: 'fallback',
        date: dateParam,
        fetchedAt: new Date().toISOString(),
        games: [],
      });
    }
  });

  // 2. All Active NBA Players (~490+ players) with live current-season ESPN stats
  app.get('/api/nba/players', async (_req, res) => {
    const now = Date.now();
    if (playersCache && now - playersCache.fetchedAt < PLAYERS_TTL_MS) {
      res.json(playersCache.payload);
      return;
    }

    try {
      const raw = await fetchJsonWithTimeout<EspnByAthleteResponse>(
        'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&page=1&limit=500&sort=offensive.avgPoints:desc',
        8000
      );
      const parsed = parseEspnByAthleteResponse(raw, curatedById);
      if (parsed.players.length === 0) {
        throw new Error('Empty ESPN athlete response');
      }
      const payload = {
        source: 'espn' as const,
        season: parsed.season,
        totalCount: parsed.players.length,
        fetchedAt: new Date().toISOString(),
        players: parsed.players,
      };
      playersCache = { fetchedAt: now, payload };
      res.json(payload);
    } catch {
      res.json({
        source: 'fallback' as const,
        season: '2025-26',
        totalCount: NBA_PLAYERS.length,
        fetchedAt: new Date().toISOString(),
        players: NBA_PLAYERS,
      });
    }
  });

  // 3. Individual Player Multi-Season History & Recent Game Logs
  app.get('/api/nba/player/:espnId', async (req, res) => {
    const espnId = req.params.espnId;
    if (!/^\d{1,12}$/.test(espnId)) {
      res.status(400).json({ error: 'Invalid ESPN player identifier' });
      return;
    }

    const now = Date.now();
    const cached = playerDetailCache.get(espnId);
    if (cached && now - cached.fetchedAt < PLAYER_DETAIL_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    try {
      const [statsRaw, gamelogRaw] = await Promise.all([
        fetchJsonWithTimeout<EspnAthleteStatsResponse>(
          `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/stats`,
          6000
        ),
        fetchJsonWithTimeout<EspnGameLogResponse>(
          `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/gamelog`,
          6000
        ).catch(() => ({}) as EspnGameLogResponse),
      ]);

      const statsParsed = parseEspnAthleteStats(statsRaw);
      let logParsed = parseEspnAthleteGameLog(gamelogRaw, undefined, 20);

      // If current season has fewer than 20 games played, top up from the previous regular season
      if (logParsed.last20.length < 20) {
        const latestSeasonYear =
          Number(statsParsed.history[statsParsed.history.length - 1]?.season?.slice(0, 4)) + 1 ||
          2027;
        const prevSeasonParam = latestSeasonYear - 1;
        const prevRaw = await fetchJsonWithTimeout<EspnGameLogResponse>(
          `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/gamelog?season=${prevSeasonParam}`,
          5000
        ).catch(() => undefined);
        if (prevRaw) {
          logParsed = parseEspnAthleteGameLog(gamelogRaw, prevRaw, 20);
        }
      }

      // Hydrate exact per-game +/- from cached ESPN game boxscore summaries
      const hydratedLast20 = await Promise.all(
        logParsed.last20.map(async (entry) => {
          const eventMatch = entry.gameId.match(/^espn-(\d+)$/);
          if (!eventMatch) return entry;
          const pmMap = await getEventPlusMinusMap(eventMatch[1]);
          if (pmMap && pmMap[espnId] !== undefined) {
            return { ...entry, plusMinus: pmMap[espnId] };
          }
          return entry;
        })
      );
      const hydratedLast10 = hydratedLast20.slice(-10);

      const payload = {
        source: 'espn' as const,
        espnId,
        fetchedAt: new Date().toISOString(),
        history: statsParsed.history,
        careerStats: statsParsed.careerStats,
        careerPointsTotal: statsParsed.careerPointsTotal,
        last20: hydratedLast20,
        last10: hydratedLast10,
        seasonHighPts: logParsed.seasonHighPts,
      };
      playerDetailCache.set(espnId, { fetchedAt: now, payload });
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Unable to load player history from ESPN right now' });
    }
  });

  // 4. Individual Game Real-Time / Final Box Score
  app.get('/api/nba/game/:espnEventId', async (req, res) => {
    const espnEventId = req.params.espnEventId;
    if (!/^\d{1,14}$/.test(espnEventId)) {
      res.status(400).json({ error: 'Invalid ESPN game identifier' });
      return;
    }

    const now = Date.now();
    const cached = gameSummaryCache.get(espnEventId);
    if (cached && now - cached.fetchedAt < GAME_BOXSCORE_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    try {
      const summaryRaw = await fetchJsonWithTimeout<EspnGameSummaryResponse>(
        `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${espnEventId}`,
        6000
      );
      const payload = parseEspnGameSummary(summaryRaw, espnEventId);
      eventPlusMinusCache.set(espnEventId, {
        fetchedAt: now,
        payload: extractPlayerPlusMinusMap(summaryRaw),
      });
      gameSummaryCache.set(espnEventId, { fetchedAt: now, payload });
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Unable to load box score from ESPN right now' });
    }
  });

  // 5. Team's Current Live or Next Upcoming Matchup from ESPN Schedule
  app.get('/api/nba/team/:teamCode/next-game', async (req, res) => {
    const rawCode = req.params.teamCode;
    if (!/^[A-Za-z]{2,4}$/.test(rawCode)) {
      res.status(400).json({ error: 'Invalid NBA team code' });
      return;
    }
    const normCode = normalizeEspnTeamCode(rawCode);
    const now = Date.now();
    const cached = teamNextGameCache.get(normCode);
    if (cached && now - cached.fetchedAt < TEAM_NEXT_GAME_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    try {
      const slug = toEspnScheduleTeamSlug(normCode);
      const scheduleRaw = await fetchJsonWithTimeout<EspnTeamScheduleResponse>(
        `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${slug}/schedule`,
        6000
      );
      const matchup = parseEspnTeamNextMatchup(scheduleRaw, normCode);
      const payload = { source: 'espn' as const, matchup };
      teamNextGameCache.set(normCode, { fetchedAt: now, payload });
      res.json(payload);
    } catch {
      res.json({ source: 'fallback' as const, matchup: null });
    }
  });

  // 6. Player Multi-Season Historical Splits vs Specific Opponent Team
  app.get('/api/nba/player/:espnId/vs/:opponent', async (req, res) => {
    const { espnId, opponent } = req.params;
    if (!/^\d{1,12}$/.test(espnId) || !/^[A-Za-z]{2,4}$/.test(opponent)) {
      res.status(400).json({ error: 'Invalid player or opponent identifier' });
      return;
    }

    const normOpp = normalizeEspnTeamCode(opponent);
    const cacheKey = `${espnId}:${normOpp}`;
    const now = Date.now();
    const cached = opponentSplitCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < OPPONENT_SPLIT_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    try {
      const currentRaw = await fetchJsonWithTimeout<EspnAthleteSplitsResponse>(
        `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/splits`,
        6000
      );

      const seasonFilter = (currentRaw.filters ?? []).find((f) => f.name === 'season');
      const currentYearVal = seasonFilter?.value ?? '2027';
      const allCareerSeasonOptions = (seasonFilter?.options ?? []).filter((o) => Boolean(o.value));
      const seasonOptions = allCareerSeasonOptions.slice(0, 5);
      const currentOption = allCareerSeasonOptions.find((o) => o.value === currentYearVal);
      const currentLabel = currentOption?.displayValue ?? '2026-27';

      const priorOptions = seasonOptions
        .filter((o) => o.value && o.value !== currentYearVal)
        .slice(0, 4);

      const priorResults = await Promise.all(
        priorOptions.map(async (opt) => {
          try {
            const raw = await fetchJsonWithTimeout<EspnAthleteSplitsResponse>(
              `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/splits?season=${encodeURIComponent(opt.value!)}`,
              5500
            );
            return { seasonLabel: opt.displayValue ?? String(opt.value), raw };
          } catch {
            return null;
          }
        })
      );

      const allSeasons: { seasonLabel: string; raw: EspnAthleteSplitsResponse }[] = [
        { seasonLabel: currentLabel, raw: currentRaw },
        ...priorResults.filter(
          (item): item is { seasonLabel: string; raw: EspnAthleteSplitsResponse } => item !== null
        ),
      ];

      let split = parseEspnOpponentSplits(allSeasons, espnId, normOpp);

      // Build ordered list of all career NBA season year values (newest -> oldest) so we include
      // games played against normOpp even while the player was on a different team in earlier seasons.
      const careerYearVals: string[] = [];
      const seenCareerYears = new Set<string>();
      for (const opt of allCareerSeasonOptions) {
        if (opt.value && !seenCareerYears.has(opt.value)) {
          seenCareerYears.add(opt.value);
          careerYearVals.push(opt.value);
        }
      }
      if (currentYearVal && !seenCareerYears.has(currentYearVal)) {
        seenCareerYears.add(currentYearVal);
        careerYearVals.unshift(currentYearVal);
      }

      const labelToYearVal = new Map<string, string>();
      for (const opt of allCareerSeasonOptions) {
        if (opt.displayValue && opt.value) {
          labelToYearVal.set(opt.displayValue, opt.value);
        }
      }
      if (currentLabel && currentYearVal) {
        labelToYearVal.set(currentLabel, currentYearVal);
      }

      const fetchSeasonGameLog = async (yearVal: string): Promise<EspnGameLogResponse | null> => {
        const url = `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/gamelog?season=${encodeURIComponent(yearVal)}`;
        try {
          return await fetchJsonWithTimeout<EspnGameLogResponse>(url, 5500);
        } catch {
          return null;
        }
      };

      // Pass 1: Fetch game logs for the newest seasons where the 5-season splits already show games vs normOpp
      const fetchedYears = new Set<string>();
      const collectedLogs: EspnGameLogResponse[] = [];
      const initialYearVals: string[] = [];
      if (split.hasHistory && split.bySeason.length > 0) {
        const seasonsNewestFirst = [...split.bySeason].reverse();
        let neededGp = 0;
        for (const s of seasonsNewestFirst) {
          const yearVal = labelToYearVal.get(s.season);
          if (!yearVal || fetchedYears.has(yearVal)) continue;
          fetchedYears.add(yearVal);
          initialYearVals.push(yearVal);
          neededGp += s.gp;
          if (neededGp >= 6) break;
        }
      }

      if (initialYearVals.length > 0) {
        const firstBatch = await Promise.all(initialYearVals.map(fetchSeasonGameLog));
        for (const r of firstBatch) {
          if (r) collectedLogs.push(r);
        }
      }

      let recentGames = parseEspnOpponentGameLogs(collectedLogs, normOpp, 6);

      // Pass 2: If fewer than 6 games found (e.g., player played FOR this opponent in recent years,
      // changed conferences/teams, or missed games), walk any remaining split seasons with meetings
      // and then older career seasons in batches until 6 games are gathered.
      if (recentGames.length < 6) {
        const splitSeasonsWithGames = new Set<string>(
          split.bySeason
            .map((s) => labelToYearVal.get(s.season))
            .filter((v): v is string => Boolean(v))
        );
        const splitCheckedYears = new Set<string>([
          currentYearVal,
          ...priorOptions.map((o) => o.value!).filter(Boolean),
        ]);
        const remainingYearVals = careerYearVals.filter((yr) => {
          if (fetchedYears.has(yr)) return false;
          if (splitSeasonsWithGames.has(yr)) return true;
          if (splitCheckedYears.has(yr)) {
            const opt = seasonOptions.find((o) => o.value === yr);
            const label = opt?.displayValue;
            const splitSucceeded = allSeasons.some((s) => s.seasonLabel === label);
            return !splitSucceeded;
          }
          return true;
        });

        const BATCH_SIZE = 4;
        for (let i = 0; i < remainingYearVals.length && recentGames.length < 6; i += BATCH_SIZE) {
          const batchYears = remainingYearVals.slice(i, i + BATCH_SIZE);
          const batchLogs = await Promise.all(batchYears.map(fetchSeasonGameLog));
          for (const r of batchLogs) {
            if (r) collectedLogs.push(r);
          }
          recentGames = parseEspnOpponentGameLogs(collectedLogs, normOpp, 6);
        }
      }

      if (!split.hasHistory && recentGames.length > 0) {
        split = buildOpponentSplitFromRecentGames(recentGames, espnId, normOpp);
      } else {
        split.recentGames = recentGames;
      }

      opponentSplitCache.set(cacheKey, { fetchedAt: now, payload: split });
      res.json(split);
    } catch {
      res.status(502).json({ error: 'Unable to load opponent splits from ESPN right now' });
    }
  });

  const httpServer = http.createServer(app);

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      // Vite 8's /@vite/client still creates a WebSocket transport on port 24678 even when
      // hmr: false, causing WebSocket connection errors behind proxies. Swap the transport
      // with a synchronous no-op so transport.connect() succeeds (preventing SendBeforeConnectError
      // from dev plugins like vite-plugin-pwa) while keeping all client exports intact.
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) return next();
          const patched = transformed.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
          );
          res
            .status(200)
            .set({ 'Content-Type': 'application/javascript; charset=utf-8' })
            .end(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) return next();
      try {
        const htmlPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(htmlPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Courtline server listening on http://localhost:${port}`);
  });
}

startServer();
