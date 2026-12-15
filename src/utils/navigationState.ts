export type AppTab = 'live' | 'players' | 'compare' | 'alerts';

export interface TabNavigationState {
  activeTab: AppTab;
  selectedPlayerId: string | null;
  lastSelectedPlayerId: string | null;
  hasUserSelectedPlayer: boolean;
}

export interface TabNavigationResult {
  activeTab: AppTab;
  selectedPlayerId: string | null;
}

/**
 * Resolves tab navigation while preserving the selected player between
 * the Players and Matchup tabs:
 * - Switching from Matchup back to Players restores the active selected player.
 * - Tapping Players while already viewing a player profile returns to the
 *   Players directory so the user can browse and pick another player.
 * - Navigating to Matchup, Live, or Alerts clears the overlay player view while
 *   keeping `lastSelectedPlayerId` intact for Matchup and return navigation.
 */
export function resolveTabNavigation(
  state: TabNavigationState,
  targetTab: AppTab
): TabNavigationResult {
  if (targetTab === 'players') {
    if (state.activeTab === 'players' && state.selectedPlayerId) {
      return { activeTab: 'players', selectedPlayerId: null };
    }
    if (
      state.activeTab === 'compare' &&
      state.hasUserSelectedPlayer &&
      state.lastSelectedPlayerId
    ) {
      return { activeTab: 'players', selectedPlayerId: state.lastSelectedPlayerId };
    }
    return { activeTab: 'players', selectedPlayerId: null };
  }

  return { activeTab: targetTab, selectedPlayerId: null };
}
