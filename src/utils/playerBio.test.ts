import test from 'node:test';
import assert from 'node:assert/strict';
import { playerBioParts } from './playerBio';

test('playerBioParts shows every known detail', () => {
  assert.deepEqual(
    playerBioParts({ position: 'C', jersey: '15', age: 30, height: '6-11', weight: 284 }, { includeBody: true }),
    ['C', '#15', 'Age 30', '6-11', '284 lbs']
  );
});

test('playerBioParts leaves out unknown details instead of inventing them', () => {
  assert.deepEqual(
    playerBioParts({ position: 'SF', jersey: '7', age: 0, height: '', weight: 0 }, { includeBody: true }),
    ['SF', '#7']
  );
  assert.deepEqual(playerBioParts({ position: 'PG', jersey: '1', age: 24, height: '6-2', weight: 190 }), [
    'PG',
    '#1',
    'Age 24',
  ]);
});
