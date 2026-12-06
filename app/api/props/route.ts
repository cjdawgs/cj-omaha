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

  try {
    await ensureAppPropsTable();
    const league = new URL(request.url).searchParams.get('league')?.toUpperCase();
    const sportType = league === 'NFL'
      ? 'nfl'
      : league === 'NCAA'
        ? 'ncaaf'
        : null;
    const date = new URL(request.url).searchParams.get('date');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { error: 'date must use YYYY-MM-DD format' },
        { status: 400 }
      );
    }

    const props = await sql`
      WITH normalized_props AS MATERIALIZED (
        SELECT
          prop.*,
          prop.model_payload -> 'nfl32' AS "nflModel32",
          regexp_replace(
            regexp_replace(lower(prop.player), '\s+(jr|sr|ii|iii|iv)\.?$', ''),
            '[^a-z0-9]',
            '',
            'g'
          ) AS normalized_player_key
        FROM app_props prop
        WHERE (
          ${sportType === null}::boolean
          OR prop.sport_type = ${sportType}
        )
          AND (
            ${date === null}::boolean
            OR prop.game_date = ${date}::date
          )
      ),
      season_stat_inputs AS MATERIALIZED (
        SELECT
          player_key,
          season,
          category,
          stat_type,
          stat_value
        FROM ncaaf_player_stats
      ),
      base_game_stats AS MATERIALIZED (
        SELECT
          game_stat.player_key,
          game_stat.season,
          game_stat.category,
          game_stat.stat_type,
          MAX(game_stat.game_id) AS game_id,
          MAX(game_stat.stat_value) AS stat_value,
          MAX(game_stat.week) AS week,
          MAX(COALESCE(game_stat.game_date, game.start_date::date)) AS game_date
        FROM ncaaf_player_game_stats game_stat
        LEFT JOIN ncaaf_games game ON game.game_id = game_stat.game_id
        WHERE game_stat.category IN ('passing', 'rushing', 'receiving')
        GROUP BY
          game_stat.player_key,
          game_stat.season,
          game_stat.category,
          game_stat.stat_type,
          game_stat.week
      ),
      ranked_game_stats AS MATERIALIZED (
        SELECT
          game_stat.player_key,
          game_stat.season,
          game_stat.category,
          game_stat.stat_type,
          game_stat.stat_value,
          ROW_NUMBER() OVER (
            PARTITION BY game_stat.player_key, game_stat.category, game_stat.stat_type
            ORDER BY game_stat.game_date DESC, game_stat.week DESC, game_stat.game_id DESC
          ) AS game_rank
        FROM base_game_stats game_stat
      ),
      recent_stat_inputs AS MATERIALIZED (
        SELECT player_key, season, 'recent3'::text AS category,
          (category || ':' || stat_type) AS stat_type,
          AVG(stat_value) FILTER (WHERE game_rank <= 3) AS stat_value
        FROM ranked_game_stats
        GROUP BY player_key, season, ranked_game_stats.category, ranked_game_stats.stat_type
        HAVING COUNT(*) FILTER (WHERE game_rank <= 3) >= 3
        UNION ALL
        SELECT player_key, season, 'recent5'::text AS category,
          (category || ':' || stat_type) AS stat_type,
          AVG(stat_value) FILTER (WHERE game_rank <= 5) AS stat_value
        FROM ranked_game_stats
        GROUP BY player_key, season, ranked_game_stats.category, ranked_game_stats.stat_type
        HAVING COUNT(*) FILTER (WHERE game_rank <= 5) >= 5
        UNION ALL
        SELECT player_key, season, 'recent10'::text AS category,
          (category || ':' || stat_type) AS stat_type,
          AVG(stat_value) FILTER (WHERE game_rank <= 10) AS stat_value
        FROM ranked_game_stats
        GROUP BY player_key, season, ranked_game_stats.category, ranked_game_stats.stat_type
        HAVING COUNT(*) FILTER (WHERE game_rank <= 10) >= 10
      ),
      as_of_ranked_game_stats AS MATERIALIZED (
        SELECT
          prop.external_id,
          (prop."gameTime" AT TIME ZONE 'America/New_York')::date AS slate_date,
          game_stat.player_key,
          game_stat.season,
          game_stat.category,
          game_stat.stat_type,
          game_stat.stat_value,
          ROW_NUMBER() OVER (
            PARTITION BY
              prop.external_id,
              game_stat.category,
              game_stat.stat_type
            ORDER BY game_stat.game_date DESC, game_stat.week DESC, game_stat.game_id DESC
          ) AS game_rank
        FROM normalized_props prop
        JOIN base_game_stats game_stat
          ON game_stat.player_key = prop.normalized_player_key
          AND game_stat.game_date < (
            prop."gameTime" AT TIME ZONE 'America/New_York'
          )::date
      ),
      as_of_stat_inputs AS MATERIALIZED (
        SELECT external_id, slate_date, season, 'recent3'::text AS category,
          (category || ':' || stat_type) AS stat_type,
          AVG(stat_value) FILTER (WHERE game_rank <= 3) AS stat_value
        FROM as_of_ranked_game_stats
        GROUP BY external_id, slate_date, season, category, stat_type
        HAVING COUNT(*) FILTER (WHERE game_rank <= 3) >= 3
        UNION ALL
        SELECT external_id, slate_date, season, 'recent5'::text AS category,
          (category || ':' || stat_type) AS stat_type,
          AVG(stat_value) FILTER (WHERE game_rank <= 5) AS stat_value
        FROM as_of_ranked_game_stats
        GROUP BY external_id, slate_date, season, category, stat_type
        HAVING COUNT(*) FILTER (WHERE game_rank <= 5) >= 5
        UNION ALL
        SELECT external_id, slate_date, season, 'recent10'::text AS category,
          (category || ':' || stat_type) AS stat_type,
          AVG(stat_value) FILTER (WHERE game_rank <= 10) AS stat_value
        FROM as_of_ranked_game_stats
        GROUP BY external_id, slate_date, season, category, stat_type
        HAVING COUNT(*) FILTER (WHERE game_rank <= 10) >= 10
        UNION ALL
        SELECT external_id, slate_date, season, category, stat_type,
          AVG(stat_value) AS stat_value
        FROM as_of_ranked_game_stats
        GROUP BY external_id, slate_date, season, category, stat_type
      ),
      as_of_stat_percentiles AS MATERIALIZED (
        SELECT
          source_stat.*,
          ROUND(
            PERCENT_RANK() OVER (
              PARTITION BY source_stat.slate_date, source_stat.season,
                source_stat.category, source_stat.stat_type
              ORDER BY source_stat.stat_value
            )::numeric * 100
          )::int AS percentile
        FROM as_of_stat_inputs source_stat
      ),
      as_of_season_profiles AS MATERIALIZED (
        SELECT
          external_id,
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
        FROM as_of_stat_percentiles
        GROUP BY external_id
      ),
      stat_percentiles AS MATERIALIZED (
        SELECT
          source_stat.*,
          ROUND(
            PERCENT_RANK() OVER (
              PARTITION BY source_stat.season, source_stat.category, source_stat.stat_type
              ORDER BY source_stat.stat_value
            )::numeric * 100
          )::int AS percentile
        FROM (
          SELECT * FROM season_stat_inputs
          UNION ALL
          SELECT * FROM recent_stat_inputs
        ) source_stat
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
      player_team_lookup AS MATERIALIZED (
        SELECT player_key, MAX(team) AS team
        FROM ncaaf_player_stats
        WHERE team IS NOT NULL
        GROUP BY player_key
      ),
      team_percentiles AS MATERIALIZED (
        SELECT
          team,
          season,
          category,
          stat_type,
          stat_value,
          ROUND(PERCENT_RANK() OVER (
            PARTITION BY season, category, stat_type
            ORDER BY stat_value
          )::numeric * 100)::int AS percentile
        FROM ncaaf_team_analytics
      )
      SELECT
        prop.*,
        COALESCE(
          as_of_stats.season_stats,
          stats.season_stats,
          '[]'::jsonb
        ) AS "seasonStats",
        injury.status AS "injuryStatus",
        injury.comment AS "injuryComment",
        injury.updated_date AS "injuryUpdatedDate",
        actual.stat_value AS "actualStatValue",
        actual.category AS "actualStatCategory",
        actual.stat_type AS "actualStatType",
        COALESCE(context.game_context, retained_matchup.game_context) AS "gameContext",
        context.opponent_analytics AS "opponentAnalytics",
        context.team_analytics AS "teamAnalytics"
      FROM normalized_props prop
      LEFT JOIN season_profiles stats
        ON stats.player_key = prop.normalized_player_key
      LEFT JOIN as_of_season_profiles as_of_stats
        ON as_of_stats.external_id = prop.external_id
      LEFT JOIN LATERAL (
        SELECT status, comment, updated_date
        FROM ncaaf_injuries current_injury
        WHERE current_injury.player_key = prop.normalized_player_key
        ORDER BY current_injury.updated_date DESC NULLS LAST
        LIMIT 1
      ) injury ON TRUE
      LEFT JOIN LATERAL (
        SELECT game_stat.stat_value, game_stat.category, game_stat.stat_type
        FROM base_game_stats game_stat
        WHERE game_stat.player_key = prop.normalized_player_key
          AND game_stat.game_date = (
            prop."gameTime" AT TIME ZONE 'America/New_York'
          )::date
          AND game_stat.category = CASE
            WHEN prop."propType" LIKE 'Passing%' THEN 'passing'
            WHEN prop."propType" LIKE 'Pass %' THEN 'passing'
            WHEN prop."propType" IN ('Field Goals Made', 'Kicking Points') THEN 'kicking'
            WHEN prop."propType" IN ('Punts', 'Punt Yards', 'Punt Average', 'Longest Punt') THEN 'punting'
            WHEN prop."propType" IN (
              'Tackles + Assists',
              'Sacks',
              'Defensive Interceptions'
            ) THEN 'defensive'
            WHEN prop."propType" LIKE 'Rushing%' THEN 'rushing'
            WHEN prop."propType" LIKE 'Receiving%' THEN 'receiving'
            WHEN prop."propType" = 'Receptions' THEN 'receiving'
            ELSE ''
          END
          AND game_stat.stat_type = CASE
            WHEN prop."propType" = 'Passing Yds' THEN 'YDS'
            WHEN prop."propType" = 'Passing TDs' THEN 'TD'
            WHEN prop."propType" = 'Pass Attempts' THEN 'ATT'
            WHEN prop."propType" = 'Pass Completions' THEN 'CMP'
            WHEN prop."propType" = 'Pass Interceptions' THEN 'INT'
            WHEN prop."propType" = 'Rushing Yds' THEN 'YDS'
            WHEN prop."propType" = 'Receiving Yds' THEN 'YDS'
            WHEN prop."propType" = 'Receptions' THEN 'REC'
            WHEN prop."propType" = 'Receiving Targets' THEN 'TGT'
            WHEN prop."propType" = 'Field Goals Made' THEN 'FGM'
            WHEN prop."propType" = 'Kicking Points' THEN 'PTS'
            WHEN prop."propType" = 'Punts' THEN 'PUNTS'
            WHEN prop."propType" = 'Punt Yards' THEN 'YDS'
            WHEN prop."propType" = 'Punt Average' THEN 'AVG'
            WHEN prop."propType" = 'Longest Punt' THEN 'LONG'
            WHEN prop."propType" = 'Tackles + Assists' THEN 'TOT'
            WHEN prop."propType" = 'Sacks' THEN 'SACKS'
            WHEN prop."propType" = 'Defensive Interceptions' THEN 'INT'
            ELSE ''
          END
        ORDER BY game_stat.game_date DESC
        LIMIT 1
      ) actual ON TRUE
      LEFT JOIN LATERAL (
        SELECT
          jsonb_build_object(
            'opponent', CASE
              WHEN game.home_team = player_team.team THEN game.away_team
              ELSE game.home_team
            END,
            'team', player_team.team,
            'homeTeam', game.home_team,
            'awayTeam', game.away_team,
            'isHome', game.home_team = player_team.team,
            'venue', game.venue,
            'indoor', game.indoor,
            'neutralSite', game.neutral_site,
            'conferenceGame', game.conference_game,
            'restDays', (
              SELECT DATE_PART(
                'day',
                game.start_date - MAX(previous_game.start_date)
              )::int
              FROM ncaaf_games previous_game
              WHERE previous_game.start_date < game.start_date
                AND (
                  previous_game.home_team = player_team.team
                  OR previous_game.away_team = player_team.team
                )
            )
          ) AS game_context,
          (
            SELECT jsonb_agg(jsonb_build_object(
              'stat_type', opponent_metric.stat_type,
              'stat_value', opponent_metric.stat_value,
              'percentile', opponent_metric.percentile
            ) ORDER BY opponent_metric.stat_type)
            FROM team_percentiles opponent_metric
            WHERE opponent_metric.team = CASE
              WHEN game.home_team = player_team.team THEN game.away_team
              ELSE game.home_team
            END
              AND opponent_metric.category = 'defense'
          ) AS opponent_analytics,
          (
            SELECT jsonb_agg(jsonb_build_object(
              'stat_type', own_metric.stat_type,
              'stat_value', own_metric.stat_value,
              'percentile', own_metric.percentile
            ) ORDER BY own_metric.stat_type)
            FROM team_percentiles own_metric
            WHERE own_metric.team = player_team.team
              AND own_metric.category = 'pace'
          ) AS team_analytics
        FROM player_team_lookup player_team
        JOIN ncaaf_games game ON (
          game.home_team = player_team.team OR game.away_team = player_team.team
        )
          AND (
          ("gameTime" IS NOT NULL AND
            (game.start_date AT TIME ZONE 'America/New_York')::date =
            (prop."gameTime" AT TIME ZONE 'America/New_York')::date
          )
            OR
            ("gameTime" IS NULL AND game.start_date >= CURRENT_DATE)
          )
        WHERE player_team.player_key = prop.normalized_player_key
        ORDER BY ABS(EXTRACT(EPOCH FROM (game.start_date - prop."gameTime")))
        LIMIT 1
      ) context ON TRUE
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object(
          'opponent', CASE
            WHEN lower(split_part(player_prop.matchup, ' at ', 1))
              LIKE '%' || lower(prop.team) || '%'
              THEN split_part(player_prop.matchup, ' at ', 2)
            ELSE split_part(player_prop.matchup, ' at ', 1)
          END,
          'team', CASE
            WHEN lower(split_part(player_prop.matchup, ' at ', 1))
              LIKE '%' || lower(prop.team) || '%'
              THEN split_part(player_prop.matchup, ' at ', 1)
            WHEN lower(split_part(player_prop.matchup, ' at ', 2))
              LIKE '%' || lower(prop.team) || '%'
              THEN split_part(player_prop.matchup, ' at ', 2)
            ELSE prop.team
          END,
          'homeTeam', split_part(player_prop.matchup, ' at ', 2),
          'awayTeam', split_part(player_prop.matchup, ' at ', 1),
          'isHome', lower(split_part(player_prop.matchup, ' at ', 2))
            LIKE '%' || lower(prop.team) || '%',
          'venue', NULL,
          'indoor', NULL,
          'neutralSite', NULL,
          'conferenceGame', NULL,
          'restDays', NULL
        ) AS game_context
        FROM ncaaf_player_props player_prop
        WHERE player_prop.player_key = prop.normalized_player_key
          AND (player_prop.commence_time AT TIME ZONE 'America/New_York')::date =
            (prop."gameTime" AT TIME ZONE 'America/New_York')::date
          AND player_prop.matchup LIKE '% at %'
        ORDER BY player_prop.fetched_at DESC
        LIMIT 1
      ) retained_matchup ON TRUE
      ORDER BY prop.id DESC
    `;
    return NextResponse.json(props);
  } catch (error) {
    console.error('Failed to fetch props:', error);
    return NextResponse.json({ error: 'Failed to fetch props', details: String(error) }, { status: 500 });
  }
}