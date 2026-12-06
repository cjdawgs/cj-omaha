import { readNflParquet } from './parquet';
import {
  averageNfl,
  nflInteger,
  nflNumber,
  nflText,
  normalizeNflValue,
  type NflGameContext,
} from '@/lib/nfl/types';

const BASE = 'https://github.com/nflverse/nflverse-data/releases/download';

export async function loadNflGameContexts(
  season: number,
  slateDate: string,
  fetchImpl: typeof fetch = fetch,
) {
  let participationSeason = season;
  for (let candidate = season; candidate >= season - 2; candidate -= 1) {
    const response = await fetchImpl(
      `${BASE}/pbp_participation/pbp_participation_${candidate}.parquet`,
      { method: 'HEAD' },
    );
    if (response.ok) {
      participationSeason = candidate;
      break;
    }
  }
  const teamStats = await readNflParquet(
      `${BASE}/stats_team/stats_team_week_${season}.parquet`,
      [
        'season', 'week', 'team', 'opponent_team', 'attempts', 'carries',
        'passing_epa', 'rushing_epa', 'def_sacks', 'def_qb_hits',
      ],
      season,
      fetchImpl,
    ).catch(() => []);
  const schedules = await readNflParquet(
      `${BASE}/schedules/games.parquet`,
      [
        'game_id', 'season', 'week', 'gameday', 'away_team', 'home_team',
        'away_rest', 'home_rest', 'spread_line', 'total_line', 'roof', 'surface',
      ],
      season,
      fetchImpl,
    );
  const participation = await readNflParquet(
      `${BASE}/pbp_participation/pbp_participation_${participationSeason}.parquet`,
      [
        'nflverse_game_id', 'play_id', 'defense_man_zone_type',
        'defense_coverage_type', 'was_pressure',
      ],
      undefined,
      fetchImpl,
    ).catch(() => []);
  const participationPbp = await readNflParquet(
      `${BASE}/pbp/play_by_play_${participationSeason}.parquet`,
      ['game_id', 'play_id', 'defteam'],
      participationSeason,
      fetchImpl,
    ).catch(() => []);

  const defenseByGame = new Map<string, string>();
  for (const play of participationPbp) {
    const gameId = nflText(play.game_id);
    const playId = nflInteger(play.play_id);
    const defense = nflText(play.defteam);
    if (gameId && playId !== null && defense) {
      defenseByGame.set(`${gameId}:${playId}`, defense);
    }
  }
  const coverage = new Map<string, number[]>();
  for (const play of participation) {
    const gameId = nflText(play.nflverse_game_id);
    const playId = nflInteger(play.play_id);
    if (!gameId || playId === null) continue;
    const defense = defenseByGame.get(`${gameId}:${playId}`);
    if (!defense) continue;
    const coverageType = (nflText(play.defense_man_zone_type)
      ?? nflText(play.defense_coverage_type)
      ?? '').toLowerCase();
    const values = coverage.get(defense) ?? [0, 0, 0];
    values[0] += coverageType.includes('man') ? 1 : 0;
    values[1] += coverageType.includes('zone') ? 1 : 0;
    values[2] += 1;
    coverage.set(defense, values);
  }

  const relevantSchedules = schedules.filter((game) =>
    nflText(game.gameday) === slateDate
  );
  const contexts = new Map<string, NflGameContext>();
  for (const game of relevantSchedules) {
    const home = nflText(game.home_team);
    const away = nflText(game.away_team);
    if (!home || !away) continue;
    const contextFor = (team: string, opponent: string, isHome: boolean) => {
      const teamKey = normalizeNflValue(team);
      const defenseRows = teamStats.filter((row) =>
        normalizeNflValue(nflText(row.opponent_team) ?? '') === teamKey
      );
      const recent = defenseRows.slice(-4);
      const passEpa = averageNfl(recent.map((row) => {
        const attempts = nflNumber(row.attempts) ?? 0;
        const epa = nflNumber(row.passing_epa) ?? 0;
        return attempts > 0 ? epa / attempts : null;
      }));
      const rushEpa = averageNfl(recent.map((row) => {
        const carries = nflNumber(row.carries) ?? 0;
        const epa = nflNumber(row.rushing_epa) ?? 0;
        return carries > 0 ? epa / carries : null;
      }));
      const pace = averageNfl(recent.map((row) =>
        (nflNumber(row.attempts) ?? 0) + (nflNumber(row.carries) ?? 0)
      ));
      const pressure = averageNfl(recent.map((row) => {
        const attempts = nflNumber(row.attempts) ?? 0;
        const disruption = (nflNumber(row.def_sacks) ?? 0)
          + (nflNumber(row.def_qb_hits) ?? 0);
        return attempts > 0 ? disruption / attempts : null;
      }));
      const coverageValues = coverage.get(team);
      const totalCoverage = coverageValues?.[2] ?? 0;
      const total = nflNumber(game.total_line);
      const spread = nflNumber(game.spread_line);
      contexts.set(normalizeNflValue(team), {
        gameId: nflText(game.game_id),
        week: nflInteger(game.week),
        opponent,
        isHome,
        homeTeam: home,
        awayTeam: away,
        spreadLine: spread,
        totalLine: total,
        roof: nflText(game.roof),
        surface: nflText(game.surface),
        restDays: nflInteger(isHome ? game.home_rest : game.away_rest),
        impliedTotal: total === null || spread === null
          ? null
          : isHome
            ? (total - spread) / 2
            : (total + spread) / 2,
        neutralPace: pace,
        dropbackEpaAllowed: passEpa,
        rushEpaAllowed: rushEpa,
        pressureRate: pressure,
        manCoverageRate: totalCoverage > 0 ? (coverageValues?.[0] ?? 0) / totalCoverage : null,
        zoneCoverageRate: totalCoverage > 0 ? (coverageValues?.[1] ?? 0) / totalCoverage : null,
      });
    };
    contextFor(home, away, true);
    contextFor(away, home, false);
  }
  return contexts;
}
