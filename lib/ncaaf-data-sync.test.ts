import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectNcaafDatasets,
  normalize_player_key,
  syncNcaafData,
} from './ncaaf-data-sync';

test('normalize_player_key strips suffixes and punctuation', () => {
  assert.equal(normalize_player_key('D.J. Smith Jr.'), 'djsmith');
  assert.equal(normalize_player_key('John Smith III'), 'johnsmith');
  assert.equal(normalize_player_key('José Smith IV'), 'josesmith');
});

test('sync collects and persists normalized joined datasets', async () => {
  const previousOddsKey = process.env.ODDS_API_KEY;
  const previousCfbdKey = process.env.CFBD_API_KEY;
  process.env.ODDS_API_KEY = 'test-odds';
  process.env.CFBD_API_KEY = 'test-cfbd';

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/events?')) {
      return Response.json([{
        id: 'event-1',
        commence_time: '2026-12-04T23:00:00Z',
        home_team: 'Liberty Flames',
        away_team: 'Utah Utes',
      }]);
    }
    if (url.includes('/events/event-1/odds')) {
      return Response.json({
        id: 'event-1',
        bookmakers: [{
          key: 'fanduel',
          title: 'FanDuel',
          markets: [{
            key: 'player_pass_yds',
            outcomes: [{
              name: 'Over',
              description: 'D.J. Smith Jr.',
              price: -110,
              point: 225.5,
            }],
          }],
        }],
      }, {
        headers: {
          'x-requests-last': '6',
          'x-requests-remaining': '494',
        },
      });
    }
    if (url.includes('/stats/player/season')) {
      return Response.json([{
        playerId: 7,
        player: 'D.J. Smith Jr.',
        team: 'Liberty',
        conference: 'CUSA',
        category: 'passing',
        statType: 'YDS',
        stat: 3000,
      }]);
    }
    if (url.includes('/player/usage')) {
      return Response.json([{
        playerId: 7,
        player: 'D.J. Smith Jr.',
        team: 'Liberty',
        conference: 'CUSA',
        overallUsage: 0.42,
      }]);
    }
    if (
      url.includes('/games?')
      || url.includes('/games/players?')
      || url.includes('/stats/season/advanced')
      || url.includes('/calendar?')
    ) {
      return Response.json([]);
    }
    if (url.includes('/injuries')) {
      return Response.json({
        injuries: [{
          displayName: 'Liberty Flames',
          injuries: [{
            status: 'Questionable',
            date: '2026-12-04T12:00:00Z',
            shortComment: 'Limited at practice.',
            athlete: {
              displayName: 'D.J. Smith Jr.',
              position: { abbreviation: 'QB' },
              team: { displayName: 'Liberty Flames' },
            },
          }],
        }],
      });
    }
    return new Response('Not found', { status: 404 });
  };

  try {
    let persisted = 0;
    const summary = await syncNcaafData(
      { teamFilter: 'Liberty', season: 2026 },
      {
        fetchImpl,
        persist: async (data) => {
          persisted += 1;
          assert.equal(data.props[0].player_key, 'djsmith');
          assert.equal(data.props[0].record_id, 'event-1_fanduel_player_pass_yds_djsmith_over');
          assert.equal(data.stats[0].player_key, 'djsmith');
          assert.equal(data.injuries[0].player_key, 'djsmith');
        },
      }
    );
    assert.equal(persisted, 1);
    assert.deepEqual(summary, {
      props_count: 1,
      stats_count: 2,
      injuries_count: 1,
      credits_spent: 6,
      credits_remaining: 494,
      provider_usage: {
        odds: {
          requests: 2,
          records: 1,
          credits_spent: 6,
          credits_remaining: 494,
          frozen: false,
        },
        cfbd: {
          requests: 5,
          records: 2,
          frozen: false,
        },
        espn: {
          requests: 1,
          records: 1,
          frozen: false,
        },
      },
      warnings: [],
    });
  } finally {
    if (previousOddsKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = previousOddsKey;
    if (previousCfbdKey === undefined) delete process.env.CFBD_API_KEY;
    else process.env.CFBD_API_KEY = previousCfbdKey;
  }
});

test('sync continues with warnings when keys or upstream data are unavailable', async () => {
  const previousOddsKey = process.env.ODDS_API_KEY;
  const previousCfbdKey = process.env.CFBD_API_KEY;
  delete process.env.ODDS_API_KEY;
  delete process.env.CFBD_API_KEY;

  try {
    const data = await collectNcaafDatasets(
      {},
      async () => new Response('Upstream unavailable', { status: 503 })
    );
    assert.equal(data.props.length, 0);
    assert.equal(data.stats.length, 0);
    assert.equal(data.injuries.length, 0);
    assert.match(data.summary.warnings.join(' '), /ODDS_API_KEY/);
    assert.match(data.summary.warnings.join(' '), /CFBD_API_KEY/);
    assert.match(data.summary.warnings.join(' '), /ESPN injuries unavailable/);
  } finally {
    if (previousOddsKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = previousOddsKey;
    if (previousCfbdKey === undefined) delete process.env.CFBD_API_KEY;
    else process.env.CFBD_API_KEY = previousCfbdKey;
  }
});

test('frozen providers make no upstream requests', async () => {
  let requests = 0;
  const data = await collectNcaafDatasets(
    { freezeOdds: true, freezeCfbd: true, freezeEspn: true },
    async () => {
      requests += 1;
      return Response.json([]);
    }
  );

  assert.equal(requests, 0);
  assert.equal(data.summary.provider_usage.odds.frozen, true);
  assert.equal(data.summary.provider_usage.cfbd.frozen, true);
  assert.equal(data.summary.provider_usage.espn.frozen, true);
  assert.match(data.summary.warnings.join(' '), /Odds API pull is frozen/);
});

test('sync scopes Odds API events to the selected date and kickoff windows', async () => {
  const previousOddsKey = process.env.ODDS_API_KEY;
  process.env.ODDS_API_KEY = 'test-odds';
  const requestedEventIds: string[] = [];

  try {
    const data = await collectNcaafDatasets(
      {
        slateDate: '2026-12-05',
        timeSlots: ['EARLY', 'LATE'],
        freezeCfbd: true,
        freezeEspn: true,
      },
      async (input) => {
        const url = String(input);
        if (url.includes('/events?')) {
          return Response.json([
            {
              id: 'early-event',
              commence_time: '2026-12-05T16:00:00Z',
              home_team: 'Liberty Flames',
              away_team: 'Utah Utes',
            },
            {
              id: 'afternoon-event',
              commence_time: '2026-12-05T21:00:00Z',
              home_team: 'Ohio Bobcats',
              away_team: 'Miami RedHawks',
            },
            {
              id: 'next-day-event',
              commence_time: '2026-12-06T16:00:00Z',
              home_team: 'Boise State Broncos',
              away_team: 'UNLV Rebels',
            },
          ]);
        }
        const eventId = url.match(/events\/([^/]+)\/odds/)?.[1];
        if (eventId) requestedEventIds.push(eventId);
        return Response.json({
          bookmakers: [],
        }, {
          headers: {
            'x-requests-last': '1',
            'x-requests-remaining': '99',
          },
        });
      }
    );

    assert.deepEqual(requestedEventIds, ['early-event']);
    assert.equal(data.summary.provider_usage.odds.requests, 2);
  } finally {
    if (previousOddsKey === undefined) delete process.env.ODDS_API_KEY;
    else process.env.ODDS_API_KEY = previousOddsKey;
  }
});
