import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NFL_DATA_SOURCE_IDS,
  buildNflDataSources,
} from './source-health';

test('source provenance retains visibility for all nine feeds', () => {
  const health = Object.fromEntries(
    NFL_DATA_SOURCE_IDS.map((source) => [source, source === 'nflverse_stats_player'])
  ) as Record<typeof NFL_DATA_SOURCE_IDS[number], boolean>;
  const result = buildNflDataSources(2026, health, {
    nflverse_snap_counts: {
      status: 'feed_loaded_no_player_match',
      rowsLoaded: 16_801,
      playerMatched: false,
      reason: 'Feed healthy; no matching player row.',
    },
  });

  assert.equal(result.sourceDetails?.length, 9);
  assert.equal(result.sourceDetails?.find(
    (source) => source.id === 'nflverse_snap_counts'
  )?.status, 'feed_loaded_no_player_match');
  assert.deepEqual(result.sourcesLoaded, ['nflverse_stats_player']);
  assert.equal(result.sourcesMissing.length, 8);
});
