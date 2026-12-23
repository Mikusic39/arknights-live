/**
 * T0-7 AL 回放评测工具：读取 .jsonl -> LiveEngine -> CanonicalLiveState + LiveShopTracker
 * 用法：node scripts/replay-guidance.js <record.jsonl> [--out report.json] [--json]
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { readRecord } = require(path.join(ROOT, 'dist/engine/record.js'));
const { loadChessData } = require(path.join(ROOT, 'dist/engine/chess.js'));
const { resolveChessData } = require(path.join(ROOT, 'dist/engine/version.js'));
const { LiveEngine } = require(path.join(ROOT, 'dist/engine/engine.js'));
const { buildCanonicalState } = require(path.join(ROOT, 'dist/guidance/canonical.js'));
const { LiveShopTracker } = require(path.join(ROOT, 'dist/guidance/live-shop-tracker.js'));
const registry = require(path.join(ROOT, 'dist/guidance/id-registry.js'));

function parseArgs(argv) {
  const opts = { file: '', out: '', json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--json') opts.json = true;
    else if (!a.startsWith('-') && !opts.file) opts.file = a;
  }
  return opts;
}

function uniqPush(arr, value) {
  if (value && !arr.includes(value)) arr.push(value);
}

function summarizeTracker(snap) {
  return {
    round: snap.round,
    actions: snap.actions,
    buys: snap.buys,
    sells: snap.sells,
    refreshes: snap.refreshes,
    upgrades: snap.upgrades,
    locks: snap.locks,
    equips: snap.equips,
    picks: snap.picks,
    merges: snap.merges,
    layouts: snap.layouts,
    roundActionsComplete: snap.roundActionsComplete,
    frozen: snap.frozen,
    refreshCost: snap.refreshCost,
    upgradeCost: snap.upgradeCost,
    level: snap.level,
    gold: snap.gold,
    equipmentSlot: snap.equipmentSlot,
    shopSlots: snap.shopSlots,
    slotsPresent: snap.slots.filter((s) => s.present).length,
    slotsBought: snap.slots.filter((s) => s.bought).length,
    slotsLocked: snap.slots.filter((s) => s.locked).length,
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.file) {
    console.error('用法：node scripts/replay-guidance.js <record.jsonl> [--out report.json] [--json]');
    process.exit(2);
  }
  const recPath = path.resolve(opts.file);
  if (!fs.existsSync(recPath)) {
    console.error(`找不到回放文件：${recPath}`);
    process.exit(2);
  }

  const rec = readRecord(recPath);
  const baseChess = loadChessData(ROOT);
  const data = resolveChessData(baseChess, rec);
  const seat = rec.header.seat;
  const engine = new LiveEngine(data, seat, true);
  const tracker = new LiveShopTracker();

  const warnings = [];
  const unknown = { operators: [], items: [], covenants: [], maps: [], bosses: [], strategies: [] };
  const rounds = new Map();
  const deployCapValues = [];
  const trackerByRound = new Map();
  let framesWithSteps = 0;
  let canonicalSamples = 0;
  let lastRound = 0;
  let lastTracker = null;
  let itemEliteCount = 0;
  let itemCount = 0;
  let maxBoard = 0;
  let maxBench = 0;
  let maxSummons = 0;
  let maxBonds = 0;
  let maxHistory = 0;
  let lastCanonical = null;

  for (const frame of rec.frames) {
    const steps = engine.push(frame);
    const view = engine.state;
    if (steps.length) framesWithSteps += 1;

    const trackerSnap = tracker.observe(view, steps);
    lastTracker = trackerSnap;
    if (trackerSnap.round > 0) trackerByRound.set(trackerSnap.round, summarizeTracker(trackerSnap));

    if (!steps.length) continue;
    const sim = engine.buildSimSnapshot({ seat });
    if (!sim) continue;
    const canonical = buildCanonicalState(view, sim);
    canonicalSamples += 1;
    lastCanonical = canonical;
    const round = view.round || 0;

    const meta = canonical.meta;
    if (meta.deployCap != null && !deployCapValues.includes(meta.deployCap)) deployCapValues.push(meta.deployCap);
    if (meta.mapId) {
      const r = registry.toGaoyaMapId(meta.mapId);
      if (!r.ok) uniqPush(unknown.maps, meta.mapId);
    }
    if (meta.bossId) {
      const r = registry.bossToGaoya(meta.bossId);
      if (!r.ok) uniqPush(unknown.bosses, meta.bossId);
    }
    if (meta.strategyId && typeof registry.strategyToGaoya === 'function') {
      const r = registry.strategyToGaoya(meta.strategyId);
      if (!r.ok) uniqPush(unknown.strategies, meta.strategyId);
    }
    for (const unit of [...canonical.units.board, ...canonical.units.bench]) {
      const operatorResult = registry.operatorByChessIdentity(unit.charId, unit.chessId);
      if (!operatorResult.ok) uniqPush(unknown.operators, `${unit.charId}@${unit.chessId}`);
      if (unit.items.length !== unit.itemElites.length) {
        warnings.push(`R${round} uid=${unit.uid} items/itemElites 长度不一致`);
      }
      for (let i = 0; i < unit.items.length; i++) {
        itemCount += 1;
        if (unit.itemElites[i]) itemEliteCount += 1;
        if (!registry.itemByItemId(unit.items[i]).ok) uniqPush(unknown.items, unit.items[i]);
      }
    }
    for (const bond of canonical.bonds) {
      if (!registry.covenantToGaoya(bond.id).ok) uniqPush(unknown.covenants, bond.id);
    }
    maxBoard = Math.max(maxBoard, canonical.units.board.length);
    maxBench = Math.max(maxBench, canonical.units.bench.length);
    maxSummons = Math.max(maxSummons, canonical.summons.length);
    maxBonds = Math.max(maxBonds, canonical.bonds.length);
    maxHistory = Math.max(maxHistory, canonical.history.length);

    const entry = rounds.get(round) ?? {
      round,
      phases: [],
      hp: [],
      gold: [],
      level: [],
      price: [],
      deployCap: [],
      board: 0,
      bench: 0,
      summons: 0,
      bonds: 0,
      shopCells: [],
      history: 0,
    };
    if (!entry.phases.includes(view.phase)) entry.phases.push(view.phase);
    if (view.hp != null && !entry.hp.includes(view.hp)) entry.hp.push(view.hp);
    if (canonical.meta.gold != null && !entry.gold.includes(canonical.meta.gold)) entry.gold.push(canonical.meta.gold);
    if (canonical.meta.level != null && !entry.level.includes(canonical.meta.level)) entry.level.push(canonical.meta.level);
    if (canonical.meta.price != null && !entry.price.includes(canonical.meta.price)) entry.price.push(canonical.meta.price);
    if (canonical.meta.deployCap != null && !entry.deployCap.includes(canonical.meta.deployCap)) entry.deployCap.push(canonical.meta.deployCap);
    entry.board = Math.max(entry.board, canonical.units.board.length);
    entry.bench = Math.max(entry.bench, canonical.units.bench.length);
    entry.summons = Math.max(entry.summons, canonical.summons.length);
    entry.bonds = Math.max(entry.bonds, canonical.bonds.length);
    entry.shopCells = [...new Set([...entry.shopCells, ...canonical.shop.map((c) => c.i)])].sort((a, b) => a - b);
    entry.history = Math.max(entry.history, canonical.history.length);
    rounds.set(round, entry);
  }

  const trackerRounds = [...trackerByRound.values()].sort((a, b) => a.round - b.round);
  const canonicalRoundSet = new Set(rounds.keys());
  const incompleteWithoutComplex = trackerRounds.filter(
    (r) => r.round > 1 && !r.roundActionsComplete && r.merges === 0 && r.picks === 0,
  );
  if (incompleteWithoutComplex.length > 0) {
    warnings.push(
      `R2+ 存在无合成/三选一却 roundActionsComplete=false 的回合（${incompleteWithoutComplex.map((r) => `R${r.round}`).join('、')}）：需对照高雅 CountShop 校准`,
    );
  }
  if (trackerRounds.some((r) => !canonicalRoundSet.has(r.round))) {
    warnings.push('部分回合无 Canonical 样本：buildSimSnapshot 仅支持普通回合（R1–R13）');
  }
  const history = lastCanonical?.history ?? [];
  const report = {
    record: {
      file: rec.file,
      header: rec.header,
      frames: rec.frames.length,
      framesWithSteps,
      duration: rec.duration,
    },
    canonical: {
      samples: canonicalSamples,
      seat,
      gameVersion: lastCanonical?.meta.gameVersion ?? null,
      modeId: lastCanonical?.meta.modeId ?? null,
      mapId: lastCanonical?.meta.mapId ?? null,
      strategyId: lastCanonical?.meta.strategyId ?? null,
      bossId: lastCanonical?.meta.bossId ?? null,
      initialHp: lastCanonical?.meta.initialHp ?? null,
      deployCapValues,
      rounds: [...rounds.values()].sort((a, b) => a.round - b.round),
      maxBoard,
      maxBench,
      maxSummons,
      maxBonds,
      maxHistory,
      history,
      items: { total: itemCount, elite: itemEliteCount },
    },
    mappings: unknown,
    shop: {
      rounds: trackerRounds,
      history: lastTracker?.history ?? [],
    },
    warnings: [...new Set(warnings)],
  };

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`回放：${rec.file}`);
  console.log(`帧：${rec.frames.length}（有状态变化 ${framesWithSteps}）  时长：${(rec.duration / 1000).toFixed(1)}s  seat=${seat}`);
  console.log(`版本/模式/地图：${report.canonical.gameVersion} / ${report.canonical.modeId} / ${report.canonical.mapId}`);
  console.log(`策略/Boss/初始血量：${report.canonical.strategyId} / ${report.canonical.bossId} / ${report.canonical.initialHp}`);
  console.log(`deployCap 观测值：${deployCapValues.join(', ') || '(未观测到)'}`);
  console.log(`Canonical 样本：${canonicalSamples}  最大场上/备战/召唤/盟约：${maxBoard}/${maxBench}/${maxSummons}/${maxBonds}`);
  console.log(`装备样本：${itemCount}（精锐 ${itemEliteCount}）  回合历史：${history.length} 条`);
  console.log(`已覆盖回合：${[...rounds.keys()].sort((a, b) => a - b).join(', ')}`);
  for (const tr of trackerRounds) {
    console.log(
      `  R${tr.round}: 动作=${tr.actions} 买=${tr.buys} 刷=${tr.refreshes} 升=${tr.upgrades} 锁=${tr.locks} ` +
        `complete=${tr.roundActionsComplete} frozen=${tr.frozen} 槽位 present/bought=${tr.slotsPresent}/${tr.slotsBought} 装备槽=${tr.equipmentSlot}`,
    );
  }
  const unknownTotal = Object.values(unknown).reduce((n, arr) => n + arr.length, 0);
  console.log(`未映射 ID：${unknownTotal === 0 ? '无' : JSON.stringify(unknown)}`);
  console.log(`警告：${report.warnings.length === 0 ? '无' : report.warnings.join('；')}`);
  if (opts.out) console.log(`报告已写入：${path.resolve(opts.out)}`);
}

main();
