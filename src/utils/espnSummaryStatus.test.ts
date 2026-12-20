import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isEspnSummaryFinal, type EspnGameSummaryResponse } from './espnParsers';

const withStatus = (type: { state?: string; completed?: boolean } | undefined): EspnGameSummaryResponse => ({
  header: { competitions: [{ status: { type } }] },
});

describe('isEspnSummaryFinal', () => {
  it('is true only when ESPN says the game is over', () => {
    assert.equal(isEspnSummaryFinal(withStatus({ state: 'post', completed: true })), true);
    assert.equal(isEspnSummaryFinal(withStatus({ state: 'post' })), true);
    assert.equal(isEspnSummaryFinal(withStatus({ completed: true })), true);
  });

  it('is false for live, scheduled and unknown games, so they get the short cache lifetime', () => {
    assert.equal(isEspnSummaryFinal(withStatus({ state: 'in', completed: false })), false);
    assert.equal(isEspnSummaryFinal(withStatus({ state: 'pre' })), false);
    assert.equal(isEspnSummaryFinal(withStatus(undefined)), false);
    assert.equal(isEspnSummaryFinal({}), false);
    assert.equal(isEspnSummaryFinal({ header: { competitions: [] } }), false);
  });
});
