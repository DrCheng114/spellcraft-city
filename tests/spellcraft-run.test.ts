import { describe, expect, it } from 'vitest';
import { CARDS, Deck, STARTER_DECK, type CardId } from '../src/spellcraft/deck';
import { RUN_STAGES, RoguelikeRun, type RunEvent } from '../src/spellcraft/run';

const FAR_PLAYER = { x: 999, z: 999 };

function setHand(run: RoguelikeRun, cards: CardId[], energy = run.deck.maxEnergy): void {
  run.deck.hand = [...cards];
  run.deck.drawPile = [];
  run.deck.discardPile = [];
  run.deck.energy = energy;
}

function clearBattle(run: RoguelikeRun): RunEvent[] {
  for (const enemy of run.enemies) enemy.hp = 0;
  return run.update(0, 0, FAR_PLAYER);
}

function rewardsForSeed(seed: number): CardId[][] {
  const run = new RoguelikeRun(seed);
  const rewards: CardId[][] = [];
  for (let stage = 0; stage < RUN_STAGES.length - 1; stage++) {
    clearBattle(run);
    expect(run.phase).toBe('reward');
    rewards.push([...run.rewardOptions]);
    expect(run.chooseReward(0)).toBe(true);
  }
  return rewards;
}

function frostCast(perfect: boolean): { damage: number; hitDamage?: number; charge?: number } {
  const run = new RoguelikeRun(37);
  setHand(run, ['frost']);
  const target = run.enemies[0];
  const hpBefore = target.hp;
  const result = run.playCard(0, perfect, { x: target.x, z: target.z }, FAR_PLAYER, 0);
  if (!result.ok) throw new Error(`出牌失败：${result.reason}`);
  const hit = result.events.find((event) => event.type === 'hit' && event.enemyId === target.id);
  const card = result.events.find((event) => event.type === 'card');
  return { damage: hpBefore - target.hp, hitDamage: hit?.damage, charge: card?.charge };
}

describe('spellcraft Deck', () => {
  it('初始牌组有 12 张牌，构造时首次抽取 5 张', () => {
    const deck = new Deck(11);

    expect(deck.master).toEqual(STARTER_DECK);
    expect(deck.master).toHaveLength(12);
    expect(deck.hand).toHaveLength(5);
    expect(deck.drawPile).toHaveLength(7);
    expect(deck.discardPile).toEqual([]);
    expect([...deck.hand, ...deck.drawPile].sort()).toEqual([...STARTER_DECK].sort());
  });

  it('抽牌堆为空时重洗弃牌，补牌后不丢失或复制手牌', () => {
    const deck = new Deck(13, ['frost', 'fire', 'life', 'rockridge']);
    deck.hand = ['rockridge'];
    deck.drawPile = [];
    deck.discardPile = ['frost', 'fire', 'life'];

    const played = deck.play(0);

    expect(played?.id).toBe('rockridge');
    expect(deck.energy).toBe(2);
    expect(deck.hand).toHaveLength(1);
    expect(deck.hand[0]).not.toBe('rockridge');
    expect(deck.drawPile).toHaveLength(2);
    expect(deck.discardPile).toEqual(['rockridge']);

    deck.draw(4);

    expect(deck.hand).toHaveLength(4);
    expect(deck.drawPile).toEqual([]);
    expect(deck.discardPile).toEqual([]);
    expect([...deck.hand].sort()).toEqual([...deck.master].sort());
  });
});

describe('spellcraft RoguelikeRun', () => {
  it('能量不足时拒绝出牌且不改变牌组、能量或战斗状态', () => {
    const run = new RoguelikeRun(17);
    setHand(run, ['thunder'], CARDS.thunder.cost - 1);
    const target = run.enemies[0];
    const hpBefore = run.enemies.map((enemy) => enemy.hp);

    const result = run.playCard(0, false, { x: target.x, z: target.z }, FAR_PLAYER, 0);

    expect(result).toEqual({ ok: false, reason: 'energy' });
    expect(run.deck.hand).toEqual(['thunder']);
    expect(run.deck.energy).toBe(CARDS.thunder.cost - 1);
    expect(run.totalCasts).toBe(0);
    expect(run.enemies.map((enemy) => enemy.hp)).toEqual(hpBefore);
  });

  it('完美结印对同一目标造成普通结印的 1.5 倍伤害', () => {
    const normal = frostCast(false);
    const perfect = frostCast(true);

    expect(normal.damage).toBe(24);
    expect(normal.hitDamage).toBe(24);
    expect(normal.charge).toBe(1);
    expect(perfect.damage).toBe(36);
    expect(perfect.hitDamage).toBe(36);
    expect(perfect.charge).toBe(1.5);
    expect(perfect.damage).toBe(normal.damage * 1.5);
  });

  it('手势对应的元素牌不在手中时返回 not-in-hand', () => {
    const run = new RoguelikeRun(19);
    setHand(run, ['fire']);
    const hpBefore = run.enemies.map((enemy) => enemy.hp);

    const result = run.playElement('frost', { x: 0, z: 0 }, FAR_PLAYER, 0);

    expect(result).toEqual({ ok: false, reason: 'not-in-hand' });
    expect(run.deck.hand).toEqual(['fire']);
    expect(run.totalCasts).toBe(0);
    expect(run.enemies.map((enemy) => enemy.hp)).toEqual(hpBefore);
  });

  it('战斗奖励提供三选一，选择后加入牌组并进入下一节点', () => {
    const run = new RoguelikeRun(23);
    const masterBefore = [...run.deck.master];

    const events = clearBattle(run);

    expect(run.phase).toBe('reward');
    expect(run.rewardOptions).toHaveLength(3);
    expect(new Set(run.rewardOptions).size).toBe(3);
    expect(events.find((event) => event.type === 'reward')?.options).toEqual(run.rewardOptions);

    const chosen = run.rewardOptions[1];
    expect(run.chooseReward(1)).toBe(true);
    expect(run.deck.master).toEqual([...masterBefore, chosen]);
    expect(run.deck.discardPile).toContain(chosen);
    expect(run.stageIndex).toBe(1);
    expect(run.phase).toBe('battle');
    expect(run.rewardOptions).toEqual([]);
    expect(run.enemies).toHaveLength(RUN_STAGES[1].enemies.length);
    expect(run.aliveEnemies()).toHaveLength(RUN_STAGES[1].enemies.length);
  });

  it('玩家生命归零时进入 lost', () => {
    const run = new RoguelikeRun(29);
    const enemy = run.enemies[0];
    run.enemies = [enemy];
    enemy.x = 0;
    enemy.z = 0;
    enemy.nextAttack = 0;
    run.hp = enemy.damage;
    const player = { x: 0, z: 0 };

    run.update(0, 0, player);
    const events = run.update(0, enemy.stateUntil, player);

    expect(run.hp).toBe(0);
    expect(run.phase).toBe('lost');
    expect(events).toContainEqual({ type: 'lost', stageIndex: 0 });
    expect(events.some((event) => event.type === 'player-hit' && event.hp === 0)).toBe(true);
  });

  it('击败最终 Boss 后进入 won 而不是奖励阶段', () => {
    const run = new RoguelikeRun(31);
    for (let stage = 0; stage < RUN_STAGES.length - 1; stage++) {
      clearBattle(run);
      expect(run.chooseReward(0)).toBe(true);
    }

    const boss = run.enemies.find((enemy) => enemy.kind === 'boss')!;
    for (const enemy of run.enemies) enemy.hp = enemy === boss ? 1 : 0;
    setHand(run, ['frost']);
    const result = run.playCard(0, false, { x: boss.x, z: boss.z }, FAR_PLAYER, 0);

    if (!result.ok) throw new Error(`出牌失败：${result.reason}`);
    expect(boss.hp).toBe(0);
    expect(result.events.some((event) => event.type === 'defeat' && event.enemyId === boss.id)).toBe(true);
    expect(result.events).toContainEqual({ type: 'won', stageIndex: RUN_STAGES.length - 1 });
    expect(run.phase).toBe('won');
    expect(run.stageIndex).toBe(RUN_STAGES.length - 1);
    expect(run.rewardOptions).toEqual([]);
  });

  it('相同种子在相同选择路径下生成一致奖励', () => {
    const first = rewardsForSeed(20261212);
    const replay = rewardsForSeed(20261212);

    expect(first).toHaveLength(RUN_STAGES.length - 1);
    expect(replay).toEqual(first);
  });
});
