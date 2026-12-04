export const NCAA_MODEL_3_2_VERSION = 'NCAA 3.2';

export const NCAA_MODEL_3_2_WEIGHTS = {
  recent3: 10,
  recent5: 5,
  recent10: 3,
  season: 2,
  positionMarketHistory: 16,
  weatherVenue: 10,
  opponentDefense: 15,
  roleHealthWorkload: 12,
  opportunityEfficiency: 10,
  gameScriptPace: 7,
  marketLineValue: 6,
  restTravelSituational: 4,
} as const;

export type NcaaEvidenceStatus =
  | 'verified'
  | 'partial'
  | 'unverified';

export interface NcaaModelInput {
  recent3?: number;
  recent5?: number;
  recent10?: number;
  season?: number;
  positionMarketHistory?: number;
  weatherVenue?: number;
  opponentDefense?: number;
  roleHealthWorkload?: number;
  opportunityEfficiency?: number;
  gameScriptPace?: number;
  marketLineValue?: number;
  restTravelSituational?: number;
  verifiedComponents?: number;
  exactLineVerified?: boolean;
  injuryStatusVerified?: boolean;
  weatherVerified?: boolean;
  matchupVerified?: boolean;
  roleVerified?: boolean;
  sportsbookLine?: number;
  projection?: number;
  direction?: 'over' | 'under';
}

export interface NcaaModelResult {
  modelScore: number;
  evidenceStatus: NcaaEvidenceStatus;
  direction: 'over' | 'under' | null;
  edgePct: number;
  projection: number | null;
  missingGates: string[];
  componentDetails: Array<{
    key: string;
    value: number | null;
    weight: number;
    points: number;
    status: 'evaluated' | 'missing';
  }>;
}

const clampScore = (value: number) =>
  Math.max(0, Math.min(100, Math.round(value)));

export function calculateNcaaModel3_2(input: NcaaModelInput): NcaaModelResult {
  const components = [
    ['recent3', input.recent3, NCAA_MODEL_3_2_WEIGHTS.recent3],
    ['recent5', input.recent5, NCAA_MODEL_3_2_WEIGHTS.recent5],
    ['recent10', input.recent10, NCAA_MODEL_3_2_WEIGHTS.recent10],
    ['season', input.season, NCAA_MODEL_3_2_WEIGHTS.season],
    ['positionMarketHistory', input.positionMarketHistory, NCAA_MODEL_3_2_WEIGHTS.positionMarketHistory],
    ['weatherVenue', input.weatherVenue, NCAA_MODEL_3_2_WEIGHTS.weatherVenue],
    ['opponentDefense', input.opponentDefense, NCAA_MODEL_3_2_WEIGHTS.opponentDefense],
    ['roleHealthWorkload', input.roleHealthWorkload, NCAA_MODEL_3_2_WEIGHTS.roleHealthWorkload],
    ['opportunityEfficiency', input.opportunityEfficiency, NCAA_MODEL_3_2_WEIGHTS.opportunityEfficiency],
    ['gameScriptPace', input.gameScriptPace, NCAA_MODEL_3_2_WEIGHTS.gameScriptPace],
    ['marketLineValue', input.marketLineValue, NCAA_MODEL_3_2_WEIGHTS.marketLineValue],
    ['restTravelSituational', input.restTravelSituational, NCAA_MODEL_3_2_WEIGHTS.restTravelSituational],
  ] as const;

  let weightedScore = 0;
  for (const [, value, weight] of components) {
    if (typeof value === 'number') {
      weightedScore += value * weight;
    }
  }

  const maximumWeight = NCAA_MODEL_3_2_WEIGHTS.recent3
    + NCAA_MODEL_3_2_WEIGHTS.recent5
    + NCAA_MODEL_3_2_WEIGHTS.recent10
    + NCAA_MODEL_3_2_WEIGHTS.season
    + NCAA_MODEL_3_2_WEIGHTS.positionMarketHistory
    + NCAA_MODEL_3_2_WEIGHTS.weatherVenue
    + NCAA_MODEL_3_2_WEIGHTS.opponentDefense
    + NCAA_MODEL_3_2_WEIGHTS.roleHealthWorkload
    + NCAA_MODEL_3_2_WEIGHTS.opportunityEfficiency
    + NCAA_MODEL_3_2_WEIGHTS.gameScriptPace
    + NCAA_MODEL_3_2_WEIGHTS.marketLineValue
    + NCAA_MODEL_3_2_WEIGHTS.restTravelSituational;
  const modelScore = clampScore(weightedScore / maximumWeight);
  const componentDetails = components.map(([key, value, weight]) => ({
    key,
    value: typeof value === 'number' ? value : null,
    weight,
    points: typeof value === 'number'
      ? Math.round((value * weight / maximumWeight) * 10) / 10
      : 0,
    status: typeof value === 'number' ? 'evaluated' as const : 'missing' as const,
  }));

  const missingGates: string[] = [];
  if (!input.exactLineVerified) missingGates.push('exact line');
  if (!input.injuryStatusVerified) missingGates.push('injury/status');
  if (!input.weatherVerified) missingGates.push('weather/venue');
  if (!input.matchupVerified) missingGates.push('defensive matchup');
  if (!input.roleVerified) missingGates.push('role/workload');

  const evidenceStatus: NcaaEvidenceStatus =
    missingGates.length === 0
      ? 'verified'
      : missingGates.length <= 2
        ? 'partial'
        : 'unverified';

  const line = typeof input.sportsbookLine === 'number'
    ? input.sportsbookLine
    : null;
  const projection = typeof input.projection === 'number'
    ? input.projection
    : null;

  let direction: 'over' | 'under' | null = input.direction ?? null;
  if (!direction && projection !== null && line !== null) {
    direction = projection >= line ? 'over' : 'under';
  }

  const edgePct = projection !== null && line !== null && line !== 0
    ? Math.round(((projection - line) / Math.abs(line)) * 1000) / 10
    : 0;

  return {
    modelScore,
    evidenceStatus,
    direction,
    edgePct,
    projection,
    missingGates,
    componentDetails,
  };
}
