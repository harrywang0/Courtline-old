import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Activity, GitCompare, LogOut, Moon, Sun, Users, X } from 'lucide-react';
import { FALLBACK_SEASON_LABEL, INITIAL_LIVE_GAMES, NBA_PLAYERS } from './data/nbaPlayers';
import { auth, googleProvider } from './firebase/firebase';
import {
  clearComparisonsDirty,
  clearLocalUserData,
  DEFAULT_PREFERENCES,
  DEFAULT_SAVED_COMPARISONS,
  deleteCloudComparison,
  getLocalDataOwner,
  isComparisonsDirty,
  isDefaultComparisonId,
  isSlotId,
  loadCloudUserPreferences,
  loadLocalComparisons,
  loadLocalPreferences,
  markComparisonsDirty,
  MAX_CLOUD_COMPARISONS,
  pickFreeSlotId,
  reconcileCloudComparisons,
  saveCloudComparison,
  saveLocalComparisons,
  saveLocalPreferences,
  setLocalDataOwner,
  syncCloudUserPreferences,
} from './firebase/preferencesService';
import type {
  GameBoxScorePayload,
  GameBoxScorePlayer,
  GameLogEntry,
  LiveGame,
  NBAPlayer,
  NextTeamMatchup,
  SavedComparisonPreset,
  SeasonStatLine,
  StatScope,
  UserPreferencesState,
} from './types/nba';
import { NBA_TEAMS } from './data/nbaTeams';
import {
  computeTrueShootingPct,
  estimatePer,
  estimateUsgPct,
  normalizeEspnPosition,
} from './utils/espnParsers';
import {
  advanceLiveSimulationTick,
  findMatchupFromScoreboard,
  sanitizeComparisonName,
  sanitizeFavoritePlayerIds,
} from './utils/nbaAnalytics';
import {
  getNavigationViewKey,
  getSavedViewScrollPosition,
  mergeIncomingRosterWithSelection,
  normalizePlayerLookupName,
  resetViewScrollPosition,
  resolveMatchupFocusPlayer,
  resolveTabNavigation,
  saveViewScrollPosition,
  toggleLockedLiveGame,
  type LiveBoxTeamTab,
  type LiveGameLockState,
} from './utils/navigationState';
import { LiveGameCenter } from './components/LiveGameCenter';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerDirectory } from './components/PlayerDirectory';
import { PWAInstallButton } from './components/PWAInstallButton';

// The Matchup screen and the player profile carry the charting library, so they load only when first opened
const PlayerCompareStudio = lazy(() =>
  import('./components/PlayerCompareStudio').then((m) => ({ default: m.PlayerCompareStudio }))
);
const PlayerDetailModal = lazy(() =>
  import('./components/PlayerDetailModal').then((m) => ({ default: m.PlayerDetailModal }))
);

function ScreenLoading() {
  return (
    <p className="py-10 text-center text-sm font-mono text-slate-500 dark:text-slate-400">Loading...</p>
  );
}

type ActiveTab = 'live' | 'players' | 'compare';

/** "5-12" → [5, 12]; anything else → [0, 0]. */
function parseMadeAttempted(value: string): [number, number] {
  const m = /^(\d+)-(\d+)$/.exec(value.trim());
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
}

interface EspnPlayerDetailResponse {
  source?: string;
  history?: SeasonStatLine[];
  careerStats?: SeasonStatLine | null;
  careerPointsTotal?: number;
  last20?: GameLogEntry[];
  last10?: GameLogEntry[];
  seasonHighPts?: number;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState('Local mode · Sign in for cloud backup');
  const [authError, setAuthError] = useState<string | null>(null);
  // Non-auth load failures, keyed by source so one success doesn't hide another source's failure
  const [dataErrors, setDataErrors] = useState<Record<string, string>>({});
  const reportDataError = useCallback((key: string, message: string) => {
    setDataErrors((prev) => (prev[key] === message ? prev : { ...prev, [key]: message }));
  }, []);
  const clearDataError = useCallback((key: string) => {
    setDataErrors((prev) => {
      if (!(key in prev)) return prev;
      const { [key]: _removed, ...rest } = prev;
      return rest;
    });
  }, []);
  const bannerMessage = authError ?? Object.values(dataErrors)[0] ?? null;

  const [preferences, setPreferences] = useState<UserPreferencesState>(() => loadLocalPreferences());
  const [savedComparisons, setSavedComparisons] = useState<SavedComparisonPreset[]>(() =>
    loadLocalComparisons()
  );

  const [games, setGames] = useState<LiveGame[]>(INITIAL_LIVE_GAMES);
  const [players, setPlayers] = useState<NBAPlayer[]>(NBA_PLAYERS);
  const [seasonLabel, setSeasonLabel] = useState<string>(FALLBACK_SEASON_LABEL);
  const [rosterSource, setRosterSource] = useState<'espn' | 'cached'>('cached');
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [loadingDetailIds, setLoadingDetailIds] = useState<Record<string, boolean>>({});
  const [isLiveRunning, setIsLiveRunning] = useState(true);
  const [isSyncingEspn, setIsSyncingEspn] = useState(false);
  const [espnSourceActive, setEspnSourceActive] = useState(false);

  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [returnTab, setReturnTab] = useState<ActiveTab>('live');
  const [liveGameLock, setLiveGameLock] = useState<LiveGameLockState>({
    expandedGameId: null,
    boxTeamTab: 'all',
  });
  const [liveBoxScoreMap, setLiveBoxScoreMap] = useState<Record<string, GameBoxScorePayload>>({});
  const [lastSelectedPlayerId, setLastSelectedPlayerId] = useState<string>(
    NBA_PLAYERS[0]?.id ?? 'nikola-jokic'
  );
  const [lastSelectedPlayerMeta, setLastSelectedPlayerMeta] = useState<{
    espnId: string | null;
    name: string | null;
  }>({ espnId: null, name: NBA_PLAYERS[0]?.name ?? null });
  const [hasUserSelectedPlayer, setHasUserSelectedPlayer] = useState(false);
  const [keepPlayerOpenOnPlayersTab, setKeepPlayerOpenOnPlayersTab] = useState(false);
  const [teamMatchups, setTeamMatchups] = useState<Record<string, NextTeamMatchup | null>>({});
  const [loadingMatchupTeam, setLoadingMatchupTeam] = useState<string | null>(null);
  // Demo mode runs a clearly labelled simulation when live scores are unavailable; it is never on by default
  const [demoMode, setDemoMode] = useState(false);
  const [scoreboardAttempted, setScoreboardAttempted] = useState(false);

  const tickRef = useRef(0);
  const syncTimerRef = useRef<number | null>(null);
  const detailRequestsRef = useRef<Set<string>>(new Set());
  const matchupRequestsRef = useRef<Set<string>>(new Set());
  const matchupFailedAtRef = useRef<Record<string, number>>({});
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const espnActiveRef = useRef(espnSourceActive);
  espnActiveRef.current = espnSourceActive;
  const rosterSourceRef = useRef(rosterSource);
  rosterSourceRef.current = rosterSource;
  const scoreboardInFlightRef = useRef(false);
  const savedComparisonsRef = useRef(savedComparisons);
  savedComparisonsRef.current = savedComparisons;
  const playersRef = useRef(players);
  playersRef.current = players;
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const hasUserSelectedPlayerRef = useRef(hasUserSelectedPlayer);
  hasUserSelectedPlayerRef.current = hasUserSelectedPlayer;
  const selectedPlayerIdRef = useRef(selectedPlayerId);
  selectedPlayerIdRef.current = selectedPlayerId;
  const lastSelectedPlayerIdRef = useRef(lastSelectedPlayerId);
  lastSelectedPlayerIdRef.current = lastSelectedPlayerId;
  const lastSelectedPlayerMetaRef = useRef(lastSelectedPlayerMeta);
  lastSelectedPlayerMetaRef.current = lastSelectedPlayerMeta;
  const previousViewKeyRef = useRef<string | null>(null);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const isRestoringScrollRef = useRef(false);
  const restoreRafRef = useRef<number | null>(null);

  // Resolve the active focus player (always the exact player the user selected)
  const focusPlayer = useMemo(
    () =>
      resolveMatchupFocusPlayer(players, {
        selectedPlayerId,
        lastSelectedPlayerId,
        lastSelectedEspnId: lastSelectedPlayerMeta.espnId,
        lastSelectedName: lastSelectedPlayerMeta.name,
      }),
    [players, selectedPlayerId, lastSelectedPlayerId, lastSelectedPlayerMeta]
  );

  const currentViewKey = getNavigationViewKey({
    activeTab,
    selectedPlayerId,
    focusPlayerId: focusPlayer?.id ?? lastSelectedPlayerId,
  });
  const currentViewKeyRef = useRef(currentViewKey);
  currentViewKeyRef.current = currentViewKey;

  const prepareViewTransition = useCallback(
    (nextViewKey: string, options?: { resetTarget?: boolean }) => {
      const prevKey = currentViewKeyRef.current;
      scrollPositionsRef.current = saveViewScrollPosition(
        scrollPositionsRef.current,
        prevKey,
        window.scrollY
      );
      if (options?.resetTarget) {
        scrollPositionsRef.current = resetViewScrollPosition(
          scrollPositionsRef.current,
          nextViewKey
        );
      }
      if (nextViewKey !== prevKey) {
        isRestoringScrollRef.current = true;
      }
    },
    []
  );

  // Track the active tab/view's live scroll offset so it is preserved before any DOM unmount
  useEffect(() => {
    const onScroll = () => {
      if (isRestoringScrollRef.current) return;
      scrollPositionsRef.current = saveViewScrollPosition(
        scrollPositionsRef.current,
        currentViewKeyRef.current,
        window.scrollY
      );
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Restore each tab/view's saved scroll position synchronously before paint (defaulting to 0)
  useLayoutEffect(() => {
    if (previousViewKeyRef.current !== null && previousViewKeyRef.current !== currentViewKey) {
      const targetY = getSavedViewScrollPosition(scrollPositionsRef.current, currentViewKey);
      const applyScroll = () => {
        window.scrollTo({ top: targetY, left: 0, behavior: 'instant' as ScrollBehavior });
        if (Math.abs(document.documentElement.scrollTop - targetY) > 1 && targetY === 0) {
          document.documentElement.scrollTop = 0;
          document.body.scrollTop = 0;
        }
      };

      isRestoringScrollRef.current = true;
      applyScroll();

      if (restoreRafRef.current !== null) {
        window.cancelAnimationFrame(restoreRafRef.current);
      }
      restoreRafRef.current = window.requestAnimationFrame(() => {
        if (targetY > 0 && Math.abs(window.scrollY - targetY) > 2) {
          applyScroll();
        }
        isRestoringScrollRef.current = false;
        restoreRafRef.current = null;
      });
    }
    previousViewKeyRef.current = currentViewKey;
  }, [currentViewKey]);

  useEffect(() => {
    return () => {
      if (restoreRafRef.current !== null) {
        window.cancelAnimationFrame(restoreRafRef.current);
      }
    };
  }, []);

  const isDark = preferences.theme === 'dark';

  // Apply Tailwind v4 `.dark` class cleanly to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0B0F14' : '#F8FAFC');
    }
  }, [isDark]);

  // Persist local copies
  useEffect(() => {
    saveLocalPreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    saveLocalComparisons(savedComparisons);
  }, [savedComparisons]);

  // Debounced cloud sync when signed in
  const scheduleCloudSync = useCallback((currentUser: User | null, nextPrefs: UserPreferencesState) => {
    if (!currentUser) return;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    setSyncStatus('Saving to cloud...');
    syncTimerRef.current = window.setTimeout(() => {
      syncCloudUserPreferences(currentUser, nextPrefs)
        .then(() => setSyncStatus('Synced to Firebase Cloud'))
        .catch(() => setSyncStatus('Saved locally · Cloud sync pending'));
    }, 1000);
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      if (!nextUser) {
        setSyncStatus('Local mode · Sign in for cloud backup');
        return;
      }

      setSyncStatus('Loading cloud preferences...');
      // Local data saved for a different account on this browser must not be shown to, or uploaded into,
      // this one. Anonymous local data (no owner yet) is kept and merged into the account as before.
      const owner = getLocalDataOwner();
      if (owner && owner !== nextUser.uid) {
        prefsRef.current = DEFAULT_PREFERENCES;
        savedComparisonsRef.current = DEFAULT_SAVED_COMPARISONS;
        setPreferences(DEFAULT_PREFERENCES);
        setSavedComparisons(DEFAULT_SAVED_COMPARISONS);
      }
      setLocalDataOwner(nextUser.uid);
      try {
        const cloudPrefs = await loadCloudUserPreferences(nextUser);
        if (cloudPrefs) {
          setPreferences(cloudPrefs);
        } else {
          await syncCloudUserPreferences(nextUser, prefsRef.current);
        }
        setSavedComparisons(await reconcileCloudComparisons(nextUser, savedComparisonsRef.current));
        setSyncStatus('Synced to Firebase Cloud');
      } catch {
        setSyncStatus('Signed in · Using local cache');
      }
    });
    return () => {
      unsubscribe();
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  // Fetch ALL active NBA players from live ESPN backend proxy
  const fetchLivePlayers = useCallback(async () => {
    setIsLoadingRoster(true);
    try {
      const res = await fetch('/api/nba/players');
      if (!res.ok) throw new Error('Players fetch failed');
      const data = (await res.json()) as {
        source?: 'espn' | 'fallback';
        season?: string;
        players?: NBAPlayer[];
      };
      if (data.source === 'espn' && Array.isArray(data.players) && data.players.length > 0) {
        setRosterSource('espn');
        if (data.season) setSeasonLabel(data.season);

        const activeId = selectedPlayerIdRef.current ?? lastSelectedPlayerIdRef.current;
        const { players: mergedPlayers, remappedPlayerId } = mergeIncomingRosterWithSelection(
          playersRef.current,
          data.players,
          {
            activePlayerId: hasUserSelectedPlayerRef.current ? activeId : null,
            activeEspnId: hasUserSelectedPlayerRef.current
              ? lastSelectedPlayerMetaRef.current.espnId
              : null,
            activeName: hasUserSelectedPlayerRef.current
              ? lastSelectedPlayerMetaRef.current.name
              : null,
          },
          (incoming, loaded) => ({
            ...incoming,
            detailsLoaded: true,
            history: loaded.history,
            careerStats: loaded.careerStats,
            careerPointsTotal: loaded.careerPointsTotal,
            careerHighPts: loaded.careerHighPts,
            last20: loaded.last20,
            last10: loaded.last10,
          })
        );

        setPlayers(mergedPlayers);

        if (hasUserSelectedPlayerRef.current && remappedPlayerId) {
          if (selectedPlayerIdRef.current && selectedPlayerIdRef.current !== remappedPlayerId) {
            setSelectedPlayerId(remappedPlayerId);
          }
          if (lastSelectedPlayerIdRef.current !== remappedPlayerId) {
            setLastSelectedPlayerId(remappedPlayerId);
          }
        } else if (!hasUserSelectedPlayerRef.current && mergedPlayers[0]?.id) {
          setLastSelectedPlayerId(mergedPlayers[0].id);
          setLastSelectedPlayerMeta({
            espnId: mergedPlayers[0].espnId ?? null,
            name: mergedPlayers[0].name,
          });
        }
        clearDataError('roster');
      } else {
        // The server answered with its bundled snapshot; label it with the snapshot's own season
        if (data.season) setSeasonLabel(data.season);
        reportDataError('roster', 'Live player stats are unavailable right now. Showing cached stats.');
      }
    } catch {
      // The cached roster stays active; tell the user instead of failing silently
      reportDataError('roster', 'Live player stats are unavailable right now. Showing cached stats.');
    } finally {
      setIsLoadingRoster(false);
    }
  }, [clearDataError, reportDataError]);

  // Hydrate an individual player's real ESPN multi-season history & game log on demand
  const loadPlayerDetails = useCallback(async (playerId: string) => {
    const target = playersRef.current.find((p) => p.id === playerId);
    if (!target || !target.espnId || target.detailsLoaded) return;
    if (detailRequestsRef.current.has(target.espnId)) return;

    const espnId = target.espnId;
    detailRequestsRef.current.add(espnId);
    setLoadingDetailIds((prev) => ({ ...prev, [playerId]: true }));

    try {
      const res = await fetch(`/api/nba/player/${encodeURIComponent(espnId)}`);
      if (!res.ok) throw new Error('Player detail fetch failed');
      const data = (await res.json()) as EspnPlayerDetailResponse;

      setPlayers((prev) =>
        prev.map((p) => {
          if (p.id !== playerId && p.espnId !== espnId) return p;
          const nextHistory =
            data.history && data.history.length > 0 ? data.history : p.history;
          const nextCareer = data.careerStats ?? p.careerStats;
          const nextLast20 =
            data.last20 && data.last20.length > 0
              ? data.last20
              : data.last10 && data.last10.length > 0
                ? data.last10
                : p.last20 ?? p.last10;
          const nextLast10 =
            data.last10 && data.last10.length > 0
              ? data.last10
              : nextLast20.slice(-10);
          const nextCareerPts =
            data.careerPointsTotal && data.careerPointsTotal > 0
              ? data.careerPointsTotal
              : p.careerPointsTotal;
          const nextHigh = Math.max(p.careerHighPts, data.seasonHighPts ?? 0);
          // A placeholder's season line was one game; swap in the real season once it is known
          const realSeason = p.isPlaceholder
            ? data.history?.find((h) => h.season === p.seasonStats.season)
            : undefined;

          return {
            ...p,
            ...(realSeason ? { seasonStats: realSeason, isPlaceholder: false } : {}),
            detailsLoaded: true,
            history: nextHistory,
            careerStats: nextCareer,
            careerPointsTotal: nextCareerPts,
            careerHighPts: nextHigh,
            last20: nextLast20,
            last10: nextLast10,
          };
        })
      );
      clearDataError('playerDetail');
    } catch {
      // Keep the existing summary data, but let the user know the history didn't load
      reportDataError('playerDetail', "Couldn't load this player's history. Close and reopen the player to retry.");
    } finally {
      detailRequestsRef.current.delete(espnId);
      setLoadingDetailIds((prev) => {
        const copy = { ...prev };
        delete copy[playerId];
        return copy;
      });
    }
  }, [clearDataError, reportDataError]);

  // Fetch live NBA scoreboard for today's date from Express ESPN proxy
  const fetchLiveScoreboard = useCallback(async () => {
    if (scoreboardInFlightRef.current) return;
    scoreboardInFlightRef.current = true;
    setIsSyncingEspn(true);
    try {
      // No date parameter: the server picks today's slate in US Eastern time, which is how the NBA
      // schedules games. A browser's local date is wrong for anyone outside that time zone.
      const res = await fetch('/api/nba/scoreboard');
      if (!res.ok) throw new Error('Scoreboard fetch failed');
      const data = (await res.json()) as { source?: string; games?: LiveGame[] };
      if (data.source === 'espn' && Array.isArray(data.games)) {
        const statusOrder: Record<LiveGame['status'], number> = {
          live: 0,
          scheduled: 1,
          final: 2,
        };
        const sortedEspn = [...data.games].sort(
          (a, b) => statusOrder[a.status] - statusOrder[b.status]
        );
        // True when the screen was still showing the bundled sample games before this poll
        const wasSampleData = !espnActiveRef.current;
        espnActiveRef.current = true;
        gamesRef.current = sortedEspn;
        setEspnSourceActive(true);
        setGames(sortedEspn);
        clearDataError('scoreboard');

        // Real data has arrived: any running demo is over
        if (wasSampleData) setDemoMode(false);
      } else {
        reportDataError('scoreboard', 'Live scores are temporarily unavailable.');
      }
    } catch {
      reportDataError('scoreboard', 'Live scores are temporarily unavailable.');
    } finally {
      scoreboardInFlightRef.current = false;
      setScoreboardAttempted(true);
      setIsSyncingEspn(false);
    }
  }, [clearDataError, reportDataError]);

  useEffect(() => {
    void fetchLiveScoreboard();
    void fetchLivePlayers();
  }, [fetchLiveScoreboard, fetchLivePlayers]);

  // Auto-poll live ESPN scoreboard every 30s when live sync is running. This also runs while the first load
  // has failed, so the app recovers by itself once ESPN comes back instead of waiting for "Sync Now".
  useEffect(() => {
    if (!isLiveRunning) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      void fetchLiveScoreboard();
      if (rosterSourceRef.current !== 'espn') void fetchLivePlayers();
    }, 30_000);
    // Catch up immediately when the user comes back to the tab
    const onVisibilityChange = () => {
      if (!document.hidden) void fetchLiveScoreboard();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isLiveRunning, fetchLiveScoreboard, fetchLivePlayers]);

  // Hydrate player details whenever a player detail modal opens
  useEffect(() => {
    if (selectedPlayerId) {
      void loadPlayerDetails(selectedPlayerId);
    }
  }, [selectedPlayerId, rosterSource, loadPlayerDetails]);

  // Hydrate focus player's multi-season history & game logs when visiting Matchup tab
  useEffect(() => {
    if (activeTab === 'compare' && rosterSource === 'espn' && focusPlayer) {
      void loadPlayerDetails(focusPlayer.id);
    }
  }, [activeTab, focusPlayer, rosterSource, loadPlayerDetails]);

  // Only real scoreboard games may drive matchups and the "today's games" filter. The bundled sample games
  // (shown, clearly labelled, on the Live tab when the feed is down) are made up.
  const realGames = useMemo(() => (espnSourceActive ? games : []), [espnSourceActive, games]);
  // The Live tab shows nothing until the first scoreboard request has answered, so sample games never
  // appear as "live" while the real feed is still loading.
  const liveTabGames = espnSourceActive || scoreboardAttempted ? games : [];
  // Per-player live lines (`liveBox`) only exist in the bundled sample data. They belong with the sample games,
  // so they are shown only while the Live tab is openly showing those, never next to real games or on Matchup.
  const showingSampleGames = !espnSourceActive && scoreboardAttempted;
  const playersWithoutSampleLive = useMemo(
    () => players.map((p) => (p.liveBox ? { ...p, liveBox: undefined } : p)),
    [players]
  );
  const liveTabPlayers = showingSampleGames ? players : playersWithoutSampleLive;
  const matchupFocusPlayer = useMemo(
    () => (focusPlayer?.liveBox ? { ...focusPlayer, liveBox: undefined } : focusPlayer),
    [focusPlayer]
  );

  // Determine focus player's current live or next upcoming matchup (scoreboard first, then ESPN team schedule)
  const focusMatchup = useMemo<NextTeamMatchup | null>(() => {
    if (!focusPlayer) return null;
    const fromBoard = findMatchupFromScoreboard(focusPlayer.team, realGames);
    if (fromBoard) return fromBoard;
    return teamMatchups[focusPlayer.team] ?? null;
  }, [focusPlayer, realGames, teamMatchups]);

  // Fetch ESPN team next-game schedule when focus player's team has no live/scheduled game on today's scoreboard
  useEffect(() => {
    if (!focusPlayer) return;
    const team = focusPlayer.team;
    const fromBoard = findMatchupFromScoreboard(team, realGames);
    if (fromBoard) return;
    if (Object.prototype.hasOwnProperty.call(teamMatchups, team)) return;
    if (matchupRequestsRef.current.has(team)) return;
    // After a failure, wait before retrying so a flaky upstream can't cause a request loop
    if (Date.now() - (matchupFailedAtRef.current[team] ?? 0) < 60_000) return;

    matchupRequestsRef.current.add(team);
    setLoadingMatchupTeam(team);
    fetch(`/api/nba/team/${encodeURIComponent(team)}/next-game`)
      .then((res) => {
        if (!res.ok) throw new Error('Next game fetch failed');
        return res.json();
      })
      .then((data: { source?: string; matchup?: NextTeamMatchup | null }) => {
        // The server answers 200 with source 'fallback' when ESPN fails. That is a transient
        // failure, not "this team has no game", so it must not be cached.
        if (data.source !== 'espn') {
          matchupFailedAtRef.current[team] = Date.now();
          return;
        }
        delete matchupFailedAtRef.current[team];
        setTeamMatchups((prev) => ({ ...prev, [team]: data.matchup ?? null }));
      })
      .catch(() => {
        // Leave the team uncached; the effect retries after the cooldown
        matchupFailedAtRef.current[team] = Date.now();
      })
      .finally(() => {
        matchupRequestsRef.current.delete(team);
        setLoadingMatchupTeam((curr) => (curr === team ? null : curr));
      });
  }, [focusPlayer, realGames, teamMatchups]);

  // Demo mode: a clearly labelled simulation for when live scores are unavailable. It only runs when the
  // user turns it on.
  useEffect(() => {
    if (!demoMode || !isLiveRunning || espnSourceActive) return;
    const interval = window.setInterval(() => {
      tickRef.current += 1;
      const tick = tickRef.current;
      // Work out the next step once, from the current state, outside of any state updater
      const prevGames = gamesRef.current;
      const step = advanceLiveSimulationTick(prevGames, playersRef.current, tick);
      gamesRef.current = step.games;
      playersRef.current = step.players;
      setGames(step.games);
      setPlayers(step.players);
    }, 3000);

    return () => window.clearInterval(interval);
  }, [demoMode, isLiveRunning, espnSourceActive]);

  const handleToggleDemo = useCallback(() => {
    if (!demoMode) {
      setDemoMode(true);
      return;
    }
    setDemoMode(false);
    // Put the sample games back the way they were before the demo moved them
    tickRef.current = 0;
    gamesRef.current = INITIAL_LIVE_GAMES;
    setGames(INITIAL_LIVE_GAMES);
    if (rosterSourceRef.current === 'cached') {
      playersRef.current = NBA_PLAYERS;
      setPlayers(NBA_PLAYERS);
    }
  }, [demoMode]);

  const recordSelectedPlayerIdentity = useCallback(
    (playerId: string, fallbackMeta?: { espnId?: string | null; name?: string | null }) => {
      const matched = playersRef.current.find((p) => p.id === playerId);
      setLastSelectedPlayerId(playerId);
      setLastSelectedPlayerMeta({
        espnId: matched?.espnId ?? fallbackMeta?.espnId ?? null,
        name: matched?.name ?? fallbackMeta?.name ?? null,
      });
      setHasUserSelectedPlayer(true);
    },
    []
  );

  const handleSelectPlayerModal = useCallback(
    (playerId: string, fallbackMeta?: { espnId?: string | null; name?: string | null }) => {
      const nextKey = getNavigationViewKey({ activeTab: 'players', selectedPlayerId: playerId });
      prepareViewTransition(nextKey, { resetTarget: true });
      setReturnTab(activeTab);
      setActiveTab('players');
      setSelectedPlayerId(playerId);
      recordSelectedPlayerIdentity(playerId, fallbackMeta);
      setKeepPlayerOpenOnPlayersTab(true);
    },
    [activeTab, prepareViewTransition, recordSelectedPlayerIdentity]
  );

  const handleClosePlayerDetail = useCallback(() => {
    const nextKey = getNavigationViewKey({
      activeTab: returnTab,
      selectedPlayerId: null,
      focusPlayerId: focusPlayer?.id ?? lastSelectedPlayerId,
    });
    prepareViewTransition(nextKey);
    setSelectedPlayerId(null);
    setActiveTab(returnTab);
    if (returnTab === 'players') {
      setKeepPlayerOpenOnPlayersTab(false);
    }
  }, [returnTab, focusPlayer?.id, lastSelectedPlayerId, prepareViewTransition]);

  const handleNavigateTab = useCallback(
    (tab: ActiveTab) => {
      const resolvedSelectedId = focusPlayer?.id ?? lastSelectedPlayerId;
      const next = resolveTabNavigation(
        {
          activeTab,
          selectedPlayerId,
          lastSelectedPlayerId: resolvedSelectedId,
          hasUserSelectedPlayer,
          keepPlayerOpenOnPlayersTab,
        },
        tab
      );
      const nextKey = getNavigationViewKey({
        ...next,
        focusPlayerId: resolvedSelectedId,
      });
      prepareViewTransition(nextKey);
      if (activeTab === 'players' && selectedPlayerId && tab === 'players') {
        setKeepPlayerOpenOnPlayersTab(false);
      }
      setSelectedPlayerId(next.selectedPlayerId);
      setActiveTab(next.activeTab);
    },
    [
      activeTab,
      selectedPlayerId,
      focusPlayer?.id,
      lastSelectedPlayerId,
      hasUserSelectedPlayer,
      keepPlayerOpenOnPlayersTab,
      prepareViewTransition,
    ]
  );

  const handleToggleExpandedLiveGame = useCallback((gameId: string) => {
    setLiveGameLock((prev) => toggleLockedLiveGame(prev, gameId));
  }, []);

  const handleClearExpandedLiveGame = useCallback(() => {
    setLiveGameLock({ expandedGameId: null, boxTeamTab: 'all' });
  }, []);

  const handleChangeLiveBoxTeamTab = useCallback((tab: LiveBoxTeamTab) => {
    setLiveGameLock((prev) => ({ ...prev, boxTeamTab: tab }));
  }, []);

  const handleCacheLiveBoxScore = useCallback((eventId: string, payload: GameBoxScorePayload) => {
    setLiveBoxScoreMap((prev) => ({ ...prev, [eventId]: payload }));
  }, []);

  // Allow pressing Escape to return from the inline player detail screen to the previous tab
  useEffect(() => {
    if (!selectedPlayerId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClosePlayerDetail();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPlayerId, handleClosePlayerDetail]);

  const handleOpenBoxScorePlayer = useCallback(
    (boxPlayer: GameBoxScorePlayer) => {
      const normalizedBoxName = normalizePlayerLookupName(boxPlayer.name);
      const existing = playersRef.current.find(
        (p) =>
          (boxPlayer.espnId && p.espnId === boxPlayer.espnId) ||
          p.id === boxPlayer.playerId ||
          (normalizedBoxName.length > 0 && normalizePlayerLookupName(p.name) === normalizedBoxName)
      );
      if (existing) {
        handleSelectPlayerModal(existing.id, { espnId: existing.espnId, name: existing.name });
        return;
      }
      // A brand-new call-up or two-way player may be missing from the roster feed. Build a placeholder from the
      // real box-score line only: unknown bio details stay blank, and the season line covers just this game
      // until loadPlayerDetails replaces it with the player's real season.
      const [fgm, fga] = parseMadeAttempted(boxPlayer.fg);
      const [tpm, tpa] = parseMadeAttempted(boxPlayer.threePt);
      const [ftm, fta] = parseMadeAttempted(boxPlayer.ft);
      const pct = (made: number, att: number) => (att > 0 ? Math.round((made / att) * 1000) / 10 : 0);
      const gameLine: SeasonStatLine = {
        season: seasonLabel,
        team: boxPlayer.team,
        gp: 1,
        mpg: boxPlayer.min,
        ppg: boxPlayer.pts,
        rpg: boxPlayer.reb,
        apg: boxPlayer.ast,
        spg: boxPlayer.stl,
        bpg: boxPlayer.blk,
        tov: boxPlayer.tov,
        fgPct: pct(fgm, fga),
        threePct: pct(tpm, tpa),
        tpm,
        ftPct: pct(ftm, fta),
        tsPct: computeTrueShootingPct(boxPlayer.pts, fga, fta),
        per: estimatePer({
          mpg: boxPlayer.min,
          ppg: boxPlayer.pts,
          rpg: boxPlayer.reb,
          apg: boxPlayer.ast,
          spg: boxPlayer.stl,
          bpg: boxPlayer.blk,
          tov: boxPlayer.tov,
          fgm,
          fga,
          ftm,
          fta,
        }),
        usgPct: estimateUsgPct(fga, fta, boxPlayer.tov, boxPlayer.min),
        plusMinus: boxPlayer.plusMinus,
      };
      const synthetic: NBAPlayer = {
        id: boxPlayer.playerId,
        espnId: boxPlayer.espnId,
        dataSource: 'espn',
        detailsLoaded: false,
        isPlaceholder: true,
        name: boxPlayer.name,
        jersey: boxPlayer.jersey,
        position: normalizeEspnPosition(boxPlayer.position),
        team: boxPlayer.team,
        conference: NBA_TEAMS[boxPlayer.team]?.conference ?? 'West',
        height: '',
        weight: 0,
        age: 0,
        draftYear: 0,
        experience: 0,
        careerHighPts: boxPlayer.pts,
        careerPointsTotal: 0,
        seasonStats: gameLine,
        careerStats: { ...gameLine, season: 'Career' },
        history: [],
        last10: [],
        last20: [],
      };
      setPlayers((prev) => [...prev, synthetic]);
      handleSelectPlayerModal(synthetic.id, { espnId: synthetic.espnId, name: synthetic.name });
    },
    [seasonLabel, handleSelectPlayerModal]
  );

  const handleUpdatePreferences = useCallback(
    (patch: Partial<UserPreferencesState>) => {
      setPreferences((prev) => {
        const next: UserPreferencesState = {
          ...prev,
          ...patch,
          favoritePlayerIds: sanitizeFavoritePlayerIds(
            patch.favoritePlayerIds ?? prev.favoritePlayerIds
          ),
        };
        scheduleCloudSync(user, next);
        return next;
      });
    },
    [user, scheduleCloudSync]
  );

  const handleToggleFavorite = useCallback(
    (playerId: string) => {
      setPreferences((prev) => {
        const exists = prev.favoritePlayerIds.includes(playerId);
        const nextIds = exists
          ? prev.favoritePlayerIds.filter((id) => id !== playerId)
          : sanitizeFavoritePlayerIds([...prev.favoritePlayerIds, playerId]);
        const next = { ...prev, favoritePlayerIds: nextIds };
        scheduleCloudSync(user, next);
        return next;
      });
    },
    [user, scheduleCloudSync]
  );

  const handleAddToCompare = useCallback(
    (playerId: string) => {
      const nextKey = getNavigationViewKey({
        activeTab: 'compare',
        selectedPlayerId: null,
        focusPlayerId: playerId,
      });
      prepareViewTransition(nextKey);
      recordSelectedPlayerIdentity(playerId);
      setKeepPlayerOpenOnPlayersTab(true);
      setSelectedPlayerId(null);
      setActiveTab('compare');
    },
    [prepareViewTransition, recordSelectedPlayerIdentity]
  );

  const handleComparePlayers = useCallback(
    (ids: string[]) => {
      if (ids.length >= 1) {
        const targetId = ids[0];
        const nextKey = getNavigationViewKey({
          activeTab: 'compare',
          selectedPlayerId: null,
          focusPlayerId: targetId,
        });
        prepareViewTransition(nextKey);
        recordSelectedPlayerIdentity(targetId);
        setKeepPlayerOpenOnPlayersTab(true);
        setSelectedPlayerId(null);
        setActiveTab('compare');
      }
    },
    [prepareViewTransition, recordSelectedPlayerIdentity]
  );

  const handleSelectCompareFocusPlayer = useCallback(
    (playerId: string) => {
      recordSelectedPlayerIdentity(playerId);
      setKeepPlayerOpenOnPlayersTab(true);
    },
    [recordSelectedPlayerIdentity]
  );

  // A failed cloud write is remembered so the next sign-in pushes local state up instead of
  // overwriting it with stale cloud data.
  const handleCloudComparisonFailure = useCallback((currentUser: User) => {
    markComparisonsDirty(currentUser.uid);
    setSyncStatus('Saved locally · Cloud sync pending');
  }, []);

  const handleSaveComparison = useCallback(
    (name: string, playerIds: string[], statScope: StatScope) => {
      const prev = savedComparisonsRef.current;
      // Rules cap each user at 20 slot ids (c0..c19). When all are used, replace the oldest.
      const id =
        pickFreeSlotId(prev.map((c) => c.id)) ??
        [...prev].reverse().find((c) => isSlotId(c.id))?.id ??
        'c0';
      const preset: SavedComparisonPreset = {
        id,
        name: sanitizeComparisonName(name),
        playerIds: playerIds.slice(0, 4),
        statScope,
        updatedAt: 'Just now',
      };
      const next = [preset, ...prev.filter((c) => c.id !== id)];
      const kept = next.slice(0, MAX_CLOUD_COMPARISONS);
      setSavedComparisons(kept);
      if (user) {
        void saveCloudComparison(user, preset).catch(() => handleCloudComparisonFailure(user));
        // Items pushed off the end of the list must also leave the cloud, or they'd come back
        for (const dropped of next.slice(MAX_CLOUD_COMPARISONS)) {
          if (!isSlotId(dropped.id)) continue;
          void deleteCloudComparison(user, dropped.id).catch(() => handleCloudComparisonFailure(user));
        }
      }
    },
    [user, handleCloudComparisonFailure]
  );

  const handleDeleteComparison = useCallback(
    (id: string) => {
      setSavedComparisons((prev) => prev.filter((c) => c.id !== id));
      // Built-in presets only exist locally, so there is nothing to delete in the cloud
      if (user && !isDefaultComparisonId(id)) {
        void deleteCloudComparison(user, id).catch(() => handleCloudComparisonFailure(user));
      }
    },
    [user, handleCloudComparisonFailure]
  );

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = err instanceof FirebaseError ? err.code : '';
      switch (code) {
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request':
          break; // The user backed out; nothing to report
        case 'auth/popup-blocked':
          setAuthError('Your browser blocked the sign-in popup. Allow popups for this site and retry.');
          break;
        case 'auth/unauthorized-domain':
          setAuthError('Sign-in is not enabled for this domain. Add it under Firebase Auth > Authorized domains.');
          break;
        case 'auth/network-request-failed':
          setAuthError('Network error during sign-in. Check your connection and retry.');
          break;
        default:
          setAuthError('Unable to complete sign-in. Please try again.');
      }
    }
  };

  const handleSignOut = async () => {
    const currentUser = user;
    if (currentUser) {
      // Push anything still waiting to reach the cloud before the local copy is wiped
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
        await syncCloudUserPreferences(currentUser, prefsRef.current).catch(() => undefined);
      }
      if (isComparisonsDirty(currentUser.uid)) {
        await reconcileCloudComparisons(currentUser, savedComparisonsRef.current).catch(() => undefined);
      }
    }
    try {
      await signOut(auth);
    } catch {
      setAuthError('Unable to sign out. Please try again.');
      return;
    }
    // This browser may be shared: leave nothing of the signed-out account behind
    clearLocalUserData();
    setLocalDataOwner(null);
    if (currentUser) clearComparisonsDirty(currentUser.uid);
    prefsRef.current = DEFAULT_PREFERENCES;
    savedComparisonsRef.current = DEFAULT_SAVED_COMPARISONS;
    setPreferences(DEFAULT_PREFERENCES);
    setSavedComparisons(DEFAULT_SAVED_COMPARISONS);
  };

  const selectedPlayer = useMemo(
    () => players.find((p) => p.id === selectedPlayerId) ?? null,
    [players, selectedPlayerId]
  );

  const isFocusPlayerLoading = Boolean(focusPlayer && loadingDetailIds[focusPlayer.id]);
  const activeCompareIds = useMemo(
    () => (focusPlayer ? [focusPlayer.id] : []),
    [focusPlayer]
  );

  const navItems: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'live', label: 'Live', icon: Activity },
    { id: 'players', label: 'Players', icon: Users },
    { id: 'compare', label: 'Matchup', icon: GitCompare },
  ];

  const previousScreenLabelMap: Record<ActiveTab, string> = {
    live: 'Live Scoreboard',
    players: 'Players',
    compare: 'Matchup',
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B0F14] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Top Bar — Strict 3-Zone Contract on Desktop, Compact 52px on Mobile */}
      <header className="sticky top-0 z-30 h-12 md:h-14 border-b border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0B0F14]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => handleNavigateTab('live')}
            className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]"
          >
            Courtline
          </button>

          {/* Zone 2: 3 concise single-line text nav links (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = selectedPlayer ? item.id === 'players' : activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigateTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'border-[#EA580C] text-slate-900 dark:text-white font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Account */}
          <div className="flex items-center gap-2.5 shrink-0 min-w-0">
            {user ? (
              <>
                <span
                  className="hidden sm:block text-xs font-semibold text-slate-700 dark:text-slate-200 max-w-[160px] truncate"
                  title={syncStatus}
                >
                  {user.displayName ?? 'Signed in'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleSignIn()}
                className="min-h-[36px] px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Sub-header Workspace Utility Strip (Install + Night Game Mode Toggle + Watchlist Summary) */}
      <div className="border-b border-slate-200/80 dark:border-white/8 bg-white/60 dark:bg-[#10161F]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400 min-w-0 truncate">
            <span className="font-mono tabular-nums">
              Watchlist: {preferences.favoritePlayerIds.length}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums truncate">
              {rosterSource === 'espn'
                ? `Live · ${players.length} Players (${seasonLabel})`
                : isLoadingRoster
                  ? 'Syncing Roster...'
                  : `${players.length} Players · Cached`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() =>
                handleUpdatePreferences({ theme: isDark ? 'light' : 'dark' })
              }
              aria-label={isDark ? 'Switch to light mode' : 'Switch to night game dark mode'}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161F2C] text-slate-700 dark:text-slate-200 hover:border-[#EA580C]/50 transition-colors font-medium whitespace-nowrap shrink-0"
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#F97316]" aria-hidden="true" />
                  Light Mode
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
                  Night Mode
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Auth & Data Error Feedback Banner */}
      {bannerMessage && (
        <div
          role="alert"
          className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4"
        >
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <span>{bannerMessage}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => {
                setAuthError(null);
                setDataErrors({});
              }}
              className="p-1 hover:opacity-75"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-2.5 sm:pt-4 pb-24 md:pb-10">
        <Suspense fallback={<ScreenLoading />}>
        {selectedPlayer && (
          <PlayerDetailModal
            player={selectedPlayer.liveBox ? { ...selectedPlayer, liveBox: undefined } : selectedPlayer}
            seasonLabel={seasonLabel}
            previousScreenLabel={previousScreenLabelMap[returnTab]}
            isLoadingDetails={Boolean(loadingDetailIds[selectedPlayer.id])}
            isDark={isDark}
            isFavorite={preferences.favoritePlayerIds.includes(selectedPlayer.id)}
            isCompared={activeCompareIds.includes(selectedPlayer.id)}
            onClose={handleClosePlayerDetail}
            onToggleFavorite={handleToggleFavorite}
            onAddToCompare={handleAddToCompare}
          />
        )}

        {activeTab === 'live' && (
          <div className={selectedPlayer ? 'hidden' : undefined}>
            <LiveGameCenter
              games={liveTabGames}
              players={liveTabPlayers}
              seasonLabel={seasonLabel}
              isLiveRunning={isLiveRunning}
              isSyncingEspn={isSyncingEspn}
              espnSourceActive={espnSourceActive}
              isSampleData={scoreboardAttempted && !espnSourceActive}
              demoMode={demoMode}
              onToggleDemo={handleToggleDemo}
              favoritePlayerIds={preferences.favoritePlayerIds}
              expandedGameId={liveGameLock.expandedGameId}
              boxTeamTab={liveGameLock.boxTeamTab}
              boxScoreMap={liveBoxScoreMap}
              selectedPlayerId={hasUserSelectedPlayer ? focusPlayer?.id ?? null : null}
              onToggleExpandedGame={handleToggleExpandedLiveGame}
              onClearExpandedGame={handleClearExpandedLiveGame}
              onChangeBoxTeamTab={handleChangeLiveBoxTeamTab}
              onCacheBoxScore={handleCacheLiveBoxScore}
              onToggleLiveFeed={() => setIsLiveRunning((v) => !v)}
              onRefreshScoreboard={() => {
                void fetchLiveScoreboard();
                void fetchLivePlayers();
              }}
              onSelectPlayer={(p) => handleSelectPlayerModal(p.id)}
              onSelectBoxScorePlayer={handleOpenBoxScorePlayer}
              onToggleFavorite={handleToggleFavorite}
              onComparePlayers={handleComparePlayers}
            />
          </div>
        )}

        {activeTab === 'players' && (
          <div className={selectedPlayer ? 'hidden' : undefined}>
            <PlayerDirectory
              players={playersWithoutSampleLive}
              games={realGames}
              seasonLabel={seasonLabel}
              rosterSource={rosterSource}
              defaultScope={preferences.defaultStatScope}
              favoritePlayerIds={preferences.favoritePlayerIds}
              comparedPlayerIds={activeCompareIds}
              onSelectPlayer={(p) => handleSelectPlayerModal(p.id)}
              onToggleFavorite={handleToggleFavorite}
              onAddToCompare={handleAddToCompare}
            />
          </div>
        )}

        {activeTab === 'compare' && !selectedPlayer && (
          <PlayerCompareStudio
            players={playersWithoutSampleLive}
            seasonLabel={seasonLabel}
            isLoadingHistory={isFocusPlayerLoading}
            focusPlayer={matchupFocusPlayer}
            focusMatchup={focusMatchup}
            isLoadingMatchup={Boolean(focusPlayer && loadingMatchupTeam === focusPlayer.team)}
            savedComparisons={savedComparisons}
            isDark={isDark}
            isSignedIn={Boolean(user)}
            onSelectFocusPlayer={handleSelectCompareFocusPlayer}
            onSaveComparison={handleSaveComparison}
            onDeleteComparison={handleDeleteComparison}
            onSelectPlayerDetail={(p) => handleSelectPlayerModal(p.id)}
          />
        )}
        </Suspense>
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-slate-200 dark:border-white/8 py-6">
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Courtline · Basketball Player Analytics &amp; Live Night-Game Tracker</span>
          <span>
            {seasonLabel} Season · {players.length} Players · All 30 Franchises
          </span>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (56px height; combined sticky height 108px <= 15% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0B0F14]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-3 h-14">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = selectedPlayer ? item.id === 'players' : activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigateTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-[#EA580C]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-[10px] font-semibold tracking-tight leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
