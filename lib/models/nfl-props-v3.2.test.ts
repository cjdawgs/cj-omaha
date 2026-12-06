import assert from 'node:assert/strict';
import test from 'node:test';
import { NFL_STADIUMS, getNflStadium } from '../constants/nfl-stadiums';
import {
  calculateNfl32Projection,
  type Nfl32ProjectionInput,
} from './nfl-props-v3.2';

const input: Nfl32ProjectionInput = {
  propType: 'Receiving Yds',
  sportsbookLine: 55.5,
  direction: 'over',
  rolling: {
    baseline: 70,
    targetsPerGame: 8,
    carriesPerGame: 0,
    snapShare: 0.82,
    airYardsPerGame: 100,
    epaPerPlay: 0.12,
    cpoe: 0,
    nextGenRouteEfficiency: 1.02,
    sampleSize: 4,
  },
  defense: {
    dropbackEpaAllowed: 0.08,
    rushEpaAllowed: -0.03,
    sampleSize: 4,
  },
  weather: {
    windMph: 18,
    gustsMph: 26,
    tempF: 34,
    precipMm: 0.4,
    weatherMultiplier: 0.9,
    isDome: false,
    stadium: 'Test Stadium',
  },
  marketConfidence: 76,
};

test('calculates an NFL 3.2 directional projection', () => {
  const result = calculateNfl32Projection(input);
  assert.ok(result.projectedValue > 0);
  assert.ok(result.winProbability >= 1 && result.winProbability <= 99);
  assert.ok(result.stdDev > 0);
  assert.ok(result.confidenceScore > 0);
  assert.equal(result.weatherMultiplier, 0.9);
});

test('under projections reverse directional edge and win probability', () => {
  const over = calculateNfl32Projection(input);
  const under = calculateNfl32Projection({ ...input, direction: 'under' });
  assert.equal(Math.round((over.winProbability + under.winProbability) * 10) / 10, 100);
  assert.ok(under.edgePct < 0);
});

test('stadium lookup covers all 32 NFL teams and common aliases', () => {
  assert.equal(Object.keys(NFL_STADIUMS).length, 32);
  assert.equal(getNflStadium('Kansas City Chiefs')?.name, 'GEHA Field at Arrowhead Stadium');
  assert.equal(getNflStadium('JAX')?.isDome, false);
  assert.equal(getNflStadium('Dallas Cowboys')?.isDome, true);
});
