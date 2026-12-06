import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calcImpliedTotals,
  isHighWind,
  kickoffWeather,
  mapSportsDataverseRow,
  modelingFeaturesCsv,
} from './ncaaf-modeling-sync';
import {
  DATA_DICTIONARY,
  DATA_DICTIONARY_BY_COLUMN,
  dataDictionaryCsv,
} from './data-dictionary';
import { calculateNcaaModel3_2 } from './ncaa-model';

test('model score is normalized over applicable player-prop inputs', () => {
  const oneSource = calculateNcaaModel3_2({
    season: 80,
    exactLineVerified: true,
    injuryStatusVerified: false,
    weatherVerified: false,
    matchupVerified: false,
    roleVerified: false,
  });
  const equivalentSignals = calculateNcaaModel3_2({
    season: 80,
    marketLineValue: 80,
    exactLineVerified: true,
    injuryStatusVerified: false,
    weatherVerified: false,
    matchupVerified: false,
    roleVerified: false,
  });
  assert.equal(oneSource.modelScore, 80);
  assert.equal(equivalentSignals.modelScore, 80);
  assert.ok(oneSource.componentDetails.filter((item) => item.status === 'missing')
    .every((item) => item.weight === 0 && item.points === 0));
});

test('calculates implied totals and high-wind flag', () => {
  assert.deepEqual(calcImpliedTotals(-3.5, 54.5), {
    home: 29,
    away: 25.5,
  });
  assert.equal(isHighWind(14.9), 0);
  assert.equal(isHighWind(15), 1);
  assert.equal(isHighWind(null), null);
});

test('maps mocked Open-Meteo kickoff weather by hour', () => {
  const result = kickoffWeather({
    time: ['2026-12-04T17:00', '2026-12-04T18:00'],
    temperature_2m: [52, 48],
    wind_speed_10m: [8.2, 16.4],
    wind_gusts_10m: [12, 24],
    precipitation_probability: [5, 30],
  }, '2026-12-04T18:34:00Z');
  assert.deepEqual(result, {
    temp: 48,
    wind: 16.4,
    gusts: 24,
    precip: 30,
  });
});

test('maps mocked SportsDataverse player efficiency with source fields', () => {
  assert.deepEqual(mapSportsDataverseRow({
    player_name: 'D.J. Smith Jr.',
    epa_per_play: 0.24,
    total_epa: 18.7,
    wpa: 1.2,
    qbr: 81.4,
  }), {
    player_key: 'djsmith',
    sdv_epa_per_play: 0.24,
    sdv_total_epa: 18.7,
    sdv_wpa: 1.2,
    sdv_qbr: 81.4,
  });
});

test('data dictionary exposes exact source-prefixed provenance and CSV', () => {
  assert.equal(
    DATA_DICTIONARY_BY_COLUMN.get('cfbd_def_pass_ppa')?.source_system,
    'CollegeFootballData'
  );
  assert.equal(
    DATA_DICTIONARY_BY_COLUMN.get('wx_wind_speed_mph')?.source_system,
    'Open-Meteo'
  );
  assert.ok(DATA_DICTIONARY.every((entry) =>
    /^(odds_|cfbd_|espn_|sdv_|wx_|calc_|meta_|player_|team_key|home_team_key|away_team_key|season|prop_market)/.test(entry.column_name)
  ));
  const csv = dataDictionaryCsv();
  assert.match(csv, /"wx_wind_speed_mph"/);
  assert.match(csv, /"SportsDataverse"/);
});

test('modeling CSV preserves source-prefixed joined fields and formulas', () => {
  const csv = modelingFeaturesCsv([{
    odds_line: 25.5,
    cfbd_usage_overall: 0.41,
    espn_injury_status: 'Out',
    sdv_total_epa: 18.2,
    wx_wind_speed_mph: 16.4,
    calc_model_edge_delta: 3.1,
  }]);
  assert.match(csv, /^odds_line,cfbd_usage_overall,espn_injury_status/);
  assert.match(csv, /"16.4"/);
  assert.match(csv, /"3.1"/);
});
