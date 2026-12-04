import { sql } from '@/lib/db';

export async function ensureAppPropsTable() {
  if (!sql) {
    return false;
  }

  await sql`
    CREATE TABLE IF NOT EXISTS app_props (
      id SERIAL PRIMARY KEY,
      external_id TEXT UNIQUE,
      player VARCHAR(100) NOT NULL,
      team VARCHAR(100) NOT NULL,
      league VARCHAR(20) NOT NULL,
      position VARCHAR(20) DEFAULT 'ATH',
      "propType" VARCHAR(100) NOT NULL,
      "sportsbookLine" NUMERIC NOT NULL,
      sportsbook VARCHAR(100) DEFAULT 'FanDuel',
      odds VARCHAR(20) DEFAULT '-110',
      "workloadScore" NUMERIC,
      "recentProdScore" NUMERIC,
      "matchupScore" NUMERIC,
      "marketScore" NUMERIC,
      "gameTime" TIMESTAMP WITH TIME ZONE,
      source VARCHAR(50) DEFAULT 'manual',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS direction VARCHAR(10)`;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS bookmakers_count INTEGER`;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS consensus_line NUMERIC`;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS roster_verified BOOLEAN DEFAULT FALSE`;
  await sql`
    CREATE TABLE IF NOT EXISTS app_feed_syncs (
      id SERIAL PRIMARY KEY,
      league VARCHAR(20) NOT NULL,
      slate_date DATE NOT NULL,
      props_count INTEGER NOT NULL,
      credits_spent INTEGER NOT NULL DEFAULT 0,
      credits_used INTEGER,
      credits_remaining INTEGER,
      last_request_credits INTEGER NOT NULL DEFAULT 0,
      mode VARCHAR(20) NOT NULL DEFAULT 'live',
      refreshed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_player_props (
      record_id TEXT PRIMARY KEY,
      fetched_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      game_id TEXT NOT NULL,
      matchup TEXT NOT NULL,
      commence_time TIMESTAMP WITH TIME ZONE NOT NULL,
      bookmaker TEXT NOT NULL,
      player_name TEXT NOT NULL,
      player_key TEXT NOT NULL,
      market TEXT NOT NULL,
      selection TEXT NOT NULL,
      line NUMERIC,
      odds INTEGER
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS ncaaf_player_props_player_key_idx
    ON ncaaf_player_props (player_key)
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_player_stats (
      player_id TEXT,
      player_name TEXT NOT NULL,
      player_key TEXT NOT NULL,
      team TEXT,
      conference TEXT,
      category TEXT NOT NULL,
      stat_type TEXT NOT NULL,
      stat_value NUMERIC NOT NULL,
      season INTEGER NOT NULL,
      PRIMARY KEY (player_key, season, category, stat_type)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_player_game_stats (
      game_id TEXT NOT NULL,
      game_date DATE,
      week INTEGER,
      player_name TEXT NOT NULL,
      player_key TEXT NOT NULL,
      team TEXT NOT NULL,
      category TEXT NOT NULL,
      stat_type TEXT NOT NULL,
      stat_value NUMERIC NOT NULL,
      season INTEGER NOT NULL,
      PRIMARY KEY (game_id, player_key, category, stat_type)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS ncaaf_player_game_stats_player_idx ON ncaaf_player_game_stats (player_key, season, game_date)`;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_team_analytics (
      team TEXT NOT NULL,
      season INTEGER NOT NULL,
      category TEXT NOT NULL,
      stat_type TEXT NOT NULL,
      stat_value NUMERIC NOT NULL,
      PRIMARY KEY (team, season, category, stat_type)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_games (
      game_id TEXT PRIMARY KEY,
      season INTEGER NOT NULL,
      week INTEGER,
      start_date TIMESTAMP WITH TIME ZONE,
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      venue TEXT,
      indoor BOOLEAN,
      neutral_site BOOLEAN,
      conference_game BOOLEAN
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_injuries (
      team TEXT NOT NULL,
      player_name TEXT NOT NULL,
      player_key TEXT NOT NULL,
      position TEXT,
      status TEXT,
      comment TEXT,
      updated_date TIMESTAMP WITH TIME ZONE,
      PRIMARY KEY (team, player_key)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS app_ncaaf_syncs (
      id SERIAL PRIMARY KEY,
      props_count INTEGER NOT NULL DEFAULT 0,
      stats_count INTEGER NOT NULL DEFAULT 0,
      injuries_count INTEGER NOT NULL DEFAULT 0,
      credits_spent INTEGER NOT NULL DEFAULT 0,
      credits_remaining INTEGER,
      warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
      completed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql`
    CREATE OR REPLACE VIEW ncaaf_enriched_props AS
    SELECT
      props.*,
      injury.status AS injury_status,
      injury.comment AS injury_comment,
      injury.updated_date AS injury_updated_date,
      COALESCE(stats.season_stats, '[]'::jsonb) AS season_stats
    FROM ncaaf_player_props props
    LEFT JOIN LATERAL (
      SELECT status, comment, updated_date
      FROM ncaaf_injuries injury
      WHERE injury.player_key = props.player_key
      ORDER BY injury.updated_date DESC NULLS LAST
      LIMIT 1
    ) injury ON TRUE
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'category', stat.category,
          'stat_type', stat.stat_type,
          'stat_value', stat.stat_value,
          'season', stat.season
        )
        ORDER BY stat.category, stat.stat_type
      ) AS season_stats
      FROM ncaaf_player_stats stat
      WHERE stat.player_key = props.player_key
    ) stats ON TRUE
  `;
  await sql`
    WITH ranked_unders AS (
      SELECT
        prop.*,
        ROW_NUMBER() OVER (
          PARTITION BY prop.game_id, prop.player_key, prop.market, prop.selection
          ORDER BY CASE WHEN prop.bookmaker = 'FanDuel' THEN 0 ELSE 1 END, prop.bookmaker
        ) AS bookmaker_rank
      FROM ncaaf_player_props prop
      WHERE lower(prop.selection) = 'under'
    )
    INSERT INTO app_props (
      external_id, player, team, league, position, "propType",
      "sportsbookLine", sportsbook, odds, "gameTime", source, direction,
      bookmakers_count, roster_verified, "marketScore"
    )
    SELECT
      'ncaaf-under:' || under_prop.record_id,
      under_prop.player_name,
      COALESCE(existing_prop.team, split_part(under_prop.matchup, ' at ', 1) || ' / ' || split_part(under_prop.matchup, ' at ', 2)),
      'NCAA',
      COALESCE(existing_prop.position, CASE
        WHEN under_prop.market = 'player_pass_yds' OR under_prop.market = 'player_pass_tds' THEN 'QB'
        WHEN under_prop.market = 'player_rush_yds' THEN 'RB'
        ELSE 'WR'
      END),
      CASE under_prop.market
        WHEN 'player_pass_yds' THEN 'Passing Yds'
        WHEN 'player_pass_tds' THEN 'Passing TDs'
        WHEN 'player_rush_yds' THEN 'Rushing Yds'
        WHEN 'player_receptions' THEN 'Receptions'
        WHEN 'player_reception_yds' THEN 'Receiving Yds'
        ELSE under_prop.market
      END,
      under_prop.line,
      under_prop.bookmaker,
      COALESCE(under_prop.odds::text, '-110'),
      under_prop.commence_time,
      'odds_api',
      'under',
      1,
      COALESCE(existing_prop.roster_verified, FALSE),
      COALESCE(existing_prop."marketScore", 52)
    FROM ranked_unders under_prop
    LEFT JOIN LATERAL (
      SELECT candidate.team, candidate.position, candidate.roster_verified, candidate."marketScore"
      FROM app_props candidate
      WHERE lower(candidate.player) = lower(under_prop.player_name)
        AND candidate."propType" = CASE under_prop.market
          WHEN 'player_pass_yds' THEN 'Passing Yds'
          WHEN 'player_pass_tds' THEN 'Passing TDs'
          WHEN 'player_rush_yds' THEN 'Rushing Yds'
          WHEN 'player_receptions' THEN 'Receptions'
          WHEN 'player_reception_yds' THEN 'Receiving Yds'
          ELSE under_prop.market
        END
      ORDER BY candidate.id DESC
      LIMIT 1
    ) existing_prop ON TRUE
    WHERE under_prop.bookmaker_rank = 1
      AND under_prop.line IS NOT NULL
    ON CONFLICT (external_id) DO UPDATE SET
      "sportsbookLine" = EXCLUDED."sportsbookLine",
      sportsbook = EXCLUDED.sportsbook,
      odds = EXCLUDED.odds,
      "gameTime" = EXCLUDED."gameTime",
      team = EXCLUDED.team,
      roster_verified = EXCLUDED.roster_verified
  `;

  return true;
}
