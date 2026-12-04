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
  const rows = await sql`
    SELECT league, slate_date, props_count, credits_spent, credits_used,
      credits_remaining, last_request_credits, mode, refreshed_at
    FROM app_feed_syncs
    ORDER BY refreshed_at DESC
    LIMIT 1
  `;

  return NextResponse.json(rows[0] ?? null);
}
