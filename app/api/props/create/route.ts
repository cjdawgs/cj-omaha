import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';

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

    await ensureAppPropsTable();

    const newProp = await sql`
      INSERT INTO app_props (
        player, team, league, position, "propType", "sportsbookLine",
        sportsbook, odds, "workloadScore", "recentProdScore", "matchupScore",
        "marketScore", "gameTime", sport_type, game_date
      )
      VALUES (
        ${player}, ${team}, ${league}, ${position || 'ATH'}, ${propType},
        ${sportsbookLine}, ${sportsbook || 'FanDuel'}, ${odds || '-110'},
        ${workloadScore}, ${recentProdScore}, ${matchupScore}, ${marketScore},
        ${gameTime || null},
        ${league === 'NFL' ? 'nfl' : 'ncaaf'},
        ${gameTime ? String(gameTime).slice(0, 10) : null}
      )
      RETURNING id
    `;

    return NextResponse.json({ success: true, propId: newProp[0].id });
  } catch (error) {
    console.error('Error creating prop:', error);
    return NextResponse.json({ error: 'Failed to create prop' }, { status: 500 });
  }
}