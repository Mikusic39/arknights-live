import type { SimSnapshot, ViewState } from '../engine/engine';

export interface CanonicalMeta {
  gameVersion: string | null;
  modeId: string | null;
  mapId: string | null;
  round: number;
  hp: number | null;
  initialHp: number | null;
  deployCap: number | null;
  gold: number | null;
  level: number;
  price: number | null;
  strategyId: string | null;
  bossId: string | null;
}

export interface CanonicalUnit {
  uid: number;
  chessId: string;
  charId: string;
  name: string;
  x: number | null;
  y: number | null;
  dir: number | null;
  elite: boolean;
  items: string[];
  itemElites: boolean[];
  loadout: SimSnapshot['board'][number]['loadout'];
}

export interface CanonicalSummon {
  ownerUid: number;
  ownerChessId: string | null;
  ownerCharId: string | null;
  ownerName: string | null;
  x: number;
  y: number;
  dir: number;
}

export interface CanonicalBond {
  id: string;
  count: number;
  tier: number;
  layers: number;
  active: boolean;
}

export interface CanonicalState {
  meta: CanonicalMeta;
  units: {
    board: CanonicalUnit[];
    bench: CanonicalUnit[];
  };
  summons: CanonicalSummon[];
  bonds: CanonicalBond[];
  shop: ViewState['shop'];
  history: SimSnapshot['roundHistory'];
}

function mapUnit(unit: SimSnapshot['board'][number], view: ViewState): CanonicalUnit {
  const viewUnit = view.board.find((candidate) => candidate.id === unit.uid)
    ?? view.bench.find((candidate) => candidate.id === unit.uid);
  return {
    uid: unit.uid,
    chessId: unit.chessId,
    charId: unit.charId,
    name: unit.name,
    x: unit.x,
    y: unit.y,
    dir: unit.dir,
    elite: viewUnit ? Boolean(viewUnit.star) : unit.chessId !== unit.baseChessId,
    items: [...unit.items],
    itemElites: [...(unit.itemElites ?? [])],
    loadout: unit.loadout,
  };
}

export function buildCanonicalState(view: ViewState, sim: SimSnapshot): CanonicalState {
  const covenantById = new Map(view.covenants.map((bond) => [bond.id, bond]));
  const profileBandId = view.mySeat != null
    ? view.players?.find((player) => player.seat === view.mySeat)?.profile?.initialBandId ?? null
    : null;
  const plannedBossId = view.plannedBosses?.normal?.enemyId ?? view.plannedBosses?.hidden?.enemyId ?? null;
  return {
    meta: {
      gameVersion: view.gameVersion ?? sim.gameVersion,
      modeId: view.modeId ?? sim.modeId,
      mapId: view.mapId ?? sim.mapId,
      round: view.round || sim.round,
      hp: view.hp,
      initialHp: view.maxHp ?? sim.initialHp ?? null,
      deployCap: view.deployCap ?? sim.deployCap ?? null,
      gold: view.gold ?? sim.funds,
      level: sim.shopLevel,
      price: view.price,
      strategyId: sim.bandId ?? profileBandId,
      bossId: view.boss?.enemyId ?? plannedBossId,
    },
    units: {
      board: sim.board.map((unit) => mapUnit(unit, view)),
      bench: sim.bench.map((unit) => mapUnit(unit, view)),
    },
    summons: (sim.summons ?? []).map((summon) => ({ ...summon })),
    bonds: sim.bonds.map((bond) => {
      const viewBond = covenantById.get(bond.id);
      return {
        id: bond.id,
        count: bond.count,
        tier: viewBond?.tier ?? 0,
        layers: bond.layers,
        active: bond.active,
      };
    }),
    shop: view.shop,
    history: (sim.roundHistory ?? []).map((entry) => ({ ...entry })),
  };
}
