import { NextResponse } from 'next/server';
import { getModelingFeatures, syncModelingData } from '@/lib/ncaaf-modeling-sync';

export const maxDuration = 300;

export async function GET() {
  try {
    return NextResponse.json(await getModelingFeatures());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load modeling features' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const input = await request.json() as {
      full?: boolean;
      season?: number;
      slateDate?: string;
      teamFilter?: string;
    };
    return NextResponse.json(await syncModelingData(input));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Modeling sync failed' },
      { status: 500 }
    );
  }
}
