import {
  asyncBufferFromUrl,
  parquetMetadataAsync,
  parquetRead,
  parquetSchema,
} from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';
import { getNflStadium } from '@/lib/constants/nfl-stadiums';
import { resolveNflDataWindow, resolveNflSeason } from '@/lib/nfl/data-window';
import {
  calculateNfl32Projection,
  type Nfl32Projection,
  type Nfl32RollingStats,
  type Nfl32Weather,
} from '@/lib/models/nfl-props-v3.2';
import { NFL_SPECIALTY_MARKET_BY_PROP } from '@/lib/nfl/markets';
import {
  buildNflDataSources,
  type NflDataSources,
  type NflSourceHealth,
} from '@/lib/nfl/source-health';

const NFLVERSE_BASE =
  'https://github.com/nflverse/nflverse-data/releases/download';
const PLAYER_STATS_URL = (season: number) =>
  `${NFLVERSE_BASE}/stats_player/stats_player_week_${season}.parquet`;
const SNAP_COUNTS_URL = (season: number) =>
  `${NFLVERSE_BASE}/snap_counts/snap_counts_${season}.parquet`;
const PBP_URL = (season: number) =>
  `${NFLVERSE_BASE}/pbp/play_by_play_${season}.parquet`;
const NEXTGEN_STATS_URLS = [
  `${NFLVERSE_BASE}/nextgen_stats/ngs_passing.parquet`,
  `${NFLVERSE_BASE}/nextgen_stats/ngs_receiving.parquet`,
  `${NFLVERSE_BASE}/nextgen_stats/ngs_rushing.parquet`,
] as const;
const SCHEDULES_URL = `${NFLVERSE_BASE}/schedules/games.parquet`;

export interface Nfl32Payload {
  version: '3.2';
  generatedAt: string;
  season: number;
  dataWindow: {
    start: string;
    end: string;
    lookbackDays: number;
    lookAheadDays: number;
  };
  gsisId: string | null;
  pfrId: string | null;
  rolling: Nfl32RollingStats;
  defense: {
    dropbackEpaAllowed: number | null;
    rushEpaAllowed: number | null;
    sampleSize: number;
    opponent: string | null;
  };
  weather: Nfl32Weather;
  projection: Nfl32Projection;
  dataSources: NflDataSources;
  liveMarket?: {
    spreadLine: number | null;
    totalLine: number | null;
    vigFreeProbability: number | null;
  };
}

export interface Nfl32IngestOptions {
  slateDate: string;
  season?: number;
  teamFilter?: string;
  lookbackDays?: number;
  lookAheadDays?: number;
}

export interface Nfl32IngestSummary {
  slate_date: string;
  active_season: number;
  window: {
    start: string;
    end: string;
    lookbackDays: number;
    lookAheadDays: number;
  };
  props_considered: number;
  props_updated: number;
  players_matched: number;
  weather_requests: number;
  dome_games: number;
  warnings: string[];
  coverage_notes: string[];
  sourceHealth: NflSourceHealth[];
}

type ParquetRecord = Record<string, unknown>;

interface PropRow {
  id: number;
  external_id: string | null;
  player: string;
  team: string;
  position: string | null;
  prop_type: string;
  sportsbook_line: number;
  direction: 'over' | 'under';
  game_time: string;
  bookmaker_count: number | null;
  odds: string | null;
  model_payload: Record<string, unknown>;
}

interface PlayerWeek {
  playerId: string | null;
  pfrId: string | null;
  name: string;
  team: string;
  opponent: string;
  week: number;
  passingYards: number | null;
  passingTds: number | null;
  passingInterceptions: number | null;
  passingAttempts: number | null;
  completions: number | null;
  rushingYards: number | null;
  carries: number | null;
  receivingYards: number | null;
  receptions: number | null;
  targets: number | null;
  airYards: number | null;
  fieldGoalsMade: number | null;
  kickingPoints: number | null;
  tackles: number | null;
  sacks: number | null;
  defensiveInterceptions: number | null;
  punts: number | null;
  puntYards: number | null;
  puntAverage: number | null;
  longestPunt: number | null;
  passingEpa: number | null;
  rushingEpa: number | null;
  receivingEpa: number | null;
  snapShare: number | null;
  cpoe: number | null;
  nextGenRouteEfficiency: number | null;
}

interface EspnTeamContext {
  abbreviation: string;
  displayName: string;
  week: number | null;
  isHome: boolean;
  opponent: string | null;
  homeTeam: string | null;
}

const normalize = (value: unknown) =>
  String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');

const numberValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const integerValue = (value: unknown): number | null => {
  const parsed = numberValue(value);
  return parsed === null ? null : Math.trunc(parsed);
};

const textValue = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const average = (values: Array<number | null>): number | null => {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0) return null;
  return present.reduce((sum, value) => sum + value, 0) / present.length;
};

const statBaseline = (market: string, weeks: PlayerWeek[]) => {
  const values = weeks.map((week) => {
    switch (market) {
      case 'Passing Yds':
        return week.passingYards;
      case 'Passing TDs':
        return week.passingTds;
      case 'Pass Attempts':
        return week.passingAttempts;
      case 'Pass Completions':
        return week.completions;
      case 'Rushing Yds':
        return week.rushingYards;
      case 'Receiving Yds':
        return week.receivingYards;
      case 'Receptions':
        return week.receptions;
      default:
        const specialty = NFL_SPECIALTY_MARKET_BY_PROP.get(market);
        return specialty ? week[specialty.statField] : null;
    }
  });
  return average(values);
};

export function calculateWeatherMultiplier(
  propType: string,
  weather: Pick<Nfl32Weather, 'windMph' | 'gustsMph' | 'tempF' | 'precipMm' | 'isDome'>
) {
  if (weather.isDome) return 1;
  const wind = weather.windMph ?? 0;
  const gusts = weather.gustsMph ?? wind;
  const precipitation = weather.precipMm ?? 0;
  const temperature = weather.tempF ?? 65;
  const passing = propType.includes('Passing') || propType.includes('Pass ')
    || propType.includes('Receiving') || propType === 'Receptions';
  const windPenalty = passing
    ? Math.max(0, wind - 10) * 0.009 + Math.max(0, gusts - 18) * 0.004
    : Math.max(0, wind - 18) * 0.0025;
  const precipitationPenalty = precipitation > 0
    ? Math.min(passing ? 0.06 : 0.025, precipitation * (passing ? 0.02 : 0.008))
    : 0;
  const coldPenalty = temperature < 35
    ? Math.min(passing ? 0.045 : 0.02, (35 - temperature) * 0.002)
    : 0;
  return Math.max(0.75, Math.round((1 - windPenalty - precipitationPenalty - coldPenalty) * 1000) / 1000);
}

export function summarizeThreeHourWeather(
  data: {
    time?: unknown[];
    temperature_2m?: unknown[];
    precipitation?: unknown[];
    wind_speed_10m?: unknown[];
    wind_gusts_10m?: unknown[];
  },
  kickoff: string,
  stadium: string,
  isDome: boolean
): Nfl32Weather {
  const times = Array.isArray(data.time) ? data.time : [];
  const kickoffMs = Date.parse(kickoff);
  let start = -1;
  let smallestDistance = Number.POSITIVE_INFINITY;
  times.forEach((value, index) => {
    const candidate = Date.parse(String(value).endsWith('Z')
      ? String(value)
      : `${String(value)}Z`);
    if (!Number.isFinite(candidate)) return;
    const distance = Math.abs(candidate - kickoffMs);
    if (distance < smallestDistance) {
      smallestDistance = distance;
      start = index;
    }
  });
  const values = (name: keyof typeof data) => start < 0
    ? []
    : (data[name] ?? []).slice(start, start + 3).map(numberValue)
      .filter((value): value is number => value !== null);
  const windMph = average(values('wind_speed_10m'));
  const gustsMph = average(values('wind_gusts_10m'));
  const tempF = average(values('temperature_2m'));
  const precipMm = average(values('precipitation'));
  const weatherMultiplier = isDome ? 1 : calculateWeatherMultiplier('Passing Yds', {
    windMph,
    gustsMph,
    tempF,
    precipMm,
    isDome,
  });
  return {
    windMph,
    gustsMph,
    tempF,
    precipMm,
    weatherMultiplier,
    isDome,
    stadium,
  };
}

async function readRemoteParquet(
  url: string,
  candidateColumns: readonly string[],
  season: number | undefined,
  fetchImpl: typeof fetch,
) {
  const file = await asyncBufferFromUrl({ url, fetch: fetchImpl });
  const metadata = await parquetMetadataAsync(file);
  const schema = parquetSchema(metadata);
  const available = new Set(schema.children.map((child) => child.element.name));
  const columns = candidateColumns.filter((column) => available.has(column));
  const isMetadataProbe = candidateColumns.every((column) =>
    column === 'season' || column === 'game_id' || column === 'gameday'
  );
  if (!isMetadataProbe
    && !columns.some((column) => column.includes('player') || column === 'recent_team')) {
    throw new Error(`Required player identifier columns are missing from ${url}`);
  }
  const rows: ParquetRecord[] = [];
  await parquetRead({
    file,
    metadata,
    columns,
    compressors,
    filter: season !== undefined && available.has('season')
      ? { season: { $eq: season } }
      : undefined,
    filterStrict: false,
    rowFormat: 'object',
    onComplete: (records) => {
      for (const record of records) rows.push(record);
    },
  });
  return rows;
}

async function loadEspnContexts(date: string, fetchImpl: typeof fetch) {
  const contexts = new Map<string, EspnTeamContext>();
  const response = await fetchImpl(
    `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${date.replaceAll('-', '')}&limit=100`
  );
  if (!response.ok) throw new Error(`ESPN NFL scoreboard failed with ${response.status}`);
  const payload = await response.json() as {
    events?: Array<{
      week?: { number?: number };
      competitions?: Array<{
        competitors?: Array<{
          homeAway?: string;
          team?: {
            abbreviation?: string;
            displayName?: string;
          };
        }>;
      }>;
    }>;
  };
  for (const event of payload.events ?? []) {
    const competitors = event.competitions?.[0]?.competitors ?? [];
    const home = competitors.find((competitor) => competitor.homeAway === 'home')?.team;
    const away = competitors.find((competitor) => competitor.homeAway === 'away')?.team;
    for (const competitor of competitors) {
      const team = competitor.team;
      if (!team?.abbreviation) continue;
      const isHome = competitor.homeAway === 'home';
      contexts.set(normalize(team.abbreviation), {
        abbreviation: team.abbreviation,
        displayName: team.displayName ?? team.abbreviation,
        week: numberValue(event.week?.number),
        isHome,
        opponent: isHome
          ? away?.abbreviation ?? away?.displayName ?? null
          : home?.abbreviation ?? home?.displayName ?? null,
        homeTeam: home?.abbreviation ?? home?.displayName ?? null,
      });
    }
  }
  return contexts;
}

function buildPlayerWeeks(
  statsRows: ParquetRecord[],
  snapRows: ParquetRecord[],
  nextGenRows: ParquetRecord[],
  asOfWeeks: Map<string, number | null>,
  puntRows: ParquetRecord[] = []
) {
  const snaps = new Map<
    string,
    { pfrId: string | null; weeks: Map<number, number> }
  >();
  for (const row of snapRows) {
    const playerName = textValue(row.player ?? row.player_name);
    const team = textValue(row.team ?? row.recent_team);
    const pfrId = textValue(row.pfr_player_id ?? row.pfr_id);
    const week = integerValue(row.week);
    const share = numberValue(
      row.offense_pct ?? row.off_pct ?? row.offensive_pct
    );
    if (!playerName || !team || week === null || share === null) continue;
    const key = `${normalize(team)}:${normalize(playerName)}`;
    const player = snaps.get(key) ?? {
      pfrId,
      weeks: new Map<number, number>(),
    };
    player.weeks.set(week, share);
    player.pfrId = pfrId ?? player.pfrId;
    snaps.set(key, player);
  }
  const nextGen = new Map<string, Map<number, { cpoe: number | null; routeEfficiency: number | null }>>();
  const punts = new Map<string, Map<number, {
    punts: number;
    yards: number;
    longest: number;
  }>>();
  for (const row of puntRows) {
    const playerId = textValue(row.punter_player_id);
    const week = integerValue(row.week);
    const distance = numberValue(row.kick_distance);
    if (!playerId || week === null || distance === null) continue;
    const playerWeeks = punts.get(playerId) ?? new Map();
    const current = playerWeeks.get(week) ?? { punts: 0, yards: 0, longest: 0 };
    current.punts += 1;
    current.yards += distance;
    current.longest = Math.max(current.longest, distance);
    playerWeeks.set(week, current);
    punts.set(playerId, playerWeeks);
  }
  for (const row of nextGenRows) {
    const playerId = textValue(
      row.player_gsis_id ?? row.player_id ?? row.gsis_id
    );
    const week = integerValue(row.week);
    const cpoe = numberValue(
      row.cpoe ?? row.completion_percentage_above_expectation
    );
    const averageSeparation = numberValue(row.avg_separation);
    const catchAboveExpected = numberValue(row.catch_percentage_above_expectation);
    const rushingEfficiency = numberValue(row.efficiency);
    const routeEfficiency = averageSeparation === null && catchAboveExpected === null
      ? rushingEfficiency === null ? null : 1 + rushingEfficiency * 0.02
      : 1
        + ((averageSeparation ?? 2.5) - 2.5) * 0.015
        + (catchAboveExpected ?? 0) * 0.001;
    if (!playerId || week === null || (cpoe === null && routeEfficiency === null)) continue;
    const playerWeeks = nextGen.get(playerId) ?? new Map<
      number,
      { cpoe: number | null; routeEfficiency: number | null }
    >();
    const existing = playerWeeks.get(week);
    playerWeeks.set(week, {
      cpoe: cpoe ?? existing?.cpoe ?? null,
      routeEfficiency: routeEfficiency ?? existing?.routeEfficiency ?? null,
    });
    nextGen.set(playerId, playerWeeks);
  }

  const players = new Map<string, PlayerWeek[]>();
  for (const row of statsRows) {
    const playerId = textValue(row.player_id ?? row.gsis_id);
    const pfrId = textValue(row.pfr_player_id ?? row.pfr_id);
    const name = textValue(row.player_display_name ?? row.player_name);
    const team = textValue(row.recent_team ?? row.team);
    const week = integerValue(row.week);
    if (!name || !team || week === null) continue;
    const asOfWeek = asOfWeeks.get(normalize(team));
    if (asOfWeek !== null && asOfWeek !== undefined && week >= asOfWeek) continue;
    const snapPlayer = snaps.get(`${normalize(team)}:${normalize(name)}`);
    const playerWeek: PlayerWeek = {
      playerId,
      pfrId: pfrId ?? snapPlayer?.pfrId ?? null,
      name,
      team,
      opponent: textValue(row.opponent_team ?? row.opponent) ?? '',
      week,
      passingYards: numberValue(row.passing_yards),
      passingTds: numberValue(row.passing_tds),
      passingInterceptions: numberValue(row.passing_interceptions),
      passingAttempts: numberValue(row.passing_attempts ?? row.attempts),
      completions: numberValue(row.completions ?? row.passing_completions),
      rushingYards: numberValue(row.rushing_yards),
      carries: numberValue(row.carries ?? row.rushing_attempts),
      receivingYards: numberValue(row.receiving_yards),
      receptions: numberValue(row.receptions),
      targets: numberValue(row.targets),
      airYards: numberValue(row.receiving_air_yards ?? row.air_yards),
      fieldGoalsMade: numberValue(row.fg_made),
      kickingPoints: (() => {
        const fieldGoals = numberValue(row.fg_made) ?? 0;
        const patMade = numberValue(row.pat_made);
        return patMade === null && numberValue(row.fg_made) === null
          ? null
          : fieldGoals * 3 + (patMade ?? 0);
      })(),
      tackles: (() => {
        const solo = numberValue(row.def_tackles_solo);
        const assists = numberValue(row.def_tackle_assists);
        return solo === null && assists === null ? null : (solo ?? 0) + (assists ?? 0);
      })(),
      sacks: numberValue(row.def_sacks),
      defensiveInterceptions: numberValue(row.def_interceptions),
      punts: playerId ? punts.get(playerId)?.get(week)?.punts ?? null : null,
      puntYards: playerId ? punts.get(playerId)?.get(week)?.yards ?? null : null,
      puntAverage: (() => {
        const punt = playerId ? punts.get(playerId)?.get(week) : null;
        return punt && punt.punts > 0 ? punt.yards / punt.punts : null;
      })(),
      longestPunt: playerId ? punts.get(playerId)?.get(week)?.longest ?? null : null,
      passingEpa: numberValue(row.passing_epa),
      rushingEpa: numberValue(row.rushing_epa),
      receivingEpa: numberValue(row.receiving_epa),
      snapShare: snapPlayer?.weeks.get(week) ?? null,
      cpoe: playerId ? nextGen.get(playerId)?.get(week)?.cpoe ?? null : null,
      nextGenRouteEfficiency: playerId
        ? nextGen.get(playerId)?.get(week)?.routeEfficiency ?? null
        : null,
    };
    const keys = new Set([
      normalize(name),
      playerId ? `${normalize(team)}:${playerId}` : '',
      `${normalize(team)}:${normalize(name)}`,
    ].filter(Boolean));
    for (const key of keys) {
      const existing = players.get(key) ?? [];
      existing.push(playerWeek);
      players.set(key, existing);
    }
  }
  for (const weeks of players.values()) {
    weeks.sort((left, right) => right.week - left.week);
  }
  return players;
}

function defenseSamples(statsRows: ParquetRecord[], opponent: string, asOfWeek: number | null) {
  const rows = statsRows.filter((row) =>
    normalize(textValue(row.opponent_team ?? row.opponent) ?? '') === normalize(opponent)
    && (asOfWeek === null || (integerValue(row.week) ?? 0) < asOfWeek)
  );
  const weeks = [...new Set(rows.map((row) => integerValue(row.week)).filter(
    (week): week is number => week !== null
  ))].sort((left, right) => right - left).slice(0, 4);
  const recent = rows.filter((row) => weeks.includes(integerValue(row.week) ?? -1));
  const passingEpa = recent.reduce((sum, row) => sum + (numberValue(row.passing_epa) ?? 0), 0);
  const passingPlays = recent.reduce((sum, row) =>
    sum + (numberValue(row.passing_attempts ?? row.attempts) ?? 0), 0);
  const rushingEpa = recent.reduce((sum, row) => sum + (numberValue(row.rushing_epa) ?? 0), 0);
  const rushingPlays = recent.reduce((sum, row) =>
    sum + (numberValue(row.carries ?? row.rushing_attempts) ?? 0), 0);
  return {
    dropbackEpaAllowed: passingPlays > 0 ? passingEpa / passingPlays : null,
    rushEpaAllowed: rushingPlays > 0 ? rushingEpa / rushingPlays : null,
    sampleSize: weeks.length,
  };
}

async function loadWeather(
  prop: PropRow,
  homeTeam: string | null,
  fetchImpl: typeof fetch,
  weatherCache: Map<string, Nfl32Weather>,
  warnings: string[],
) {
  const stadium = getNflStadium(homeTeam ?? prop.team);
  if (!stadium) {
    warnings.push(`NFL stadium mapping unavailable for ${homeTeam ?? prop.team}.`);
    return {
      windMph: null,
      gustsMph: null,
      tempF: null,
      precipMm: null,
      weatherMultiplier: 1,
      isDome: false,
      stadium: 'Unknown',
    } satisfies Nfl32Weather;
  }
  const cacheKey = `${stadium.name}:${prop.game_time}`;
  const cached = weatherCache.get(cacheKey);
  if (cached) return {
    ...cached,
    weatherMultiplier: stadium.isDome
      ? 1
      : calculateWeatherMultiplier(prop.prop_type, cached),
  };
  if (stadium.isDome) {
    const weather = {
      windMph: null,
      gustsMph: null,
      tempF: null,
      precipMm: null,
      weatherMultiplier: 1,
      isDome: true,
      stadium: stadium.name,
    } satisfies Nfl32Weather;
    weatherCache.set(cacheKey, weather);
    return weather;
  }
  const response = await fetchImpl(
    'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${stadium.lat}&longitude=${stadium.lon}`
    + '&hourly=temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m'
    + '&wind_speed_unit=mph&temperature_unit=fahrenheit&timezone=UTC'
  );
  if (!response.ok) {
    throw new Error(`Open-Meteo failed for ${stadium.name} with ${response.status}`);
  }
  const data = await response.json() as {
    hourly?: Record<string, unknown[]>;
  };
  const weather = summarizeThreeHourWeather(
    data.hourly ?? {},
    prop.game_time,
    stadium.name,
    false
  );
  weather.weatherMultiplier = calculateWeatherMultiplier(prop.prop_type, weather);
  weatherCache.set(cacheKey, weather);
  return weather;
}

export async function ingestNfl32(
  options: Nfl32IngestOptions,
  fetchImpl: typeof fetch = fetch
): Promise<Nfl32IngestSummary> {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.slateDate)) {
    throw new Error('slateDate must use YYYY-MM-DD format');
  }
  const season = options.season ?? resolveNflSeason(options.slateDate);
  const window = resolveNflDataWindow(
    options.slateDate,
    options.lookbackDays,
    options.lookAheadDays,
  );
  const warnings: string[] = [];
  await ensureAppPropsTable();
  const filters = options.teamFilter
    ?.split(',')
    .map(normalize)
    .filter(Boolean) ?? [];

  const rows = await sql`
    SELECT
      id,
      external_id,
      player,
      team,
      position,
      "propType" AS prop_type,
      "sportsbookLine"::float8 AS sportsbook_line,
      direction,
      "gameTime"::text AS game_time,
      bookmakers_count AS bookmaker_count,
      odds,
      model_payload
    FROM app_props
    WHERE sport_type = 'nfl'
      AND direction IN ('over', 'under')
      AND "gameTime" IS NOT NULL
      AND game_date = ${options.slateDate}::date
    ORDER BY id
  `;
  const props = (rows as unknown as PropRow[]).filter((prop) =>
    filters.length === 0
    || filters.some((filter) => normalize(prop.team).includes(filter))
  );
  if (props.length === 0) {
    return {
      slate_date: options.slateDate,
      active_season: season,
      window,
      props_considered: 0,
      props_updated: 0,
      players_matched: 0,
      weather_requests: 0,
      dome_games: 0,
      warnings: [`No NFL props exist for ${options.slateDate}.`],
      coverage_notes: [],
      sourceHealth: [],
    };
  }

  let contexts: Map<string, EspnTeamContext>;
  try {
    contexts = await loadEspnContexts(options.slateDate, fetchImpl);
  } catch (error) {
    contexts = new Map();
    warnings.push(error instanceof Error ? error.message : String(error));
  }
  const statColumns = [
    'player_id', 'gsis_id', 'pfr_player_id', 'pfr_id', 'player_display_name',
    'player_name', 'recent_team', 'team', 'opponent_team', 'opponent', 'week', 'game_id',
    'season', 'passing_yards', 'passing_tds', 'passing_attempts', 'attempts',
    'passing_interceptions', 'fg_made', 'fg_att', 'pat_made', 'pat_att',
    'completions', 'passing_completions', 'rushing_yards', 'carries',
    'rushing_attempts', 'receiving_yards', 'receptions', 'targets', 'air_yards',
    'receiving_air_yards', 'passing_epa', 'rushing_epa', 'receiving_epa',
    'def_tackles_solo', 'def_tackle_assists', 'def_sacks', 'def_interceptions',
  ];
  const snapColumns = [
    'player_id', 'gsis_id', 'player', 'player_name', 'team', 'recent_team',
    'week', 'season', 'offense_pct', 'off_pct', 'offensive_pct',
  ];
  const nextGenColumns = [
    'player_id', 'player_gsis_id', 'gsis_id', 'player_display_name',
    'week', 'season', 'cpoe', 'completion_percentage_above_expectation',
    'avg_intended_air_yards', 'avg_completed_air_yards', 'avg_time_to_throw',
    'avg_separation', 'catch_percentage_above_expectation', 'efficiency',
  ];
  let statsRows: ParquetRecord[] = [];
  let snapRows: ParquetRecord[] = [];
  let nextGenRows: ParquetRecord[] = [];
  const sourceHealth: NflSourceHealth[] = [];
  const loadRows = async (
    source: NflSourceHealth['source'],
    loader: () => Promise<ParquetRecord[]>,
  ) => {
    try {
      const rows = await loader();
      sourceHealth.push({ source, loaded: rows.length > 0, rows: rows.length });
      if (rows.length === 0) warnings.push(`${source} returned no rows for ${season}.`);
      return rows;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sourceHealth.push({ source, loaded: false, rows: 0 });
      warnings.push(`${source} unavailable: ${message}`);
      return [];
    }
  };
  const puntRows = await loadRows('nflverse_stats_player', () =>
    readRemoteParquet(
      PBP_URL(season),
      ['season', 'week', 'punt_attempt', 'punter_player_id', 'kick_distance'],
      season,
      fetchImpl,
    ).then((rows) => rows.filter((row) => numberValue(row.punt_attempt) === 1))
  );
  statsRows = await loadRows('nflverse_stats_player', () =>
    readRemoteParquet(
      PLAYER_STATS_URL(season),
      statColumns,
      season,
      fetchImpl,
    )
  );
  snapRows = await loadRows('nflverse_snap_counts', () =>
    readRemoteParquet(
      SNAP_COUNTS_URL(season),
      snapColumns,
      season,
      fetchImpl,
    )
  );
  const ngsRows = await Promise.all(NEXTGEN_STATS_URLS.map((url) =>
    loadRows('nflverse_ngs', () =>
      readRemoteParquet(
        url,
        nextGenColumns,
        season,
        fetchImpl,
      )
    )
  ));
  nextGenRows = ngsRows.flat();
  const ngsHealth = sourceHealth.filter((item) => item.source === 'nflverse_ngs');
  sourceHealth.splice(
    sourceHealth.findIndex((item) => item.source === 'nflverse_ngs'),
    ngsHealth.length,
    {
      source: 'nflverse_ngs',
      loaded: ngsHealth.some((item) => item.loaded),
      rows: ngsHealth.reduce((total, item) => total + item.rows, 0),
    },
  );
  const schedules = await loadRows('nflverse_schedules', () =>
    readRemoteParquet(
      SCHEDULES_URL,
      ['game_id', 'gameday', 'season'],
      season,
      fetchImpl,
    )
  );
  const gamesInWindow = new Set(schedules
      .filter((game) => {
        const gameDate = textValue(game.gameday);
        return gameDate !== null && gameDate >= window.start && gameDate <= window.end;
      })
      .map((game) => textValue(game.game_id))
      .filter((gameId): gameId is string => gameId !== null));
  if (gamesInWindow.size > 0) {
    statsRows = statsRows.filter((row) => {
      const gameId = textValue(row.game_id);
      return gameId === null || gamesInWindow.has(gameId);
    });
  }

  const asOfWeeks = new Map<string, number | null>();
  for (const [key, context] of contexts) asOfWeeks.set(key, context.week);
  const playerWeeks = buildPlayerWeeks(
    statsRows,
    snapRows,
    nextGenRows,
    asOfWeeks,
    puntRows,
  );
  const weatherCache = new Map<string, Nfl32Weather>();
  let propsUpdated = 0;
  let playersMatched = 0;
  let weatherRequests = 0;
  let domeGames = 0;
  const unmatchedPlayers: string[] = [];
  for (const prop of props) {
    const teamKey = normalize(prop.team);
    const playerKey = normalize(prop.player);
    const weeks = playerWeeks.get(`${teamKey}:${playerKey}`)
      ?? playerWeeks.get(playerKey)
      ?? [];
    const recentWeeks = weeks.slice(0, 4);
    const baseline = statBaseline(prop.prop_type, recentWeeks);
    if (baseline === null) {
      unmatchedPlayers.push(prop.player);
      continue;
    }
    playersMatched += 1;
    const playerIdentity = recentWeeks[0];
    const context = contexts.get(teamKey);
    const storedHome = textValue(prop.model_payload.homeTeam);
    const storedAway = textValue(prop.model_payload.awayTeam);
    const homeTeam = context?.homeTeam ?? storedHome;
    const opponent = context?.opponent ?? (
      homeTeam && normalize(homeTeam) === teamKey
        ? storedAway
        : homeTeam
    );
    const defense = defenseSamples(
      statsRows,
      opponent ?? '',
      asOfWeeks.get(teamKey) ?? null
    );
    let weather: Nfl32Weather;
    const stadium = getNflStadium(homeTeam ?? prop.team);
    if (stadium?.isDome) {
      domeGames += 1;
      weather = {
        windMph: null,
        gustsMph: null,
        tempF: null,
        precipMm: null,
        weatherMultiplier: 1,
        isDome: true,
        stadium: stadium.name,
      };
    } else {
      try {
        const cacheSize = weatherCache.size;
        weather = await loadWeather(
          prop,
          homeTeam,
          fetchImpl,
          weatherCache,
          warnings
        );
        if (weatherCache.size > cacheSize) weatherRequests += 1;
      } catch (error) {
        weather = {
          windMph: null,
          gustsMph: null,
          tempF: null,
          precipMm: null,
          weatherMultiplier: 1,
          isDome: false,
          stadium: stadium?.name ?? 'Unknown',
        };
        if (stadium) weatherCache.set(`${stadium.name}:${prop.game_time}`, weather);
        warnings.push(error instanceof Error ? error.message : String(error));
      }
    }
    const rolling: Nfl32RollingStats = {
      baseline,
      targetsPerGame: average(recentWeeks.map((week) => week.targets)),
      carriesPerGame: average(recentWeeks.map((week) => week.carries)),
      snapShare: average(recentWeeks.map((week) => week.snapShare)),
      airYardsPerGame: average(recentWeeks.map((week) => week.airYards)),
      epaPerPlay: average(recentWeeks.map((week) =>
        (prop.prop_type.includes('Pass') || prop.prop_type.includes('Receiving')
          || prop.prop_type === 'Receptions')
          ? week.passingEpa ?? week.receivingEpa
          : week.rushingEpa
      )),
      cpoe: average(recentWeeks.map((week) => week.cpoe)),
      nextGenRouteEfficiency: average(
        recentWeeks.map((week) => week.nextGenRouteEfficiency)
      ),
      sampleSize: recentWeeks.length,
    };
    const marketConfidence = prop.bookmaker_count == null
      ? 40
      : Math.min(100, 40 + prop.bookmaker_count * 12);
    const projection = calculateNfl32Projection({
      propType: prop.prop_type,
      sportsbookLine: Number(prop.sportsbook_line),
      direction: prop.direction,
      rolling,
      defense,
      weather,
      marketConfidence,
      odds: prop.odds,
    });
    const payload: Nfl32Payload = {
      version: '3.2',
      generatedAt: new Date().toISOString(),
      season,
      dataWindow: window,
      gsisId: playerIdentity?.playerId ?? null,
      pfrId: playerIdentity?.pfrId ?? null,
      rolling,
      defense: {
        ...defense,
        opponent,
      },
      weather,
      projection,
      dataSources: buildNflDataSources(season, {
        nflverse_stats_player: weeks.length > 0,
        nflverse_snap_counts: recentWeeks.some((week) => week.snapShare !== null),
        nflverse_ngs: recentWeeks.some((week) =>
          week.cpoe !== null || week.nextGenRouteEfficiency !== null
        ),
        nflverse_team_stats: false,
        nflverse_schedules: contexts.size > 0,
        nflverse_identity_bridge: false,
        nflverse_injuries_espn: false,
        open_meteo: weather.isDome || weather.windMph !== null,
        odds_api_espn_scoreboard: prop.external_id !== null,
      }),
      liveMarket: {
        spreadLine: numberValue(prop.model_payload.liveSpread),
        totalLine: numberValue(prop.model_payload.liveTotal),
        vigFreeProbability: numberValue(prop.model_payload.marketProbability),
      },
    };
    await sql`
      UPDATE app_props
      SET
        gsis_id = COALESCE(${payload.gsisId}, gsis_id),
        pfr_id = COALESCE(${payload.pfrId}, pfr_id),
        model_payload = COALESCE(model_payload, '{}'::jsonb)
          || jsonb_build_object('nfl32', ${JSON.stringify(payload)}::jsonb)
      WHERE id = ${prop.id}
    `;
    propsUpdated += 1;
  }
  const coverageNotes = unmatchedPlayers.length > 0
    ? [
      `${unmatchedPlayers.length} prop rows had no ${season} nflverse baseline`
      + ` (examples: ${[...new Set(unmatchedPlayers)].slice(0, 10).join(', ')}).`,
    ]
    : [];

  return {
    slate_date: options.slateDate,
    active_season: season,
    window,
    props_considered: props.length,
    props_updated: propsUpdated,
    players_matched: playersMatched,
    weather_requests: weatherRequests,
    dome_games: domeGames,
    warnings: [...new Set(warnings)],
    coverage_notes: coverageNotes,
    sourceHealth,
  };
}
