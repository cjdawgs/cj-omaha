import { NextResponse } from 'next/server';
import { getEnrichedNcaafProps } from '@/lib/ncaaf-data-sync';

export async function GET() {
  try {
    return NextResponse.json(await getEnrichedNcaafProps());
  } catch (error) {
    console.error('Failed to fetch enriched NCAAF props:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch NCAAF props' },
      { status: 500 }
    );
  }
}
