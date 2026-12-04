import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';

const ODDS_EVENTS_URL =
  'https://api.the-odds-api.com/v4/sports/americanfootball_ncaaf/events';
const ODDS_MARKETS = [
  'player_pass_yds',
  'player_pass_tds',
  'player_rush_yds',
  'player_receptions',
  'player_reception_yds',
  'player_anytime_td',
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
  summary: NcaafSyncSummary;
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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const response = await fetchImpl(url, { ...init, signal: controller.signal })
    .finally(() => clearTimeout(timeout));
  if (!response.ok) {
    const message = (await response.text()).slice(0, 500);
    throw new Error(`${response.status} ${response.statusText}: ${message}`);
  }
  return { response, data: await response.json() };
}

async function collectOddsProps(
  fetchImpl: typeof fetch,
  apiKey: string,
  teamFilter: string | undefined,
  warnings: string[]
): Promise<{
  props: NcaafProp[];
  creditsSpent: number;
  creditsRemaining: number | null;
  requests: number;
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

  const events = (data as OddsEvent[]).filter((event) =>
    matchesTeamFilter(event, filters)
  );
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
  return { props, creditsSpent, creditsRemaining, requests };
}

async function collectCfbdStats(
  fetchImpl: typeof fetch,
  apiKey: string | undefined,
  season: number,
  warnings: string[]
): Promise<NcaafPlayerStat[]> {
  if (!apiKey) {
    warnings.push('CFBD_API_KEY is not configured; season stats were not refreshed.');
    return [];
  }

  try {
    const [seasonResult, usageResult] = await Promise.all([
      fetchJson(
        fetchImpl,
        `${CFBD_BASE_URL}/stats/player/season?year=${season}&seasonType=regular`,
        { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } },
        60_000
      ),
      fetchJson(
        fetchImpl,
        `${CFBD_BASE_URL}/player/usage?year=${season}&excludeGarbageTime=false`,
        { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } },
        60_000
      ).catch((error) => {
        warnings.push(`CFBD usage metrics unavailable: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }),
    ]);
    const rows: NcaafPlayerStat[] = [];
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
    if (usageResult) {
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

export async function collectNcaafDatasets(
  input: {
    teamFilter?: string;
    season?: number;
    freezeOdds?: boolean;
    freezeCfbd?: boolean;
    freezeEspn?: boolean;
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
  };
  if (input.freezeOdds) {
    odds = { props: [], creditsSpent: 0, creditsRemaining: null, requests: 0 };
    warnings.push('Odds API pull is frozen; existing prop rows were retained.');
  } else if (oddsKey) {
    try {
      odds = await collectOddsProps(fetchImpl, oddsKey, input.teamFilter, warnings);
    } catch (error) {
      warnings.push(`Odds events unavailable: ${error instanceof Error ? error.message : String(error)}`);
      odds = { props: [], creditsSpent: 0, creditsRemaining: null, requests: 1 };
    }
  } else {
    warnings.push('ODDS_API_KEY is not configured; prop lines were not refreshed.');
    odds = { props: [], creditsSpent: 0, creditsRemaining: null, requests: 0 };
  }

  let stats: NcaafPlayerStat[] = [];
  let cfbdRequests = 0;
  if (input.freezeCfbd) {
    warnings.push('CFBD pull is frozen; existing season stats were retained.');
  } else if (cfbdKey) {
    cfbdRequests = 2;
    stats = await collectCfbdStats(fetchImpl, cfbdKey, season, warnings);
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
          records: stats.length,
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
    freezeOdds?: boolean;
    freezeCfbd?: boolean;
    freezeEspn?: boolean;
  } = {},
  dependencies: SyncDependencies = {}
): Promise<NcaafSyncSummary> {
  const data = await collectNcaafDatasets(input, dependencies.fetchImpl);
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
