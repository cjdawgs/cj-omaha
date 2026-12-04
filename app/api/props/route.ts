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
      WITH stat_percentiles AS MATERIALIZED (
        SELECT
          source_stat.*,
          ROUND(
            PERCENT_RANK() OVER (
              PARTITION BY source_stat.season, source_stat.category, source_stat.stat_type
              ORDER BY source_stat.stat_value
            )::numeric * 100
          )::int AS percentile
        FROM ncaaf_player_stats source_stat
      ),
      season_profiles AS MATERIALIZED (
        SELECT
          player_key,
          jsonb_agg(
            jsonb_build_object(
              'category', category,
              'stat_type', stat_type,
              'stat_value', stat_value,
              'percentile', percentile,
              'season', season
            )
            ORDER BY category, stat_type
          ) AS season_stats
        FROM stat_percentiles
        GROUP BY player_key
      ),
      normalized_props AS MATERIALIZED (
        SELECT
          prop.*,
          regexp_replace(
            regexp_replace(lower(prop.player), '\s+(jr|sr|ii|iii|iv)\.?$', ''),
            '[^a-z0-9]',
            '',
            'g'
          ) AS normalized_player_key
        FROM app_props prop
      )
      SELECT
        prop.*,
        COALESCE(stats.season_stats, '[]'::jsonb) AS "seasonStats",
        injury.status AS "injuryStatus",
        injury.comment AS "injuryComment",
        injury.updated_date AS "injuryUpdatedDate"
      FROM normalized_props prop
      LEFT JOIN season_profiles stats
        ON stats.player_key = prop.normalized_player_key
      LEFT JOIN LATERAL (
        SELECT status, comment, updated_date
        FROM ncaaf_injuries current_injury
        WHERE current_injury.player_key = prop.normalized_player_key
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