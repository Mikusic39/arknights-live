const assert = require('node:assert/strict');
const { LiveShopTracker } = require('../dist/guidance/live-shop-tracker');

function cell(i, name, overrides = {}) {
  return {
    i,
    n: name,
    p: 3,
    lock: false,
    chess: 100 + i,
    kind: 'char',
    av: `char_${i}`,
    tier: 1,
    ...overrides,
  };
}

function makeShop(prefix) {
  return [
    cell(0, `${prefix}装备`, { kind: 'item', av: undefined, p: 2, chess: 900 }),
    cell(1, `${prefix}干员1`),
    cell(2, `${prefix}干员2`),
    cell(3, `${prefix}干员3`),
    cell(4, `${prefix}干员4`),
    cell(5, `${prefix}干员5`),
  ];
}

function makeView(overrides = {}) {
  return {
    gameVersion: 'V3_1_1',
    modeId: 'mode_single_20',
    mapId: 'act3autochess_m01',
    round: 1,
    phase: 'rest',
    term: 3,
    price: 4,
    gold: 30,
    shopSlots: 6,
    shop: makeShop('A'),
    ...overrides,
  };
}

function makeStep(kind, state, detail = '') {
  return { id: 1, at: 0, kind, label: '', detail, state };
}

// 主流程：开局 → 买 → 刷新 → 升级 → 锁/解锁 → 装备 → 卖出 → 买装备 → 下一回合
{
  const tracker = new LiveShopTracker();
  const startView = makeView();
  let snap = tracker.observe(startView, [makeStep('start', startView)]);
  assert.equal(snap.round, 1);
  assert.equal(snap.roundActionsComplete, true);
  assert.equal(snap.actions, 0);
  assert.equal(snap.slots.length, 6);
  assert.equal(snap.equipmentSlot, 0);
  assert.equal(snap.refreshCost, 1);
  assert.equal(snap.upgradeCost, 4);
  assert.equal(snap.level, 3);

  const afterBuy = makeView({ shop: startView.shop.filter((c) => c.i !== 1), gold: 27 });
  snap = tracker.observe(afterBuy, [makeStep('buy', afterBuy, '-3 金')]);
  assert.equal(snap.buys, 1);
  assert.equal(snap.actions, 1);
  assert.equal(snap.spent, 3);
  assert.equal(snap.slots[1].bought, true);
  assert.equal(snap.slots[1].present, false);
  assert.equal(snap.slots[1].name, 'A干员1');
  assert.equal(snap.slots[2].present, true);
  assert.equal(snap.roundActionsComplete, true);

  const afterRefresh = makeView({ shop: makeShop('B'), gold: 26 });
  snap = tracker.observe(afterRefresh, [makeStep('refresh', afterRefresh, '-1 金')]);
  assert.equal(snap.refreshes, 1);
  assert.equal(snap.actions, 2);
  assert.equal(snap.spent, 4);
  assert.equal(snap.slots[1].bought, false);
  assert.equal(snap.slots[1].present, true);
  assert.equal(snap.slots[1].name, 'B干员1');
  assert.equal(snap.equipmentSlot, 0);
  assert.equal(snap.roundActionsComplete, true);

  const afterUpgrade = makeView({ shop: makeShop('B'), gold: 21, term: 4, price: 5 });
  snap = tracker.observe(afterUpgrade, [makeStep('upgrade', afterUpgrade, '-5 金')]);
  assert.equal(snap.upgrades, 1);
  assert.equal(snap.actions, 3);
  assert.equal(snap.spent, 9);
  assert.equal(snap.level, 4);
  assert.equal(snap.upgradeCost, 5);
  assert.equal(snap.roundActionsComplete, true);

  const lockedShop = afterUpgrade.shop.map((c) => ({ ...c, lock: true }));
  const lockedView = makeView({ shop: lockedShop, gold: 21, term: 4, price: 5 });
  snap = tracker.observe(lockedView, [makeStep('lock', lockedView)]);
  assert.equal(snap.frozen, true);
  assert.equal(snap.locks, 1);
  assert.equal(snap.actions, 4);

  const unlockedView = makeView({ shop: afterUpgrade.shop, gold: 21, term: 4, price: 5 });
  snap = tracker.observe(unlockedView, [makeStep('unlock', unlockedView)]);
  assert.equal(snap.frozen, false);
  assert.equal(snap.locks, 1);
  assert.equal(snap.actions, 4);

  snap = tracker.observe(unlockedView, [makeStep('equip', unlockedView)]);
  assert.equal(snap.equips, 1);
  assert.equal(snap.actions, 4);

  const soldView = makeView({ shop: afterUpgrade.shop, gold: 22, term: 4, price: 5 });
  snap = tracker.observe(soldView, [makeStep('sell', soldView, '+1 金')]);
  assert.equal(snap.sells, 1);
  assert.equal(snap.actions, 5);
  assert.equal(snap.spent, 9);

  const afterItemBuy = makeView({
    shop: soldView.shop.filter((c) => c.i !== 0),
    gold: 20,
    term: 4,
    price: 5,
  });
  snap = tracker.observe(afterItemBuy, [makeStep('buy', afterItemBuy, '-2 金')]);
  assert.equal(snap.buys, 2);
  assert.equal(snap.actions, 6);
  assert.equal(snap.spent, 11);
  assert.equal(snap.slots[0].bought, true);
  assert.equal(snap.slots[0].kind, 'item');
  assert.equal(snap.equipmentSlot, 0);
  assert.equal(snap.roundActionsComplete, true);

  const round2View = makeView({
    round: 2,
    shop: makeShop('C'),
    gold: 25,
    term: 4,
    price: 5,
  });
  snap = tracker.observe(round2View, [makeStep('start', round2View)]);
  assert.equal(snap.round, 2);
  assert.equal(snap.actions, 0);
  assert.equal(snap.roundActionsComplete, true);
  assert.equal(snap.history.length, 1);
  assert.deepEqual(
    { ...snap.history[0] },
    {
      round: 1,
      actions: 6,
      buys: 2,
      sells: 1,
      refreshes: 1,
      upgrades: 1,
      locks: 1,
      equips: 1,
      uses: 0,
      picks: 0,
      merges: 0,
      layouts: 0,
      spent: 11,
      roundActionsComplete: true,
    },
  );
}

// 三选一：不污染影子商店，且撤销完整性
{
  const tracker = new LiveShopTracker();
  const startView = makeView();
  tracker.observe(startView, [makeStep('start', startView)]);
  const choiceView = makeView({
    shop: [cell(0, '候选A', { p: 0 }), cell(1, '候选B', { p: 0 }), cell(2, '候选C', { p: 0 })],
  });
  let snap = tracker.observe(choiceView, [makeStep('choices', choiceView)]);
  assert.equal(snap.roundActionsComplete, false);
  assert.equal(snap.slots[1].name, 'A干员1');
  snap = tracker.observe(startView, [makeStep('restore', startView)]);
  assert.equal(snap.roundActionsComplete, false);
  assert.equal(snap.slots[1].name, 'A干员1');
}

// 中途初始化：不能声称动作历史完整
{
  const tracker = new LiveShopTracker();
  const view = makeView({ round: 3 });
  const snap = tracker.observe(view);
  assert.equal(snap.round, 3);
  assert.equal(snap.roundActionsComplete, false);
  assert.equal(snap.slots.length, 6);
}

// 刷新后新货架晚一帧到达：等待期间不误判异常，完整性保持
{
  const tracker = new LiveShopTracker();
  const startView = makeView();
  tracker.observe(startView, [makeStep('start', startView)]);
  // 刷新 Step 与旧货架同帧
  let snap = tracker.observe(startView, [makeStep('refresh', startView, '-1 金')]);
  assert.equal(snap.refreshes, 1);
  assert.equal(snap.roundActionsComplete, true);
  // 下一帧无 Step，服务器返回新货架
  const nextView = makeView({ shop: makeShop('B'), gold: 29 });
  snap = tracker.observe(nextView);
  assert.equal(snap.roundActionsComplete, true);
  assert.equal(snap.slots[1].name, 'B干员1');
  assert.equal(snap.slots[1].bought, false);
}

// 无对应动作的货架变化：撤销完整性
{
  const tracker = new LiveShopTracker();
  const startView = makeView();
  tracker.observe(startView, [makeStep('start', startView)]);
  const changed = makeView({ shop: makeShop('X') });
  const snap = tracker.observe(changed);
  assert.equal(snap.roundActionsComplete, false);
}

console.log('PASS LiveShopTracker shadow shop, actions, equipment slot and round history');
