import { NextResponse } from 'next/server';
import { DATA_DICTIONARY } from '@/lib/data-dictionary';

export async function GET() {
  return NextResponse.json(DATA_DICTIONARY);
}
