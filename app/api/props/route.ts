import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';

export async function GET() {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured', code: 'DATABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  try {
    await ensureAppPropsTable();

    const props = await sql`
      SELECT
        prop.*,
        COALESCE(stats.season_stats, '[]'::jsonb) AS "seasonStats",
        injury.status AS "injuryStatus",
        injury.comment AS "injuryComment",
        injury.updated_date AS "injuryUpdatedDate"
      FROM app_props prop
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(
          jsonb_build_object(
            'category', stat.category,
            'stat_type', stat.stat_type,
            'stat_value', stat.stat_value,
            'percentile', stat.percentile,
            'season', stat.season
          )
          ORDER BY stat.category, stat.stat_type
        ) AS season_stats
        FROM (
          SELECT
            source_stat.*,
            ROUND(
              PERCENT_RANK() OVER (
                PARTITION BY source_stat.season, source_stat.category, source_stat.stat_type
                ORDER BY source_stat.stat_value
              )::numeric * 100
            )::int AS percentile
          FROM ncaaf_player_stats source_stat
        ) stat
        WHERE stat.player_key = regexp_replace(
          regexp_replace(lower(prop.player), '\s+(jr|sr|ii|iii|iv)\.?$', ''),
          '[^a-z0-9]',
          '',
          'g'
        )
      ) stats ON TRUE
      LEFT JOIN LATERAL (
        SELECT status, comment, updated_date
        FROM ncaaf_injuries current_injury
        WHERE current_injury.player_key = regexp_replace(
          regexp_replace(lower(prop.player), '\s+(jr|sr|ii|iii|iv)\.?$', ''),
          '[^a-z0-9]',
          '',
          'g'
        )
        ORDER BY current_injury.updated_date DESC NULLS LAST
        LIMIT 1
      ) injury ON TRUE
      ORDER BY prop.id DESC
    `;
    return NextResponse.json(props);
  } catch (error) {
    console.error('Failed to fetch props:', error);
    return NextResponse.json({ error: 'Failed to fetch props', details: String(error) }, { status: 500 });
  }
}