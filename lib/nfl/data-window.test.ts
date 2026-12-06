import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveNflDataWindow, resolveNflSeason } from './data-window';

test('derives NFL season from the selected date', () => {
  assert.equal(resolveNflSeason('2026-12-06'), 2026);
  assert.equal(resolveNflSeason('2031-09-12'), 2031);
  assert.equal(resolveNflSeason('2027-01-17'), 2026);
});

test('defaults NFL data window to 120 days before and 60 after', () => {
  assert.deepEqual(resolveNflDataWindow('2026-12-06'), {
    start: '2026-08-08',
    end: '2027-02-04',
    lookbackDays: 120,
    lookAheadDays: 60,
  });
});
