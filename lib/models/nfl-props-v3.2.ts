import { NFL_32_VARIANCE } from '@/lib/nfl/models/calibration-constants';

export const NFL_MODEL_3_2_VERSION = 'NFL 3.2';
export const STATSBOMB_NFL_32_CALIBRATION = {
  pressureRate: {
    low: 1.04,
    average: 1,
    high: 0.94,
  },
  depthOfTarget: {
    short: 1.025,
    intermediate: 1,
    deep: 0.965,
  },
  routeTreeEfficiency: {
    quickGame: 1.025,
    intermediate: 1.015,
    vertical: 0.985,
  },
} as const;

export interface Nfl32RollingStats {
  baseline: number;
  targetsPerGame: number | null;
  carriesPerGame: number | null;
  snapShare: number | null;
  airYardsPerGame: number | null;
  epaPerPlay: number | null;
  cpoe: number | null;
  nextGenRouteEfficiency: number | null;
  sampleSize: number;
}

export interface Nfl32Defense {
  dropbackEpaAllowed: number | null;
  rushEpaAllowed: number | null;
  sampleSize: number;
}

export interface Nfl32Weather {
  windMph: number | null;
  gustsMph: number | null;
  tempF: number | null;
  precipMm: number | null;
  weatherMultiplier: number;
  isDome: boolean;
  stadium: string;
}

export interface Nfl32ProjectionInput {
  propType: string;
  sportsbookLine: number;
  direction: 'over' | 'under';
  rolling: Nfl32RollingStats;
  defense: Nfl32Defense;
  weather: Nfl32Weather;
  marketConfidence?: number | null;
  odds?: string | null;
}

export type Nfl32ConfidenceTier =
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW';

export interface Nfl32Projection {
  projectedValue: number;
  stdDev: number;
  winProbability: number;
  edgePct: number;
  confidenceTier: Nfl32ConfidenceTier;
  confidenceScore: number;
  expectedValue: number;
  weatherMultiplier: number;
  components: Array<{
    key: string;
    value: number | null;
    weight: number;
    contribution: number;
  }>;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, value));

const averageEpaAdjustment = (value: number | null) =>
  value == null ? 1 : clamp(1 + value * 0.22, 0.88, 1.12);

const confidenceTier = (score: number): Nfl32ConfidenceTier => {
  if (score >= 75) return 'HIGH';
  if (score >= 50) return 'MEDIUM';
  return 'LOW';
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

const defenseMultiplier = (input: Nfl32ProjectionInput) => {
  if (/(Interceptions|Tackles|Sacks|Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt)/.test(input.propType)) {
    return 1;
  }
  const isPass = input.propType.includes('Pass') || input.propType.includes('Receiving')
    || input.propType === 'Receptions';
  const epa = isPass ? input.defense.dropbackEpaAllowed : input.defense.rushEpaAllowed;
  return epa == null ? 1 : clamp(1 + epa * 0.18, 0.9, 1.1);
};

const usageMultiplier = (input: Nfl32ProjectionInput) => {
  if (/(Interceptions|Tackles|Sacks|Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt)/.test(input.propType)) {
    return 1;
  }
  const rolling = input.rolling;
  const isReceiving = input.propType.includes('Receiving') || input.propType === 'Receptions';
  const isRushing = input.propType.includes('Rushing');
  const workload = isReceiving
    ? rolling.targetsPerGame
    : isRushing
      ? rolling.carriesPerGame
      : rolling.airYardsPerGame;
  const workloadFloor = isReceiving ? 5 : isRushing ? 12 : 180;
  const workloadRatio = workload == null ? 1 : workload / workloadFloor;
  const snapAdjustment = rolling.snapShare == null ? 1 : 0.92 + rolling.snapShare * 0.16;
  return clamp(workloadRatio * 0.08 + 0.96, 0.92, 1.1) * clamp(snapAdjustment, 0.92, 1.08);
};

const efficiencyMultiplier = (input: Nfl32ProjectionInput) => {
  if (/(Interceptions|Tackles|Sacks|Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt)/.test(input.propType)) {
    return 1;
  }
  const cpoe = input.rolling.cpoe;
  const cpoeAdjustment = cpoe == null
    ? 1
    : clamp(1 + (cpoe / 100) * 0.08, 0.96, 1.04);
  const pressureWeight = input.propType.includes('Pass')
    ? STATSBOMB_NFL_32_CALIBRATION.pressureRate.average
    : 1;
  const routeWeight = input.propType === 'Receptions'
    ? STATSBOMB_NFL_32_CALIBRATION.routeTreeEfficiency.quickGame
    : input.propType.includes('Receiving')
      ? STATSBOMB_NFL_32_CALIBRATION.routeTreeEfficiency.intermediate
      : 1;
  const nextGenWeight = input.rolling.nextGenRouteEfficiency == null
    ? 1
    : clamp(input.rolling.nextGenRouteEfficiency, 0.94, 1.06);
  const depthWeight = (input.propType.includes('Receiving')
    || input.propType.includes('Pass'))
    ? STATSBOMB_NFL_32_CALIBRATION.depthOfTarget.intermediate
    : 1;
  return cpoeAdjustment * pressureWeight * routeWeight * depthWeight * nextGenWeight;
};

export function calculateNfl32Projection(input: Nfl32ProjectionInput): Nfl32Projection {
  const baseline = Math.max(0, input.rolling.baseline);
  const rollingEpa = averageEpaAdjustment(input.rolling.epaPerPlay);
  const defense = defenseMultiplier(input);
  const usage = usageMultiplier(input);
  const efficiency = efficiencyMultiplier(input);
  const weather = clamp(input.weather.weatherMultiplier, 0.75, 1.05);
  const projectedValue = baseline * rollingEpa * defense * usage * efficiency * weather;
  const baselineSpread = baseline * (
    NFL_32_VARIANCE[input.propType as keyof typeof NFL_32_VARIANCE] ?? 0.42
  );
  const sampleReliability = clamp(input.rolling.sampleSize / 4, 0.35, 1);
  const defenseReliability = clamp(input.defense.sampleSize / 4, 0.35, 1);
  const stdDev = Math.max(
    1,
    baselineSpread / Math.sqrt(sampleReliability)
      * (0.9 + (1 - sampleReliability) * 0.35)
      * (0.95 + (1 - defenseReliability) * 0.15)
  );
  const zScore = (input.sportsbookLine - projectedValue) / stdDev;
  const rawWinProbability = input.direction === 'over'
    ? 1 - normalCdf(zScore)
    : normalCdf(zScore);
  const winProbability = clamp(rawWinProbability * 100, 1, 99);
  const signedEdge = input.direction === 'over'
    ? projectedValue - input.sportsbookLine
    : input.sportsbookLine - projectedValue;
  const edgePct = input.sportsbookLine === 0
    ? 0
    : (signedEdge / Math.abs(input.sportsbookLine)) * 100;
  const selectedEdge = Math.max(0, edgePct);
  const sampleEvidence = clamp(input.rolling.sampleSize / 4, 0, 1) * 24;
  const defenseEvidence = clamp(input.defense.sampleSize / 4, 0, 1) * 10;
  const marketEvidence = clamp((input.marketConfidence ?? 0) / 100, 0, 1) * 8;
  const directionalProbability = clamp((winProbability - 50) / 49, 0, 1) * 28;
  const edgeEvidence = clamp(selectedEdge / 18, 0, 1) * 18;
  const varianceEvidence = clamp(
    8 - (stdDev / Math.max(1, Math.abs(projectedValue))) * 8,
    0,
    8,
  );
  const weatherEvidence = input.weather.isDome
    ? 4
    : clamp(weather - 0.75, 0, 1) * 4;
  const evidenceScore = sampleEvidence
    + defenseEvidence
    + marketEvidence
    + directionalProbability
    + edgeEvidence
    + varianceEvidence
    + weatherEvidence;
  const confidenceScore = Math.round(clamp(evidenceScore, 0, 92));
  const americanOdds = Number(input.odds);
  const winProfit = Number.isFinite(americanOdds) && americanOdds !== 0
    ? americanOdds > 0
      ? americanOdds / 100
      : 100 / Math.abs(americanOdds)
    : 100 / 110;
  const expectedValue = (winProbability / 100) * winProfit
    - (1 - winProbability / 100);
  const components = [
    { key: 'rolling usage', value: usage, weight: 30 },
    { key: 'rolling EPA', value: rollingEpa, weight: 20 },
    { key: 'opponent defense', value: defense, weight: 20 },
    { key: 'route/pressure efficiency', value: efficiency, weight: 15 },
    { key: 'weather', value: weather, weight: 15 },
  ].map((component) => ({
    ...component,
    contribution: Math.round((component.value - 1) * baseline * component.weight) / 100,
  }));

  return {
    projectedValue: Math.round(projectedValue * 10) / 10,
    stdDev: Math.round(stdDev * 10) / 10,
    winProbability: Math.round(winProbability * 10) / 10,
    edgePct: Math.round(edgePct * 10) / 10,
    confidenceTier: confidenceTier(confidenceScore),
    confidenceScore,
    expectedValue: Math.round(expectedValue * 100) / 100,
    weatherMultiplier: weather,
    components,
  };
}
