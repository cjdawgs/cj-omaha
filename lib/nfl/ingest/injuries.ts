import { readNflParquet } from './parquet';
import {
  nflInteger,
  nflText,
  normalizeNflValue,
  type NflInjury,
} from '@/lib/nfl/types';

const BASE = 'https://github.com/nflverse/nflverse-data/releases/download';

const normalizeStatus = (value: string | null): NflInjury['status'] => {
  const normalized = (value ?? '').toUpperCase();
  if (normalized.includes('OUT')) return 'Out';
  if (normalized.includes('DOUBTFUL')) return 'Doubtful';
  if (normalized.includes('QUESTION')) return 'Questionable';
  if (normalized === 'DNP' || normalized.includes('DID NOT PRACTICE')) return 'DNP';
  if (normalized.includes('LIMITED')) return 'Limited';
  return 'Other';
};

export async function loadNflverseInjuries(
  season: number,
  fetchImpl: typeof fetch = fetch,
) {
  const rows = await readNflParquet(
    `${BASE}/injuries/injuries_${season}.parquet`,
    [
      'season', 'team', 'week', 'gsis_id', 'position', 'full_name',
      'report_status', 'report_primary_injury', 'practice_status',
      'practice_primary_injury',
    ],
    season,
    fetchImpl,
  );
  const latest = new Map<string, NflInjury>();
  const latestWeek = new Map<string, number>();
  for (const row of rows) {
    const gsis = nflText(row.gsis_id);
    const name = nflText(row.full_name);
    const team = nflText(row.team);
    if (!name || !team) continue;
    const injury: NflInjury = {
      gsisId: gsis,
      espnAthleteId: null,
      playerName: name,
      team,
      position: nflText(row.position),
      status: normalizeStatus(
        nflText(row.report_status) ?? nflText(row.practice_status)
      ),
      source: 'nflverse',
      note: nflText(row.report_primary_injury)
        ?? nflText(row.practice_primary_injury),
    };
    const key = gsis ?? `${normalizeNflValue(team)}:${normalizeNflValue(name)}`;
    const week = nflInteger(row.week) ?? 0;
    if (!latest.has(key) || week >= (latestWeek.get(key) ?? 0)) {
      latest.set(key, injury);
      latestWeek.set(key, week);
    }
  }
  return latest;
}

export async function loadEspnNflInjuries(
  teamIds: Array<{ id: string; abbreviation: string }>,
  fetchImpl: typeof fetch = fetch,
) {
  const injuries = new Map<string, NflInjury>();
  const failures: string[] = [];
  const results = await Promise.allSettled(teamIds.map(async (team) => {
    const response = await fetchImpl(
      `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${encodeURIComponent(team.id)}/injuries`
    );
    if (!response.ok) throw new Error(`${team.abbreviation} injuries failed with ${response.status}`);
    const payload = await response.json() as {
      injuries?: Array<{
        status?: string;
        details?: { type?: string; detail?: string };
        athlete?: {
          id?: string;
          displayName?: string;
          position?: { abbreviation?: string };
        };
      }>;
    };
    for (const item of payload.injuries ?? []) {
      const name = item.athlete?.displayName;
      if (!name) continue;
      const injury: NflInjury = {
        gsisId: null,
        espnAthleteId: nflText(item.athlete?.id),
        playerName: name,
        team: team.abbreviation,
        position: item.athlete?.position?.abbreviation ?? null,
        status: normalizeStatus(item.status ?? null),
        source: 'ESPN',
        note: item.details?.detail ?? item.details?.type ?? null,
      };
      injuries.set(
        injury.espnAthleteId
          ?? `${normalizeNflValue(team.abbreviation)}:${normalizeNflValue(name)}`,
        injury
      );
    }
    return team.id;
  }));
  for (const result of results) {
    if (result.status === 'rejected') {
      failures.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
    }
  }
  if (results.length > 0 && results.every((result) => result.status === 'rejected')) {
    throw new Error(failures.join('; '));
  }
  return injuries;
}
