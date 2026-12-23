// Offline integration check: node scripts/check-replay-shop.js <record> <main> <second> [frame ...]
// Only canonical inputs go to loopback; no header, account, raw frames or loadouts.
const { readRecord } = require('../dist/engine/record');
const { loadChessData } = require('../dist/engine/chess');
const { resolveChessData } = require('../dist/engine/version');
const { LiveEngine } = require('../dist/engine/engine');
const { LiveShopTracker } = require('../dist/guidance/live-shop-tracker');
const { buildCanonicalState } = require('../dist/guidance/canonical');
const registry = require('../dist/guidance/id-registry');
const base = 'http://127.0.0.1:8765';

async function request(route, body) {
  const response = await fetch(base + route, {
    redirect: 'error', signal: AbortSignal.timeout(5000),
    ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${route}: HTTP ${response.status}`);
  return response.json();
}

function context(view, snap, targets) {
  const { actions, buys, refreshes, refreshCost, frozen, roundActionsComplete, equipmentSlot } = snap;
  // ReplayView renders larger i on the left; ShopEncoder uses six right-aligned physical slots.
  if (equipmentSlot == null || equipmentSlot < 0 || equipmentSlot > 5) return null;
  const shopSlots = Array.from({ length: 6 }, (_, slot) => {
    const i = 5 - slot;
    if (i > equipmentSlot) return { slot, bought: true }; // padding, not a purchase
    const s = snap.slots[i];
    if (!s || (!s.present && !s.bought)) return { slot, bought: null };
    const cardId = s.kind === 'item' ? registry.itemByChessId(s.chess).value?.itemId : s.charId;
    return { slot, bought: s.bought, kind: s.kind, cardId, tier: s.tier, price: s.price };
  });
  return { targets, shopSlots, equipmentSlot: 5 - equipmentSlot, actions, buys, refreshes, refreshCost, frozen,
    roundActionsComplete, enemies: view.wave?.round === view.round ? view.wave.enemies.map(e => e.id) : [] };
}

async function main() {
  const [file, mainCovenant, secondCovenant, ...frames] = process.argv.slice(2);
  if (!file || !mainCovenant || !secondCovenant) throw new Error('Expected record, main and secondary product IDs');
  const health = await request('/health');
  if (health.status !== 'ok' || health.service !== 'StrongholdAssistant.LiveHeadless') throw new Error('Unexpected service');
  console.log(health);
  const rec = readRecord(file);
  const engine = new LiveEngine(resolveChessData(loadChessData(require('node:path').resolve(__dirname, '..')), rec), rec.header.seat, true);
  const tracker = new LiveShopTracker();
  let count = 0, ready = 0;
  for (const [index, frame] of rec.frames.entries()) {
    const steps = engine.push(frame), view = engine.current;
    const snap = tracker.observe(view, steps);
    if (frames.length && !frames.includes(String(index + 1))) continue;
    if (view.phase !== 'prep' || view.options || view.viewingSeat != null || view.decision?.picked === false) continue;
    if (!frames.length && !steps.some(s => ['start', 'buy', 'lock', 'unlock'].includes(s.kind))) continue;
    const sim = engine.buildSimSnapshot({ seat: rec.header.seat });
    const ctx = context(view, snap, { mainCovenant, secondCovenant });
    if (!sim || !ctx) continue;
    const state = buildCanonicalState(view, sim);
    for (const u of [...state.units.board, ...state.units.bench]) u.loadout = null;
    // CountShop orders history R-1, R-2, R-3; preserve gaps.
    for (const field of ['loss', 'leaks']) {
      ctx[field === 'loss' ? 'losses' : 'leaks'] = [1, 2, 3].map(n => state.history.find(h => h.round === view.round - n)?.[field] ?? null);
    }
    const result = await request('/shop-advice', { ...state, context: ctx });
    count++;
    if (result.status === 'ready' && result.action) ready++;
    console.log(JSON.stringify({ frame: index + 1, round: view.round, gold: state.meta.gold, actions: snap.actions,
      status: result.status, action: result.action, missing: result.missingInputs }));
  }
  console.log({ count, ready });
  if (!count || (frames.length && count !== frames.length)) throw new Error('Requested sample unavailable');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
