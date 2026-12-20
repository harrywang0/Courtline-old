import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NBA_PLAYERS, FALLBACK_SEASON_LABEL } from './src/data/nbaPlayers';
import {
  buildOpponentSplitFromRecentGames,
  extractPlayerPlusMinusMap,
  filterScoreboardEventsForDate,
  formatNbaEasternDateParam,
  isEspnSummaryFinal,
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
import { getNbaSeason, isValidEspnDateParam } from './src/utils/nbaSeason';
import {
  createCachedLoader,
  createRateLimiter,
  envInt,
  mapLimit,
  parseTrustProxy,
  securityHeaders,
} from './server/infra';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCOREBOARD_TTL_MS = 20_000;
const PLAYERS_TTL_MS = 10 * 60_000;
const PLAYER_DETAIL_TTL_MS = 5 * 60_000;
const GAME_BOXSCORE_TTL_MS = 25_000;
const FINAL_GAME_BOXSCORE_TTL_MS = 10 * 60_000;
const LIVE_PLUS_MINUS_TTL_MS = 30_000;
const FINAL_PLUS_MINUS_TTL_MS = 6 * 60 * 60_000;
const TEAM_NEXT_GAME_TTL_MS = 5 * 60_000;
const OPPONENT_SPLIT_TTL_MS = 15 * 60_000;

// After an upstream failure, answer from the remembered failure for this long instead of retrying
const UPSTREAM_FAILURE_COOLDOWN_MS = 15_000;
const PLUS_MINUS_FAILURE_COOLDOWN_MS = 60_000;
// Concurrent ESPN box-score lookups allowed per player-detail request
const BOXSCORE_CONCURRENCY = 4;

// Every cache is bounded: ids come from the URL, so an unbounded Map is a memory leak waiting for a scanner.
// Each loader also shares one upstream request between concurrent callers for the same key.
const scoreboardLoader = createCachedLoader<object>({
  maxEntries: 60,
  ttlMs: SCOREBOARD_TTL_MS,
  failTtlMs: UPSTREAM_FAILURE_COOLDOWN_MS,
});
const playersLoader = createCachedLoader<object>({
  maxEntries: 4,
  ttlMs: PLAYERS_TTL_MS,
  failTtlMs: UPSTREAM_FAILURE_COOLDOWN_MS,
});
const playerDetailLoader = createCachedLoader<object>({
  maxEntries: 500,
  ttlMs: PLAYER_DETAIL_TTL_MS,
  failTtlMs: UPSTREAM_FAILURE_COOLDOWN_MS,
});
// `final` decides how long a box score may be reused: a finished game never changes, a live one does.
interface CachedBoxScore {
  payload: object;
  final: boolean;
}
const gameSummaryLoader = createCachedLoader<CachedBoxScore>({
  maxEntries: 300,
  ttlMs: (v) => (v.final ? FINAL_GAME_BOXSCORE_TTL_MS : GAME_BOXSCORE_TTL_MS),
  failTtlMs: UPSTREAM_FAILURE_COOLDOWN_MS,
});
interface CachedPlusMinus {
  map: Record<string, number>;
  final: boolean;
}
const eventPlusMinusLoader = createCachedLoader<CachedPlusMinus>({
  maxEntries: 2000,
  ttlMs: (v) => (v.final ? FINAL_PLUS_MINUS_TTL_MS : LIVE_PLUS_MINUS_TTL_MS),
  failTtlMs: PLUS_MINUS_FAILURE_COOLDOWN_MS,
});
const teamNextGameLoader = createCachedLoader<object>({
  maxEntries: 64,
  ttlMs: TEAM_NEXT_GAME_TTL_MS,
  failTtlMs: UPSTREAM_FAILURE_COOLDOWN_MS,
});
const opponentSplitLoader = createCachedLoader<object>({
  maxEntries: 500,
  ttlMs: OPPONENT_SPLIT_TTL_MS,
  failTtlMs: UPSTREAM_FAILURE_COOLDOWN_MS,
});

const curatedById = new Map<string, NBAPlayer>(NBA_PLAYERS.map((p) => [p.id, p]));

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

async function getEventPlusMinusMap(eventId: string): Promise<Record<string, number> | null> {
  try {
    const entry = await eventPlusMinusLoader.load(eventId, async () => {
      const summaryRaw = await fetchJsonWithTimeout<EspnGameSummaryResponse>(
        `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`,
        3500
      );
      return { map: extractPlayerPlusMinusMap(summaryRaw), final: isEspnSummaryFinal(summaryRaw) };
    });
    return entry.map;
  } catch {
    return null;
  }
}

async function loadPlayerDetail(espnId: string) {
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

  // If current season has fewer than 20 games played, top up from the previous regular season.
  // "Previous" is relative to the league's current season (what the default game log returns), not to the
  // player's latest season on record: for a player who hasn't played yet this season, that would skip
  // straight past last season.
  if (logParsed.last20.length < 20) {
    const prevSeasonParam = getNbaSeason().endYear - 1;
    const prevRaw = await fetchJsonWithTimeout<EspnGameLogResponse>(
      `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/gamelog?season=${prevSeasonParam}`,
      5000
    ).catch(() => undefined);
    if (prevRaw) {
      logParsed = parseEspnAthleteGameLog(gamelogRaw, prevRaw, 20);
    }
  }

  // Hydrate exact per-game +/- from cached ESPN game boxscore summaries. A few lookups at a time,
  // so one page view can't fan out ~20 simultaneous requests to ESPN.
  const hydratedLast20 = await mapLimit(logParsed.last20, BOXSCORE_CONCURRENCY, async (entry) => {
    const eventMatch = entry.gameId.match(/^espn-(\d+)$/);
    if (!eventMatch) return entry;
    const pmMap = await getEventPlusMinusMap(eventMatch[1]);
    if (pmMap && pmMap[espnId] !== undefined) {
      return { ...entry, plusMinus: pmMap[espnId] };
    }
    return entry;
  });
  const hydratedLast10 = hydratedLast20.slice(-10);

  return {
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
}

async function loadOpponentSplit(espnId: string, normOpp: string) {
  const currentRaw = await fetchJsonWithTimeout<EspnAthleteSplitsResponse>(
    `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${espnId}/splits`,
    6000
  );

  const seasonFilter = (currentRaw.filters ?? []).find((f) => f.name === 'season');
  const fallbackSeason = getNbaSeason();
  const currentYearVal = seasonFilter?.value ?? String(fallbackSeason.endYear);
  const allCareerSeasonOptions = (seasonFilter?.options ?? []).filter((o) => Boolean(o.value));
  const seasonOptions = allCareerSeasonOptions.slice(0, 5);
  const currentOption = allCareerSeasonOptions.find((o) => o.value === currentYearVal);
  const currentLabel = currentOption?.displayValue ?? fallbackSeason.label;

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

  return split;
}

type AsyncHandler = (req: express.Request, res: express.Response) => Promise<void>;

/** Express 4 ignores rejected promises from async handlers; forward them to the error handler instead. */
const route =
  (handler: AsyncHandler): express.RequestHandler =>
  (req, res, next) => {
    handler(req, res).catch(next);
  };

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.use(securityHeaders(isProd));
  // req.ip (used for rate limiting) is only the real client when this matches the deployment. See parseTrustProxy.
  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY, isProd));

  // Per-client limits. The "heavy" routes fan out to many upstream ESPN requests each.
  const apiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: envInt(process.env.RATE_LIMIT_PER_MIN, 120),
  });
  const heavyLimiter = createRateLimiter({
    windowMs: 60_000,
    max: envInt(process.env.RATE_LIMIT_HEAVY_PER_MIN, 30),
  });
  app.use('/api', apiLimiter);

  // 1. Live NBA Scoreboard. The default day is computed in US Eastern time here, not by the browser.
  app.get(
    '/api/nba/scoreboard',
    route(async (req, res) => {
      const requestedDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      if (requestedDate && !isValidEspnDateParam(requestedDate)) {
        res.status(400).json({ error: 'Invalid date; expected a real calendar date as YYYYMMDD' });
        return;
      }
      const dateParam = requestedDate || formatNbaEasternDateParam(new Date());

      try {
        const payload = await scoreboardLoader.load(dateParam, async () => {
          const todayData = await fetchJsonWithTimeout<{ events?: EspnScoreboardEvent[] }>(
            `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dateParam}`,
            5000
          );
          const validEvents = filterScoreboardEventsForDate(todayData.events ?? [], dateParam);
          const games = parseEspnScoreboardEvents(validEvents);
          return {
            source: 'espn' as const,
            date: dateParam,
            fetchedAt: new Date().toISOString(),
            games,
          };
        });
        res.json(payload);
      } catch {
        res.json({
          source: 'fallback',
          date: dateParam,
          fetchedAt: new Date().toISOString(),
          games: [],
        });
      }
    })
  );

  // 2. All Active NBA Players (~490+ players) with live current-season ESPN stats
  app.get(
    '/api/nba/players',
    route(async (_req, res) => {
      try {
        const payload = await playersLoader.load('all', async () => {
          const raw = await fetchJsonWithTimeout<EspnByAthleteResponse>(
            'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&page=1&limit=500&sort=offensive.avgPoints:desc',
            8000
          );
          const parsed = parseEspnByAthleteResponse(raw, curatedById);
          if (parsed.players.length === 0) {
            throw new Error('Empty athlete response');
          }
          return {
            source: 'espn' as const,
            season: parsed.season,
            totalCount: parsed.players.length,
            fetchedAt: new Date().toISOString(),
            players: parsed.players,
          };
        });
        res.json(payload);
      } catch {
        res.json({
          source: 'fallback' as const,
          // The bundled players are a snapshot, so say which season the snapshot is from
          season: FALLBACK_SEASON_LABEL,
          totalCount: NBA_PLAYERS.length,
          fetchedAt: new Date().toISOString(),
          players: NBA_PLAYERS,
        });
      }
    })
  );

  // 3. Individual Player Multi-Season History & Recent Game Logs
  app.get(
    '/api/nba/player/:espnId',
    heavyLimiter,
    route(async (req, res) => {
      const espnId = req.params.espnId;
      if (!/^\d{1,12}$/.test(espnId)) {
        res.status(400).json({ error: 'Invalid player identifier' });
        return;
      }
      try {
        res.json(await playerDetailLoader.load(espnId, () => loadPlayerDetail(espnId)));
      } catch {
        res.status(502).json({ error: 'Unable to load player history right now' });
      }
    })
  );

  // 4. Individual Game Real-Time / Final Box Score
  app.get(
    '/api/nba/game/:espnEventId',
    route(async (req, res) => {
      const espnEventId = req.params.espnEventId;
      if (!/^\d{1,14}$/.test(espnEventId)) {
        res.status(400).json({ error: 'Invalid game identifier' });
        return;
      }
      try {
        const entry = await gameSummaryLoader.load(espnEventId, async () => {
          const summaryRaw = await fetchJsonWithTimeout<EspnGameSummaryResponse>(
            `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${espnEventId}`,
            6000
          );
          const final = isEspnSummaryFinal(summaryRaw);
          // Share the +/- with player-detail hydration, with a lifetime that matches the game state
          eventPlusMinusLoader.set(espnEventId, { map: extractPlayerPlusMinusMap(summaryRaw), final });
          return { payload: parseEspnGameSummary(summaryRaw, espnEventId), final };
        });
        res.json(entry.payload);
      } catch {
        res.status(502).json({ error: 'Unable to load box score right now' });
      }
    })
  );

  // 5. Team's Current Live or Next Upcoming Matchup from ESPN Schedule
  app.get(
    '/api/nba/team/:teamCode/next-game',
    route(async (req, res) => {
      const rawCode = req.params.teamCode;
      if (!/^[A-Za-z]{2,4}$/.test(rawCode)) {
        res.status(400).json({ error: 'Invalid team code' });
        return;
      }
      const normCode = normalizeEspnTeamCode(rawCode);
      try {
        const payload = await teamNextGameLoader.load(normCode, async () => {
          const slug = toEspnScheduleTeamSlug(normCode);
          const scheduleRaw = await fetchJsonWithTimeout<EspnTeamScheduleResponse>(
            `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${slug}/schedule`,
            6000
          );
          return { source: 'espn' as const, matchup: parseEspnTeamNextMatchup(scheduleRaw, normCode) };
        });
        res.json(payload);
      } catch {
        res.json({ source: 'fallback' as const, matchup: null });
      }
    })
  );

  // 6. Player Multi-Season Historical Splits vs Specific Opponent Team
  app.get(
    '/api/nba/player/:espnId/vs/:opponent',
    heavyLimiter,
    route(async (req, res) => {
      const { espnId, opponent } = req.params;
      if (!/^\d{1,12}$/.test(espnId) || !/^[A-Za-z]{2,4}$/.test(opponent)) {
        res.status(400).json({ error: 'Invalid player or opponent identifier' });
        return;
      }
      const normOpp = normalizeEspnTeamCode(opponent);
      try {
        res.json(await opponentSplitLoader.load(`${espnId}:${normOpp}`, () => loadOpponentSplit(espnId, normOpp)));
      } catch {
        res.status(502).json({ error: 'Unable to load opponent splits right now' });
      }
    })
  );

  // Anything else under /api is a real 404. Without this it would fall through to the SPA shell below
  // and a mistyped endpoint would come back as "200 OK" with HTML.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const httpServer = http.createServer(app);

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexHtml)) {
      console.error(`Production build not found at ${distDir}. Run "npm run build" before "npm start".`);
      process.exit(1);
    }
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const rel = path.relative(distDir, filePath).split(path.sep).join('/');
          if (rel.startsWith('assets/')) {
            // Vite puts a content hash in these file names, so they never change once deployed
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            // index.html, the service worker and the manifest must be re-checked on every visit, or
            // users get stuck on an old version of the app
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      // A missing file (/old-bundle.js, /favicon.png) is a 404, not a client-side route. Serving the
      // HTML shell for it breaks caches and makes service workers store the wrong thing.
      if (path.extname(req.path)) {
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  } else {
    // Loaded only in development, so production never pays to import Vite
    const { createServer: createViteServer } = await import('vite');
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

  // Last resort for errors that escape a route: keep API clients on JSON and never leak internals
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    if (res.headersSent) return next(err);
    if (req.path.startsWith('/api')) {
      res.status(500).json({ error: 'Internal server error' });
      return;
    }
    res.status(500).type('text/plain').send('Internal server error');
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Courtline server listening on http://localhost:${port}`);
  });
}

startServer();
