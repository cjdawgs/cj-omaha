import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';
import { getDateInTimeZone, getTimeSlotFromDate } from '@/lib/slates';
import type { SpecificTimeSlot } from '@/lib/slates';

const ODDS_EVENTS_URL =
  'https://api.the-odds-api.com/v4/sports/americanfootball_ncaaf/events';
const ODDS_MARKETS = [
  'player_pass_yds',
  'player_pass_tds',
  'player_pass_attempts',
  'player_pass_completions',
  'player_rush_yds',
  'player_receptions',
  'player_reception_yds',
  'player_anytime_td',
  'player_pass_interceptions',
  'player_reception_targets',
  'player_field_goals',
  'player_kicking_points',
  'player_punts',
  'player_punt_yards',
  'player_punt_average',
  'player_longest_punt',
  'player_tackles_assists',
  'player_sacks',
  'player_interceptions',
].join(',');
const CFBD_BASE_URL = 'https://api.collegefootballdata.com';
const ESPN_INJURIES_URL =
  'https://site.api.espn.com/apis/site/v2/sports/football/college-football/injuries';

export interface NcaafProp {
  record_id: string;
  game_id: string;
  matchup: string;
  commence_time: string;
  bookmaker: string;
  player_name: string;
  player_key: string;
  market: string;
  selection: string;
  line: number | null;
  odds: number | null;
}

export interface NcaafPlayerStat {
  player_id: string | null;
  player_name: string;
  player_key: string;
  team: string | null;
  conference: string | null;
  category: string;
  stat_type: string;
  stat_value: number;
  season: number;
}

export interface NcaafInjury {
  team: string;
  player_name: string;
  player_key: string;
  position: string | null;
  status: string | null;
  comment: string | null;
  updated_date: string | null;
}

export interface NcaafPlayerGameStat {
  game_id: string;
  game_date: string | null;
  week: number | null;
  player_name: string;
  player_key: string;
  team: string;
  category: string;
  stat_type: string;
  stat_value: number;
  season: number;
}

export interface NcaafTeamAnalytic {
  team: string;
  season: number;
  category: string;
  stat_type: string;
  stat_value: number;
}

export interface NcaafGame {
  game_id: string;
  season: number;
  week: number | null;
  start_date: string | null;
  home_team: string;
  away_team: string;
  venue: string | null;
  indoor: boolean | null;
  neutral_site: boolean | null;
  conference_game: boolean | null;
}

export interface NcaafSyncSummary {
  props_count: number;
  stats_count: number;
  injuries_count: number;
  credits_spent: number;
  credits_remaining: number | null;
  provider_usage: {
    odds: ProviderUsage;
    cfbd: ProviderUsage;
    espn: ProviderUsage;
  };
  warnings: string[];
}

export interface ProviderUsage {
  requests: number;
  records: number;
  credits_spent?: number;
  credits_remaining?: number | null;
  frozen: boolean;
}

export interface EnrichedNcaafProp extends NcaafProp {
  fetched_at: string;
  injury_status: string | null;
  injury_comment: string | null;
  injury_updated_date: string | null;
  season_stats: Array<{
    category: string;
    stat_type: string;
    stat_value: number;
    season: number;
  }>;
}

interface OddsEvent {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: Array<{
    key: string;
    title: string;
    markets: Array<{
      key: string;
      outcomes: Array<{
        name: string;
        description?: string;
        price?: number;
        point?: number;
      }>;
    }>;
  }>;
}

interface EspnInjuryTeam {
  displayName?: string;
  injuries?: Array<{
    status?: string;
    date?: string;
    shortComment?: string;
    longComment?: string;
    athlete?: {
      displayName?: string;
      position?: { abbreviation?: string; displayName?: string };
      team?: { displayName?: string };
    };
  }>;
}

interface SyncDependencies {
  fetchImpl?: typeof fetch;
  persist?: false | ((data: NcaafDatasetBatch) => Promise<void>);
}

export interface NcaafDatasetBatch {
  props: NcaafProp[];
  stats: NcaafPlayerStat[];
  injuries: NcaafInjury[];
  gameStats: NcaafPlayerGameStat[];
  teamAnalytics: NcaafTeamAnalytic[];
  games: NcaafGame[];
  scope?: NcaafModelScope;
  summary: NcaafSyncSummary;
}

export interface NcaafModelScope {
  teams: string[];
  playerKeys: string[];
  slateDate: string;
  recentWindow: 3 | 5 | 10;
}

export function normalize_player_key(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:jr|sr|ii|iii|iv)\.?\s*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function parseTeamFilter(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((team) => normalize_player_key(team.trim()))
    .filter(Boolean);
}

function matchesTeamFilter(event: OddsEvent, filters: string[]): boolean {
  if (filters.length === 0) return true;
  const matchup = normalize_player_key(`${event.away_team} ${event.home_team}`);
  return filters.some((filter) => matchup.includes(filter));
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init?: RequestInit,
  timeoutMs = 20_000
): Promise<{ response: Response; data: unknown }> {
  for (let attempt = 0; ; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetchImpl(url, { ...init, signal: controller.signal })
      .finally(() => clearTimeout(timeout));
    if (response.ok) {
      return { response, data: await response.json() };
    }
    const message = (await response.text()).slice(0, 500);
    if (response.status === 429 && attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      continue;
    }
    throw new Error(`${response.status} ${response.statusText}: ${message}`);
  }
}

async function collectOddsProps(
  fetchImpl: typeof fetch,
  apiKey: string,
  teamFilter: string | undefined,
  slateDate: string | undefined,
  timeSlots: SpecificTimeSlot[] | undefined,
  warnings: string[]
): Promise<{
  props: NcaafProp[];
  creditsSpent: number;
  creditsRemaining: number | null;
  requests: number;
  teams: string[];
  slateDate: string | undefined;
}> {
  const props: NcaafProp[] = [];
  let creditsSpent = 0;
  let creditsRemaining: number | null = null;
  let requests = 1;
  const filters = parseTeamFilter(teamFilter);
  const { data } = await fetchJson(
    fetchImpl,
    `${ODDS_EVENTS_URL}?apiKey=${encodeURIComponent(apiKey)}&dateFormat=iso`
  );
  if (!Array.isArray(data)) throw new Error('The Odds API returned an invalid events payload');

  const events = (data as OddsEvent[]).filter((event) => {
    if (!matchesTeamFilter(event, filters)) return false;
    if (slateDate && getDateInTimeZone(event.commence_time) !== slateDate) return false;
    return !timeSlots?.length
      || timeSlots.includes(getTimeSlotFromDate(new Date(event.commence_time)) as SpecificTimeSlot);
  });
  requests += events.length;
  const eventResults = await Promise.all(events.map(async (event) => {
    try {
      const { response, data: eventData } = await fetchJson(
        fetchImpl,
        `${ODDS_EVENTS_URL}/${event.id}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=us&oddsFormat=american&markets=${ODDS_MARKETS}&dateFormat=iso`
      );
      const lastCost = asNumber(response.headers.get('x-requests-last'));
      const remaining = asNumber(response.headers.get('x-requests-remaining'));
      const eventOdds = eventData as OddsEvent;
      for (const bookmaker of eventOdds.bookmakers ?? []) {
        for (const market of bookmaker.markets ?? []) {
          for (const outcome of market.outcomes ?? []) {
            const playerName = outcome.description?.trim();
            if (!playerName) continue;
            const playerKey = normalize_player_key(playerName);
            const selection = outcome.name.trim();
            const selectionKey = normalize_player_key(selection);
            props.push({
              record_id: `${event.id}_${bookmaker.key}_${market.key}_${playerKey}_${selectionKey}`,
              game_id: event.id,
              matchup: `${event.away_team} at ${event.home_team}`,
              commence_time: event.commence_time,
              bookmaker: bookmaker.title || bookmaker.key,
              player_name: playerName,
              player_key: playerKey,
              market: market.key,
              selection,
              line: asNumber(outcome.point),
              odds: asNumber(outcome.price),
            });
          }
        }
      }
      return {
        creditsSpent: lastCost ?? 0,
        creditsRemaining: remaining,
      };
    } catch (error) {
      warnings.push(
        `Odds data unavailable for ${event.away_team} at ${event.home_team}: ${error instanceof Error ? error.message : String(error)}`
      );
      return { creditsSpent: 0, creditsRemaining: null };
    }
  }));

  for (const result of eventResults) {
    creditsSpent += result.creditsSpent;
    creditsRemaining = result.creditsRemaining ?? creditsRemaining;
  }

  if (filters.length > 0 && events.length === 0) {
    warnings.push('No active NCAAF games matched the team filter.');
  }
  const teams = [...new Set(events.flatMap((event) => {
    const eventTeams = [event.away_team, event.home_team];
    if (filters.length === 0) return eventTeams;
    return eventTeams.filter((team) => {
      const teamKey = normalize_player_key(team);
      return filters.some((filter) => teamKey.includes(filter));
    });
  }))];
  return {
    props,
    creditsSpent,
    creditsRemaining,
    requests,
    teams,
    slateDate: events[0]
      ? getDateInTimeZone(events[0].commence_time)
      : undefined,
  };
}

async function collectCfbdStats(
  fetchImpl: typeof fetch,
  apiKey: string | undefined,
  season: number,
  warnings: string[],
  teams?: string[]
): Promise<NcaafPlayerStat[]> {
  if (!apiKey) {
    warnings.push('CFBD_API_KEY is not configured; season stats were not refreshed.');
    return [];
  }

  try {
    const teamNames = teams?.length ? teams : [null];
    const results = [];
    for (const teamName of teamNames) {
      const teamQuery = teamName ? `&team=${encodeURIComponent(teamName)}` : '';
      const [seasonResult, usageResult] = await Promise.all([
        fetchJson(
        fetchImpl,
        `${CFBD_BASE_URL}/stats/player/season?year=${season}&seasonType=regular${teamQuery}`,
        { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } },
        60_000
      ),
      fetchJson(
        fetchImpl,
        `${CFBD_BASE_URL}/player/usage?year=${season}&excludeGarbageTime=false${teamQuery}`,
        { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } },
        60_000
      ).catch((error) => {
        warnings.push(`CFBD usage metrics unavailable: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }),
      ]);
      results.push({ seasonResult, usageResult });
    }
    const rows: NcaafPlayerStat[] = [];
    for (const { seasonResult } of results) {
      for (const item of seasonResult.data as Array<Record<string, unknown>>) {
      const playerName = String(item.player ?? item.playerName ?? item.athlete ?? '').trim();
      const statValue = asNumber(item.stat ?? item.statValue ?? item.value);
      if (!playerName || statValue === null) continue;
      rows.push({
        player_id: item.playerId == null ? null : String(item.playerId),
        player_name: playerName,
        player_key: normalize_player_key(playerName),
        team: item.team ? String(item.team) : null,
        conference: item.conference ? String(item.conference) : null,
        category: String(item.category ?? 'season'),
        stat_type: String(item.statType ?? item.stat_type ?? 'value'),
        stat_value: statValue,
        season,
      });
      }
    }
    for (const { usageResult } of results) {
      if (!usageResult) continue;
      for (const item of usageResult.data as Array<Record<string, unknown>>) {
        const playerName = String(item.player ?? item.playerName ?? item.athlete ?? '').trim();
        if (!playerName) continue;
        for (const [field, value] of Object.entries(item)) {
          if (!field.toLowerCase().includes('usage')) continue;
          const statValue = asNumber(value);
          if (statValue === null) continue;
          rows.push({
            player_id: item.playerId == null ? null : String(item.playerId),
            player_name: playerName,
            player_key: normalize_player_key(playerName),
            team: item.team ? String(item.team) : null,
            conference: item.conference ? String(item.conference) : null,
            category: 'usage',
            stat_type: field,
            stat_value: statValue,
            season,
          });
        }
      }
    }
    return rows;
  } catch (error) {
    warnings.push(`CFBD season stats unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

async function collectEspnInjuries(
  fetchImpl: typeof fetch,
  warnings: string[]
): Promise<NcaafInjury[]> {
  try {
    const { data } = await fetchJson(fetchImpl, ESPN_INJURIES_URL, {
      headers: { Accept: 'application/json' },
    });
    const payload = data as { injuries?: EspnInjuryTeam[] };
    return (payload.injuries ?? []).flatMap((teamEntry) =>
      (teamEntry.injuries ?? []).flatMap((item) => {
        const playerName = item.athlete?.displayName?.trim();
        if (!playerName) return [];
        const team = item.athlete?.team?.displayName ?? teamEntry.displayName ?? 'Unknown';
        return [{
          team,
          player_name: playerName,
          player_key: normalize_player_key(playerName),
          position: item.athlete?.position?.abbreviation
            ?? item.athlete?.position?.displayName
            ?? null,
          status: item.status ?? null,
          comment: item.shortComment ?? item.longComment ?? null,
          updated_date: item.date ?? null,
        }];
      })
    );
  } catch (error) {
    warnings.push(`ESPN injuries unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

async function collectCfbdModelData(
  fetchImpl: typeof fetch,
  apiKey: string,
  season: number,
  warnings: string[],
  scope?: NcaafModelScope
) {
  const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
  if (!scope || scope.teams.length === 0) {
    warnings.push('No active slate teams were found; CFBD game/analytics requests were skipped.');
    return { games: [], teamAnalytics: [], gameStats: [], requests: 0 };
  }
  const targetPlayers = new Set(scope.playerKeys);
  const baseRequests = [];
  for (const team of scope.teams) {
    const encodedTeam = encodeURIComponent(team);
    const schedule = await fetchJson(fetchImpl, `${CFBD_BASE_URL}/games?year=${season}&team=${encodedTeam}&seasonType=regular`, { headers }, 60_000)
      .catch((error) => {
        warnings.push(`CFBD schedule unavailable for ${team}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
    const analytics = await fetchJson(fetchImpl, `${CFBD_BASE_URL}/stats/season/advanced?year=${season}&team=${encodedTeam}&excludeGarbageTime=true`, { headers }, 60_000)
      .catch((error) => {
        warnings.push(`CFBD team analytics unavailable for ${team}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
    const playerGames = await fetchJson(fetchImpl, `${CFBD_BASE_URL}/games/players?year=${season}&team=${encodedTeam}&seasonType=regular`, { headers }, 60_000)
      .catch((error) => {
        warnings.push(`CFBD player game stats unavailable for ${team}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
    baseRequests.push({ schedule, analytics, playerGames });
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  const games: NcaafGame[] = [];
  for (const item of baseRequests.flatMap((request) =>
    (request.schedule?.data as Array<Record<string, unknown>> | undefined) ?? []
  )) {
    if (!item.homeTeam || !item.awayTeam) continue;
    games.push({
      game_id: String(item.id),
      season,
      week: asNumber(item.week),
      start_date: item.startDate ? String(item.startDate) : null,
      home_team: String(item.homeTeam),
      away_team: String(item.awayTeam),
      venue: item.venue ? String(item.venue) : null,
      indoor: typeof item.indoor === 'boolean' ? item.indoor : null,
      neutral_site: typeof item.neutralSite === 'boolean' ? item.neutralSite : null,
      conference_game: typeof item.conferenceGame === 'boolean' ? item.conferenceGame : null,
    });
  }

  const teamAnalytics: NcaafTeamAnalytic[] = [];
  const flatten = (team: string, value: unknown, prefix = '') => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const metric = prefix ? `${prefix}.${key}` : key;
      const numeric = asNumber(child);
      if (numeric !== null && !key.toLowerCase().includes('rank')) {
        teamAnalytics.push({
          team,
          season,
          category: metric.startsWith('defense.') ? 'defense' : 'pace',
          stat_type: metric,
          stat_value: numeric,
        });
      } else if (child && typeof child === 'object') {
        flatten(team, child, metric);
      }
    }
  };
  for (const item of baseRequests.flatMap((request) =>
    (request.analytics?.data as Array<Record<string, unknown>> | undefined) ?? []
  )) {
    const team = String(item.team ?? '');
    if (!team) continue;
    flatten(team, item.offense, 'offense');
    flatten(team, item.defense, 'defense');
  }

  const gameStats: NcaafPlayerGameStat[] = [];
  const gameWeekById = new Map(games.map((game) => [game.game_id, game.week]));
  for (const result of baseRequests) {
    for (const item of (result.playerGames?.data as Array<Record<string, unknown>> | undefined) ?? []) {
      const itemGameId = String(item.gameId ?? item.id ?? '');
      const week = asNumber(item.week) ?? gameWeekById.get(itemGameId) ?? null;
      const gameId = String(item.gameId ?? item.id ?? `${season}-${week}`);
      const gameDate = item.startDate ? String(item.startDate).slice(0, 10) : null;
      const teams = Array.isArray(item.teams)
        ? item.teams as Array<Record<string, unknown>>
        : [item];
      for (const teamEntry of teams) {
        const team = String(teamEntry.team ?? teamEntry.school ?? '');
        const categories = Array.isArray(teamEntry.categories)
          ? teamEntry.categories as Array<Record<string, unknown>>
          : [];
        for (const category of categories) {
          const types = Array.isArray(category.types)
            ? category.types as Array<Record<string, unknown>>
            : [];
          for (const type of types) {
            const athletes = Array.isArray(type.athletes)
              ? type.athletes as Array<Record<string, unknown>>
              : [];
            for (const athlete of athletes) {
              const playerName = String(athlete.name ?? athlete.player ?? '');
              const statValue = asNumber(athlete.stat ?? athlete.value);
              if (!playerName || !team || statValue === null) continue;
              if (!targetPlayers.has(normalize_player_key(playerName))) continue;
              gameStats.push({
                game_id: gameId,
                game_date: gameDate,
                week,
                player_name: playerName,
                player_key: normalize_player_key(playerName),
                team,
                category: String(category.name ?? 'other'),
                stat_type: String(type.name ?? 'value'),
                stat_value: statValue,
                season,
              });
            }
          }
        }
      }
    }
  }
  const recentWindow = scope.recentWindow;
  const playerWeeks = new Map<string, number[]>();
  for (const stat of gameStats) {
    if (stat.week === null) continue;
    const weeks = playerWeeks.get(stat.player_key) ?? [];
    if (!weeks.includes(stat.week)) weeks.push(stat.week);
    playerWeeks.set(stat.player_key, weeks);
  }
  const retainedWeeks = new Map(
    [...playerWeeks].map(([playerKey, weeks]) => [
      playerKey,
      new Set(weeks.sort((left, right) => right - left).slice(0, recentWindow)),
    ])
  );
  const scopedGameStats = gameStats.filter((stat) =>
    stat.week !== null && retainedWeeks.get(stat.player_key)?.has(stat.week)
  );
  const slateDateFor = (value: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(value));
  const scopedGames = games.filter((game) =>
    game.start_date
    && slateDateFor(game.start_date) <= scope.slateDate
    && (
      slateDateFor(game.start_date) === scope.slateDate
      || scope.teams.includes(game.home_team)
      || scope.teams.includes(game.away_team)
    )
  );

  return {
    games: scopedGames,
    teamAnalytics,
    gameStats: scopedGameStats,
    requests: baseRequests.length * 3,
  };
}

export async function collectNcaafDatasets(
  input: {
    teamFilter?: string;
    season?: number;
    slateDate?: string;
    timeSlot?: string;
    recentWindow?: 3 | 5 | 10;
    freezeOdds?: boolean;
    freezeCfbd?: boolean;
    freezeEspn?: boolean;
    timeSlots?: SpecificTimeSlot[];
    modelScope?: NcaafModelScope;
  } = {},
  fetchImpl: typeof fetch = fetch
) {
  const warnings: string[] = [];
  const oddsKey = process.env.ODDS_API_KEY?.trim();
  const cfbdKey = process.env.CFBD_API_KEY?.trim();
  const season = input.season ?? new Date().getFullYear();
  let odds: {
    props: NcaafProp[];
    creditsSpent: number;
    creditsRemaining: number | null;
    requests: number;
    teams: string[];
    slateDate: string | undefined;
  };
  if (input.freezeOdds) {
    odds = {
      props: [],
      creditsSpent: 0,
      creditsRemaining: null,
      requests: 0,
      teams: [],
      slateDate: undefined,
    };
    warnings.push('Odds API pull is frozen; existing prop rows were retained.');
  } else if (oddsKey) {
    try {
      odds = await collectOddsProps(
        fetchImpl,
        oddsKey,
        input.teamFilter,
        input.slateDate,
        input.timeSlots,
        warnings
      );
    } catch (error) {
      warnings.push(`Odds events unavailable: ${error instanceof Error ? error.message : String(error)}`);
      odds = {
        props: [],
        creditsSpent: 0,
        creditsRemaining: null,
        requests: 1,
        teams: [],
        slateDate: undefined,
      };
    }
  } else {
    warnings.push('ODDS_API_KEY is not configured; prop lines were not refreshed.');
    odds = {
      props: [],
      creditsSpent: 0,
      creditsRemaining: null,
      requests: 0,
      teams: [],
      slateDate: undefined,
    };
  }

  const modelScope = input.modelScope?.teams.length
    ? input.modelScope
    : odds.teams.length > 0
      ? {
          teams: odds.teams,
          playerKeys: [...new Set(odds.props.map((prop) => prop.player_key))],
          slateDate: input.slateDate ?? odds.slateDate ?? getDateInTimeZone(new Date()),
          recentWindow: input.recentWindow ?? 5,
        }
      : input.modelScope;

  let stats: NcaafPlayerStat[] = [];
  let cfbdRequests = 0;
  let gameStats: NcaafPlayerGameStat[] = [];
  let teamAnalytics: NcaafTeamAnalytic[] = [];
  let games: NcaafGame[] = [];
  if (input.freezeCfbd) {
    warnings.push('CFBD pull is frozen; existing season stats were retained.');
  } else if (cfbdKey) {
    cfbdRequests = 2 * (modelScope?.teams.length || 1);
    stats = await collectCfbdStats(fetchImpl, cfbdKey, season, warnings, modelScope?.teams);
    const modelData = await collectCfbdModelData(fetchImpl, cfbdKey, season, warnings, modelScope);
    cfbdRequests += modelData.requests;
    gameStats = modelData.gameStats;
    teamAnalytics = modelData.teamAnalytics;
    games = modelData.games;
  } else {
    warnings.push('CFBD_API_KEY is not configured; season stats were not refreshed.');
  }

  let injuries: NcaafInjury[] = [];
  let espnRequests = 0;
  if (input.freezeEspn) {
    warnings.push('ESPN injury pull is frozen; existing injury rows were retained.');
  } else {
    espnRequests = 1;
    injuries = await collectEspnInjuries(fetchImpl, warnings);
  }

  return {
    props: odds.props,
    stats,
    injuries,
    gameStats,
    teamAnalytics,
    games,
    scope: modelScope,
    summary: {
      props_count: odds.props.length,
      stats_count: stats.length,
      injuries_count: injuries.length,
      credits_spent: odds.creditsSpent,
      credits_remaining: odds.creditsRemaining,
      provider_usage: {
        odds: {
          requests: odds.requests,
          records: odds.props.length,
          credits_spent: odds.creditsSpent,
          credits_remaining: odds.creditsRemaining,
          frozen: input.freezeOdds === true,
        },
        cfbd: {
          requests: cfbdRequests,
          records: stats.length + gameStats.length + teamAnalytics.length + games.length,
          frozen: input.freezeCfbd === true,
        },
        espn: {
          requests: espnRequests,
          records: injuries.length,
          frozen: input.freezeEspn === true,
        },
      },
      warnings,
    } satisfies NcaafSyncSummary,
  };
}

async function persistNcaafDatasets(
  data: Awaited<ReturnType<typeof collectNcaafDatasets>>
) {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  await ensureAppPropsTable();
  const props = [...new Map(
    data.props.map((prop) => [prop.record_id, prop])
  ).values()];
  const stats = [...new Map(
    data.stats.map((stat) => [
      `${stat.player_key}:${stat.season}:${stat.category}:${stat.stat_type}`,
      stat,
    ])
  ).values()];
  const injuries = [...new Map(
    data.injuries.map((injury) => [
      `${injury.team}:${injury.player_key}`,
      injury,
    ])
  ).values()];
  const gameStats = [...new Map(
    data.gameStats.map((stat) => [
      `${stat.game_id}:${stat.player_key}:${stat.category}:${stat.stat_type}`,
      stat,
    ])
  ).values()];
  const teamAnalytics = [...new Map(
    data.teamAnalytics.map((stat) => [
      `${stat.team}:${stat.season}:${stat.category}:${stat.stat_type}`,
      stat,
    ])
  ).values()];
  const games = [...new Map(
    data.games.map((game) => [game.game_id, game])
  ).values()];
  if (data.scope) {
    const playerKeys = data.scope.playerKeys;
    const teams = data.scope.teams;
    if (playerKeys.length > 0) {
      await sql`
        DELETE FROM ncaaf_player_game_stats
      `;
      await sql`
        DELETE FROM ncaaf_player_stats
        WHERE NOT (player_key = ANY(${playerKeys}))
      `;
    }
    if (teams.length > 0) {
      await sql`
        DELETE FROM ncaaf_team_analytics
      `;
      await sql`
        DELETE FROM ncaaf_games
      `;
    }
  }

  if (props.length > 0) {
    await sql`
      INSERT INTO ncaaf_player_props (
        record_id, game_id, matchup, commence_time, bookmaker,
        player_name, player_key, market, selection, line, odds
      )
      SELECT
        item.record_id, item.game_id, item.matchup, item.commence_time::timestamptz,
        item.bookmaker, item.player_name, item.player_key, item.market,
        item.selection, item.line::numeric, item.odds::integer
      FROM jsonb_to_recordset(${JSON.stringify(props)}::jsonb) AS item(
        record_id text, game_id text, matchup text, commence_time text,
        bookmaker text, player_name text, player_key text, market text,
        selection text, line numeric, odds integer
      )
      ON CONFLICT (record_id) DO UPDATE SET
        fetched_at = CURRENT_TIMESTAMP,
        matchup = EXCLUDED.matchup,
        commence_time = EXCLUDED.commence_time,
        bookmaker = EXCLUDED.bookmaker,
        player_name = EXCLUDED.player_name,
        player_key = EXCLUDED.player_key,
        market = EXCLUDED.market,
        selection = EXCLUDED.selection,
        line = EXCLUDED.line,
        odds = EXCLUDED.odds
    `;
  }

  if (stats.length > 0) {
    await sql`
      INSERT INTO ncaaf_player_stats (
        player_id, player_name, player_key, team, conference,
        category, stat_type, stat_value, season
      )
      SELECT
        item.player_id, item.player_name, item.player_key, item.team,
        item.conference, item.category, item.stat_type,
        item.stat_value::numeric, item.season::integer
      FROM jsonb_to_recordset(${JSON.stringify(stats)}::jsonb) AS item(
        player_id text, player_name text, player_key text, team text,
        conference text, category text, stat_type text, stat_value numeric,
        season integer
      )
      ON CONFLICT (player_key, season, category, stat_type) DO UPDATE SET
        player_id = EXCLUDED.player_id,
        player_name = EXCLUDED.player_name,
        team = EXCLUDED.team,
        conference = EXCLUDED.conference,
        stat_value = EXCLUDED.stat_value
    `;
  }

  if (injuries.length > 0) {
    await sql`
      INSERT INTO ncaaf_injuries (
        team, player_name, player_key, position, status, comment, updated_date
      )
      SELECT
        item.team, item.player_name, item.player_key, item.position,
        item.status, item.comment, item.updated_date::timestamptz
      FROM jsonb_to_recordset(${JSON.stringify(injuries)}::jsonb) AS item(
        team text, player_name text, player_key text, position text,
        status text, comment text, updated_date text
      )
      ON CONFLICT (team, player_key) DO UPDATE SET
        player_name = EXCLUDED.player_name,
        position = EXCLUDED.position,
        status = EXCLUDED.status,
        comment = EXCLUDED.comment,
        updated_date = EXCLUDED.updated_date
    `;
  }
  if (gameStats.length > 0) {
    for (let offset = 0; offset < gameStats.length; offset += 2500) {
      const batch = gameStats.slice(offset, offset + 2500);
      await sql`
        INSERT INTO ncaaf_player_game_stats (
          game_id, game_date, week, player_name, player_key, team,
          category, stat_type, stat_value, season
        )
        SELECT
          item.game_id, item.game_date::date, item.week::integer,
          item.player_name, item.player_key, item.team, item.category,
          item.stat_type, item.stat_value::numeric, item.season::integer
        FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS item(
          game_id text, game_date text, week integer, player_name text,
          player_key text, team text, category text, stat_type text,
          stat_value numeric, season integer
        )
        ON CONFLICT (game_id, player_key, category, stat_type) DO UPDATE SET
          game_date = EXCLUDED.game_date,
          week = EXCLUDED.week,
          player_name = EXCLUDED.player_name,
          team = EXCLUDED.team,
          stat_value = EXCLUDED.stat_value,
          season = EXCLUDED.season
      `;
    }
  }
  if (teamAnalytics.length > 0) {
    await sql`
      INSERT INTO ncaaf_team_analytics (
        team, season, category, stat_type, stat_value
      )
      SELECT item.team, item.season::integer, item.category, item.stat_type, item.stat_value::numeric
      FROM jsonb_to_recordset(${JSON.stringify(teamAnalytics)}::jsonb) AS item(
        team text, season integer, category text, stat_type text, stat_value numeric
      )
      ON CONFLICT (team, season, category, stat_type) DO UPDATE SET
        stat_value = EXCLUDED.stat_value
    `;
  }
  if (games.length > 0) {
    await sql`
      INSERT INTO ncaaf_games (
        game_id, season, week, start_date, home_team, away_team,
        venue, indoor, neutral_site, conference_game
      )
      SELECT
        item.game_id, item.season::integer, item.week::integer,
        item.start_date::timestamptz, item.home_team, item.away_team,
        item.venue, item.indoor::boolean, item.neutral_site::boolean,
        item.conference_game::boolean
      FROM jsonb_to_recordset(${JSON.stringify(games)}::jsonb) AS item(
        game_id text, season integer, week integer, start_date text,
        home_team text, away_team text, venue text, indoor boolean,
        neutral_site boolean, conference_game boolean
      )
      ON CONFLICT (game_id) DO UPDATE SET
        week = EXCLUDED.week,
        start_date = EXCLUDED.start_date,
        home_team = EXCLUDED.home_team,
        away_team = EXCLUDED.away_team,
        venue = EXCLUDED.venue,
        indoor = EXCLUDED.indoor,
        neutral_site = EXCLUDED.neutral_site,
        conference_game = EXCLUDED.conference_game
    `;
  }
  await sql`
    INSERT INTO app_ncaaf_syncs (
      props_count, stats_count, injuries_count, credits_spent,
      credits_remaining, warnings
    )
    VALUES (
      ${data.summary.props_count}, ${data.summary.stats_count},
      ${data.summary.injuries_count}, ${data.summary.credits_spent},
      ${data.summary.credits_remaining}, ${JSON.stringify(data.summary.warnings)}::jsonb
    )
  `;
}

export async function syncNcaafData(
  input: {
    teamFilter?: string;
    season?: number;
    slateDate?: string;
    timeSlot?: string;
    recentWindow?: 3 | 5 | 10;
    freezeOdds?: boolean;
    freezeCfbd?: boolean;
    freezeEspn?: boolean;
    timeSlots?: SpecificTimeSlot[];
  } = {},
  dependencies: SyncDependencies = {}
): Promise<NcaafSyncSummary> {
  let modelScope: NcaafModelScope | undefined;
  if (sql && !input.freezeCfbd) {
    const slateDate = input.slateDate ?? getDateInTimeZone(new Date());
    const selectedSlots = input.timeSlots?.filter(Boolean)
      ?? (input.timeSlot && input.timeSlot !== 'ALL'
        ? [input.timeSlot as SpecificTimeSlot]
        : []);
    const includesEarly = selectedSlots.length === 0 || selectedSlots.includes('EARLY');
    const includesAfternoon = selectedSlots.length === 0 || selectedSlots.includes('AFTERNOON');
    const includesLate = selectedSlots.length === 0 || selectedSlots.includes('LATE');
    const scopeRows = await sql`
      SELECT DISTINCT
        stat.team,
        stat.player_key
      FROM app_props prop
      JOIN ncaaf_player_stats stat
        ON stat.player_key = regexp_replace(
          regexp_replace(lower(prop.player), '\s+(jr|sr|ii|iii|iv)\.?$', ''),
          '[^a-z0-9]',
          '',
          'g'
        )
      WHERE prop.league = 'NCAA'
        AND prop."gameTime" IS NOT NULL
        AND (prop."gameTime" AT TIME ZONE 'America/New_York')::date = ${slateDate}::date
        AND (
          ${selectedSlots.length === 0}::boolean
          OR (
            EXTRACT(HOUR FROM prop."gameTime" AT TIME ZONE 'America/New_York') < 14
            AND ${includesEarly}::boolean
          )
          OR (
            EXTRACT(HOUR FROM prop."gameTime" AT TIME ZONE 'America/New_York') >= 14
            AND EXTRACT(HOUR FROM prop."gameTime" AT TIME ZONE 'America/New_York') < 19
            AND ${includesAfternoon}::boolean
          )
          OR (
            EXTRACT(HOUR FROM prop."gameTime" AT TIME ZONE 'America/New_York') >= 19
            AND ${includesLate}::boolean
          )
        )
        AND stat.team IS NOT NULL
    `;
    const scopeTeams = [...new Set(scopeRows
      .filter((row) =>
        !input.teamFilter
        || parseTeamFilter(input.teamFilter).some((filter) =>
          normalize_player_key(String(row.team)).includes(filter)
        )
      )
      .map((row) => String(row.team)))];
    modelScope = {
      teams: scopeTeams,
      playerKeys: [...new Set(scopeRows
        .filter((row) => scopeTeams.includes(String(row.team)))
        .map((row) => String(row.player_key)))],
      slateDate,
      recentWindow: input.recentWindow ?? 5,
    };
  }
  const data = await collectNcaafDatasets(
    { ...input, modelScope },
    dependencies.fetchImpl
  );
  if (dependencies.persist !== false) {
    await (dependencies.persist ?? persistNcaafDatasets)(data);
  }
  return data.summary;
}

export async function getEnrichedNcaafProps(): Promise<EnrichedNcaafProp[]> {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  await ensureAppPropsTable();
  const rows = await sql`
    SELECT *
    FROM ncaaf_enriched_props
    ORDER BY commence_time DESC, player_name, market, selection
    LIMIT 2000
  `;
  return rows as EnrichedNcaafProp[];
}
