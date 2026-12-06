import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import {
  getOddsRefreshMode,
  setOddsRefreshMode,
  type OddsRefreshMode,
} from '@/lib/odds-refresh-mode';

async function response(mode: OddsRefreshMode) {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  const retention = await sql`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE sport_type = 'nfl')::int AS nfl,
      count(*) FILTER (WHERE sport_type = 'ncaaf')::int AS ncaaf,
      count(*) FILTER (
        WHERE model_payload -> 'nfl32' IS NOT NULL
      )::int AS nfl_model_32
    FROM app_props
  `;
  const marketRows = await sql`
    SELECT "propType", count(*)::int AS count
    FROM app_props
    GROUP BY "propType"
    ORDER BY "propType"
  `;
  return NextResponse.json({
    mode,
    retainedRows: {
      total: retention[0]?.total ?? 0,
      nfl: retention[0]?.nfl ?? 0,
      ncaaf: retention[0]?.ncaaf ?? 0,
      nflModel32: retention[0]?.nfl_model_32 ?? 0,
    },
    marketCoverage: Object.fromEntries(
      marketRows.map((row) => [String(row.propType), Number(row.count)])
    ),
  });
}

export async function GET() {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured' },
      { status: 503 },
    );
  }
  try {
    return await response(await getOddsRefreshMode());
  } catch (error) {
    console.error('Failed to load Odds refresh mode:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load Odds refresh mode' },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured' },
      { status: 503 },
    );
  }
  try {
    const body = await request.json() as { mode?: string };
    if (body.mode !== 'cached' && body.mode !== 'live') {
      return NextResponse.json(
        { error: 'mode must be cached or live' },
        { status: 400 },
      );
    }
    return await response(await setOddsRefreshMode(body.mode));
  } catch (error) {
    console.error('Failed to update Odds refresh mode:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update Odds refresh mode' },
      { status: 500 },
    );
  }
}
