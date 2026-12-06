export type ParquetRecord = Record<string, unknown>;

export interface NflEntity {
  gsisId: string;
  espnAthleteId: string | null;
  pfrId: string | null;
  playerName: string;
  position: string | null;
  team: string | null;
  depthRank: number | null;
}

export interface NflInjury {
  gsisId: string | null;
  espnAthleteId: string | null;
  playerName: string;
  team: string;
  position: string | null;
  status: 'Out' | 'Doubtful' | 'Questionable' | 'Limited' | 'DNP' | 'Other';
  source: 'nflverse' | 'ESPN';
  note: string | null;
}

export interface NflGameContext {
  gameId: string | null;
  week: number | null;
  opponent: string | null;
  isHome: boolean;
  homeTeam: string | null;
  awayTeam: string | null;
  spreadLine: number | null;
  totalLine: number | null;
  roof: string | null;
  surface: string | null;
  restDays: number | null;
  impliedTotal: number | null;
  neutralPace: number | null;
  dropbackEpaAllowed: number | null;
  rushEpaAllowed: number | null;
  pressureRate: number | null;
  manCoverageRate: number | null;
  zoneCoverageRate: number | null;
}

export interface NflAdvancedUsage {
  targetShare: number | null;
  carryShare: number | null;
  airYardsShare: number | null;
  wopr: number | null;
  redZoneTouches: number | null;
  seasonTargetShare: number | null;
  seasonAirYardsShare: number | null;
  seasonWopr: number | null;
  cpoe: number | null;
  timeToThrow: number | null;
  rushYardsOverExpected: number | null;
  routeSeparation: number | null;
}

export const normalizeNflValue = (value: unknown) =>
  String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');

export const nflNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const nflInteger = (value: unknown): number | null => {
  const parsed = nflNumber(value);
  return parsed === null ? null : Math.trunc(parsed);
};

export const nflText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

export const averageNfl = (values: Array<number | null>) => {
  const present = values.filter((value): value is number => value !== null);
  return present.length
    ? present.reduce((sum, value) => sum + value, 0) / present.length
    : null;
};
