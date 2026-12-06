import { readNflParquet } from './parquet';
import {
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
    latest.set(gsis ?? `${normalizeNflValue(team)}:${normalizeNflValue(name)}`, injury);
  }
  return latest;
}

export async function loadEspnNflInjuries(
  teamIds: Array<{ id: string; abbreviation: string }>,
  fetchImpl: typeof fetch = fetch,
) {
  const injuries = new Map<string, NflInjury>();
  await Promise.all(teamIds.map(async (team) => {
    const response = await fetchImpl(
      `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${encodeURIComponent(team.id)}/injuries`
    );
    if (!response.ok) return;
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
  }));
  return injuries;
}
