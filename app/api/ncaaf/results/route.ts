import { NextResponse } from 'next/server';
import { syncHistoricalResults } from '@/lib/ncaaf-modeling-sync';

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const input = await request.json() as {
      season?: number;
      slateDate?: string;
      teamFilter?: string;
    };
    if (!input.slateDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.slateDate)) {
      return NextResponse.json(
        { error: 'A valid slateDate is required' },
        { status: 400 }
      );
    }
    return NextResponse.json(await syncHistoricalResults(input));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load official results' },
      { status: 500 }
    );
  }
}
