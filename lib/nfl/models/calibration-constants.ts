export const NFL_32_VARIANCE = {
  'Passing Yds': 0.3,
  'Passing TDs': 0.62,
  'Pass Attempts': 0.24,
  'Pass Completions': 0.27,
  'Rushing Yds': 0.42,
  'Receiving Yds': 0.38,
  Receptions: 0.3,
  'Pass Interceptions': 0.65,
  'Field Goals Made': 0.55,
  'Kicking Points': 0.42,
  'Tackles + Assists': 0.38,
  Sacks: 0.8,
  'Defensive Interceptions': 1,
  Punts: 0.32,
  'Punt Yards': 0.3,
  'Punt Average': 0.25,
  'Longest Punt': 0.38,
} as const;

export const NFL_32_WEATHER_DECAY = {
  passing: {
    windThresholdMph: 10,
    windPerMph: 0.009,
    gustThresholdMph: 18,
    gustPerMph: 0.004,
    precipitationPerMm: 0.02,
    coldThresholdF: 35,
    coldPerDegree: 0.002,
  },
  rushing: {
    windThresholdMph: 18,
    windPerMph: 0.0025,
    precipitationPerMm: 0.008,
    coldThresholdF: 35,
    coldPerDegree: 0.001,
  },
  kicking: {
    windThresholdMph: 8,
    windPerMph: 0.012,
    gustThresholdMph: 16,
    gustPerMph: 0.005,
    precipitationPerMm: 0.015,
  },
} as const;

export const NFL_32_ROUTE_PRESSURE_CALIBRATION = {
  pressure: { low: 1.04, average: 1, high: 0.94 },
  routeDepth: { short: 1.025, intermediate: 1, deep: 0.965 },
  routeTree: { quick: 1.025, intermediate: 1.015, vertical: 0.985 },
} as const;
