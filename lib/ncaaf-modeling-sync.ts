import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';
import { normalize_player_key } from '@/lib/ncaaf-data-sync';

const CFBD_BASE_URL = 'https://api.collegefootballdata.com';
const SDV_BASE_URL = 'https://raw.githubusercontent.com/sportsdataverse/cfbfastR-cfb-data/main';

export interface ModelingSyncOptions {
  full?: boolean;
  season?: number;
  slateDate?: string;
  teamFilter?: string;
}

export interface ModelingSyncSummary {
  mode: 'quick' | 'full';
  teams: number;
  environments: number;
  players: number;
  odds_requests: number;
  warnings: string[];
}

interface ScopedProp {
  odds_game_id: string;
  player_key: string;
  player_name: string;
  team: string | null;
  market: string;
  commence_time: string | Date;
  home_team: string;
  away_team: string;
  odds_line: number | null;
  odds_selection: string;
}

interface AsyncRequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
}

const fetchJson = async (
  url: string,
  options: AsyncRequestOptions = {}
) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', ...options.headers },
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
    if (response.ok) return await response.json();
    if (response.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      continue;
    }
    const text = (await response.text()).slice(0, 400);
    throw new Error(`${response.status} ${response.statusText}: ${text}`);
  }
  throw new Error(`Request rate-limited: ${url}`);
};

export const calcImpliedTotals = (
  spread: number | null,
  overUnder: number | null
) => {
  if (spread === null || overUnder === null) {
    return { home: null, away: null };
  }
  return {
    home: (overUnder - spread) / 2,
    away: (overUnder + spread) / 2,
  };
};

export const isHighWind = (windMph: number | null) =>
  windMph === null ? null : windMph >= 15 ? 1 : 0;

export const kickoffWeather = (
  hourly: Record<string, unknown[]>,
  kickoffIso: string | Date
) => {
  const times = hourly.time as string[] | undefined;
  const kickoff = kickoffIso instanceof Date ? kickoffIso.toISOString() : String(kickoffIso);
  const target = `${kickoff.slice(0, 13)}:00`;
  const index = times?.findIndex((time) => time >= target) ?? -1;
  if (index < 0) return null;
  return {
    temp: numberValue(hourly.temperature_2m?.[index]),
    wind: numberValue(hourly.wind_speed_10m?.[index]),
    gusts: numberValue(hourly.wind_gusts_10m?.[index]),
    precip: numberValue(hourly.precipitation_probability?.[index]),
  };
};

export const mapSportsDataverseRow = (row: Record<string, unknown>) => ({
  player_key: normalize_player_key(String(
    row.player_name ?? row.playerName ?? row.athlete_display_name ?? row.athlete ?? ''
  )),
  sdv_epa_per_play: numberValue(row.epa_per_play ?? row.player_epa_per_play ?? row.epa_per_pass),
  sdv_total_epa: numberValue(row.total_epa ?? row.epa_total ?? row.player_total_epa),
  sdv_wpa: numberValue(row.wpa ?? row.total_wpa),
  sdv_qbr: numberValue(row.qbr),
});

const numberValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const teamKey = (value: string) => normalize_player_key(value);
const teamMatches = (left: string, right: string) => {
  const normalizedLeft = teamKey(left);
  const normalizedRight = teamKey(right);
  return normalizedLeft === normalizedRight
    || normalizedLeft.includes(normalizedRight)
    || normalizedRight.includes(normalizedLeft);
};

async function getScopedProps(
  slateDate: string,
  teamFilter?: string
): Promise<ScopedProp[]> {
  if (!sql) return [];
  await ensureAppPropsTable();
  const filters = teamFilter
    ?.split(',')
    .map((team) => normalize_player_key(team.trim()))
    .filter(Boolean) ?? [];
  const rows = await sql`
    SELECT DISTINCT
      prop.game_id AS odds_game_id,
      prop.player_key,
      prop.player_name,
      stats.team,
      prop.market,
      prop.line AS odds_line,
      prop.selection AS odds_selection,
      prop.commence_time,
      split_part(prop.matchup, ' at ', 2) AS home_team,
      split_part(prop.matchup, ' at ', 1) AS away_team
    FROM ncaaf_player_props prop
    LEFT JOIN ncaaf_player_stats stats
      ON stats.player_key = prop.player_key
    WHERE (prop.commence_time AT TIME ZONE 'America/New_York')::date = ${slateDate}::date
  `;
  const scoped = rows as ScopedProp[];
  return filters.length === 0
    ? scoped
    : scoped.filter((row) => filters.some((filter) =>
      normalize_player_key(row.home_team).includes(filter)
      || normalize_player_key(row.away_team).includes(filter)
    ));
}

async function syncTeamMetrics(
  season: number,
  teams: string[],
  apiKey: string,
  warnings: string[]
) {
  const normalized = [...new Set(teams.filter(Boolean))];
  let count = 0;
  for (const team of normalized) {
    try {
      const advanced = await fetchJson(
        `${CFBD_BASE_URL}/stats/season/advanced?year=${season}&team=${encodeURIComponent(team)}&excludeGarbageTime=true`,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
      ) as Array<Record<string, unknown>>;
      const ratings = await fetchJson(
        `${CFBD_BASE_URL}/ratings/sp?year=${season}&team=${encodeURIComponent(team)}`,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
      ) as Array<Record<string, unknown>>;
      const fpi = await fetchJson(
        `${CFBD_BASE_URL}/ratings/fpi?year=${season}`,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
      ) as Array<Record<string, unknown>>;
      const talent = await fetchJson(
        `${CFBD_BASE_URL}/talent?year=${season}`,
        { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
      ) as Array<Record<string, unknown>>;
      const row = advanced[0] as {
        offense?: Record<string, unknown>;
        defense?: Record<string, unknown>;
      } | undefined;
      if (!row) continue;
      const offense = row.offense ?? {};
      const defense = row.defense ?? {};
      const sp = ratings.find((item) => item.team === team);
      const fpiRow = fpi.find((item) => item.team === team);
      const talentRow = talent.find((item) => item.school === team || item.team === team);
      if (!sql) continue;
      await sql`
        INSERT INTO ncaaf_team_matchup_metrics (
          team_key, season, cfbd_off_ppa, cfbd_def_ppa,
          cfbd_off_pass_ppa, cfbd_def_pass_ppa, cfbd_off_rush_ppa,
          cfbd_def_rush_ppa, cfbd_off_success_rate, cfbd_def_success_rate,
          cfbd_def_havoc_total, cfbd_def_stuff_rate, cfbd_explosiveness,
          cfbd_pace_plays_per_game, cfbd_sp_plus_rating, cfbd_fpi_rating,
          cfbd_talent_composite, meta_source, meta_synced_at
        )
        VALUES (
          ${teamKey(team)}, ${season},
          ${numberValue(offense.ppa)}, ${numberValue(defense.ppa)},
          ${numberValue((offense.passingPlays as Record<string, unknown>)?.ppa)},
          ${numberValue((defense.passingPlays as Record<string, unknown>)?.ppa)},
          ${numberValue((offense.rushingPlays as Record<string, unknown>)?.ppa)},
          ${numberValue((defense.rushingPlays as Record<string, unknown>)?.ppa)},
          ${numberValue(offense.successRate)}, ${numberValue(defense.successRate)},
          ${numberValue((defense.havoc as Record<string, unknown>)?.total)},
          ${numberValue(defense.stuffRate)},
          ${numberValue(offense.explosiveness)},
          ${numberValue(offense.plays)}, ${numberValue(sp?.rating)},
          ${numberValue(fpiRow?.fpi ?? fpiRow?.rating)}, ${numberValue(talentRow?.talent)},
          'CFBD', CURRENT_TIMESTAMP
        )
        ON CONFLICT (team_key, season) DO UPDATE SET
          cfbd_off_ppa = EXCLUDED.cfbd_off_ppa,
          cfbd_def_ppa = EXCLUDED.cfbd_def_ppa,
          cfbd_off_pass_ppa = EXCLUDED.cfbd_off_pass_ppa,
          cfbd_def_pass_ppa = EXCLUDED.cfbd_def_pass_ppa,
          cfbd_off_rush_ppa = EXCLUDED.cfbd_off_rush_ppa,
          cfbd_def_rush_ppa = EXCLUDED.cfbd_def_rush_ppa,
          cfbd_off_success_rate = EXCLUDED.cfbd_off_success_rate,
          cfbd_def_success_rate = EXCLUDED.cfbd_def_success_rate,
          cfbd_def_havoc_total = EXCLUDED.cfbd_def_havoc_total,
          cfbd_def_stuff_rate = EXCLUDED.cfbd_def_stuff_rate,
          cfbd_explosiveness = EXCLUDED.cfbd_explosiveness,
          cfbd_pace_plays_per_game = EXCLUDED.cfbd_pace_plays_per_game,
          cfbd_sp_plus_rating = EXCLUDED.cfbd_sp_plus_rating,
          cfbd_fpi_rating = EXCLUDED.cfbd_fpi_rating,
          cfbd_talent_composite = EXCLUDED.cfbd_talent_composite,
          meta_synced_at = CURRENT_TIMESTAMP
      `;
      count += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
    } catch (error) {
      warnings.push(`CFBD matchup metrics unavailable for ${team}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return count;
}

async function syncGameEnvironment(
  scopedProps: ScopedProp[],
  season: number,
  apiKey: string,
  warnings: string[]
) {
  const eventIds = new Map<string, ScopedProp>();
  scopedProps.forEach((prop) => {
    if (!eventIds.has(prop.odds_game_id)) eventIds.set(prop.odds_game_id, prop);
  });
  const teams = [...new Set(scopedProps
    .map((prop) => prop.team)
    .filter((team): team is string => Boolean(team)))];
  const venues = await fetchJson(
    `${CFBD_BASE_URL}/venues`,
    { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
  ) as Array<Record<string, unknown>>;
  const gameRows = new Map<string, Record<string, unknown>>();
  const lineRows = new Map<string, Record<string, unknown>>();
  for (const team of teams) {
    const games = await fetchJson(
      `${CFBD_BASE_URL}/games?year=${season}&team=${encodeURIComponent(team)}&seasonType=regular`,
      { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
    ) as Array<Record<string, unknown>>;
    const lines = await fetchJson(
      `${CFBD_BASE_URL}/lines?year=${season}&team=${encodeURIComponent(team)}&seasonType=regular`,
      { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
    ) as Array<Record<string, unknown>>;
    games.forEach((game) => {
      const key = `${teamKey(String(game.homeTeam))}:${teamKey(String(game.awayTeam))}`;
      gameRows.set(key, game);
    });
    lines.forEach((line) => {
      const key = `${teamKey(String(line.homeTeam))}:${teamKey(String(line.awayTeam))}`;
      lineRows.set(key, line);
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  let environments = 0;
  for (const prop of eventIds.values()) {
    try {
      const gameKey = `${teamKey(prop.home_team)}:${teamKey(prop.away_team)}`;
      const game = gameRows.get(gameKey)
        ?? [...gameRows.values()].find((candidate) =>
          teamMatches(String(candidate.homeTeam ?? ''), prop.home_team)
          && teamMatches(String(candidate.awayTeam ?? ''), prop.away_team)
        );
      const line = lineRows.get(gameKey)
        ?? [...lineRows.values()].find((candidate) =>
          teamMatches(String(candidate.homeTeam ?? ''), prop.home_team)
          && teamMatches(String(candidate.awayTeam ?? ''), prop.away_team)
        );
      const venue = venues.find((item) =>
        String(item.name ?? item.venue ?? '') === String(game?.venue ?? '')
      );
      const spread = numberValue(
        line?.spread
        ?? (line?.lines as Array<Record<string, unknown>> | undefined)?.[0]?.spread
      );
      const total = numberValue(
        line?.overUnder
        ?? (line?.lines as Array<Record<string, unknown>> | undefined)?.[0]?.overUnder
      );
      const implied = calcImpliedTotals(spread, total);
      const latitude = numberValue(venue?.location
        ? (venue.location as Record<string, unknown>).x
        : venue?.latitude);
      const longitude = numberValue(venue?.location
        ? (venue.location as Record<string, unknown>).y
        : venue?.longitude);
      let weather: Record<string, unknown> | null = null;
      if (latitude !== null && longitude !== null && !venue?.indoor) {
        const forecast = await fetchJson(
          `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}`
          + '&hourly=temperature_2m,precipitation_probability,wind_speed_10m,wind_gusts_10m'
          + '&wind_speed_unit=mph&temperature_unit=fahrenheit&forecast_days=16&timezone=UTC',
          { timeoutMs: 30_000 }
        ) as { hourly?: Record<string, unknown[]> };
        if (forecast.hourly) weather = kickoffWeather(forecast.hourly, prop.commence_time);
      }
      const wind = numberValue(weather?.wind);
      if (!sql) continue;
      await sql`
        INSERT INTO ncaaf_game_environment (
          odds_game_id, cfbd_game_id, season, home_team_key, away_team_key,
          cfbd_spread, cfbd_over_under, cfbd_home_win_prob, cfbd_venue_name,
          cfbd_is_indoor, cfbd_latitude, cfbd_longitude,
          calc_home_implied_total, calc_away_implied_total,
          wx_temp_f, wx_wind_speed_mph, wx_wind_gusts_mph,
          wx_precip_prob_pct, calc_high_wind_flag, meta_wx_source,
          meta_synced_at
        )
        VALUES (
          ${prop.odds_game_id}, ${game?.id ? String(game.id) : null}, ${season},
          ${teamKey(String(game?.homeTeam ?? prop.home_team))},
          ${teamKey(String(game?.awayTeam ?? prop.away_team))},
          ${spread}, ${total},
          ${numberValue(game?.homePregameWinProbability)},
          ${game?.venue ? String(game.venue) : null},
          ${typeof venue?.indoor === 'boolean' ? venue.indoor : null},
          ${latitude}, ${longitude}, ${implied.home}, ${implied.away},
          ${numberValue(weather?.temp)}, ${wind},
          ${numberValue(weather?.gusts)}, ${numberValue(weather?.precip)},
          ${isHighWind(wind)}, 'Open-Meteo', CURRENT_TIMESTAMP
        )
        ON CONFLICT (odds_game_id) DO UPDATE SET
          cfbd_game_id = EXCLUDED.cfbd_game_id,
          cfbd_spread = EXCLUDED.cfbd_spread,
          cfbd_over_under = EXCLUDED.cfbd_over_under,
          cfbd_home_win_prob = EXCLUDED.cfbd_home_win_prob,
          cfbd_venue_name = EXCLUDED.cfbd_venue_name,
          cfbd_is_indoor = EXCLUDED.cfbd_is_indoor,
          cfbd_latitude = EXCLUDED.cfbd_latitude,
          cfbd_longitude = EXCLUDED.cfbd_longitude,
          calc_home_implied_total = EXCLUDED.calc_home_implied_total,
          calc_away_implied_total = EXCLUDED.calc_away_implied_total,
          wx_temp_f = EXCLUDED.wx_temp_f,
          wx_wind_speed_mph = EXCLUDED.wx_wind_speed_mph,
          wx_wind_gusts_mph = EXCLUDED.wx_wind_gusts_mph,
          wx_precip_prob_pct = EXCLUDED.wx_precip_prob_pct,
          calc_high_wind_flag = EXCLUDED.calc_high_wind_flag,
          meta_synced_at = CURRENT_TIMESTAMP
      `;
      environments += 1;
    } catch (error) {
      warnings.push(`Game environment unavailable for ${prop.away_team} at ${prop.home_team}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return environments;
}

async function syncPlayerModeling(
  scopedProps: ScopedProp[],
  season: number,
  apiKey: string,
  warnings: string[]
) {
  const playerKeys = [...new Set(scopedProps.map((prop) => prop.player_key))];
  const marketsByPlayer = new Map<string, Set<string>>();
  scopedProps.forEach((prop) => {
    const markets = marketsByPlayer.get(prop.player_key) ?? new Set<string>();
    markets.add(prop.market);
    marketsByPlayer.set(prop.player_key, markets);
  });
  const usage = await fetchJson(
    `${CFBD_BASE_URL}/player/usage?year=${season}&excludeGarbageTime=true`,
    { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
  ) as Array<Record<string, unknown>>;
  const returning = await fetchJson(
    `${CFBD_BASE_URL}/player/returning?year=${season}`,
    { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 60_000 }
  ) as Array<Record<string, unknown>>;

  let players = 0;
  for (const playerKey of playerKeys) {
    const usageRow = usage.find((item) =>
      normalize_player_key(String(item.name ?? item.player ?? '')) === playerKey
    );
    const returningRow = returning.find((item) =>
      normalize_player_key(String(item.name ?? item.player ?? '')) === playerKey
    );
    for (const market of marketsByPlayer.get(playerKey) ?? []) {
      try {
        if (!sql) continue;
        const lineRows = scopedProps.filter((prop) =>
          prop.player_key === playerKey && prop.market === market
        );
        const metricRows = await sql`
          SELECT
            AVG(stat_value) FILTER (WHERE rn <= 3) AS calc_l3_avg_stat,
            AVG(stat_value) AS calc_season_avg_stat,
            AVG(
              CASE
                WHEN ${lineRows[0]?.odds_selection?.toLowerCase() === 'under'}
                  THEN CASE WHEN stat_value < ${lineRows[0]?.odds_line} THEN 1.0 ELSE 0.0 END
                ELSE CASE WHEN stat_value > ${lineRows[0]?.odds_line} THEN 1.0 ELSE 0.0 END
              END
            ) AS calc_season_hit_rate_vs_line
          FROM (
            SELECT
              game_id,
              stat_value,
              ROW_NUMBER() OVER (ORDER BY COALESCE(game_date, '1900-01-01') DESC, week DESC) AS rn
            FROM ncaaf_player_game_stats
            WHERE player_key = ${playerKey}
              AND stat_type = ${
                market.includes('pass')
                  ? 'YDS'
                  : market.includes('rush')
                    ? 'YDS'
                    : market.includes('receptions') && !market.includes('reception_yds')
                      ? 'REC'
                      : 'YDS'
              }
              AND category = ${
                market.includes('pass')
                  ? 'passing'
                  : market.includes('rush')
                    ? 'rushing'
                    : 'receiving'
              }
          ) game_values
        `;
        const values = metricRows[0] as Record<string, unknown>;
        const seasonAverage = numberValue(values?.calc_season_avg_stat);
        await sql`
          INSERT INTO ncaaf_player_modeling_stats (
            player_key, season, prop_market, cfbd_usage_overall,
            cfbd_usage_pass, cfbd_usage_rush, cfbd_usage_third_down,
            cfbd_returning_ppa_pct, calc_l3_avg_stat, calc_season_avg_stat,
            calc_season_hit_rate_vs_line, meta_synced_at
          )
          VALUES (
            ${playerKey}, ${season}, ${market},
            ${numberValue((usageRow?.usage as Record<string, unknown>)?.overall)},
            ${numberValue((usageRow?.usage as Record<string, unknown>)?.pass)},
            ${numberValue((usageRow?.usage as Record<string, unknown>)?.rush)},
            ${numberValue((usageRow?.usage as Record<string, unknown>)?.thirdDown)},
            ${numberValue(returningRow?.percentPPA ?? returningRow?.returningPPA)},
            ${numberValue(values?.calc_l3_avg_stat)}, ${seasonAverage},
            ${numberValue(values?.calc_season_hit_rate_vs_line)}, CURRENT_TIMESTAMP
          )
          ON CONFLICT (player_key, season, prop_market) DO UPDATE SET
            cfbd_usage_overall = EXCLUDED.cfbd_usage_overall,
            cfbd_usage_pass = EXCLUDED.cfbd_usage_pass,
            cfbd_usage_rush = EXCLUDED.cfbd_usage_rush,
            cfbd_usage_third_down = EXCLUDED.cfbd_usage_third_down,
            cfbd_returning_ppa_pct = EXCLUDED.cfbd_returning_ppa_pct,
            calc_l3_avg_stat = EXCLUDED.calc_l3_avg_stat,
            calc_season_avg_stat = EXCLUDED.calc_season_avg_stat,
            calc_season_hit_rate_vs_line = EXCLUDED.calc_season_hit_rate_vs_line,
            meta_synced_at = CURRENT_TIMESTAMP
        `;
        players += 1;
      } catch (error) {
        warnings.push(`Player modeling metrics unavailable for ${playerKey}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return players;
}

async function syncSportsDataverse(
  season: number,
  playerKeys: Set<string>,
  warnings: string[]
) {
  try {
    const { asyncBufferFromUrl, parquetReadObjects } = await import('hyparquet');
    const { compressors } = await import('hyparquet-compressors');
    const assets = [
      `cfb/adv_player_usage/parquet/adv_player_usage_${season}.parquet`,
      `cfb/adv_passing/parquet/adv_passing_${season}.parquet`,
      `cfb/adv_rushing/parquet/adv_rushing_${season}.parquet`,
    ];
    const datasets = await Promise.all(assets.map(async (asset) => {
      const file = await asyncBufferFromUrl({ url: `${SDV_BASE_URL}/${asset}` });
      return await parquetReadObjects({ file, compressors });
    }));
    const aggregates = new Map<string, {
      epaTotal: number;
      opportunities: number;
      wpa: number;
      qbr: number[];
    }>();
    for (const row of datasets[0] as Array<Record<string, unknown>>) {
      const mapped = mapSportsDataverseRow({
        player_name: row.player_name,
        epa_per_play: row.epa_per_opportunity,
        total_epa: row.epa,
      });
      if (!playerKeys.has(mapped.player_key)) continue;
      const current = aggregates.get(mapped.player_key) ?? {
        epaTotal: 0,
        opportunities: 0,
        wpa: 0,
        qbr: [],
      };
      current.epaTotal += mapped.sdv_total_epa ?? 0;
      current.opportunities += numberValue(row.opportunities) ?? 1;
      aggregates.set(mapped.player_key, current);
    }
    for (const [datasetIndex, nameField] of [[1, 'passer_player_name'], [2, 'rusher_player_name']] as const) {
      for (const row of datasets[datasetIndex] as Array<Record<string, unknown>>) {
        const playerKey = normalize_player_key(String(row[nameField] ?? ''));
        if (!playerKeys.has(playerKey)) continue;
        const current = aggregates.get(playerKey) ?? {
          epaTotal: 0,
          opportunities: 0,
          wpa: 0,
          qbr: [],
        };
        current.epaTotal += numberValue(row.EPA) ?? 0;
        current.opportunities += datasetIndex === 1
          ? numberValue(row.Att) ?? 0
          : numberValue(row.Car) ?? 0;
        current.wpa += numberValue(row.WPA) ?? 0;
        const qbr = numberValue(row.qbr_epa);
        if (qbr !== null) current.qbr.push(qbr);
        aggregates.set(playerKey, current);
      }
    }
    if (!sql) return 0;
    let updated = 0;
    for (const [playerKey, values] of aggregates) {
      await sql`
        UPDATE ncaaf_player_modeling_stats
        SET
          sdv_epa_per_play = ${
            values.opportunities > 0 ? values.epaTotal / values.opportunities : null
          },
          sdv_total_epa = ${values.epaTotal},
          sdv_wpa = ${values.wpa},
          sdv_qbr = ${
            values.qbr.length > 0
              ? values.qbr.reduce((sum, value) => sum + value, 0) / values.qbr.length
              : null
          },
          meta_sdv_source = 'SportsDataverse',
          meta_synced_at = CURRENT_TIMESTAMP
        WHERE player_key = ${playerKey}
          AND season = ${season}
      `;
      updated += 1;
    }
    return updated;
  } catch (error) {
    warnings.push(`SportsDataverse player metrics unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return 0;
  }
}

export async function syncModelingData(
  options: ModelingSyncOptions = {}
): Promise<ModelingSyncSummary> {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  const apiKey = process.env.CFBD_API_KEY?.trim();
  if (!apiKey) throw new Error('CFBD_API_KEY is not configured');
  const season = options.season ?? new Date().getFullYear();
  const slateDate = options.slateDate ?? new Date().toISOString().slice(0, 10);
  const warnings: string[] = [];
  const scopedProps = await getScopedProps(slateDate, options.teamFilter);
  const teams = [...new Set(scopedProps
    .map((prop) => prop.team)
    .filter((team): team is string => Boolean(team)))];
  const playerKeys = new Set(scopedProps.map((prop) => prop.player_key));
  const environments = await syncGameEnvironment(scopedProps, season, apiKey, warnings);
  let metricTeams = 0;
  let players = 0;
  if (options.full) {
    metricTeams = await syncTeamMetrics(season, teams, apiKey, warnings);
    players = await syncPlayerModeling(scopedProps, season, apiKey, warnings);
    await syncSportsDataverse(season, playerKeys, warnings);
  }
  return {
    mode: options.full ? 'full' : 'quick',
    teams: metricTeams,
    environments,
    players,
    odds_requests: 0,
    warnings,
  };
}

export async function getModelingFeatures() {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  await ensureAppPropsTable();
  return await sql`
    SELECT *
    FROM vw_ncaaf_prop_modeling_features
    ORDER BY odds_commence_time, odds_line
    LIMIT 2000
  `;
}

export function modelingFeaturesCsv(
  rows: Array<Record<string, unknown>>
): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const cell = (value: unknown) =>
    `"${(value === null || value === undefined ? '' : String(value)).replaceAll('"', '""')}"`;
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((header) => cell(row[header])).join(',')),
  ].join('\r\n');
}
