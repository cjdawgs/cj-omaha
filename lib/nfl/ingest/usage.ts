import { readNflParquet } from './parquet';
import {
  averageNfl,
  nflInteger,
  nflNumber,
  nflText,
  normalizeNflValue,
  type NflAdvancedUsage,
} from '@/lib/nfl/types';

const BASE = 'https://github.com/nflverse/nflverse-data/releases/download';

export async function loadNflAdvancedUsage(
  season: number,
  asOfWeek: number | null,
  fetchImpl: typeof fetch = fetch,
) {
  const stats = await readNflParquet(
      `${BASE}/stats_player/stats_player_week_${season}.parquet`,
      [
        'season', 'week', 'player_id', 'player_display_name', 'recent_team',
        'target_share', 'air_yards_share', 'wopr', 'targets', 'carries',
        'rushing_attempts', 'receptions', 'receiving_yards',
        'receiving_air_yards',
      ],
      season,
      fetchImpl,
    );
  const passing = await readNflParquet(
      `${BASE}/nextgen_stats/ngs_passing.parquet`,
      [
        'season', 'week', 'player_gsis_id', 'completion_percentage_above_expectation',
        'avg_time_to_throw',
      ],
      season,
      fetchImpl,
    );
  const receiving = await readNflParquet(
      `${BASE}/nextgen_stats/ngs_receiving.parquet`,
      ['season', 'week', 'player_gsis_id', 'avg_separation'],
      season,
      fetchImpl,
    );
  const rushing = await readNflParquet(
      `${BASE}/nextgen_stats/ngs_rushing.parquet`,
      ['season', 'week', 'player_gsis_id', 'rush_yards_over_expected_per_att'],
      season,
      fetchImpl,
    );
  const pbp = await readNflParquet(
      `${BASE}/pbp/play_by_play_${season}.parquet`,
      [
        'season', 'week', 'yardline_100', 'play_type', 'receiver_player_id',
        'receiver_id', 'rusher_player_id', 'posteam', 'defteam',
      ],
      season,
      fetchImpl,
    ).catch(() => []);
  const redZoneTouches = new Map<string, number>();
  for (const play of pbp) {
    const week = nflInteger(play.week);
    const yardline = nflNumber(play.yardline_100);
    if (
      yardline === null
      || yardline > 20
      || asOfWeek !== null && week !== null && week >= asOfWeek
    ) continue;
    const playerId = nflText(play.receiver_player_id)
      ?? nflText(play.receiver_id)
      ?? nflText(play.rusher_player_id);
    if (!playerId) continue;
    redZoneTouches.set(playerId, (redZoneTouches.get(playerId) ?? 0) + 1);
  }
  const nextGen = new Map<string, { cpoe: number | null; timeToThrow: number | null; ryoe: number | null }>();
  for (const row of [...passing, ...rushing]) {
    const id = nflText(row.player_gsis_id);
    if (!id) continue;
    const week = nflInteger(row.week);
    if (asOfWeek !== null && week !== null && week >= asOfWeek) continue;
    const current = nextGen.get(id) ?? { cpoe: null, timeToThrow: null, ryoe: null };
    nextGen.set(id, {
      cpoe: nflNumber(row.completion_percentage_above_expectation) ?? current.cpoe,
      timeToThrow: nflNumber(row.avg_time_to_throw) ?? current.timeToThrow,
      ryoe: nflNumber(row.rush_yards_over_expected_per_att) ?? current.ryoe,
    });
  }
  const receivingSeparation = new Map<string, number>();
  for (const row of receiving) {
    const id = nflText(row.player_gsis_id);
    const separation = nflNumber(row.avg_separation);
    const week = nflInteger(row.week);
    if (asOfWeek !== null && week !== null && week >= asOfWeek) continue;
    if (id && separation !== null) receivingSeparation.set(id, separation);
  }
  const grouped = new Map<string, Array<Record<string, unknown>>>();
  const carriesByTeamWeek = new Map<string, number>();
  for (const row of stats) {
    const week = nflInteger(row.week);
    if (asOfWeek !== null && week !== null && week >= asOfWeek) continue;
    const id = nflText(row.player_id);
    const name = nflText(row.player_display_name);
    const team = nflText(row.recent_team);
    if (team && week !== null) {
      const teamWeek = `${normalizeNflValue(team)}:${week}`;
      carriesByTeamWeek.set(
        teamWeek,
        (carriesByTeamWeek.get(teamWeek) ?? 0)
          + (nflNumber(row.carries) ?? nflNumber(row.rushing_attempts) ?? 0),
      );
    }
    if (id) grouped.set(id, [...(grouped.get(id) ?? []), row]);
    if (name && team) {
      const key = `${normalizeNflValue(team)}:${normalizeNflValue(name)}`;
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
  }
  const result = new Map<string, NflAdvancedUsage>();
  for (const [key, rows] of grouped) {
    rows.sort((left, right) => (nflInteger(right.week) ?? 0) - (nflInteger(left.week) ?? 0));
    const recent = rows.slice(0, 4);
    const playerId = nflText(recent[0]?.player_id);
    const ngs = playerId ? nextGen.get(playerId) : null;
    result.set(key, {
      targetShare: averageNfl(recent.map((row) => nflNumber(row.target_share))),
      carryShare: averageNfl(recent.map((row) => {
        const team = nflText(row.recent_team);
        const week = nflInteger(row.week);
        const carries = nflNumber(row.carries) ?? nflNumber(row.rushing_attempts);
        const total = team !== null && week !== null
          ? carriesByTeamWeek.get(`${normalizeNflValue(team)}:${week}`) ?? 0
          : 0;
        return carries !== null && total > 0 ? carries / total : null;
      })),
      airYardsShare: averageNfl(recent.map((row) => nflNumber(row.air_yards_share))),
      wopr: averageNfl(recent.map((row) => nflNumber(row.wopr))),
      redZoneTouches: playerId ? redZoneTouches.get(playerId) ?? 0 : null,
      seasonTargetShare: averageNfl(rows.map((row) => nflNumber(row.target_share))),
      seasonAirYardsShare: averageNfl(rows.map((row) => nflNumber(row.air_yards_share))),
      seasonWopr: averageNfl(rows.map((row) => nflNumber(row.wopr))),
      cpoe: ngs?.cpoe ?? null,
      timeToThrow: ngs?.timeToThrow ?? null,
      rushYardsOverExpected: ngs?.ryoe ?? null,
      routeSeparation: playerId ? receivingSeparation.get(playerId) ?? null : null,
    });
  }
  return result;
}
