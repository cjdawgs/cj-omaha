import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';
import { ingestNfl32, type Nfl32Payload } from '@/lib/services/nfl-props-ingest';
import { loadNflIdentityBridge } from './identity';
import { loadNflverseInjuries, loadEspnNflInjuries } from './injuries';
import { loadNflGameContexts } from './context';
import { loadNflAdvancedUsage } from './usage';
import { loadNflKickoffWeather } from './weather';
import { calculateNfl32EnhancedProjection } from '@/lib/nfl/models/nfl-props-v3.2';
import { resolveNflSeason } from '@/lib/nfl/data-window';
import {
  nflNumber,
  normalizeNflValue,
  type NflInjury,
} from '@/lib/nfl/types';
import {
  buildNflDataSources,
  type NflDataSourceId,
  type NflSourceHealth,
  withNflSourceTimeout,
} from '@/lib/nfl/source-health';
import { calculateNflInjuryVacuum } from '@/lib/nfl/models/injury-vacuum';

export interface SyncNfl32Options {
  slateDate: string;
  season?: number;
  teamFilter?: string;
  lookbackDays?: number;
  lookAheadDays?: number;
}

export interface SyncNfl32Summary {
  slateDate: string;
  active_season: number;
  window: Nfl32IngestWindow;
  basePropsUpdated: number;
  props_considered: number;
  props_updated: number;
  propsEnhanced: number;
  identityMatches: number;
  injuryMatches: number;
  contextMatches: number;
  weatherRequests: number;
  players_matched: number;
  weather_requests: number;
  dome_games: number;
  warnings: string[];
  coverage_notes: string[];
  sourcesLoaded: NflDataSourceId[];
  sourcesMissing: NflDataSourceId[];
  sourceRows: Record<NflDataSourceId, number>;
}

type Nfl32IngestWindow = {
  start: string;
  end: string;
  lookbackDays: number;
  lookAheadDays: number;
};

interface NflPropRow {
  id: number;
  player: string;
  team: string;
  position: string | null;
  prop_type: string;
  line: number;
  odds: string | null;
  direction: 'over' | 'under';
  game_time: string;
  payload: Nfl32Payload | null;
  external_id: string | null;
  source: string;
}

interface Scoreboard {
  events?: Array<{
    competitions?: Array<{
      competitors?: Array<{
        team?: { id?: string; abbreviation?: string };
      }>;
    }>;
  }>;
}

async function loadEspnTeams(date: string, fetchImpl: typeof fetch) {
  const response = await fetchImpl(
    `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${date.replaceAll('-', '')}&limit=100`
  );
  if (!response.ok) throw new Error(`ESPN NFL scoreboard failed with ${response.status}`);
  const payload = await response.json() as Scoreboard;
  return (payload.events ?? [])
    .flatMap((event) => event.competitions?.[0]?.competitors ?? [])
    .flatMap((competitor) => {
      const id = competitor.team?.id;
      const abbreviation = competitor.team?.abbreviation;
      return id && abbreviation ? [{ id, abbreviation }] : [];
    });
}

const impliedAmericanProbability = (odds: string | null) => {
  const american = Number(odds);
  if (!Number.isFinite(american) || american === 0) return null;
  return american > 0
    ? 100 / (american + 100)
    : Math.abs(american) / (Math.abs(american) + 100);
};

const vigFreeProbability = (odds: string | null, oppositeOdds: string | null) => {
  const probability = impliedAmericanProbability(odds);
  const opposite = impliedAmericanProbability(oppositeOdds);
  if (probability === null) return null;
  return opposite === null ? probability : probability / (probability + opposite);
};

const zeroSourceRows = (): Record<NflDataSourceId, number> => ({
  nflverse_stats_player: 0,
  nflverse_snap_counts: 0,
  nflverse_ngs: 0,
  nflverse_team_stats: 0,
  nflverse_schedules: 0,
  nflverse_identity_bridge: 0,
  nflverse_injuries_espn: 0,
  open_meteo: 0,
  odds_api_espn_scoreboard: 0,
});

const mergeSourceHealth = (health: NflSourceHealth[]) => {
  const sourceRows = zeroSourceRows();
  for (const item of health) {
    sourceRows[item.source] += item.rows;
  }
  return sourceRows;
};

async function persistNflSyncStatus(summary: SyncNfl32Summary) {
  await sql!`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql!`
    INSERT INTO app_settings (key, value)
    VALUES ('sync_status', jsonb_build_object(
      'nfl32',
      ${new Date().toISOString()}::text,
      'nfl32_sources_loaded',
      ${summary.sourcesLoaded.length}::int,
      'nfl32_sources_rows',
      ${JSON.stringify(summary.sourceRows)}::jsonb
    ))
    ON CONFLICT (key) DO UPDATE SET
      value = COALESCE(app_settings.value, '{}'::jsonb)
        || EXCLUDED.value,
      updated_at = CURRENT_TIMESTAMP
  `;
}

export async function syncNfl32(
  options: SyncNfl32Options,
  fetchImpl: typeof fetch = fetch,
): Promise<SyncNfl32Summary> {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.slateDate)) {
    throw new Error('slateDate must use YYYY-MM-DD format');
  }
  const season = options.season ?? resolveNflSeason(options.slateDate);
  const warnings: string[] = [];
  await ensureAppPropsTable();
  const sourceFetch = withNflSourceTimeout(fetchImpl);
  const base = await ingestNfl32(options, sourceFetch);
  warnings.push(...base.warnings);

  const rows = await sql`
    SELECT
      id, player, team, position,
      external_id, source,
      "propType" AS prop_type,
      "sportsbookLine"::float8 AS line,
      odds, direction, "gameTime"::text AS game_time,
      model_payload -> 'nfl32' AS payload
    FROM app_props
    WHERE sport_type = 'nfl'
      AND game_date = ${options.slateDate}::date
      AND direction IN ('over', 'under')
    ORDER BY id
  `;
  const filters = options.teamFilter
    ?.split(',')
    .map(normalizeNflValue)
    .filter(Boolean) ?? [];
  const props = (rows as unknown as NflPropRow[]).filter((prop) =>
    filters.length === 0
    || filters.some((filter) => normalizeNflValue(prop.team).includes(filter))
  );
  if (props.length === 0) {
    const sourceRows = mergeSourceHealth(base.sourceHealth);
    const loaded = base.sourceHealth
      .filter((item) => item.loaded)
      .map((item) => item.source);
    const summary: SyncNfl32Summary = {
      slateDate: options.slateDate,
      active_season: base.active_season,
      window: base.window,
      basePropsUpdated: base.props_updated,
      props_considered: 0,
      props_updated: base.props_updated,
      propsEnhanced: 0,
      identityMatches: 0,
      injuryMatches: 0,
      contextMatches: 0,
      weatherRequests: 0,
      players_matched: 0,
      weather_requests: 0,
      dome_games: 0,
      warnings,
      coverage_notes: base.coverage_notes,
      sourcesLoaded: [...new Set(loaded)],
      sourcesMissing: Object.keys(sourceRows).filter(
        (source) => !loaded.includes(source as NflDataSourceId)
      ) as NflDataSourceId[],
      sourceRows,
    };
    summary.sourcesLoaded = (Object.entries(sourceRows) as Array<
      [NflDataSourceId, number]
    >).filter(([, rows]) => rows > 0).map(([source]) => source);
    summary.sourcesMissing = (Object.keys(sourceRows) as NflDataSourceId[])
      .filter((source) => !summary.sourcesLoaded.includes(source));
    try {
      await persistNflSyncStatus(summary);
    } catch (error) {
      warnings.push(`NFL sync status persistence failed: ${String(error)}`);
    }
    return summary;
  }

  const [identity, nflverseInjuries, contextResult, espnTeams] = await Promise.all([
    loadNflIdentityBridge(season, sourceFetch).catch((error) => {
      warnings.push(`NFL identity bridge unavailable: ${String(error)}`);
      return {
        byGsis: new Map(),
        byNameTeam: new Map(),
        rows: 0,
        warnings: [],
      };
    }),
    loadNflverseInjuries(season, sourceFetch).catch((error) => {
      warnings.push(`nflverse injuries unavailable: ${String(error)}`);
      return new Map<string, NflInjury>();
    }),
    loadNflGameContexts(season, options.slateDate, sourceFetch).catch((error) => {
      warnings.push(`NFL game context unavailable: ${String(error)}`);
      return {
        contexts: new Map(),
        sourceRows: {
          nflverse_team_stats: 0,
          nflverse_schedules: 0,
        },
      };
    }),
    loadEspnTeams(options.slateDate, sourceFetch).catch((error) => {
      warnings.push(`ESPN NFL teams unavailable: ${String(error)}`);
      return [];
    }),
  ]);
  const contexts = contextResult.contexts;
  warnings.push(...identity.warnings.map((warning) =>
    `NFL identity bridge partial: ${warning}`
  ));
  const espnInjuries = await loadEspnNflInjuries(espnTeams, sourceFetch).catch((error) => {
    warnings.push(`ESPN injuries unavailable: ${String(error)}`);
    return new Map<string, NflInjury>();
  });
  const firstWeek = [...contexts.values()].find((context) => context.week !== null)?.week ?? null;
  const usage = await loadNflAdvancedUsage(season, firstWeek, sourceFetch).catch((error) => {
    warnings.push(`Advanced NFL usage unavailable: ${String(error)}`);
    return new Map();
  });
  const sourceRows = mergeSourceHealth(base.sourceHealth);
  sourceRows.nflverse_identity_bridge = identity.rows;
  sourceRows.nflverse_injuries_espn =
    nflverseInjuries.size + espnInjuries.size;
  sourceRows.odds_api_espn_scoreboard =
    props.filter((prop) => prop.source === 'odds_api').length + espnTeams.length;
  sourceRows.nflverse_team_stats = contextResult.sourceRows.nflverse_team_stats;
  sourceRows.nflverse_schedules = contextResult.sourceRows.nflverse_schedules;
  const observedSources = new Set<NflDataSourceId>(
    base.sourceHealth.filter((item) => item.loaded).map((item) => item.source)
  );
  const weatherCache = new Map<
    string,
    Awaited<ReturnType<typeof loadNflKickoffWeather>> | null
  >();
  let enhanced = 0;
  let identityMatches = 0;
  let injuryMatches = 0;
  let contextMatches = 0;
  let weatherRequests = 0;
  const counterpartOdds = new Map<string, string | null>();
  for (const prop of props) {
    const key = [
      normalizeNflValue(prop.player),
      normalizeNflValue(prop.team),
      normalizeNflValue(prop.prop_type),
      prop.line,
      normalizeNflValue(prop.game_time),
    ].join(':');
    counterpartOdds.set(key + `:${prop.direction}`, prop.odds);
  }

  for (const prop of props) {
    const payload = prop.payload;
    if (!payload) continue;
    const normalizedTeam = normalizeNflValue(prop.team);
    const entity = identity.byGsis.get(payload.gsisId ?? '')
      ?? identity.byNameTeam.get(`${normalizedTeam}:${normalizeNflValue(prop.player)}`);
    if (entity) identityMatches += 1;
    const context = contexts.get(normalizedTeam)
      ?? (entity?.team ? contexts.get(normalizeNflValue(entity.team)) : undefined);
    if (context) contextMatches += 1;
    const totalLine = payload.liveMarket?.totalLine ?? context?.totalLine ?? null;
    const spreadLine = payload.liveMarket?.spreadLine ?? context?.spreadLine ?? null;
    const effectiveContext = context ? {
      ...context,
      spreadLine,
      totalLine,
      impliedTotal: totalLine === null || spreadLine === null
        ? context.impliedTotal
        : context.isHome
          ? (totalLine - spreadLine) / 2
          : (totalLine + spreadLine) / 2,
    } : null;
    const injury = (
      entity?.gsisId ? nflverseInjuries.get(entity.gsisId) : undefined
    ) ?? (
      entity?.espnAthleteId ? espnInjuries.get(entity.espnAthleteId) : undefined
    ) ?? nflverseInjuries.get(`${normalizedTeam}:${normalizeNflValue(prop.player)}`)
      ?? espnInjuries.get(`${normalizedTeam}:${normalizeNflValue(prop.player)}`);
    if (injury) injuryMatches += 1;

    const injuryVacuum = calculateNflInjuryVacuum({
      injuries: [...nflverseInjuries.values(), ...espnInjuries.values()],
      playerName: prop.player,
      team: prop.team,
      position: entity?.position ?? prop.position,
      identity,
      usage,
    });
    const injuryVacuumBoostPct = injuryVacuum.boostPct;
    const advancedUsage = usage.get(payload.gsisId ?? '')
      ?? usage.get(`${normalizedTeam}:${normalizeNflValue(prop.player)}`)
      ?? null;
    let weather = payload.weather;
    let enhancedWeather = null;
    if (context?.homeTeam) {
      const weatherKey = `${context.homeTeam}:${prop.game_time}`;
      if (!weatherCache.has(weatherKey)) {
        try {
          weatherCache.set(weatherKey, await loadNflKickoffWeather(
            context.homeTeam,
            prop.game_time,
            context.roof,
            sourceFetch,
          ));
          weatherRequests += 1;
        } catch (error) {
          weatherCache.set(weatherKey, null);
          warnings.push(`NFL weather unavailable for ${context.homeTeam}: ${String(error)}`);
        }
      }
      enhancedWeather = weatherCache.get(weatherKey) ?? null;
      if (enhancedWeather) {
        sourceRows.open_meteo += 1;
        observedSources.add('open_meteo');
      }
      if (enhancedWeather) {
        const multiplier = prop.prop_type.includes('Rushing')
          ? enhancedWeather.rushingMultiplier
          : prop.prop_type.includes('Field Goals')
            || prop.prop_type.includes('Kicking Points')
            || prop.prop_type.includes('Punt')
            ? enhancedWeather.kickingMultiplier
            : enhancedWeather.passingMultiplier;
        weather = {
          ...payload.weather,
          windMph: enhancedWeather.windMph,
          gustsMph: enhancedWeather.gustsMph,
          tempF: enhancedWeather.tempF,
          precipMm: enhancedWeather.precipMm,
          weatherMultiplier: multiplier,
          isDome: enhancedWeather.isDome,
          stadium: enhancedWeather.stadium,
        };
      }
    }
    const marketKey = [
      normalizeNflValue(prop.player),
      normalizeNflValue(prop.team),
      normalizeNflValue(prop.prop_type),
      prop.line,
      normalizeNflValue(prop.game_time),
    ].join(':');
    const oppositeOdds = counterpartOdds.get(
      `${marketKey}:${prop.direction === 'over' ? 'under' : 'over'}`
    ) ?? null;
    const playerSourceHealth = {
      nflverse_stats_player: payload.rolling.sampleSize > 0,
      nflverse_snap_counts: payload.rolling.snapShare !== null,
      nflverse_ngs: advancedUsage !== null && (
        advancedUsage.cpoe !== null
        || advancedUsage.routeSeparation !== null
        || advancedUsage.rushYardsOverExpected !== null
      ) || payload.rolling.cpoe !== null
        || payload.rolling.nextGenRouteEfficiency !== null,
      nflverse_team_stats: context?.dropbackEpaAllowed !== null
        && context?.dropbackEpaAllowed !== undefined
        || context?.rushEpaAllowed !== null
          && context?.rushEpaAllowed !== undefined,
      nflverse_schedules: context !== undefined,
      nflverse_identity_bridge: entity !== undefined,
      nflverse_injuries_espn: nflverseInjuries.size > 0 || espnInjuries.size > 0,
      open_meteo: enhancedWeather !== null && !enhancedWeather.isDome,
      odds_api_espn_scoreboard: prop.source === 'odds_api' || espnTeams.length > 0,
    } as const;
    const sourceDetail = (
      source: NflDataSourceId,
      playerMatched: boolean,
      notApplicableReason?: string,
    ) => {
      const rowsLoaded = sourceRows[source];
      const notApplicable = Boolean(notApplicableReason);
      return {
        status: notApplicable
          ? 'not_applicable' as const
          : playerMatched
            ? 'active' as const
            : rowsLoaded > 0
              ? 'feed_loaded_no_player_match' as const
              : 'unavailable' as const,
        rowsLoaded,
        playerMatched,
        reason: notApplicableReason ?? (
          playerMatched
            ? 'Feed row used in this projection.'
            : rowsLoaded > 0
              ? 'Feed loaded successfully, but no applicable row matched this player.'
              : 'Feed was unavailable or returned no usable rows during sync.'
        ),
      };
    };
    const dataSources = buildNflDataSources(season, playerSourceHealth, {
      nflverse_stats_player: sourceDetail(
        'nflverse_stats_player',
        playerSourceHealth.nflverse_stats_player,
      ),
      nflverse_snap_counts: sourceDetail(
        'nflverse_snap_counts',
        playerSourceHealth.nflverse_snap_counts,
        /Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt/.test(prop.prop_type)
          ? 'Kicker props do not use offensive/defensive team snap-share data.'
          : undefined,
      ),
      nflverse_ngs: sourceDetail(
        'nflverse_ngs',
        playerSourceHealth.nflverse_ngs,
        /Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt|Tackles|Sacks|Defensive Interceptions/
          .test(prop.prop_type)
          ? 'Next-Gen passing/rushing/receiving metrics do not apply to this player prop.'
          : undefined,
      ),
      nflverse_team_stats: sourceDetail(
        'nflverse_team_stats',
        playerSourceHealth.nflverse_team_stats,
        /Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt|Tackles|Sacks|Defensive Interceptions/
          .test(prop.prop_type)
          ? 'Opponent offensive EPA/pace is not an applicable team-stat driver for this prop.'
          : undefined,
      ),
      nflverse_schedules: sourceDetail(
        'nflverse_schedules',
        playerSourceHealth.nflverse_schedules,
      ),
      nflverse_identity_bridge: sourceDetail(
        'nflverse_identity_bridge',
        playerSourceHealth.nflverse_identity_bridge,
      ),
      nflverse_injuries_espn: sourceDetail(
        'nflverse_injuries_espn',
        playerSourceHealth.nflverse_injuries_espn,
      ),
      open_meteo: sourceDetail(
        'open_meteo',
        playerSourceHealth.open_meteo,
        /Tackles|Sacks|Defensive Interceptions/.test(prop.prop_type)
          ? 'Weather is not used as a statistical driver for defensive player-count props.'
          : enhancedWeather?.isDome || weather.isDome
          ? 'Indoor/closed-roof game: weather is not applicable; neutral multipliers were used.'
          : undefined,
      ),
      odds_api_espn_scoreboard: sourceDetail(
        'odds_api_espn_scoreboard',
        playerSourceHealth.odds_api_espn_scoreboard,
      ),
    });
    dataSources.sourcesLoaded.forEach((source) => observedSources.add(source));
    const projection = calculateNfl32EnhancedProjection({
      propType: prop.prop_type,
      sportsbookLine: nflNumber(prop.line) ?? 0,
      direction: prop.direction,
      rolling: payload.rolling,
      defense: {
        dropbackEpaAllowed: context?.dropbackEpaAllowed ?? payload.defense.dropbackEpaAllowed,
        rushEpaAllowed: context?.rushEpaAllowed ?? payload.defense.rushEpaAllowed,
        sampleSize: context ? 4 : payload.defense.sampleSize,
      },
      weather,
      marketConfidence: 64,
      odds: prop.odds,
      advancedUsage,
      gameContext: effectiveContext,
      injury: injury ?? null,
      injuryVacuumBoostPct,
      dataSources,
      marketProbability: payload.liveMarket?.vigFreeProbability
        ?? vigFreeProbability(prop.odds, oppositeOdds),
    });
    const merged = {
      ...payload,
      gsisId: entity?.gsisId ?? payload.gsisId,
      pfrId: entity?.pfrId ?? payload.pfrId,
      espnAthleteId: entity?.espnAthleteId ?? null,
      identity: entity ?? null,
      advancedUsage,
      injury: injury ?? null,
      injuryVacuum: {
        boostPct: injuryVacuum.boostPct,
        affectedTeammates: injuryVacuum.affectedTeammates,
      },
      defense: {
        ...payload.defense,
        ...context,
        opponent: context?.opponent ?? payload.defense.opponent,
      },
      gameContext: effectiveContext,
      weather: {
        ...weather,
        passingMultiplier: enhancedWeather?.passingMultiplier ?? weather.weatherMultiplier,
        rushingMultiplier: enhancedWeather?.rushingMultiplier ?? weather.weatherMultiplier,
        kickingMultiplier: enhancedWeather?.kickingMultiplier ?? weather.weatherMultiplier,
        apparentTempF: enhancedWeather?.apparentTempF ?? null,
        snowfallCm: enhancedWeather?.snowfallCm ?? null,
        surfacePressureHpa: enhancedWeather?.surfacePressureHpa ?? null,
      },
      projection,
      dataSources,
    };
    await sql`
      UPDATE app_props
      SET
        gsis_id = ${merged.gsisId},
        pfr_id = ${merged.pfrId},
        espn_athlete_id = ${merged.espnAthleteId},
        model_payload = COALESCE(model_payload, '{}'::jsonb)
          || jsonb_build_object('nfl32', ${JSON.stringify(merged)}::jsonb)
      WHERE id = ${prop.id}
    `;
    enhanced += 1;
  }
  const summary: SyncNfl32Summary = {
    slateDate: options.slateDate,
    active_season: base.active_season,
    window: base.window,
    basePropsUpdated: base.props_updated,
    props_considered: props.length,
    props_updated: enhanced,
    propsEnhanced: enhanced,
    identityMatches,
    injuryMatches,
    contextMatches,
    weatherRequests,
    players_matched: identityMatches,
    weather_requests: weatherRequests,
    dome_games: props.filter((prop) => {
      const context = contexts.get(normalizeNflValue(prop.team));
      return ['dome', 'closed', 'indoor'].includes((context?.roof ?? '').toLowerCase());
    }).length,
    warnings: [...new Set(warnings)],
    coverage_notes: base.coverage_notes,
    sourcesLoaded: [...observedSources],
    sourcesMissing: (Object.keys(sourceRows) as NflDataSourceId[])
      .filter((source) => !observedSources.has(source)),
    sourceRows,
  };
  try {
    await persistNflSyncStatus(summary);
  } catch (error) {
    warnings.push(`NFL sync status persistence failed: ${String(error)}`);
  }
  summary.warnings = [...new Set(warnings)];
  return summary;
}
