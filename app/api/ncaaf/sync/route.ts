import { NextResponse } from 'next/server';
import { syncNcaafData } from '@/lib/ncaaf-data-sync';
import type { SpecificTimeSlot } from '@/lib/slates';
import { getOddsRefreshMode } from '@/lib/odds-refresh-mode';

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const body = await request.json() as {
      teamFilter?: string;
      season?: number;
      slateDate?: string;
      timeSlot?: string;
      timeSlots?: SpecificTimeSlot[];
      recentWindow?: 3 | 5 | 10;
      freezeOdds?: boolean;
      freezeCfbd?: boolean;
      freezeEspn?: boolean;
    };
    const summary = await syncNcaafData({
      ...body,
      freezeOdds: body.freezeOdds === true
        || await getOddsRefreshMode() === 'cached',
    });
    return NextResponse.json(summary);
  } catch (error) {
    console.error('NCAAF sync failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'NCAAF sync failed' },
      { status: 500 }
    );
  }
}
