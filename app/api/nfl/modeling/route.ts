import { NextResponse } from 'next/server';
import { syncNfl32 } from '@/lib/nfl/ingest/sync-nfl-3-2';
import {
  DEFAULT_NFL_LOOKAHEAD_DAYS,
  DEFAULT_NFL_LOOKBACK_DAYS,
} from '@/lib/nfl/data-window';

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const input = await request.json() as {
      slateDate?: string;
      season?: number;
      teamFilter?: string;
      lookbackDays?: number;
      lookAheadDays?: number;
    };
    if (!input.slateDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.slateDate)) {
      return NextResponse.json(
        { error: 'A valid slateDate is required' },
        { status: 400 }
      );
    }
    const lookbackDays = Math.min(730, Math.max(
      0,
      Number.isFinite(Number(input.lookbackDays))
        ? Number(input.lookbackDays)
        : DEFAULT_NFL_LOOKBACK_DAYS
    ));
    const lookAheadDays = Math.min(365, Math.max(
      0,
      Number.isFinite(Number(input.lookAheadDays))
        ? Number(input.lookAheadDays)
        : DEFAULT_NFL_LOOKAHEAD_DAYS
    ));
    return NextResponse.json(await syncNfl32({
      ...input,
      slateDate: input.slateDate,
      lookbackDays,
      lookAheadDays,
    }));
  } catch (error) {
    console.error('NFL 3.2 modeling failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'NFL 3.2 modeling failed' },
      { status: 500 }
    );
  }
}
