/**
 * 结印牌组：纯数据与抽牌逻辑，不依赖 DOM / three.js。
 * 六种元素牌对应原有六组结印；修正牌只通过数字键或点击打出。
 */
import type { ElementId } from './rules';

export type ElementCardId = 'frost' | 'fire' | 'life' | 'thunder' | 'whirl' | 'rockridge';
export type CardId = ElementCardId | 'echo' | 'chain' | 'wind-eye' | 'wall' | 'focus' | 'charge' | 'bloom';
export type CardKind = 'spell' | 'skill';

export interface CardDef {
  id: CardId;
  name: string;
  school: string;
  cost: number;
  kind: CardKind;
  element?: ElementId;
  description: string;
  perfect?: string;
  color: string;
  sigil: string;
}

export const CARDS: Record<CardId, CardDef> = {
  frost: { id: 'frost', name: '冰锥', school: '霜之章', cost: 1, kind: 'spell', element: 'frost', description: '造成 24 伤害，并使目标迟缓 3 秒。', perfect: '完美：36 伤害，迟缓更久。', color: '#7fd4ff', sigil: 'frost' },
  fire: { id: 'fire', name: '火球', school: '焰之章', cost: 1, kind: 'spell', element: 'fire', description: '对目标及附近敌人造成 30 伤害。', perfect: '完美：45 伤害，爆炸范围扩大。', color: '#ff8256', sigil: 'fire' },
  life: { id: 'life', name: '回春', school: '生之章', cost: 1, kind: 'spell', element: 'life', description: '恢复 24 点生命，不超过生命上限。', perfect: '完美：恢复 36 点生命。', color: '#7ce2a0', sigil: 'life' },
  thunder: { id: 'thunder', name: '雷矛', school: '雷之章', cost: 2, kind: 'spell', element: 'thunder', description: '造成 30 伤害，并跳跃至另外 2 个目标。', perfect: '完美：45 伤害，连锁不衰减。', color: '#ffe37e', sigil: 'thunder' },
  whirl: { id: 'whirl', name: '风刃', school: '风之章', cost: 1, kind: 'spell', element: 'whirl', description: '范围内造成 18 伤害，并牵引敌人。', perfect: '完美：27 伤害，范围扩大。', color: '#a8ecff', sigil: 'whirl' },
  rockridge: { id: 'rockridge', name: '岩脊', school: '岩之章', cost: 1, kind: 'spell', element: 'rockridge', description: '范围造成 20 伤害，获得 6 点护盾。', perfect: '完美：30 伤害，获得 9 点护盾。', color: '#d2ad7c', sigil: 'rockridge' },
  echo: { id: 'echo', name: '霜之回响', school: '修正 · 稀有', cost: 1, kind: 'skill', description: '接下来 2 张攻击牌额外弹射 1 个目标。', color: '#8dbcf5', sigil: 'echo' },
  chain: { id: 'chain', name: '雷鸣连锁', school: '修正 · 稀有', cost: 1, kind: 'skill', description: '本局所有雷矛额外跳跃 3 个目标。', color: '#e5ca69', sigil: 'chain' },
  'wind-eye': { id: 'wind-eye', name: '风眼', school: '修正 · 稀有', cost: 1, kind: 'skill', description: '接下来 2 张风刃范围与牵引大幅增强。', color: '#87d5dc', sigil: 'wind' },
  wall: { id: 'wall', name: '岩壁', school: '修正 · 普通', cost: 1, kind: 'skill', description: '立即获得 24 点护盾，抵挡接下来的伤害。', color: '#b9a98d', sigil: 'wall' },
  focus: { id: 'focus', name: '凝神', school: '修正 · 普通', cost: 0, kind: 'skill', description: '抽取 2 张牌。凝神不会打断蓄力。', color: '#b8a3e8', sigil: 'focus' },
  charge: { id: 'charge', name: '蓄力', school: '修正 · 稀有', cost: 1, kind: 'skill', description: '下一张元素牌的效果翻倍，可叠加完美结印。', color: '#df9fd8', sigil: 'charge' },
  bloom: { id: 'bloom', name: '生命绽放', school: '修正 · 稀有', cost: 2, kind: 'skill', description: '恢复 12 生命，净化 12 米内所有敌人并造成 16 伤害。', color: '#91d8a5', sigil: 'bloom' },
};

export const STARTER_DECK: CardId[] = [
  'frost', 'fire', 'life', 'thunder', 'whirl', 'rockridge',
  'frost', 'fire', 'life', 'thunder', 'whirl', 'rockridge',
];

export const REWARD_POOL: CardId[] = [
  'echo', 'chain', 'wind-eye', 'wall', 'focus', 'charge', 'bloom',
  'frost', 'fire', 'life', 'thunder', 'whirl', 'rockridge',
];

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Deck {
  readonly master: CardId[];
  drawPile: CardId[];
  hand: CardId[] = [];
  discardPile: CardId[] = [];
  readonly maxEnergy = 3;
  energy = 3;
  charge = 1;
  private random: () => number;

  constructor(seed = 1, cards: CardId[] = STARTER_DECK) {
    this.random = mulberry32(seed);
    this.master = [...cards];
    this.drawPile = this.shuffle([...this.master]);
    this.draw(5);
  }

  private shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  update(dt: number): void {
    if (dt > 0) this.energy = Math.min(this.maxEnergy, this.energy + dt * 0.62);
  }

  draw(count: number): void {
    for (let n = 0; n < count && this.hand.length < 8; n++) {
      if (!this.drawPile.length && this.discardPile.length) {
        this.drawPile = this.shuffle(this.discardPile.splice(0));
      }
      const card = this.drawPile.pop();
      if (!card) break;
      this.hand.push(card);
    }
  }

  canPlay(index: number): boolean {
    const id = this.hand[index];
    return !!id && this.energy + 1e-8 >= CARDS[id].cost;
  }

  /** 先补牌再把打出的牌放入弃牌堆，避免最后一张牌刚打出就立刻抽回。 */
  play(index: number): CardDef | null {
    if (!this.canPlay(index)) return null;
    const id = this.hand.splice(index, 1)[0];
    const def = CARDS[id];
    this.energy = Math.max(0, this.energy - def.cost);
    this.draw(1);
    this.discardPile.push(id);
    return def;
  }

  add(card: CardId): void {
    this.master.push(card);
    this.discardPile.push(card);
  }

  consumeCharge(): number {
    const value = this.charge;
    this.charge = 1;
    return value;
  }
}
