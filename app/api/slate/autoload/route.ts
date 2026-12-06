// app/api/slate/autoload/route.ts
import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureAppPropsTable } from '@/lib/app-props';
import { getDateInTimeZone } from '@/lib/slates';
import { getOddsRefreshMode } from '@/lib/odds-refresh-mode';
import { NFL_SPECIALTY_MARKETS } from '@/lib/nfl/markets';
import { persistSyncStatus } from '@/lib/sync-status';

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

interface CreditUsage {
  spent: number;
  used: number | null;
  remaining: number | null;
  lastRequest: number;
}

const specialtyMarketKeys = NFL_SPECIALTY_MARKETS.map((market) => market.key);
const specialtyMarketKeySet = new Set(specialtyMarketKeys);

const marketDetails: Record<string, { propType: string; position: string }> = {
  player_pass_yds: { propType: 'Passing Yds', position: 'QB' },
  player_pass_tds: { propType: 'Passing TDs', position: 'QB' },
  player_pass_attempts: { propType: 'Pass Attempts', position: 'QB' },
  player_pass_completions: { propType: 'Pass Completions', position: 'QB' },
  player_rush_yds: { propType: 'Rushing Yds', position: 'RB' },
  player_reception_yds: { propType: 'Receiving Yds', position: 'WR' },
  player_receptions: { propType: 'Receptions', position: 'WR' },
  ...Object.fromEntries(
    NFL_SPECIALTY_MARKETS.map((market) => [
      market.key,
      { propType: market.propType, position: market.position },
    ])
  ),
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

const normalizePlayerName = (name: string) =>
  name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const readCreditHeaders = (response: Response): CreditUsage => {
  const lastRequest = Number(response.headers.get('x-requests-last') ?? 0);
  return {
    spent: Number.isFinite(lastRequest) ? lastRequest : 0,
    used: Number(response.headers.get('x-requests-used')) || null,
    remaining: Number(response.headers.get('x-requests-remaining')) || null,
    lastRequest: Number.isFinite(lastRequest) ? lastRequest : 0,
  };
};

const median = (values: number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  if (sorted.length === 0) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
};

const vigFreeProbability = (price: number, oppositePrice: number | undefined) => {
  const implied = (value: number) => value > 0
    ? 100 / (value + 100)
    : Math.abs(value) / (Math.abs(value) + 100);
  const probability = implied(price);
  if (oppositePrice === undefined) return probability;
  const opposite = implied(oppositePrice);
  return probability / (probability + opposite);
};

const nflGameMarket = (event: OddsEvent) => {
  const homeSpreads: number[] = [];
  const totals: number[] = [];
  const homePrices: number[] = [];
  const awayPrices: number[] = [];
  for (const bookmaker of event.bookmakers ?? []) {
    for (const market of bookmaker.markets) {
      if (market.key === 'spreads') {
        homeSpreads.push(...market.outcomes
          .filter((outcome) => outcome.name === event.home_team)
          .map((outcome) => outcome.point)
          .filter(Number.isFinite));
      } else if (market.key === 'totals') {
        totals.push(...market.outcomes
          .filter((outcome) => outcome.name.toLowerCase() === 'over')
          .map((outcome) => outcome.point)
          .filter(Number.isFinite));
      } else if (market.key === 'h2h') {
        homePrices.push(...market.outcomes
          .filter((outcome) => outcome.name === event.home_team)
          .map((outcome) => outcome.price));
        awayPrices.push(...market.outcomes
          .filter((outcome) => outcome.name === event.away_team)
          .map((outcome) => outcome.price));
      }
    }
  }
  const homeMoneyline = median(homePrices);
  const awayMoneyline = median(awayPrices);
  return {
    homeSpread: homeSpreads.length ? median(homeSpreads) : null,
    total: totals.length ? median(totals) : null,
    homeWinProbability: homePrices.length && awayPrices.length
      ? vigFreeProbability(homeMoneyline, awayMoneyline)
      : null,
  };
};

interface EspnCompetitor {
  team: {
    id: string;
    displayName: string;
    abbreviation?: string;
  };
}

interface EspnEvent {
  name: string;
  competitions: Array<{
    competitors: EspnCompetitor[];
  }>;
}

interface EspnAthlete {
  displayName: string;
  position?: {
    abbreviation?: string;
  };
}

interface PlayerDetails {
  team: string;
  teamName: string;
  position: string;
}

async function getRosterDetails(
  league: string,
  date: string,
  events: OddsEvent[]
): Promise<Map<string, PlayerDetails[]>> {
  const details = new Map<string, PlayerDetails[]>();
  const espnSport = league === 'NFL' ? 'football/nfl' : 'football/college-football';
  const dateKey = date.replaceAll('-', '');
  const scoreboardResponse = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/scoreboard?dates=${dateKey}&limit=100`,
    { next: { revalidate: 300 } }
  );
  if (!scoreboardResponse.ok) return details;

  const scoreboard = await scoreboardResponse.json() as { events?: EspnEvent[] };
  const eventTeams = new Set(events.flatMap((event) => [event.home_team, event.away_team]));
  const teams = (scoreboard.events ?? [])
    .flatMap((event) => event.competitions[0]?.competitors ?? [])
    .filter((competitor) => eventTeams.has(competitor.team.displayName));

  await Promise.all(teams.map(async (competitor) => {
    const rosterResponse = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/${espnSport}/teams/${competitor.team.id}/roster?season=${date.slice(0, 4)}`,
      { next: { revalidate: 3600 } }
    );
    if (!rosterResponse.ok) return;

    const roster = await rosterResponse.json() as {
      athletes?: Array<{ items?: EspnAthlete[] }>;
    };
    for (const group of roster.athletes ?? []) {
      for (const athlete of group.items ?? []) {
        const key = normalizePlayerName(athlete.displayName);
        const candidates = details.get(key) ?? [];
        candidates.push({
          team: competitor.team.abbreviation || competitor.team.displayName,
          teamName: competitor.team.displayName,
          position: athlete.position?.abbreviation || 'ATH',
        });
        details.set(key, candidates);
      }
    }
  }));

  return details;
}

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
    const oddsRefreshMode = await getOddsRefreshMode();

    if (!apiKey || oddsRefreshMode === 'cached') {
      const cachedProps = league === 'ALL'
        ? await sql`
            SELECT count(*)::int AS count
            FROM app_props
              WHERE ("gameTime" AT TIME ZONE 'America/New_York')::date = ${date}::date
          `
        : await sql`
            SELECT count(*)::int AS count
            FROM app_props
            WHERE league = ${league}
              AND ("gameTime" AT TIME ZONE 'America/New_York')::date = ${date}::date
          `;
      const count = cachedProps[0]?.count ?? 0;
      const syncRows = await sql`
        SELECT credits_spent, credits_used, credits_remaining,
          last_request_credits, refreshed_at
        FROM app_feed_syncs
        ORDER BY refreshed_at DESC
        LIMIT 1
      `;
      await persistSyncStatus({ slate: new Date().toISOString() });

      return NextResponse.json({
        success: true,
        count,
        mode: 'cached',
        message: count > 0
          ? `Showing ${count} retained Neon props. Odds API refresh is safely disabled; stored NCAA/NFL data was not changed.`
          : `No stored props are available for this scope. Odds API refresh is safely disabled${apiKey ? '.' : ' and the API key is not configured.'}`,
        credits: syncRows[0] ?? null,
      });
    }

    const playerMarkets = Object.keys(marketDetails).join(',');
    const corePlayerMarkets = Object.keys(marketDetails)
      .filter((key) => !specialtyMarketKeySet.has(key))
      .join(',');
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
      bookmakerCount: number;
      consensusLine: number;
      rosterVerified: boolean;
      marketScore: number;
      direction: 'over' | 'under';
      homeTeam: string;
      awayTeam: string;
      marketProbability?: number | null;
      liveSpread?: number | null;
      liveTotal?: number | null;
    }> = [];
    let creditsSpent = 0;
    let creditsUsed: number | null = null;
    let creditsRemaining: number | null = null;
    let lastRequestCredits = 0;

    for (const sport of getSportKeys(league)) {
      const marketBatches = sport.league === 'NFL'
        ? [`${corePlayerMarkets},h2h,spreads,totals`, specialtyMarketKeys.join(',')]
        : [playerMarkets];
      const eventsResponse = await fetch(
        `https://api.the-odds-api.com/v4/sports/${sport.key}/events?apiKey=${encodeURIComponent(apiKey)}&dateFormat=iso`,
        { next: { revalidate: 60 } }
      );
      if (!eventsResponse.ok) {
        throw new Error(`Odds API events request failed with ${eventsResponse.status}`);
      }
      const eventCredits = readCreditHeaders(eventsResponse);
      creditsSpent += eventCredits.spent;
      creditsUsed = eventCredits.used;
      creditsRemaining = eventCredits.remaining;
      lastRequestCredits = eventCredits.lastRequest;

      const events = await eventsResponse.json() as OddsEvent[];
      const selectedEvents = events.filter((event) =>
        getDateInTimeZone(event.commence_time) === date
      );
      const rosterDetails = await getRosterDetails(sport.league, date, selectedEvents);

      for (const event of selectedEvents) {
        const eventOddsResponses: OddsEvent[] = [];
        const specialtyWarnings: string[] = [];
        for (const [batchIndex, markets] of marketBatches.entries()) {
          const oddsResponse = await fetch(
            `https://api.the-odds-api.com/v4/sports/${sport.key}/events/${event.id}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=us&markets=${markets}&oddsFormat=american&dateFormat=iso`,
            { next: { revalidate: 60 } }
          );
          if (!oddsResponse.ok) {
            if (sport.league === 'NFL' && batchIndex === 1) {
              specialtyWarnings.push(
                `Specialty markets unavailable for ${event.away_team} at ${event.home_team} (${oddsResponse.status}).`
              );
              continue;
            }
            throw new Error(`Odds API market request failed with ${oddsResponse.status}`);
          }
          const oddsCredits = readCreditHeaders(oddsResponse);
          creditsSpent += oddsCredits.spent;
          creditsUsed = oddsCredits.used;
          creditsRemaining = oddsCredits.remaining;
          lastRequestCredits = oddsCredits.lastRequest;
          eventOddsResponses.push(await oddsResponse.json() as OddsEvent);
        }

        const eventOdds = eventOddsResponses[0] ?? event;
        const liveMarket = sport.league === 'NFL'
          ? nflGameMarket(eventOdds)
          : { homeSpread: null, total: null, homeWinProbability: null };
        const bookmakers = eventOddsResponses
          .flatMap((response) => response.bookmakers ?? [])
          .sort((left, right) =>
            Number(right.key === 'fanduel') - Number(left.key === 'fanduel')
          );
        const playerMarkets = new Map<string, {
          details: { propType: string; position: string };
          outcome: OddsOutcome;
          bookmaker: OddsBookmaker;
          bookmakerKeys: Set<string>;
          points: number[];
          oppositeOdds?: number;
        }>();

        for (const bookmaker of bookmakers) {
          for (const market of bookmaker.markets) {
            const details = marketDetails[market.key];
            if (!details) continue;

            for (const outcome of market.outcomes) {
              const direction = outcome.name.toLowerCase();
              if ((direction !== 'over' && direction !== 'under') || !outcome.description) continue;
              const key = `${market.key}:${normalizePlayerName(outcome.description)}:${direction}`;
              const current = playerMarkets.get(key);
              if (!current) {
                playerMarkets.set(key, {
                  details,
                  outcome,
                  bookmaker,
                  bookmakerKeys: new Set([bookmaker.key]),
                  points: [outcome.point],
                  oppositeOdds: market.outcomes.find((candidate) =>
                    candidate.description === outcome.description
                    && candidate.point === outcome.point
                    && candidate.name.toLowerCase() !== direction
                    && ['over', 'under'].includes(candidate.name.toLowerCase())
                  )?.price,
                });
              } else {
                current.bookmakerKeys.add(bookmaker.key);
                current.points.push(outcome.point);
              }
            }
          }
        }

        if (specialtyWarnings.length > 0 && playerMarkets.size === 0) {
          console.warn(specialtyWarnings.join(' '));
        }

        for (const [
          marketPlayerKey,
          { details, outcome, bookmaker, bookmakerKeys, points, oppositeOdds },
        ] of playerMarkets) {
          const player = outcome.description as string;
          const eventTeams = new Set([
            normalizePlayerName(event.home_team),
            normalizePlayerName(event.away_team),
          ]);
          const rosterCandidates = rosterDetails.get(normalizePlayerName(player)) ?? [];
          const matchingCandidates = rosterCandidates.filter((candidate) =>
            eventTeams.has(normalizePlayerName(candidate.teamName))
          );
          const rosterPlayer = matchingCandidates.length === 1
            ? matchingCandidates[0]
            : undefined;
          importedProps.push({
            externalId: `${event.id}:${marketPlayerKey}`,
            player,
            team: rosterPlayer?.team || `${event.away_team} / ${event.home_team}`,
            league: sport.league,
            position: rosterPlayer?.position || details.position,
            propType: details.propType,
            sportsbookLine: outcome.point,
            sportsbook: bookmaker.title,
            odds: String(outcome.price),
            gameTime: event.commence_time,
            bookmakerCount: bookmakerKeys.size,
            consensusLine: median(points),
            rosterVerified: Boolean(rosterPlayer),
            marketScore: Math.min(100, 40 + bookmakerKeys.size * 12),
            direction: marketPlayerKey.endsWith(':under') ? 'under' : 'over',
            homeTeam: event.home_team,
            awayTeam: event.away_team,
            marketProbability: vigFreeProbability(outcome.price, oppositeOdds),
            liveSpread: liveMarket.homeSpread,
            liveTotal: liveMarket.total,
          });
        }
      }
    }

    if (importedProps.length === 0) {
      await sql`
        INSERT INTO app_feed_syncs (
          league, slate_date, props_count, credits_spent, credits_used,
          credits_remaining, last_request_credits
        )
        VALUES (
          ${league}, ${date}, 0, ${creditsSpent}, ${creditsUsed},
          ${creditsRemaining}, ${lastRequestCredits}
        )
      `;
      return NextResponse.json({
        success: true,
        count: 0,
        message: `No current player props were published for ${league} on ${date}.`,
        credits: {
          credits_spent: creditsSpent,
          credits_used: creditsUsed,
          credits_remaining: creditsRemaining,
          last_request_credits: lastRequestCredits,
        },
      });
    }

    if (league === 'ALL') {
      await sql`
        DELETE FROM app_props
        WHERE source = 'odds_api'
          AND ("gameTime" AT TIME ZONE 'America/New_York')::date = ${date}::date
      `;
    } else {
      await sql`
        DELETE FROM app_props
        WHERE source = 'odds_api'
          AND league = ${league}
          AND ("gameTime" AT TIME ZONE 'America/New_York')::date = ${date}::date
      `;
    }

    for (const prop of importedProps) {
      await sql`
        INSERT INTO app_props (
          external_id, player, team, league, position, "propType",
          "sportsbookLine", sportsbook, odds, "gameTime", source, direction,
          bookmakers_count, consensus_line, roster_verified, "marketScore",
          model_payload, sport_type, game_date
        )
        VALUES (
          ${prop.externalId}, ${prop.player}, ${prop.team}, ${prop.league},
          ${prop.position}, ${prop.propType}, ${prop.sportsbookLine},
          ${prop.sportsbook}, ${prop.odds}, ${prop.gameTime}, 'odds_api',
          ${prop.direction}, ${prop.bookmakerCount}, ${prop.consensusLine},
          ${prop.rosterVerified}, ${prop.marketScore},
          ${JSON.stringify({
            homeTeam: prop.homeTeam,
            awayTeam: prop.awayTeam,
            ...(prop.league === 'NFL' ? {
              marketProbability: prop.marketProbability,
              liveSpread: prop.liveSpread,
              liveTotal: prop.liveTotal,
            } : {}),
          })}::jsonb
          , ${prop.league === 'NFL' ? 'nfl' : 'ncaaf'}
          , ${date}::date
        )
        ON CONFLICT (external_id) DO UPDATE SET
          team = EXCLUDED.team,
          position = EXCLUDED.position,
          "sportsbookLine" = EXCLUDED."sportsbookLine",
          sportsbook = EXCLUDED.sportsbook,
          odds = EXCLUDED.odds,
          "gameTime" = EXCLUDED."gameTime",
          direction = EXCLUDED.direction,
          bookmakers_count = EXCLUDED.bookmakers_count,
          consensus_line = EXCLUDED.consensus_line,
          roster_verified = EXCLUDED.roster_verified,
          "marketScore" = EXCLUDED."marketScore",
          sport_type = EXCLUDED.sport_type,
          game_date = EXCLUDED.game_date,
          model_payload = COALESCE(app_props.model_payload, '{}'::jsonb)
            || EXCLUDED.model_payload
      `;
    }

    await sql`
      INSERT INTO app_feed_syncs (
        league, slate_date, props_count, credits_spent, credits_used,
        credits_remaining, last_request_credits
      )
      VALUES (
        ${league}, ${date}, ${importedProps.length}, ${creditsSpent},
        ${creditsUsed}, ${creditsRemaining}, ${lastRequestCredits}
      )
    `;
    await persistSyncStatus({ slate: new Date().toISOString() });
    const specialtyCount = importedProps.filter((prop) =>
      /Field Goals|Kicking Points|Punts|Punt Yards|Punt Average|Longest Punt|Tackles|Sacks|Defensive Interceptions/.test(prop.propType)
    ).length;

    return NextResponse.json({
      success: true,
      count: importedProps.length,
      marketCoverage: Object.fromEntries(
        Object.entries(Object.groupBy(importedProps, (prop) => prop.propType))
          .map(([propType, props]) => [propType, props?.length ?? 0])
      ),
      message: specialtyCount > 0
        ? `Loaded ${importedProps.length} current player props, including ${specialtyCount} kicker, punter, or defense rows.`
        : `Loaded ${importedProps.length} current player props. No kicker, punter, or defense markets were published for this slate.`,
      credits: {
        credits_spent: creditsSpent,
        credits_used: creditsUsed,
        credits_remaining: creditsRemaining,
        last_request_credits: lastRequestCredits,
      },
    });

  } catch (error) {
    console.error('Live slate sync error:', error);
    return NextResponse.json({ error: 'Failed to sync live data', details: String(error) }, { status: 500 });
  }
}