import { gradePropResult } from './prop-results';
import type { NcaaEvidenceStatus, NcaaModelResult } from './ncaa-model';

export interface ModelPredictionInput {
  externalId: string;
  slateDate: string;
  gameTime: string | null;
  player: string;
  team: string;
  league: string;
  propType: string;
  sportsbookLine: number;
  sportsbook: string;
  odds: string | null;
  direction: 'over' | 'under';
  modelScore: number;
  edgePct: number;
  projection: number | null;
  evidenceStatus: NcaaEvidenceStatus;
  tier: string;
  componentDetails: NcaaModelResult['componentDetails'];
}

export interface GradedPrediction {
  externalId: string;
  slateDate: string;
  gameTime: string | null;
  player: string;
  team: string;
  propType: string;
  sportsbookLine: number;
  sportsbook: string;
  odds: string | null;
  direction: 'over' | 'under';
  modelScore: number;
  tier: string;
  snapshotKind: 'pre-game' | 'reconstructed';
  actualValue: number | null;
  resultStatus: 'hit' | 'miss' | 'push' | 'pending';
  netUnits: number | null;
}

export function parseAmericanOddsProfit(odds: string | null): number | null {
  const value = Number(odds);
  if (!Number.isFinite(value) || value === 0) return null;
  return value > 0 ? value / 100 : 100 / Math.abs(value);
}

export function gradePrediction(
  prediction: Omit<GradedPrediction, 'resultStatus' | 'netUnits'>,
): GradedPrediction {
  const resultStatus = gradePropResult({
    actualValue: prediction.actualValue ?? undefined,
    line: prediction.sportsbookLine,
    direction: prediction.direction,
  });
  const profit = parseAmericanOddsProfit(prediction.odds);
  const netUnits = resultStatus === 'hit'
    ? profit
    : resultStatus === 'miss'
      ? -1
      : resultStatus === 'push'
        ? 0
        : null;

  return { ...prediction, resultStatus, netUnits };
}

export function summarizePredictions(predictions: GradedPrediction[]) {
  const hits = predictions.filter((row) => row.resultStatus === 'hit').length;
  const misses = predictions.filter((row) => row.resultStatus === 'miss').length;
  const pushes = predictions.filter((row) => row.resultStatus === 'push').length;
  const pending = predictions.filter((row) => row.resultStatus === 'pending').length;
  const settled = hits + misses;
  const pricedRows = predictions.filter((row) =>
    row.resultStatus !== 'push'
    && row.resultStatus !== 'pending'
    && row.netUnits !== null
  );
  const netUnits = pricedRows.reduce((sum, row) => sum + (row.netUnits ?? 0), 0);
  const preGame = predictions.filter((row) => row.snapshotKind === 'pre-game').length;
  const tiers = ['Elite', 'High Confidence', 'Strong', 'Watchlist', 'Pass', 'Market only'].map((tier) => {
    const tierRows = predictions.filter((row) => row.tier === tier);
    const tierHits = tierRows.filter((row) => row.resultStatus === 'hit').length;
    const tierMisses = tierRows.filter((row) => row.resultStatus === 'miss').length;
    return {
      tier,
      total: tierRows.length,
      settled: tierHits + tierMisses,
      hits: tierHits,
      misses: tierMisses,
      hitRate: tierHits + tierMisses > 0
        ? Math.round((tierHits / (tierHits + tierMisses)) * 100)
        : null,
    };
  }).filter((row) => row.total > 0);

  return {
    total: predictions.length,
    settled,
    hits,
    misses,
    pushes,
    pending,
    hitRate: settled > 0 ? Math.round((hits / settled) * 100) : null,
    netUnits: pricedRows.length > 0 ? Math.round(netUnits * 100) / 100 : null,
    roi: pricedRows.length > 0
      ? Math.round((netUnits / pricedRows.length) * 1000) / 10
      : null,
    averageModelScore: predictions.length > 0
      ? Math.round(predictions.reduce((sum, row) => sum + row.modelScore, 0) / predictions.length)
      : null,
    preGameCount: preGame,
    reconstructedCount: predictions.length - preGame,
    tiers,
  };
}

export function isModelPredictionInput(value: unknown): value is ModelPredictionInput {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  return (
    typeof input.externalId === 'string'
    && typeof input.slateDate === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(input.slateDate)
    &&     (input.gameTime === null || (
      typeof input.gameTime === 'string'
      && Number.isFinite(Date.parse(input.gameTime))
    ))
    && typeof input.player === 'string'
    && typeof input.team === 'string'
    && typeof input.league === 'string'
    && typeof input.propType === 'string'
    && typeof input.sportsbookLine === 'number'
    && Number.isFinite(input.sportsbookLine)
    && typeof input.sportsbook === 'string'
    && (input.odds === null || typeof input.odds === 'string')
    && (input.direction === 'over' || input.direction === 'under')
    && typeof input.modelScore === 'number'
    && Number.isFinite(input.modelScore)
    && typeof input.edgePct === 'number'
    && Number.isFinite(input.edgePct)
    && (input.projection === null || (
      typeof input.projection === 'number' && Number.isFinite(input.projection)
    ))
    && (
      input.evidenceStatus === 'verified'
      || input.evidenceStatus === 'partial'
      || input.evidenceStatus === 'unverified'
    )
    && typeof input.tier === 'string'
    && Array.isArray(input.componentDetails)
  );
}
