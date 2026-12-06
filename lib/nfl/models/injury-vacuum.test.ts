import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateNflInjuryVacuum } from './injury-vacuum';

const advanced = {
  targetShare: 0.24,
  carryShare: 0.45,
  airYardsShare: 0.3,
  wopr: 0.7,
  redZoneTouches: 2,
  seasonTargetShare: 0.23,
  seasonAirYardsShare: 0.31,
  seasonWopr: 0.69,
  cpoe: null,
  timeToThrow: null,
  rushYardsOverExpected: null,
  routeSeparation: 3,
};

test('redistributes an injured WR starter share only to the healthy position group', () => {
  const healthy = {
    gsisId: 'healthy',
    espnAthleteId: null,
    pfrId: null,
    playerName: 'Healthy Receiver',
    position: 'WR',
    team: 'KC',
    depthRank: 3,
  };
  const injured = {
    gsisId: 'injured',
    espnAthleteId: null,
    pfrId: null,
    playerName: 'Injured Receiver',
    position: 'WR',
    team: 'KC',
    depthRank: 1,
  };
  const result = calculateNflInjuryVacuum({
    playerName: healthy.playerName,
    team: 'KC',
    position: 'WR',
    injuries: [{
      gsisId: injured.gsisId,
      espnAthleteId: null,
      playerName: injured.playerName,
      team: 'KC',
      position: 'WR',
      status: 'Out',
      source: 'nflverse',
      note: null,
    }],
    identity: {
      byGsis: new Map([
        [healthy.gsisId, healthy],
        [injured.gsisId, injured],
      ]),
      byNameTeam: new Map(),
    },
    usage: new Map([
      [injured.gsisId, advanced],
    ]),
  });
  assert.ok(result.boostPct > 0);
  assert.deepEqual(result.affectedTeammates, [
    { playerName: 'Injured Receiver', status: 'Out' },
  ]);
});

test('does not apply a vacuum for non-starters or healthy injured status', () => {
  const backup = {
    gsisId: 'backup',
    espnAthleteId: null,
    pfrId: null,
    playerName: 'Backup Receiver',
    position: 'WR',
    team: 'KC',
    depthRank: 4,
  };
  const result = calculateNflInjuryVacuum({
    playerName: 'Healthy Receiver',
    team: 'KC',
    position: 'WR',
    injuries: [{
      gsisId: backup.gsisId,
      espnAthleteId: null,
      playerName: backup.playerName,
      team: 'KC',
      position: 'WR',
      status: 'Questionable',
      source: 'ESPN',
      note: null,
    }],
    identity: {
      byGsis: new Map([[backup.gsisId, backup]]),
      byNameTeam: new Map(),
    },
    usage: new Map([[backup.gsisId, advanced]]),
  });
  assert.equal(result.boostPct, 0);
  assert.deepEqual(result.affectedTeammates, []);
});
