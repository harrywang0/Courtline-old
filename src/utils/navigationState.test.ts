import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNavigationViewKey,
  getSavedViewScrollPosition,
  mergeIncomingRosterWithSelection,
  resetViewScrollPosition,
  resolveMatchupFocusPlayer,
  resolveTabNavigation,
  saveViewScrollPosition,
  shouldResetViewportScroll,
  toggleLockedLiveGame,
} from './navigationState';

test('switching from a selected player to Matchup and back to Players restores the same player', () => {
  const toMatchup = resolveTabNavigation(
    {
      activeTab: 'players',
      selectedPlayerId: 'shai-gilgeous-alexander',
      lastSelectedPlayerId: 'shai-gilgeous-alexander',
      hasUserSelectedPlayer: true,
    },
    'compare'
  );
  assert.deepEqual(toMatchup, {
    activeTab: 'compare',
    selectedPlayerId: null,
  });

  const backToPlayers = resolveTabNavigation(
    {
      activeTab: toMatchup.activeTab,
      selectedPlayerId: toMatchup.selectedPlayerId,
      lastSelectedPlayerId: 'shai-gilgeous-alexander',
      hasUserSelectedPlayer: true,
    },
    'players'
  );
  assert.deepEqual(backToPlayers, {
    activeTab: 'players',
    selectedPlayerId: 'shai-gilgeous-alexander',
  });
});

test('changing focus player inside Matchup and switching back to Players opens that updated player', () => {
  const backToPlayers = resolveTabNavigation(
    {
      activeTab: 'compare',
      selectedPlayerId: null,
      lastSelectedPlayerId: 'jayson-tatum',
      hasUserSelectedPlayer: true,
    },
    'players'
  );
  assert.deepEqual(backToPlayers, {
    activeTab: 'players',
    selectedPlayerId: 'jayson-tatum',
  });
});

test('tapping Players while already viewing a player profile returns to the Players directory', () => {
  const toDirectory = resolveTabNavigation(
    {
      activeTab: 'players',
      selectedPlayerId: 'shai-gilgeous-alexander',
      lastSelectedPlayerId: 'shai-gilgeous-alexander',
      hasUserSelectedPlayer: true,
    },
    'players'
  );
  assert.deepEqual(toDirectory, {
    activeTab: 'players',
    selectedPlayerId: null,
  });
});

test('switching from Matchup to Players without having selected a player opens the Players directory', () => {
  const toDirectory = resolveTabNavigation(
    {
      activeTab: 'compare',
      selectedPlayerId: null,
      lastSelectedPlayerId: 'nikola-jokic',
      hasUserSelectedPlayer: false,
    },
    'players'
  );
  assert.deepEqual(toDirectory, {
    activeTab: 'players',
    selectedPlayerId: null,
  });
});

test('switching to Live or Alerts closes the active player view cleanly', () => {
  const toLive = resolveTabNavigation(
    {
      activeTab: 'players',
      selectedPlayerId: 'luka-doncic',
      lastSelectedPlayerId: 'luka-doncic',
      hasUserSelectedPlayer: true,
    },
    'live'
  );
  assert.deepEqual(toLive, { activeTab: 'live', selectedPlayerId: null });

  const toAlerts = resolveTabNavigation(
    {
      activeTab: 'compare',
      selectedPlayerId: null,
      lastSelectedPlayerId: 'luka-doncic',
      hasUserSelectedPlayer: true,
    },
    'alerts'
  );
  assert.deepEqual(toAlerts, { activeTab: 'alerts', selectedPlayerId: null });
});

test('toggleLockedLiveGame locks, switches, and unlocks Live games cleanly', () => {
  const locked = toggleLockedLiveGame({ expandedGameId: null, boxTeamTab: 'all' }, 'game-1');
  assert.deepEqual(locked, { expandedGameId: 'game-1', boxTeamTab: 'all' });

  const switched = toggleLockedLiveGame({ expandedGameId: 'game-1', boxTeamTab: 'away' }, 'game-2');
  assert.deepEqual(switched, { expandedGameId: 'game-2', boxTeamTab: 'all' });

  const unlocked = toggleLockedLiveGame({ expandedGameId: 'game-2', boxTeamTab: 'home' }, 'game-2');
  assert.deepEqual(unlocked, { expandedGameId: null, boxTeamTab: 'all' });
});

test('shouldResetViewportScroll returns true when switching tabs or entering/exiting a player view', () => {
  assert.equal(
    getNavigationViewKey({ activeTab: 'live', selectedPlayerId: null }),
    'tab:live'
  );
  assert.equal(
    getNavigationViewKey({ activeTab: 'players', selectedPlayerId: 'nikola-jokic' }),
    'player:nikola-jokic'
  );

  // Switching between top-level tabs always resets scroll
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'live', selectedPlayerId: null },
      { activeTab: 'players', selectedPlayerId: null }
    ),
    true
  );
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'players', selectedPlayerId: null },
      { activeTab: 'compare', selectedPlayerId: null }
    ),
    true
  );
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'compare', selectedPlayerId: null },
      { activeTab: 'alerts', selectedPlayerId: null }
    ),
    true
  );

  // Moving between a selected player, Matchup, and back resets scroll each time
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'players', selectedPlayerId: 'nikola-jokic' },
      { activeTab: 'compare', selectedPlayerId: null }
    ),
    true
  );
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'compare', selectedPlayerId: null },
      { activeTab: 'players', selectedPlayerId: 'nikola-jokic' }
    ),
    true
  );
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'players', selectedPlayerId: 'nikola-jokic' },
      { activeTab: 'players', selectedPlayerId: null }
    ),
    true
  );

  // Staying on the exact same view does not force a reset
  assert.equal(
    shouldResetViewportScroll(
      { activeTab: 'live', selectedPlayerId: null },
      { activeTab: 'live', selectedPlayerId: null }
    ),
    false
  );
});

test('per-tab scroll positions persist independently for all tabs and never mirror another tab', () => {
  let positions: Record<string, number> = {};

  // Unvisited tabs default to 0
  assert.equal(getSavedViewScrollPosition(positions, 'tab:live'), 0);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:players'), 0);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:compare'), 0);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:alerts'), 0);

  // Scroll each tab to a different position
  positions = saveViewScrollPosition(positions, 'tab:live', 640);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:players'), 0);

  positions = saveViewScrollPosition(positions, 'tab:players', 1120);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:compare'), 0);

  positions = saveViewScrollPosition(positions, 'tab:compare', 485.4);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:alerts'), 0);

  positions = saveViewScrollPosition(positions, 'tab:alerts', 260);
  positions = saveViewScrollPosition(positions, 'player:nikola-jokic', 790);

  // Switching back to any tab restores its own saved position
  assert.equal(getSavedViewScrollPosition(positions, 'tab:live'), 640);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:players'), 1120);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:compare'), 485);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:alerts'), 260);
  assert.equal(getSavedViewScrollPosition(positions, 'player:nikola-jokic'), 790);

  // Resetting a newly opened player view starts it at 0 without affecting any tab
  positions = resetViewScrollPosition(positions, 'player:nikola-jokic');
  assert.equal(getSavedViewScrollPosition(positions, 'player:nikola-jokic'), 0);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:players'), 1120);

  // Invalid / negative scroll values clamp to 0
  positions = saveViewScrollPosition(positions, 'tab:live', -42);
  assert.equal(getSavedViewScrollPosition(positions, 'tab:live'), 0);
});

test('resolveMatchupFocusPlayer and mergeIncomingRosterWithSelection keep Matchup locked to the selected player', () => {
  const roster = [
    { id: 'luka-doncic', espnId: '3945274', name: 'Luka Doncic', detailsLoaded: false },
    { id: 'deaaron-fox', espnId: '4066259', name: "De'Aaron Fox", detailsLoaded: false },
    { id: 'pj-washington', espnId: '4278078', name: 'P.J. Washington', detailsLoaded: false },
  ];

  // Matches exact selected id
  const exact = resolveMatchupFocusPlayer(roster, {
    selectedPlayerId: null,
    lastSelectedPlayerId: 'pj-washington',
  });
  assert.equal(exact?.id, 'pj-washington');

  // Matches by espnId even when box-score slug differs (`de-aaron-fox` vs `deaaron-fox`)
  const byEspn = resolveMatchupFocusPlayer(roster, {
    selectedPlayerId: null,
    lastSelectedPlayerId: 'de-aaron-fox',
    lastSelectedEspnId: '4066259',
    lastSelectedName: "De'Aaron Fox",
  });
  assert.equal(byEspn?.id, 'deaaron-fox');

  // Matches by normalized name if espnId isn't present yet
  const byName = resolveMatchupFocusPlayer(roster, {
    selectedPlayerId: null,
    lastSelectedPlayerId: 'p-j-washington',
    lastSelectedName: 'P.J. Washington',
  });
  assert.equal(byName?.id, 'pj-washington');

  // Incoming ESPN roster remaps slug mismatch cleanly instead of falling back to players[0]
  const syntheticFox = {
    id: 'de-aaron-fox',
    espnId: '4066259',
    name: "De'Aaron Fox",
    detailsLoaded: true,
  };
  const remapped = mergeIncomingRosterWithSelection(
    [syntheticFox],
    roster,
    { activePlayerId: 'de-aaron-fox', activeEspnId: '4066259', activeName: "De'Aaron Fox" },
    (incoming, loaded) => ({ ...incoming, detailsLoaded: loaded.detailsLoaded })
  );
  assert.equal(remapped.remappedPlayerId, 'deaaron-fox');
  assert.equal(
    remapped.players.find((p) => p.id === 'deaaron-fox')?.detailsLoaded,
    true
  );

  // Incoming ESPN roster preserves a synthetic call-up player not in byathlete
  const syntheticRookie = {
    id: 'rookie-callup',
    espnId: '9999999',
    name: 'Rookie Callup',
    detailsLoaded: false,
  };
  const preserved = mergeIncomingRosterWithSelection(
    [syntheticRookie],
    roster,
    { activePlayerId: 'rookie-callup', activeEspnId: '9999999', activeName: 'Rookie Callup' },
    (incoming) => incoming
  );
  assert.equal(preserved.remappedPlayerId, 'rookie-callup');
  assert.equal(
    preserved.players.some((p) => p.id === 'rookie-callup'),
    true
  );

  // Matchup view keys are scoped per focus player so selecting a new player starts at top
  assert.equal(
    getNavigationViewKey({
      activeTab: 'compare',
      selectedPlayerId: null,
      focusPlayerId: 'deaaron-fox',
    }),
    'tab:compare:deaaron-fox'
  );
});



