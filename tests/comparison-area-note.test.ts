import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparisonAreaNote } from '../database-project/app/src/lib/format.ts';

const note = '추정 면적 기준';

test('discloses the estimated area when a comparison median exists', () => {
  assert.equal(comparisonAreaNote('inferred', 'comparable', '845000000'), note);
  assert.equal(comparisonAreaNote('inferred', 'comparable', 845000000), note);
});

test('does not label a verified, unverified, or missing area as an estimate', () => {
  for (const basis of ['verified', 'unverified', null, undefined]) {
    assert.equal(comparisonAreaNote(basis, 'comparable', '845000000'), null);
  }
});

test('preserves the no-trade, uncollected, and incomparable display', () => {
  for (const status of ['no_trades', 'not_collected', 'not_comparable', null]) {
    assert.equal(comparisonAreaNote('inferred', status, null), null);
    assert.equal(comparisonAreaNote('inferred', status, '845000000'), null);
  }
});

test('does not display a comparison note for a missing or invalid median', () => {
  for (const median of [null, undefined, '', ' ', 'invalid', 'Infinity', 0, -1]) {
    assert.equal(comparisonAreaNote('inferred', 'comparable', median), null);
  }
});
