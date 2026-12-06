export interface PropMarketDefinition {
  key: string;
  propType: string;
  position: string;
  statField:
    | 'passingTds'
    | 'passingInterceptions'
    | 'fieldGoalsMade'
    | 'kickingPoints'
    | 'tackles'
    | 'sacks'
    | 'defensiveInterceptions'
    | 'targets'
    | 'punts'
    | 'puntYards'
    | 'puntAverage'
    | 'longestPunt';
  variance: number;
}

export const NFL_SPECIALTY_MARKETS: PropMarketDefinition[] = [
  {
    key: 'player_reception_targets',
    propType: 'Receiving Targets',
    position: 'WR',
    statField: 'targets',
    variance: 0.42,
  },
  {
    key: 'player_pass_interceptions',
    propType: 'Pass Interceptions',
    position: 'QB',
    statField: 'passingInterceptions',
    variance: 0.65,
  },
  {
    key: 'player_field_goals',
    propType: 'Field Goals Made',
    position: 'K',
    statField: 'fieldGoalsMade',
    variance: 0.55,
  },
  {
    key: 'player_kicking_points',
    propType: 'Kicking Points',
    position: 'K',
    statField: 'kickingPoints',
    variance: 0.42,
  },
  {
    key: 'player_punts',
    propType: 'Punts',
    position: 'P',
    statField: 'punts',
    variance: 0.32,
  },
  {
    key: 'player_punt_yards',
    propType: 'Punt Yards',
    position: 'P',
    statField: 'puntYards',
    variance: 0.3,
  },
  {
    key: 'player_punt_average',
    propType: 'Punt Average',
    position: 'P',
    statField: 'puntAverage',
    variance: 0.25,
  },
  {
    key: 'player_longest_punt',
    propType: 'Longest Punt',
    position: 'P',
    statField: 'longestPunt',
    variance: 0.38,
  },
  {
    key: 'player_tackles_assists',
    propType: 'Tackles + Assists',
    position: 'DEF',
    statField: 'tackles',
    variance: 0.38,
  },
  {
    key: 'player_sacks',
    propType: 'Sacks',
    position: 'DEF',
    statField: 'sacks',
    variance: 0.8,
  },
  {
    key: 'player_interceptions',
    propType: 'Defensive Interceptions',
    position: 'DEF',
    statField: 'defensiveInterceptions',
    variance: 1,
  },
];

export const NFL_SPECIALTY_MARKET_BY_KEY = new Map(
  NFL_SPECIALTY_MARKETS.map((market) => [market.key, market]),
);

export const NFL_SPECIALTY_MARKET_BY_PROP = new Map(
  NFL_SPECIALTY_MARKETS.map((market) => [market.propType, market]),
);
