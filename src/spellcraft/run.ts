/**
 * 结印远征：一局五场战斗的 Roguelike 状态机。
 * 只依赖 Deck 与 NPC 类型；坐标、生命、AI 和奖励都可离线重放。
 */
import { CARDS, Deck, REWARD_POOL, mulberry32, type CardId, type ElementCardId } from './deck';
import type { ElementId } from './rules';
import type { NPC, NpcReaction } from './combat';

export type RunPhase = 'battle' | 'reward' | 'won' | 'lost';
export type EnemyKind = 'stalker' | 'hexer' | 'elite' | 'boss';
export type EnemyTier = 'normal' | 'elite' | 'boss';

export interface RunEnemy {
  id: number;
  kind: EnemyKind;
  tier: EnemyTier;
  name: string;
  x: number;
  z: number;
  dir: number;
  hp: number;
  maxHp: number;
  state: 'chase' | 'reacting' | 'down';
  reaction: NpcReaction | null;
  stateUntil: number;
  seed: number;
  speed: number;
  damage: number;
  range: number;
  cooldown: number;
  nextAttack: number;
  slowUntil: number;
}

export interface RunStage {
  name: string;
  subtitle: string;
  x: number;
  z: number;
  hour: number;
  enemies: EnemyKind[];
}

export const RUN_STAGES: RunStage[] = [
  { name: '枕星路口', subtitle: '第一印 · 云枢中央区', x: 0, z: 0, hour: 18.1, enemies: ['stalker', 'stalker', 'stalker'] },
  { name: '霓虹商街', subtitle: '第二印 · 金桂商业区', x: 60, z: 0, hour: 18.8, enemies: ['stalker', 'hexer', 'stalker', 'stalker'] },
  { name: '旧港巷弄', subtitle: '第三印 · 暮潮街区', x: 60, z: -60, hour: 19.5, enemies: ['hexer', 'stalker', 'hexer', 'stalker', 'stalker'] },
  { name: '无声天桥', subtitle: '精英战 · 断界守卫', x: 0, z: -60, hour: 20.4, enemies: ['elite', 'hexer', 'hexer'] },
  { name: '天穹终印', subtitle: 'Boss · 蚀城之主', x: -60, z: 0, hour: 21.6, enemies: ['boss', 'stalker', 'stalker'] },
];

export interface RunEvent {
  type: 'card' | 'hit' | 'defeat' | 'player-hit' | 'basic' | 'heal' | 'shield' | 'battle-clear' | 'reward' | 'won' | 'lost';
  enemyId?: number;
  enemyKind?: EnemyKind;
  card?: CardId;
  element?: ElementId | 'bloom';
  reaction?: NpcReaction;
  perfect?: boolean;
  charge?: number;
  x?: number;
  z?: number;
  targets?: { x: number; z: number }[];
  damage?: number;
  amount?: number;
  hp?: number;
  maxHp?: number;
  shield?: number;
  stageIndex?: number;
  options?: CardId[];
}

export type PlayResult = { ok: true; events: RunEvent[] } | { ok: false; reason: 'phase' | 'missing' | 'energy' | 'not-in-hand' };

const ENEMY_STATS: Record<EnemyKind, { name: string; hp: number; speed: number; damage: number; range: number; cooldown: number; tier: EnemyTier }> = {
  stalker: { name: '蚀影', hp: 48, speed: 2.45, damage: 7, range: 1.9, cooldown: 1250, tier: 'normal' },
  hexer: { name: '咒骸', hp: 38, speed: 1.85, damage: 6, range: 14, cooldown: 2100, tier: 'normal' },
  elite: { name: '断界守卫', hp: 230, speed: 2.05, damage: 12, range: 2.35, cooldown: 1450, tier: 'elite' },
  boss: { name: '蚀城之主 · 无昼', hp: 620, speed: 1.9, damage: 15, range: 3.1, cooldown: 1550, tier: 'boss' },
};

const REACTIONS: Record<ElementCardId | 'bloom', NpcReaction> = {
  frost: 'freeze', fire: 'burn', life: 'bloom', thunder: 'shock', whirl: 'spin', rockridge: 'petrify', bloom: 'bloom',
};
const ROAD_STEP = 30;
const ROAD_HALF_WIDTH = 5;
const ROAD_LIMIT = 120;

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function onRoad(value: number): boolean {
  return Math.abs(value - Math.round(value / ROAD_STEP) * ROAD_STEP) <= ROAD_HALF_WIDTH + 1e-8;
}

function clampRoad(value: number): number {
  return Math.max(-ROAD_LIMIT, Math.min(ROAD_LIMIT, value));
}

export class RoguelikeRun {
  readonly deck: Deck;
  phase: RunPhase = 'battle';
  stageIndex = 0;
  enemies: RunEnemy[] = [];
  hp = 100;
  readonly maxHp = 100;
  shield = 0;
  perfectCasts = 0;
  totalCasts = 0;
  rewardOptions: CardId[] = [];
  echo = 0;
  chainBonus = 0;
  windEye = 0;
  private random: () => number;
  private nextBasicAt = 0;
  private nextEnemyId = 1;

  constructor(readonly seed = 20261212) {
    this.random = mulberry32(seed ^ 0x5f3759df);
    this.deck = new Deck(seed);
    this.startBattle();
  }

  get stage(): RunStage { return RUN_STAGES[this.stageIndex]; }
  get playerSpawn(): { x: number; z: number } { return { x: this.stage.x, z: this.stage.z + 5 }; }

  private startBattle(): void {
    this.phase = 'battle';
    this.enemies = [];
    this.rewardOptions = [];
    this.shield = 0;
    this.deck.energy = this.deck.maxEnergy;
    this.deck.charge = 1;
    this.echo = 0;
    this.windEye = 0;
    this.nextBasicAt = 0;
    this.stage.enemies.forEach((kind, index) => this.spawnEnemy(kind, index));
  }

  private spawnEnemy(kind: EnemyKind, index: number): void {
    const stat = ENEMY_STATS[kind];
    // 第一个敌人固定在玩家面朝的方向，其余分布在同一路口的路网上。
    const offsets = [[0, -11], [-9, 0], [10, 0], [0, 11], [-15, 0], [0, -17]];
    const offset = offsets[index % offsets.length];
    this.enemies.push({
      id: this.nextEnemyId++, kind, tier: stat.tier, name: stat.name,
      x: this.stage.x + offset[0], z: this.stage.z + offset[1], dir: 0,
      hp: stat.hp, maxHp: stat.hp, state: 'chase', reaction: null, stateUntil: 0,
      seed: Math.floor(this.random() * 0x100000000) >>> 0,
      speed: stat.speed, damage: stat.damage, range: stat.range, cooldown: stat.cooldown,
      nextAttack: 0, slowUntil: 0,
    });
  }

  aliveEnemies(): RunEnemy[] { return this.enemies.filter((enemy) => enemy.hp > 0); }

  nearestEnemy(x: number, z: number, maxDistance = Infinity): RunEnemy | null {
    let best: RunEnemy | null = null;
    let bestDistance = maxDistance;
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      const d = distance(x, z, enemy.x, enemy.z);
      if (d <= bestDistance) { best = enemy; bestDistance = d; }
    }
    return best;
  }

  private moveOnRoad(enemy: RunEnemy, desiredX: number, desiredZ: number, speed: number, dt: number): void {
    const canX = onRoad(enemy.z), canZ = onRoad(enemy.x);
    let mx = 0, mz = 0;
    if (canX && (!canZ || Math.abs(desiredX) >= Math.abs(desiredZ))) mx = Math.sign(desiredX);
    else if (canZ) mz = Math.sign(desiredZ);
    else if (canX) mx = Math.sign(desiredX);
    if (!mx && !mz) return;
    enemy.dir = Math.atan2(mx, mz);
    enemy.x = clampRoad(enemy.x + mx * speed * dt);
    enemy.z = clampRoad(enemy.z + mz * speed * dt);
  }

  private damagePlayer(amount: number, enemy: RunEnemy, events: RunEvent[]): void {
    const absorbed = Math.min(this.shield, amount);
    this.shield -= absorbed;
    const dealt = amount - absorbed;
    this.hp = Math.max(0, this.hp - dealt);
    events.push({ type: 'player-hit', enemyId: enemy.id, enemyKind: enemy.kind, x: enemy.x, z: enemy.z, damage: dealt, amount: absorbed, hp: this.hp, shield: this.shield });
    if (this.hp <= 0) {
      this.phase = 'lost';
      events.push({ type: 'lost', stageIndex: this.stageIndex });
    }
  }

  private dealDamage(enemy: RunEnemy, amount: number, element: ElementCardId | 'bloom', now: number, events: RunEvent[]): void {
    if (enemy.hp <= 0) return;
    const damage = Math.max(0, Math.round(amount));
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.reaction = REACTIONS[element];
    enemy.state = enemy.hp <= 0 ? 'down' : 'reacting';
    enemy.stateUntil = now + (enemy.hp <= 0 ? Infinity : 420);
    if (element === 'frost' && enemy.hp > 0) enemy.slowUntil = now + 3000;
    events.push({ type: 'hit', enemyId: enemy.id, enemyKind: enemy.kind, element, reaction: enemy.reaction, x: enemy.x, z: enemy.z, damage, hp: enemy.hp, maxHp: enemy.maxHp });
    if (enemy.hp <= 0) events.push({ type: 'defeat', enemyId: enemy.id, enemyKind: enemy.kind, x: enemy.x, z: enemy.z });
  }

  private heal(amount: number, events: RunEvent[]): void {
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + Math.max(0, Math.round(amount)));
    events.push({ type: 'heal', amount: this.hp - before, hp: this.hp });
  }

  private addShield(amount: number, events: RunEvent[]): void {
    this.shield = Math.min(60, this.shield + Math.round(amount));
    events.push({ type: 'shield', amount: Math.round(amount), shield: this.shield });
  }

  private completeBattle(events: RunEvent[]): void {
    if (this.phase !== 'battle' || this.aliveEnemies().length) return;
    events.push({ type: 'battle-clear', stageIndex: this.stageIndex });
    if (this.stageIndex === RUN_STAGES.length - 1) {
      this.phase = 'won';
      events.push({ type: 'won', stageIndex: this.stageIndex });
      return;
    }
    this.phase = 'reward';
    const pool = [...REWARD_POOL];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    this.rewardOptions = pool.slice(0, 3);
    events.push({ type: 'reward', stageIndex: this.stageIndex, options: [...this.rewardOptions] });
  }

  update(dt: number, now: number, player: { x: number; z: number }): RunEvent[] {
    const events: RunEvent[] = [];
    if (this.phase !== 'battle') return events;
    this.deck.update(dt);

    if (now >= this.nextBasicAt) {
      const target = this.nearestEnemy(player.x, player.z, 36);
      if (target) {
        this.nextBasicAt = now + 850;
        events.push({ type: 'basic', enemyId: target.id, x: target.x, z: target.z, damage: 5 });
        this.dealDamage(target, 5, 'thunder', now, events);
      }
    }

    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      if (enemy.state === 'reacting') {
        if (now < enemy.stateUntil) continue;
        enemy.state = 'chase'; enemy.reaction = null;
      }
      const dx = player.x - enemy.x, dz = player.z - enemy.z;
      const d = Math.hypot(dx, dz);
      const slow = now < enemy.slowUntil ? 0.48 : 1;
      if (enemy.kind === 'hexer') {
        if (d > 13) this.moveOnRoad(enemy, dx, dz, enemy.speed * slow, dt);
        else if (d < 7) this.moveOnRoad(enemy, -dx, -dz, enemy.speed * 0.7 * slow, dt);
      } else if (d > enemy.range * 0.86) {
        this.moveOnRoad(enemy, dx, dz, enemy.speed * slow, dt);
      }
      if (d <= enemy.range && now >= enemy.nextAttack) {
        enemy.nextAttack = now + enemy.cooldown;
        this.damagePlayer(enemy.damage, enemy, events);
        if ((this.phase as RunPhase) === 'lost') break;
      }
    }
    this.completeBattle(events);
    return events;
  }

  playCard(index: number, perfect: boolean, aim: { x: number; z: number }, player: { x: number; z: number }, now: number): PlayResult {
    if (this.phase !== 'battle') return { ok: false, reason: 'phase' };
    const id = this.deck.hand[index];
    if (!id) return { ok: false, reason: 'missing' };
    if (!this.deck.canPlay(index)) return { ok: false, reason: 'energy' };
    const def = this.deck.play(index)!;
    perfect = perfect && !!def.element;
    const events: RunEvent[] = [];
    this.totalCasts++;
    if (perfect) this.perfectCasts++;
    const multiplier = (perfect ? 1.5 : 1) * (def.kind === 'spell' ? this.deck.consumeCharge() : 1);
    const event: RunEvent = { type: 'card', card: id, element: def.element, perfect, charge: multiplier, x: aim.x, z: aim.z, targets: [] };

    if (id === 'focus') this.deck.draw(2);
    else if (id === 'charge') this.deck.charge = 2;
    else if (id === 'wall') this.addShield(24, events);
    else if (id === 'echo') this.echo = 2;
    else if (id === 'chain') this.chainBonus = 3;
    else if (id === 'wind-eye') this.windEye = 2;
    else if (id === 'bloom') {
      this.heal(12, events);
      event.x = player.x; event.z = player.z;
      for (const enemy of this.aliveEnemies()) {
        if (distance(player.x, player.z, enemy.x, enemy.z) <= 12) {
          this.dealDamage(enemy, 16, 'bloom', now, events);
          event.targets!.push({ x: enemy.x, z: enemy.z });
        }
      }
    } else if (id === 'life') {
      this.heal(24 * multiplier, events);
      event.x = player.x; event.z = player.z;
    } else {
      const radius = id === 'fire' ? (perfect ? 5.2 : 3.8) : id === 'whirl' ? (perfect ? 8.5 : 6) + (this.windEye > 0 ? 4 : 0) : id === 'rockridge' ? 4.5 : 0;
      let target = this.nearestEnemy(aim.x, aim.z, 10) ?? this.nearestEnemy(player.x, player.z, 46);
      if (target) {
        event.x = target.x; event.z = target.z;
        const affected = radius > 0
          ? this.aliveEnemies().filter((enemy) => distance(target!.x, target!.z, enemy.x, enemy.z) <= radius)
          : [target];
        const base = id === 'fire' ? 30 : id === 'frost' ? 24 : id === 'thunder' ? 30 : id === 'whirl' ? 18 : 20;
        for (const enemy of affected) {
          this.dealDamage(enemy, base * multiplier, id, now, events);
          if (id === 'frost' && perfect && enemy.hp > 0) enemy.slowUntil = now + 4500;
          event.targets!.push({ x: enemy.x, z: enemy.z });
        }
        if (id === 'whirl') {
          const empowered = this.windEye > 0;
          const pullRadius = empowered ? 15 : radius + 4;
          for (const enemy of this.aliveEnemies()) {
            const d = distance(target.x, target.z, enemy.x, enemy.z);
            if (d <= 0.1 || d > pullRadius) continue;
            const pull = Math.min(d - 0.5, empowered ? 6 : 2.5);
            enemy.x += (target.x - enemy.x) / d * pull;
            enemy.z += (target.z - enemy.z) / d * pull;
          }
          if (this.windEye > 0) this.windEye--;
        }
        if (id === 'thunder') {
          const jumps = 2 + this.chainBonus;
          const used = new Set(affected.map((enemy) => enemy.id));
          let from = target;
          for (let jump = 0; jump < jumps; jump++) {
            const next = this.aliveEnemies().filter((enemy) => !used.has(enemy.id))
              .sort((a, b) => distance(from.x, from.z, a.x, a.z) - distance(from.x, from.z, b.x, b.z))[0];
            if (!next || distance(from.x, from.z, next.x, next.z) > 14) break;
            this.dealDamage(next, 30 * multiplier * (perfect ? 1 : Math.pow(0.82, jump + 1)), 'thunder', now, events);
            event.targets!.push({ x: next.x, z: next.z });
            used.add(next.id); from = next;
          }
        }
        if (this.echo > 0) {
          const extra = this.aliveEnemies().filter((enemy) => !affected.includes(enemy))
            .sort((a, b) => distance(target!.x, target!.z, a.x, a.z) - distance(target!.x, target!.z, b.x, b.z))[0];
          if (extra && distance(target.x, target.z, extra.x, extra.z) <= 15) {
            this.dealDamage(extra, base * multiplier * 0.65, id, now, events);
            event.targets!.push({ x: extra.x, z: extra.z });
          }
          this.echo--;
        }
        if (id === 'rockridge') this.addShield(6 * multiplier, events);
      }
    }
    events.unshift(event);
    this.completeBattle(events);
    return { ok: true, events };
  }

  playElement(element: ElementId, aim: { x: number; z: number }, player: { x: number; z: number }, now: number): PlayResult {
    const index = this.deck.hand.findIndex((id) => CARDS[id].element === element);
    if (index < 0) return { ok: false, reason: 'not-in-hand' };
    return this.playCard(index, true, aim, player, now);
  }

  chooseReward(index: number): boolean {
    if (this.phase !== 'reward') return false;
    const card = this.rewardOptions[index];
    if (!card) return false;
    this.deck.add(card);
    this.hp = Math.min(this.maxHp, this.hp + 10);
    this.stageIndex++;
    this.startBattle();
    return true;
  }

  /** 复用现有怪物渲染；额外 tier 用于精英 / Boss 体型与配色。 */
  npcs(): NPC[] {
    return this.enemies.map((enemy) => ({
      id: 20000 + enemy.id, kind: 'enemy', x: enemy.x, z: enemy.z, dir: enemy.dir,
      state: enemy.hp <= 0 ? 'down' : enemy.state, reaction: enemy.reaction,
      stateUntil: enemy.stateUntil, downUntil: enemy.hp <= 0 ? Infinity : 0,
      seed: enemy.seed, tier: enemy.tier,
    }));
  }
}
