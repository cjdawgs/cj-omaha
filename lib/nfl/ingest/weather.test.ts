import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateWeatherMultiplier,
  summarizeThreeHourWeather,
} from '@/lib/services/nfl-props-ingest';
import { loadNflKickoffWeather } from './weather';

test('loads kickoff weather when the database timestamp is a Date', async () => {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    requests.push(String(input));
    return new Response(JSON.stringify({
      hourly: {
        time: ['2026-12-06T18:00:00', '2026-12-06T19:00:00', '2026-12-06T20:00:00'],
        temperature_2m: [42, 43, 44],
        apparent_temperature: [38, 39, 40],
        precipitation: [0, 0.1, 0.2],
        snowfall: [0, 0, 0],
        wind_speed_10m: [8, 9, 10],
        wind_gusts_10m: [12, 13, 14],
        surface_pressure: [980, 980, 980],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const weather = await loadNflKickoffWeather(
    'KC',
    new Date('2026-12-06T18:30:00Z'),
    'open',
    fetchImpl,
  );

  assert.equal(requests.length, 1);
  assert.equal(weather.stadium, 'GEHA Field at Arrowhead Stadium');
  assert.equal(weather.tempF, 43);
});

test('calculates a stronger passing weather penalty outdoors', () => {
  const weather = {
    windMph: 22,
    gustsMph: 31,
    tempF: 28,
    precipMm: 2,
    isDome: false,
  };
  assert.ok(calculateWeatherMultiplier('Passing Yds', weather) < 0.9);
  assert.ok(
    calculateWeatherMultiplier('Rushing Yds', weather)
      > calculateWeatherMultiplier('Passing Yds', weather)
  );
  assert.equal(calculateWeatherMultiplier('Passing Yds', {
    ...weather,
    isDome: true,
  }), 1);
});

test('averages the three-hour kickoff weather window', () => {
  const weather = summarizeThreeHourWeather({
    time: [
      '2026-12-06T16:00:00',
      '2026-12-06T17:00:00',
      '2026-12-06T18:00:00',
      '2026-12-06T19:00:00',
    ],
    temperature_2m: [50, 52, 54, 56],
    precipitation: [0, 0.2, 0.4, 2],
    wind_speed_10m: [10, 12, 14, 30],
    wind_gusts_10m: [14, 16, 18, 40],
  }, '2026-12-06T17:15:00Z', 'Test Stadium', false);
  assert.equal(weather.tempF, (52 + 54 + 56) / 3);
  assert.equal(weather.windMph, (12 + 14 + 30) / 3);
  assert.equal(weather.gustsMph, (16 + 18 + 40) / 3);
  assert.ok(weather.weatherMultiplier > 0 && weather.weatherMultiplier <= 1);
});
