import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDateInTimeZone,
  getTimeSlotFromDate,
  toggleTimeSlotSelection,
} from './slates';

test('uses Eastern-time slate dates', () => {
  assert.equal(
    getDateInTimeZone('2026-12-05T02:00:00Z'),
    '2026-12-04'
  );
});

test('assigns kickoff times to non-overlapping Eastern windows', () => {
  assert.equal(getTimeSlotFromDate(new Date('2026-12-05T18:59:00Z')), 'EARLY');
  assert.equal(getTimeSlotFromDate(new Date('2026-12-05T19:00:00Z')), 'AFTERNOON');
  assert.equal(getTimeSlotFromDate(new Date('2026-12-06T00:00:00Z')), 'LATE');
});

test('Ctrl selection toggles multiple kickoff windows', () => {
  assert.deepEqual(toggleTimeSlotSelection([], 'EARLY', true), ['EARLY']);
  assert.deepEqual(
    toggleTimeSlotSelection(['EARLY'], 'LATE', true),
    ['EARLY', 'LATE']
  );
  assert.deepEqual(
    toggleTimeSlotSelection(['EARLY', 'LATE'], 'EARLY', true),
    ['LATE']
  );
  assert.deepEqual(toggleTimeSlotSelection(['EARLY', 'LATE'], 'ALL', true), []);
});

test('regular selection replaces the current kickoff windows', () => {
  assert.deepEqual(toggleTimeSlotSelection(['EARLY', 'LATE'], 'AFTERNOON', false), [
    'AFTERNOON',
  ]);
});
