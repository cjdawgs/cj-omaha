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

  await ensureAppPropsTable();
  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
  const rows = await sql`
    SELECT league, slate_date, props_count, credits_spent, credits_used,
      credits_remaining, last_request_credits, mode, refreshed_at
    FROM app_feed_syncs
    ORDER BY refreshed_at DESC
    LIMIT 1
  `;

  const syncStatus = await sql`
    SELECT value
    FROM app_settings
    WHERE key = 'sync_status'
  `;
  return NextResponse.json({
    ...(rows[0] ?? {
      credits_spent: 0,
      credits_used: null,
      credits_remaining: null,
      last_request_credits: 0,
    }),
    last_sync_times: syncStatus[0]?.value ?? {},
  });
}
