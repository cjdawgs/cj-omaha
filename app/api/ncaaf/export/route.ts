import { getEnrichedNcaafProps } from '@/lib/ncaaf-data-sync';

function csvValue(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET() {
  try {
    const rows = await getEnrichedNcaafProps();
    const headers = [
      'record_id',
      'fetched_at',
      'game_id',
      'matchup',
      'commence_time',
      'bookmaker',
      'player_name',
      'player_key',
      'market',
      'selection',
      'line',
      'odds',
      'injury_status',
      'injury_comment',
      'injury_updated_date',
      'season_stats',
    ];
    const csv = [
      headers.join(','),
      ...rows.map((row) =>
        headers.map((header) => {
          const value = row[header as keyof typeof row];
          return csvValue(header === 'season_stats' ? JSON.stringify(value) : value);
        }).join(',')
      ),
    ].join('\r\n');

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="cj-omaha-ncaaf-props.csv"',
      },
    });
  } catch (error) {
    console.error('Failed to export enriched NCAAF props:', error);
    return Response.json(
      { error: error instanceof Error ? error.message : 'Failed to export NCAAF props' },
      { status: 500 }
    );
  }
}
