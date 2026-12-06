import { NFL_32_WEATHER_DECAY } from '@/lib/nfl/models/calibration-constants';
import { averageNfl, nflNumber } from '@/lib/nfl/types';
import { getNflStadium } from '@/lib/nfl/constants/stadiums';

export interface Nfl32EnhancedWeather {
  windMph: number | null;
  gustsMph: number | null;
  tempF: number | null;
  apparentTempF: number | null;
  precipMm: number | null;
  snowfallCm: number | null;
  surfacePressureHpa: number | null;
  passingMultiplier: number;
  rushingMultiplier: number;
  kickingMultiplier: number;
  isDome: boolean;
  stadium: string;
}

export function calculateNflWeatherMultipliers(weather: Pick<
  Nfl32EnhancedWeather,
  'windMph' | 'gustsMph' | 'tempF' | 'precipMm' | 'snowfallCm' | 'isDome'
>) {
  if (weather.isDome) {
    return { passingMultiplier: 1, rushingMultiplier: 1, kickingMultiplier: 1 };
  }
  const wind = weather.windMph ?? 0;
  const gusts = weather.gustsMph ?? wind;
  const precipitation = weather.precipMm ?? 0;
  const snowfall = weather.snowfallCm ?? 0;
  const temperature = weather.tempF ?? 65;
  const passingDecay = Math.max(
    0,
    wind - NFL_32_WEATHER_DECAY.passing.windThresholdMph
  ) * NFL_32_WEATHER_DECAY.passing.windPerMph
    + Math.max(0, gusts - NFL_32_WEATHER_DECAY.passing.gustThresholdMph)
      * NFL_32_WEATHER_DECAY.passing.gustPerMph
    + precipitation * NFL_32_WEATHER_DECAY.passing.precipitationPerMm
    + snowfall * 0.018
    + Math.max(0, NFL_32_WEATHER_DECAY.passing.coldThresholdF - temperature)
      * NFL_32_WEATHER_DECAY.passing.coldPerDegree;
  const rushingDecay = Math.max(
    0,
    wind - NFL_32_WEATHER_DECAY.rushing.windThresholdMph
  ) * NFL_32_WEATHER_DECAY.rushing.windPerMph
    + precipitation * NFL_32_WEATHER_DECAY.rushing.precipitationPerMm
    + snowfall * 0.006
    + Math.max(0, NFL_32_WEATHER_DECAY.rushing.coldThresholdF - temperature)
      * NFL_32_WEATHER_DECAY.rushing.coldPerDegree;
  const kickingDecay = Math.max(
    0,
    wind - NFL_32_WEATHER_DECAY.kicking.windThresholdMph
  ) * NFL_32_WEATHER_DECAY.kicking.windPerMph
    + Math.max(0, gusts - NFL_32_WEATHER_DECAY.kicking.gustThresholdMph)
      * NFL_32_WEATHER_DECAY.kicking.gustPerMph
    + precipitation * NFL_32_WEATHER_DECAY.kicking.precipitationPerMm
    + snowfall * 0.025;
  return {
    passingMultiplier: Math.max(0.75, 1 - passingDecay),
    rushingMultiplier: Math.max(0.86, 1 - rushingDecay),
    kickingMultiplier: Math.max(0.72, 1 - kickingDecay),
  };
}

export async function loadNflKickoffWeather(
  homeTeam: string,
  kickoff: string | Date,
  roof: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<Nfl32EnhancedWeather> {
  const stadium = getNflStadium(homeTeam);
  if (!stadium) throw new Error(`No stadium mapping for ${homeTeam}`);
  const kickoffMs = kickoff instanceof Date ? kickoff.getTime() : Date.parse(kickoff);
  if (!Number.isFinite(kickoffMs)) throw new Error(`Invalid kickoff time: ${String(kickoff)}`);
  const kickoffIso = new Date(kickoffMs).toISOString();
  const closedRoof = ['dome', 'closed', 'indoor'].includes((roof ?? '').toLowerCase());
  if (stadium.isDome || closedRoof) {
    return {
      windMph: null,
      gustsMph: null,
      tempF: null,
      apparentTempF: null,
      precipMm: null,
      snowfallCm: null,
      surfacePressureHpa: null,
      passingMultiplier: 1,
      rushingMultiplier: 1,
      kickingMultiplier: 1,
      isDome: true,
      stadium: stadium.name,
    };
  }
  const kickoffDate = kickoffIso.slice(0, 10);
  const isHistorical = kickoffDate < new Date().toISOString().slice(0, 10);
  const response = await fetchImpl(
    (isHistorical
      ? 'https://archive-api.open-meteo.com/v1/archive'
      : 'https://api.open-meteo.com/v1/forecast')
    + `?latitude=${stadium.lat}&longitude=${stadium.lon}`
    + '&hourly=temperature_2m,apparent_temperature,precipitation,snowfall,wind_speed_10m,wind_gusts_10m,surface_pressure'
    + '&wind_speed_unit=mph&temperature_unit=fahrenheit&timezone=UTC'
    + (isHistorical ? `&start_date=${kickoffDate}&end_date=${kickoffDate}` : '')
  );
  if (!response.ok) throw new Error(`Open-Meteo failed with ${response.status}`);
  const payload = await response.json() as { hourly?: Record<string, unknown[]> };
  const hourly = payload.hourly ?? {};
  const times = (hourly.time ?? []).map(String);
  let start = 0;
  let distance = Number.POSITIVE_INFINITY;
  times.forEach((time, index) => {
    const currentDistance = Math.abs(Date.parse(`${time}Z`) - kickoffMs);
    if (currentDistance < distance) {
      distance = currentDistance;
      start = index;
    }
  });
  const mean = (name: string) => averageNfl(
    (hourly[name] ?? []).slice(start, start + 3).map(nflNumber)
  );
  const base = {
    windMph: mean('wind_speed_10m'),
    gustsMph: mean('wind_gusts_10m'),
    tempF: mean('temperature_2m'),
    apparentTempF: mean('apparent_temperature'),
    precipMm: mean('precipitation'),
    snowfallCm: mean('snowfall'),
    surfacePressureHpa: mean('surface_pressure'),
    isDome: false,
    stadium: stadium.name,
  };
  return {
    ...base,
    ...calculateNflWeatherMultipliers(base),
  };
}
