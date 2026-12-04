import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function POST(request: Request) {
  if (!sql) {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured', code: 'DATABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const { 
      player, team, league, position, propType, gameTime,
      sportsbookLine, sportsbook, odds, 
      workloadScore, recentProdScore, matchupScore, marketScore 
    } = body;

    await sql`
      CREATE TABLE IF NOT EXISTS props (
        id SERIAL PRIMARY KEY,
        player VARCHAR(100) NOT NULL,
        team VARCHAR(20) NOT NULL,
        league VARCHAR(20) NOT NULL,
        position VARCHAR(20) DEFAULT 'ATH',
        "propType" VARCHAR(50) NOT NULL,
        "sportsbookLine" NUMERIC NOT NULL,
        sportsbook VARCHAR(50) DEFAULT 'FanDuel',
        odds VARCHAR(20) DEFAULT '-110',
        "workloadScore" NUMERIC,
        "recentProdScore" NUMERIC,
        "matchupScore" NUMERIC,
        "marketScore" NUMERIC,
        "gameTime" TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;

    const newProp = await sql`
      INSERT INTO props (
        player, team, league, position, "propType", "sportsbookLine",
        sportsbook, odds, "workloadScore", "recentProdScore", "matchupScore",
        "marketScore", "gameTime"
      )
      VALUES (
        ${player}, ${team}, ${league}, ${position || 'ATH'}, ${propType},
        ${sportsbookLine}, ${sportsbook || 'FanDuel'}, ${odds || '-110'},
        ${workloadScore}, ${recentProdScore}, ${matchupScore}, ${marketScore},
        ${gameTime || null}
      )
      RETURNING id
    `;

    return NextResponse.json({ success: true, propId: newProp[0].id });
  } catch (error) {
    console.error('Error creating prop:', error);
    return NextResponse.json({ error: 'Failed to create prop' }, { status: 500 });
  }
}