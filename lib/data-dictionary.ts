export interface DataDictionaryEntry {
  column_name: string;
  source_system: string;
  upstream_endpoint_or_method: string;
  section_category: string;
  description: string;
  units: string;
}

export const DATA_DICTIONARY: DataDictionaryEntry[] = [
  { column_name: 'player_name', source_system: 'Source-neutral identifier', upstream_endpoint_or_method: 'Normalized across upstream providers', section_category: 'Identifiers', description: 'Display name supplied by the matching player source', units: 'text' },
  { column_name: 'player_key', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'normalize_player_key(player_name)', section_category: 'Identifiers', description: 'Normalized player join key shared across sources', units: 'normalized text' },
  { column_name: 'team_key', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'normalize_player_key(team)', section_category: 'Identifiers', description: 'Normalized team join key', units: 'normalized text' },
  { column_name: 'odds_game_id', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/americanfootball_ncaaf/events', section_category: 'Market Lines', description: 'Odds provider event identifier', units: 'identifier' },
  { column_name: 'odds_bookmaker', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/{sport}/events/{eventId}/odds', section_category: 'Market Lines', description: 'Sportsbook offering the line', units: 'text' },
  { column_name: 'odds_market', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/{sport}/events/{eventId}/odds', section_category: 'Market Lines', description: 'Player prop market key', units: 'market key' },
  { column_name: 'odds_selection', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/{sport}/events/{eventId}/odds', section_category: 'Market Lines', description: 'Over, Under, or outcome selection', units: 'text' },
  { column_name: 'odds_line', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/{sport}/events/{eventId}/odds', section_category: 'Market Lines', description: 'Published player prop threshold', units: 'yards, receptions, TDs' },
  { column_name: 'odds_price', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/{sport}/events/{eventId}/odds', section_category: 'Market Lines', description: 'American odds price', units: 'American odds' },
  { column_name: 'odds_commence_time', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/americanfootball_ncaaf/events', section_category: 'Market Lines', description: 'Scheduled kickoff timestamp', units: 'UTC timestamp' },
  { column_name: 'espn_injury_status', source_system: 'ESPN Public API', upstream_endpoint_or_method: 'GET https://site.api.espn.com/apis/site/v2/sports/football/college-football/injuries', section_category: 'Injury & Availability', description: 'Latest public player availability status', units: 'status text' },
  { column_name: 'espn_injury_comment', source_system: 'ESPN Public API', upstream_endpoint_or_method: 'GET /apis/site/v2/sports/football/college-football/injuries', section_category: 'Injury & Availability', description: 'Public injury report summary', units: 'text' },
  ...teamMetricDefinitions(),
  ...playerMetricDefinitions(),
  { column_name: 'cfbd_spread', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /lines?year={year}&team={team}', section_category: 'Game Environment & Weather', description: 'Published home-team spread', units: 'points' },
  { column_name: 'cfbd_over_under', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /lines?year={year}&team={team}', section_category: 'Game Environment & Weather', description: 'Published total points line', units: 'points' },
  { column_name: 'cfbd_home_win_prob', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /games?year={year}&team={team}', section_category: 'Game Environment & Weather', description: 'Pregame home-team win probability', units: '0-1 probability' },
  { column_name: 'cfbd_venue_name', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /games?year={year}&team={team}', section_category: 'Game Environment & Weather', description: 'Scheduled stadium', units: 'text' },
  { column_name: 'cfbd_is_indoor', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /venues', section_category: 'Game Environment & Weather', description: 'Indoor venue flag', units: 'boolean' },
  { column_name: 'cfbd_game_id', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /games?year={year}&team={team}', section_category: 'Game Environment & Weather', description: 'CFBD game identifier linked to the Odds event', units: 'identifier' },
  { column_name: 'cfbd_latitude', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /venues', section_category: 'Game Environment & Weather', description: 'Venue latitude used for weather lookup', units: 'degrees latitude' },
  { column_name: 'cfbd_longitude', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /venues', section_category: 'Game Environment & Weather', description: 'Venue longitude used for weather lookup', units: 'degrees longitude' },
  { column_name: 'cfbd_opp_def_ppa', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /stats/season/advanced?year={year}&team={opponent}', section_category: 'Opponent Matchup Defense', description: 'Opponent defensive predicted points added', units: 'PPA/play' },
  { column_name: 'cfbd_opp_def_pass_ppa', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /stats/season/advanced?year={year}&team={opponent}', section_category: 'Opponent Matchup Defense', description: 'Opponent defensive passing PPA', units: 'PPA/play' },
  { column_name: 'cfbd_opp_def_rush_ppa', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /stats/season/advanced?year={year}&team={opponent}', section_category: 'Opponent Matchup Defense', description: 'Opponent defensive rushing PPA', units: 'PPA/play' },
  { column_name: 'cfbd_opp_def_success_rate', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /stats/season/advanced?year={year}&team={opponent}', section_category: 'Opponent Matchup Defense', description: 'Opponent defensive success rate', units: 'rate' },
  { column_name: 'cfbd_opp_def_havoc_total', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /stats/season/advanced?year={year}&team={opponent}', section_category: 'Opponent Matchup Defense', description: 'Opponent total defensive havoc', units: 'rate' },
  { column_name: 'cfbd_opp_def_stuff_rate', source_system: 'CollegeFootballData', upstream_endpoint_or_method: 'GET /stats/season/advanced?year={year}&team={opponent}', section_category: 'Opponent Matchup Defense', description: 'Opponent run-stuff rate', units: 'rate' },
  { column_name: 'wx_temp_f', source_system: 'Open-Meteo', upstream_endpoint_or_method: 'GET /v1/forecast?latitude=&longitude=&hourly=temperature_2m', section_category: 'Game Environment & Weather', description: 'Kickoff-hour air temperature', units: 'degrees Fahrenheit' },
  { column_name: 'wx_wind_speed_mph', source_system: 'Open-Meteo', upstream_endpoint_or_method: 'GET /v1/forecast?hourly=wind_speed_10m', section_category: 'Game Environment & Weather', description: 'Kickoff-hour sustained wind', units: 'mph' },
  { column_name: 'wx_wind_gusts_mph', source_system: 'Open-Meteo', upstream_endpoint_or_method: 'GET /v1/forecast?hourly=wind_gusts_10m', section_category: 'Game Environment & Weather', description: 'Kickoff-hour wind gusts', units: 'mph' },
  { column_name: 'wx_precip_prob_pct', source_system: 'Open-Meteo', upstream_endpoint_or_method: 'GET /v1/forecast?hourly=precipitation_probability', section_category: 'Game Environment & Weather', description: 'Kickoff-hour precipitation probability', units: 'percent' },
  { column_name: 'sdv_epa_per_play', source_system: 'SportsDataverse', upstream_endpoint_or_method: 'cfbfastR-cfb-data/cfb/player_box/parquet/player_box_{season}.parquet', section_category: 'Player Usage & Form', description: 'Player expected points added per play', units: 'EPA/play' },
  { column_name: 'sdv_total_epa', source_system: 'SportsDataverse', upstream_endpoint_or_method: 'cfbfastR-cfb-data/cfb/player_box/parquet/player_box_{season}.parquet', section_category: 'Player Usage & Form', description: 'Player total expected points added', units: 'EPA' },
  { column_name: 'sdv_wpa', source_system: 'SportsDataverse', upstream_endpoint_or_method: 'cfbfastR-cfb-data/cfb/player_box/parquet/player_box_{season}.parquet', section_category: 'Player Usage & Form', description: 'Player win probability added', units: 'WPA' },
  { column_name: 'sdv_qbr', source_system: 'SportsDataverse', upstream_endpoint_or_method: 'cfbfastR-cfb-data/cfb/player_box/parquet/player_box_{season}.parquet', section_category: 'Player Usage & Form', description: 'SportsDataverse/ESPN quarterback rating', units: 'QBR' },
  { column_name: 'calc_home_implied_total', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'formula: (over_under / 2) - (spread / 2)', section_category: 'Model Edge', description: 'Home team implied scoring total', units: 'points' },
  { column_name: 'calc_away_implied_total', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'formula: (over_under / 2) + (spread / 2)', section_category: 'Model Edge', description: 'Away team implied scoring total', units: 'points' },
  { column_name: 'calc_high_wind_flag', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'formula: wx_wind_speed_mph >= 15', section_category: 'Game Environment & Weather', description: 'High-wind flag', units: 'boolean' },
  { column_name: 'calc_model_edge_delta', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'formula: calc_l3_avg_stat - odds_line', section_category: 'Model Edge', description: 'Recent-form edge versus exact line', units: 'stat units' },
  { column_name: 'calc_season_edge_delta', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'formula: calc_season_avg_stat - odds_line', section_category: 'Model Edge', description: 'Season-average edge versus exact line', units: 'stat units' },
  { column_name: 'espn_injury_updated_date', source_system: 'ESPN Public API', upstream_endpoint_or_method: 'GET /apis/site/v2/sports/football/college-football/injuries', section_category: 'Injury & Availability', description: 'Timestamp of the latest injury report', units: 'timestamp' },
  { column_name: 'meta_source', source_system: 'Source-neutral metadata', upstream_endpoint_or_method: 'Sync pipeline metadata', section_category: 'Identifiers', description: 'Primary upstream source label for a model row', units: 'text' },
  { column_name: 'meta_wx_source', source_system: 'Source-neutral metadata', upstream_endpoint_or_method: 'Weather sync metadata', section_category: 'Game Environment & Weather', description: 'Weather provider label', units: 'text' },
  { column_name: 'meta_sdv_source', source_system: 'Source-neutral metadata', upstream_endpoint_or_method: 'SportsDataverse sync metadata', section_category: 'Player Usage & Form', description: 'SportsDataverse provider label', units: 'text' },
  { column_name: 'meta_synced_at', source_system: 'Source-neutral metadata', upstream_endpoint_or_method: 'Sync pipeline timestamp', section_category: 'Identifiers', description: 'Last source refresh timestamp', units: 'timestamp' },
  { column_name: 'odds_record_id', source_system: 'The Odds API', upstream_endpoint_or_method: 'Derived from event/bookmaker/market/player/selection', section_category: 'Market Lines', description: 'Unique modeling-record identifier', units: 'identifier' },
  { column_name: 'odds_matchup', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/americanfootball_ncaaf/events', section_category: 'Market Lines', description: 'Away-at-home game matchup', units: 'text' },
  { column_name: 'home_team_key', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'normalize_player_key(cfbd_home_team)', section_category: 'Identifiers', description: 'Normalized home-team join key', units: 'normalized text' },
  { column_name: 'away_team_key', source_system: 'Engineered Feature', upstream_endpoint_or_method: 'normalize_player_key(cfbd_away_team)', section_category: 'Identifiers', description: 'Normalized away-team join key', units: 'normalized text' },
  { column_name: 'season', source_system: 'Source-neutral identifier', upstream_endpoint_or_method: 'Scope supplied to the sync pipeline', section_category: 'Identifiers', description: 'College football season year', units: 'year' },
  { column_name: 'prop_market', source_system: 'The Odds API', upstream_endpoint_or_method: 'GET /v4/sports/{sport}/events/{eventId}/odds', section_category: 'Market Lines', description: 'Player prop market key used as a modeling partition', units: 'market key' },
];

function teamMetricDefinitions(): DataDictionaryEntry[] {
  const fields = ['off_ppa', 'def_ppa', 'off_pass_ppa', 'def_pass_ppa', 'off_rush_ppa', 'def_rush_ppa', 'off_success_rate', 'def_success_rate', 'def_havoc_total', 'def_stuff_rate', 'explosiveness', 'pace_plays_per_game', 'sp_plus_rating', 'fpi_rating', 'talent_composite'];
  return fields.map((field) => ({
    column_name: `cfbd_${field}`,
    source_system: 'CollegeFootballData',
    upstream_endpoint_or_method: field.includes('sp_plus') || field.includes('fpi')
      ? 'GET /ratings/{year}?{sp|fpi}'
      : field.includes('talent')
        ? 'GET /talent?year={year}'
        : 'GET /stats/season/advanced?year={year}',
    section_category: 'Opponent Matchup Defense',
    description: `CollegeFootballData ${field.replaceAll('_', ' ')}`,
    units: field.includes('rate') ? 'rate' : field.includes('pace') ? 'plays/game' : 'model points or rating',
  }));
}

function playerMetricDefinitions(): DataDictionaryEntry[] {
  return [
    ['cfbd_usage_overall', 'GET /player/usage?year={year}', 'Overall player usage share', 'percent'],
    ['cfbd_usage_pass', 'GET /player/usage?year={year}', 'Passing-down player usage share', 'percent'],
    ['cfbd_usage_rush', 'GET /player/usage?year={year}', 'Rushing player usage share', 'percent'],
    ['cfbd_usage_third_down', 'GET /player/usage?year={year}', 'Third-down usage share', 'percent'],
    ['cfbd_returning_ppa_pct', 'GET /player/returning?year={year}', 'Returning production based on PPA', 'percent'],
    ['calc_l3_avg_stat', 'Engineered over last three completed weeks', 'Relevant prop stat average over last three games', 'stat units/game'],
    ['calc_season_avg_stat', 'Engineered over season player stats', 'Relevant prop stat season average', 'stat units/game'],
    ['calc_season_hit_rate_vs_line', 'Engineered over player game logs versus current line', 'Share of games beating or staying below line by direction', '0-1 rate'],
  ].map(([column_name, endpoint, description, units]) => ({
    column_name,
    source_system: column_name.startsWith('cfbd_') ? 'CollegeFootballData' : 'Engineered Feature',
    upstream_endpoint_or_method: endpoint,
    section_category: 'Player Usage & Form',
    description,
    units,
  }));
}

export const DATA_DICTIONARY_BY_COLUMN = new Map(
  DATA_DICTIONARY.map((entry) => [entry.column_name, entry])
);

export function dataDictionaryCsv(): string {
  const headers = [
    'column_name',
    'source_system',
    'upstream_endpoint_or_method',
    'section_category',
    'description',
    'units',
  ] as const;
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return [
    headers.join(','),
    ...DATA_DICTIONARY.map((entry) =>
      headers.map((header) => quote(entry[header])).join(',')
    ),
  ].join('\r\n');
}
