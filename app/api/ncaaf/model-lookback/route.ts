import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';
import {
  gradePrediction,
  isModelPredictionInput,
  summarizePredictions,
  type ModelPredictionInput,
} from '@/lib/model-lookback';

export async function GET(request: Request) {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured', code: 'DATABASE_NOT_CONFIGURED' },
      { status: 503 },
    );
  }
  const date = new URL(request.url).searchParams.get('date');
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'A valid date query parameter is required' }, { status: 400 });
  }

  try {
    await ensureAppPropsTable();
    const snapshots = await sql`
      SELECT
        prediction.prop_external_id,
        prediction.slate_date::text,
        prediction.game_time,
        prediction.player,
        prediction.team,
        prediction.prop_type,
        prediction.sportsbook_line,
        prediction.sportsbook,
        prediction.odds,
        prediction.direction,
        prediction.model_score,
        prediction.tier,
        prediction.snapshot_kind,
        actual.stat_value AS actual_value
      FROM app_model_predictions prediction
      LEFT JOIN LATERAL (
        SELECT stat.stat_value
        FROM ncaaf_player_game_stats stat
        WHERE stat.player_key = regexp_replace(
            regexp_replace(lower(prediction.player), '\s+(jr|sr|ii|iii|iv)\.?$', ''),
            '[^a-z0-9]',
            '',
            'g'
          )
          AND stat.game_date = prediction.slate_date
          AND stat.category = CASE
            WHEN prediction.prop_type LIKE 'Passing%' OR prediction.prop_type LIKE 'Pass %' THEN 'passing'
            WHEN prediction.prop_type LIKE 'Receiving%' OR prediction.prop_type = 'Receptions' THEN 'receiving'
            WHEN prediction.prop_type LIKE 'Rushing%' THEN 'rushing'
            WHEN prediction.prop_type IN ('Field Goals Made', 'Kicking Points') THEN 'kicking'
            WHEN prediction.prop_type IN ('Punts', 'Punt Yards', 'Punt Average', 'Longest Punt') THEN 'punting'
            WHEN prediction.prop_type IN (
              'Tackles + Assists',
              'Sacks',
              'Defensive Interceptions'
            ) THEN 'defensive'
            ELSE ''
          END
          AND stat.stat_type = CASE
            WHEN prediction.prop_type IN ('Passing Yds', 'Rushing Yds', 'Receiving Yds') THEN 'YDS'
            WHEN prediction.prop_type = 'Passing TDs' THEN 'TD'
            WHEN prediction.prop_type = 'Pass Attempts' THEN 'ATT'
            WHEN prediction.prop_type = 'Pass Completions' THEN 'CMP'
            WHEN prediction.prop_type = 'Receptions' THEN 'REC'
            WHEN prediction.prop_type = 'Receiving Targets' THEN 'TGT'
            WHEN prediction.prop_type = 'Pass Interceptions' THEN 'INT'
            WHEN prediction.prop_type = 'Field Goals Made' THEN 'FGM'
            WHEN prediction.prop_type = 'Kicking Points' THEN 'PTS'
            WHEN prediction.prop_type = 'Punts' THEN 'PUNTS'
            WHEN prediction.prop_type = 'Punt Yards' THEN 'YDS'
            WHEN prediction.prop_type = 'Punt Average' THEN 'AVG'
            WHEN prediction.prop_type = 'Longest Punt' THEN 'LONG'
            WHEN prediction.prop_type = 'Tackles + Assists' THEN 'TOT'
            WHEN prediction.prop_type = 'Sacks' THEN 'SACKS'
            WHEN prediction.prop_type = 'Defensive Interceptions' THEN 'INT'
            ELSE ''
          END
        LIMIT 1
      ) actual ON TRUE
      WHERE prediction.slate_date = ${date}::date
      ORDER BY prediction.model_score DESC, prediction.player, prediction.prop_type
    `;
    const predictions = snapshots.map((row) => gradePrediction({
      externalId: String(row.prop_external_id),
      slateDate: String(row.slate_date),
      gameTime: row.game_time ? new Date(String(row.game_time)).toISOString() : null,
      player: String(row.player),
      team: String(row.team),
      propType: String(row.prop_type),
      sportsbookLine: Number(row.sportsbook_line),
      sportsbook: String(row.sportsbook),
      odds: row.odds == null ? null : String(row.odds),
      direction: row.direction === 'under' ? 'under' : 'over',
      modelScore: Number(row.model_score),
      tier: String(row.tier),
      snapshotKind: row.snapshot_kind === 'pre-game' ? 'pre-game' : 'reconstructed',
      actualValue: row.actual_value == null ? null : Number(row.actual_value),
    }));
    return NextResponse.json({ date, summary: summarizePredictions(predictions), predictions });
  } catch (error) {
    console.error('Failed to load model lookback:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load model lookback' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured', code: 'DATABASE_NOT_CONFIGURED' },
      { status: 503 },
    );
  }

  try {
    const body = await request.json() as { predictions?: unknown; allowReconstruction?: unknown };
    if (!Array.isArray(body.predictions) || body.predictions.length === 0) {
      return NextResponse.json({ error: 'predictions must be a non-empty array' }, { status: 400 });
    }
    if (body.predictions.length > 1000) {
      return NextResponse.json({ error: 'At most 1000 predictions can be stored at once' }, { status: 400 });
    }
    const predictions = body.predictions.filter(isModelPredictionInput);
    if (predictions.length !== body.predictions.length) {
      return NextResponse.json({ error: 'One or more prediction records are invalid' }, { status: 400 });
    }

    await ensureAppPropsTable();
    const now = new Date();
    const rows = predictions.map((prediction: ModelPredictionInput) => ({
      ...prediction,
      snapshotKind: prediction.gameTime && new Date(prediction.gameTime) > now
        ? 'pre-game'
        : body.allowReconstruction === true
          ? 'reconstructed'
          : null,
    }));
    const eligibleRows = rows.filter((row) => row.snapshotKind !== null);
    if (eligibleRows.length === 0) {
      return NextResponse.json({ inserted: 0, skipped: rows.length });
    }

    const selectedExternalIds = eligibleRows.map((row) => ({
      slate_date: row.slateDate,
      prop_external_id: row.externalId,
    }));
    await sql`
      DELETE FROM app_model_predictions prediction
      WHERE EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(${JSON.stringify(selectedExternalIds)}::jsonb) AS selected(
          slate_date date,
          prop_external_id text
        )
        WHERE selected.slate_date = prediction.slate_date
      )
        AND NOT EXISTS (
          SELECT 1
          FROM jsonb_to_recordset(${JSON.stringify(selectedExternalIds)}::jsonb) AS selected(
            slate_date date,
            prop_external_id text
          )
          WHERE selected.slate_date = prediction.slate_date
            AND selected.prop_external_id = prediction.prop_external_id
        )
    `;

    for (let offset = 0; offset < eligibleRows.length; offset += 500) {
      const batch = eligibleRows.slice(offset, offset + 500).map((row) => ({
        external_id: row.externalId,
        slate_date: row.slateDate,
        game_time: row.gameTime,
        player: row.player,
        team: row.team,
        league: row.league,
        prop_type: row.propType,
        sportsbook_line: row.sportsbookLine,
        sportsbook: row.sportsbook,
        odds: row.odds,
        direction: row.direction,
        model_score: row.modelScore,
        edge_pct: row.edgePct,
        projection: row.projection,
        evidence_status: row.evidenceStatus,
        tier: row.tier,
        component_details: row.componentDetails,
        snapshot_kind: row.snapshotKind,
      }));
      await sql`
        INSERT INTO app_model_predictions (
          prop_external_id, slate_date, game_time, player, team, league,
          prop_type, sportsbook_line, sportsbook, odds, direction,
          model_score, edge_pct, projection, evidence_status, tier,
          component_details, snapshot_kind
        )
        SELECT
          item.external_id, item.slate_date::date, item.game_time::timestamptz,
          item.player, item.team, item.league, item.prop_type,
          item.sportsbook_line::numeric, item.sportsbook, item.odds,
          item.direction, item.model_score::numeric, item.edge_pct::numeric,
          item.projection::numeric, item.evidence_status, item.tier,
          item.component_details::jsonb, item.snapshot_kind
        FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS item(
          external_id text, slate_date text, game_time text, player text,
          team text, league text, prop_type text, sportsbook_line numeric,
          sportsbook text, odds text, direction text, model_score numeric,
          edge_pct numeric, projection numeric, evidence_status text,
          tier text, component_details jsonb, snapshot_kind text
        )
        ON CONFLICT (slate_date, prop_external_id) DO UPDATE SET
          snapshot_kind = CASE
            WHEN app_model_predictions.snapshot_kind = 'reconstructed'
              AND EXCLUDED.snapshot_kind = 'pre-game'
            THEN 'pre-game'
            ELSE app_model_predictions.snapshot_kind
          END,
          model_score = CASE
            WHEN app_model_predictions.snapshot_kind = 'reconstructed'
              AND EXCLUDED.snapshot_kind = 'pre-game'
            THEN EXCLUDED.model_score
            ELSE app_model_predictions.model_score
          END,
          edge_pct = CASE
            WHEN app_model_predictions.snapshot_kind = 'reconstructed'
              AND EXCLUDED.snapshot_kind = 'pre-game'
            THEN EXCLUDED.edge_pct
            ELSE app_model_predictions.edge_pct
          END,
          component_details = CASE
            WHEN app_model_predictions.snapshot_kind = 'reconstructed'
              AND EXCLUDED.snapshot_kind = 'pre-game'
            THEN EXCLUDED.component_details
            ELSE app_model_predictions.component_details
          END,
          captured_at = CASE
            WHEN app_model_predictions.snapshot_kind = 'reconstructed'
              AND EXCLUDED.snapshot_kind = 'pre-game'
            THEN CURRENT_TIMESTAMP
            ELSE app_model_predictions.captured_at
          END
      `;
    }
    return NextResponse.json({ inserted: eligibleRows.length, skipped: rows.length - eligibleRows.length });
  } catch (error) {
    console.error('Failed to save model lookback:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to save model lookback' },
      { status: 500 },
    );
  }
}
