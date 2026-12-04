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

  try {
    await ensureAppPropsTable();

    const props = await sql`SELECT * FROM app_props ORDER BY id DESC`;
    return NextResponse.json(props);
  } catch (error) {
    console.error('Failed to fetch props:', error);
    return NextResponse.json({ error: 'Failed to fetch props', details: String(error) }, { status: 500 });
  }
}