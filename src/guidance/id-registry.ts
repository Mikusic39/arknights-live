import table from './data/id-registry.json';
import aliases from './data/char-aliases.json';

export interface RegistryDiagnostic {
  code: 'unknown-id' | 'duplicate-id' | 'invalid-format' | 'unsupported-mode' | 'unsupported-version' | 'unmapped';
  input: string;
  message: string;
}

export interface RegistryResult<T> {
  ok: boolean;
  value?: T;
  error?: RegistryDiagnostic;
}

export interface OperatorId {
  chessId: string;
  identifier: number;
  charId: string;
  gaoyaCharId: string;
  name: string;
  elite: boolean;
  baseChessId: string | null;
  upgradeChessId: string | null;
}

export interface ItemId {
  chessId: string;
  identifier: number;
  itemId: string;
  gaoyaItemId: string | null;
  name: string;
  elite: boolean;
  baseChessId: string | null;
  upgradeChessId: string | null;
}

export interface CovenantId {
  alId: string;
  productId: string | null;
  name: string;
  identifier: number;
}

export interface RegistryCoverage {
  operators: number;
  items: number;
  covenants: number;
  maps: number;
  bosses: number;
  enemies: number;
  strategies: number;
  unmappedGaoyaOperators: string[];
  unmappedGaoyaItems: string[];
}

export interface ShopPolicyGate {
  supported: boolean;
  reason?: string;
}

type Table = typeof table;
const operators = table.operators as OperatorId[];
const items = table.items as ItemId[];
const covenants = table.bonds as CovenantId[];
const operatorByChar = new Map<string, OperatorId>();
const operatorByChess = new Map<string, OperatorId>();
const operatorByIdentifier = new Map<number, OperatorId>();
const itemByChess = new Map<string, ItemId>();
const itemByItem = new Map<string, ItemId>();
const itemByIdentifier = new Map<number, ItemId>();
const covenantByAl = new Map<string, CovenantId>();
const covenantByProduct = new Map<string, CovenantId>();
const duplicateIds: RegistryDiagnostic[] = [];

function add<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) duplicateIds.push({ code: 'duplicate-id', input: key, message: `重复映射 ID: ${key}` });
  else map.set(key, value);
}

for (const operator of operators) {
  if (!operatorByChar.has(operator.charId) || !operator.elite) operatorByChar.set(operator.charId, operator);
  add(operatorByChess, operator.chessId, operator);
  if (!operatorByIdentifier.has(operator.identifier) || !operator.elite) operatorByIdentifier.set(operator.identifier, operator);
}
for (const item of items) {
  add(itemByChess, item.chessId, item);
  add(itemByItem, item.itemId, item);
  if (!itemByIdentifier.has(item.identifier) || !item.elite) itemByIdentifier.set(item.identifier, item);
}
for (const covenant of covenants) {
  if (covenant.productId) add(covenantByProduct, covenant.productId, covenant);
  add(covenantByAl, covenant.alId, covenant);
}

function missing<T>(input: string, kind: string): RegistryResult<T> {
  return { ok: false, error: { code: 'unknown-id', input, message: `未知${kind} ID: ${input}` } };
}

function found<T>(value: T): RegistryResult<T> {
  return { ok: true, value };
}

export function operatorByCharId(charId: string): RegistryResult<OperatorId> {
  return operatorByChar.get(charId) ? found(operatorByChar.get(charId)!) : missing(charId, '干员');
}

/** Resolve a protocol backupCharId only with its chess key; aliases are intentionally ambiguous alone. */
export function operatorByChessIdentity(charId: string, chessId: string): RegistryResult<OperatorId> {
  const direct = operatorByChess.get(chessId);
  if (direct && direct.charId === charId) return found(direct);
  if (direct && Object.hasOwn(aliases.aliases, charId)) {
    const entries = aliases.aliases[charId as keyof typeof aliases.aliases];
    if (entries.some(entry => entry.chessId === chessId && entry.charId === direct.charId)) return found(direct);
  }
  // DIY keys have no fixed operator. Never silently accept contradictory preset identities.
  if (!direct && /^chess_char_[56]_diy[1-6]_[ab]$/.test(chessId)) return operatorByCharId(charId);
  return missing(`${charId}@${chessId}`, '干员棋子');
}

export function operatorByChessId(chessId: string | number): RegistryResult<OperatorId> {
  const numeric = typeof chessId === 'number' ? chessId : /^\d+$/.test(chessId) ? Number(chessId) : null;
  const value = numeric !== null ? operatorByIdentifier.get(numeric) : operatorByChess.get(String(chessId));
  return value ? found(value) : missing(String(chessId), '干员棋子');
}

export function itemByChessId(chessId: string | number): RegistryResult<ItemId> {
  const numeric = typeof chessId === 'number' ? chessId : /^\d+$/.test(chessId) ? Number(chessId) : null;
  const value = numeric !== null ? itemByIdentifier.get(numeric) : itemByChess.get(String(chessId));
  return value ? found(value) : missing(String(chessId), '装备棋子');
}

export function itemByItemId(itemId: string): RegistryResult<ItemId> {
  return itemByItem.get(itemId) ? found(itemByItem.get(itemId)!) : missing(itemId, '装备');
}

export function parseEliteSuffix(id: string): { baseId: string; elite: boolean } {
  return id.endsWith('_b') ? { baseId: id.slice(0, -2) + '_a', elite: true } : { baseId: id, elite: false };
}

export function covenantToGaoya(alId: string): RegistryResult<string> {
  const covenant = covenantByAl.get(alId);
  return covenant?.productId ? found(covenant.productId) : missing(alId, '盟约');
}

export function covenantToCanonical(productId: string): RegistryResult<string> {
  const covenant = covenantByProduct.get(productId);
  return covenant ? found(covenant.alId) : missing(productId, '高雅盟约');
}

export function toGaoyaMapId(alMapId: string): RegistryResult<string> {
  if (!table.maps.includes(alMapId)) return missing(alMapId, '地图');
  return found(alMapId.slice('act3autochess_'.length));
}

export function toCanonicalMapId(gaoyaMapId: string): RegistryResult<string> {
  const full = `act3autochess_${gaoyaMapId}`;
  return table.maps.includes(full) ? found(full) : missing(gaoyaMapId, '高雅地图');
}

export function bossToGaoya(enemyId: string): RegistryResult<string> {
  const canonical = (table.aliases as Record<string, string>)[enemyId] ?? enemyId;
  return table.bosses.includes(enemyId) || table.bosses.includes(canonical) ? found(canonical) : missing(enemyId, 'Boss');
}

export function enemyToGaoya(enemyId: string): RegistryResult<string> {
  const canonical = (table.aliases as Record<string, string>)[enemyId] ?? enemyId;
  return table.enemies.includes(enemyId) || table.enemies.includes(canonical) ? found(canonical) : missing(enemyId, '敌人');
}

export function strategyToGaoya(alBandId: string): RegistryResult<string> {
  return table.strategies.includes(alBandId) ? found(alBandId) : missing(alBandId, '策略');
}

export function dataVersionFromGameVersion(gameVersion: string): RegistryResult<string> {
  return /^V3_1(?:_1)?$/.test(gameVersion)
    ? found(`act3autochess@${gameVersion}`)
    : { ok: false, error: { code: 'unsupported-version', input: gameVersion, message: `不支持的 AL 游戏版本: ${gameVersion}` } };
}

export function canUseShopPolicy(input: { modeId: string; gameVersion: string }): ShopPolicyGate {
  if (!/^mode_single_(?:[1-9]|1[0-9]|20)$/.test(input.modeId)) return { supported: false, reason: `ShopPolicy 仅支持单人规程 1..20，收到 ${input.modeId}` };
  if (!/^V3_1(?:_1)?$/.test(input.gameVersion)) return { supported: false, reason: `ShopPolicy 仅支持 V3_1/V3_1_1，收到 ${input.gameVersion}` };
  return { supported: true };
}

export function getMissing(): RegistryDiagnostic[] {
  return [
    ...duplicateIds,
    ...table.unmappedGaoyaOperators.map((id) => ({ code: 'unmapped' as const, input: id, message: `高雅干员在 AL 数据中无 charId 映射: ${id}` })),
    ...table.unmappedGaoyaItems.map((id) => ({ code: 'unmapped' as const, input: id, message: `AL 装备不在高雅 ShopPolicy catalog 中: ${id}` })),
  ];
}

export function coverage(): RegistryCoverage {
  return {
    operators: operators.length,
    items: items.length,
    covenants: covenants.length,
    maps: table.maps.length,
    bosses: table.bosses.length,
    enemies: table.enemies.length,
    strategies: table.strategies.length,
    unmappedGaoyaOperators: table.unmappedGaoyaOperators,
    unmappedGaoyaItems: table.unmappedGaoyaItems,
  };
}

export function createIdRegistry() {
  return { operatorByCharId, operatorByChessIdentity, operatorByChessId, itemByChessId, itemByItemId, covenantToGaoya, covenantToCanonical, toGaoyaMapId, toCanonicalMapId, bossToGaoya, enemyToGaoya, strategyToGaoya, dataVersionFromGameVersion, canUseShopPolicy, getMissing, coverage, parseEliteSuffix };
}

export type IdRegistry = ReturnType<typeof createIdRegistry>;
export type IdRegistryData = Table;
