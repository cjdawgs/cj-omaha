import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateNfl32EnhancedProjection } from './nfl-props-v3.2';
import type { Nfl32EnhancedInput } from './nfl-props-v3.2';

const base: Nfl32EnhancedInput = {
  propType: 'Receiving Yds',
  sportsbookLine: 60.5,
  direction: 'over',
  odds: '-110',
  rolling: {
    baseline: 68,
    targetsPerGame: 8,
    carriesPerGame: 0,
    snapShare: 0.84,
    airYardsPerGame: 95,
    epaPerPlay: 0.1,
    cpoe: 2.4,
    nextGenRouteEfficiency: 1.03,
    sampleSize: 4,
  },
  defense: {
    dropbackEpaAllowed: 0.08,
    rushEpaAllowed: -0.02,
    sampleSize: 4,
  },
  weather: {
    windMph: 8,
    gustsMph: 14,
    tempF: 55,
    precipMm: 0,
    weatherMultiplier: 1,
    isDome: false,
    stadium: 'Test Stadium',
  },
  advancedUsage: {
    targetShare: 0.28,
    carryShare: null,
    airYardsShare: 0.35,
    wopr: 0.72,
    redZoneTouches: 6,
    seasonTargetShare: 0.26,
    seasonAirYardsShare: 0.32,
    seasonWopr: 0.68,
    cpoe: 2.4,
    timeToThrow: 2.6,
    rushYardsOverExpected: null,
    routeSeparation: 3.1,
  },
  gameContext: {
    gameId: 'g1',
    week: 10,
    opponent: 'BUF',
    isHome: true,
    homeTeam: 'KC',
    awayTeam: 'BUF',
    spreadLine: -3.5,
    totalLine: 52.5,
    roof: 'outdoors',
    surface: 'grass',
    restDays: 7,
    impliedTotal: 28,
    neutralPace: 67,
    dropbackEpaAllowed: 0.08,
    rushEpaAllowed: -0.02,
    pressureRate: 0.22,
    manCoverageRate: 0.3,
    zoneCoverageRate: 0.7,
  },
  injury: null,
  injuryVacuumBoostPct: 0,
  dataSources: {
    sourcesAttempted: 9,
    sourcesLoaded: [
      'nflverse_stats_player',
      'nflverse_snap_counts',
      'nflverse_ngs',
      'nflverse_team_stats',
      'nflverse_schedules',
      'nflverse_identity_bridge',
      'nflverse_injuries_espn',
      'open_meteo',
      'odds_api_espn_scoreboard',
    ],
    sourcesMissing: [],
    seasonUsed: 2026,
    syncedAt: '2026-01-01T00:00:00.000Z',
  },
  marketProbability: 0.51,
};

test('injury vacuum raises healthy teammate projection and explains the driver', () => {
  const normal = calculateNfl32EnhancedProjection(base);
  const vacuum = calculateNfl32EnhancedProjection({
    ...base,
    injuryVacuumBoostPct: 12,
  });
  assert.ok(vacuum.projectedValue > normal.projectedValue);
  assert.ok(vacuum.drivers.some((driver) => driver.includes('injury vacuum')));
});

test('out and doubtful player injuries reduce projected availability', () => {
  const healthy = calculateNfl32EnhancedProjection(base);
  const out = calculateNfl32EnhancedProjection({
    ...base,
    injury: {
      gsisId: null,
      espnAthleteId: null,
      playerName: 'Test Player',
      team: 'KC',
      position: 'WR',
      status: 'Out',
      source: 'ESPN',
      note: 'Hamstring',
    },
  });
  assert.ok(out.projectedValue < healthy.projectedValue * 0.5);
  assert.ok(out.drivers.some((driver) => driver.startsWith('Injury: Out')));
});

test('missing key feeds lower dynamic confidence', () => {
  const complete = calculateNfl32EnhancedProjection(base);
  const incomplete = calculateNfl32EnhancedProjection({
    ...base,
    dataSources: {
      ...base.dataSources,
      sourcesLoaded: [
        'nflverse_stats_player',
        'nflverse_ngs',
        'nflverse_team_stats',
        'nflverse_schedules',
        'nflverse_identity_bridge',
        'odds_api_espn_scoreboard',
      ],
      sourcesMissing: [
        'nflverse_snap_counts',
        'nflverse_injuries_espn',
        'open_meteo',
      ],
    },
  });
  assert.ok(incomplete.confidenceScore < complete.confidenceScore);
  assert.ok(incomplete.dataCompletenessScore < complete.dataCompletenessScore);
  assert.ok(incomplete.stdDev > complete.stdDev);
  assert.ok(['HIGH', 'MEDIUM', 'LOW'].includes(incomplete.confidenceTier));
});

test('wrong-direction projections do not receive perfect edge confidence', () => {
  const over = calculateNfl32EnhancedProjection({
    ...base,
    sportsbookLine: 100,
  });
  const under = calculateNfl32EnhancedProjection({
    ...base,
    sportsbookLine: 100,
    direction: 'under',
  });
  assert.ok(over.confidenceScore < under.confidenceScore);
  assert.ok(under.confidenceScore <= 95);
  assert.ok(over.confidenceScore < 100);
});

test('prop-inapplicable feeds do not lower kicking confidence', () => {
  const result = calculateNfl32EnhancedProjection({
    ...base,
    propType: 'Field Goals Made',
    sportsbookLine: 2.5,
    rolling: {
      ...base.rolling,
      baseline: 2,
      targetsPerGame: null,
      carriesPerGame: null,
      airYardsPerGame: null,
    },
    dataSources: {
      ...base.dataSources,
      sourcesLoaded: [
        'nflverse_stats_player',
        'nflverse_schedules',
        'nflverse_identity_bridge',
        'nflverse_injuries_espn',
        'open_meteo',
        'odds_api_espn_scoreboard',
      ],
      sourcesMissing: [
        'nflverse_snap_counts',
        'nflverse_ngs',
        'nflverse_team_stats',
      ],
    },
  });
  assert.equal(result.dataCompletenessScore, 40);
});
