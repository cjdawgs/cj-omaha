import assert from 'node:assert/strict';
import test from 'node:test';
import { consolidatePreferredProps } from './prop-selection';

const row = (
  id: number,
  direction: 'over' | 'under',
  modelScore: number,
  bookmakersCount: number,
) => ({
  id,
  direction,
  player: 'Mason Rudolph',
  league: 'NFL',
  propType: 'Pass Completions',
  gameTime: '2026-12-07T01:20:00.000Z',
  modelScore,
  bookmakers_count: bookmakersCount,
});

test('keeps only the highest-confidence side for NFL and NCAAF rows', () => {
  const result = consolidatePreferredProps([
    row(1, 'over', 44, 8),
    row(2, 'under', 71, 4),
    {
      ...row(3, 'over', 55, 7),
      player: 'Messiah Swinson',
      league: 'NCAA',
      propType: 'Receiving Yds',
    },
    {
      ...row(4, 'under', 52, 9),
      player: 'Messiah Swinson',
      league: 'NCAA',
      propType: 'Receiving Yds',
    },
  ], '2026-12-06');
  assert.equal(result.length, 2);
  assert.equal(result.find((prop) => prop.league === 'NFL')?.direction, 'under');
  assert.equal(result.find((prop) => prop.league === 'NCAA')?.direction, 'over');
});

test('uses bookmaker coverage then latest retained row as tie breakers', () => {
  const result = consolidatePreferredProps([
    row(1, 'over', 60, 8),
    row(2, 'under', 60, 9),
    row(3, 'over', 60, 9),
  ], '2026-12-06');
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 3);
  assert.equal(result[0].direction, 'over');
});
