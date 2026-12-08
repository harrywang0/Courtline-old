import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { NBA_PLAYERS } from './src/data/nbaPlayers';
import {
  normalizeEspnTeamCode,
  parseEspnAthleteGameLog,
  parseEspnAthleteStats,
  parseEspnByAthleteResponse,
  parseEspnGameSummary,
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
const TEAM_NEXT_GAME_TTL_MS = 5 * 60_000;
const OPPONENT_SPLIT_TTL_MS = 15 * 60_000;

let scoreboardCache: CacheEntry<unknown> | null = null;
let playersCache: CacheEntry<unknown> | null = null;
const playerDetailCache = new Map<string, CacheEntry<unknown>>();
const gameSummaryCache = new Map<string, CacheEntry<unknown>>();
const teamNextGameCache = new Map<string, CacheEntry<unknown>>();
const opponentSplitCache = new Map<string, CacheEntry<unknown>>();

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

function formatEspnDateParam(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === 'production';

  // 1. Live NBA Scoreboard (today's slate + yesterday's verified ESPN finals if no live/final yet today)
  app.get('/api/nba/scoreboard', async (_req, res) => {
    const now = Date.now();
    if (scoreboardCache && now - scoreboardCache.fetchedAt < SCOREBOARD_TTL_MS) {
      res.json(scoreboardCache.payload);
      return;
    }

    try {
      const todayData = await fetchJsonWithTimeout<{ events?: EspnScoreboardEvent[] }>(
        'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard',
        5000
      );
      let games = parseEspnScoreboardEvents(todayData.events ?? []);

      const hasActiveOrCompleted = games.some(
        (g) => g.status === 'live' || g.status === 'final'
      );

      if (!hasActiveOrCompleted) {
        try {
          const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
          const yParam = formatEspnDateParam(yesterday);
          const yData = await fetchJsonWithTimeout<{ events?: EspnScoreboardEvent[] }>(
            `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${yParam}`,
            4500
          );
          const yGames = parseEspnScoreboardEvents(yData.events ?? [], 'Last Night');
          const seen = new Set(games.map((g) => g.id));
          games = [...games, ...yGames.filter((g) => !seen.has(g.id))].slice(0, 12);
        } catch {
          // Proceed with today's ESPN slate only
        }
      }

      const payload = {
        source: games.length > 0 ? 'espn' : 'fallback',
        fetchedAt: new Date().toISOString(),
        games,
      };
      scoreboardCache = { fetchedAt: now, payload };
      res.json(payload);
    } catch {
      res.json({
        source: 'fallback',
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

      const payload = {
        source: 'espn' as const,
        espnId,
        fetchedAt: new Date().toISOString(),
        history: statsParsed.history,
        careerStats: statsParsed.careerStats,
        careerPointsTotal: statsParsed.careerPointsTotal,
        last20: logParsed.last20,
        last10: logParsed.last10,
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
      const seasonOptions = (seasonFilter?.options ?? []).slice(0, 5);
      const currentOption = seasonOptions.find((o) => o.value === currentYearVal);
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

      const split = parseEspnOpponentSplits(allSeasons, espnId, normOpp);
      opponentSplitCache.set(cacheKey, { fetchedAt: now, payload: split });
      res.json(split);
    } catch {
      res.status(502).json({ error: 'Unable to load opponent splits from ESPN right now' });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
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

  app.listen(port, '0.0.0.0', () => {
    console.log(`Courtline server listening on http://localhost:${port}`);
  });
}

startServer();
