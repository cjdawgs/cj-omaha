import { readNflParquet } from './parquet';
import {
  nflInteger,
  nflText,
  normalizeNflValue,
  type NflEntity,
} from '@/lib/nfl/types';

const BASE = 'https://github.com/nflverse/nflverse-data/releases/download';

export async function loadNflIdentityBridge(
  season: number,
  fetchImpl: typeof fetch = fetch,
) {
  const [players, rosters, depths] = await Promise.all([
    readNflParquet(
      `${BASE}/players/players.parquet`,
      ['gsis_id', 'display_name', 'espn_id', 'pfr_id', 'position', 'latest_team'],
      undefined,
      fetchImpl,
    ),
    readNflParquet(
      `${BASE}/weekly_rosters/roster_weekly_${season}.parquet`,
      ['season', 'week', 'team', 'position', 'gsis_id', 'espn_id', 'pfr_id', 'full_name', 'depth_chart_position'],
      season,
      fetchImpl,
    ),
    readNflParquet(
      `${BASE}/depth_charts/depth_charts_${season}.parquet`,
      ['season', 'team', 'player_name', 'espn_id', 'gsis_id', 'pos_rank'],
      undefined,
      fetchImpl,
    ),
  ]);
  const byGsis = new Map<string, NflEntity>();
  const byNameTeam = new Map<string, NflEntity>();
  const currentDepth = new Map<string, number>();
  for (const row of depths) {
    const gsis = nflText(row.gsis_id);
    const rank = nflInteger(row.pos_rank);
    if (gsis && rank !== null) currentDepth.set(gsis, rank);
  }
  for (const row of players) {
    const gsisId = nflText(row.gsis_id);
    if (!gsisId) continue;
    const entity: NflEntity = {
      gsisId,
      espnAthleteId: nflText(row.espn_id),
      pfrId: nflText(row.pfr_id),
      playerName: nflText(row.display_name) ?? gsisId,
      position: nflText(row.position),
      team: nflText(row.latest_team),
      depthRank: currentDepth.get(gsisId) ?? null,
    };
    byGsis.set(gsisId, entity);
    if (entity.team) byNameTeam.set(
      `${normalizeNflValue(entity.team)}:${normalizeNflValue(entity.playerName)}`,
      entity
    );
  }
  for (const row of rosters) {
    const gsisId = nflText(row.gsis_id);
    if (!gsisId) continue;
    const existing = byGsis.get(gsisId);
    const entity: NflEntity = {
      gsisId,
      espnAthleteId: nflText(row.espn_id) ?? existing?.espnAthleteId ?? null,
      pfrId: nflText(row.pfr_id) ?? existing?.pfrId ?? null,
      playerName: nflText(row.full_name) ?? existing?.playerName ?? gsisId,
      position: nflText(row.position) ?? existing?.position ?? null,
      team: nflText(row.team) ?? existing?.team ?? null,
      depthRank: currentDepth.get(gsisId) ?? existing?.depthRank ?? null,
    };
    byGsis.set(gsisId, entity);
    if (entity.team) byNameTeam.set(
      `${normalizeNflValue(entity.team)}:${normalizeNflValue(entity.playerName)}`,
      entity
    );
  }
  return { byGsis, byNameTeam };
}
