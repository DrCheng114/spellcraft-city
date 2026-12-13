/**
 * 城市生活：民用车辆 + 职业 NPC（警察 / 消防 / 医护）出警的纯逻辑。
 * 不依赖 three 或 DOM：scene 只按 vehicles / responders 的位置画车与人，
 * main 只读取事件（开枪、灭火、救人）去驱动战斗与灾害模块。
 */

export type VehicleKind = 'car' | 'van' | 'taxi' | 'bus' | 'police' | 'fire' | 'ambulance';
export type ProfessionKind = 'police' | 'fire' | 'medic';
export type ResponderState = 'idle' | 'driving' | 'working' | 'returning';
import { SERVICE_BAYS } from './world';

/** 城市路网：30 米一格，与 combat.ts / world.ts 保持一致。 */
export const ROAD_STEP = 30;
export const ROAD_HALF_WIDTH = 5;
export const CITY_LIMIT = 148;
/** 车道中心离街道中心线的距离；马路已拓宽到 10m（半宽 5m），2.2 正好在车道中间。 */
export const LANE = 2.2;

/** 红绿灯：两条轴反相，绿灯含黄灯，其余时间为红灯。 */
export const SIGNAL_PERIOD_MS = 14000;
const SIGNAL_GREEN_MS = 6400;
const SIGNAL_YELLOW_MS = 800;
/** 民用车辆看到红灯时的停车距离（离路口中心）与停止线留白。 */
const SIGNAL_STOP_DISTANCE = 8;
const SIGNAL_STOP_GAP = 1.2;

export type SignalColor = 'green' | 'yellow' | 'red';

/** 某个行驶方向在当前时刻的信号灯颜色；x 轴与 z 轴反相。 */
export function signalFor(axis: 'x' | 'z', now: number): SignalColor {
  const period = SIGNAL_PERIOD_MS;
  const phase = ((now % period) + period) % period;
  const shifted = axis === 'x' ? phase : (phase + period / 2) % period;
  if (shifted < SIGNAL_GREEN_MS) return 'green';
  if (shifted < SIGNAL_GREEN_MS + SIGNAL_YELLOW_MS) return 'yellow';
  return 'red';
}

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  x: number;
  z: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  /** 车速（米/秒）。民用车辆 7~13，出警车辆 18。 */
  speed: number;
  color: number;
  /** 车身朝向（弧度，0 表示 +z 方向），由 axis/dir 推导，渲染只读。 */
  heading: number;
  /** 是否开启警灯 / 爆闪。 */
  siren: boolean;
  /** 归属的出警人员；民用车辆为 null（玩家永远没有 driver 字段，即玩家不能开车）。 */
  responderId: number | null;
  /** 在路口等待放行的时刻。 */
  waitUntil: number;
  /** 被术式击毁：停在原地变成废车，暂时不参与车流。 */
  wrecked?: boolean;
  /** 废车清理时刻（到点后换成一辆新车，避免废车越堆越多）。 */
  wreckUntil?: number;
}

export interface Responder {
  id: number;
  kind: ProfessionKind;
  x: number;
  z: number;
  /** 待命点（出完警后返回）。 */
  baseX: number;
  baseZ: number;
  targetX: number;
  targetZ: number;
  state: ResponderState;
  vehicleId: number;
  /** 接到派单后真正出发的时刻（给现场留出反应时间）。 */
  rollAt: number;
  workingUntil: number;
  nextActionAt: number;
  actionsLeft: number;
  /** 沿路网行驶的航点（含停车点），出警车辆只在这条折线上移动，绝不斜穿街区。 */
  path: { x: number; z: number }[];
  pathIndex: number;
  seed: number;
}

export type CityLifeEvent =
  | { type: 'arrive'; responderId: number; kind: ProfessionKind; x: number; z: number }
  | { type: 'policeShot'; responderId: number; x: number; z: number; targetId: number; targetX: number; targetZ: number }
  | { type: 'extinguish'; responderId: number; x: number; z: number }
  | { type: 'heal'; responderId: number; x: number; z: number; targetId: number }
  | { type: 'leave'; responderId: number; kind: ProfessionKind; x: number; z: number };

export interface EmergencyContext {
  monsters: { id: number; x: number; z: number }[];
  fires: { id: number; x: number; z: number }[];
  downed: { id: number; x: number; z: number }[];
}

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

function roadLine(value: number): number {
  return Math.round(value / ROAD_STEP) * ROAD_STEP;
}

function clampCity(value: number): number {
  return Math.max(-CITY_LIMIT, Math.min(CITY_LIMIT, value));
}

/**
 * 从 from 到 to 的沿路折线：所有航点都落在街道中心线上，车辆因此不会斜穿街区、
 * 也不会碾过人行道上的路灯与行道树。最后一段的终点是"离目标最近的路边"，
 * 车停在路上，由职业 NPC 站在车侧工作。
 */
export function roadRoute(fromX: number, fromZ: number, toX: number, toZ: number): { x: number; z: number }[] {
  const ax = roadLine(fromX), az = roadLine(fromZ);
  const ex = roadLine(toX), ez = roadLine(toZ);
  const startVertical = Math.abs(fromX - ax) <= Math.abs(fromZ - az);
  const endVertical = Math.abs(toX - ex) <= Math.abs(toZ - ez);
  const entry = startVertical ? { x: ax, z: fromZ } : { x: fromX, z: az };
  const exit = endVertical ? { x: ex, z: toZ } : { x: toX, z: ez };
  const raw: { x: number; z: number }[] = [entry];
  if (startVertical && endVertical) {
    raw.push({ x: entry.x, z: ez }, { x: ex, z: ez });
  } else if (!startVertical && !endVertical) {
    raw.push({ x: ex, z: entry.z }, { x: ex, z: ez });
  } else if (startVertical) {
    raw.push({ x: entry.x, z: exit.z });
  } else {
    raw.push({ x: exit.x, z: entry.z });
  }
  raw.push(exit);
  const path: { x: number; z: number }[] = [];
  for (const point of raw) {
    const p = { x: clampCity(point.x), z: clampCity(point.z) };
    const last = path[path.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.z - p.z) > 0.6) path.push(p);
  }
  return path;
}

/**
 * 把「路中心线折线」转换成靠右行驶的车道折线（距中心线 LANE 米）。
 * 直角转弯处取两段法线的角平分线，车头在路口平滑地拐过去，不会压到路缘或斜穿街区。
 */
function laneRoute(path: { x: number; z: number }[]): { x: number; z: number }[] {
  if (path.length < 2) return path;
  const unit = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    return { x: dx / d, z: dz / d };
  };
  // 右手方向：forward × up = (-dz, dx)
  const right = (d: { x: number; z: number }) => ({ x: -d.z, z: d.x });
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < path.length; i++) {
    const din = i > 0 ? unit(path[i - 1], path[i]) : null;
    const dout = i < path.length - 1 ? unit(path[i], path[i + 1]) : null;
    const nIn = din ? right(din) : null;
    const nOut = dout ? right(dout) : null;
    const off = nIn && nOut ? { x: nIn.x + nOut.x, z: nIn.z + nOut.z } : (nIn ?? nOut)!;
    const len = Math.hypot(off.x, off.z) || 1;
    out.push({ x: path[i].x + (off.x / len) * LANE, z: path[i].z + (off.z / len) * LANE });
  }
  return out;
}

function headingOf(axis: 'x' | 'z', dir: 1 | -1): number {
  if (axis === 'x') return dir > 0 ? Math.PI / 2 : -Math.PI / 2;
  return dir > 0 ? 0 : Math.PI;
}

const CIVILIAN_COLORS = [0xb7c2cc, 0x8f2f3a, 0x2f4d7a, 0x3c6b52, 0xd8d2c4, 0x4a3f52, 0xc98f3c, 0x2b2f36];
const CIVILIAN_KINDS: readonly VehicleKind[] = ['car', 'car', 'car', 'van', 'taxi', 'bus'];
const EMERGENCY_KIND: Record<ProfessionKind, VehicleKind> = { police: 'police', fire: 'fire', medic: 'ambulance' };

/** 民用交通：每辆车只在一条道路上行驶，到路口才可能转弯，绝不横穿楼体。 */
export class Traffic {
  vehicles: Vehicle[] = [];
  private rng: () => number;
  private nextId = 1;

  constructor(seed = 7241, count = 16) {
    this.rng = mulberry32(seed);
    for (let i = 0; i < count; i++) this.spawnCivilian();
  }

  spawnCivilian(): Vehicle {
    const axis: 'x' | 'z' = this.rng() < 0.5 ? 'x' : 'z';
    const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
    const line = roadLine((this.rng() * 2 - 1) * 110);
    const along = (this.rng() * 2 - 1) * (CITY_LIMIT - 20);
    const kind = CIVILIAN_KINDS[Math.floor(this.rng() * CIVILIAN_KINDS.length)];
    const speed = kind === 'bus' ? 5 : kind === 'taxi' ? 8 : 5.5 + this.rng() * 2.5;
    const v: Vehicle = {
      id: this.nextId++,
      kind,
      // 靠右行驶：沿 z 轴行驶时车道在 -dir 侧，沿 x 轴行驶时在 +dir 侧。
      x: axis === 'x' ? along : line - dir * LANE,
      z: axis === 'x' ? line + dir * LANE : along,
      axis, dir, speed,
      color: kind === 'taxi' ? 0xe0b83f : CIVILIAN_COLORS[Math.floor(this.rng() * CIVILIAN_COLORS.length)],
      heading: headingOf(axis, dir),
      siren: false,
      responderId: null,
      waitUntil: 0,
    };
    this.vehicles.push(v);
    return v;
  }

  /** 出警车辆：由 Emergency 驱动位移，交通系统不再推进它。 */
  addEmergencyVehicle(kind: VehicleKind, x: number, z: number): Vehicle {
    const color = kind === 'police' ? 0x1d3f78 : kind === 'fire' ? 0xa8232a : 0xe8eef2;
    const v: Vehicle = {
      id: this.nextId++,
      kind,
      x, z,
      axis: 'x', dir: 1,
      speed: 12,
      color,
      heading: 0,
      siren: false,
      responderId: null,
      waitUntil: 0,
    };
    this.vehicles.push(v);
    return v;
  }

  /** 只推进民用车辆；返回本帧发生转弯的车辆数（渲染层可用来做转向灯）。 */
  update(dt: number, now: number): number {
    if (!(dt > 0)) return 0;
    let turned = 0;
    // 废车到点后换成一辆新车，保持车流密度，也不会让废车永久堆在街上。
    for (const v of this.vehicles) {
      if (!v.wrecked || (v.wreckUntil ?? 0) > now) continue;
      const fresh = this.spawnCivilian();
      this.vehicles.splice(this.vehicles.indexOf(fresh), 1);
      Object.assign(v, {
        kind: fresh.kind, x: fresh.x, z: fresh.z, axis: fresh.axis, dir: fresh.dir,
        speed: fresh.speed, color: fresh.color, heading: fresh.heading,
        wrecked: false, wreckUntil: 0, waitUntil: 0,
      });
    }
    for (const v of this.vehicles) {
      if (v.responderId !== null || v.wrecked) continue;
      if (now < v.waitUntil) continue;
      const pos = v.axis === 'x' ? v.x : v.z;
      // 红绿灯：只约束平民车辆；红灯 / 黄灯时停在停止线前，出警车辆不受影响。
      let step = v.speed * dt * v.dir;
      const line = v.dir > 0
        ? Math.floor(pos / ROAD_STEP + 1) * ROAD_STEP
        : Math.ceil(pos / ROAD_STEP - 1) * ROAD_STEP;
      const gap = (line - pos) * v.dir;
      if (gap > 0 && gap <= SIGNAL_STOP_DISTANCE && signalFor(v.axis, now) !== 'green') {
        const room = gap - SIGNAL_STOP_GAP;
        if (room <= 0.05) continue;
        if (Math.abs(step) > room) step = room * v.dir;
      }
      const next = pos + step;
      if (Math.abs(next) > CITY_LIMIT) {
        // 到城市边缘只能掉头，保持在道路上。
        v.dir = (v.dir * -1) as 1 | -1;
        v.heading = headingOf(v.axis, v.dir);
        turned++;
        continue;
      }
      // 跨过路口时有一定概率转弯，让车流看起来有目的性。
      if (Math.floor(roadLine(pos)) !== Math.floor(roadLine(next)) && this.rng() < 0.42) {
        const turn: 'x' | 'z' = v.axis === 'x' ? 'z' : 'x';
        const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
        const fx = roadLine(v.axis === 'x' ? next : v.x);
        const fz = roadLine(v.axis === 'x' ? v.z : next);
        v.axis = turn; v.dir = dir;
        // 转弯后停在新的靠右车道上（沿 x 轴的街：+dir 侧；沿 z 轴的街：-dir 侧）。
        if (turn === 'x') { v.x = fx; v.z = clampCity(fz + dir * LANE); }
        else { v.z = fz; v.x = clampCity(fx - dir * LANE); }
        v.heading = headingOf(turn, dir);
        turned++;
        continue;
      }
      if (v.axis === 'x') v.x = next; else v.z = next;
      v.heading = headingOf(v.axis, v.dir);
    }
    return turned;
  }

  get civilianCount(): number {
    return this.vehicles.filter((v) => v.responderId === null).length;
  }

  /** 术式命中车辆：变成废车并停在原地（45 秒后由新车替换）。返回被击毁的车辆。 */
  wreckAt(x: number, z: number, radius: number, now: number): Vehicle[] {
    const hit: Vehicle[] = [];
    for (const v of this.vehicles) {
      if (v.wrecked || v.responderId !== null) continue;
      if (Math.hypot(v.x - x, v.z - z) > radius + 2.2) continue;
      v.wrecked = true;
      v.wreckUntil = now + 45_000;
      v.siren = false;
      v.waitUntil = now + 45_000;
      hit.push(v);
    }
    return hit;
  }
}

/** 每个职业两个待命点，分散在城市四侧，缩短出警路程；车位由 world 统一声明，路灯会避开。 */
const DEPOTS: Record<ProfessionKind, { x: number; z: number }[]> = SERVICE_BAYS;

const RESPONDER_SPEED = 9;
const WORK_MS = 6500;
/** 接到事件后先整备，再出发；避免职业 NPC 瞬间出现在现场。 */
const DISPATCH_DELAY_MS: Record<ProfessionKind, number> = { police: 2600, fire: 3600, medic: 2200 };
const RADIUS: Record<ProfessionKind, number> = { police: 42, fire: 30, medic: 26 };
const ACTION_MS: Record<ProfessionKind, number> = { police: 750, fire: 620, medic: 900 };

/**
 * 职业 NPC 调度：每个职业常驻 2 组，出警 → 抵达 → 工作 → 返回待命。
 * 只发事件，不直接修改战斗 / 灾害，避免和 Combat、Hazards 互相依赖。
 */
export class Emergency {
  responders: Responder[] = [];
  private traffic: Traffic;
  private rng: () => number;
  private nextId = 1;

  constructor(traffic: Traffic, seed = 3311) {
    this.traffic = traffic;
    this.rng = mulberry32(seed);
    (['police', 'fire', 'medic'] as ProfessionKind[]).forEach((kind) => {
      for (let i = 0; i < 2; i++) {
        const base = DEPOTS[kind][i];
        const bx = base.x;
        const bz = base.z;
        const vehicle = traffic.addEmergencyVehicle(EMERGENCY_KIND[kind], bx, bz);
        // 待命车贴右侧路缘停放：靠 x=0 / z=0 的街道时车头沿街，其它位置沿 x 轴。
        vehicle.heading = Math.abs(bx) < 8 ? 0 : Math.PI / 2;
        vehicle.axis = Math.abs(bx) < 8 ? 'z' : 'x';
        const responder: Responder = {
          id: this.nextId++,
          kind,
          x: bx, z: bz,
          baseX: bx, baseZ: bz,
          targetX: bx, targetZ: bz,
          state: 'idle',
          vehicleId: vehicle.id,
          rollAt: 0,
          workingUntil: 0,
          nextActionAt: 0,
          actionsLeft: 0,
          path: [], pathIndex: 0,
          seed: Math.floor(this.rng() * 0x7fffffff),
        };
        vehicle.responderId = responder.id;
        this.responders.push(responder);
      }
    });
  }

  count(kind: ProfessionKind): number { return this.responders.filter((r) => r.kind === kind).length; }

  busyCount(kind: ProfessionKind): number {
    return this.responders.filter((r) => r.kind === kind && r.state !== 'idle').length;
  }

  /** 派最近的一台空闲车辆过去；都忙则返回 null（调用方下帧再试）。 */
  dispatch(kind: ProfessionKind, x: number, z: number, now: number): Responder | null {
    const idle = this.responders
      .filter((r) => r.kind === kind && r.state === 'idle')
      .sort((a, b) => dist(a.x, a.z, x, z) - dist(b.x, b.z, x, z));
    const r = idle[0];
    if (!r) return null;
    r.state = 'driving';
    // 停在离现场最近的路边，而不是开到楼里：车永远在路网中心线上行驶。
    const park = laneRoute(roadRoute(r.x, r.z, clampCity(x), clampCity(z)));
    r.targetX = park[park.length - 1]?.x ?? clampCity(x);
    r.targetZ = park[park.length - 1]?.z ?? clampCity(z);
    r.path = park; r.pathIndex = 0;
    r.actionsLeft = 8;
    r.rollAt = now + DISPATCH_DELAY_MS[kind];
    r.nextActionAt = now + 600;
    const v = this.vehicleOf(r);
    if (v) { v.siren = true; v.dir = (r.targetX >= r.x ? 1 : -1) as 1 | -1; }
    return r;
  }

  private vehicleOf(r: Responder): Vehicle | undefined {
    return this.traffic.vehicles.find((v) => v.id === r.vehicleId);
  }

  private syncVehicle(r: Responder, v: Vehicle | undefined): void {
    if (!v) return;
    // 朝向取下一个航点，转弯时车头才会跟着路口转，而不是一直对着最终目标。
    const wp = r.path[r.pathIndex];
    const tx = wp ? wp.x : r.targetX;
    const tz = wp ? wp.z : r.targetZ;
    const dx = tx - r.x;
    const dz = tz - r.z;
    v.x = r.x; v.z = r.z;
    if (Math.hypot(dx, dz) > 0.01) {
      v.heading = Math.atan2(dx, dz);
      v.axis = Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z';
      v.dir = (v.axis === 'x' ? (dx >= 0 ? 1 : -1) : (dz >= 0 ? 1 : -1)) as 1 | -1;
    }
    v.siren = r.state === 'driving' || r.state === 'working';
  }

  /** 沿航点折线前进；返回 true 表示已经站到终点。 */
  private advance(r: Responder, dt: number): boolean {
    let budget = Math.max(0, RESPONDER_SPEED * dt);
    while (budget > 0 && r.pathIndex < r.path.length) {
      const wp = r.path[r.pathIndex];
      const dx = wp.x - r.x;
      const dz = wp.z - r.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.05) { r.pathIndex++; continue; }
      if (d <= budget) { r.x = wp.x; r.z = wp.z; budget -= d; r.pathIndex++; continue; }
      r.x += (dx / d) * budget;
      r.z += (dz / d) * budget;
      budget = 0;
    }
    return r.pathIndex >= r.path.length;
  }

  /** 收队：按路网原路返回待命点。 */
  private sendHome(r: Responder): void {
    r.state = 'returning';
    r.nextActionAt = 0;
    r.targetX = r.baseX;
    r.targetZ = r.baseZ;
    r.path = laneRoute(roadRoute(r.x, r.z, r.baseX, r.baseZ));
    r.pathIndex = 0;
  }

  update(dt: number, now: number, ctx: EmergencyContext): CityLifeEvent[] {
    const events: CityLifeEvent[] = [];
    for (const r of this.responders) {
      const v = this.vehicleOf(r);
      if (r.state === 'idle') { this.syncVehicle(r, v); if (v) v.siren = false; continue; }

      if (r.state === 'driving' || r.state === 'returning') {
        // 出警前先在驻地整备（警灯已亮），到点才真正上路。
        if (r.state === 'driving' && now < r.rollAt) { this.syncVehicle(r, v); continue; }
        if (!this.advance(r, dt)) { this.syncVehicle(r, v); continue; }
        if (r.state === 'driving') {
          r.state = 'working';
          r.workingUntil = now + WORK_MS;
          r.nextActionAt = now + 250;
          events.push({ type: 'arrive', responderId: r.id, kind: r.kind, x: r.x, z: r.z });
        } else {
          r.state = 'idle';
          if (v) v.siren = false;
        }
        continue;
      }

      // working
      this.syncVehicle(r, v);
      if (now >= r.workingUntil || r.actionsLeft <= 0) {
        this.sendHome(r);
        events.push({ type: 'leave', responderId: r.id, kind: r.kind, x: r.x, z: r.z });
        continue;
      }
      if (now < r.nextActionAt) continue;

      const radius = RADIUS[r.kind];
      if (r.kind === 'police') {
        const target = ctx.monsters
          .map((m) => ({ m, d: dist(m.x, m.z, r.x, r.z) }))
          .filter((t) => t.d <= radius)
          .sort((a, b) => a.d - b.d)[0];
        if (!target) { this.sendHome(r); events.push({ type: 'leave', responderId: r.id, kind: r.kind, x: r.x, z: r.z }); continue; }
        r.actionsLeft--;
        r.nextActionAt = now + ACTION_MS.police;
        events.push({
          type: 'policeShot', responderId: r.id, x: r.x, z: r.z,
          targetId: target.m.id, targetX: target.m.x, targetZ: target.m.z,
        });
      } else if (r.kind === 'fire') {
        const target = ctx.fires
          .map((f) => ({ f, d: dist(f.x, f.z, r.x, r.z) }))
          .filter((t) => t.d <= radius)
          .sort((a, b) => a.d - b.d)[0];
        if (!target) { this.sendHome(r); events.push({ type: 'leave', responderId: r.id, kind: r.kind, x: r.x, z: r.z }); continue; }
        r.actionsLeft--;
        r.nextActionAt = now + ACTION_MS.fire;
        events.push({ type: 'extinguish', responderId: r.id, x: target.f.x, z: target.f.z });
      } else {
        const target = ctx.downed
          .map((c) => ({ c, d: dist(c.x, c.z, r.x, r.z) }))
          .filter((t) => t.d <= radius)
          .sort((a, b) => a.d - b.d)[0];
        if (!target) { this.sendHome(r); events.push({ type: 'leave', responderId: r.id, kind: r.kind, x: r.x, z: r.z }); continue; }
        r.actionsLeft--;
        r.nextActionAt = now + ACTION_MS.medic;
        events.push({ type: 'heal', responderId: r.id, x: target.c.x, z: target.c.z, targetId: target.c.id });
      }
    }
    return events;
  }
}
