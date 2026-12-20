export type AppTab = 'live' | 'players' | 'compare' | 'alerts';

export interface TabNavigationState<T extends AppTab = AppTab> {
  activeTab: T;
  selectedPlayerId: string | null;
  lastSelectedPlayerId: string | null;
  hasUserSelectedPlayer: boolean;
  keepPlayerOpenOnPlayersTab?: boolean;
}

export interface TabNavigationResult<T extends AppTab = AppTab> {
  activeTab: T;
  selectedPlayerId: string | null;
}

/**
 * Resolves tab navigation while preserving the selected player between
 * the Players and Matchup tabs:
 * - Switching from Matchup (or any tab while a player is locked open) back to
 *   Players restores the active selected player.
 * - Tapping Players while already viewing a player profile returns to the
 *   Players directory so the user can browse and pick another player.
 * - Navigating to Matchup, Live, or Alerts clears the overlay player view while
 *   keeping `lastSelectedPlayerId` intact for Matchup and return navigation.
 */
export function resolveTabNavigation<T extends AppTab = AppTab>(
  state: TabNavigationState<T>,
  targetTab: T
): TabNavigationResult<T> {
  if (targetTab === 'players') {
    if (state.activeTab === 'players' && state.selectedPlayerId) {
      return { activeTab: targetTab, selectedPlayerId: null };
    }
    const shouldRestorePlayer =
      state.hasUserSelectedPlayer &&
      Boolean(state.lastSelectedPlayerId) &&
      (state.activeTab === 'compare' || Boolean(state.keepPlayerOpenOnPlayersTab));
    if (shouldRestorePlayer && state.lastSelectedPlayerId) {
      return { activeTab: targetTab, selectedPlayerId: state.lastSelectedPlayerId };
    }
    return { activeTab: targetTab, selectedPlayerId: null };
  }

  return { activeTab: targetTab, selectedPlayerId: null };
}

export type LiveBoxTeamTab = 'all' | 'away' | 'home';

export interface LiveGameLockState {
  expandedGameId: string | null;
  boxTeamTab: LiveBoxTeamTab;
}

/**
 * Toggles the locked/expanded game in the Live tab. Switching to a different
 * game resets the team box-score filter to 'all'; clicking the already-locked
 * game unlocks/collapses it.
 */
export function toggleLockedLiveGame(
  state: LiveGameLockState,
  gameId: string
): LiveGameLockState {
  if (state.expandedGameId === gameId) {
    return { expandedGameId: null, boxTeamTab: 'all' };
  }
  return { expandedGameId: gameId, boxTeamTab: 'all' };
}

export interface PlayerIdentity {
  id: string;
  espnId?: string;
  name: string;
}

export function normalizePlayerLookupName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Guarantees the Matchup tab always resolves to the exact player the user
 * selected, matching by active id, last selected id, ESPN athlete id, or
 * normalized player name before falling back to the roster leader.
 */
export function resolveMatchupFocusPlayer<T extends PlayerIdentity>(
  players: T[],
  options: {
    selectedPlayerId: string | null;
    lastSelectedPlayerId: string | null;
    lastSelectedEspnId?: string | null;
    lastSelectedName?: string | null;
  }
): T | null {
  if (players.length === 0) return null;

  if (options.selectedPlayerId) {
    const byOpenId = players.find((p) => p.id === options.selectedPlayerId);
    if (byOpenId) return byOpenId;
  }

  if (options.lastSelectedPlayerId) {
    const byLastId = players.find((p) => p.id === options.lastSelectedPlayerId);
    if (byLastId) return byLastId;
  }

  if (options.lastSelectedEspnId) {
    const byEspnId = players.find((p) => p.espnId && p.espnId === options.lastSelectedEspnId);
    if (byEspnId) return byEspnId;
  }

  if (options.lastSelectedName) {
    const targetNorm = normalizePlayerLookupName(options.lastSelectedName);
    if (targetNorm) {
      const byName = players.find((p) => normalizePlayerLookupName(p.name) === targetNorm);
      if (byName) return byName;
    }
  }

  return players[0] ?? null;
}

/**
 * Merges a freshly fetched ESPN roster into existing state without dropping a
 * user-selected synthetic/box-score player or losing selection across slug
 * variations (e.g. `de-aaron-fox` vs `deaaron-fox`).
 */
export function mergeIncomingRosterWithSelection<
  T extends PlayerIdentity & { detailsLoaded?: boolean }
>(
  prevPlayers: T[],
  incomingPlayers: T[],
  selection: {
    activePlayerId: string | null;
    activeEspnId?: string | null;
    activeName?: string | null;
  },
  mergeLoadedDetails: (incoming: T, loaded: T) => T
): { players: T[]; remappedPlayerId: string | null } {
  const prevDetailsById = new Map<string, T>();
  const prevDetailsByEspnId = new Map<string, T>();
  for (const p of prevPlayers) {
    if (p.detailsLoaded) {
      prevDetailsById.set(p.id, p);
      if (p.espnId) prevDetailsByEspnId.set(p.espnId, p);
    }
  }

  const merged = incomingPlayers.map((incoming) => {
    const loaded =
      prevDetailsById.get(incoming.id) ??
      (incoming.espnId ? prevDetailsByEspnId.get(incoming.espnId) : undefined);
    return loaded ? mergeLoadedDetails(incoming, loaded) : incoming;
  });

  if (!selection.activePlayerId && !selection.activeEspnId) {
    return { players: merged, remappedPlayerId: null };
  }

  const exactMatch = selection.activePlayerId
    ? merged.find((p) => p.id === selection.activePlayerId)
    : undefined;
  if (exactMatch) {
    return { players: merged, remappedPlayerId: exactMatch.id };
  }

  const espnMatch = selection.activeEspnId
    ? merged.find((p) => p.espnId && p.espnId === selection.activeEspnId)
    : undefined;
  if (espnMatch) {
    return { players: merged, remappedPlayerId: espnMatch.id };
  }

  const nameNorm = selection.activeName ? normalizePlayerLookupName(selection.activeName) : '';
  const nameMatch = nameNorm
    ? merged.find((p) => normalizePlayerLookupName(p.name) === nameNorm)
    : undefined;
  if (nameMatch) {
    return { players: merged, remappedPlayerId: nameMatch.id };
  }

  // Preserve synthetic/call-up selected player if not yet present in ESPN's byathlete list
  const preservedSelected = prevPlayers.find(
    (p) =>
      (selection.activePlayerId && p.id === selection.activePlayerId) ||
      (selection.activeEspnId && p.espnId === selection.activeEspnId)
  );
  if (preservedSelected) {
    return {
      players: [...merged, preservedSelected],
      remappedPlayerId: preservedSelected.id,
    };
  }

  return { players: merged, remappedPlayerId: null };
}

/**
 * Produces a stable view key for the currently visible screen so each tab and
 * player matchup preserves its own independent scroll position.
 */
export function getNavigationViewKey(
  state: Pick<TabNavigationResult, 'activeTab' | 'selectedPlayerId'> & {
    focusPlayerId?: string | null;
  }
): string {
  if (state.selectedPlayerId) {
    return `player:${state.selectedPlayerId}`;
  }
  if (state.activeTab === 'compare' && state.focusPlayerId) {
    return `tab:compare:${state.focusPlayerId}`;
  }
  return `tab:${state.activeTab}`;
}

export function shouldResetViewportScroll(
  previous: Pick<TabNavigationResult, 'activeTab' | 'selectedPlayerId'>,
  next: Pick<TabNavigationResult, 'activeTab' | 'selectedPlayerId'>
): boolean {
  return getNavigationViewKey(previous) !== getNavigationViewKey(next);
}

/**
 * Records a tab/view's independent vertical scroll position (clamped >= 0).
 */
export function saveViewScrollPosition(
  positions: Record<string, number>,
  viewKey: string,
  scrollY: number
): Record<string, number> {
  const safeY = Number.isFinite(scrollY) && scrollY > 0 ? Math.round(scrollY) : 0;
  return {
    ...positions,
    [viewKey]: safeY,
  };
}

/**
 * Returns the previously saved scroll position for a tab/view, defaulting to 0
 * when visiting a tab for the first time so it never mirrors another tab.
 */
export function getSavedViewScrollPosition(
  positions: Record<string, number>,
  viewKey: string
): number {
  const saved = positions[viewKey];
  return Number.isFinite(saved) && saved > 0 ? saved : 0;
}

export function resetViewScrollPosition(
  positions: Record<string, number>,
  viewKey: string
): Record<string, number> {
  return {
    ...positions,
    [viewKey]: 0,
  };
}



