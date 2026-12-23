const assert = require('node:assert/strict');
const { buildCanonicalState } = require('../dist/guidance/canonical');

const view = {
  gameVersion: 'V3_1_1', modeId: 'mode_single_20', mapId: 'act3autochess_m03',
  round: 3, hp: 17, maxHp: 30, deployCap: 9, gold: 23, price: 2,
  command: { id: 'aceffect_band_amiya', bandId: 'band_amiya' }, boss: { id: 'boss_1', enemyId: 'enemy_boss_1' },
  shop: [{ i: 0, n: '阿米娅', p: 3, lock: false }],
  board: [{ id: 101, star: 'elite', n: '阿米娅' }], bench: [],
  covenants: [{ id: 'samiShip', tier: 2 }],
};
const sim = {
  gameVersion: 'V3_1_1', modeId: 'mode_single_20', mapId: 'act3autochess_m03',
  round: 3, shopLevel: 4, funds: 99, bandId: 'band_amiya',
  initialHp: 30, deployCap: 9,
  board: [{ uid: 101, chessId: 'chess_amiya_elite', baseChessId: 'chess_amiya', charId: 'char_amiya', name: '阿米娅', x: 2, y: 4, dir: 1, items: ['item_a'], itemElites: [true], loadout: null }],
  bench: [{ uid: 202, chessId: 'chess_exusiai', baseChessId: 'chess_exusiai', charId: 'char_exusiai', name: '能天使', x: -1, y: -1, dir: -1, items: [], itemElites: [], loadout: null }],
  summons: [{ ownerUid: 101, ownerChessId: 'chess_amiya', ownerCharId: 'char_amiya', ownerName: '阿米娅', x: 5, y: 5, dir: 2 }],
  bonds: [{ id: 'samiShip', count: 3, layers: 5, active: true }],
  roundHistory: [{ round: 2, hp: 20, maxHp: 30, kills: 12, leaks: 1, loss: 3 }],
};

const actual = buildCanonicalState(view, sim);
assert.deepEqual(actual.meta, {
  gameVersion: 'V3_1_1', modeId: 'mode_single_20', mapId: 'act3autochess_m03', round: 3,
  hp: 17, initialHp: 30, deployCap: 9, gold: 23, level: 4, price: 2, strategyId: 'band_amiya', bossId: 'enemy_boss_1',
});
assert.deepEqual(actual.units.board[0], {
  uid: 101, chessId: 'chess_amiya_elite', charId: 'char_amiya', name: '阿米娅', x: 2, y: 4, dir: 1,
  elite: true, items: ['item_a'], itemElites: [true], loadout: null,
});
assert.equal(actual.units.bench[0].uid, 202);
assert.deepEqual(actual.summons, sim.summons);
assert.deepEqual(actual.history, sim.roundHistory);
assert.deepEqual(actual.bonds, [{ id: 'samiShip', count: 3, tier: 2, layers: 5, active: true }]);
assert.strictEqual(actual.shop, view.shop);
const plannedBosses = { normal: { enemyId: 'enemy_normal' }, hidden: { enemyId: 'enemy_hidden' } };
assert.equal(buildCanonicalState({ ...view, boss: null, plannedBosses }, sim).meta.bossId, 'enemy_normal');
assert.equal(buildCanonicalState({ ...view, plannedBosses }, sim).meta.bossId, view.boss.enemyId);
console.log('PASS canonical state mapping');
