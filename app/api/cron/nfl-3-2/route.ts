import { NextResponse } from 'next/server';
import { syncNfl32 } from '@/lib/nfl/ingest/sync-nfl-3-2';
import { getDateInTimeZone } from '@/lib/slates';
import { resolveNflSeason } from '@/lib/nfl/data-window';

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');
  if (!secret) {
    return NextResponse.json(
      { error: 'CRON_SECRET is not configured' },
      { status: 503 }
    );
  }
  if (authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const date = new URL(request.url).searchParams.get('date')
    ?? getDateInTimeZone(new Date());
  try {
    const slateUrl = new URL(`/api/slate/autoload?league=NFL&date=${date}`, request.url);
    const slateResponse = await fetch(slateUrl, {
      headers: { 'user-agent': 'cj-omaha-nfl-3-2-cron' },
    });
    const slate = await slateResponse.json() as Record<string, unknown>;
    if (!slateResponse.ok) {
      return NextResponse.json({
        error: 'NFL odds refresh failed',
        details: slate,
      }, { status: 502 });
    }
    const result = await syncNfl32({
      slateDate: date,
      season: resolveNflSeason(date),
    });
    return NextResponse.json({ slate, modeling: result });
  } catch (error) {
    console.error('NFL 3.2 cron failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'NFL 3.2 cron failed' },
      { status: 500 }
    );
  }
}
