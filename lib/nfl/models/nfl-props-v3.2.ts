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

export interface Nfl32EnhancedInput extends Nfl32ProjectionInput {
  advancedUsage: NflAdvancedUsage | null;
  gameContext: NflGameContext | null;
  injury: NflInjury | null;
  injuryVacuumBoostPct: number;
}

export interface Nfl32EnhancedProjection extends BaseProjection {
  injuryVacuumBoostPct: number;
  drivers: string[];
}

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
  return {
    ...base,
    injuryVacuumBoostPct: input.injuryVacuumBoostPct,
    drivers,
  };
}
