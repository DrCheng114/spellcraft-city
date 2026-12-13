/**
 * 结印之城 NPC 战斗纯逻辑：固定种子、显式时间推进，不依赖渲染器或浏览器 API。
 * 所有攻击只产生表现事件；玩家没有生命值，也不会在这里受到伤害。
 */
import type { ElementId } from './rules';

export type NpcKind = 'citizen' | 'enemy';
export type NpcReaction = 'burn' | 'freeze' | 'bloom' | 'launch' | 'shock' | 'petrify' | 'ascend' | 'spin';
export type NpcState = 'wander' | 'flee' | 'chase' | 'reacting' | 'down';

/** 兼容 rules 中的元素标识，并补上战斗表现使用的 rock / clap 名称。 */
export type CombatElement = ElementId | 'rock' | 'clap';

export interface NPC {
  id: number;
  kind: NpcKind;
  x: number;
  z: number;
  dir: number;
  state: NpcState;
  reaction: NpcReaction | null;
  stateUntil: number;
  downUntil: number;
  seed: number;
  /** 剧情表现专用可选字段，不参与战斗判定。 */
  color?: number;
  storyId?: string;
  /** 远征模式用于区分普通怪物、精英与 Boss 的体型和配色。 */
  tier?: 'normal' | 'elite' | 'boss';
}

export interface CombatEvent {
  type: 'reaction' | 'defeat' | 'wave' | 'attack';
  npcId?: number;
  kind?: NpcKind;
  element?: CombatElement;
  reaction?: NpcReaction;
  x: number;
  z: number;
  wave?: number;
}

/** 八种输入对应七种可见反应；震荡与拍掌共享击飞表现。 */
const REACTIONS: Partial<Record<CombatElement, NpcReaction>> = {
  fire: 'burn',
  frost: 'freeze',
  life: 'bloom',
  shockwave: 'launch',
  clap: 'launch',
  thunder: 'shock',
  whirl: 'spin',
  rock: 'petrify',
  rockridge: 'petrify',
  skyward: 'ascend',
};

const ROAD_STEP = 30;
const ROAD_HALF_WIDTH = 5;
const ROAD_LIMIT = ROAD_STEP * 4;
const CHASE_DISTANCE = 28;
const ATTACK_DISTANCE = 2;
const ATTACK_COOLDOWN_MS = 1200;
const CITIZEN_FLEE_DISTANCE = 10;
const WAVE_DELAY_MS = 2500;
const CITIZEN_DOWN_MS = 8000;
const CITIZEN_SPEED = 1.8;
const CITIZEN_FLEE_SPEED = 3.4;
const ENEMY_SPEED = 2.6;

/** 小巧的整数随机数发生器，禁止在模拟内混用 Math.random。 */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function clampCount(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function onRoadLine(value: number): boolean {
  return Math.abs(value - Math.round(value / ROAD_STEP) * ROAD_STEP) <= ROAD_HALF_WIDTH + 1e-8;
}

function clampRoad(value: number): number {
  return Math.max(-ROAD_LIMIT, Math.min(ROAD_LIMIT, value));
}

export class Combat {
  npcs: NPC[] = [];
  wave = 1;
  defeats = 0;
  citizenHits = 0;
  /** 远征模式由独立状态机管理五个固定场次，关闭旧的无限波次。 */
  autoWaves = true;

  private random: () => number;
  private nextId = 1;
  private nextWaveAt: number | null = null;
  private attackReadyAt = new Map<number, number>();
  /** 灾难恐慌：这段时间内市民只会逃离灾区，不再悠闲散步。 */
  private panicUntil = 0;
  private panicX = 0;
  private panicZ = 0;

  constructor(seed = 1, opts: { citizens?: number; enemies?: number } = {}) {
    this.random = mulberry32(seed);
    const citizens = clampCount(opts.citizens, 10, 0, 26);
    const enemies = clampCount(opts.enemies, 6, 2, 20);
    for (let i = 0; i < citizens; i++) this.npcs.push(this.makeNpc('citizen'));
    this.spawnEnemies(enemies);
  }

  /**
   * 设置里改人数后立刻调整场上人口：多退少补，不动已有 NPC 的状态，
   * 因此不会把正在追逐的怪物或倒地的市民重置。
   */
  setPopulation(opts: { citizens?: number; enemies?: number }): void {
    const before = {
      citizens: this.npcs.filter((n) => n.kind === 'citizen').length,
      enemies: this.npcs.filter((n) => n.kind === 'enemy').length,
    };
    if (typeof opts.citizens === 'number') {
      const want = clampCount(opts.citizens, before.citizens, 0, 26);
      if (want > before.citizens) for (let i = before.citizens; i < want; i++) this.npcs.push(this.makeNpc('citizen'));
      else if (want < before.citizens) {
        let drop = before.citizens - want;
        this.npcs = this.npcs.filter((n) => {
          if (drop > 0 && n.kind === 'citizen') { drop--; return false; }
          return true;
        });
      }
    }
    if (typeof opts.enemies === 'number') {
      const want = clampCount(opts.enemies, before.enemies, 2, 20);
      if (want > before.enemies) this.spawnEnemies(want - before.enemies);
      else if (want < before.enemies) {
        let drop = before.enemies - want;
        for (let i = this.npcs.length - 1; i >= 0 && drop > 0; i--) {
          if (this.npcs[i].kind === 'enemy') { this.npcs.splice(i, 1); drop--; }
        }
      }
    }
  }

  /** 初始点位于路口范围：两个坐标都贴近 30 米城市路网，绝不落进建筑地块。 */
  private roadPoint(): { x: number; z: number } {
    const coordinate = () => {
      const cell = Math.floor(this.random() * 7) - 3;
      return cell * ROAD_STEP + (this.random() * 2 - 1) * ROAD_HALF_WIDTH;
    };
    return { x: coordinate(), z: coordinate() };
  }

  private makeNpc(kind: NpcKind): NPC {
    const p = this.roadPoint();
    return {
      id: this.nextId++,
      kind,
      x: p.x,
      z: p.z,
      dir: Math.floor(this.random() * 4) * Math.PI / 2,
      state: 'wander',
      reaction: null,
      stateUntil: 0,
      downUntil: 0,
      seed: Math.floor(this.random() * 0x100000000) >>> 0,
    };
  }

  private spawnEnemies(count: number): void {
    for (let i = 0; i < count; i++) this.npcs.push(this.makeNpc('enemy'));
  }

  /** 只沿当前道路移动；到路口时才允许换轴，因此追逐也不会穿过建筑。 */
  private moveOnRoad(npc: NPC, desiredX: number, desiredZ: number, speed: number, dt: number): void {
    if (dt <= 0) return;
    const canMoveX = onRoadLine(npc.z);
    const canMoveZ = onRoadLine(npc.x);
    let mx = 0;
    let mz = 0;

    if (canMoveX && (!canMoveZ || Math.abs(desiredX) >= Math.abs(desiredZ))) {
      mx = Math.sign(desiredX) || Math.sign(Math.sin(npc.dir));
    } else if (canMoveZ) {
      mz = Math.sign(desiredZ) || Math.sign(Math.cos(npc.dir));
    } else if (canMoveX) {
      mx = Math.sign(desiredX) || Math.sign(Math.sin(npc.dir));
    }

    if (mx === 0 && mz === 0) return;
    npc.dir = Math.atan2(mx, mz);
    npc.x = clampRoad(npc.x + mx * speed * dt);
    npc.z = clampRoad(npc.z + mz * speed * dt);
  }

  /** 漫游转向只选当前可通行的轴，避免在道路中央朝楼体空走。 */
  private beginWander(npc: NPC, now: number): void {
    const canMoveX = onRoadLine(npc.z);
    const canMoveZ = onRoadLine(npc.x);
    const directions = canMoveX && canMoveZ
      ? [0, Math.PI / 2, Math.PI, Math.PI * 1.5]
      : canMoveX
        ? [Math.PI / 2, Math.PI * 1.5]
        : [0, Math.PI];
    npc.dir = directions[Math.floor(this.random() * directions.length)];
    npc.state = 'wander';
    npc.stateUntil = now + 1500 + Math.floor(this.random() * 2001);
  }

  private respawnCitizen(npc: NPC, now: number): void {
    const p = this.roadPoint();
    npc.x = p.x;
    npc.z = p.z;
    npc.reaction = null;
    npc.downUntil = 0;
    this.beginWander(npc, now);
  }

  /**
   * 推进模拟。dt 使用秒，now 使用毫秒；返回本帧新产生的攻击、击倒和波次事件。
   * 敌人攻击没有伤害数值，调用方应把它理解为纯粹的动作 / 特效通知。
   */
  update(dt: number, now: number, player: { x: number; z: number }): CombatEvent[] {
    const events: CombatEvent[] = [];

    for (const npc of this.npcs) {
      if (npc.state === 'reacting') {
        if (now < npc.stateUntil) continue;
        npc.state = 'down';
        npc.stateUntil = 0;
        if (npc.kind === 'enemy') {
          // 敌人保持倒地，直到下一波统一替换。
          npc.downUntil = Number.POSITIVE_INFINITY;
          this.defeats++;
          events.push({
            type: 'defeat', npcId: npc.id, kind: npc.kind,
            reaction: npc.reaction ?? undefined, x: npc.x, z: npc.z,
          });
        } else {
          // 市民以舞台式倒地表现过渡，随后回到路口，不含血腥伤害。
          npc.downUntil = now + CITIZEN_DOWN_MS;
        }
        continue;
      }

      if (npc.state === 'down') {
        if (npc.kind === 'citizen' && now >= npc.downUntil) this.respawnCitizen(npc, now);
        continue;
      }

      if (npc.kind === 'citizen') {
        // 市民优先躲怪物和灾区：街上有敌人时不会继续安静散步。
        const threat = this.nearestEnemy(npc.x, npc.z, CITIZEN_FLEE_DISTANCE);
        const panicking = now < this.panicUntil;
        if (threat) {
          npc.state = 'flee';
          npc.stateUntil = 0;
          this.moveOnRoad(npc, npc.x - threat.x, npc.z - threat.z, CITIZEN_FLEE_SPEED * 1.2, dt);
        } else if (panicking) {
          npc.state = 'flee';
          npc.stateUntil = 0;
          const ax = npc.x - this.panicX, az = npc.z - this.panicZ;
          this.moveOnRoad(npc, ax || 1, az || 1, CITIZEN_FLEE_SPEED, dt);
        } else {
          if (npc.state !== 'wander' || now >= npc.stateUntil) this.beginWander(npc, now);
          this.moveOnRoad(npc, Math.sin(npc.dir), Math.cos(npc.dir), CITIZEN_SPEED, dt);
        }
        continue;
      }

      const playerDistance = distance(npc.x, npc.z, player.x, player.z);

      if (playerDistance <= CHASE_DISTANCE) {
        npc.state = 'chase';
        npc.stateUntil = 0;
        if (playerDistance > ATTACK_DISTANCE) {
          this.moveOnRoad(npc, player.x - npc.x, player.z - npc.z, ENEMY_SPEED, dt);
        }
        if (playerDistance <= ATTACK_DISTANCE && now >= (this.attackReadyAt.get(npc.id) ?? 0)) {
          events.push({ type: 'attack', npcId: npc.id, kind: npc.kind, x: npc.x, z: npc.z });
          this.attackReadyAt.set(npc.id, now + ATTACK_COOLDOWN_MS);
        }
      } else {
        if (npc.state !== 'wander' || now >= npc.stateUntil) this.beginWander(npc, now);
        this.moveOnRoad(npc, Math.sin(npc.dir), Math.cos(npc.dir), CITIZEN_SPEED, dt);
      }
    }

    this.updateWave(now, events);
    return events;
  }

  /** 对半径内可行动的 NPC 施加反应；反应时长固定落在 1.5～3 秒。 */
  castAt(element: CombatElement, x: number, z: number, radius: number, now: number, filter?: (npc: NPC) => boolean): CombatEvent[] {
    const events: CombatEvent[] = [];
    const reaction = REACTIONS[element];
    if (!reaction || radius < 0) return events;

    for (const npc of this.npcs) {
      if (filter && !filter(npc)) continue;
      if (npc.state === 'reacting' || npc.state === 'down') continue;
      if (distance(npc.x, npc.z, x, z) > radius) continue;
      const duration = 1500 + Math.floor(this.random() * 1501);
      npc.state = 'reacting';
      npc.reaction = reaction;
      npc.stateUntil = now + duration;
      npc.downUntil = 0;
      if (npc.kind === 'citizen') this.citizenHits++;
      events.push({
        type: 'reaction', npcId: npc.id, kind: npc.kind,
        element, reaction, x: npc.x, z: npc.z,
      });
    }
    return events;
  }

  /** 警察开枪命中怪物：进入击退反应，反应结束照常计入击败。 */
  hitEnemy(npcId: number, now: number): CombatEvent | null {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc || npc.kind !== 'enemy' || npc.state === 'down' || npc.state === 'reacting') return null;
    npc.state = 'reacting';
    npc.reaction = 'shock';
    npc.stateUntil = now + 900;
    return { type: 'reaction', npcId, kind: 'enemy', element: 'thunder', reaction: 'shock', x: npc.x, z: npc.z };
  }

  /** 医护救人：倒地的市民提前起身，回到漫游状态。 */
  reviveCitizen(npcId: number, now: number): CombatEvent | null {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc || npc.kind !== 'citizen' || npc.state !== 'down') return null;
    npc.state = 'wander';
    npc.stateUntil = now + 2000;
    npc.downUntil = 0;
    npc.reaction = null;
    return { type: 'reaction', npcId, kind: 'citizen', element: 'life', reaction: 'bloom', x: npc.x, z: npc.z };
  }

  downedCitizens(): NPC[] {
    return this.npcs.filter((n) => n.kind === 'citizen' && n.state === 'down');
  }

  /** 最近的活着的敌人（市民逃跑用）。 */
  private nearestEnemy(x: number, z: number, maxDistance: number): { x: number; z: number } | null {
    let best: NPC | null = null;
    let bestD = maxDistance;
    for (const npc of this.npcs) {
      if (npc.kind !== 'enemy' || npc.state === 'down') continue;
      const d = distance(npc.x, npc.z, x, z);
      if (d <= bestD) { bestD = d; best = npc; }
    }
    return best;
  }

  /** 灾难恐慌：一段时间内所有清醒市民逃离灾区中心。 */
  panic(now: number, ms: number, center: { x: number; z: number }): void {
    this.panicUntil = Math.max(this.panicUntil, now + ms);
    this.panicX = center.x;
    this.panicZ = center.z;
  }

  panicking(now: number): boolean { return now < this.panicUntil; }

  /** 灾难现场成片倒地（舞台式表现，无血腥）：返回这一批倒下的市民。 */
  knockDown(x: number, z: number, radius: number, count: number, now: number, downMs = 22_000): NPC[] {
    const pool = this.npcs.filter((npc) => npc.kind === 'citizen'
      && npc.state !== 'down' && npc.state !== 'reacting'
      && distance(npc.x, npc.z, x, z) <= radius);
    const picked: NPC[] = [];
    while (picked.length < count && pool.length) {
      const one = pool.splice(Math.floor(this.random() * pool.length), 1)[0];
      one.state = 'down';
      one.reaction = null;
      one.stateUntil = 0;
      one.downUntil = now + downMs;
      picked.push(one);
    }
    return picked;
  }

  /** 灾难涌出敌人：灾区外圈的道路上一次生成一批，总数有上限保护性能。 */
  surge(x: number, z: number, count: number, cap = 24): NPC[] {
    const alive = this.npcs.filter((npc) => npc.kind === 'enemy' && npc.state !== 'down').length;
    const room = Math.max(0, Math.min(count, cap - alive));
    const spawned: NPC[] = [];
    for (let i = 0; i < room; i++) {
      const npc = this.makeNpc('enemy');
      const angle = this.random() * Math.PI * 2;
      const r = 9 + this.random() * 17;
      const px = clampRoad(x + Math.cos(angle) * r);
      const pz = clampRoad(z + Math.sin(angle) * r);
      // 保证至少一个坐标落在路网上，否则它会卡在原地无法移动。
      if (this.random() < 0.5) { npc.x = clampRoad(Math.round(px / ROAD_STEP) * ROAD_STEP); npc.z = pz; }
      else { npc.z = clampRoad(Math.round(pz / ROAD_STEP) * ROAD_STEP); npc.x = px; }
      npc.state = 'chase';
      this.npcs.push(npc);
      spawned.push(npc);
    }
    return spawned;
  }

  get citizenCount(): number {
    return this.npcs.filter((npc) => npc.kind === 'citizen').length;
  }

  aliveEnemies(): NPC[] {
    return this.npcs.filter((n) => n.kind === 'enemy' && n.state !== 'down');
  }

  /** 全波敌人倒地后只安排一次计时，2.5 秒后生成多一名敌人的下一波。 */
  private updateWave(now: number, events: CombatEvent[]): void {
    if (!this.autoWaves) return;
    const enemies = this.npcs.filter((npc) => npc.kind === 'enemy');
    if (enemies.length === 0 || !enemies.every((npc) => npc.state === 'down')) {
      this.nextWaveAt = null;
      return;
    }

    if (this.nextWaveAt === null) {
      this.nextWaveAt = now + WAVE_DELAY_MS;
      return;
    }
    if (now < this.nextWaveAt) return;

    for (const enemy of enemies) this.attackReadyAt.delete(enemy.id);
    this.npcs = this.npcs.filter((npc) => npc.kind === 'citizen');
    this.wave++;
    this.spawnEnemies(Math.min(10, 5 + this.wave));
    this.nextWaveAt = null;
    events.push({ type: 'wave', kind: 'enemy', wave: this.wave, x: 0, z: 0 });
  }
}
