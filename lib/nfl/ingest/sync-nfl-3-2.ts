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
  nflText,
  normalizeNflValue,
  type NflInjury,
} from '@/lib/nfl/types';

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
  if (!response.ok) return [];
  const payload = await response.json() as Scoreboard;
  return (payload.events ?? [])
    .flatMap((event) => event.competitions?.[0]?.competitors ?? [])
    .flatMap((competitor) => {
      const id = competitor.team?.id;
      const abbreviation = competitor.team?.abbreviation;
      return id && abbreviation ? [{ id, abbreviation }] : [];
    });
}

const positionGroup = (position: string | null) => {
  if (!position) return '';
  if (position === 'QB') return 'QB';
  if (['RB', 'FB'].includes(position)) return 'RB';
  if (['WR', 'TE'].includes(position)) return 'PASS';
  return position;
};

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
  const base = await ingestNfl32(options, fetchImpl);
  warnings.push(...base.warnings);

  const rows = await sql`
    SELECT
      id, player, team, position,
      "propType" AS prop_type,
      "sportsbookLine"::float8 AS line,
      odds, direction, "gameTime" AS game_time,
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
    return {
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
    };
  }

  const [identity, nflverseInjuries, contexts, espnTeams] = await Promise.all([
    loadNflIdentityBridge(season, fetchImpl).catch((error) => {
      warnings.push(`NFL identity bridge unavailable: ${String(error)}`);
      return { byGsis: new Map(), byNameTeam: new Map() };
    }),
    loadNflverseInjuries(season, fetchImpl).catch((error) => {
      warnings.push(`nflverse injuries unavailable: ${String(error)}`);
      return new Map<string, NflInjury>();
    }),
    loadNflGameContexts(season, options.slateDate, fetchImpl).catch((error) => {
      warnings.push(`NFL game context unavailable: ${String(error)}`);
      return new Map();
    }),
    loadEspnTeams(options.slateDate, fetchImpl).catch((error) => {
      warnings.push(`ESPN NFL teams unavailable: ${String(error)}`);
      return [];
    }),
  ]);
  const espnInjuries = await loadEspnNflInjuries(espnTeams, fetchImpl).catch((error) => {
    warnings.push(`ESPN injuries unavailable: ${String(error)}`);
    return new Map<string, NflInjury>();
  });
  const firstWeek = [...contexts.values()].find((context) => context.week !== null)?.week ?? null;
  const usage = await loadNflAdvancedUsage(season, firstWeek, fetchImpl).catch((error) => {
    warnings.push(`Advanced NFL usage unavailable: ${String(error)}`);
    return new Map();
  });
  const weatherCache = new Map<string, Awaited<ReturnType<typeof loadNflKickoffWeather>>>();
  let enhanced = 0;
  let identityMatches = 0;
  let injuryMatches = 0;
  let contextMatches = 0;
  let weatherRequests = 0;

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
    const injury = (
      entity?.gsisId ? nflverseInjuries.get(entity.gsisId) : undefined
    ) ?? (
      entity?.espnAthleteId ? espnInjuries.get(entity.espnAthleteId) : undefined
    ) ?? nflverseInjuries.get(`${normalizedTeam}:${normalizeNflValue(prop.player)}`)
      ?? espnInjuries.get(`${normalizedTeam}:${normalizeNflValue(prop.player)}`);
    if (injury) injuryMatches += 1;

    const propGroup = positionGroup(entity?.position ?? prop.position);
    const vacuumInjuries = [...nflverseInjuries.values(), ...espnInjuries.values()]
      .filter((candidate) =>
        normalizeNflValue(candidate.team) === normalizedTeam
        && positionGroup(candidate.position) === propGroup
        && normalizeNflValue(candidate.playerName) !== normalizeNflValue(prop.player)
        && (candidate.status === 'Out' || candidate.status === 'Doubtful')
      );
    const injuryVacuumBoostPct = Math.min(
      18,
      vacuumInjuries.length > 0 ? vacuumInjuries.length * 6 : 0
    );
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
            fetchImpl,
          ));
          weatherRequests += 1;
        } catch (error) {
          warnings.push(`NFL weather unavailable for ${context.homeTeam}: ${String(error)}`);
        }
      }
      enhancedWeather = weatherCache.get(weatherKey) ?? null;
      if (enhancedWeather) {
        const multiplier = prop.prop_type.includes('Rushing')
          ? enhancedWeather.rushingMultiplier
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
      gameContext: context ?? null,
      injury: injury ?? null,
      injuryVacuumBoostPct,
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
        boostPct: injuryVacuumBoostPct,
        affectedTeammates: vacuumInjuries.map((item) => ({
          playerName: item.playerName,
          status: item.status,
        })),
      },
      defense: {
        ...payload.defense,
        ...context,
        opponent: context?.opponent ?? payload.defense.opponent,
      },
      gameContext: context ?? null,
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
  return {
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
  };
}
