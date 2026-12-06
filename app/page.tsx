"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Trophy, Sliders, PlusCircle, BarChart3, CheckCircle2, Calendar, Clock, CircleHelp,
  Moon, Sun
} from 'lucide-react';
import {
  getDateInTimeZone,
  getTodayDateString,
  getTimeSlotFromDate,
  toggleTimeSlotSelection,
} from '@/lib/slates';
import type { SpecificTimeSlot, TimeSlot } from '@/lib/slates';
import { gradePropResult } from '@/lib/prop-results';
import {
  NFL_MODEL_3_2_VERSION,
} from '@/lib/models/nfl-props-v3.2';
import { resolveNflDataWindow, resolveNflSeason } from '@/lib/nfl/data-window';
import {
  NCAA_MODEL_3_2_VERSION,
  NCAA_MODEL_3_2_WEIGHTS,
  calculateNcaaPropEdge,
} from '@/lib/ncaa-model';
import { parseImportedProps } from '@/lib/slate-import';
import { consolidatePreferredProps } from '@/lib/prop-selection';
import { getNflStadium, NFL_STADIUMS } from '@/lib/constants/nfl-stadiums';

interface PropRecord {
  id: number;
  external_id?: string;
  player: string;
  team: string;
  league: string;
  position?: string;
  propType: string;
  sportsbookLine: number;
  sportsbook: string;
  odds?: string;
  direction?: 'over' | 'under';
  source?: string;
  bookmakers_count?: number;
  consensus_line?: number;
  roster_verified?: boolean;
  workloadScore?: number;
  recentProdScore?: number;
  matchupScore?: number;
  marketScore?: number;
  gameTime?: string;
  model_payload?: {
    homeTeam?: string | null;
    awayTeam?: string | null;
  } | null;
  injuryStatus?: string;
  injuryComment?: string;
  seasonStats?: Array<{
    category: string;
    stat_type: string;
    stat_value: number;
    percentile?: number;
    season: number;
  }>;
  gameContext?: {
    opponent: string;
    team: string;
    homeTeam?: string;
    awayTeam?: string;
    isHome?: boolean;
    venue: string | null;
    indoor: boolean | null;
    neutralSite: boolean | null;
    conferenceGame: boolean | null;
    restDays: number | null;
  } | null;
  opponentAnalytics?: Array<{
    stat_type: string;
    stat_value: number;
    percentile: number;
  }> | null;
  teamAnalytics?: Array<{
    stat_type: string;
    stat_value: number;
    percentile: number;
  }> | null;
  weatherStatus?: string;
  matchupStatus?: string;
  roleStatus?: string;
  actualStatValue?: number | null;
  actualStatCategory?: string | null;
  actualStatType?: string | null;
  gsis_id?: string | null;
  pfr_id?: string | null;
  nflModel32?: {
    version: string;
    season: number;
    generatedAt: string;
    dataSources?: {
      sourcesAttempted: number;
      sourcesLoaded: string[];
      sourcesMissing: string[];
      seasonUsed: number;
      syncedAt: string;
      sourceDetails?: Array<{
        id: string;
        label: string;
        status: 'active' | 'feed_loaded_no_player_match' | 'not_applicable' | 'unavailable' | 'pending_detail';
        rowsLoaded: number;
        playerMatched: boolean;
        reason: string;
      }>;
    };
    identity?: {
      team: string | null;
      position: string | null;
    } | null;
    gameContext?: {
      opponent: string | null;
      isHome: boolean;
      homeTeam: string | null;
      awayTeam: string | null;
    } | null;
    gsisId: string | null;
    pfrId: string | null;
    rolling: {
      baseline: number;
      targetsPerGame: number | null;
      carriesPerGame: number | null;
      snapShare: number | null;
      airYardsPerGame: number | null;
      epaPerPlay: number | null;
      cpoe: number | null;
      nextGenRouteEfficiency: number | null;
      sampleSize: number;
    };
    weather: {
      windMph: number | null;
      gustsMph: number | null;
      tempF: number | null;
      precipMm: number | null;
      weatherMultiplier: number;
      isDome: boolean;
      stadium: string;
    };
    injury?: {
      status: string;
      note: string | null;
      source?: 'nflverse' | 'ESPN';
    } | null;
    injuryVacuum?: {
      boostPct: number;
      affectedTeammates: Array<{ playerName: string; status: string }>;
    };
    defense: {
      dropbackEpaAllowed: number | null;
      rushEpaAllowed: number | null;
      sampleSize: number;
      opponent: string | null;
      manCoverageRate?: number | null;
      zoneCoverageRate?: number | null;
      pressureRate?: number | null;
    };
    projection: {
      projectedValue: number;
      stdDev: number;
      winProbability: number;
      edgePct: number;
      confidenceTier: string;
      confidenceScore: number;
      expectedValue: number;
      drivers?: string[];
      weatherMultiplier: number;
      components: Array<{
        key: string;
        value: number | null;
        weight: number;
        contribution: number;
      }>;
      dataCompletenessScore?: number;
      signalAlignmentScore?: number;
    };
  } | null;
}

interface FeedCredits {
  league?: string;
  slate_date?: string;
  props_count?: number;
  credits_spent: number;
  credits_used: number | null;
  credits_remaining: number | null;
  last_request_credits: number;
  refreshed_at?: string;
  last_sync_times?: Partial<Record<SyncAction, string>> & {
    nfl32_sources_loaded?: number;
    nfl32_sources_rows?: Record<string, number>;
    ncaaf_sources_loaded?: number;
  };
}

interface OddsModeResponse {
  mode: 'cached' | 'live';
  retainedRows?: {
    total: number;
    nfl: number;
    ncaaf: number;
    nflModel32: number;
  };
  marketCoverage?: Record<string, number>;
  error?: string;
}

interface NcaafSyncSummary {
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

interface ProviderUsage {
  requests: number;
  records: number;
  credits_spent?: number;
  credits_remaining?: number | null;
  frozen: boolean;
}

interface DataDictionaryEntry {
  column_name: string;
  source_system: string;
  upstream_endpoint_or_method: string;
  section_category: string;
  description: string;
  units: string;
}

interface ModelingSummary {
  mode: 'quick' | 'full';
  teams: number;
  environments: number;
  players: number;
  odds_requests: number;
  warnings: string[];
}

interface Nfl32SyncSummary {
  slate_date: string;
  active_season: number;
  window?: {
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
  coverage_notes?: string[];
}

type SyncAction =
  | 'slate'
  | 'ncaaf'
  | 'nfl32'
  | 'quick'
  | 'full'
  | 'csv'
  | 'modelingCsv'
  | 'dictionary'
  | 'legend';

const formatLastSync = (iso: string | undefined) => {
  if (!iso) return 'Not synced';
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime())
    ? 'Not synced'
    : parsed.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
};

const SyncTimeBadge = ({ value }: { value: string | undefined }) => (
  <span className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-slate-700 bg-slate-950/95 px-2 py-0.5 text-[8px] font-medium normal-case tracking-normal text-slate-500 shadow-sm">
    Last: {formatLastSync(value)}
  </span>
);

interface LookbackPrediction {
  externalId: string;
  player: string;
  modelScore: number;
  tier: string;
  snapshotKind: 'pre-game' | 'reconstructed';
  actualValue: number | null;
  resultStatus: 'hit' | 'miss' | 'push' | 'pending';
  netUnits: number | null;
}

interface LookbackSummary {
  total: number;
  settled: number;
  hits: number;
  misses: number;
  pushes: number;
  pending: number;
  hitRate: number | null;
  netUnits: number | null;
  roi: number | null;
  averageModelScore: number | null;
  preGameCount: number;
  reconstructedCount: number;
  tiers: Array<{
    tier: string;
    total: number;
    settled: number;
    hits: number;
    misses: number;
    hitRate: number | null;
  }>;
}

const getConfidenceTier = (score: number) => {
  if (score >= 70) return { label: 'Elite', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-emerald-500/10' };
  if (score >= 65) return { label: 'High Confidence', color: 'bg-teal-500/20 text-teal-300 border-teal-500/40' };
  if (score >= 60) return { label: 'Strong', color: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
  if (score >= 55) return { label: 'Watchlist', color: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  return { label: 'Pass', color: 'bg-slate-700/40 text-slate-400 border-slate-600/40' };
};

const formatSelectedSlateDate = (date: string) => {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
};

const NFL_SOURCE_LABELS: Record<string, string> = {
  nflverse_stats_player: 'Weekly player stats',
  nflverse_snap_counts: 'Snap counts',
  nflverse_ngs: 'Next-Gen Stats',
  nflverse_team_stats: 'Team defense / pace',
  nflverse_schedules: 'Schedules / venue',
  nflverse_identity_bridge: 'Player ID bridge',
  nflverse_injuries_espn: 'Injuries (nflverse + ESPN)',
  open_meteo: 'Open-Meteo kickoff weather',
  odds_api_espn_scoreboard: 'Odds API + ESPN scoreboard',
};

const NFL_SOURCE_ABBREVIATIONS: Record<string, string> = {
  nflverse_stats_player: 'NV-P',
  nflverse_snap_counts: 'SNAP',
  nflverse_ngs: 'NGS',
  nflverse_team_stats: 'NV-T',
  nflverse_schedules: 'SCH',
  nflverse_identity_bridge: 'ID',
  nflverse_injuries_espn: 'INJ',
  open_meteo: 'WX',
  odds_api_espn_scoreboard: 'ODDS/ESPN',
};

const SOURCE_ABBREVIATION_DETAILS: Record<string, {
  sport: 'NFL' | 'NCAA' | 'BOTH';
  name: string;
  detail: string;
}> = {
  'NV-P': {
    sport: 'NFL',
    name: 'nflverse weekly player stats',
    detail: 'Rolling passing, rushing, receiving, target, air-yard, and EPA samples contributed to the projection.',
  },
  SNAP: {
    sport: 'NFL',
    name: 'nflverse snap counts',
    detail: 'Player snap share contributed to projected workload and evidence reliability.',
  },
  NGS: {
    sport: 'NFL',
    name: 'nflverse Next-Gen Stats',
    detail: 'Passing CPOE/time-to-throw, receiver separation, or rushing yards over expected contributed.',
  },
  'NV-T': {
    sport: 'NFL',
    name: 'nflverse team stats',
    detail: 'Opponent defensive dropback/rush EPA, pressure, and team pace contributed to matchup adjustment.',
  },
  SCH: {
    sport: 'NFL',
    name: 'nflverse schedules and venue context',
    detail: 'Spread, total, implied scoring, rest, roof, and surface context contributed.',
  },
  ID: {
    sport: 'NFL',
    name: 'nflverse player ID bridge',
    detail: 'GSIS/ESPN/PFR identity and depth-chart data resolved the player and starter role.',
  },
  INJ: {
    sport: 'NFL',
    name: 'nflverse injuries + ESPN',
    detail: 'Player availability and teammate injury-vacuum logic contributed to usage expectations.',
  },
  WX: {
    sport: 'BOTH',
    name: 'Open-Meteo kickoff weather',
    detail: 'Kickoff wind, gusts, precipitation, temperature, and venue conditions contributed.',
  },
  'ODDS/ESPN': {
    sport: 'NFL',
    name: 'The Odds API + ESPN scoreboard/roster',
    detail: 'Live prop price, vig-free market probability, kickoff, teams, roster, and venue game context contributed.',
  },
  ODDS: {
    sport: 'NCAA',
    name: 'The Odds API',
    detail: 'Captured line, direction, price, bookmaker count, consensus, kickoff, and matchup contributed.',
  },
  ESPN: {
    sport: 'NCAA',
    name: 'ESPN Public API',
    detail: 'Roster identity, position/team verification, or injury availability contributed.',
  },
  CFBD: {
    sport: 'NCAA',
    name: 'CollegeFootballData',
    detail: 'Season usage, recent results, team analytics, opponent defense, venue, rest, or line context contributed.',
  },
  SDV: {
    sport: 'NCAA',
    name: 'SportsDataverse',
    detail: 'EPA, WPA, QBR, usage, or advanced player-efficiency features contributed.',
  },
  CALC: {
    sport: 'NCAA',
    name: 'Engineered Model 3.2 calculations',
    detail: 'Rolling form, edge, historical hit rate, implied totals, reliability, and model-score weighting contributed.',
  },
};

const getActiveSourceAbbreviations = (prop: DisplayPropRecord & {
  modelScore?: number;
  componentDetails?: unknown[];
}) => {
  if (prop.league === 'NFL') {
    return (prop.nflModel32?.dataSources?.sourcesLoaded ?? [])
      .map((source) => NFL_SOURCE_ABBREVIATIONS[source] ?? source);
  }
  const sources: string[] = [];
  if (prop.source === 'odds_api' || prop.odds != null) sources.push('ODDS');
  if (prop.roster_verified || prop.injuryStatus || prop.injuryComment) sources.push('ESPN');
  if (
    prop.seasonStats?.length
    || prop.opponentAnalytics?.length
    || prop.teamAnalytics?.length
    || prop.gameContext
  ) sources.push('CFBD');
  if ((prop.seasonStats ?? []).some((stat) =>
    stat.category.startsWith('advanced_')
    || ['EPA', 'WPA', 'QBR'].includes(stat.stat_type.toUpperCase())
  )) sources.push('SDV');
  if (prop.weatherStatus) sources.push('WX');
  if (prop.modelScore != null || prop.componentDetails?.length) sources.push('CALC');
  return sources;
};

const getNflSourceDetails = (
  dataSources: NonNullable<PropRecord['nflModel32']>['dataSources'],
) => {
  if (dataSources?.sourceDetails?.length) return dataSources.sourceDetails;
  const loaded = new Set(dataSources?.sourcesLoaded ?? []);
  const missing = new Set(dataSources?.sourcesMissing ?? []);
  return Object.keys(NFL_SOURCE_LABELS).map((id) => ({
    id,
    label: NFL_SOURCE_LABELS[id],
    status: loaded.has(id) ? 'active' as const : 'pending_detail' as const,
    rowsLoaded: 0,
    playerMatched: loaded.has(id),
    reason: missing.has(id)
      ? 'Previous sync did not retain feed-level health for this slot. Refresh NFL 3.2 to distinguish a healthy no-match from an unavailable feed.'
      : loaded.has(id)
        ? 'Feed row used by the previous NFL 3.2 sync.'
        : 'No per-source detail was retained by the previous NFL 3.2 sync.',
  }));
};

type DisplayPropRecord = Omit<PropRecord, 'direction'> & {
  direction?: 'over' | 'under' | null;
  missingGates?: string[];
};

const NFL_TEAM_ABBREVIATIONS: Record<string, string> = {
  ARI: 'ARI', ATL: 'ATL', BAL: 'BAL', BUF: 'BUF', CAR: 'CAR', CHI: 'CHI',
  CIN: 'CIN', CLE: 'CLE', DAL: 'DAL', DEN: 'DEN', DET: 'DET', GB: 'GB',
  HOU: 'HOU', IND: 'IND', JAX: 'JAX', KC: 'KC', LV: 'LV', LAC: 'LAC',
  LAR: 'LAR', MIA: 'MIA', MIN: 'MIN', NE: 'NE', NO: 'NO', NYG: 'NYG',
  NYJ: 'NYJ', PHI: 'PHI', PIT: 'PIT', SF: 'SF', SEA: 'SEA', TB: 'TB',
  TEN: 'TEN', WAS: 'WAS',
};

const shortTeamName = (team: string | null | undefined) => {
  const normalized = (team ?? '').trim();
  if (!normalized || normalized.includes(' / ')) return '—';
  const upper = normalized.toUpperCase();
  if (NFL_TEAM_ABBREVIATIONS[upper]) return NFL_TEAM_ABBREVIATIONS[upper];
  if (upper.length <= 6 && /^[A-Z0-9&]+$/.test(upper)) return upper;
  const words = normalized
    .replace(/\b(university|state|tech|college)\b/gi, (word) => word.toUpperCase())
    .split(/\s+/)
    .filter((word) => !/^(flames|falcons|bulldogs|tigers|owls|bears|wildcats|eagles|cougars|gamecocks|trojans|knights|road runners|cardinals|panthers|huskies|boilermakers|rams|wolves|horned frogs)$/i.test(word));
  if (words.length === 1) return words[0].slice(0, 5).toUpperCase();
  return words.map((word) => word[0]).join('').slice(0, 5).toUpperCase();
};

const getNflTeamCode = (team: string | null | undefined) => {
  if (!team) return null;
  const stadium = getNflStadium(team);
  return stadium
    ? Object.entries(NFL_STADIUMS).find(([, entry]) => entry.team === stadium.team)?.[0] ?? null
    : null;
};

const getNflMatchupIdentity = (prop: DisplayPropRecord) => {
  const homeTeam = prop.nflModel32?.gameContext?.homeTeam
    ?? prop.model_payload?.homeTeam
    ?? null;
  const awayTeam = prop.nflModel32?.gameContext?.awayTeam
    ?? prop.model_payload?.awayTeam
    ?? null;
  const homeCode = getNflTeamCode(homeTeam);
  const awayCode = getNflTeamCode(awayTeam);
  const identityCode = getNflTeamCode(prop.nflModel32?.identity?.team);
  const propCode = getNflTeamCode(prop.team);
  const matchupIsKnown = homeCode !== null || awayCode !== null;
  const matchedTeamCode = [identityCode, propCode].find((code) =>
    code !== null && (code === homeCode || code === awayCode)
  ) ?? null;
  const teamCode = matchedTeamCode
    ?? (matchupIsKnown ? '—' : identityCode ?? propCode ?? shortTeamName(prop.team));
  return {
    homeTeam,
    awayTeam,
    homeCode,
    awayCode,
    teamCode,
    isHome: matchedTeamCode === homeCode && matchedTeamCode !== awayCode
      ? true
      : matchedTeamCode === awayCode && matchedTeamCode !== homeCode
        ? false
        : null,
  };
};

const getPlayerIdentity = (prop: DisplayPropRecord) => {
  const marketPosition = prop.propType.includes('Pass')
    ? 'QB'
    : prop.propType.includes('Rush')
      ? 'RB'
      : prop.propType.includes('Receiv') || prop.propType === 'Receptions'
        ? 'WR'
        : 'ATH';
  const position = (
    prop.nflModel32?.identity?.position
    ?? prop.position
    ?? marketPosition
  ).toUpperCase();
  const nflIdentity = prop.league === 'NFL' ? getNflMatchupIdentity(prop) : null;
  const rawTeam = prop.league === 'NFL'
    ? nflIdentity?.teamCode
    : prop.gameContext?.team
      && prop.team.includes(' / ')
      ? prop.gameContext.team
      : prop.team;
  return {
    position,
    team: shortTeamName(rawTeam),
    isHome: nflIdentity?.isHome ?? prop.gameContext?.isHome ?? null,
  };
};

const getMatchupDetails = (prop: DisplayPropRecord) => {
  if (prop.league === 'NFL') {
    const matchup = getNflMatchupIdentity(prop);
    const opponentCode = matchup.isHome === true
      ? matchup.awayCode
      : matchup.isHome === false
        ? matchup.homeCode
        : getNflTeamCode(prop.nflModel32?.gameContext?.opponent);
    const stadium = matchup.homeTeam ? getNflStadium(matchup.homeTeam) : null;
    const modeledStadium = prop.nflModel32?.weather?.stadium;
    return {
      opponent: opponentCode ?? '—',
      venue: [
        modeledStadium && modeledStadium !== 'Unknown'
          ? modeledStadium
          : stadium?.name ?? 'Venue unavailable',
        stadium?.city ?? '',
      ].filter(Boolean).join(' · '),
      location: matchup.isHome == null ? '—' : matchup.isHome ? 'HOME' : 'AWAY',
    };
  }
  const isHome = prop.gameContext?.isHome;
  return {
    opponent: prop.gameContext?.opponent ?? '—',
    venue: prop.gameContext?.venue
      ? `${prop.gameContext.venue}${prop.gameContext.indoor ? ' · Indoor' : ''}`
      : 'Venue unavailable',
    location: isHome == null ? '—' : isHome ? 'HOME' : 'AWAY',
  };
};

const normalizeLegacyNflScore = (
  prop: DisplayPropRecord,
): { score: number; completeness: number; alignment: number } | null => {
  const projection = prop.nflModel32?.projection;
  if (!projection) return null;
  const sampleSize = prop.nflModel32?.rolling.sampleSize ?? 0;
  const loaded = new Set(prop.nflModel32?.dataSources?.sourcesLoaded ?? []);
  const isKicking = /Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt/.test(
    prop.nflModel32?.projection ? prop.propType : ''
  );
  const isDefense = /Tackles|Sacks|Defensive Interceptions/.test(prop.propType);
  const applicable = new Set([
    'nflverse_stats_player',
    'nflverse_schedules',
    'nflverse_identity_bridge',
    'nflverse_injuries_espn',
    'odds_api_espn_scoreboard',
  ]);
  if (!isKicking) applicable.add('nflverse_snap_counts');
  if (!isKicking && !isDefense) {
    applicable.add('nflverse_ngs');
    applicable.add('nflverse_team_stats');
  }
  if (!isDefense && !prop.nflModel32?.weather.isDome) {
    applicable.add('open_meteo');
  }
  const applicableCount = applicable.size;
  const applicableLoaded = [...loaded].filter((source) =>
    applicable.has(source)
  ).length;
  const completeness = Math.max(0, Math.min(40,
    (applicableLoaded / Math.max(1, applicableCount)) * 25
    + Math.min(1, sampleSize / 4) * 15
    - (loaded.has('nflverse_injuries_espn') ? 0 : 8)
  ));
  const selectedEdge = Math.max(0, projection.edgePct);
  const probabilityScore = Math.max(0, Math.min(1, (projection.winProbability - 50) / 49)) * 20;
  const edgeScore = Math.min(18, selectedEdge * 0.9);
  const varianceRatio = projection.stdDev / Math.max(1, Math.abs(projection.projectedValue));
  const varianceScore = Math.max(0, Math.min(12, 12 - varianceRatio * 12));
  const alignment = Math.min(60, probabilityScore + edgeScore + varianceScore);
  return {
    score: Math.round(Math.min(92, completeness + alignment)),
    completeness: Math.round(completeness),
    alignment: Math.round(alignment),
  };
};

const getPropEvidenceLabel = (prop: DisplayPropRecord) => {
  if (prop.league === 'NFL') {
    if (!prop.nflModel32) {
      return `${prop.sportsbook} line${prop.bookmakers_count ? `; ${prop.bookmakers_count} books` : ''}; ${prop.roster_verified ? 'ESPN roster verified' : 'ESPN roster unverified'}; NFL 3.2 enrichment not loaded`;
    }
    return [
      `${prop.nflModel32.rolling.sampleSize}-game`,
      `${prop.nflModel32.dataSources?.sourcesLoaded.length ?? 0}/9 active`,
      `${prop.nflModel32.projection.projectedValue} proj`,
      `${prop.nflModel32.projection.edgePct > 0 ? '+' : ''}${prop.nflModel32.projection.edgePct}% edge`,
      `${prop.nflModel32.projection.winProbability}% win`,
    ].join('; ');
  }
  return [
    prop.bookmakers_count
      ? `${prop.bookmakers_count}-book line${prop.consensus_line != null ? `; consensus ${prop.consensus_line}` : ''}`
      : `${prop.sportsbook} line`,
    prop.roster_verified ? 'roster verified' : 'roster unverified',
    prop.injuryStatus ? `injury: ${prop.injuryStatus}` : 'injury feed clear/no report',
    prop.seasonStats?.length ? `${prop.seasonStats.length} CFBD metrics` : null,
    prop.gameContext?.opponent ? `vs ${prop.gameContext.opponent}` : null,
    prop.missingGates?.length
      ? `needs ${prop.missingGates.join(', ')}`
      : 'all required inputs verified',
  ].filter(Boolean).join('; ');
};

export default function Home() {
  const [propsData, setPropsData] = useState<PropRecord[]>([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  
  // Slate Control States
  const [leagueFilter, setLeagueFilter] = useState('NCAA');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());
  const [timeSlotFilters, setTimeSlotFilters] = useState<SpecificTimeSlot[]>([]);
  const [recentWindow, setRecentWindow] = useState<3 | 5 | 10>(5);
  const [lookbackDays, setLookbackDays] = useState(120);
  const [lookAheadDays, setLookAheadDays] = useState(60);
  const [topLimit, setTopLimit] = useState<number>(20);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  
  const [searchQuery, setSearchQuery] = useState('');
  const [showMatchupColumn, setShowMatchupColumn] = useState(true);
  const [showTeamFilters, setShowTeamFilters] = useState(false);
  const [selectedTeamFilters, setSelectedTeamFilters] = useState<string[]>([]);
  const [matchupFilter, setMatchupFilter] = useState('');
  const [sortColumn, setSortColumn] = useState<'model' | 'player' | 'team' | 'opponent' | 'venue'>('model');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [isSuccessToast, setIsSuccessToast] = useState(false);
  const [clipboardText, setClipboardText] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [slateStatus, setSlateStatus] = useState('');
  const [isLoadingSlate, setIsLoadingSlate] = useState(false);
  const [feedCredits, setFeedCredits] = useState<FeedCredits | null>(null);
  const [ncaafTeamFilter, setNcaafTeamFilter] = useState('');
  const [isSyncingNcaaf, setIsSyncingNcaaf] = useState(false);
  const [ncaafSummary, setNcaafSummary] = useState<NcaafSyncSummary | null>(null);
  const [isDevTestMode, setIsDevTestMode] = useState(false);
  const [oddsRefreshMode, setOddsRefreshMode] = useState<'cached' | 'live'>('cached');
  const [retainedRows, setRetainedRows] = useState<OddsModeResponse['retainedRows']>();
  const [retainedMarketCoverage, setRetainedMarketCoverage] = useState<Record<string, number>>({});
  const [isChangingOddsMode, setIsChangingOddsMode] = useState(false);
  const [testModeLoaded, setTestModeLoaded] = useState(false);
  const [dataDictionary, setDataDictionary] = useState<DataDictionaryEntry[]>([]);
  const [showDataLegend, setShowDataLegend] = useState(false);
  const [modelingSummary, setModelingSummary] = useState<ModelingSummary | null>(null);
  const [modelingSyncMode, setModelingSyncMode] = useState<'quick' | 'full' | null>(null);
  const [lookbackSummary, setLookbackSummary] = useState<LookbackSummary | null>(null);
  const [lookbackPredictions, setLookbackPredictions] = useState<LookbackPrediction[]>([]);
  const [lookbackStatus, setLookbackStatus] = useState('');
  const [isLoadingLookback, setIsLoadingLookback] = useState(false);
  const [isLoadingOfficialResults, setIsLoadingOfficialResults] = useState(false);
  const [isSyncingNfl32, setIsSyncingNfl32] = useState(false);
  const [nfl32Summary, setNfl32Summary] = useState<Nfl32SyncSummary | null>(null);
  const [lastSyncTimes, setLastSyncTimes] = useState<Partial<Record<SyncAction, string>>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      return JSON.parse(window.sessionStorage.getItem('cj-omaha-sync-times') ?? '{}');
    } catch {
      return {};
    }
  });

  const markSynced = (action: SyncAction) => {
    setLastSyncTimes((current) => {
      const next = { ...current, [action]: new Date().toISOString() };
      window.sessionStorage.setItem('cj-omaha-sync-times', JSON.stringify(next));
      return next;
    });
  };

  // Form State
  const [formData, setFormData] = useState({
    player: '',
    team: '',
    league: 'NCAA',
    position: 'QB',
    propType: 'Passing Yds',
    sportsbookLine: '',
    sportsbook: 'FanDuel',
    odds: '-110',
    workloadScore: 85,
    recentProdScore: 85,
    matchupScore: 80,
    marketScore: 80,
    gameTime: ''
  });

  const readClipboard = async () => {
    setImportStatus('');

    if (!navigator.clipboard?.readText) {
      setImportStatus('Automatic clipboard reading is unavailable. Paste directly into this box with Ctrl/Cmd+V.');
      return;
    }

    try {
      const text = await navigator.clipboard.readText();
      setClipboardText(text);
      setImportStatus(text ? 'Clipboard loaded. Review it below, then load or import.' : 'The clipboard is empty.');
    } catch (error) {
      console.error('Unable to read clipboard:', error);
      setImportStatus('Automatic clipboard reading is blocked by the browser. Focus this box and press Ctrl/Cmd+V; no permission prompt is required.');
    }
  };
  const loadImportedProp = () => {
    const imported = parseImportedProps(clipboardText);
    if (imported.length === 0) {
      setImportStatus('No valid prop found. Use tab-, pipe-, or comma-separated columns.');
      return;
    }

    const prop = imported[0];
    setFormData({
      player: prop.player,
      team: prop.team,
      league: prop.league === 'NFL' ? 'NFL' : 'NCAA',
      position: prop.position,
      propType: prop.propType,
      sportsbookLine: String(prop.sportsbookLine),
      sportsbook: prop.sportsbook,
      odds: prop.odds,
      workloadScore: prop.workloadScore,
      recentProdScore: prop.recentProdScore,
      matchupScore: prop.matchupScore,
      marketScore: prop.marketScore,
      gameTime: prop.gameTime,
    });
    setImportStatus(`Loaded ${prop.player} into the form${imported.length > 1 ? ` (${imported.length} rows found)` : ''}.`);
  };

  const importAllProps = async () => {
    const imported = parseImportedProps(clipboardText);
    if (imported.length === 0) {
      setImportStatus('No valid prop rows found. Check the column format and line values.');
      return;
    }

    let importedCount = 0;
    for (const prop of imported) {
      try {
        const res = await fetch('/api/props/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(prop),
        });
        if (res.ok) importedCount += 1;
      } catch (error) {
        console.error('Failed to import prop:', prop.player, error);
      }
    }

    await fetchProps();
    setImportStatus(`Imported ${importedCount} of ${imported.length} prop rows.`);
  };

  const fetchProps = async () => {
    try {
      const params = new URLSearchParams({ date: selectedDate });
      if (leagueFilter !== 'ALL') params.set('league', leagueFilter);
      const res = await fetch(`/api/props?${params}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        setPropsData(data);
      }
    } catch (err) {
      console.error('Failed to fetch live props from database:', err);
    }
  };

  const fetchFeedCredits = async () => {
    try {
      const response = await fetch('/api/slate/status');
      if (!response.ok) return;
      const data = await response.json();
      setFeedCredits(data);
      if (data?.last_sync_times) {
        setLastSyncTimes((current) => ({
          ...current,
          ...Object.fromEntries(
            Object.entries(data.last_sync_times).filter(([, value]) =>
              typeof value === 'string' && Number.isFinite(Date.parse(value))
            )
          ),
        }));
      }
    } catch (error) {
      console.error('Failed to fetch feed credit status:', error);
    }
  };

  useEffect(() => {
    try {
      window.localStorage.removeItem('cj-omaha-provider-freezes');
      window.sessionStorage.removeItem('cj-omaha-provider-freezes');
      const stored = window.sessionStorage.getItem('cj-omaha-dev-test-mode');
      if (stored) {
        const parsed = JSON.parse(stored) as {
          enabled?: boolean;
          expiresAt?: number;
        };
        if (!parsed.expiresAt || parsed.expiresAt > Date.now()) {
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setIsDevTestMode(parsed.enabled ?? false);
        } else {
          window.sessionStorage.removeItem('cj-omaha-dev-test-mode');
        }
      }
    } catch (error) {
      console.error('Failed to restore DEV/Test Mode:', error);
    } finally {
      setTestModeLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!testModeLoaded) return;
    window.sessionStorage.setItem('cj-omaha-dev-test-mode', JSON.stringify({
      enabled: isDevTestMode,
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
    }));
  }, [isDevTestMode, testModeLoaded]);

  useEffect(() => {
    try {
      const storedTheme = window.localStorage.getItem('cj-omaha-theme');
      if (storedTheme === 'light' || storedTheme === 'dark') {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setTheme(storedTheme);
      }
    } catch (error) {
      console.error('Failed to restore theme:', error);
    }

    void fetch('/api/ncaaf/data-dictionary')
      .then((response) => response.json())
      .then((data) => {
        if (Array.isArray(data)) setDataDictionary(data);
      })
      .catch((error) => console.error('Failed to load data dictionary:', error));
  }, []);

  useEffect(() => {
    window.localStorage.setItem('cj-omaha-theme', theme);
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    void fetchProps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueFilter, selectedDate]);

  const selectLeague = (league: string) => {
    setLeagueFilter(league);
    setSelectedTeamFilters([]);
    setShowTeamFilters(false);
    setNcaafSummary(null);
    setModelingSummary(null);
    setNfl32Summary(null);
    setSlateStatus('');
    setShowDataLegend(false);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchFeedCredits();
    void fetch('/api/settings/odds-refresh-mode')
      .then((response) => response.json() as Promise<OddsModeResponse>)
      .then((data) => {
        if (data.mode) {
          setOddsRefreshMode(data.mode);
          setRetainedRows(data.retainedRows);
          setRetainedMarketCoverage(data.marketCoverage ?? {});
        }
      })
      .catch((error) => console.error('Failed to load Odds refresh mode:', error));
  }, []);

  const syncNcaafData = async () => {
    if (isDevTestMode) {
      setSlateStatus('DEV / Test Mode is on. Paid data retrieval is disabled to protect credits.');
      return;
    }
    setIsSyncingNcaaf(true);
    try {
      const response = await fetch('/api/ncaaf/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamFilter: ncaafTeamFilter,
          slateDate: selectedDate,
          timeSlots: timeSlotFilters,
          recentWindow,
          freezeOdds: isDevTestMode || oddsRefreshMode === 'cached',
          freezeCfbd: isDevTestMode,
          freezeEspn: false,
        }),
      });
      const data = await response.json() as NcaafSyncSummary & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'NCAAF data sync failed');
      }
      setNcaafSummary(data);
      markSynced('ncaaf');
      await fetchProps();
      await fetchFeedCredits();
    } catch (error) {
      setNcaafSummary({
        props_count: 0,
        stats_count: 0,
        injuries_count: 0,
        credits_spent: 0,
        credits_remaining: feedCredits?.credits_remaining ?? null,
        provider_usage: {
          odds: { requests: 0, records: 0, credits_spent: 0, frozen: isDevTestMode },
          cfbd: { requests: 0, records: 0, frozen: isDevTestMode },
          espn: { requests: 0, records: 0, frozen: false },
        },
        warnings: [error instanceof Error ? error.message : 'NCAAF data sync failed'],
      });
    } finally {
      setIsSyncingNcaaf(false);
    }
  };

  const syncModelingData = async (full: boolean) => {
    if (isDevTestMode) {
      setSlateStatus('DEV / Test Mode is on. Paid data retrieval is disabled to protect credits.');
      return;
    }
    setModelingSyncMode(full ? 'full' : 'quick');
    try {
      if (!full) {
        const providerResponse = await fetch('/api/ncaaf/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            teamFilter: ncaafTeamFilter,
            slateDate: selectedDate,
            timeSlots: timeSlotFilters,
            recentWindow,
            freezeOdds: isDevTestMode || oddsRefreshMode === 'cached',
            freezeCfbd: true,
            freezeEspn: false,
          }),
        });
        const providerData = await providerResponse.json() as NcaafSyncSummary & { error?: string };
        if (!providerResponse.ok) {
          throw new Error(providerData.error || 'Props and injury quick sync failed');
        }
        setNcaafSummary(providerData);
        markSynced('ncaaf');
        await fetchProps();
        await fetchFeedCredits();
      }
      const response = await fetch('/api/ncaaf/modeling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full,
          season: new Date(selectedDate).getFullYear(),
          slateDate: selectedDate,
          teamFilter: ncaafTeamFilter,
        }),
      });
      const data = await response.json() as ModelingSummary & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Modeling sync failed');
      setModelingSummary(data);
      markSynced(full ? 'full' : 'quick');
      await fetchProps();
      await fetchFeedCredits();
    } catch (error) {
      setModelingSummary({
        mode: full ? 'full' : 'quick',
        teams: 0,
        environments: 0,
        players: 0,
        odds_requests: 0,
        warnings: [error instanceof Error ? error.message : 'Modeling sync failed'],
      });
    } finally {
      setModelingSyncMode(null);
    }
  };

  const syncNfl32Data = async () => {
    if (isDevTestMode) {
      setSlateStatus('DEV / Test Mode is on. Paid NFL modeling retrieval is disabled.');
      return;
    }
    setIsSyncingNfl32(true);
    try {
      const response = await fetch('/api/nfl/modeling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          season: resolveNflSeason(selectedDate),
          slateDate: selectedDate,
          teamFilter: ncaafTeamFilter,
          lookbackDays,
          lookAheadDays,
        }),
      });
      const data = await response.json() as Nfl32SyncSummary & { error?: string };
      if (!response.ok) throw new Error(data.error || 'NFL 3.2 modeling sync failed');
      setNfl32Summary(data);
      markSynced('nfl32');
      await fetchProps();
      await fetchFeedCredits();
    } catch (error) {
      await fetchFeedCredits();
      setNfl32Summary({
        slate_date: selectedDate,
        active_season: resolveNflSeason(selectedDate),
        props_considered: 0,
        props_updated: 0,
        players_matched: 0,
        weather_requests: 0,
        dome_games: 0,
        warnings: [error instanceof Error ? error.message : 'NFL 3.2 modeling sync failed'],
      });
    } finally {
      setIsSyncingNfl32(false);
    }
  };

  const loadOfficialResults = async () => {
    if (isDevTestMode) {
      setLookbackStatus('DEV / Test Mode is on. Official CFBD result retrieval is disabled to protect credits.');
      return;
    }
    setIsLoadingOfficialResults(true);
    setLookbackStatus('Loading official finalized player results…');
    try {
      const response = await fetch('/api/ncaaf/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          season: new Date(selectedDate).getFullYear(),
          slateDate: selectedDate,
          teamFilter: ncaafTeamFilter,
        }),
      });
      const data = await response.json() as {
        records?: number;
        teams?: number;
        warnings?: string[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || 'Official result loading failed');
      await fetchProps();
      setLookbackStatus(data.records
        ? `Loaded ${data.records} official stat records across ${data.teams ?? 0} teams.`
        : data.warnings?.[0] || 'No finalized official results were available.');
    } catch (error) {
      setLookbackStatus(error instanceof Error ? error.message : 'Official result loading failed');
    } finally {
      setIsLoadingOfficialResults(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/props/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          sportsbookLine: Number(formData.sportsbookLine),
          workloadScore: Number(formData.workloadScore),
          recentProdScore: Number(formData.recentProdScore),
          matchupScore: Number(formData.matchupScore),
          marketScore: Number(formData.marketScore)
        })
      });

      if (res.ok) {
        setIsSuccessToast(true);
        setTimeout(() => setIsSuccessToast(false), 3000);
        setFormData({
          player: '', team: '', league: 'NCAA', position: 'QB',
          propType: 'Passing Yds', sportsbookLine: '', sportsbook: 'FanDuel',
          odds: '-110', workloadScore: 85, recentProdScore: 85, matchupScore: 80, marketScore: 80, gameTime: ''
        });
        await fetchProps();
      }
    } catch (error) {
      console.error('Error submitting form:', error);
    }
  };

  const evaluatedProps = useMemo(() => {
    const scored = propsData.map((prop) => {
      const nflProjection = prop.league === 'NFL' ? prop.nflModel32?.projection : null;
      const normalizedLegacyScore = prop.league === 'NFL'
        ? normalizeLegacyNflScore(prop)
        : null;
      const nflModelScore = normalizedLegacyScore?.score
        ?? nflProjection?.confidenceScore
        ?? 0;
      const nflCompleteness = normalizedLegacyScore?.completeness
        ?? nflProjection?.dataCompletenessScore
        ?? 0;
      const nflAlignment = normalizedLegacyScore?.alignment
        ?? nflProjection?.signalAlignmentScore
        ?? 0;
      const calc = nflProjection
        ? {
            modelScore: nflModelScore,
            evidenceStatus: 'partial' as const,
            direction: prop.direction ?? null,
            edgePct: nflProjection.edgePct,
            projection: nflProjection.projectedValue,
            missingGates: [],
            componentDetails: [
              {
                key: 'data completeness',
                value: Math.round(
                  (nflCompleteness / 40) * 100
                ),
                weight: 40,
                points: nflCompleteness,
                status: 'evaluated' as const,
              },
              {
                key: 'signal alignment',
                value: Math.round(
                  (nflAlignment / 60) * 100
                ),
                weight: 60,
                points: nflAlignment,
                status: 'evaluated' as const,
              },
            ],
          }
        : prop.league === 'NFL'
          ? {
              modelScore: 0,
              evidenceStatus: 'unverified' as const,
              direction: prop.direction ?? null,
              edgePct: 0,
              projection: null,
              missingGates: ['nflverse baseline', 'snap counts', 'Next Gen Stats', 'weather'],
              componentDetails: [],
            }
          : calculateNcaaPropEdge(prop);
      const isMarketOnly = prop.league === 'NFL'
        ? nflProjection == null
        : prop.recentProdScore == null
        && prop.workloadScore == null
        && prop.matchupScore == null
        && !prop.seasonStats?.length
        && !prop.opponentAnalytics?.length;
      return {
        ...prop,
        ...calc,
        direction: prop.direction ?? calc.direction,
        resultStatus: gradePropResult({
          actualValue: prop.actualStatValue == null ? undefined : Number(prop.actualStatValue),
          line: Number(prop.sportsbookLine),
          direction: prop.direction ?? calc.direction,
        }),
        tierInfo: isMarketOnly
          ? { label: 'Market only', color: 'bg-sky-500/10 text-sky-300 border-sky-500/30' }
          : nflProjection
            ? {
                label: normalizedLegacyScore
                  ? getConfidenceTier(calc.modelScore).label
                  : nflProjection.confidenceTier,
                color: getConfidenceTier(calc.modelScore).color,
              }
            : getConfidenceTier(calc.modelScore),
      };
    });
    return consolidatePreferredProps(scored, selectedDate);
  }, [propsData, selectedDate]);

  const availableTeamOptions = useMemo(() => {
    const options = new Map<string, { key: string; code: string; label: string; count: number }>();
    evaluatedProps.forEach((prop) => {
      if (leagueFilter !== 'ALL' && prop.league !== leagueFilter) return;
      if (selectedDate && prop.gameTime && getDateInTimeZone(prop.gameTime) !== selectedDate) return;
      if (timeSlotFilters.length > 0 && prop.gameTime) {
        const slot = getTimeSlotFromDate(new Date(prop.gameTime));
        if (slot === 'ALL' || !timeSlotFilters.includes(slot)) return;
      }
      const identity = getPlayerIdentity(prop);
      const code = identity.team;
      if (code === '—') return;
      const key = `${prop.league}:${code}`;
      const stadium = prop.league === 'NFL' ? getNflStadium(code) : undefined;
      const current = options.get(key);
      options.set(key, {
        key,
        code,
        label: stadium?.team ?? code,
        count: (current?.count ?? 0) + 1,
      });
    });
    return [...options.values()].sort((left, right) => left.code.localeCompare(right.code));
  }, [evaluatedProps, leagueFilter, selectedDate, timeSlotFilters]);

  const rankedProps = useMemo(() => {
    const filtered = evaluatedProps.filter((p) => {
      // 1. Sport Filter Validation
      if (leagueFilter !== 'ALL' && p.league !== leagueFilter) return false;

      // 2. Date Filter Validation
      if (selectedDate && p.gameTime) {
        const propDate = getDateInTimeZone(p.gameTime);
        if (propDate !== selectedDate) return false;
      }

      // 3. Time Slot Filter Validation (Early, Afternoon, Late)
      if (timeSlotFilters.length > 0 && p.gameTime) {
        const slot = getTimeSlotFromDate(new Date(p.gameTime));
        if (slot === 'ALL' || !timeSlotFilters.includes(slot)) return false;
      }

      // 4. Team Filter
      if (selectedTeamFilters.length > 0) {
        const teamKey = `${p.league}:${getPlayerIdentity(p).team}`;
        if (!selectedTeamFilters.includes(teamKey)) return false;
      }

      // 5. Search Query Filter
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return p.player.toLowerCase().includes(q) || p.team.toLowerCase().includes(q);
      }
      if (matchupFilter.trim()) {
        const query = matchupFilter.toLowerCase().trim();
        const matchup = getMatchupDetails(p);
        if (![matchup.opponent, matchup.venue]
          .some((value) => value.toLowerCase().includes(query))) return false;
      }
      return true;
    });
    return filtered.sort((left, right) => {
      const leftMatch = getMatchupDetails(left);
      const rightMatch = getMatchupDetails(right);
      const leftValue = sortColumn === 'model'
        ? Number(left.modelScore) || 0
        : sortColumn === 'player'
          ? left.player
          : sortColumn === 'team'
            ? getPlayerIdentity(left).team
            : sortColumn === 'opponent'
              ? leftMatch.opponent
              : leftMatch.venue;
      const rightValue = sortColumn === 'model'
        ? Number(right.modelScore) || 0
        : sortColumn === 'player'
          ? right.player
          : sortColumn === 'team'
            ? getPlayerIdentity(right).team
            : sortColumn === 'opponent'
              ? rightMatch.opponent
              : rightMatch.venue;
      const result = typeof leftValue === 'number' && typeof rightValue === 'number'
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue));
      return sortDirection === 'asc' ? result : -result;
    });
  }, [
    evaluatedProps, leagueFilter, selectedDate, timeSlotFilters, selectedTeamFilters,
    searchQuery, matchupFilter, sortColumn, sortDirection,
  ]);

  const filteredProps = useMemo(
    () => rankedProps.slice(0, topLimit),
    [rankedProps, topLimit]
  );

  useEffect(() => {
    let cancelled = false;
    const slatePredictions = evaluatedProps
      .filter((prop) =>
        prop.league === 'NCAA'
        && prop.gameTime
        && getDateInTimeZone(prop.gameTime) === selectedDate
        && prop.direction
      )
      .map((prop) => ({
        externalId: prop.external_id ?? `app-prop-${prop.id}`,
        slateDate: selectedDate,
        gameTime: prop.gameTime ?? null,
        player: prop.player,
        team: prop.team,
        league: prop.league,
        propType: prop.propType,
        sportsbookLine: Number(prop.sportsbookLine),
        sportsbook: prop.sportsbook,
        odds: prop.odds ?? null,
        direction: prop.direction,
        modelScore: prop.modelScore,
        edgePct: prop.edgePct,
        projection: prop.projection,
        evidenceStatus: prop.evidenceStatus,
        tier: prop.tierInfo.label,
        componentDetails: prop.componentDetails,
      }));
    const isHistorical = selectedDate < getTodayDateString();
    if (slatePredictions.length === 0 && !isHistorical) return;

    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLookbackSummary(null);
      setLookbackPredictions([]);
      setLookbackStatus('');
      setIsLoadingLookback(true);
      try {
        if (slatePredictions.length > 0) {
          const saveResponse = await fetch('/api/ncaaf/model-lookback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              predictions: slatePredictions,
              allowReconstruction: isHistorical,
            }),
          });
          if (!saveResponse.ok) {
            const saveError = await saveResponse.json().catch(() => ({}));
            throw new Error(saveError.error || 'Unable to save model snapshots');
          }
        }

        if (!isHistorical) return;
        const response = await fetch(`/api/ncaaf/model-lookback?date=${selectedDate}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load historical performance');
        if (cancelled) return;
        setLookbackSummary(data.summary ?? null);
        setLookbackPredictions(Array.isArray(data.predictions) ? data.predictions : []);
      } catch (error) {
        if (!cancelled) {
          setLookbackStatus(error instanceof Error ? error.message : 'Unable to load historical performance');
        }
      } finally {
        if (!cancelled) setIsLoadingLookback(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [evaluatedProps, selectedDate]);

  const lastLoadedSlateDate = feedCredits?.slate_date?.slice(0, 10);
  const selectedSlateHasNoRows = filteredProps.length === 0 && !searchQuery.trim();
  const isHistoricalSlate = Boolean(
    selectedDate
    && selectedDate < getTodayDateString()
    && leagueFilter !== 'NFL'
  );
  const historicalHits = lookbackSummary?.hits ?? 0;
  const historicalMisses = lookbackSummary?.misses ?? 0;
  const historicalHitRate = lookbackSummary?.hitRate ?? null;
  const nflDataWindow = useMemo(
    () => resolveNflDataWindow(selectedDate, lookbackDays, lookAheadDays),
    [selectedDate, lookbackDays, lookAheadDays]
  );

  return (
    <div
      data-theme={theme}
      className="min-h-screen bg-slate-950 text-slate-100 font-sans antialiased flex flex-col"
    >
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3 cursor-pointer" onClick={() => setActiveTab('dashboard')}>
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-cyan-500 p-0.5 shadow-lg shadow-emerald-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <Trophy className="w-5 h-5 text-emerald-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-xl tracking-tight text-white">CJ OMAHA</span>
                {(leagueFilter === 'ALL' ? ['NFL', 'NCAA'] : [leagueFilter]).map((league) => (
                  <span
                    key={league}
                    className={`inline-flex items-center gap-1.5 text-[10px] uppercase font-bold tracking-widest px-2 py-1 rounded-full border ${
                      league === 'NFL'
                        ? 'bg-blue-500/10 text-blue-300 border-blue-500/30'
                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    }`}
                  >
                    <span
                      role="img"
                      aria-label={`${league} official logo`}
                      className="h-4 w-4 bg-contain bg-center bg-no-repeat"
                      style={{
                        backgroundImage: `url("${league === 'NFL'
                          ? 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png'
                          : 'https://upload.wikimedia.org/wikipedia/commons/d/dd/NCAA_logo.svg'}")`,
                      }}
                    />
                    {league === 'NFL'
                      ? NFL_MODEL_3_2_VERSION.replace('NFL ', 'NFL FOOTBALL MODEL ')
                      : NCAA_MODEL_3_2_VERSION.replace('NCAA ', 'NCAA FOOTBALL MODEL ')}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <nav className="flex items-center space-x-1">
            <button title="Open the ranked slate dashboard and its sync controls." onClick={() => setActiveTab('dashboard')} className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'dashboard' ? 'bg-slate-800 text-emerald-400 border border-slate-700' : 'text-slate-400'}`}>
              <BarChart3 className="w-4 h-4" /> <span>Dashboard</span>
            </button>
            <button title="Open model weights, clipboard import, and manual prop entry." onClick={() => setActiveTab('admin')} className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'admin' ? 'bg-slate-800 text-emerald-400 border border-slate-700' : 'text-slate-400'}`}>
              <Sliders className="w-4 h-4" /> <span>Model Admin</span>
            </button>
            <button title="Open the complete guide to controls, data sources, scoring, credits, and freezes." onClick={() => setActiveTab('help')} className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'help' ? 'bg-slate-800 text-emerald-400 border border-slate-700' : 'text-slate-400'}`}>
              <CircleHelp className="w-4 h-4" /> <span>Help</span>
            </button>
            <button
              type="button"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme.`}
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
              className="ml-2 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-white"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Slate Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 p-4 rounded-xl">
              <div className="flex flex-wrap items-center gap-3">
                {/* Sport Selector */}
                <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
                  {['ALL', 'NFL', 'NCAA'].map((l) => (
                    <button
                      key={l}
                      title={l === 'ALL' ? 'Show NFL and NCAA props for the selected date.' : `Show only ${l} props.`}
                      onClick={() => selectLeague(l)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        leagueFilter === l ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>

                {/* Date Picker (Defaults to Today) */}
                <div className="flex items-center space-x-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 text-xs">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  <input
                    type="date"
                    title="Choose the Eastern-time slate date used by the table and sync."
                    value={selectedDate}
                    onChange={(e) => {
                      setSelectedDate(e.target.value);
                      setSelectedTeamFilters([]);
                      setShowTeamFilters(false);
                    }}
                    className="bg-transparent text-slate-200 focus:outline-none"
                  />
                  <span className="text-[10px] font-semibold text-sky-300">
                    {formatSelectedSlateDate(selectedDate)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMatchupColumn((shown) => !shown)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-900"
                >
                  {showMatchupColumn ? 'Hide' : 'Show'} Opponent / Venue
                </button>
                {showMatchupColumn ? (
                  <input
                    type="search"
                    value={matchupFilter}
                    onChange={(event) => setMatchupFilter(event.target.value)}
                    placeholder="Filter opponent, venue, city"
                    className="w-56 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-sky-500"
                    aria-label="Filter opponent and venue"
                  />
                ) : null}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowTeamFilters((shown) => !shown)}
                    aria-expanded={showTeamFilters}
                    aria-controls="team-filter-menu"
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedTeamFilters.length > 0
                        ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    Team Filter
                    {selectedTeamFilters.length > 0 ? ` (${selectedTeamFilters.length})` : ''}
                  </button>
                  {showTeamFilters ? (
                    <div
                      id="team-filter-menu"
                      className="absolute left-0 top-full z-50 mt-2 w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 shadow-2xl"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <strong className="text-xs text-slate-100">Teams in selected slots</strong>
                        {selectedTeamFilters.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setSelectedTeamFilters([])}
                            className="text-[10px] font-semibold text-sky-300 hover:text-sky-200"
                          >
                            Clear
                          </button>
                        ) : null}
                      </div>
                      <div className="max-h-64 space-y-1 overflow-y-auto">
                        {availableTeamOptions.length === 0 ? (
                          <p className="py-2 text-xs text-slate-500">No teams available for these slots.</p>
                        ) : availableTeamOptions.map((option) => (
                          <label
                            key={option.key}
                            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-900"
                          >
                            <input
                              type="checkbox"
                              checked={selectedTeamFilters.includes(option.key)}
                              onChange={() => setSelectedTeamFilters((current) =>
                                current.includes(option.key)
                                  ? current.filter((key) => key !== option.key)
                                  : [...current, option.key]
                              )}
                              className="accent-emerald-500"
                            />
                            <span className="w-10 font-mono font-bold text-sky-300">{option.code}</span>
                            <span className="min-w-0 flex-1 truncate" title={option.label}>{option.label}</span>
                            <span className="text-[10px] text-slate-600">{option.count}</span>
                          </label>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowTeamFilters(false)}
                        className="mt-3 w-full rounded bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-100 hover:bg-slate-700"
                      >
                        Done
                      </button>
                    </div>
                  ) : null}
                </div>

                <div
                  className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                    leagueFilter === 'NCAA'
                      ? 'border-slate-800 bg-slate-900/50 text-slate-600'
                      : 'border-blue-500/20 bg-slate-950'
                  }`}
                  title={`NFL 3.2 data window for ${selectedDate}: ${nflDataWindow.start} through ${nflDataWindow.end} (${lookbackDays} days before, ${lookAheadDays} days after). Saved with every generated NFL 3.2 payload.`}
                >
                  <span className="font-semibold text-slate-400">NFL data window:</span>
                  <label className="flex items-center gap-1">
                    <span className="text-slate-500">Before</span>
                    <input
                      type="number"
                      min={0}
                      max={730}
                      step={1}
                      value={lookbackDays}
                      disabled={leagueFilter === 'NCAA'}
                      onChange={(event) => setLookbackDays(
                        Math.min(730, Math.max(0, Number(event.target.value) || 0))
                      )}
                      className="w-16 rounded bg-slate-900 px-2 py-1 text-center font-bold text-blue-300 focus:outline-none disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
                      aria-label="NFL data lookback days"
                      title={`Include data from ${lookbackDays} days before ${selectedDate}.`}
                    />
                    <span className="text-slate-500">days</span>
                  </label>
                  <label className="flex items-center gap-1">
                    <span className="text-slate-500">After</span>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      step={1}
                      value={lookAheadDays}
                      disabled={leagueFilter === 'NCAA'}
                      onChange={(event) => setLookAheadDays(
                        Math.min(365, Math.max(0, Number(event.target.value) || 0))
                      )}
                      className="w-16 rounded bg-slate-900 px-2 py-1 text-center font-bold text-blue-300 focus:outline-none disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
                      aria-label="NFL data forward days"
                      title={`Include data through ${lookAheadDays} days after ${selectedDate}.`}
                    />
                    <span className="text-slate-500">days</span>
                  </label>
                </div>

                {/* Time Slot Buttons */}
                <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <Clock className="w-3.5 h-3.5 text-slate-400 ml-2 mr-1" />
                  {(['ALL', 'EARLY', 'AFTERNOON', 'LATE'] as TimeSlot[]).map((slot) => {
                    const isSelected = slot === 'ALL'
                      ? timeSlotFilters.length === 0
                      : timeSlotFilters.includes(slot);
                    return (
                      <button
                        key={slot}
                        title={slot === 'ALL'
                          ? 'Include every kickoff time.'
                          : `Filter to the ${slot.toLowerCase()} time window in Eastern time. Hold Ctrl/Cmd to select multiple windows.`}
                        onClick={(event) => {
                          setTimeSlotFilters((current) =>
                            toggleTimeSlotSelection(current, slot, event.ctrlKey || event.metaKey)
                          );
                          setSelectedTeamFilters([]);
                          setShowTeamFilters(false);
                        }}
                        aria-pressed={isSelected}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                          isSelected ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {slot === 'EARLY' ? 'Early (12-2PM)' : slot === 'AFTERNOON' ? 'Afternoon (2-7PM)' : slot === 'LATE' ? 'Late (7PM+)' : 'All Slots'}
                      </button>
                    );
                  })}
                </div>

                {/* Recent-form window is specific to NCAAF 3.2. */}
                {leagueFilter !== 'NFL' && <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
                  <span className="px-2 text-slate-400 font-semibold">Form:</span>
                  {([3, 5, 10] as const).map((window) => (
                    <button
                      key={window}
                      type="button"
                      title={`Use only the last ${window} completed games for player recent-form analytics.`}
                      onClick={() => setRecentWindow(window)}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold ${
                        recentWindow === window
                          ? 'bg-emerald-500 text-slate-950 font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Last {window}
                    </button>
                  ))}
                </div>}

                {/* Top Ranking Limit Selector */}
                <div className="flex items-center space-x-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 text-xs">
                  <span className="text-slate-400 font-semibold">Rank Top:</span>
                  <input
                    type="number"
                    title="Choose how many ranked prop rows to display, from 1 through 999."
                    min={1}
                    max={999}
                    step={1}
                    value={topLimit}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setTopLimit(Number.isFinite(value) ? Math.min(999, Math.max(1, value)) : 1);
                    }}
                    className="w-16 bg-slate-900 text-emerald-400 font-bold focus:outline-none rounded px-2 py-1 text-center"
                    aria-label="Number of ranked props to show"
                  />
                </div>

                {/* Auto-Load Slate Button */}
                <button
                  type="button"
                  title={isDevTestMode
                    ? 'Turn off DEV / Test Mode to enable paid data retrieval.'
                    : 'Protect API credits by blocking all paid Odds and CFBD retrieval buttons.'}
                  aria-pressed={isDevTestMode}
                  onClick={() => {
                    setIsDevTestMode((enabled) => {
                      setSlateStatus(enabled
                        ? 'Live mode enabled. Paid data retrieval buttons are available.'
                        : 'DEV / Test Mode enabled. Paid data retrieval buttons are disabled.');
                      return !enabled;
                    });
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                    isDevTestMode
                      ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                      : 'bg-slate-900 text-emerald-300 border-emerald-500/40 hover:bg-slate-800'
                  }`}
                >
                  {isDevTestMode ? '🧪 DEV / Test Mode: ON' : 'DEV / Test Mode: OFF'}
                </button>
                <button
                  type="button"
                  disabled={isChangingOddsMode}
                  aria-pressed={oddsRefreshMode === 'live'}
                  title={oddsRefreshMode === 'cached'
                    ? 'Odds API is off. Click to allow live paid Odds API requests across future sessions.'
                    : 'Odds API is live and may spend credits. Click to switch permanently to retained Neon cache mode.'}
                  onClick={async () => {
                    const nextMode = oddsRefreshMode === 'cached' ? 'live' : 'cached';
                    setIsChangingOddsMode(true);
                    try {
                      const response = await fetch('/api/settings/odds-refresh-mode', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ mode: nextMode }),
                      });
                      const data = await response.json() as OddsModeResponse;
                      if (!response.ok || !data.mode) {
                        throw new Error(data.error || 'Unable to update Odds API mode');
                      }
                      setOddsRefreshMode(data.mode);
                      setRetainedRows(data.retainedRows);
                      setRetainedMarketCoverage(data.marketCoverage ?? {});
                      setSlateStatus(data.mode === 'cached'
                        ? 'Odds API switched to CACHE ONLY. Future sessions and scheduled jobs will use retained Neon data without paid requests.'
                        : 'Odds API switched to LIVE. Auto-load and NCAAF sync may now spend credits.');
                    } catch (error) {
                      setSlateStatus(error instanceof Error ? error.message : 'Unable to update Odds API mode');
                    } finally {
                      setIsChangingOddsMode(false);
                    }
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                    oddsRefreshMode === 'cached'
                      ? 'bg-sky-500/15 text-sky-200 border-sky-400/50'
                      : 'bg-rose-500 text-white border-rose-400 shadow-lg shadow-rose-500/20'
                  }`}
                >
                  {isChangingOddsMode
                    ? 'Saving Odds mode…'
                    : oddsRefreshMode === 'cached'
                      ? 'Odds API: CACHE ONLY'
                      : 'Odds API: LIVE · PAID'}
                </button>
                <button
                  disabled={isLoadingSlate || isDevTestMode}
                  title={isDevTestMode
                    ? 'Disabled in DEV / Test Mode to protect Odds API credits.'
                    : oddsRefreshMode === 'cached'
                      ? 'Load retained Neon props without making a paid Odds API request.'
                      : 'Fetch current player props from The Odds API. This spends credits.'}
                  onClick={async () => {
                    setIsLoadingSlate(true);
                    setSlateStatus('');
                    try {
                      const res = await fetch(`/api/slate/autoload?league=${leagueFilter}&date=${selectedDate}`);
                      const data = await res.json();
                      if (res.ok && data.success) {
                        await fetchProps();
                        await fetchFeedCredits();
                        markSynced('slate');
                        setSlateStatus(
                          data.message
                          || (data.mode === 'cached'
                            ? `Loaded ${data.count || 0} retained props for ${formatSelectedSlateDate(selectedDate)}.`
                            : `Loaded ${data.count || 0} current props.`)
                        );
                      } else {
                        setSlateStatus(data.message || data.error || 'Unable to load the current slate.');
                      }
                    } catch (err) {
                      console.error('Error auto-loading slate:', err);
                      setSlateStatus('Unable to reach the live odds feed. Please try again.');
                    } finally {
                      setIsLoadingSlate(false);
                    }
                  }}
                  aria-busy={isLoadingSlate}
                  className={`bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-500 disabled:border-slate-600 disabled:shadow-none disabled:cursor-not-allowed text-slate-950 font-bold px-4 py-2 rounded-xl text-xs transition-all shadow-lg shadow-emerald-500/20 ${
                    isLoadingSlate ? 'animate-pulse ring-2 ring-emerald-200' : ''
                  }`}
                >
                  {isLoadingSlate
                    ? 'Loading props...'
                    : oddsRefreshMode === 'cached'
                      ? 'Load Retained Props'
                      : '⚡ Auto-Load Live Props'}
                </button>
                <span className="text-[10px] text-slate-400">
                  Retained: {retainedRows?.total ?? '—'} rows · {retainedRows?.nflModel32 ?? '—'} NFL 3.2 ·
                  {' '}{retainedRows?.ncaaf ?? '—'} NCAAF · {retainedRows?.nfl ?? '—'} NFL
                </span>
                <span className="text-[10px] text-slate-500">
                  Specialty markets retained: K{' '}
                  {(retainedMarketCoverage['Field Goals Made'] ?? 0)
                    + (retainedMarketCoverage['Kicking Points'] ?? 0)}
                  {' · '}P{' '}
                  {(retainedMarketCoverage.Punts ?? 0)
                    + (retainedMarketCoverage['Punt Yards'] ?? 0)
                    + (retainedMarketCoverage['Punt Average'] ?? 0)
                    + (retainedMarketCoverage['Longest Punt'] ?? 0)}
                  {' · '}DEF{' '}
                  {(retainedMarketCoverage['Tackles + Assists'] ?? 0)
                    + (retainedMarketCoverage.Sacks ?? 0)
                    + (retainedMarketCoverage['Defensive Interceptions'] ?? 0)}
                </span>
                {slateStatus && (
                  <span className="text-xs text-slate-300" role="status">{slateStatus}</span>
                )}
                {isDevTestMode && (
                  <div
                    className="w-full flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
                    role="status"
                  >
                    <strong>Credit protection active:</strong>
                    {' '}Paid retrieval buttons are disabled for the selected sport.
                    <span className="text-amber-100/80">
                      Existing Neon data, exports, filters, and model calculations remain available.
                      This mode expires after 12 hours and does not carry into a new browser tab session.
                    </span>
                  </div>
                )}
                {oddsRefreshMode === 'cached' && (
                  <div
                    className="w-full flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200"
                    role="status"
                  >
                    <strong>Odds API credit lock is ON:</strong>
                    {' '}Auto-load, NCAAF sync, and the NFL cron use retained Neon props and cannot spend Odds API credits.
                    This database setting persists across browser sessions until you switch back to LIVE.
                  </div>
                )}
                {(
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                      <strong className="text-slate-200">Odds API ({leagueFilter === 'NFL' ? 'NFL' : leagueFilter === 'NCAA' ? 'NCAAF' : 'NFL + NCAAF'}):</strong>
                      {ncaafSummary?.provider_usage.odds.requests ?? 0} req · {ncaafSummary?.provider_usage.odds.records ?? 0} rows ·
                      {' '}{feedCredits?.credits_used ?? '—'} used · {feedCredits?.credits_remaining ?? '—'} left ·
                      {' '}last {feedCredits?.credits_spent ?? '—'} credits / call {feedCredits?.last_request_credits ?? '—'}
                      {(isDevTestMode || oddsRefreshMode === 'cached')
                        && <span className="ml-1 text-sky-300 font-bold">CACHE ONLY</span>}
                    </span>
                    {leagueFilter !== 'NFL' && <span className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                      <strong className="text-slate-200">CFBD:</strong>
                      {ncaafSummary?.provider_usage.cfbd.requests ?? 0} req · {ncaafSummary?.provider_usage.cfbd.records ?? 0} rows
                      {isDevTestMode && <span className="ml-1 text-amber-300 font-bold">PROTECTED</span>}
                    </span>}
                    {leagueFilter !== 'NFL' && <span className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                      <strong className="text-slate-200">ESPN:</strong>
                      {ncaafSummary?.provider_usage.espn.requests ?? 0} req · {ncaafSummary?.provider_usage.espn.records ?? 0} rows
                    </span>}
                    {leagueFilter === 'NCAA' && (
                      <span className="inline-flex items-center gap-1.5 bg-slate-950 border border-emerald-500/20 rounded-lg px-3 py-1.5">
                        <strong className="text-emerald-200">NCAAF 3.2 sources:</strong>
                        {feedCredits?.last_sync_times?.ncaaf_sources_loaded ?? 0}/3 providers refreshed
                      </span>
                    )}
                    {leagueFilter === 'NFL' && (
                      <span className="inline-flex items-center gap-1.5 bg-slate-950 border border-blue-500/20 rounded-lg px-3 py-1.5">
                        <strong className="text-blue-200">NFL 3.2 sources:</strong>
                        {feedCredits?.last_sync_times?.nfl32_sources_loaded ?? 0}/9 feeds loaded
                        {' · '}latest rows{' '}
                        {Object.values(feedCredits?.last_sync_times?.nfl32_sources_rows ?? {})
                          .reduce((sum, value) => sum + value, 0)
                          .toLocaleString()}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-slate-500">Sync Scope</span>
                    <input
                      title="Optional comma-separated teams. Restricts provider syncs to matching games and reduces work and credits. This does not filter the displayed table."
                      value={ncaafTeamFilter}
                      onChange={(event) => setNcaafTeamFilter(event.target.value)}
                      placeholder={leagueFilter === 'NFL' ? 'e.g. BUF, KC' : 'e.g. Liberty, Utah'}
                      className="w-44 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-emerald-500"
                      aria-label="Teams to sync"
                    />
                  </label>
                  {
                    <button
                      type="button"
                      title={leagueFilter === 'NFL'
                        ? 'Select NCAA to enable the NCAAF data sync.'
                        : isDevTestMode
                        ? 'Disabled in DEV / Test Mode to protect Odds and CFBD credits.'
                        : 'Sync props, season stats, and injuries for the selected team/date/form scope.'}
                      disabled={leagueFilter === 'NFL' || isSyncingNcaaf || isDevTestMode}
                      onClick={syncNcaafData}
                      aria-busy={isSyncingNcaaf}
                      className={`relative mb-5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-bold px-3 py-1.5 rounded-lg text-[11px] ${
                        isSyncingNcaaf ? 'animate-pulse ring-2 ring-emerald-200' : ''
                      }`}
                    >
                      {isSyncingNcaaf ? 'Syncing…' : 'Sync NCAAF Data'}
                      <SyncTimeBadge value={lastSyncTimes.ncaaf} />
                    </button>
                  }
                  {
                    <button
                      type="button"
                      title={leagueFilter === 'NCAA'
                        ? 'Select NFL to enable NFL 3.2 modeling.'
                        : isDevTestMode
                        ? 'Disabled in DEV / Test Mode to protect remote retrieval.'
                        : 'Load nflverse rolling usage/EPA, Next Gen Stats, snap shares, defensive EPA, and Open-Meteo weather into NFL 3.2.'}
                      disabled={leagueFilter === 'NCAA' || isSyncingNfl32 || isDevTestMode}
                      onClick={syncNfl32Data}
                      aria-busy={isSyncingNfl32}
                      className={`relative mb-5 bg-blue-500 hover:bg-blue-400 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-bold px-3 py-1.5 rounded-lg text-[11px] ${
                        isSyncingNfl32 ? 'animate-pulse ring-2 ring-blue-200' : ''
                      }`}
                    >
                      {isSyncingNfl32 ? 'Building NFL 3.2…' : 'Sync NFL 3.2'}
                      <SyncTimeBadge value={lastSyncTimes.nfl32} />
                    </button>
                  }
                  <button
                    type="button"
                    title={leagueFilter === 'NFL'
                      ? 'Select NCAA to enable Quick Sync.'
                      : isDevTestMode
                      ? 'Disabled in DEV / Test Mode to protect Odds and CFBD credits.'
                      : 'Fast refresh for props/injuries plus CFBD lines, implied totals, venue data, and Open-Meteo kickoff weather.'}
                    disabled={leagueFilter === 'NFL' || modelingSyncMode !== null || isDevTestMode}
                    onClick={() => void syncModelingData(false)}
                    aria-busy={modelingSyncMode === 'quick'}
                    className={`relative mb-5 bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-bold px-3 py-1.5 rounded-lg text-[11px] ${
                      modelingSyncMode === 'quick' ? 'animate-pulse ring-2 ring-sky-200' : ''
                    }`}
                  >
                    {modelingSyncMode === 'quick' ? 'Quick syncing…' : 'Quick Sync'}
                    <SyncTimeBadge value={lastSyncTimes.quick} />
                  </button>
                  <button
                    type="button"
                    title={leagueFilter === 'NFL'
                      ? 'Select NCAA to enable Full Modeling Sync.'
                      : isDevTestMode
                      ? 'Disabled in DEV / Test Mode to protect CFBD credits.'
                      : 'Rebuild advanced CFBD team/player modeling and SportsDataverse EPA/WPA/QBR. No Odds API request is made by this modeling layer.'}
                    disabled={leagueFilter === 'NFL' || modelingSyncMode !== null || isDevTestMode}
                    onClick={() => void syncModelingData(true)}
                    aria-busy={modelingSyncMode === 'full'}
                    className={`relative mb-5 bg-violet-500 hover:bg-violet-400 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-bold px-3 py-1.5 rounded-lg text-[11px] ${
                      modelingSyncMode === 'full' ? 'animate-pulse ring-2 ring-violet-200' : ''
                    }`}
                  >
                    {modelingSyncMode === 'full' ? 'Full syncing…' : 'Full Modeling Sync'}
                    <SyncTimeBadge value={lastSyncTimes.full} />
                  </button>
                  <a
                    href="/api/ncaaf/export"
                    title={leagueFilter === 'NFL' ? 'Select NCAA to enable NCAAF export.' : 'Download the enriched player-prop, injury, and season-stat table as CSV.'}
                    aria-disabled={leagueFilter === 'NFL'}
                    onClick={(event) => {
                      if (leagueFilter === 'NFL') {
                        event.preventDefault();
                      } else {
                        markSynced('csv');
                      }
                    }}
                    className={`relative mb-5 font-bold px-3 py-1.5 rounded-lg text-[11px] border ${
                      leagueFilter === 'NFL'
                        ? 'pointer-events-none border-slate-700 bg-slate-800 text-slate-500'
                        : 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                    }`}
                  >
                    Download CSV
                    <SyncTimeBadge value={lastSyncTimes.csv} />
                  </a>
                  <a
                    href="/api/ncaaf/modeling.csv"
                    title={leagueFilter === 'NFL' ? 'Select NCAA to enable NCAAF modeling export.' : 'Download the complete provenance-prefixed modeling feature matrix as CSV.'}
                    aria-disabled={leagueFilter === 'NFL'}
                    onClick={(event) => {
                      if (leagueFilter === 'NFL') {
                        event.preventDefault();
                      } else {
                        markSynced('modelingCsv');
                      }
                    }}
                    className={`relative mb-5 font-bold px-3 py-1.5 rounded-lg text-[11px] border ${
                      leagueFilter === 'NFL'
                        ? 'pointer-events-none border-slate-700 bg-slate-800 text-slate-500'
                        : 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                    }`}
                  >
                    Download Modeling CSV
                    <SyncTimeBadge value={lastSyncTimes.modelingCsv} />
                  </a>
                  <a
                    href="/api/ncaaf/data-dictionary.csv"
                    title={leagueFilter === 'NFL' ? 'Select NCAA to enable the NCAAF data dictionary.' : 'Download definitions, source endpoints, categories, descriptions, and units for every modeling column.'}
                    aria-disabled={leagueFilter === 'NFL'}
                    onClick={(event) => {
                      if (leagueFilter === 'NFL') {
                        event.preventDefault();
                      } else {
                        markSynced('dictionary');
                      }
                    }}
                    className={`relative mb-5 text-[11px] underline ${
                      leagueFilter === 'NFL'
                        ? 'pointer-events-none text-slate-600'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Data dictionary CSV
                    <SyncTimeBadge value={lastSyncTimes.dictionary} />
                  </a>
                  <button
                    type="button"
                    title={leagueFilter === 'NFL' ? 'Select NCAA to enable the NCAAF source legend.' : 'Show or hide the in-app source registry, endpoint lineage, categories, descriptions, and units.'}
                    disabled={leagueFilter === 'NFL'}
                    onClick={() => {
                      markSynced('legend');
                      setShowDataLegend((value) => !value);
                    }}
                    className="relative mb-5 text-sky-300 hover:text-sky-200 disabled:text-slate-600 disabled:cursor-not-allowed text-[11px] font-semibold"
                  >
                    {showDataLegend ? 'Hide' : 'Show'} Data Sources & Column Legend
                    <SyncTimeBadge value={lastSyncTimes.legend} />
                  </button>
                </div>
                {leagueFilter !== 'NFL' && ncaafSummary?.warnings.length ? (
                  <span className="text-[11px] text-amber-300 max-w-md" role="status">
                    {ncaafSummary.warnings.join(' ')}
                  </span>
                ) : null}
                {leagueFilter !== 'NFL' && modelingSummary ? (
                  <span className="text-[11px] text-slate-300 max-w-md">
                    {modelingSummary.mode.toUpperCase()} modeling: {modelingSummary.teams} teams ·
                    {' '}{modelingSummary.environments} games · {modelingSummary.players} players ·
                    {' '}{modelingSummary.odds_requests} Odds requests.
                    {modelingSummary.warnings.length ? ` Warnings: ${modelingSummary.warnings.join(' ')}` : ''}
                  </span>
                ) : null}
                {leagueFilter !== 'NCAA' && nfl32Summary ? (
                  <div
                    className="w-full rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-blue-200"
                    role="status"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <strong>NFL 3.2 sync</strong>
                      <span>{nfl32Summary.props_updated}/{nfl32Summary.props_considered} props updated</span>
                      <span>{nfl32Summary.players_matched} players matched</span>
                      <span>{nfl32Summary.weather_requests} weather requests</span>
                      <span>{nfl32Summary.dome_games} dome props</span>
                      {nfl32Summary.window && (
                        <span className="text-slate-400">
                          {nfl32Summary.window.start} → {nfl32Summary.window.end}
                        </span>
                      )}
                      {nfl32Summary.warnings.length > 0 && (
                        <span className="font-semibold text-amber-300">
                          {new Set(nfl32Summary.warnings).size} warning
                          {new Set(nfl32Summary.warnings).size === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                    {nfl32Summary.warnings.length > 0 && (
                      <details className="mt-1 text-amber-200/80">
                        <summary className="cursor-pointer select-none text-amber-300">
                          View sync details
                        </summary>
                        <ul className="mt-1 max-h-36 list-disc space-y-1 overflow-auto pl-5">
                          {[...new Set(nfl32Summary.warnings)].map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {nfl32Summary.coverage_notes?.length ? (
                      <details className="mt-1 text-slate-400">
                        <summary className="cursor-pointer select-none text-slate-300">
                          View coverage notes
                        </summary>
                        <ul className="mt-1 max-h-36 list-disc space-y-1 overflow-auto pl-5">
                          {nfl32Summary.coverage_notes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {leagueFilter !== 'NFL' && showDataLegend ? (
                  <details open className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <summary className="text-xs font-bold text-slate-200 cursor-pointer">
                      Data Sources & Column Legend ({dataDictionary.length} fields)
                    </summary>
                    <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-80 overflow-auto">
                      {Object.entries(
                        Object.groupBy(dataDictionary, (entry) => entry.section_category)
                      ).map(([category, entries]) => (
                        <div key={category} className="rounded-lg border border-slate-800 p-2">
                          <div className="text-[11px] font-bold text-sky-300 mb-2">{category}</div>
                          {(entries ?? []).map((entry) => (
                            <div
                              key={entry.column_name}
                              className="border-t border-slate-800 py-1.5 text-[10px] text-slate-400"
                              title={`${entry.upstream_endpoint_or_method}; ${entry.units}`}
                            >
                              <span className="font-mono text-slate-200">{entry.column_name}</span>
                              <span className="block">{entry.source_system}: {entry.description} ({entry.units})</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>

              {/* Player Search Bar */}
              <input
                type="text"
                title="Filter displayed ranked rows by player or team without reloading provider data."
                placeholder="Search player or team..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-slate-950 border border-slate-800 text-xs px-3 py-2 rounded-xl text-slate-200 focus:outline-none focus:border-emerald-500 w-full sm:w-64"
              />
            </div>

            {selectedSlateHasNoRows && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100" role="alert">
                <strong>No data is currently visible for {selectedDate}.</strong>
                <span className="block mt-1 text-xs text-amber-100/80">
                  {lastLoadedSlateDate
                    ? `The last recorded live slate is ${lastLoadedSlateDate}${feedCredits?.props_count == null ? '' : ` (${feedCredits.props_count} rows)`}. `
                    : ''}
                  {isDevTestMode
                    ? 'Turn DEV / Test Mode off, then use “Auto-Load Current Props” to fetch the selected slate.'
                    : 'Use “Auto-Load Current Props” to explicitly fetch the selected slate.'}
                </span>
              </div>
            )}

            {isHistoricalSlate && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <strong className="text-slate-200">Historical model performance</strong>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" /> Hit
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-400/70" /> Miss
                  </span>
                  <button
                    type="button"
                    onClick={loadOfficialResults}
                    disabled={isLoadingOfficialResults || isDevTestMode}
                    aria-busy={isLoadingOfficialResults}
                    title={isDevTestMode
                      ? 'Disabled in DEV / Test Mode to protect CFBD credits.'
                      : 'Load finalized CFBD player stats for this historical date without rebuilding the full modeling dataset.'}
                    className={`ml-auto inline-flex items-center rounded-xl border px-4 py-2.5 font-bold shadow-lg transition-all ${
                      isLoadingOfficialResults
                        ? 'animate-pulse border-amber-300 bg-amber-300 text-slate-950'
                        : 'border-amber-300/60 bg-amber-400 text-slate-950 shadow-amber-500/20 hover:bg-amber-300'
                    } disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-800 disabled:text-slate-500 disabled:shadow-none`}
                  >
                    {isLoadingOfficialResults ? 'Loading Official Results…' : 'Load Official Results'}
                  </button>
                  <span className="w-full text-slate-500 sm:w-auto sm:max-w-xl">
                    {isLoadingLookback
                      ? 'Building the full-slate lookback…'
                      : lookbackStatus || (historicalHitRate == null
                        ? 'Run Full Modeling Sync for finalized CFBD results on this date.'
                        : `${historicalHits} hit · ${historicalMisses} missed · ${historicalHitRate}% directional hit rate`)}
                  </span>
                  {lookbackSummary && lookbackSummary.settled > 0 ? (
                    <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold text-emerald-300">
                      <span>{historicalHits} full-slate hits</span>
                      <span className="text-slate-500">of {lookbackSummary.settled}</span>
                    </span>
                  ) : null}
                </div>
                {lookbackSummary && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="group relative rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                      <span className="block text-slate-500">Full slate</span>
                      <strong className="text-slate-200">{lookbackSummary.settled}/{lookbackSummary.total} settled</strong>
                      <span className="pointer-events-none absolute left-0 top-full z-50 mt-2 hidden w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl group-hover:block">
                        Settled props are rows with official hit or miss results. The total includes every
                        persisted prediction for this date, regardless of the table&apos;s search, Top-N,
                        league, or time-slot display filters. Pending and pushed rows are excluded from the
                        directional hit-rate denominator.
                      </span>
                    </div>
                    <div className="group relative rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                      <span className="block text-slate-500">Average model score</span>
                      <strong className="text-slate-200">{lookbackSummary.averageModelScore ?? '—'}/100</strong>
                      <span className="pointer-events-none absolute left-0 top-full z-50 mt-2 hidden w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl group-hover:block">
                        Average of the Model 3.2 score captured for each full-slate prediction. The score
                        measures available evidence and model strength; it is not itself a predicted win
                        probability or guaranteed hit rate.
                      </span>
                    </div>
                    <div className="group relative rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                      <span className="block text-slate-500">Net units</span>
                      <strong className={lookbackSummary.netUnits != null && lookbackSummary.netUnits >= 0
                        ? 'text-emerald-300'
                        : 'text-red-300'}>
                        {lookbackSummary.netUnits == null ? '—' : `${lookbackSummary.netUnits > 0 ? '+' : ''}${lookbackSummary.netUnits}`}
                      </strong>
                      <span className="pointer-events-none absolute left-0 top-full z-50 mt-2 hidden w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl group-hover:block">
                        Simulated one-unit performance using each captured American-odds price. A loss is
                        -1 unit, a push is 0, and a win returns the book price (for example, -110 wins
                        +0.91 units; +150 wins +1.50 units). Rows without a valid price are excluded.
                      </span>
                    </div>
                    <div className="group relative rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                      <span className="block text-slate-500">Return on investment</span>
                      <strong className="text-slate-200">
                        {lookbackSummary.roi == null ? '—' : `${lookbackSummary.roi > 0 ? '+' : ''}${lookbackSummary.roi}%`}
                      </strong>
                      <span className="pointer-events-none absolute left-0 top-full z-50 mt-2 hidden w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl group-hover:block">
                        Net units divided by total one-unit wagers that had both a final result and a valid
                        captured price. Positive ROI means the slate&apos;s historical returns exceeded its
                        unit risk; this is a simulation, not a guaranteed betting return.
                      </span>
                    </div>
                    <div className="group relative rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                      <span className="block text-slate-500">Snapshot quality</span>
                      <strong className="text-slate-200">{lookbackSummary.preGameCount} pre-game</strong>
                      {lookbackSummary.reconstructedCount > 0 && (
                        <span className="block text-amber-300/80">
                          {lookbackSummary.reconstructedCount} reconstructed
                        </span>
                      )}
                      <span className="pointer-events-none absolute right-0 top-full z-50 mt-2 hidden w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl group-hover:block">
                        Pre-game snapshots were saved before kickoff and are clean backtest evidence.
                        Reconstructed snapshots were built later from retained odds and as-of model inputs;
                        they help analyze this historical slate but should be interpreted cautiously.
                      </span>
                    </div>
                  </div>
                )}
                {lookbackSummary?.tiers.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {lookbackSummary.tiers.map((tier) => (
                      <span
                        key={tier.tier}
                        className="rounded-full border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-[10px] text-slate-400"
                      >
                        {tier.tier}: {tier.hits}/{tier.settled} ({tier.hitRate == null ? 'pending' : `${tier.hitRate}%`})
                      </span>
                    ))}
                  </div>
                ) : null}
                {lookbackPredictions.some((prediction) => prediction.snapshotKind === 'reconstructed') && (
                  <p className="mt-3 text-[11px] text-amber-200/70">
                    Reconstructed rows were captured after kickoff from the retained slate and available model inputs.
                    They are useful for directional review but are not treated as clean pre-game backtest evidence.
                  </p>
                )}
              </div>
            )}

            {/* Dashboard Table */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950 text-[10px] font-bold uppercase tracking-wider">
                    <th colSpan={showMatchupColumn ? 3 : 2} className="px-4 py-2 text-slate-500">Evaluation</th>
                    <th colSpan={2} className="px-4 py-2 text-emerald-300">Market Lines [ODDS]</th>
                    <th colSpan={2} className="px-4 py-2 text-violet-300">
                      {leagueFilter === 'NFL'
                        ? 'Model Edge [NFLVERSE / CALC]'
                        : leagueFilter === 'NCAA'
                          ? 'Model Edge [CFBD / SDV / CALC]'
                          : 'Model Edge [SPORT-SPECIFIC SOURCES]'}
                    </th>
                    <th colSpan={3} className="px-4 py-2 text-sky-300">
                      {leagueFilter === 'NFL'
                        ? 'Status & Provenance [ODDS / NFLVERSE / OPEN-METEO]'
                        : leagueFilter === 'NCAA'
                          ? 'Status & Provenance [ESPN / ODDS / CFBD]'
                          : 'Status & Provenance [SPORT-SPECIFIC SOURCES]'}
                    </th>
                  </tr>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-bold text-slate-400 uppercase">
                      <th className="py-3.5 px-4">Rank</th>
                    <th className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          setSortColumn('player');
                          setSortDirection((direction) =>
                            sortColumn === 'player' && direction === 'asc' ? 'desc' : 'asc'
                          );
                        }}
                        className="inline-flex items-center gap-1 uppercase"
                      >
                        Player {sortColumn === 'player' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    {showMatchupColumn ? (
                      <th className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSortColumn('opponent');
                              setSortDirection((direction) =>
                                sortColumn === 'opponent' && direction === 'asc' ? 'desc' : 'asc'
                              );
                            }}
                            className="uppercase"
                          >
                            Opponent {sortColumn === 'opponent'
                              ? (sortDirection === 'asc' ? '↑' : '↓') : ''}
                          </button>
                          <span className="text-slate-700">/</span>
                          <button
                            type="button"
                            onClick={() => {
                              setSortColumn('venue');
                              setSortDirection((direction) =>
                                sortColumn === 'venue' && direction === 'asc' ? 'desc' : 'asc'
                              );
                            }}
                            className="uppercase"
                          >
                            Venue {sortColumn === 'venue'
                              ? (sortDirection === 'asc' ? '↑' : '↓') : ''}
                          </button>
                        </div>
                      </th>
                    ) : null}
                    <th className="py-3.5 px-4">Prop</th>
                      <th className="py-3.5 px-4">Exact Line</th>
                      <th
                        className="py-3.5 px-4"
                        title="Explains the bet outcome: an Over wins above the listed line; an Under wins below it. The price is the American-odds return."
                      >
                        Direction / win condition
                      </th>
                      <th className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => {
                            setSortColumn('model');
                            setSortDirection((direction) =>
                              sortColumn === 'model' && direction === 'desc' ? 'asc' : 'desc'
                            );
                          }}
                          className="uppercase"
                        >
                          {leagueFilter === 'NFL'
                            ? 'NFL Model 3.2'
                            : leagueFilter === 'NCAA'
                              ? 'NCAAF Model 3.2'
                              : 'Sport Model 3.2'}
                          {' '}{sortColumn === 'model' ? (sortDirection === 'asc' ? '↑' : '↓') : ''}
                        </button>
                      </th>
                      <th className="py-3.5 px-4">Evidence</th>
                      <th className="py-3.5 px-4">Sportsbook</th>
                      <th className="py-3.5 px-4">Data source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs">
                  {filteredProps.length === 0 ? (
                    <tr>
                      <td colSpan={showMatchupColumn ? 10 : 9} className="text-center py-8 text-slate-500">
                        No player props match this date, league, time-window, and search configuration.
                      </td>
                    </tr>
                  ) : (
                      filteredProps.map((prop, index: number) => (
                      <tr
                        key={prop.id}
                        className={`transition-colors ${
                          isHistoricalSlate && prop.resultStatus === 'hit'
                              ? 'bg-emerald-500/10 hover:bg-emerald-500/[0.14] outline outline-1 -outline-offset-1 outline-emerald-500/40'
                            : isHistoricalSlate && prop.resultStatus === 'miss'
                                ? 'bg-red-500/10 hover:bg-red-500/[0.14] outline outline-1 -outline-offset-1 outline-red-500/40'
                              : 'hover:bg-slate-800/40'
                        }`}
                      >
                          <td
                            className="py-3.5 px-4 font-bold text-slate-400 group relative"
                          >
                            <span className="cursor-help border-b border-dotted border-slate-600">
                              {index + 1}
                            </span>
                            <span className="pointer-events-none absolute left-2 top-8 z-50 hidden group-hover:block w-[560px] rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl">
                              <strong className="text-slate-100">
                                Rank #{index + 1} · {prop.league === 'NFL' ? NFL_MODEL_3_2_VERSION : NCAA_MODEL_3_2_VERSION}
                                {' '}{prop.modelScore}/100
                              </strong>
                              <span className="block mt-1 text-slate-400">
                                Ranked against {rankedProps.length} rows after sport, date, slot, and search filters.
                                The expanded details below explain the score and projection inputs.
                              </span>
                              <span className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2">
                                {prop.componentDetails.map((component) => (
                                  <span
                                    key={component.key}
                                    className={component.status === 'missing' ? 'text-slate-600' : 'text-slate-200'}
                                  >
                                    {component.key}: {component.status === 'missing'
                                      ? `missing (${component.weight}% weight)`
                                      : `${component.value}/100 × ${component.weight}% = ${component.points} pts`}
                                  </span>
                                ))}
                              </span>
                              {prop.nflModel32 ? (
                                <span className="block mt-2 border-t border-slate-800 pt-2">
                                  <strong className="text-slate-100">NFL 3.2 evidence:</strong>
                                  <span className="block mt-1 text-slate-400">
                                    Projection {prop.nflModel32.projection.projectedValue} vs{' '}
                                    line {prop.sportsbookLine} ·
                                    {' '}{prop.nflModel32.projection.edgePct > 0 ? '+' : ''}
                                    {prop.nflModel32.projection.edgePct}% edge ·
                                    {' '}{prop.nflModel32.projection.winProbability}% win ·
                                    {' '}{prop.nflModel32.projection.expectedValue > 0 ? '+' : ''}
                                    {prop.nflModel32.projection.expectedValue} EV
                                  </span>
                                  <span className="block mt-1 text-slate-400">
                                    Confidence {prop.nflModel32.projection.dataCompletenessScore ?? 0}/40
                                    {' '}completeness +{' '}
                                    {prop.nflModel32.projection.signalAlignmentScore ?? 0}/60 signal alignment
                                  </span>
                                  <span className="block mt-1 text-slate-400">
                                    {prop.nflModel32.rolling.sampleSize}-game sample ·
                                    {' '}{prop.nflModel32.rolling.snapShare == null
                                      ? 'snap share unavailable'
                                      : `${Math.round(prop.nflModel32.rolling.snapShare * 100)}% snap share`}
                                    {' · '}EPA/play {prop.nflModel32.rolling.epaPerPlay?.toFixed(2) ?? 'unavailable'}
                                    {' · '}opponent {prop.nflModel32.defense.opponent ?? 'unavailable'}
                                  </span>
                                  <span className="block mt-1 text-slate-400">
                                    {prop.nflModel32.weather.isDome
                                      ? `Dome: ${prop.nflModel32.weather.stadium}`
                                      : `Weather ${prop.nflModel32.weather.stadium}: ${prop.nflModel32.weather.windMph ?? '—'} mph wind, ${prop.nflModel32.weather.gustsMph ?? '—'} gusts, ${prop.nflModel32.weather.precipMm ?? '—'} mm precip`}
                                    {' · '}{prop.nflModel32.injuryVacuum?.boostPct
                                      ? `+${prop.nflModel32.injuryVacuum.boostPct}% injury vacuum`
                                      : 'no injury vacuum'}
                                  </span>
                                  <span className="block mt-2 font-semibold text-slate-100">Nine-source audit:</span>
                                  <span className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
                                    {getNflSourceDetails(prop.nflModel32.dataSources).map((source) => (
                                      <span
                                        key={source.id}
                                        className={
                                          source.status === 'active'
                                            ? 'text-emerald-300'
                                            : source.status === 'feed_loaded_no_player_match'
                                              ? 'text-sky-300'
                                              : source.status === 'not_applicable'
                                                ? 'text-amber-300'
                                                : 'text-red-300'
                                        }
                                      >
                                        {NFL_SOURCE_ABBREVIATIONS[source.id]} · {
                                          source.status === 'active'
                                            ? 'active'
                                            : source.status === 'feed_loaded_no_player_match'
                                              ? 'healthy/no player row'
                                              : source.status === 'not_applicable'
                                                ? 'not applicable'
                                                : source.status === 'pending_detail'
                                                  ? 'refresh needed'
                                                  : 'unavailable'
                                        }
                                      </span>
                                    ))}
                                  </span>
                                  {prop.nflModel32.projection.drivers?.length ? (
                                    <span className="block mt-2 text-slate-400">
                                      Drivers: {prop.nflModel32.projection.drivers.join(' · ')}
                                    </span>
                                  ) : null}
                                </span>
                              ) : null}
                              {prop.seasonStats?.length ? (
                                <span className="block mt-2 border-t border-slate-800 pt-2">
                                  <strong className="text-slate-100">CFBD evidence used:</strong>
                                  <span className="block mt-1 text-slate-400">
                                    {prop.seasonStats
                                      .filter((stat) =>
                                        ['YDS', 'TD', 'ATT', 'CAR', 'REC', 'PCT', 'YPA', 'YPC', 'YPR'].includes(stat.stat_type)
                                      )
                                      .slice(0, 14)
                                      .map((stat) =>
                                        `${stat.category} ${stat.stat_type}: ${stat.stat_value} (${stat.percentile ?? '—'}th percentile)`
                                      )
                                      .join(' · ')}
                                  </span>
                                </span>
                              ) : null}
                              {prop.gameContext ? (
                                <span className="block mt-2 border-t border-slate-800 pt-2">
                                  <strong className="text-slate-100">Game / opponent context:</strong>
                                  <span className="block mt-1 text-slate-400">
                                    {prop.gameContext.team} vs {prop.gameContext.opponent}
                                    {' · '}{prop.gameContext.venue || 'venue unavailable'}
                                    {' · '}{prop.gameContext.indoor == null ? 'venue type unknown' : prop.gameContext.indoor ? 'indoor' : 'outdoor'}
                                    {' · '}{prop.gameContext.restDays == null ? 'rest unavailable' : `${prop.gameContext.restDays} days rest`}
                                    {' · '}{prop.gameContext.neutralSite ? 'neutral site' : 'standard site'}
                                  </span>
                                  <span className="block mt-1 text-slate-400">
                                    Opponent defense PPA:{' '}
                                    {prop.opponentAnalytics
                                      ?.filter((metric) => metric.stat_type.endsWith('.ppa'))
                                      .slice(0, 4)
                                      .map((metric) => `${metric.stat_type}: ${metric.percentile}th pctile`)
                                      .join(' · ') || ' unavailable'}
                                  </span>
                                </span>
                              ) : null}
                              <span className="block mt-2 border-t border-slate-800 pt-2 text-slate-400">
                                {prop.evidenceStatus.toUpperCase()} evidence. The score is an evidence/readiness
                                ranking, not a guaranteed hit rate. Missing recent games, opponent defense,
                                weather, pace, and situational data reduce the score.
                              </span>
                            </span>
                          </td>
                        <td className="py-3.5 px-4 font-bold text-slate-100">
                          {isHistoricalSlate && (
                            <span
                              className={`mb-1 block w-fit rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                prop.resultStatus === 'hit'
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                  : prop.resultStatus === 'miss'
                                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                                    : 'border-slate-700 bg-slate-800/60 text-slate-400'
                              }`}
                              title={prop.actualStatValue == null
                                ? 'No finalized game stat is available for this prop yet.'
                                : `Official actual: ${prop.actualStatValue}; betting line: ${prop.sportsbookLine}; result: ${prop.resultStatus.toUpperCase()}.`}
                            >
                              {prop.actualStatValue == null
                                ? 'Pending official result'
                                : `Actual ${prop.actualStatValue} · ${prop.resultStatus.toUpperCase()}`}
                            </span>
                          )}
                          {(() => {
                            const identity = getPlayerIdentity(prop);
                            return (
                              <>
                                <span className="block">
                                  {prop.player}
                                  <span className="ml-1 text-[9px] font-semibold text-sky-400">
                                    ({identity.position})
                                  </span>
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[9px] font-medium text-slate-500">
                                  <button
                                    type="button"
                                    className="text-slate-400 hover:text-sky-300"
                                    title={`Sort by player team. Current: ${prop.team}`}
                                    onClick={() => {
                                      setSortColumn('team');
                                      setSortDirection((direction) =>
                                        sortColumn === 'team' && direction === 'asc' ? 'desc' : 'asc'
                                      );
                                    }}
                                  >
                                    {identity.team}
                                  </button>
                                  {identity.isHome != null ? (
                                    <span className={`rounded border px-1 text-[8px] font-bold tracking-wide ${
                                      identity.isHome
                                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                        : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                                    }`}>
                                      {identity.isHome ? 'HOME' : 'AWAY'}
                                    </span>
                                  ) : null}
                                </span>
                              </>
                            );
                          })()}
                        </td>
                        {showMatchupColumn ? (
                          <td className="py-3.5 px-4">
                            {(() => {
                              const matchup = getMatchupDetails(prop);
                              return (
                                <div className="max-w-40 text-[9px]">
                                  <div className="font-semibold text-slate-300">
                                    {matchup.opponent}
                                  </div>
                                  <div className="mt-0.5 truncate text-slate-500" title={matchup.venue}>
                                    {matchup.venue}
                                  </div>
                                </div>
                              );
                            })()}
                          </td>
                        ) : null}
                        <td className="py-3.5 px-4 text-slate-300">{prop.propType}</td>
                        <td className="py-3.5 px-4 text-slate-200">
                          {prop.sportsbookLine}
                          {prop.direction && (
                            <span className={`ml-1 text-[10px] font-semibold ${prop.direction === 'over' ? 'text-emerald-400' : 'text-red-400'}`}>
                              ({prop.direction})
                            </span>
                          )}
                          <span className="text-slate-500"> ({prop.sportsbook})</span>
                        </td>
                          <td className="py-3.5 px-4 font-bold text-slate-200">
                            {prop.direction
                              ? `${prop.direction === 'over' ? 'Over' : 'Under'}: ${
                                  prop.direction === 'over' ? 'player must finish above' : 'player must finish below'
                                } ${prop.sportsbookLine}`
                              : 'NOT SET'}
                            {prop.odds && (
                              <span className="block text-[10px] font-normal text-slate-500">Market price: {prop.odds}</span>
                            )}
                          </td>
                        <td className="py-3.5 px-4">
                          {prop.league === 'NFL' ? (
                            <span className={`inline-flex whitespace-nowrap px-2.5 py-1 rounded-full text-[10px] font-bold border ${prop.tierInfo.color}`}>
                              {prop.nflModel32 ? `${prop.modelScore}/100 • ${prop.tierInfo.label}` : '0/100 • No model data'}
                            </span>
                          ) : (
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${prop.tierInfo.color}`}>
                              {prop.modelScore}/100 • {prop.tierInfo.label}
                            </span>
                          )}
                        </td>
                          <td className="py-3.5 px-4">
                            <span className="text-slate-300">
                              {getPropEvidenceLabel(prop)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-300">
                            {prop.sportsbook || 'Not verified'}
                          </td>
                          <td className="py-3.5 px-4 text-slate-300">
                            <div className="flex max-w-44 flex-wrap gap-1">
                              {getActiveSourceAbbreviations(prop).map((source) => {
                                const detail = SOURCE_ABBREVIATION_DETAILS[source];
                                return (
                                  <span
                                    key={source}
                                    className="cursor-help rounded border border-slate-700 bg-slate-950/70 px-1.5 py-0.5 text-[9px] font-bold text-sky-200"
                                    title={detail
                                      ? `${detail.name} — ${detail.detail}`
                                      : source}
                                    aria-label={detail
                                      ? `${source}: ${detail.name}. ${detail.detail}`
                                      : source}
                                  >
                                    {source}
                                  </span>
                                );
                              })}
                              {getActiveSourceAbbreviations(prop).length === 0 ? (
                                <span
                                  className="text-[9px] font-semibold text-slate-600"
                                  title="No source contributed a model feature to this row."
                                >
                                  UNENRICHED
                                </span>
                              ) : null}
                            </div>
                          </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                Ranked Team / Game Markets
              </h2>
              <p className="mt-2 text-xs text-slate-500">
                No verified team spread, moneyline, total, team-total or alternate-market data is currently loaded.
                Team/game markets require exact lines, implied points, pace, injuries and line movement before publication.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'admin' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl mx-auto">
            {/* Clipboard Slate Import */}
            <div className="md:col-span-2 bg-slate-900 border border-slate-800 p-6 rounded-xl space-y-4">
              <div>
                <h2 className="text-xl font-bold text-white">Import from Clipboard</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Paste tab-, pipe-, or comma-separated rows. A header row is recommended:
                  Player, Team, League, Position, Prop Type, Sportsbook Line, Sportsbook, Odds, Kickoff.
                </p>
              </div>

              <textarea
                title="Paste tab-, pipe-, or comma-separated prop rows. Use a header row for the most reliable mapping."
                value={clipboardText}
                onChange={(e) => {
                  setClipboardText(e.target.value);
                  setImportStatus('');
                }}
                onPaste={(event) => {
                  event.preventDefault();
                  const pastedText = event.clipboardData?.getData('text/plain') ?? '';
                  setClipboardText(pastedText);
                  setImportStatus(
                    pastedText
                      ? 'Pasted text added. Review it, then load or import.'
                      : 'No text was found in the clipboard.'
                  );
                }}
                rows={5}
                placeholder={'Player\tTeam\tLeague\tPosition\tProp Type\tSportsbook Line\tSportsbook\tOdds\nCaleb Williams\tUSC\tNCAA\tQB\tPassing Yds\t285.5\tFanDuel\t-110'}
                className="w-full resize-y bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
              />

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  title="Read plain text from the browser clipboard. Browser permission may be required."
                  onClick={readClipboard}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold px-4 py-2.5 rounded-lg text-xs border border-slate-700"
                >
                  Read Clipboard
                </button>
                <button
                  type="button"
                  title="Parse the first valid pasted row into the manual prop form for review."
                  onClick={loadImportedProp}
                  className="bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold px-4 py-2.5 rounded-lg text-xs"
                >
                  Load First Row
                </button>
                <button
                  type="button"
                  title="Parse and save every valid pasted row to Neon."
                  onClick={importAllProps}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 rounded-lg text-xs"
                >
                  Import All Rows
                </button>
              </div>

              {importStatus && (
                <p className="text-xs text-emerald-300" role="status">
                  {importStatus}
                </p>
              )}
            </div>

            {/* Model Weights Section */}
            <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl space-y-6">
              <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                <Sliders className="w-5 h-5 text-emerald-400" />
                <span>{NCAA_MODEL_3_2_VERSION} Fixed Weights</span>
              </h2>
              {Object.entries(NCAA_MODEL_3_2_WEIGHTS).map(([key, weight]) => (
                <div key={key} className="flex justify-between text-sm font-semibold">
                  <span className="text-slate-300">
                    {key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase())}
                  </span>
                  <span className="text-emerald-400">{weight}%</span>
                </div>
              ))}
            </div>

            {/* Add New Prop Form */}
            <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl space-y-6">
              <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                <PlusCircle className="w-5 h-5 text-emerald-400" />
                <span>Add Slate Player Prop</span>
              </h2>

              {isSuccessToast && (
                <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-sm rounded-lg flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Prop successfully added to Neon database!</span>
                </div>
              )}

              <form onSubmit={handleFormSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Player Name</label>
                    <input
                      type="text"
                      title="Player name used for joins and ranking."
                      required
                      placeholder="e.g. Caleb Williams"
                      value={formData.player}
                      onChange={(e) => setFormData({ ...formData, player: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Team</label>
                    <input
                      type="text"
                      title="Player team code or team name."
                      required
                      placeholder="e.g. USC"
                      value={formData.team}
                      onChange={(e) => setFormData({ ...formData, team: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">League</label>
                    <select
                      title="Choose NFL or NCAA for the manually entered prop."
                      value={formData.league}
                      onChange={(e) => setFormData({ ...formData, league: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="NFL">NFL</option>
                      <option value="NCAA">NCAA</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Kickoff Time (EDT)</label>
                    <input
                      type="datetime-local"
                      title="Enter the game's kickoff date and Eastern-time value."
                      value={formData.gameTime}
                      onChange={(e) => setFormData({ ...formData, gameTime: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Prop Type</label>
                    <input
                      type="text"
                      title="Prop market, such as Passing Yds, Rushing Yds, or Receptions."
                      required
                      placeholder="e.g. Passing Yds"
                      value={formData.propType}
                      onChange={(e) => setFormData({ ...formData, propType: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Sportsbook Line</label>
                    <input
                      type="number"
                      title="Exact sportsbook threshold for this prop."
                      step="0.5"
                      required
                      placeholder="e.g. 285.5"
                      value={formData.sportsbookLine}
                      onChange={(e) => setFormData({ ...formData, sportsbookLine: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  title="Validate and save this manual prop to Neon, then refresh the dashboard."
                  className="w-full mt-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 rounded-lg transition-all"
                >
                  Save & Add Prop
                </button>
              </form>
            </div>
          </div>
        )}

        {activeTab === 'help' && (
          <div className="max-w-6xl mx-auto space-y-6">
            <section className="bg-slate-900 border border-sky-500/20 rounded-xl p-6">
              <div className="flex items-center gap-3">
                <CircleHelp className="w-6 h-6 text-sky-400" />
                <div>
                  <h1 className="text-2xl font-bold text-white">CJ OMAHA Help & Workflow Guide</h1>
                  <p className="text-sm text-slate-400 mt-1">
                    Hover over any dashboard control for a short explanation. This guide covers purpose,
                    cost, data sources, and recommended use for every action.
                  </p>
                </div>
              </div>
            </section>

            <section className="bg-slate-900 border border-slate-800 rounded-xl p-6">
              <h2 className="text-lg font-bold text-white mb-4">Recommended Slate Workflow</h2>
              <ol className="list-decimal list-inside space-y-2 text-sm text-slate-300">
                <li>Select NCAA and the slate date (today in Eastern time is loaded by default). Use Today to return to it.</li>
                <li>Select one kickoff window normally, or hold Ctrl/Cmd while clicking to combine multiple windows.</li>
                <li>Choose Last 3, Last 5, or Last 10. Last 5 is the recommended balance of speed and coverage.</li>
                <li>Enter team names when you want to limit requests to a small slate.</li>
                <li>Enable DEV / Test Mode while developing or validating the UI. Odds and CFBD retrieval controls become disabled and grey.</li>
                <li>Turn DEV / Test Mode off before requesting new live props or modeling data.</li>
                <li>Use Quick Sync for lines, injuries, venue, implied totals, and kickoff weather.</li>
                <li>Use Full Modeling Sync when the entire advanced analytics dataset needs rebuilding.</li>
                <li>Review rank tooltips, Evidence, Model 3.2, Data Source, and the Data Sources & Column Legend.</li>
                <li>Download Modeling CSV plus Data Dictionary CSV for external analysis.</li>
              </ol>
            </section>

            <section className="bg-slate-900 border border-sky-500/20 rounded-xl p-6">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-white">Model Data-Source Abbreviations</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    The final dashboard column shows only sources that contributed to that exact row.
                    Hover any abbreviation for the same detail shown here.
                  </p>
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  NFL + NCAA
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(SOURCE_ABBREVIATION_DETAILS).map(([abbreviation, source]) => (
                  <article
                    key={abbreviation}
                    className="rounded-lg border border-slate-800 bg-slate-950/60 p-3"
                    title={`${source.name} — ${source.detail}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                        {abbreviation}
                      </span>
                      <span className="text-[9px] uppercase tracking-wider text-slate-500">
                        {source.sport}
                      </span>
                    </div>
                    <h3 className="mt-2 text-xs font-bold text-slate-200">{source.name}</h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {source.detail}
                    </p>
                  </article>
                ))}
              </div>
              <p className="mt-4 text-[11px] text-amber-200/70">
                A healthy feed without a player-specific row is not listed in the last column because it
                did not affect that row&apos;s score. Its complete status remains available in the rank hover audit.
              </p>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  title: 'Auto-Load Current Props',
                  body: 'Fetches current player props for the selected league/date from The Odds API, then refreshes the ranked table. The button becomes greyed out and disabled while DEV / Test Mode is on.',
                  source: 'The Odds API',
                },
                {
                  title: 'Sync NCAAF Data',
                  body: 'Runs the standard Odds, CFBD season/game-log, and ESPN injury pipeline. It is greyed out in DEV / Test Mode to prevent credit-bearing Odds and CFBD requests.',
                  source: 'Odds + CFBD + ESPN',
                },
                {
                  title: 'Quick Sync',
                  body: 'Runs a light pre-kickoff update for provider data, CFBD game lines, venue context, implied totals, and Open-Meteo weather. It does not rebuild SDV EPA or all advanced matchup tables.',
                  source: 'Odds/ESPN/CFBD + Open-Meteo',
                },
                {
                  title: 'Full Modeling Sync',
                  body: 'Rebuilds advanced CFBD team metrics, usage, recent form, hit rates, returning production, and SportsDataverse EPA/WPA/QBR. The modeling endpoint makes zero Odds requests.',
                  source: 'CFBD + SportsDataverse + Open-Meteo',
                },
                {
                  title: 'DEV / Test Mode',
                  body: 'One master safety switch replaces all individual Freeze controls. It disables and greys out paid Odds/CFBD retrieval actions while leaving stored data, filters, exports, and calculations usable. The mode survives tab refresh for up to 12 hours.',
                  source: 'Odds + CFBD',
                },
                {
                  title: 'Form: Last 3 / 5 / 10',
                  body: 'Controls the completed-game window used for rolling form. Last 5 is the default balance. Last 3 is fastest; Last 10 is most data-intensive and requires players to have ten completed games.',
                  source: 'CFBD game logs + CALC',
                },
                {
                  title: 'Download CSV',
                  body: 'Exports the standard enriched player prop, season-stat, and injury records currently stored in Neon.',
                  source: 'ODDS + CFBD + ESPN',
                },
                {
                  title: 'Download Modeling CSV',
                  body: 'Exports the complete feature matrix using exact source-prefixed names: odds_*, cfbd_*, espn_*, sdv_*, wx_*, and calc_*. This is the best file for model training or notebooks.',
                  source: 'Unified feature view',
                },
                {
                  title: 'Data Sources & Column Legend',
                  body: 'Shows the centralized registry of field definitions, source system, exact endpoint, category, description, and units. The companion Data Dictionary CSV is the portable version.',
                  source: 'DATA_DICTIONARY',
                },
                {
                  title: 'Rank and Model 3.2',
                  body: 'Rows are sorted by the weighted Model 3.2 evidence/readiness score. Hover rank for each input value, weight, point contribution, missing fields, CFBD evidence, opponent, venue, and rest. It is not a guaranteed hit probability.',
                  source: 'Engineered Feature',
                },
                {
                  title: 'Prop-specific source weighting',
                  body: 'Every player prop is scored over only the sources that can measure it. NFL excludes inapplicable NGS, team-EPA, snap, or weather feeds for kicking/defensive props; NCAAF normalizes the weighted score over applicable available components. Missing applicable evidence reduces readiness, but a source that never publishes a market cannot penalize or inflate the rank.',
                  source: 'NFL + NCAAF Model 3.2',
                },
                {
                  title: 'Direction / Win Condition',
                  body: 'Over means the player must finish above the exact line; Under means the player must finish below it. Market price is shown in American odds.',
                  source: 'The Odds API',
                },
                {
                  title: 'Search, date, slot, league, and Rank Top',
                  body: 'These are display filters only. They narrow or limit the dashboard without spending provider credits. Rank Top accepts 1–999.',
                  source: 'Local UI filters',
                },
              ].map((item) => (
                <article key={item.title} className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-sky-300">{item.source}</div>
                  <h3 className="mt-1 font-bold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{item.body}</p>
                </article>
              ))}
            </section>

            <section className="bg-slate-900 border border-slate-800 rounded-xl p-6">
              <h2 className="text-lg font-bold text-white">Provider and Cost Notes</h2>
              <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                <div className="bg-slate-950 rounded-lg p-4">
                  <div className="font-bold text-amber-300">The Odds API</div>
                  <p className="mt-2 text-slate-400">Monthly credits are consumed per event-market-region request. Freeze it while testing or when only CFBD/ESPN/weather is needed.</p>
                </div>
                <div className="bg-slate-950 rounded-lg p-4">
                  <div className="font-bold text-sky-300">CFBD</div>
                  <p className="mt-2 text-slate-400">Provides season stats, recent games, usage, ratings, team analytics, games, lines, and venues. Requests are scoped to selected slate teams.</p>
                </div>
                <div className="bg-slate-950 rounded-lg p-4">
                  <div className="font-bold text-emerald-300">ESPN / Open-Meteo / SportsDataverse</div>
                  <p className="mt-2 text-slate-400">Zero new API keys. ESPN supplies injuries, Open-Meteo supplies kickoff weather, and SportsDataverse supplies EPA/WPA/QBR.</p>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}