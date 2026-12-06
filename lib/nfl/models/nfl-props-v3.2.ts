import {
  calculateNfl32Projection as calculateBaseProjection,
  type Nfl32ProjectionInput,
  type Nfl32Projection as BaseProjection,
} from '@/lib/models/nfl-props-v3.2';
import type {
  NflAdvancedUsage,
  NflGameContext,
  NflInjury,
} from '@/lib/nfl/types';
import type { NflDataSources } from '@/lib/nfl/source-health';

export interface Nfl32EnhancedInput extends Nfl32ProjectionInput {
  advancedUsage: NflAdvancedUsage | null;
  gameContext: NflGameContext | null;
  injury: NflInjury | null;
  injuryVacuumBoostPct: number;
  dataSources: NflDataSources;
  marketProbability: number | null;
}

export interface Nfl32EnhancedProjection extends BaseProjection {
  injuryVacuumBoostPct: number;
  drivers: string[];
  dataCompletenessScore: number;
  signalAlignmentScore: number;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, value));

const tier = (score: number): BaseProjection['confidenceTier'] =>
  score >= 75 ? 'HIGH' : score >= 50 ? 'MEDIUM' : 'LOW';

const applicableSourcesFor = (propType: string, isDome: boolean) => {
  const relevant = [
    'nflverse_stats_player',
    'nflverse_schedules',
    'nflverse_identity_bridge',
    'nflverse_injuries_espn',
    'odds_api_espn_scoreboard',
  ] as Array<NflDataSources['sourcesLoaded'][number]>;
  const isKicking = /Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt/.test(propType);
  const isDefense = /Tackles|Sacks|Defensive Interceptions/.test(propType);
  if (!isKicking) relevant.push('nflverse_snap_counts');
  if (!isKicking && !isDefense) {
    relevant.push('nflverse_ngs', 'nflverse_team_stats');
  }
  if (!isDefense && !isDome) relevant.push('open_meteo');
  return new Set(relevant);
};

const normalCdf = (value: number) => {
  const sign = value < 0 ? -1 : 1;
  const absolute = Math.abs(value) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absolute);
  const erf = sign * (1 - (
    (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
      + 0.254829592) * t
  ) * Math.exp(-absolute * absolute));
  return 0.5 * (1 + erf);
};

export function calculateNfl32EnhancedProjection(
  input: Nfl32EnhancedInput,
): Nfl32EnhancedProjection {
  const usageBoost = input.advancedUsage?.wopr == null
    ? 1
    : Math.max(0.94, Math.min(1.08, 1 + (input.advancedUsage.wopr - 0.5) * 0.08));
  const volumeShare = input.advancedUsage?.targetShare == null
    ? 1
    : Math.max(0.94, Math.min(1.08, 0.94 + input.advancedUsage.targetShare * 0.32));
  const separationBoost = input.advancedUsage?.routeSeparation == null
    ? 1
    : Math.max(0.97, Math.min(1.04, 1 + (input.advancedUsage.routeSeparation - 2.5) * 0.012));
  const impliedTotalBoost = input.gameContext?.impliedTotal == null
    ? 1
    : Math.max(0.94, Math.min(1.08, 1 + (input.gameContext.impliedTotal - 23) * 0.007));
  const injuryMultiplier = input.injury?.status === 'Out'
    ? 0.35
    : input.injury?.status === 'Doubtful'
      ? 0.6
      : input.injury?.status === 'Questionable' || input.injury?.status === 'Limited'
        ? 0.9
        : 1;
  const vacuumMultiplier = 1 + input.injuryVacuumBoostPct / 100;
  const baseInput = {
    ...input,
    rolling: {
      ...input.rolling,
      baseline: input.rolling.baseline
        * usageBoost
        * volumeShare
        * separationBoost
        * impliedTotalBoost
        * injuryMultiplier
        * vacuumMultiplier,
    },
  };
  const base = calculateBaseProjection(baseInput);
  const directionSign = input.direction === 'over' ? 1 : -1;
  const sourceSet = new Set(input.dataSources.sourcesLoaded);
  const applicableSources = applicableSourcesFor(input.propType, input.weather.isDome);
  const applicableLoaded = [...sourceSet].filter((source) =>
    applicableSources.has(source)
  ).length;
  const sampleFactor = clamp(input.rolling.sampleSize / 3, 0, 1);
  const completenessBeforePenalties =
    (applicableLoaded / Math.max(1, applicableSources.size)) * 25
    + sampleFactor * 15;
  const keyFeedPenalty =
    (sourceSet.has('nflverse_snap_counts')
      || !applicableSources.has('nflverse_snap_counts') ? 0 : 8)
    + (sourceSet.has('nflverse_injuries_espn') ? 0 : 8)
    + (applicableSources.has('open_meteo') && !sourceSet.has('open_meteo') ? 10 : 0);
  const dataCompletenessScore = clamp(
    completenessBeforePenalties - keyFeedPenalty,
    0,
    40,
  );
  const projectionScale = Math.max(1, Math.abs(base.projectedValue));
  const missingSourceRatio =
    Math.max(0, applicableSources.size - applicableLoaded)
    / Math.max(1, applicableSources.size);
  const injuryUncertainty = input.injury?.status === 'Questionable'
    || input.injury?.status === 'Limited'
    || input.injury?.status === 'DNP'
    ? 1.08
    : 1;
  const stdDev = base.stdDev
    * (1 + missingSourceRatio * 0.3)
    * injuryUncertainty;
  const zScore = (input.sportsbookLine - base.projectedValue) / stdDev;
  const winProbability = clamp(
    (input.direction === 'over' ? 1 - normalCdf(zScore) : normalCdf(zScore)) * 100,
    1,
    99,
  );
  const selectedEdge = Math.max(0, base.edgePct);
  const edgeScore = clamp(selectedEdge * 0.9, 0, 18);
  const probabilityScore = clamp(
    (winProbability - 50) / 49,
    0,
    1,
  ) * 20;
  const varianceScore = clamp(
    12 - (stdDev / projectionScale) * 12,
    0,
    12,
  );
  const signals = [
    (usageBoost * volumeShare * separationBoost) - 1,
    (input.gameContext?.dropbackEpaAllowed ?? input.defense.dropbackEpaAllowed) == null
      ? 0
      : ((input.propType.includes('Rushing')
        ? input.gameContext?.rushEpaAllowed ?? input.defense.rushEpaAllowed
        : input.gameContext?.dropbackEpaAllowed ?? input.defense.dropbackEpaAllowed
      ) ?? 0),
    impliedTotalBoost - 1,
  ];
  const agreement = signals.reduce((sum, signal) => {
    if (Math.abs(signal) < 0.005) return sum + 0.5;
    return sum + (Math.sign(signal) === directionSign ? 1 : 0);
  }, 0) / signals.length;
  const marketAdjustment = input.marketProbability == null
    ? 0
    : clamp(
      (input.marketProbability - 0.5) * 10,
      -3,
      3,
    );
  const alignmentScore = clamp(
    edgeScore + probabilityScore + varianceScore + agreement * 10 + marketAdjustment,
    0,
    60,
  );
  const confidenceScore = Math.round(clamp(
    dataCompletenessScore + alignmentScore,
    0,
    95,
  ));
  const drivers = [
    `${Math.round((usageBoost - 1) * 100)}% usage-share adjustment`,
    input.gameContext?.opponent
      ? `${input.gameContext.opponent} defense: ${
        input.gameContext.dropbackEpaAllowed == null
          ? 'EPA unavailable'
          : `${input.gameContext.dropbackEpaAllowed.toFixed(3)} dropback EPA/play`
      }`
      : 'Opponent defensive EPA unavailable',
    input.injury
      ? `Injury: ${input.injury.status}${input.injury.note ? ` (${input.injury.note})` : ''}`
      : 'No injury flag',
    input.injuryVacuumBoostPct > 0
      ? `+${input.injuryVacuumBoostPct}% teammate injury vacuum`
      : 'No teammate injury vacuum',
    input.gameContext?.impliedTotal == null
      ? 'Implied total unavailable'
      : `${input.gameContext.impliedTotal.toFixed(1)} implied team total`,
  ];
  const americanOdds = Number(input.odds);
  const winProfit = Number.isFinite(americanOdds) && americanOdds !== 0
    ? americanOdds > 0
      ? americanOdds / 100
      : 100 / Math.abs(americanOdds)
    : 100 / 110;
  const expectedValue = (winProbability / 100) * winProfit
    - (1 - winProbability / 100);
  return {
    ...base,
    stdDev: Math.round(stdDev * 10) / 10,
    winProbability: Math.round(winProbability * 10) / 10,
    expectedValue: Math.round(expectedValue * 100) / 100,
    confidenceTier: tier(confidenceScore),
    confidenceScore,
    injuryVacuumBoostPct: input.injuryVacuumBoostPct,
    dataCompletenessScore: Math.round(dataCompletenessScore),
    signalAlignmentScore: Math.round(alignmentScore),
    drivers,
  };
}
