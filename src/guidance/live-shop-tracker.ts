import type { ShopCell, Step, ViewState } from '../engine/engine';

export type ShadowShopKind = 'char' | 'item' | 'empty';

export interface ShadowShopSlot {
  i: number;
  present: boolean;
  bought: boolean;
  locked: boolean;
  kind: ShadowShopKind;
  chess: number | null;
  charId: string | null;
  name: string | null;
  tier: number | null;
  price: number | null;
}

export interface RoundActionSummary {
  round: number;
  actions: number;
  buys: number;
  sells: number;
  refreshes: number;
  upgrades: number;
  locks: number;
  equips: number;
  uses: number;
  picks: number;
  merges: number;
  layouts: number;
  spent: number;
  roundActionsComplete: boolean;
}

export interface LiveShopSnapshot extends RoundActionSummary {
  slots: ShadowShopSlot[];
  shopSlots: number;
  equipmentSlot: number | null;
  frozen: boolean;
  refreshCost: number;
  upgradeCost: number | null;
  level: number | null;
  gold: number | null;
  history: RoundActionSummary[];
}

function slotFromCell(cell: ShopCell): ShadowShopSlot {
  return {
    i: cell.i,
    present: true,
    bought: false,
    locked: Boolean(cell.lock),
    kind: cell.kind === 'item' ? 'item' : 'char',
    chess: cell.chess ?? null,
    charId: cell.av ?? null,
    name: cell.n ?? null,
    tier: cell.tier ?? null,
    price: cell.p ?? null,
  };
}

function sameCard(a: ShadowShopSlot, b: ShadowShopSlot): boolean {
  return a.kind === b.kind && a.chess === b.chess && a.charId === b.charId && a.name === b.name;
}

function parseCost(detail: string): number | null {
  const match = /(?:^|\s)-(\d+)\s*金/.exec(detail ?? '');
  return match ? Number(match[1]) : null;
}

/**
 * 影子商店：把 AL 的「已购槽位从 shop 数组删除」还原为稳定的 6 格布局，
 * 并累计高雅 ShopPolicy 需要的回合动作/历史。
 * 纯状态机，不依赖 Electron/DOM/网络。
 */
export class LiveShopTracker {
  private round = 0;
  private slots = new Map<number, ShadowShopSlot>();
  private shopSlots = 0;
  private equipmentSlot: number | null = null;
  private frozen = false;
  private refreshCost = 1;
  private upgradeCost: number | null = null;
  private level: number | null = null;
  private gold: number | null = null;

  private actions = 0;
  private buys = 0;
  private sells = 0;
  private refreshes = 0;
  private upgrades = 0;
  private locks = 0;
  private equips = 0;
  private uses = 0;
  private picks = 0;
  private merges = 0;
  private layouts = 0;
  private spent = 0;

  private roundActionsComplete = false;
  private startObserved = false;
  private awaitingOpeningShop = false;
  private refreshPending = false;
  private choicesActive = false;
  private initialized = false;
  private history: RoundActionSummary[] = [];

  private boughtThisCall = new Set<number>();
  private anomalyThisCall = false;

  reset(): void {
    this.round = 0;
    this.slots.clear();
    this.shopSlots = 0;
    this.equipmentSlot = null;
    this.frozen = false;
    this.refreshCost = 1;
    this.upgradeCost = null;
    this.level = null;
    this.gold = null;
    this.actions = this.buys = this.sells = this.refreshes = this.upgrades = 0;
    this.locks = this.equips = this.uses = this.picks = this.merges = this.layouts = 0;
    this.spent = 0;
    this.roundActionsComplete = false;
    this.startObserved = false;
    this.awaitingOpeningShop = false;
    this.refreshPending = false;
    this.choicesActive = false;
    this.initialized = false;
    this.history = [];
    this.boughtThisCall = new Set();
    this.anomalyThisCall = false;
  }

  observe(view: ViewState, steps: readonly Step[] = []): LiveShopSnapshot {
    this.boughtThisCall = new Set();
    this.anomalyThisCall = false;
    for (const step of steps) this.processStep(step);
    this.syncFinal(view);
    return this.snapshot();
  }

  private currentSummary(): RoundActionSummary {
    return {
      round: this.round,
      actions: this.actions,
      buys: this.buys,
      sells: this.sells,
      refreshes: this.refreshes,
      upgrades: this.upgrades,
      locks: this.locks,
      equips: this.equips,
      uses: this.uses,
      picks: this.picks,
      merges: this.merges,
      layouts: this.layouts,
      spent: this.spent,
      roundActionsComplete: this.roundActionsComplete,
    };
  }

  private finalizeRound(): void {
    if (!this.initialized || this.round <= 0) return;
    this.history.push(this.currentSummary());
    if (this.history.length > 12) this.history.shift();
  }

  private beginRound(round: number, fromStart: boolean): void {
    if (!this.initialized) {
      this.initialized = true;
      this.round = round;
      this.startObserved = fromStart;
      this.awaitingOpeningShop = fromStart;
      return;
    }
    if (round === this.round) {
      if (fromStart) {
        this.startObserved = true;
        this.awaitingOpeningShop = true;
        this.roundActionsComplete = false;
      }
      return;
    }
    this.finalizeRound();
    this.round = round;
    this.slots.clear();
    this.shopSlots = 0;
    this.equipmentSlot = null;
    this.frozen = false;
    this.refreshCost = 1;
    this.upgradeCost = null;
    this.level = null;
    this.gold = null;
    this.actions = this.buys = this.sells = this.refreshes = this.upgrades = 0;
    this.locks = this.equips = this.uses = this.picks = this.merges = this.layouts = 0;
    this.spent = 0;
    this.roundActionsComplete = false;
    this.startObserved = fromStart;
    this.awaitingOpeningShop = fromStart;
    this.refreshPending = false;
    this.choicesActive = false;
    this.boughtThisCall = new Set();
  }

  private processStep(step: Step): void {
    const state = step.state;
    if (!state) return;
    this.beginRound(state.round, step.kind === 'start');

    switch (step.kind) {
      case 'start':
        break;
      case 'buy': {
        const cost = parseCost(step.detail);
        this.buys += 1;
        this.actions += 1;
        if (cost != null) this.spent += cost;
        this.markBoughtFromState(state);
        this.syncFromState(state);
        break;
      }
      case 'refresh': {
        const cost = parseCost(step.detail);
        this.refreshes += 1;
        this.actions += 1;
        if (cost != null) {
          this.refreshCost = cost;
          this.spent += cost;
        }
        this.refreshPending = true;
        this.equipmentSlot = null;
        break;
      }
      case 'upgrade': {
        const cost = parseCost(step.detail);
        this.upgrades += 1;
        this.actions += 1;
        if (cost != null) this.spent += cost;
        this.level = state.term ?? this.level;
        this.upgradeCost = state.price ?? this.upgradeCost;
        this.gold = state.gold ?? this.gold;
        break;
      }
      case 'sell':
        this.sells += 1;
        this.actions += 1;
        this.gold = state.gold ?? this.gold;
        break;
      case 'lock':
        if (!this.frozen) {
          this.locks += 1;
          this.actions += 1;
        }
        this.frozen = true;
        this.setAllLocks(true);
        break;
      case 'unlock':
        this.frozen = false;
        this.setAllLocks(false);
        break;
      case 'equip':
        this.equips += 1;
        break;
      case 'use':
        this.uses += 1;
        break;
      case 'pick':
        this.picks += 1;
        this.roundActionsComplete = false;
        break;
      case 'merge':
        this.merges += 1;
        this.roundActionsComplete = false;
        break;
      case 'layout':
        this.layouts += 1;
        break;
      case 'choices':
        this.choicesActive = true;
        this.roundActionsComplete = false;
        break;
      case 'restore':
        this.choicesActive = false;
        this.roundActionsComplete = false;
        break;
      case 'sync':
        this.syncFromState(state);
        break;
      default:
        break;
    }
  }

  private markBoughtFromState(state: ViewState): void {
    const visible = new Set(state.shop.map((cell) => cell.i));
    for (const slot of this.slots.values()) {
      if (!slot.present || slot.bought) continue;
      if (visible.has(slot.i)) continue;
      slot.present = false;
      slot.bought = true;
      slot.locked = false;
      this.boughtThisCall.add(slot.i);
    }
  }

  /** 中间 Step 快照的轻量同步：只更新可见卡与基础数值，不做完整性判断。 */
  private syncFromState(state: ViewState): void {
    this.updateBasics(state);
    if (this.choicesActive) return;
    const visible = new Map(state.shop.map((cell) => [cell.i, cell]));
    for (const cell of state.shop) {
      const existing = this.slots.get(cell.i);
      if (existing) {
        if (existing.bought) {
          existing.bought = false;
          existing.present = true;
        }
        Object.assign(existing, slotFromCell(cell), { bought: existing.bought });
      } else {
        this.slots.set(cell.i, slotFromCell(cell));
      }
    }
    for (const slot of this.slots.values()) {
      if (!visible.has(slot.i) && slot.present && !slot.bought && this.boughtThisCall.has(slot.i)) {
        slot.present = false;
        slot.bought = true;
      }
    }
    this.updateEquipmentSlot(state);
    if (state.shop.length > 0) this.frozen = state.shop.every((cell) => cell.lock);
  }

  private updateBasics(state: ViewState): void {
    this.gold = state.gold ?? this.gold;
    this.level = state.term ?? this.level;
    this.upgradeCost = state.price ?? this.upgradeCost;
    this.shopSlots = state.shopSlots ?? this.shopSlots;
  }

  private setAllLocks(locked: boolean): void {
    for (const slot of this.slots.values()) {
      if (slot.present && !slot.bought) slot.locked = locked;
    }
  }

  private updateEquipmentSlot(state: ViewState): void {
    const visibleItem = state.shop.find((cell) => cell.kind === 'item');
    if (visibleItem) {
      this.equipmentSlot = visibleItem.i;
      return;
    }
    const knownItem = [...this.slots.values()].find((slot) => slot.kind === 'item');
    this.equipmentSlot = knownItem ? knownItem.i : null;
  }

  /** 当前可见货架是否仍与影子商店一致（用于判断刷新后的新货架是否已到达）。 */
  private shopMatchesSlots(shop: readonly ShopCell[]): boolean {
    const present = [...this.slots.values()].filter((slot) => slot.present && !slot.bought);
    if (present.length !== shop.length) return false;
    return shop.every((cell) => {
      const slot = this.slots.get(cell.i);
      return Boolean(slot && slot.present && !slot.bought && sameCard(slot, slotFromCell(cell)));
    });
  }

  private syncFinal(view: ViewState): void {
    if (view.round !== this.round) this.beginRound(view.round, false);
    this.updateBasics(view);

    // 三选一弹窗期间（shop 只剩 3 个候选）不污染影子商店；等 restore/完整货架回来。
    if (this.choicesActive && view.shop.length >= 4) this.choicesActive = false;
    if (this.choicesActive) return;

    const visible = new Map(view.shop.map((cell) => [cell.i, cell]));

    if (this.refreshPending) {
      // 刷新请求与服务器新货架可能不在同一帧：旧货架原样复读时继续等待，不误判为异常。
      if (!this.shopMatchesSlots(view.shop)) {
        this.refreshPending = false;
        this.slots.clear();
        this.equipmentSlot = null;
        for (const cell of view.shop) this.slots.set(cell.i, slotFromCell(cell));
      }
    } else {
      for (const cell of view.shop) {
        const existing = this.slots.get(cell.i);
        if (!existing) {
          this.slots.set(cell.i, slotFromCell(cell));
          if (this.initialized && !this.awaitingOpeningShop && this.startObserved) this.anomalyThisCall = true;
          continue;
        }
        const next = slotFromCell(cell);
        if (existing.bought) {
          // 已购槽位重新出现卡牌：只能来自刷新/新回合/恢复；没有对应事件则撤销完整性。
          this.anomalyThisCall = true;
          existing.bought = false;
          existing.present = true;
        } else if (!sameCard(existing, next)) {
          this.anomalyThisCall = true;
        }
        Object.assign(existing, next, { bought: existing.bought && sameCard(existing, next) });
      }
      for (const slot of this.slots.values()) {
        if (visible.has(slot.i) || slot.bought) continue;
        if (this.boughtThisCall.has(slot.i)) {
          slot.present = false;
          slot.bought = true;
          slot.locked = false;
        } else if (slot.present) {
          slot.present = false;
          this.anomalyThisCall = true;
        }
      }
    }

    const visibleItem = view.shop.find((cell) => cell.kind === 'item');
    if (visibleItem) this.equipmentSlot = visibleItem.i;
    else {
      const knownItem = [...this.slots.values()].find((slot) => slot.kind === 'item');
      this.equipmentSlot = knownItem ? knownItem.i : null;
    }

    if (view.shop.length > 0) this.frozen = view.shop.every((cell) => cell.lock);

    if (this.anomalyThisCall) {
      this.roundActionsComplete = false;
      this.awaitingOpeningShop = false;
    } else if (this.startObserved && this.awaitingOpeningShop && view.shop.length > 0) {
      this.roundActionsComplete = true;
      this.awaitingOpeningShop = false;
    }
  }

  private buildSlots(): ShadowShopSlot[] {
    const maxIndex = Math.max(-1, ...[...this.slots.keys()]);
    const capacity = Math.max(this.shopSlots, maxIndex + 1);
    const out: ShadowShopSlot[] = [];
    for (let i = 0; i < capacity; i += 1) {
      const slot = this.slots.get(i);
      if (slot) out.push({ ...slot });
      else out.push({ i, present: false, bought: false, locked: false, kind: 'empty', chess: null, charId: null, name: null, tier: null, price: null });
    }
    return out;
  }

  snapshot(): LiveShopSnapshot {
    return {
      ...this.currentSummary(),
      slots: this.buildSlots(),
      shopSlots: this.shopSlots,
      equipmentSlot: this.equipmentSlot,
      frozen: this.frozen,
      refreshCost: this.refreshCost,
      upgradeCost: this.upgradeCost,
      level: this.level,
      gold: this.gold,
      history: this.history.map((entry) => ({ ...entry })),
    };
  }
}

export function createLiveShopTracker(): LiveShopTracker {
  return new LiveShopTracker();
}
