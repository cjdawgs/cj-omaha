import assert from 'node:assert/strict';
import test from 'node:test';
import { gradePropResult } from './prop-results';

test('grades over and under prop results', () => {
  assert.equal(gradePropResult({ actualValue: 103, line: 102.5, direction: 'over' }), 'hit');
  assert.equal(gradePropResult({ actualValue: 101, line: 102.5, direction: 'over' }), 'miss');
  assert.equal(gradePropResult({ actualValue: 102, line: 102.5, direction: 'under' }), 'hit');
  assert.equal(gradePropResult({ actualValue: 105, line: 102.5, direction: 'under' }), 'miss');
});

test('keeps pushes and unavailable results neutral', () => {
  assert.equal(gradePropResult({ actualValue: 10, line: 10, direction: 'over' }), 'push');
  assert.equal(gradePropResult({ actualValue: undefined, line: 10, direction: 'over' }), 'pending');
  assert.equal(gradePropResult({ actualValue: 12, line: 10, direction: undefined }), 'pending');
});
