import { NextResponse } from 'next/server';
import { ingestNfl32 } from '@/lib/services/nfl-props-ingest';

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const input = await request.json() as {
      slateDate?: string;
      season?: number;
      teamFilter?: string;
    };
    if (!input.slateDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.slateDate)) {
      return NextResponse.json(
        { error: 'A valid slateDate is required' },
        { status: 400 }
      );
    }
    return NextResponse.json(await ingestNfl32(input as {
      slateDate: string;
      season?: number;
      teamFilter?: string;
    }));
  } catch (error) {
    console.error('NFL 3.2 modeling failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'NFL 3.2 modeling failed' },
      { status: 500 }
    );
  }
}
