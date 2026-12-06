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

export interface NcaaPropModelInput {
  sportsbookLine: number;
  propType: string;
  sportsbook: string;
  direction?: 'over' | 'under';
  workloadScore?: number | null;
  matchupScore?: number | null;
  marketScore?: number | null;
  bookmakers_count?: number | null;
  roster_verified?: boolean | null;
  injuryStatus?: string | null;
  roleStatus?: string;
  seasonStats?: Array<{
    category: string;
    stat_type: string;
    percentile?: number;
  }> | null;
  opponentAnalytics?: Array<{
    stat_type: string;
    percentile: number;
  }> | null;
  teamAnalytics?: Array<{
    stat_type: string;
    percentile: number;
  }> | null;
  gameContext?: {
    venue: string | null;
    indoor: boolean | null;
    neutralSite: boolean | null;
    conferenceGame: boolean | null;
    restDays: number | null;
  } | null;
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

  const maximumWeight = components.reduce((sum, [, value, weight]) =>
    typeof value === 'number' ? sum + weight : sum
  , 0);
  const modelScore = maximumWeight > 0
    ? clampScore(weightedScore / maximumWeight)
    : 0;
  const componentDetails = components.map(([key, value, weight]) => ({
    key,
    value: typeof value === 'number' ? value : null,
    weight: typeof value === 'number' ? weight : 0,
    points: typeof value === 'number'
      ? Math.round((value * weight / Math.max(1, maximumWeight)) * 10) / 10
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

export function calculateNcaaPropEdge(prop: NcaaPropModelInput) {
  const workload = prop.workloadScore == null ? undefined : Number(prop.workloadScore);
  const matchup = prop.matchupScore == null ? undefined : Number(prop.matchupScore);
  const market = prop.marketScore == null ? undefined : Number(prop.marketScore);
  const line = Number(prop.sportsbookLine);
  const statProfile = prop.propType === 'Pass Interceptions'
    ? { category: 'passing', target: 'INT', volume: 'ATT', efficiency: 'YPA' }
    : prop.propType === 'Pass Attempts'
      ? { category: 'passing', target: 'ATT', volume: 'ATT', efficiency: 'YPA' }
      : prop.propType === 'Pass Completions'
        ? { category: 'passing', target: 'COMPLETIONS', volume: 'ATT', efficiency: 'PCT' }
        : prop.propType === 'Receiving Targets'
          ? { category: 'receiving', target: 'TGT', volume: 'REC', efficiency: 'YPR' }
          : prop.propType === 'Punts'
            ? { category: 'punting', target: 'PUNTS', volume: 'PUNTS', efficiency: 'AVG' }
            : prop.propType === 'Punt Yards'
              ? { category: 'punting', target: 'YDS', volume: 'PUNTS', efficiency: 'AVG' }
              : prop.propType === 'Punt Average'
                ? { category: 'punting', target: 'AVG', volume: 'PUNTS', efficiency: 'YDS' }
                : prop.propType === 'Longest Punt'
                  ? { category: 'punting', target: 'LONG', volume: 'PUNTS', efficiency: 'AVG' }
                  : prop.propType === 'Field Goals Made'
          ? { category: 'kicking', target: 'FGM', volume: 'FGA', efficiency: 'PCT' }
          : prop.propType === 'Kicking Points'
            ? { category: 'kicking', target: 'PTS', volume: 'FGA', efficiency: 'PCT' }
            : prop.propType === 'Tackles + Assists'
              ? { category: 'defensive', target: 'TOT', volume: 'SOLO', efficiency: 'TFL' }
              : prop.propType === 'Sacks'
                ? { category: 'defensive', target: 'SACKS', volume: 'TOT', efficiency: 'TFL' }
                : prop.propType === 'Defensive Interceptions'
                  ? { category: 'defensive', target: 'INT', volume: 'PD', efficiency: 'TOT' }
                  : prop.propType.includes('Passing')
    ? { category: 'passing', target: prop.propType.includes('TD') ? 'TD' : 'YDS', volume: 'ATT', efficiency: prop.propType.includes('TD') ? 'PCT' : 'YPA' }
    : prop.propType.includes('Receiving') || prop.propType.includes('Receptions')
      ? { category: 'receiving', target: prop.propType.includes('Receptions') ? 'REC' : 'YDS', volume: 'REC', efficiency: 'YPR' }
      : { category: 'rushing', target: prop.propType.includes('TD') ? 'TD' : 'YDS', volume: 'CAR', efficiency: 'YPC' };
  const getStatPercentile = (statType: string) =>
    prop.seasonStats?.find((stat) =>
      stat.category === statProfile.category && stat.stat_type === statType
    )?.percentile;
  const season = getStatPercentile(statProfile.target);
  const roleHealthWorkload = getStatPercentile(statProfile.volume);
  const opportunityEfficiency = getStatPercentile(statProfile.efficiency);
  const positionMarketHistory = prop.bookmakers_count
    ? Math.min(100, 40 + prop.bookmakers_count * 12)
    : undefined;
  const getRecent = (window: string) =>
    prop.seasonStats?.find((stat) =>
      stat.category === window
      && stat.stat_type === `${statProfile.category}:${statProfile.target}`
    )?.percentile;
  const opponentMetric = prop.propType.includes('Rushing')
    ? 'defense.rushingPlays.ppa'
    : 'defense.passingPlays.ppa';
  const opponentDefense = prop.opponentAnalytics
    ?.find((metric) => metric.stat_type === opponentMetric)?.percentile;
  const gameScriptPace = prop.teamAnalytics
    ?.find((metric) => metric.stat_type === 'offense.plays')?.percentile;
  const weatherVenue = prop.gameContext
    ? prop.gameContext.indoor === true ? 90 : prop.gameContext.venue ? 55 : undefined
    : undefined;
  const restTravelSituational = prop.gameContext?.restDays == null
    ? undefined
    : Math.max(35, Math.min(100, 55 + prop.gameContext.restDays * 5
      - (prop.gameContext.neutralSite ? 10 : 0)
      - (prop.gameContext.conferenceGame ? 5 : 0)));

  return calculateNcaaModel3_2({
    recent3: getRecent('recent3'),
    recent5: getRecent('recent5'),
    recent10: getRecent('recent10'),
    season,
    positionMarketHistory,
    weatherVenue,
    roleHealthWorkload: workload ?? roleHealthWorkload,
    opponentDefense: matchup ?? opponentDefense,
    opportunityEfficiency,
    gameScriptPace,
    restTravelSituational,
    marketLineValue: market,
    exactLineVerified: Boolean(prop.sportsbook && Number.isFinite(line)),
    injuryStatusVerified: prop.injuryStatus !== undefined,
    weatherVerified: weatherVenue !== undefined,
    matchupVerified: matchup !== undefined || opponentDefense !== undefined,
    roleVerified: prop.roster_verified === true || prop.roleStatus !== undefined,
    sportsbookLine: line,
    direction: prop.direction,
  });
}
