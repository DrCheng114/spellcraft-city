/**
 * 城市生活细节：市民 NPC 各自的「日常」——郊区野营、湖上划船、湖边钓鱼、进店购物、街上散步。
 * 纯逻辑、固定种子、显式推进，不依赖 three / DOM。
 *
 * 关键约束：每个活动都有合法地点，NPC 只会在合法地点做出对应动作：
 *   - camp 只能在野营地附近
 *   - boat 只能在水面（湖里、且不在岛上）
 *   - fish 只能在湖岸线附近（岸上，不下水）
 *   - shop 只能在店门口
 *   - stroll 只能在道路或空地上
 */
import { WORLD } from './rules';
import type { CityData } from './world';
import { inLake, onIsland } from './world';

export type ActivityKind = 'camp' | 'boat' | 'fish' | 'shop' | 'stroll';
/** NPC 的活动范围：决定它这一生会在哪几种活动之间切换。 */
export type ActivityDomain = 'outdoor' | 'lake' | 'shop';

export interface ActivityActor {
  id: number;
  domain: ActivityDomain;
  kind: ActivityKind;
  x: number;
  z: number;
  /** 当前活动的小目标点（划船时忽略）。 */
  tx: number;
  tz: number;
  /** 朝向（弧度，0 = +z）。 */
  facing: number;
  /** 本次活动的结束时刻。 */
  until: number;
  /** 动画相位（秒）。 */
  phase: number;
  seed: number;
  /** 划船用的圆周角与半径。 */
  angle: number;
  radius: number;
  /** 是否正在走向活动点。 */
  moving: boolean;
  /** 被墙挡住的时间（秒）；超过阈值就换一个可达的目标，避免一直贴着墙走。 */
  stuck?: number;
}

export interface ActivitiesOptions {
  /** 参与日常活动的市民数量。 */
  count?: number;
  seed?: number;
}

const CAMP_RADIUS = 20;
const SHOP_RADIUS = 9;
const SHORE_BAND = 11;
const WALK_SPEED = 2.1;
const BOAT_SPEED = 0.13;
const ACTIVITY_MIN_MS = 5200;
const ACTIVITY_MAX_MS = 12000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

/** 湖岸线附近（岸上，离水心较近但不在水里）。 */
export function nearShore(x: number, z: number, city: CityData): boolean {
  const d = dist(x, z, city.lake.x, city.lake.z);
  return d >= city.lake.r - 1 && d <= city.lake.r + SHORE_BAND;
}

/** 某种活动能否在这个位置发生。纯函数，测试直接调用。 */
export function isLegalPlace(kind: ActivityKind, x: number, z: number, city: CityData): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (Math.abs(x) > WORLD.CITY_HALF - 2 || Math.abs(z) > WORLD.CITY_HALF - 2) return false;
  if (kind !== 'boat' && insideBuilding(x, z, city)) return false;
  switch (kind) {
    case 'camp':
      return city.campsites.some((c) => dist(c.x, c.z, x, z) <= CAMP_RADIUS) && !inLake(x, z, 1);
    case 'boat':
      return inLake(x, z, -3) && !onIsland(x, z);
    case 'fish':
      return nearShore(x, z, city) && !inLake(x, z, 0);
    case 'shop':
      return city.shops.some((s) => dist(s.x, s.z, x, z) <= SHOP_RADIUS) && !inLake(x, z, 1);
    case 'stroll': {
      if (inLake(x, z, 2)) return false;
      const rx = Math.abs(x - Math.round(x / 30) * 30);
      const rz = Math.abs(z - Math.round(z / 30) * 30);
      // 人行道从路缘 5m 一直到楼体退线（约 9m），所以 8.5m 以内都算可以走人。
      return rx <= 8.5 || rz <= 8.5;
    }
    default:
      return false;
  }
}

/** 落点是否压在楼体上（1m 缓冲）。 */
function insideBuilding(x: number, z: number, city: CityData): boolean {
  for (const b of city.buildings) {
    if (b.crown) continue;
    if (Math.abs(x - b.x) < b.w / 2 + 1 && Math.abs(z - b.z) < b.d / 2 + 1) return true;
  }
  return false;
}

/** 两点之间是否不被楼体挡住（8 段采样）。 */
function clearPath(ax: number, az: number, bx: number, bz: number, city: CityData): boolean {
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    if (insideBuilding(ax + (bx - ax) * t, az + (bz - az) * t, city)) return false;
  }
  return true;
}

/** 每个活动范围内的可用活动列表（按地点决定，避免出现「在市中心划船」）。 */
function activitiesFor(domain: ActivityDomain, city: CityData): ActivityKind[] {
  if (domain === 'lake') {
    const list: ActivityKind[] = ['fish', 'stroll'];
    if (city.lake.r > 8) list.push('boat', 'boat');
    return list;
  }
  if (domain === 'outdoor') {
    const list: ActivityKind[] = ['camp', 'camp', 'stroll'];
    if (city.lake.r > 8) list.push('fish');
    return list;
  }
  return ['shop', 'shop', 'stroll'];
}

export class CityActivities {
  actors: ActivityActor[] = [];
  readonly city: CityData;
  private rng: () => number;
  private nextId = 1;
  /** 下一次「保底覆盖」检查：保证湖上船、岸边钓、营地、店铺随时都有 NPC。 */
  private nextCoverageAt = 0;

  constructor(city: CityData, opts: ActivitiesOptions = {}) {
    this.city = city;
    this.rng = mulberry32(opts.seed ?? 0x51a7);
    const count = Math.max(0, Math.min(30, opts.count ?? 12));
    this.populate(count);
  }

  /** 按可用地点分配三种生活圈，再给每个 NPC 一个初始的合法活动。 */
  private populate(count: number): void {
    const campDomains = this.city.campsites.length;
    const shopDomains = this.city.shops.length;
    const lakeReady = this.city.lake.r > 8;
    for (let i = 0; i < count; i++) {
      const roll = this.rng();
      let domain: ActivityDomain = 'shop';
      if (lakeReady && roll < 0.34) domain = 'lake';
      else if (campDomains > 0 && roll < 0.64) domain = 'outdoor';
      else if (shopDomains === 0) domain = lakeReady ? 'lake' : 'outdoor';
      const actor = this.makeActor(domain);
      this.actors.push(actor);
    }
    this.ensureCoverage();
  }

  /** 保证开局时四种标志性生活各至少 1 人，玩家一眼就能看到湖上船、营地火、店门口。 */
  private ensureCoverage(now = 0): void {
    const used = new Set<number>();
    const wanted: ActivityKind[] = ['boat', 'fish', 'camp', 'shop'];
    for (const kind of wanted) {
      if (!this.hasSpot(kind)) continue;
      if (this.actors.some((a) => a.kind === kind)) { for (const a of this.actors) if (a.kind === kind) used.add(a.id); continue; }
      const domain: ActivityDomain = kind === 'boat' || kind === 'fish' ? 'lake' : kind === 'camp' ? 'outdoor' : 'shop';
      const domainPool = this.actors.filter((a) => a.domain === domain && !used.has(a.id));
      const pool = domainPool.length ? domainPool : this.actors.filter((a) => !used.has(a.id));
      const actor = pool.find((a) => a.kind === 'stroll') ?? pool[pool.length - 1];
      if (!actor) continue;
      let spot = this.pickSpot(domain, kind, actor);
      for (let tries = 0; tries < 4 && !isLegalPlace(kind, spot.x, spot.z, this.city); tries++) {
        spot = this.pickSpot(domain, kind, actor);
      }
      if (!isLegalPlace(kind, spot.x, spot.z, this.city)) continue;
      actor.domain = domain;
      actor.kind = kind;
      actor.x = spot.x; actor.z = spot.z; actor.tx = spot.x; actor.tz = spot.z;
      actor.facing = spot.facing;
      actor.moving = false;
      // 关键：补位后必须续上持续时间，否则 until 还停在过去，下一帧就被 reassign 掉了。
      if (now > 0) actor.until = now + 12000 + this.rng() * 10000;
      if (kind === 'boat') { actor.x = this.boatX(actor); actor.z = this.boatZ(actor); }
      used.add(actor.id);
    }
  }

  private makeActor(domain: ActivityDomain): ActivityActor {
    const startDelay = domain === 'lake' ? 500 : domain === 'outdoor' ? 2000 : 7000;
    const angle = this.rng() * Math.PI * 2;
    const radius = Math.max(6, this.city.lake.r * (0.35 + this.rng() * 0.3));
    const actor: ActivityActor = {
      id: this.nextId++,
      domain,
      kind: 'stroll',
      x: 0, z: 0, tx: 0, tz: 0,
      facing: 0,
      until: 0,
      phase: this.rng() * 6,
      seed: Math.floor(this.rng() * 0x7fffffff),
      angle,
      radius,
      moving: false,
    };
    // 初始位置直接落在第一个合法活动点上，避免出生时站在楼里。
    let kind = this.pickKind(domain);
    let spot = this.pickSpot(domain, kind, actor);
    for (let tries = 0; tries < 6 && !isLegalPlace(kind, spot.x, spot.z, this.city); tries++) {
      spot = this.pickSpot(domain, kind, actor);
    }
    if (!isLegalPlace(kind, spot.x, spot.z, this.city)) {
      kind = 'stroll';
      spot = this.pickSpot(domain, 'stroll', actor);
    }
    actor.kind = kind;
    actor.x = spot.x; actor.z = spot.z; actor.tx = spot.x; actor.tz = spot.z;
    actor.facing = spot.facing;
    if (kind === 'boat') { actor.x = this.boatX(actor); actor.z = this.boatZ(actor); }
    actor.until = startDelay + this.rng() * 4000;
    return actor;
  }

  private pickKind(domain: ActivityDomain): ActivityKind {
    const list = activitiesFor(domain, this.city);
    const kind = list[Math.floor(this.rng() * list.length)] ?? 'stroll';
    // 找不到合法地点就退回散步（例如地图上还没有野营地）。
    if (!this.hasSpot(kind)) return 'stroll';
    return kind;
  }

  private hasSpot(kind: ActivityKind): boolean {
    switch (kind) {
      case 'camp': return this.city.campsites.length > 0;
      case 'shop': return this.city.shops.length > 0;
      case 'boat':
      case 'fish': return this.city.lake.r > 8;
      default: return true;
    }
  }

  /** 在活动范围内取一个合法点。 */
  private pickSpot(domain: ActivityDomain, kind: ActivityKind, actor: ActivityActor): { x: number; z: number; facing: number } {
    const r = (n: number) => (this.rng() * 2 - 1) * n;
    const lake = this.city.lake;
    if (kind === 'camp' && this.city.campsites.length) {
      const c = this.city.campsites[Math.floor(this.rng() * this.city.campsites.length)];
      return { x: c.x + r(6), z: c.z + r(6), facing: this.rng() * Math.PI * 2 };
    }
    if (kind === 'fish') {
      const a = this.rng() * Math.PI * 2;
      const rr = lake.r + 2 + this.rng() * 6;
      const x = lake.x + Math.cos(a) * rr, z = lake.z + Math.sin(a) * rr;
      // 面朝湖心
      return { x, z, facing: Math.atan2(lake.x - x, lake.z - z) };
    }
    if (kind === 'boat') {
      // 划船位置由 angle/radius 推算，这里只给一个朝向
      return { x: this.boatX(actor), z: this.boatZ(actor), facing: actor.angle + Math.PI / 2 };
    }
    if (kind === 'shop' && this.city.shops.length) {
      const s = this.city.shops[Math.floor(this.rng() * this.city.shops.length)];
      return { x: s.x + r(2.4), z: s.z + r(2.4), facing: s.facing };
    }
    // 散步：优先在生活圈附近找一条街
    let cx = 0, cz = 0;
    if (domain === 'outdoor' && this.city.campsites.length) {
      const c = this.city.campsites[Math.floor(this.rng() * this.city.campsites.length)];
      cx = c.x; cz = c.z;
    } else if (domain === 'lake') {
      cx = lake.x; cz = lake.z + lake.r + 6;
    } else if (this.city.shops.length) {
      const s = this.city.shops[Math.floor(this.rng() * this.city.shops.length)];
      cx = s.x; cz = s.z;
    }
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = cx + r(14), z = cz + r(14);
      if (isLegalPlace('stroll', x, z, this.city)) return { x, z, facing: this.rng() * Math.PI * 2 };
    }
    const sx = Math.round(cx / 30) * 30;
    return { x: sx, z: cz, facing: this.rng() * Math.PI * 2 };
  }

  private boatX(actor: ActivityActor): number {
    return this.city.lake.x + Math.cos(actor.angle) * actor.radius;
  }
  private boatZ(actor: ActivityActor): number {
    return this.city.lake.z + Math.sin(actor.angle) * actor.radius;
  }

  /** 换一个活动：仍在本生活圈内，且一定落在合法、直线可达的地点。 */
  private reassign(actor: ActivityActor, now: number): void {
    // 最后一位「招牌活动」NPC 不换行当：湖上总有船、岸边总有人钓鱼、营地总有人、店门口总有人。
    if (actor.kind === 'camp' || actor.kind === 'boat' || actor.kind === 'fish' || actor.kind === 'shop') {
      if (this.actors.filter((a) => a.kind === actor.kind).length <= 1) {
        actor.until = now + 8000 + this.rng() * 8000;
        return;
      }
    }
    let kind = this.pickKind(actor.domain);
    let spot = this.pickSpot(actor.domain, kind, actor);
    for (let tries = 0; tries < 6 && !this.reachable(kind, spot.x, spot.z, actor); tries++) {
      spot = this.pickSpot(actor.domain, kind, actor);
    }
    if (!this.reachable(kind, spot.x, spot.z, actor)) {
      kind = 'stroll';
      spot = this.pickSpot(actor.domain, 'stroll', actor);
    }
    actor.kind = kind;
    actor.tx = spot.x; actor.tz = spot.z;
    actor.facing = spot.facing;
    const direct = dist(actor.x, actor.z, spot.x, spot.z) <= 0.6;
    actor.moving = !direct && this.reachable(kind, spot.x, spot.z, actor);
    actor.stuck = 0;
    actor.until = now + ACTIVITY_MIN_MS + this.rng() * (ACTIVITY_MAX_MS - ACTIVITY_MIN_MS);
    if (kind === 'boat') { actor.x = this.boatX(actor); actor.z = this.boatZ(actor); actor.moving = false; }
  }

  /** 地点合法且从当前位置直线可达（不被楼体挡住）。 */
  private reachable(kind: ActivityKind, x: number, z: number, actor: ActivityActor): boolean {
    if (!isLegalPlace(kind, x, z, this.city)) return false;
    if (kind === 'boat') return true;
    return clearPath(actor.x, actor.z, x, z, this.city);
  }

  /** 被墙挡住时：在附近找一个直线可达的合法落脚点。 */
  private retreat(actor: ActivityActor, now: number): void {
    actor.stuck = 0;
    for (let i = 0; i < 12; i++) {
      const a = this.rng() * Math.PI * 2, r = 5 + this.rng() * 12;
      const x = actor.x + Math.cos(a) * r, z = actor.z + Math.sin(a) * r;
      if (!isLegalPlace('stroll', x, z, this.city)) continue;
      if (!clearPath(actor.x, actor.z, x, z, this.city)) continue;
      actor.tx = x; actor.tz = z; actor.moving = true;
      actor.until = now + 4000 + this.rng() * 3000;
      return;
    }
    actor.moving = false;
    actor.until = now + 1500;
  }

  update(dt: number, now: number): void {
    if (!(dt > 0)) return;
    for (const actor of this.actors) {
      actor.phase += dt;
      if (actor.kind === 'boat') {
        // 湖面绕圈：始终在合法水面内
        actor.angle += dt * BOAT_SPEED;
        actor.x = this.boatX(actor);
        actor.z = this.boatZ(actor);
        actor.facing = actor.angle + Math.PI / 2;
      } else if (actor.moving) {
        const dx = actor.tx - actor.x, dz = actor.tz - actor.z;
        const d = Math.hypot(dx, dz);
        if (d <= 0.5) { actor.moving = false; actor.stuck = 0; }
        else {
          const step = Math.min(d, WALK_SPEED * dt);
          const nx = actor.x + (dx / d) * step, nz = actor.z + (dz / d) * step;
          // 直线走过去；撞到楼就贴墙滑，滑不动就换目标——永远不会穿过楼体。
          if (!insideBuilding(nx, nz, this.city)) {
            actor.x = nx; actor.z = nz;
            actor.facing = Math.atan2(dx, dz);
            actor.stuck = 0;
          } else {
            const canX = !insideBuilding(nx, actor.z, this.city);
            const canZ = !insideBuilding(actor.x, nz, this.city);
            if (canX) { actor.x = nx; actor.stuck = 0; }
            else if (canZ) { actor.z = nz; actor.stuck = 0; }
            else {
              actor.stuck = (actor.stuck ?? 0) + dt;
              if (actor.stuck > 1.1) this.retreat(actor, now);
            }
          }
        }
      }
      if (now >= actor.until) this.reassign(actor, now);
    }
    // 每 2.5 秒检查一次：某类标志性生活（划船 / 钓鱼 / 野营 / 购物）空了就补一个，
    // 玩家走到湖区或营地时总能看见有人在做对应的事。
    if (now >= this.nextCoverageAt) {
      this.nextCoverageAt = now + 2500;
      const c = this.counts();
      if (!c.boat || !c.fish || !c.camp || !c.shop) this.ensureCoverage(now);
    }
  }

  /** 各活动的 NPC 数量（HUD / 测试用）。 */
  counts(): Record<ActivityKind, number> {
    const out: Record<ActivityKind, number> = { camp: 0, boat: 0, fish: 0, shop: 0, stroll: 0 };
    for (const a of this.actors) out[a.kind]++;
    return out;
  }
}
