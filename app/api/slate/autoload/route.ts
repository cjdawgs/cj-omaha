// app/api/slate/autoload/route.ts
import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';

interface OddsOutcome {
  name: string;
  description?: string;
  price: number;
  point: number;
}

interface OddsMarket {
  key: string;
  outcomes: OddsOutcome[];
}

interface OddsBookmaker {
  key: string;
  title: string;
  markets: OddsMarket[];
}

interface OddsEvent {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: OddsBookmaker[];
}

const marketDetails: Record<string, { propType: string; position: string }> = {
  player_pass_yds: { propType: 'Passing Yds', position: 'QB' },
  player_rush_yds: { propType: 'Rushing Yds', position: 'RB' },
  player_reception_yds: { propType: 'Receiving Yds', position: 'WR' },
};

const getSportKeys = (league: string) => {
  if (league === 'NFL') return [{ league: 'NFL', key: 'americanfootball_nfl' }];
  if (league === 'ALL') {
    return [
      { league: 'NFL', key: 'americanfootball_nfl' },
      { league: 'NCAA', key: 'americanfootball_ncaaf' },
    ];
  }
  return [{ league: 'NCAA', key: 'americanfootball_ncaaf' }];
};

export async function GET(request: Request) {
  if (!sql) {
    return NextResponse.json(
      { success: false, error: 'DATABASE_URL is not configured', code: 'DATABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const league = searchParams.get('league') || 'NCAA';
  const date = searchParams.get('date') || new Date().toISOString().split('T')[0];

  try {
    await ensureAppPropsTable();

    const apiKey = process.env.ODDS_API_KEY;

    if (!apiKey) {
      const cachedProps = league === 'ALL'
        ? await sql`
            SELECT count(*)::int AS count
            FROM app_props
            WHERE "gameTime"::date = ${date}::date
          `
        : await sql`
            SELECT count(*)::int AS count
            FROM app_props
            WHERE league = ${league}
              AND "gameTime"::date = ${date}::date
          `;
      const count = cachedProps[0]?.count ?? 0;

      return NextResponse.json({
        success: true,
        count,
        mode: 'cached',
        message: count > 0
          ? `Showing ${count} current Neon props. Configure ODDS_API_KEY in Vercel to refresh live.`
          : 'No stored props are available yet. Configure ODDS_API_KEY in Vercel to enable live loading.',
      });
    }

    const markets = Object.keys(marketDetails).join(',');
    const importedProps: Array<{
      externalId: string;
      player: string;
      team: string;
      league: string;
      position: string;
      propType: string;
      sportsbookLine: number;
      sportsbook: string;
      odds: string;
      gameTime: string;
    }> = [];

    for (const sport of getSportKeys(league)) {
      const eventsResponse = await fetch(
        `https://api.the-odds-api.com/v4/sports/${sport.key}/events?apiKey=${encodeURIComponent(apiKey)}&dateFormat=iso`,
        { next: { revalidate: 60 } }
      );
      if (!eventsResponse.ok) {
        throw new Error(`Odds API events request failed with ${eventsResponse.status}`);
      }

      const events = await eventsResponse.json() as OddsEvent[];
      const selectedEvents = events.filter((event) =>
        event.commence_time.slice(0, 10) === date
      );

      for (const event of selectedEvents) {
        const oddsResponse = await fetch(
          `https://api.the-odds-api.com/v4/sports/${sport.key}/events/${event.id}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=us&markets=${markets}&oddsFormat=american&dateFormat=iso`,
          { next: { revalidate: 60 } }
        );
        if (!oddsResponse.ok) {
          throw new Error(`Odds API market request failed with ${oddsResponse.status}`);
        }

        const eventOdds = await oddsResponse.json() as OddsEvent;
        const bookmaker = eventOdds.bookmakers?.find((candidate) =>
          candidate.markets.some((market) => market.outcomes.length > 0)
        );
        if (!bookmaker) continue;

        for (const market of bookmaker.markets) {
          const details = marketDetails[market.key];
          if (!details) continue;

          const players = new Map<string, OddsOutcome>();
          for (const outcome of market.outcomes) {
            if (outcome.name.toLowerCase() !== 'over' || !outcome.description) continue;
            players.set(outcome.description, outcome);
          }

          for (const [player, outcome] of players) {
            importedProps.push({
              externalId: `${event.id}:${bookmaker.key}:${market.key}:${player}`,
              player,
              team: 'TBD',
              league: sport.league,
              position: details.position,
              propType: details.propType,
              sportsbookLine: outcome.point,
              sportsbook: bookmaker.title,
              odds: String(outcome.price),
              gameTime: event.commence_time,
            });
          }
        }
      }
    }

    if (importedProps.length === 0) {
      return NextResponse.json({
        success: true,
        count: 0,
        message: `No current player props were published for ${league} on ${date}.`,
      });
    }

    for (const prop of importedProps) {
      await sql`
        INSERT INTO app_props (
          external_id, player, team, league, position, "propType",
          "sportsbookLine", sportsbook, odds, "gameTime", source
        )
        VALUES (
          ${prop.externalId}, ${prop.player}, ${prop.team}, ${prop.league},
          ${prop.position}, ${prop.propType}, ${prop.sportsbookLine},
          ${prop.sportsbook}, ${prop.odds}, ${prop.gameTime}, 'odds_api'
        )
        ON CONFLICT (external_id) DO UPDATE SET
          "sportsbookLine" = EXCLUDED."sportsbookLine",
          sportsbook = EXCLUDED.sportsbook,
          odds = EXCLUDED.odds,
          "gameTime" = EXCLUDED."gameTime"
      `;
    }

    return NextResponse.json({
      success: true,
      count: importedProps.length,
      message: `Loaded ${importedProps.length} current player props.`,
    });

  } catch (error) {
    console.error('Live slate sync error:', error);
    return NextResponse.json({ error: 'Failed to sync live data', details: String(error) }, { status: 500 });
  }
}