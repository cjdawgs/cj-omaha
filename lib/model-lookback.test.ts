import assert from 'node:assert/strict';
import test from 'node:test';
import {
  gradePrediction,
  isModelPredictionInput,
  parseAmericanOddsProfit,
  summarizePredictions,
} from './model-lookback';

const prediction = {
  externalId: 'prop-1',
  slateDate: '2026-12-04',
  gameTime: '2026-12-04T23:00:00Z',
  player: 'Test Player',
  team: 'Test Team',
  propType: 'Rushing Yds',
  sportsbookLine: 50.5,
  sportsbook: 'FanDuel',
  odds: '-110',
  direction: 'over' as const,
  modelScore: 72,
  tier: 'Elite',
  snapshotKind: 'pre-game' as const,
};

test('grades historical predictions and calculates American-odds returns', () => {
  const hit = gradePrediction({ ...prediction, actualValue: 61 });
  const miss = gradePrediction({ ...prediction, externalId: 'prop-2', actualValue: 40 });
  assert.equal(hit.resultStatus, 'hit');
  assert.equal(hit.netUnits, 100 / 110);
  assert.equal(miss.resultStatus, 'miss');
  assert.equal(miss.netUnits, -1);
  assert.equal(parseAmericanOddsProfit('+150'), 1.5);
});

test('summarizes full-slate performance and confidence tiers', () => {
  const rows = [
    gradePrediction({ ...prediction, actualValue: 61 }),
    gradePrediction({
      ...prediction,
      externalId: 'prop-2',
      tier: 'Pass',
      snapshotKind: 'reconstructed',
      actualValue: 40,
    }),
    gradePrediction({ ...prediction, externalId: 'prop-3', actualValue: null }),
  ];
  const summary = summarizePredictions(rows);
  assert.equal(summary.total, 3);
  assert.equal(summary.hitRate, 50);
  assert.equal(summary.pending, 1);
  assert.equal(summary.preGameCount, 2);
  assert.equal(summary.reconstructedCount, 1);
  assert.equal(summary.roi, -4.5);
  assert.equal(summary.tiers.find((tier) => tier.tier === 'Elite')?.hitRate, 100);
});

test('validates snapshot input shape', () => {
  assert.equal(isModelPredictionInput({
    ...prediction,
    league: 'NCAA',
    edgePct: 12.4,
    projection: 57.3,
    evidenceStatus: 'verified',
    componentDetails: [],
  }), true);
  assert.equal(isModelPredictionInput({ ...prediction, modelScore: Number.NaN }), false);
});
