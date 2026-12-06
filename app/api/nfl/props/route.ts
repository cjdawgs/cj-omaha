import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';

export async function GET(request: Request) {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured', code: 'DATABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }
  const date = new URL(request.url).searchParams.get('date');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'date must use YYYY-MM-DD format' }, { status: 400 });
  }
  try {
    await ensureAppPropsTable();
    const props = await sql`
      SELECT
        prop.*,
        prop.model_payload -> 'nfl32' AS "nflModel32",
        prop.model_payload -> 'nfl32' -> 'dataSources' AS "dataSources",
        (prop.model_payload -> 'nfl32' -> 'projection' ->> 'confidenceScore')::numeric
          AS "confidenceScore",
        prop.model_payload -> 'nfl32' -> 'projection' ->> 'confidenceTier'
          AS "confidenceTier"
      FROM app_props prop
      WHERE prop.sport_type = 'nfl'
        AND (
          ${date === null}::boolean
          OR prop.game_date = ${date}::date
        )
      ORDER BY
        COALESCE(
          (prop.model_payload -> 'nfl32' -> 'projection' ->> 'confidenceScore')::numeric,
          0
        ) DESC,
        prop.id DESC
    `;
    return NextResponse.json(props);
  } catch (error) {
    console.error('Failed to load NFL props:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load NFL props' },
      { status: 500 }
    );
  }
}
