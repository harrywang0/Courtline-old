import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTabNavigation } from './navigationState';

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
