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

export type NflSourceStatus =
  | 'active'
  | 'feed_loaded_no_player_match'
  | 'not_applicable'
  | 'unavailable';

export interface NflDataSourceDetail {
  id: NflDataSourceId;
  label: string;
  status: NflSourceStatus;
  rowsLoaded: number;
  playerMatched: boolean;
  reason: string;
}

export interface NflDataSources {
  sourcesAttempted: number;
  sourcesLoaded: NflDataSourceId[];
  sourcesMissing: NflDataSourceId[];
  seasonUsed: number;
  syncedAt: string;
  sourceDetails?: NflDataSourceDetail[];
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
  details?: Partial<Record<NflDataSourceId, Omit<NflDataSourceDetail, 'id' | 'label'>>>,
): NflDataSources {
  const sourcesLoaded = NFL_DATA_SOURCE_IDS.filter((source) => health[source]);
  const labels: Record<NflDataSourceId, string> = {
    nflverse_stats_player: 'Weekly player stats',
    nflverse_snap_counts: 'Snap counts',
    nflverse_ngs: 'Next-Gen Stats',
    nflverse_team_stats: 'Team defense / pace',
    nflverse_schedules: 'Schedules / venue',
    nflverse_identity_bridge: 'Player ID bridge',
    nflverse_injuries_espn: 'Injuries (nflverse + ESPN)',
    open_meteo: 'Open-Meteo kickoff weather',
    odds_api_espn_scoreboard: 'Odds API + ESPN scoreboard',
  };
  return {
    sourcesAttempted: NFL_DATA_SOURCE_COUNT,
    sourcesLoaded,
    sourcesMissing: NFL_DATA_SOURCE_IDS.filter((source) => !health[source]),
    seasonUsed: season,
    syncedAt: new Date().toISOString(),
    sourceDetails: NFL_DATA_SOURCE_IDS.map((source) => ({
      id: source,
      label: labels[source],
      ...(details?.[source] ?? {
        status: health[source] ? 'active' : 'unavailable',
        rowsLoaded: 0,
        playerMatched: health[source],
        reason: health[source]
          ? 'Feed row used in this projection.'
          : 'Feed did not provide a matching row for this player.',
      }),
    })),
  };
}
