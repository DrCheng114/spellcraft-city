/**
 * 存档：只有通关教学关卡之后才允许写入 / 读取进度。
 * 存储接口可注入，测试里用内存实现；浏览器里自动用 localStorage 并吞掉隐私模式异常。
 */

export interface SaveData {
  version: 1;
  /** 教学关卡是否已通关；false 时不允许读写进度。 */
  tutorialDone: boolean;
  createdAt: number;
  updatedAt: number;
  player: { x: number; z: number; yaw: number; pitch: number };
  world: { hour: number; weather: string };
  combat: { wave: number; defeats: number; citizenHits: number };
  codex: string[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_KEY = 'spellcraft_save_v1';
export const SAVE_VERSION = 1;

function defaultStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    return typeof storage === 'undefined' ? null : storage;
  } catch {
    return null;
  }
}

export function createSave(partial: Partial<SaveData> = {}, now = Date.now()): SaveData {
  return {
    version: SAVE_VERSION,
    tutorialDone: partial.tutorialDone ?? true,
    createdAt: partial.createdAt ?? now,
    updatedAt: now,
    player: { x: 0, z: 0, yaw: 0, pitch: 0, ...(partial.player ?? {}) },
    world: { hour: 17.6, weather: 'clear', ...(partial.world ?? {}) },
    combat: { wave: 1, defeats: 0, citizenHits: 0, ...(partial.combat ?? {}) },
    codex: Array.isArray(partial.codex) ? partial.codex.slice() : [],
  };
}

function normalize(raw: unknown): SaveData | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  if (input.version !== SAVE_VERSION) return null;
  if (input.tutorialDone !== true) return null; // 未通关的存档一律视为不可用
  const player = (input.player ?? {}) as Record<string, unknown>;
  const world = (input.world ?? {}) as Record<string, unknown>;
  const combat = (input.combat ?? {}) as Record<string, unknown>;
  const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
  const now = Date.now();
  return {
    version: SAVE_VERSION,
    tutorialDone: true,
    createdAt: num(input.createdAt, now),
    updatedAt: num(input.updatedAt, now),
    player: { x: num(player.x, 0), z: num(player.z, 0), yaw: num(player.yaw, 0), pitch: num(player.pitch, 0) },
    world: { hour: num(world.hour, 18.2), weather: typeof world.weather === 'string' ? world.weather : 'clear' },
    combat: { wave: num(combat.wave, 1), defeats: num(combat.defeats, 0), citizenHits: num(combat.citizenHits, 0) },
    codex: Array.isArray(input.codex) ? input.codex.filter((v): v is string => typeof v === 'string') : [],
  };
}

export function readSave(storage: StorageLike | null = defaultStorage()): SaveData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return null;
    return normalize(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** 未通关教学时拒绝写入，返回 false，界面据此提示“先完成教学”。 */
export function writeSave(data: SaveData, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  if (!data.tutorialDone) return false;
  try {
    const payload: SaveData = { ...data, version: SAVE_VERSION, updatedAt: Date.now() };
    storage.setItem(SAVE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try { storage.removeItem(SAVE_KEY); return true; } catch { return false; }
}

export function isTutorialDone(storage: StorageLike | null = defaultStorage()): boolean {
  return readSave(storage) !== null;
}

/** 教学关卡通关：写入一份可用存档（保留旧进度，没有则新建）。 */
export function markTutorialDone(extra: Partial<SaveData> = {}, storage: StorageLike | null = defaultStorage()): SaveData {
  const existing = readSave(storage);
  const data = createSave({ ...(existing ?? {}), ...extra, tutorialDone: true, createdAt: existing?.createdAt });
  writeSave(data, storage);
  return data;
}

/** “继续游戏”是否可用。 */
export function hasPlayableSave(storage: StorageLike | null = defaultStorage()): boolean {
  return readSave(storage) !== null;
}
