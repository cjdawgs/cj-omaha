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
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS gsis_id VARCHAR(20)`;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS espn_athlete_id VARCHAR(20)`;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS pfr_id VARCHAR(20)`;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS model_payload JSONB DEFAULT '{}'::jsonb NOT NULL`;
  await sql`
    ALTER TABLE app_props
    ADD COLUMN IF NOT EXISTS sport_type VARCHAR(16) NOT NULL DEFAULT 'ncaaf'
  `;
  await sql`ALTER TABLE app_props ADD COLUMN IF NOT EXISTS game_date DATE`;
  await sql`UPDATE app_props SET model_payload = '{}'::jsonb WHERE model_payload IS NULL`;
  await sql`
    UPDATE app_props
    SET
      sport_type = CASE WHEN league = 'NFL' THEN 'nfl' ELSE 'ncaaf' END,
      game_date = ("gameTime" AT TIME ZONE 'America/New_York')::date
    WHERE sport_type IS DISTINCT FROM CASE WHEN league = 'NFL' THEN 'nfl' ELSE 'ncaaf' END
      OR game_date IS DISTINCT FROM ("gameTime" AT TIME ZONE 'America/New_York')::date
  `;
  await sql`
    DO $$
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('app_props_sport_type_constraint'));
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'app_props'::regclass
          AND conname = 'chk_app_props_sport'
      ) THEN
        ALTER TABLE app_props
          DROP CONSTRAINT IF EXISTS app_props_sport_type_check;
        ALTER TABLE app_props
          ADD CONSTRAINT chk_app_props_sport
          CHECK (sport_type IN ('nfl', 'ncaaf'));
      END IF;
    END
    $$
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS app_props_sport_type_game_date_idx
    ON app_props (sport_type, game_date)
  `;
  await sql`DROP INDEX IF EXISTS idx_app_props_sport_active`;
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
    CREATE TABLE IF NOT EXISTS ncaaf_team_matchup_metrics (
      team_key TEXT NOT NULL,
      season INTEGER NOT NULL,
      cfbd_off_ppa NUMERIC,
      cfbd_def_ppa NUMERIC,
      cfbd_off_pass_ppa NUMERIC,
      cfbd_def_pass_ppa NUMERIC,
      cfbd_off_rush_ppa NUMERIC,
      cfbd_def_rush_ppa NUMERIC,
      cfbd_off_success_rate NUMERIC,
      cfbd_def_success_rate NUMERIC,
      cfbd_def_havoc_total NUMERIC,
      cfbd_def_stuff_rate NUMERIC,
      cfbd_explosiveness NUMERIC,
      cfbd_pace_plays_per_game NUMERIC,
      cfbd_sp_plus_rating NUMERIC,
      cfbd_fpi_rating NUMERIC,
      cfbd_talent_composite NUMERIC,
      meta_source TEXT NOT NULL DEFAULT 'CFBD',
      meta_synced_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (team_key, season)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_game_environment (
      odds_game_id TEXT PRIMARY KEY,
      cfbd_game_id TEXT,
      season INTEGER NOT NULL,
      home_team_key TEXT NOT NULL,
      away_team_key TEXT NOT NULL,
      cfbd_spread NUMERIC,
      cfbd_over_under NUMERIC,
      cfbd_home_win_prob NUMERIC,
      cfbd_venue_name TEXT,
      cfbd_is_indoor BOOLEAN,
      cfbd_latitude NUMERIC,
      cfbd_longitude NUMERIC,
      calc_home_implied_total NUMERIC,
      calc_away_implied_total NUMERIC,
      wx_temp_f NUMERIC,
      wx_wind_speed_mph NUMERIC,
      wx_wind_gusts_mph NUMERIC,
      wx_precip_prob_pct NUMERIC,
      calc_high_wind_flag INTEGER,
      meta_wx_source TEXT NOT NULL DEFAULT 'Open-Meteo',
      meta_synced_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ncaaf_player_modeling_stats (
      player_key TEXT NOT NULL,
      season INTEGER NOT NULL,
      prop_market TEXT NOT NULL,
      cfbd_usage_overall NUMERIC,
      cfbd_usage_pass NUMERIC,
      cfbd_usage_rush NUMERIC,
      cfbd_usage_third_down NUMERIC,
      cfbd_returning_ppa_pct NUMERIC,
      calc_l3_avg_stat NUMERIC,
      calc_season_avg_stat NUMERIC,
      calc_season_hit_rate_vs_line NUMERIC,
      sdv_epa_per_play NUMERIC,
      sdv_total_epa NUMERIC,
      sdv_wpa NUMERIC,
      sdv_qbr NUMERIC,
      meta_sdv_source TEXT NOT NULL DEFAULT 'SportsDataverse',
      meta_synced_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (player_key, season, prop_market)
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
    CREATE TABLE IF NOT EXISTS app_model_predictions (
      id BIGSERIAL PRIMARY KEY,
      prop_external_id TEXT NOT NULL,
      slate_date DATE NOT NULL,
      game_time TIMESTAMP WITH TIME ZONE,
      player TEXT NOT NULL,
      team TEXT NOT NULL,
      league TEXT NOT NULL,
      prop_type TEXT NOT NULL,
      sportsbook_line NUMERIC NOT NULL,
      sportsbook TEXT NOT NULL,
      odds TEXT,
      direction TEXT NOT NULL,
      model_score NUMERIC NOT NULL,
      edge_pct NUMERIC NOT NULL,
      projection NUMERIC,
      evidence_status TEXT NOT NULL,
      tier TEXT NOT NULL,
      component_details JSONB NOT NULL DEFAULT '[]'::jsonb,
      snapshot_kind TEXT NOT NULL CHECK (snapshot_kind IN ('pre-game', 'reconstructed')),
      captured_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (slate_date, prop_external_id)
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS app_model_predictions_date_idx
    ON app_model_predictions (slate_date, model_score DESC)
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
        WHEN under_prop.market LIKE 'player_pass_%' THEN 'QB'
        WHEN under_prop.market = 'player_rush_yds' THEN 'RB'
        WHEN under_prop.market IN ('player_field_goals', 'player_kicking_points') THEN 'K'
        WHEN under_prop.market IN (
          'player_punts',
          'player_punt_yards',
          'player_punt_average',
          'player_longest_punt'
        ) THEN 'P'
        WHEN under_prop.market IN (
          'player_tackles_assists',
          'player_sacks',
          'player_interceptions'
        ) THEN 'DEF'
        ELSE 'WR'
      END),
      CASE under_prop.market
        WHEN 'player_pass_yds' THEN 'Passing Yds'
        WHEN 'player_pass_tds' THEN 'Passing TDs'
        WHEN 'player_pass_attempts' THEN 'Pass Attempts'
        WHEN 'player_pass_completions' THEN 'Pass Completions'
        WHEN 'player_pass_interceptions' THEN 'Pass Interceptions'
        WHEN 'player_rush_yds' THEN 'Rushing Yds'
        WHEN 'player_receptions' THEN 'Receptions'
        WHEN 'player_reception_yds' THEN 'Receiving Yds'
        WHEN 'player_reception_targets' THEN 'Receiving Targets'
        WHEN 'player_field_goals' THEN 'Field Goals Made'
        WHEN 'player_kicking_points' THEN 'Kicking Points'
        WHEN 'player_punts' THEN 'Punts'
        WHEN 'player_punt_yards' THEN 'Punt Yards'
        WHEN 'player_punt_average' THEN 'Punt Average'
        WHEN 'player_longest_punt' THEN 'Longest Punt'
        WHEN 'player_tackles_assists' THEN 'Tackles + Assists'
        WHEN 'player_sacks' THEN 'Sacks'
        WHEN 'player_interceptions' THEN 'Defensive Interceptions'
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
          WHEN 'player_pass_attempts' THEN 'Pass Attempts'
          WHEN 'player_pass_completions' THEN 'Pass Completions'
          WHEN 'player_pass_interceptions' THEN 'Pass Interceptions'
          WHEN 'player_rush_yds' THEN 'Rushing Yds'
          WHEN 'player_receptions' THEN 'Receptions'
          WHEN 'player_reception_yds' THEN 'Receiving Yds'
          WHEN 'player_reception_targets' THEN 'Receiving Targets'
          WHEN 'player_field_goals' THEN 'Field Goals Made'
          WHEN 'player_kicking_points' THEN 'Kicking Points'
          WHEN 'player_punts' THEN 'Punts'
          WHEN 'player_punt_yards' THEN 'Punt Yards'
          WHEN 'player_punt_average' THEN 'Punt Average'
          WHEN 'player_longest_punt' THEN 'Longest Punt'
          WHEN 'player_tackles_assists' THEN 'Tackles + Assists'
          WHEN 'player_sacks' THEN 'Sacks'
          WHEN 'player_interceptions' THEN 'Defensive Interceptions'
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
  await sql`
    CREATE OR REPLACE VIEW vw_ncaaf_prop_modeling_features AS
    SELECT
      props.record_id AS odds_record_id,
      props.game_id AS odds_game_id,
      props.matchup AS odds_matchup,
      props.commence_time AS odds_commence_time,
      props.bookmaker AS odds_bookmaker,
      props.player_name,
      props.player_key,
      props.market AS odds_market,
      props.selection AS odds_selection,
      props.line AS odds_line,
      props.odds AS odds_price,
      injury.status AS espn_injury_status,
      injury.comment AS espn_injury_comment,
      injury.updated_date AS espn_injury_updated_date,
      player_model.cfbd_usage_overall,
      player_model.cfbd_usage_pass,
      player_model.cfbd_usage_rush,
      player_model.cfbd_usage_third_down,
      player_model.cfbd_returning_ppa_pct,
      player_model.calc_l3_avg_stat,
      player_model.calc_season_avg_stat,
      player_model.calc_season_hit_rate_vs_line,
      player_model.sdv_epa_per_play,
      player_model.sdv_total_epa,
      player_model.sdv_wpa,
      player_model.sdv_qbr,
      opponent.cfbd_def_ppa AS cfbd_opp_def_ppa,
      opponent.cfbd_def_pass_ppa AS cfbd_opp_def_pass_ppa,
      opponent.cfbd_def_rush_ppa AS cfbd_opp_def_rush_ppa,
      opponent.cfbd_def_success_rate AS cfbd_opp_def_success_rate,
      opponent.cfbd_def_havoc_total AS cfbd_opp_def_havoc_total,
      opponent.cfbd_def_stuff_rate AS cfbd_opp_def_stuff_rate,
      environment.cfbd_spread,
      environment.cfbd_over_under,
      environment.cfbd_home_win_prob,
      environment.cfbd_venue_name,
      environment.cfbd_is_indoor,
      environment.wx_temp_f,
      environment.wx_wind_speed_mph,
      environment.wx_wind_gusts_mph,
      environment.wx_precip_prob_pct,
      environment.calc_home_implied_total,
      environment.calc_away_implied_total,
      environment.calc_high_wind_flag,
      CASE
        WHEN player_model.calc_l3_avg_stat IS NOT NULL AND props.line IS NOT NULL
        THEN player_model.calc_l3_avg_stat - props.line
      END AS calc_model_edge_delta,
      CASE
        WHEN player_model.calc_season_avg_stat IS NOT NULL AND props.line IS NOT NULL
        THEN player_model.calc_season_avg_stat - props.line
      END AS calc_season_edge_delta
    FROM ncaaf_player_props props
    LEFT JOIN LATERAL (
      SELECT status, comment, updated_date
      FROM ncaaf_injuries injury_row
      WHERE injury_row.player_key = props.player_key
      ORDER BY injury_row.updated_date DESC NULLS LAST
      LIMIT 1
    ) injury ON TRUE
    LEFT JOIN ncaaf_player_modeling_stats player_model
      ON player_model.player_key = props.player_key
     AND player_model.prop_market = props.market
    LEFT JOIN ncaaf_game_environment environment
      ON environment.odds_game_id = props.game_id
    LEFT JOIN LATERAL (
      SELECT MAX(stat.team) AS team
      FROM ncaaf_player_stats stat
      WHERE stat.player_key = props.player_key
        AND stat.team IS NOT NULL
    ) player_team ON TRUE
    LEFT JOIN LATERAL (
      SELECT regexp_replace(
        lower(
          CASE
            WHEN regexp_replace(lower(environment.home_team_key), '[^a-z0-9]', '', 'g')
              LIKE '%' || regexp_replace(lower(player_team.team), '[^a-z0-9]', '', 'g') || '%'
              OR regexp_replace(lower(player_team.team), '[^a-z0-9]', '', 'g')
              LIKE '%' || regexp_replace(lower(environment.home_team_key), '[^a-z0-9]', '', 'g') || '%'
            THEN environment.away_team_key
            ELSE environment.home_team_key
          END
        ),
        '[^a-z0-9]',
        '',
        'g'
      ) AS team_key
    ) opponent_context ON TRUE
    LEFT JOIN ncaaf_team_matchup_metrics opponent
      ON (
        opponent.team_key = opponent_context.team_key
        OR opponent.team_key LIKE '%' || opponent_context.team_key || '%'
        OR opponent_context.team_key LIKE '%' || opponent.team_key || '%'
      )
     AND opponent.season = EXTRACT(YEAR FROM props.commence_time)::integer
  `;

  return true;
}
