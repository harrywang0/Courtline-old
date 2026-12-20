import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Activity, Bell, GitCompare, Moon, Sun, Users, X } from 'lucide-react';
import { FALLBACK_SEASON_LABEL, INITIAL_ALERTS, INITIAL_LIVE_GAMES, NBA_PLAYERS } from './data/nbaPlayers';
import { auth, googleProvider } from './firebase/firebase';
import {
  deleteCloudComparison,
  isDefaultComparisonId,
  isSlotId,
  loadCloudUserPreferences,
  loadLocalAlerts,
  loadLocalComparisons,
  loadLocalPreferences,
  markComparisonsDirty,
  MAX_CLOUD_COMPARISONS,
  pickFreeSlotId,
  reconcileCloudComparisons,
  saveCloudComparison,
  saveLocalAlerts,
  saveLocalComparisons,
  saveLocalPreferences,
  syncCloudUserPreferences,
} from './firebase/preferencesService';
import type {
  GameBoxScorePayload,
  GameBoxScorePlayer,
  GameLogEntry,
  LiveGame,
  LivePlayerBox,
  MilestoneAlert,
  NBAPlayer,
  NextTeamMatchup,
  SavedComparisonPreset,
  SeasonStatLine,
  StatScope,
  UserPreferencesState,
} from './types/nba';
import {
  advanceLiveSimulationTick,
  findMatchupFromScoreboard,
  sanitizeComparisonName,
  sanitizeFavoritePlayerIds,
  shouldTriggerNotification,
} from './utils/nbaAnalytics';
import {
  detectGameAlerts,
  detectPlayerAlerts,
  pruneSnapshots,
  replaceGameSnapshot,
} from './utils/liveAlerts';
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
import {
  getNotificationPermission,
  requestNotificationPermission,
  sendBrowserNotification,
  type PushPermissionState,
} from './utils/notifications';
import { AlertsAndPreferences } from './components/AlertsAndPreferences';
import { LiveGameCenter } from './components/LiveGameCenter';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerCompareStudio } from './components/PlayerCompareStudio';
import { PlayerDetailModal } from './components/PlayerDetailModal';
import { PlayerDirectory } from './components/PlayerDirectory';

type ActiveTab = 'live' | 'players' | 'compare' | 'alerts';

interface EspnPlayerDetailResponse {
  source?: string;
  history?: SeasonStatLine[];
  careerStats?: SeasonStatLine | null;
  careerPointsTotal?: number;
  last20?: GameLogEntry[];
  last10?: GameLogEntry[];
  seasonHighPts?: number;
}

// INITIAL_ALERTS used to be shown to every new user as if they were real alerts. They are made-up samples, so
// they are no longer shown, and copies already saved in someone's browser are dropped on load.
const SAMPLE_ALERT_IDS = new Set(INITIAL_ALERTS.map((a) => a.id));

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
  const [alerts, setAlerts] = useState<MilestoneAlert[]>(() =>
    loadLocalAlerts([]).filter((a) => !SAMPLE_ALERT_IDS.has(a.id))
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
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() =>
    getNotificationPermission()
  );
  const [toastAlert, setToastAlert] = useState<MilestoneAlert | null>(null);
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
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  const espnActiveRef = useRef(espnSourceActive);
  espnActiveRef.current = espnSourceActive;
  const rosterSourceRef = useRef(rosterSource);
  rosterSourceRef.current = rosterSource;
  const firedAlertIdsRef = useRef<Set<string>>(new Set());
  const boxSnapshotsRef = useRef<Map<string, LivePlayerBox>>(new Map());
  const scoreboardInFlightRef = useRef(false);
  const playerAlertPollRef = useRef(false);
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

  useEffect(() => {
    saveLocalAlerts(alerts.filter((a) => !a.demo));
  }, [alerts]);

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
  }, []);

  // Hydrate an individual player's real ESPN multi-season history & game log on demand
  const loadPlayerDetails = useCallback(async (playerId: string, silent = false) => {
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

          return {
            ...p,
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
      // Background loads (for alerts) fail quietly; only a player the user asked to open gets an error
      if (!silent) {
        reportDataError('playerDetail', "Couldn't load this player's history. Close and reopen the player to retry.");
      }
    } finally {
      detailRequestsRef.current.delete(espnId);
      setLoadingDetailIds((prev) => {
        const copy = { ...prev };
        delete copy[playerId];
        return copy;
      });
    }
  }, [clearDataError, reportDataError]);

  const dispatchMilestoneAlert = useCallback((alert: MilestoneAlert) => {
    setAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)].slice(0, 40));
    setToastAlert(alert);
    // Demo alerts describe pretend games, so they must never reach the person's notification tray
    if (!alert.demo) void sendBrowserNotification(alert.title, alert.detail);
  }, []);

  // Dispatch each alert at most once. Ids are built from the game and player, so the same event is recognised
  // across overlapping polls and, through the saved alert list, across page reloads.
  const emitAlerts = useCallback(
    (incoming: MilestoneAlert[]) => {
      for (const alert of incoming) {
        if (firedAlertIdsRef.current.has(alert.id)) continue;
        if (firedAlertIdsRef.current.size > 1000) firedAlertIdsRef.current.clear();
        firedAlertIdsRef.current.add(alert.id);
        if (!alert.demo && alertsRef.current.some((a) => a.id === alert.id)) continue;
        dispatchMilestoneAlert(alert);
      }
    },
    [dispatchMilestoneAlert]
  );

  // Triple-double, 40-point and career-milestone alerts need player stats, which the scoreboard does not carry.
  // Poll the box score of each live game and compare it with the last one seen.
  const pollPlayerAlerts = useCallback(
    async (latest: LiveGame[]) => {
      const liveGames = latest.filter((g) => g.status === 'live' && g.espnEventId);
      pruneSnapshots(boxSnapshotsRef.current, new Set(liveGames.map((g) => g.id)));
      const wants = prefsRef.current;
      if (!wants.notifyTripleDoubles && !wants.notifyFortyPointGames && !wants.notifyCareerMilestones) return;
      if (liveGames.length === 0 || playerAlertPollRef.current) return;

      playerAlertPollRef.current = true;
      const findRosterPlayer = (espnId: string, id: string) =>
        playersRef.current.find((r) => (r.espnId && r.espnId === espnId) || r.id === id);

      const pollOne = async (game: LiveGame) => {
        try {
          const res = await fetch(`/api/nba/game/${encodeURIComponent(game.espnEventId as string)}`);
          if (!res.ok) return;
          const payload = (await res.json()) as GameBoxScorePayload;
          // Keep the box score shown on the live tab as fresh as the alerts
          setLiveBoxScoreMap((prev) => ({ ...prev, [game.espnEventId as string]: payload }));

          const result = detectPlayerAlerts({
            game,
            payload,
            previous: boxSnapshotsRef.current,
            prefs: prefsRef.current,
            now: new Date(),
            // Career totals are only trusted once loaded from ESPN; the bundled snapshot is out of date
            careerPointsBefore: (p) => {
              const known = findRosterPlayer(p.espnId, p.playerId);
              return known?.detailsLoaded && known.careerPointsTotal > 0 ? known.careerPointsTotal : null;
            },
          });
          replaceGameSnapshot(boxSnapshotsRef.current, game.id, result.snapshot);
          emitAlerts(result.alerts);

          // Career-milestone alerts need a real career total, so load it for watchlisted players in play
          if (prefsRef.current.notifyCareerMilestones) {
            const watched = new Set(prefsRef.current.favoritePlayerIds);
            const needDetails = [...payload.awayPlayers, ...payload.homePlayers]
              .filter((p) => !p.didNotPlay && watched.has(p.playerId))
              .map((p) => findRosterPlayer(p.espnId, p.playerId))
              .filter((r): r is NBAPlayer => Boolean(r) && !r?.detailsLoaded);
            for (const r of needDetails.slice(0, 5)) void loadPlayerDetails(r.id, true);
          }
        } catch {
          // A missed poll costs nothing: the next one compares against the last good snapshot
        }
      };

      try {
        for (let i = 0; i < liveGames.length; i += 3) {
          await Promise.all(liveGames.slice(i, i + 3).map(pollOne));
        }
      } finally {
        playerAlertPollRef.current = false;
      }
    },
    [emitAlerts, loadPlayerDetails]
  );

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
        // What we had before this poll, or null when it was only the bundled sample games (nothing real to compare)
        const previous = espnActiveRef.current ? gamesRef.current : null;
        espnActiveRef.current = true;
        gamesRef.current = sortedEspn;
        setEspnSourceActive(true);
        setGames(sortedEspn);
        clearDataError('scoreboard');

        if (previous) {
          const before = new Map(previous.map((g) => [g.id, g]));
          const now = new Date();
          emitAlerts(
            sortedEspn.flatMap((g) =>
              detectGameAlerts(before.get(g.id), g, now, prefsRef.current, playersRef.current)
            )
          );
        } else {
          // Real data has arrived: any running demo is over
          setDemoMode(false);
          setAlerts((prev) => prev.filter((a) => !a.demo));
        }
        void pollPlayerAlerts(sortedEspn);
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
  }, [clearDataError, reportDataError, emitAlerts, pollPlayerAlerts]);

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

  // Determine focus player's current live or next upcoming matchup (scoreboard first, then ESPN team schedule)
  const focusMatchup = useMemo<NextTeamMatchup | null>(() => {
    if (!focusPlayer) return null;
    const fromBoard = findMatchupFromScoreboard(focusPlayer.team, games);
    if (fromBoard) return fromBoard;
    return teamMatchups[focusPlayer.team] ?? null;
  }, [focusPlayer, games, teamMatchups]);

  // Fetch ESPN team next-game schedule when focus player's team has no live/scheduled game on today's scoreboard
  useEffect(() => {
    if (!focusPlayer) return;
    const team = focusPlayer.team;
    const fromBoard = findMatchupFromScoreboard(team, games);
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
  }, [focusPlayer, games, teamMatchups]);

  // Auto-dismiss live push toast
  useEffect(() => {
    if (!toastAlert) return;
    const t = window.setTimeout(() => setToastAlert(null), 5500);
    return () => window.clearTimeout(t);
  }, [toastAlert]);

  // Demo mode: a clearly labelled simulation for when live scores are unavailable. It only runs when the
  // user turns it on, and its alerts are marked as demo, never saved and never sent as notifications.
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

      const wants = prefsRef.current;
      const before = new Map(prevGames.map((g) => [g.id, g]));
      const now = new Date();
      const found = [
        ...step.newAlerts.filter((a) =>
          shouldTriggerNotification(a.eventType, a.playerId, wants, wants.favoritePlayerIds)
        ),
        ...step.games.flatMap((g) => detectGameAlerts(before.get(g.id), g, now, wants, step.players)),
      ];
      emitAlerts(
        found.map((a) => ({ ...a, id: `demo:${tick}:${a.id}`, demo: true, title: `Demo: ${a.title}` }))
      );
    }, 3000);

    return () => window.clearInterval(interval);
  }, [demoMode, isLiveRunning, espnSourceActive, emitAlerts]);

  const handleToggleDemo = useCallback(() => {
    if (!demoMode) {
      setDemoMode(true);
      return;
    }
    setDemoMode(false);
    setAlerts((prev) => prev.filter((a) => !a.demo));
    setToastAlert((t) => (t?.demo ? null : t));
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
      // If a brand-new call-up/two-way player isn't in byathlete yet, add a lightweight entry and hydrate via ESPN
      const synthetic: NBAPlayer = {
        id: boxPlayer.playerId,
        espnId: boxPlayer.espnId,
        headshotUrl: boxPlayer.headshotUrl,
        dataSource: 'espn',
        detailsLoaded: false,
        name: boxPlayer.name,
        jersey: boxPlayer.jersey,
        position: 'SF',
        team: boxPlayer.team,
        conference: 'West',
        height: '6-6',
        weight: 215,
        age: 24,
        draftYear: 2024,
        experience: 2,
        careerHighPts: Math.max(boxPlayer.pts, 10),
        careerPointsTotal: boxPlayer.pts,
        seasonStats: {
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
          fgPct: 45,
          threePct: 35,
          ftPct: 78,
          tsPct: 55,
          per: 15,
          usgPct: 18,
          plusMinus: boxPlayer.plusMinus,
        },
        careerStats: {
          season: 'Career',
          team: boxPlayer.team,
          gp: 1,
          mpg: boxPlayer.min,
          ppg: boxPlayer.pts,
          rpg: boxPlayer.reb,
          apg: boxPlayer.ast,
          spg: boxPlayer.stl,
          bpg: boxPlayer.blk,
          tov: boxPlayer.tov,
          fgPct: 45,
          threePct: 35,
          ftPct: 78,
          tsPct: 55,
          per: 15,
          usgPct: 18,
          plusMinus: boxPlayer.plusMinus,
        },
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
    await signOut(auth);
  };

  const handleRequestPush = async () => {
    const res = await requestNotificationPermission();
    setPushPermission(res);
  };

  const handleSendTestAlert = () => {
    const topPlayer = players[0];
    const testAlert: MilestoneAlert = {
      id: `test-alert-${Date.now()}`,
      playerId: topPlayer?.id ?? 'nikola-jokic',
      playerName: topPlayer?.name ?? 'Nikola Jokic',
      team: topPlayer?.team ?? 'DEN',
      eventType: 'triple_double',
      title: `Milestone Alert — ${topPlayer?.name ?? 'Nikola Jokic'} Scoring Watch`,
      detail: `${topPlayer?.seasonStats.ppg.toFixed(1) ?? '30.0'} PPG · ${topPlayer?.seasonStats.rpg.toFixed(1) ?? '10.0'} RPG · ${topPlayer?.seasonStats.apg.toFixed(1) ?? '8.0'} APG (${seasonLabel} ESPN Live Feed).`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    dispatchMilestoneAlert(testAlert);
  };

  const selectedPlayer = useMemo(
    () => players.find((p) => p.id === selectedPlayerId) ?? null,
    [players, selectedPlayerId]
  );

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.read).length,
    [alerts]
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
    { id: 'alerts', label: 'Alerts', icon: Bell },
  ];

  const previousScreenLabelMap: Record<ActiveTab, string> = {
    live: 'Live Scoreboard',
    players: 'Players',
    compare: 'Matchup',
    alerts: 'Alerts',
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

          {/* Zone 2: 4 concise single-line text nav links (Desktop) */}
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
                  {item.id === 'alerts' && unreadAlertsCount > 0 ? ` (${unreadAlertsCount})` : ''}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => handleNavigateTab('alerts')}
                className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 max-w-[160px] truncate"
              >
                {user.displayName ?? 'Account'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="min-h-[36px] px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Sub-header Workspace Utility Strip (Night Game Mode Toggle + Watchlist Summary) */}
      <div className="border-b border-slate-200/80 dark:border-white/8 bg-white/60 dark:bg-[#10161F]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400 min-w-0 truncate">
            <span className="font-mono tabular-nums">
              Watchlist: {preferences.favoritePlayerIds.length}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums truncate">
              {rosterSource === 'espn'
                ? `ESPN Live · ${players.length} Players (${seasonLabel})`
                : isLoadingRoster
                  ? 'Syncing ESPN NBA Roster...'
                  : `${players.length} Players · Cached`}
            </span>
          </div>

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
        {selectedPlayer && (
          <PlayerDetailModal
            player={selectedPlayer}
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
              games={games}
              players={players}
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
              players={players}
              games={games}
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
            players={players}
            seasonLabel={seasonLabel}
            isLoadingHistory={isFocusPlayerLoading}
            focusPlayer={focusPlayer}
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

        {activeTab === 'alerts' && (
          <div className={selectedPlayer ? 'hidden' : undefined}>
            <AlertsAndPreferences
              user={user}
              authLoading={authLoading}
              syncStatus={syncStatus}
              preferences={preferences}
              alerts={alerts}
              players={players}
              pushPermission={pushPermission}
              onUpdatePreferences={handleUpdatePreferences}
              onRequestPushPermission={handleRequestPush}
              onSendTestNotification={handleSendTestAlert}
              onMarkAlertRead={(id) =>
                setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, read: true } : a)))
              }
              onMarkAllAlertsRead={() =>
                setAlerts((prev) => prev.map((a) => ({ ...a, read: true })))
              }
              onRemoveWatchlistPlayer={handleToggleFavorite}
              onSelectPlayer={(p) => handleSelectPlayerModal(p.id)}
              onSignIn={() => void handleSignIn()}
              onSignOut={() => void handleSignOut()}
            />
          </div>
        )}
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-slate-200 dark:border-white/8 py-6">
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Courtline · NBA Player Analytics &amp; Live Night-Game Tracker</span>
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
        <div className="grid grid-cols-4 h-14">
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

      {/* Live Push Notification Toast Banner */}
      {toastAlert && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-6 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-[#EA580C]/40 bg-white dark:bg-[#151D28] p-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-mono font-semibold text-[#EA580C]">
                {toastAlert.team} · Live Alert
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                {toastAlert.title}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                {toastAlert.detail}
              </p>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToastAlert(null)}
              className="min-w-[36px] min-h-[36px] -mr-1.5 -mt-1.5 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
