/**
 * 灾害：怪物破坏环境留下的火焰 / 冰封 / 废墟，以及消防员扑灭、时间自然熄灭。
 * 纯逻辑：渲染与战斗由 scene / main 读取这里的状态。
 */

export type HazardKind = 'fire' | 'ice' | 'rubble';

export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  z: number;
  radius: number;
  born: number;
  ttl: number;
  /** 强度 0..1：火焰会因风势起伏，冰块会逐渐融化。 */
  strength: number;
}

export type HazardEvent =
  | { type: 'spawn'; hazard: Hazard }
  | { type: 'expire'; hazard: Hazard }
  | { type: 'extinguished'; hazard: Hazard; x: number; z: number };

const DEFAULTS: Record<HazardKind, { radius: number; ttl: number; strength: number }> = {
  fire: { radius: 6, ttl: 16_000, strength: 1 },
  ice: { radius: 5.5, ttl: 22_000, strength: 1 },
  rubble: { radius: 4.5, ttl: 30_000, strength: 1 },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export class Hazards {
  hazards: Hazard[] = [];
  private nextId = 1;
  private rng: () => number;
  /** 怪物攻击累计次数（HUD 用）。 */
  totalSpawns = 0;

  constructor(seed = 90210) {
    this.rng = mulberry32(seed);
  }

  spawn(kind: HazardKind, x: number, z: number, now: number, opts: { radius?: number; ttl?: number } = {}): Hazard {
    const base = DEFAULTS[kind];
    const hazard: Hazard = {
      id: this.nextId++,
      kind,
      x,
      z,
      radius: opts.radius ?? base.radius,
      born: now,
      ttl: opts.ttl ?? base.ttl,
      strength: base.strength,
    };
    this.hazards.push(hazard);
    this.totalSpawns++;
    return hazard;
  }

  /**
   * 怪物攻击环境：火焰喷吐、冰锥砸落、岩块崩落。
   * 传入的元素沿用 combat 的元素名，便于和 NPC 反应对上。
   */
  monsterAttack(element: 'fire' | 'frost' | 'rockridge' | 'ice', x: number, z: number, now: number): Hazard {
    const jitter = () => (this.rng() - 0.5) * 2.4;
    if (element === 'fire') return this.spawn('fire', x + jitter(), z + jitter(), now, { radius: 5.5 + this.rng() * 2 });
    if (element === 'rockridge') return this.spawn('rubble', x + jitter(), z + jitter(), now);
    return this.spawn('ice', x + jitter(), z + jitter(), now, { radius: 4.5 + this.rng() * 2.5 });
  }

  /** 场景每帧调用：过期灾害移除，并递增火焰强度波动。 */
  update(now: number): HazardEvent[] {
    const events: HazardEvent[] = [];
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      const age = now - h.born;
      if (age >= h.ttl) {
        this.hazards.splice(i, 1);
        events.push({ type: 'expire', hazard: h });
        continue;
      }
      if (h.kind === 'fire') h.strength = 0.7 + 0.3 * Math.abs(Math.sin(now / 420 + h.id));
      else if (h.kind === 'ice') h.strength = Math.max(0.25, 1 - age / h.ttl);
      else h.strength = Math.max(0.5, 1 - age / h.ttl);
    }
    return events;
  }

  /** 消防员灭火：返回扑灭数量。冰块会被水浇融，废墟只能等自然消失。 */
  extinguishAt(x: number, z: number, radius: number): Hazard[] {
    const done: Hazard[] = [];
    const kept: Hazard[] = [];
    for (const h of this.hazards) {
      if (h.kind !== 'rubble' && distance(h.x, h.z, x, z) <= radius) done.push(h);
      else kept.push(h);
    }
    if (done.length) {
      this.hazards = kept;
      this.extinguished += done.length;
    }
    return done;
  }

  /** 累计扑灭数（HUD）。 */
  extinguished = 0;

  /** 最近的火焰，供消防调度用。 */
  nearest(kind: HazardKind, x: number, z: number, maxDistance: number): Hazard | null {
    let best: Hazard | null = null;
    let bestD = maxDistance;
    for (const h of this.hazards) {
      if (h.kind !== kind) continue;
      const d = distance(h.x, h.z, x, z);
      if (d <= bestD) { bestD = d; best = h; }
    }
    return best;
  }

  list(kind: HazardKind): Hazard[] {
    return this.hazards.filter((h) => h.kind === kind);
  }

  /** 火焰热源：范围内的市民会被灼烧（main 每 ~900ms 调一次 combat）。 */
  heatSources(): Hazard[] {
    return this.hazards.filter((h) => h.kind === 'fire');
  }

  /** 某栋楼是否被灾害覆盖，返回最强的那种（scene 据此染色）。 */
  affects(b: { x: number; z: number; w: number; d: number }): { kind: HazardKind; strength: number } | null {
    let found: { kind: HazardKind; strength: number } | null = null;
    for (const h of this.hazards) {
      if (Math.abs(h.x - b.x) > h.radius + b.w / 2) continue;
      if (Math.abs(h.z - b.z) > h.radius + b.d / 2) continue;
      if (!found || h.strength > found.strength) found = { kind: h.kind, strength: h.strength };
    }
    return found;
  }
}
