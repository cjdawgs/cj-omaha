import { readNflParquet } from '@/lib/nfl/ingest/parquet';
import {
  NFL_DATA_SOURCE_IDS,
  type NflDataSourceId,
  type NflSourceHealth,
  withNflSourceTimeout,
} from '@/lib/nfl/source-health';

const BASE = 'https://github.com/nflverse/nflverse-data/releases/download';
const season = Number(process.argv[2] ?? 2026);
const slateDate = process.argv[3] ?? `${season}-12-06`;
const fetchTimed = withNflSourceTimeout(fetch, 45_000);

const check = async (
  source: NflDataSourceId,
  loader: () => Promise<number>,
): Promise<NflSourceHealth> => {
  try {
    const rows = await loader();
    return { source, loaded: rows > 0, rows };
  } catch (error) {
    console.error(`${source}: ${error instanceof Error ? error.message : String(error)}`);
    return { source, loaded: false, rows: 0 };
  }
};

async function scoreboard() {
  const response = await fetchTimed(
    `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${slateDate.replaceAll('-', '')}&limit=100`
  );
  if (!response.ok) throw new Error(`ESPN scoreboard returned ${response.status}`);
  return response.json() as Promise<{
    events?: Array<{
      competitions?: Array<{
        competitors?: Array<{ team?: { id?: string } }>;
      }>;
    }>;
  }>;
}

async function main() {
  if (!Number.isInteger(season) || !/^\d{4}-\d{2}-\d{2}$/.test(slateDate)) {
    throw new Error('Usage: verify-nfl-sources [season] [YYYY-MM-DD]');
  }
  const checks: Array<Promise<NflSourceHealth>> = [
    check('nflverse_stats_player', async () =>
      (await readNflParquet(
        `${BASE}/stats_player/stats_player_week_${season}.parquet`,
        ['season'],
        season,
        fetchTimed,
      )).length
    ),
    check('nflverse_snap_counts', async () =>
      (await readNflParquet(
        `${BASE}/snap_counts/snap_counts_${season}.parquet`,
        ['season'],
        season,
        fetchTimed,
      )).length
    ),
    check('nflverse_ngs', async () => {
      const files = ['ngs_passing', 'ngs_receiving', 'ngs_rushing'];
      const batches = await Promise.all(files.map((file) =>
        readNflParquet(
          `${BASE}/nextgen_stats/${file}.parquet`,
          ['season'],
          season,
          fetchTimed,
        )
      ));
      return batches.flat().length;
    }),
    check('nflverse_team_stats', async () =>
      (await readNflParquet(
        `${BASE}/stats_team/stats_team_week_${season}.parquet`,
        ['season'],
        season,
        fetchTimed,
      )).length
    ),
    check('nflverse_schedules', async () =>
      (await readNflParquet(
        `${BASE}/schedules/games.parquet`,
        ['season'],
        season,
        fetchTimed,
      )).filter((row) => Number(row.season) === season).length
    ),
    check('nflverse_identity_bridge', async () => {
      const [players, rosters] = await Promise.all([
        readNflParquet(
          `${BASE}/players/players.parquet`,
          ['gsis_id'],
          undefined,
          fetchTimed,
        ),
        readNflParquet(
          `${BASE}/weekly_rosters/roster_weekly_${season}.parquet`,
          ['season'],
          season,
          fetchTimed,
        ),
      ]);
      return players.length + rosters.length;
    }),
    check('nflverse_injuries_espn', async () => {
      const nflverseRows = await readNflParquet(
        `${BASE}/injuries/injuries_${season}.parquet`,
        ['season'],
        season,
        fetchTimed,
      );
      const payload = await scoreboard();
      const teamIds = [...new Set(
        (payload.events ?? [])
          .flatMap((event) => event.competitions?.[0]?.competitors ?? [])
          .map((competitor) => competitor.team?.id)
          .filter((id): id is string => Boolean(id))
      )];
      const espnCounts = await Promise.all(teamIds.map(async (id) => {
        const response = await fetchTimed(
          `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${id}/injuries`
        );
        if (!response.ok) throw new Error(`ESPN team ${id} injuries returned ${response.status}`);
        const injuries = await response.json() as { injuries?: unknown[] };
        return injuries.injuries?.length ?? 0;
      }));
      return nflverseRows.length + espnCounts.reduce((sum, count) => sum + count, 0);
    }),
    check('open_meteo', async () => {
      const response = await fetchTimed(
        'https://api.open-meteo.com/v1/forecast'
        + '?latitude=41.8625&longitude=-87.6167'
        + '&hourly=temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,surface_pressure'
        + '&wind_speed_unit=mph&temperature_unit=fahrenheit&timezone=UTC'
      );
      if (!response.ok) throw new Error(`Open-Meteo returned ${response.status}`);
      const payload = await response.json() as { hourly?: { time?: unknown[] } };
      return payload.hourly?.time?.length ?? 0;
    }),
    check('odds_api_espn_scoreboard', async () => {
      const apiKey = process.env.ODDS_API_KEY ?? process.env.THE_ODDS_API_KEY;
      if (!apiKey) throw new Error('ODDS_API_KEY is not configured');
      const [espn, oddsResponse] = await Promise.all([
        scoreboard(),
        fetchTimed(
          'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events'
          + `?apiKey=${encodeURIComponent(apiKey)}&dateFormat=iso`
        ),
      ]);
      if (!oddsResponse.ok) throw new Error(`Odds API returned ${oddsResponse.status}`);
      const events = await oddsResponse.json() as Array<{
        commence_time: string;
      }>;
      return (espn.events?.length ?? 0)
        + events.filter((event) => event.commence_time.startsWith(slateDate)).length;
    }),
  ];
  const health = await Promise.all(checks);
  const bySource = new Map(health.map((item) => [item.source, item]));
  console.table(NFL_DATA_SOURCE_IDS.map((source) => ({
    source,
    status: bySource.get(source)?.loaded ? 'WORKING' : 'MISSING',
    rows_2026: bySource.get(source)?.rows ?? 0,
  })));
  console.log(JSON.stringify({
    season,
    slateDate,
    sourcesLoaded: health.filter((item) => item.loaded).length,
    sourceRows: Object.fromEntries(health.map((item) => [item.source, item.rows])),
  }, null, 2));
  if (health.some((item) => !item.loaded)) process.exitCode = 1;
}

void main();
