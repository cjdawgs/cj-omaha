import { getDateInTimeZone } from '@/lib/slates';

interface ModelPropCandidate {
  id: number;
  player: string;
  league: string;
  propType: string;
  gameTime?: string;
  modelScore: number;
  bookmakers_count?: number;
}

const normalized = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function consolidatePreferredProps<T extends ModelPropCandidate>(
  rows: T[],
  fallbackDate: string,
): T[] {
  const preferred = new Map<string, T>();
  for (const prop of rows) {
    const slateDate = prop.gameTime
      ? getDateInTimeZone(prop.gameTime)
      : fallbackDate;
    const key = [
      prop.league,
      slateDate,
      normalized(prop.player),
      normalized(prop.propType),
    ].join(':');
    const current = preferred.get(key);
    if (!current) {
      preferred.set(key, prop);
      continue;
    }
    const rank = (candidate: T) => [
      Number(candidate.modelScore) || 0,
      Number(candidate.bookmakers_count) || 0,
      Number(candidate.id) || 0,
    ];
    const candidateRank = rank(prop);
    const currentRank = rank(current);
    const candidateWins = candidateRank.some((value, index) =>
      value > (currentRank[index] ?? 0)
      && candidateRank.slice(0, index).every((prior, priorIndex) =>
        prior === (currentRank[priorIndex] ?? 0)
      )
    );
    if (candidateWins) preferred.set(key, prop);
  }
  return [...preferred.values()];
}
