import {
  normalizeNflValue,
  type NflAdvancedUsage,
  type NflEntity,
  type NflInjury,
} from '@/lib/nfl/types';

interface InjuryVacuumInput {
  injuries: NflInjury[];
  playerName: string;
  team: string;
  position: string | null;
  identity: {
    byGsis: Map<string, NflEntity>;
    byNameTeam: Map<string, NflEntity>;
  };
  usage: Map<string, NflAdvancedUsage>;
}

const eligibleStarter = (injury: NflInjury, entity: NflEntity | undefined) => {
  if (injury.status !== 'Out' && injury.status !== 'Doubtful') return false;
  const position = (entity?.position ?? injury.position ?? '').toUpperCase();
  const rank = entity?.depthRank;
  if (rank === null || rank === undefined) return false;
  return position === 'QB'
    ? rank === 1
    : position === 'RB'
      ? rank === 1
      : position === 'WR'
        ? rank <= 2
        : false;
};

const usageFor = (
  entity: NflEntity | undefined,
  injury: NflInjury,
  usage: Map<string, NflAdvancedUsage>,
) => entity?.gsisId
  ? usage.get(entity.gsisId)
    ?? usage.get(`${normalizeNflValue(injury.team)}:${normalizeNflValue(injury.playerName)}`)
  : usage.get(`${normalizeNflValue(injury.team)}:${normalizeNflValue(injury.playerName)}`);

export function calculateNflInjuryVacuum(input: InjuryVacuumInput) {
  const playerKey = normalizeNflValue(input.playerName);
  const teamKey = normalizeNflValue(input.team);
  const position = (input.position ?? '').toUpperCase();
  const eligiblePosition = (candidate: string | null) =>
    candidate?.toUpperCase() === position;
  const candidates = input.injuries.filter((injury) => {
    if (normalizeNflValue(injury.team) !== teamKey
      || normalizeNflValue(injury.playerName) === playerKey) {
      return false;
    }
    const entity = injury.gsisId
      ? input.identity.byGsis.get(injury.gsisId)
      : input.identity.byNameTeam.get(
        `${teamKey}:${normalizeNflValue(injury.playerName)}`
      );
    return eligiblePosition(entity?.position ?? injury.position)
      && eligibleStarter(injury, entity);
  });
  const unavailableIds = new Set(candidates.map((injury) => injury.gsisId).filter(Boolean));
  const healthyTeammates = [...input.identity.byGsis.values()].filter((entity) =>
    normalizeNflValue(entity.team ?? '') === teamKey
    && eligiblePosition(entity.position)
    && !unavailableIds.has(entity.gsisId)
    && entity.depthRank !== null
    && entity.depthRank <= 3
  );
  const recipients = Math.max(1, healthyTeammates.length);
  let redistributedShare = 0;
  const affectedTeammates = candidates.map((injury) => {
    const entity = injury.gsisId
      ? input.identity.byGsis.get(injury.gsisId)
      : input.identity.byNameTeam.get(
        `${teamKey}:${normalizeNflValue(injury.playerName)}`
      );
    const usage = usageFor(entity, injury, input.usage);
    const share = position === 'RB'
      ? usage?.carryShare ?? 0.18
      : position === 'QB'
        ? 0.14
        : usage?.targetShare ?? 0.18;
    redistributedShare += share / recipients;
    return { playerName: injury.playerName, status: injury.status };
  });
  return {
    boostPct: Math.min(18, Math.round(redistributedShare * 1000) / 10),
    affectedTeammates,
  };
}
