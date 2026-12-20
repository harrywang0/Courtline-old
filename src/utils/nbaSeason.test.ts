import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getNbaSeason, isValidEspnDateParam } from './nbaSeason';

describe('getNbaSeason', () => {
  it('uses the season that started this October once October arrives', () => {
    assert.deepEqual(getNbaSeason(new Date('2026-12-19T15:00:00Z')), { endYear: 2027, label: '2026-27' });
    assert.deepEqual(getNbaSeason(new Date('2027-10-20T15:00:00Z')), { endYear: 2028, label: '2027-28' });
  });

  it('keeps the season that just ended during the summer offseason', () => {
    assert.deepEqual(getNbaSeason(new Date('2027-06-15T12:00:00Z')), { endYear: 2027, label: '2026-27' });
    assert.deepEqual(getNbaSeason(new Date('2027-09-15T12:00:00Z')), { endYear: 2027, label: '2026-27' });
  });

  it('judges the rollover in Eastern time, not UTC', () => {
    // 02:00 UTC on Oct 1 is still 10pm on Sep 30 in New York
    assert.equal(getNbaSeason(new Date('2027-10-01T02:00:00Z')).label, '2026-27');
    assert.equal(getNbaSeason(new Date('2027-10-01T05:00:00Z')).label, '2027-28');
  });

  it('pads the short year across a century boundary', () => {
    assert.equal(getNbaSeason(new Date('2099-12-01T12:00:00Z')).label, '2099-00');
  });
});

describe('isValidEspnDateParam', () => {
  it('accepts real calendar dates', () => {
    for (const ok of ['20261219', '20240229', '19990101']) assert.equal(isValidEspnDateParam(ok), true, ok);
  });

  it('rejects malformed or impossible dates', () => {
    for (const bad of ['2026121', '202612190', 'abcdefgh', '20260230', '20261301', '20260001', '20230229', '99999999', '00000101', '']) {
      assert.equal(isValidEspnDateParam(bad), false, bad);
    }
  });
});
