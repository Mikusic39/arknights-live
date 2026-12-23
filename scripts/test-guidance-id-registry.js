const assert = require('node:assert/strict');
const registry = require('../dist/guidance/id-registry');

const base = registry.operatorByCharId('char_499_kaitou');
assert.equal(base.ok, true);
assert.equal(base.value.gaoyaCharId, 'char_499_kaitou');
assert.equal(registry.operatorByChessId(base.value.chessId).value.charId, base.value.charId);
assert.equal(registry.operatorByChessId(base.value.identifier).value.charId, base.value.charId);
assert.equal(registry.operatorByChessId(String(base.value.identifier)).value.charId, base.value.charId);
assert.equal(registry.operatorByCharId('char_missing').ok, false);
assert.equal(registry.operatorByChessIdentity('char_615_acspec', 'chess_char_5_19_a').value.charId, 'char_322_lmlee');
assert.equal(registry.operatorByChessIdentity('char_615_acspec', 'chess_char_4_05_b').value.charId, 'char_400_weedy');
for (const id of ['char_615_acspec', 'char_499_kaitou', 'constructor']) {
  assert.equal(registry.operatorByChessIdentity(id, 'chess_char_1_14_a').ok, false);
}

const item = registry.itemByChessId('chess_item_1_01_e_a');
assert.equal(item.ok, true);
assert.equal(registry.itemByChessId(item.value.identifier).value.itemId, item.value.itemId);
assert.equal(registry.itemByItemId(item.value.itemId).value.chessId, item.value.chessId);
assert.equal(registry.itemByItemId('item_missing').ok, false);
assert.deepEqual(registry.parseEliteSuffix('chess_item_1_01_e_b'), { baseId: 'chess_item_1_01_e_a', elite: true });

for (const [alId, productId] of [['yanShip', 'yan'], ['sargonShip', 'sargon'], ['soloShip', 'solo']]) {
  assert.equal(registry.covenantToGaoya(alId).value, productId);
  assert.equal(registry.covenantToCanonical(productId).value, alId);
}
assert.equal(registry.coverage().covenants, 26);
assert.equal(registry.covenantToGaoya('unknownShip').ok, false);

assert.equal(registry.toGaoyaMapId('act3autochess_m01').value, 'm01');
assert.equal(registry.toCanonicalMapId('m10').value, 'act3autochess_m10');
assert.equal(registry.toGaoyaMapId('act3autochess_bad').ok, false);
assert.equal(registry.toCanonicalMapId('m99').ok, false);

assert.equal(registry.bossToGaoya('enemy_9013_acstmk_2').value, 'enemy_9013_acstmk');
assert.equal(registry.enemyToGaoya('enemy_9013_acstmk_2').value, 'enemy_9013_acstmk');
assert.equal(registry.enemyToGaoya('enemy_missing').ok, false);
assert.equal(registry.strategyToGaoya('band_amiya').value, 'band_amiya');
assert.equal(registry.strategyToGaoya('band_missing').ok, false);
assert.equal(registry.dataVersionFromGameVersion('V3_1_1').value, 'act3autochess@V3_1_1');
assert.equal(registry.dataVersionFromGameVersion('V2_0').ok, false);

assert.deepEqual(registry.canUseShopPolicy({ modeId: 'mode_single_20', gameVersion: 'V3_1_1' }), { supported: true });
assert.equal(registry.canUseShopPolicy({ modeId: 'mode_single_1', gameVersion: 'V3_1' }).supported, true);
assert.equal(registry.canUseShopPolicy({ modeId: 'mode_multi_1', gameVersion: 'V3_1_1' }).supported, false);
assert.match(registry.canUseShopPolicy({ modeId: 'mode_multi_1', gameVersion: 'V3_1_1' }).reason, /单人/);
assert.equal(registry.canUseShopPolicy({ modeId: 'mode_single_20', gameVersion: 'V2_0' }).supported, false);
assert(registry.coverage().operators > 0 && registry.coverage().items > 0 && registry.coverage().maps === 10);
assert(registry.getMissing().some((entry) => entry.input === 'char_4221_ju' && entry.code === 'unmapped'));
assert.equal(registry.coverage().unmappedGaoyaItems.length, 51);
console.log('PASS IdRegistry mappings, diagnostics, coverage and ShopPolicy gates');
