export const NFL_DATA_SOURCE_COUNT = 9;

export const NFL_DATA_SOURCE_IDS = [
  'nflverse_stats_player',
  'nflverse_snap_counts',
  'nflverse_ngs',
  'nflverse_team_stats',
  'nflverse_schedules',
  'nflverse_identity_bridge',
  'nflverse_injuries_espn',
  'open_meteo',
  'odds_api_espn_scoreboard',
] as const;

export type NflDataSourceId = typeof NFL_DATA_SOURCE_IDS[number];

export interface NflDataSources {
  sourcesAttempted: number;
  sourcesLoaded: NflDataSourceId[];
  sourcesMissing: NflDataSourceId[];
  seasonUsed: number;
  syncedAt: string;
}

export interface NflSourceHealth {
  source: NflDataSourceId;
  loaded: boolean;
  rows: number;
}

export function withNflSourceTimeout(
  fetchImpl: typeof fetch,
  timeoutMs = 30_000,
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const signal = init?.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    try {
      return await fetchImpl(input, { ...init, signal });
    } finally {
      clearTimeout(timeout);
    }
  };
}

export function buildNflDataSources(
  season: number,
  health: Record<NflDataSourceId, boolean>,
): NflDataSources {
  const sourcesLoaded = NFL_DATA_SOURCE_IDS.filter((source) => health[source]);
  return {
    sourcesAttempted: NFL_DATA_SOURCE_COUNT,
    sourcesLoaded,
    sourcesMissing: NFL_DATA_SOURCE_IDS.filter((source) => !health[source]),
    seasonUsed: season,
    syncedAt: new Date().toISOString(),
  };
}
