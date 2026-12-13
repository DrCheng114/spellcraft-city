import { describe, expect, it } from 'vitest';
import type { Language } from '../src/spellcraft/settings';
import type { StorageLike } from '../src/spellcraft/save';
import {
  ANIMA_EPILOGUE_LINES, CHAPTER_EVENTS, CHAPTER_THRESHOLDS, CHARACTERS, EPILOGUE_EVENT,
  FOCUS_CHARM_DURATION_MS, FOCUS_CHARM_STEP_BONUS_MS, HIDDEN_EASTER_EGG_LINE,
  HIGH_ANIMA_THRESHOLD, PROLOGUE_STEPS, SHOPS, SHOP_ITEMS, STORY_STORAGE_KEYS,
  SpellcraftStory, TUTORIAL_SEEN_KEY, citizenModifiers, eventDialogue, loadStory, localize,
  type Chapter,
} from '../src/spellcraft/story';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    dump: () => Object.fromEntries(map),
  };
}

function finishPrologue(story: SpellcraftStory): void {
  for (const step of PROLOGUE_STEPS) expect(story.completePrologueStep(step.id).code).toBe('ok');
}

function completeThrough(story: SpellcraftStory, chapter: Chapter): void {
  for (const event of CHAPTER_EVENTS.filter((entry) => entry.chapter < chapter)) {
    if (story.quest.completedEvents.includes(event.id)) continue;
    expect(story.completeEvent(event.id, event.requiredSpell!).code, event.id).toBe('ok');
  }
}

const languages: readonly Language[] = ['zh', 'en', 'ja'];

describe('story：三语静态定义', () => {
  it('七步序章、三章事件、角色与商店文本完整', () => {
    expect(PROLOGUE_STEPS.map((step) => step.id)).toEqual(['arrival', 'tiara', 'training', 'purify', 'coin', 'shop', 'gate']);
    expect(CHAPTER_EVENTS.filter((event) => event.chapter === 1)).toHaveLength(3);
    expect(CHAPTER_EVENTS.filter((event) => event.chapter === 2)).toHaveLength(3);
    expect(CHAPTER_EVENTS.filter((event) => event.chapter === 3)).toHaveLength(3);
    expect(SHOPS.map((shop) => shop.id)).toEqual(['east', 'north', 'central']);
    expect(CHARACTERS.map((character) => character.id)).toEqual(['tiara', 'qilian', 'liesel', 'finn', 'dommie']);
    expect(CHARACTERS.find((character) => character.id === 'tiara')?.followDistance).toBe(2);

    for (const definition of [...PROLOGUE_STEPS, ...CHARACTERS, ...SHOPS]) {
      const texts = 'title' in definition ? [definition.title, definition.description]
        : 'role' in definition ? [definition.name, definition.role]
          : [definition.name, definition.description];
      for (const text of texts) for (const language of languages) expect(localize(text, language).length).toBeGreaterThan(0);
    }
    for (const item of SHOP_ITEMS) {
      for (const language of languages) {
        expect(localize(item.name, language).length).toBeGreaterThan(0);
        expect(localize(item.description, language).length).toBeGreaterThan(0);
      }
    }
  });

  it('角色与序章严格采用用户版设定，事件分工保持一致', () => {
    const roles = Object.fromEntries(CHARACTERS.map((character) => [character.id, character.role.zh]));
    expect(roles.tiara).toContain('18岁转生者');
    expect(roles.tiara).toContain('烧失');
    expect(roles.tiara).toContain('约10秒');
    expect(roles.tiara).toContain('空白手札');
    expect(roles.qilian).toContain('20岁的第二转生者');
    expect(roles.qilian).toContain('焰印');
    expect(roles.qilian).toContain('断后');
    expect(roles.liesel).toContain('巡守队长');
    expect(roles.liesel).toContain('岩印');
    expect(roles.liesel).not.toContain('学者');
    expect(roles.finn).toContain('灵脉反噬的学者');
    expect(roles.finn).toContain('生印');
    expect(roles.finn).not.toContain('修理师');
    expect(roles.dommie).toContain('少年见习');
    expect(roles.dommie).toContain('风印');
    expect(roles.dommie).not.toContain('构造体');

    expect(PROLOGUE_STEPS[0].description.zh).toContain('214年');
    expect(PROLOGUE_STEPS[0].description.zh).toContain('塞莱斯特');
    expect(PROLOGUE_STEPS[2].description.zh).toContain('手势是魔法语言，也仍是语言');
    expect(PROLOGUE_STEPS[3].description.zh).toContain('失控源质而非敌人');

    const northExplanation = CHAPTER_EVENTS.find((event) => event.id === 'north-finn-explanation')!.lines.zh.join('');
    const northTruth = CHAPTER_EVENTS.find((event) => event.id === 'north-inverted-seal')!.lines.zh.join('');
    const central = CHAPTER_EVENTS.find((event) => event.id === 'central-simultaneous-blight')!.lines.zh.join('');
    expect(northExplanation).toContain('菲恩：北区不是被冰封，而是灵脉反噬');
    expect(northTruth).toContain('缇娅拉：印痕不是伤口');
    expect(northTruth).toContain('前代守印人');
    expect(northTruth).toContain('逆位之印');
    expect(central).toContain('莉泽尔以岩印封路');
    expect(central).toContain('祁连用焰印开路');
    expect(central).toContain('菲恩以生印定位核心');
    expect(central).toContain('多米用风印在各区传信');
    expect(central).toContain('缇娅拉没有印痕');
    expect(central).toContain('第三印位');
  });

  it('每章修复总量恰好达到阈值，关键台词均为三语 3–5 句', () => {
    for (const chapter of [1, 2, 3] as const) {
      const district = CHAPTER_EVENTS.find((event) => event.chapter === chapter)!.district;
      const total = CHAPTER_EVENTS.filter((event) => event.chapter === chapter).reduce((sum, event) => sum + event.repair, 0);
      expect(total).toBe(CHAPTER_THRESHOLDS[district]);
    }
    for (const event of [...CHAPTER_EVENTS, EPILOGUE_EVENT]) {
      expect(Number.isFinite(event.position.x)).toBe(true);
      expect(Number.isFinite(event.position.z)).toBe(true);
      for (const language of languages) {
        expect(event.lines[language].length).toBeGreaterThanOrEqual(3);
        expect(event.lines[language].length).toBeLessThanOrEqual(5);
        expect(event.lines[language].every((line) => line.length > 0)).toBe(true);
      }
    }
    expect(CHAPTER_EVENTS[0].lines.zh.join('')).toContain('祁连：又一个');
    expect(CHAPTER_EVENTS.find((event) => event.id === 'north-inverted-seal')!.lines.zh.join('')).toContain('前代守印人');
    expect(CHAPTER_EVENTS.find((event) => event.id === 'north-dommie-message')!.lines.zh.join('')).toContain('多米');
  });
});

describe('story：七步顺序序章', () => {
  it('complete 只推进当前步，不能提前完成或跳过后续步骤', () => {
    const story = new SpellcraftStory(memoryStorage());
    expect(story.currentPrologueStep).toBe('arrival');
    expect(story.completePrologueStep('tiara')).toMatchObject({ code: 'out-of-order', ok: false, index: 0 });
    expect(story.skipPrologueStep('shop')).toMatchObject({ code: 'out-of-order', ok: false, index: 0 });
    expect(story.completePrologueStep('arrival')).toMatchObject({ code: 'ok', index: 1, current: 'tiara' });
    expect(story.completePrologueStep('arrival').code).toBe('out-of-order');
    expect(story.skipPrologueStep('tiara')).toMatchObject({ code: 'ok', index: 2, current: 'training' });
    while (story.currentPrologueStep) {
      const current = story.currentPrologueStep;
      expect(story.completePrologueStep(current).code).toBe('ok');
    }
    expect(story.freeExploration).toBe(true);
    expect(story.prologue.skipped).toEqual(['tiara']);
  });

  it('全部完成或全部跳过都会进入自由探索', () => {
    const completed = new SpellcraftStory(memoryStorage());
    finishPrologue(completed);
    expect(completed.freeExploration).toBe(true);
    expect(completed.currentPrologueStep).toBeNull();
    expect(completed.prologue.completed).toHaveLength(7);
    expect(completed.completePrologueStep('gate').code).toBe('already-complete');

    const skipped = new SpellcraftStory(memoryStorage());
    for (const step of PROLOGUE_STEPS) expect(skipped.skipPrologueStep(step.id).code).toBe('ok');
    expect(skipped.freeExploration).toBe(true);
    expect(skipped.prologue.skipped).toHaveLength(7);
    expect(skipped.prologue.completed).toHaveLength(0);
  });

  it('gate 完成或逐步跳过后开放三区移动与商店，但不提升章节或提前开放后续事件', () => {
    for (const mode of ['complete', 'skip'] as const) {
      const storage = memoryStorage();
      const story = new SpellcraftStory(storage);
      for (const step of PROLOGUE_STEPS) {
        const result = mode === 'complete' ? story.completePrologueStep(step.id) : story.skipPrologueStep(step.id);
        expect(result.code).toBe('ok');
      }
      expect(story.freeExploration).toBe(true);
      expect(story.chapter).toBe(1);
      expect(story.quest.unlockedDistricts).toEqual(['east', 'north', 'central']);
      expect(story.availableEvents.every((event) => event.chapter === 1)).toBe(true);
      expect(story.completeEvent('north-finn-explanation', 'frost').code).toBe('chapter-locked');
      story.addCoins(100);
      expect(story.purchase('gift').code).toBe('ok');
      expect(story.purchase('codex-fragment').code).toBe('ok');

      // loadStory 会再次执行 applyThresholds，仍不得回锁或提升章节。
      const loaded = new SpellcraftStory(storage);
      expect(loaded.chapter).toBe(1);
      expect(loaded.quest.unlockedDistricts).toEqual(['east', 'north', 'central']);
    }
  });
});

describe('story：章节、目标与重复事件', () => {
  it('30 / 60 / 100 阈值逐章开放，已开放区域不锁', () => {
    const story = new SpellcraftStory(memoryStorage());
    expect(story.completeEvent('north-finn-explanation', 'frost').code).toBe('chapter-locked');
    expect(story.completeEvent('east-frozen-fountain', 'frost').code).toBe('wrong-spell');
    expect(story.quest.repair.east).toBe(0);

    completeThrough(story, 2);
    expect(story.chapter).toBe(2);
    expect(story.quest.repair.east).toBe(30);
    expect(story.isDistrictUnlocked('north')).toBe(true);

    completeThrough(story, 3);
    expect(story.chapter).toBe(3);
    expect(story.quest.repair.north).toBe(60);
    expect(story.isDistrictUnlocked('central')).toBe(true);

    completeThrough(story, 4);
    expect(story.chapter).toBe(4);
    expect(story.quest.repair.central).toBe(100);
    expect(story.quest.unlockedDistricts).toEqual(['east', 'north', 'central']);

    const duplicate = story.completeEvent('east-frozen-fountain', 'fire');
    expect(duplicate.code).toBe('already-completed');
    expect(story.quest.repair.east).toBe(30);
    expect(story.quest.completedEvents.filter((id) => id === 'east-frozen-fountain')).toHaveLength(1);
    expect(story.quest.unlockedDistricts).toEqual(['east', 'north', 'central']);
  });

  it('availableEvents 只列开放且未完成事件，currentObjective 跟随序章与尾声', () => {
    const story = new SpellcraftStory(memoryStorage());
    expect(story.currentObjective.kind).toBe('prologue');
    expect(story.currentObjective.step?.id).toBe('arrival');
    expect(story.availableEvents.map((event) => event.id)).toEqual(CHAPTER_EVENTS.filter((event) => event.chapter === 1).map((event) => event.id));

    finishPrologue(story);
    expect(story.currentObjective).toMatchObject({ kind: 'event', event: { id: 'east-frozen-fountain' } });
    expect(story.completeEvent('east-frozen-fountain', 'fire').code).toBe('ok');
    expect(story.availableEvents.some((event) => event.id === 'east-frozen-fountain')).toBe(false);
    expect(story.currentObjective.event?.id).toBe('east-burning-bookstore');

    completeThrough(story, 4);
    expect(story.availableEvents).toHaveLength(0);
    expect(story.currentObjective).toMatchObject({ kind: 'epilogue', event: { id: EPILOGUE_EVENT.id } });
  });

  it('修复券投入分区会消耗库存并触发中央尾声阈值', () => {
    const story = new SpellcraftStory(memoryStorage());
    story.addCoins(500);
    completeThrough(story, 3);
    expect(story.completeEvent('central-simultaneous-blight', 'frost').code).toBe('ok');
    expect(story.quest.repair.central).toBe(34);

    expect(story.purchase('repair-voucher-large')).toMatchObject({ code: 'ok', price: 300, quantity: 1 });
    expect(story.purchase('repair-voucher-small')).toMatchObject({ code: 'ok', price: 60, quantity: 1 });
    expect(story.coins).toBe(140);
    expect(story.useRepair('repair-voucher-large', 'central')).toMatchObject({ code: 'ok', repairAdded: 60, repair: 94, chapter: 3 });
    expect(story.useRepair('repair-voucher-small', 'central')).toMatchObject({ code: 'ok', repairAdded: 6, repair: 100, chapter: 4, quantity: 0 });
    expect(story.itemCount('repair-voucher-large')).toBe(0);
    expect(story.useRepair('repair-voucher-large', 'central').code).toBe('missing-item');
  });
});

describe('story：经济与购买', () => {
  it('净化按等级奖励 8–20，共鸣双倍；救助、过载与罚款正确结算', () => {
    const story = new SpellcraftStory(memoryStorage());
    expect(story.purify(1)).toMatchObject({ code: 'ok', coinsDelta: 8, animaDelta: 1 });
    expect(story.purify(4, true)).toMatchObject({ code: 'ok', coinsDelta: 40, animaDelta: 2 });
    expect(story.rescueCitizen()).toMatchObject({ code: 'ok', coinsDelta: 5, animaDelta: 3 });
    expect(story.coins).toBe(53);
    expect(story.anima).toBe(6);
    expect(story.overload()).toMatchObject({ code: 'ok', animaDelta: -5, anima: 1 });
    expect(story.overload()).toMatchObject({ code: 'ok', animaDelta: -5, anima: -4 });
    expect(story.getCitizenModifiers()).toEqual(citizenModifiers(-4));
    expect(story.getCitizenModifiers().avoidPlayer).toBe(true);
    expect(story.patrolFine(100)).toMatchObject({ code: 'partial', charged: 53, coins: 0 });
    expect(story.addCoins(-10)).toMatchObject({ code: 'partial', coinsDelta: 0, coins: 0 });
    expect(story.addCoins(5)).toMatchObject({ code: 'ok', coinsDelta: 5, coins: 5 });
    expect(story.addCoins(-8)).toMatchObject({ code: 'partial', coinsDelta: -5, coins: 0 });
    expect(story.purify(0).code).toBe('invalid-level');
    expect(story.patrolFine(-1).code).toBe('invalid-amount');
    expect(story.coins).toBe(0);
  });

  it('购买扣币入库存，余额不足与商店未开放均不扣款', () => {
    const story = new SpellcraftStory(memoryStorage());
    story.addCoins(100);
    expect(story.purchase('focus-charm')).toMatchObject({ code: 'ok', basePrice: 20, price: 20, coins: 80, quantity: 1 });
    expect(story.itemCount('focus-charm')).toBe(1);
    expect(story.purchase('gift')).toMatchObject({ code: 'shop-locked', coins: 80 });
    expect(story.purchase('not-an-item').code).toBe('unknown-item');

    const poor = new SpellcraftStory(memoryStorage());
    expect(poor.purchase('focus-charm')).toMatchObject({ code: 'insufficient-funds', coins: 0, quantity: 0 });
    expect(poor.itemCount('focus-charm')).toBe(0);
  });

  it('Anima >= 20 打八折，Anima < 0 加价 25%', () => {
    const high = new SpellcraftStory(memoryStorage({
      [STORY_STORAGE_KEYS.coins]: '100', [STORY_STORAGE_KEYS.anima]: String(HIGH_ANIMA_THRESHOLD),
    }));
    expect(high.quotePrice('focus-charm')).toMatchObject({ basePrice: 20, price: 16, modifier: 'anima-discount' });
    expect(high.purchase('focus-charm')).toMatchObject({ code: 'ok', price: 16, coins: 84 });

    const low = new SpellcraftStory(memoryStorage({
      [STORY_STORAGE_KEYS.coins]: '100', [STORY_STORAGE_KEYS.anima]: '-5',
    }));
    expect(low.quotePrice('focus-charm')).toMatchObject({ basePrice: 20, price: 25, modifier: 'anima-surcharge' });
    expect(low.purchase('focus-charm')).toMatchObject({ code: 'ok', price: 25, coins: 75 });
    expect(low.getCitizenModifiers().avoidPlayer).toBe(true);
  });
});

describe('story：凝神符', () => {
  it('只加成目标咒式 60 秒，stepWindowMs +300，到期立即失效', () => {
    const story = new SpellcraftStory(memoryStorage());
    expect(story.activateFocusCharm('fire', 1000).code).toBe('missing-item');
    story.addCoins(20);
    expect(story.purchase('focus-charm').code).toBe('ok');
    expect(story.activateFocusCharm('not-a-spell', 1000).code).toBe('unknown-spell');
    expect(story.activateFocusCharm('fire', 1000)).toMatchObject({ code: 'ok', expiresAt: 1000 + FOCUS_CHARM_DURATION_MS, quantity: 0 });
    expect(story.focusCharmBonus('fire', 2000)).toMatchObject({
      code: 'ok', bonusMs: FOCUS_CHARM_STEP_BONUS_MS, baseStepWindowMs: 1000,
      stepWindowMs: 1300, remainingMs: FOCUS_CHARM_DURATION_MS - 1000,
    });
    expect(story.focusCharmBonus('frost', 2000).code).toBe('wrong-target');
    expect(story.focusCharmBonus('fire', 1000 + FOCUS_CHARM_DURATION_MS)).toMatchObject({
      code: 'focus-charm-expired', ok: false, bonusMs: 0, stepWindowMs: 1000, remainingMs: 0,
    });
  });
});

describe('story：五键持久化、损坏恢复与 reset', () => {
  it('五个独立键均可注入保存并读回，兼容键保持不动', () => {
    const storage = memoryStorage({ [TUTORIAL_SEEN_KEY]: 'seen', 'host.unrelated': 'keep' });
    const story = new SpellcraftStory(storage);
    story.completePrologueStep('arrival');
    story.addCoins(20);
    expect(story.purchase('focus-charm').code).toBe('ok');
    story.activateFocusCharm('fire', 100);
    story.purify(2);
    story.setHiddenEasterEgg();

    const dump = storage.dump();
    for (const key of Object.values(STORY_STORAGE_KEYS)) expect(dump[key]).toBeDefined();
    expect(dump[TUTORIAL_SEEN_KEY]).toBe('seen');
    expect(dump['host.unrelated']).toBe('keep');

    const loaded = new SpellcraftStory(storage);
    expect(loaded.currentPrologueStep).toBe('tiara');
    expect(loaded.coins).toBe(12);
    expect(loaded.anima).toBe(1);
    expect(loaded.hiddenEasterEgg).toBe(true);
    expect(loaded.activeFocusCharm).toEqual({ targetElement: 'fire', startedAt: 100, expiresAt: 100 + FOCUS_CHARM_DURATION_MS });
    expect(loaded.focusCharmBonus('fire', 200).code).toBe('ok');
  });

  it('每个键损坏时仅该部分回退默认，其它有效状态保留', () => {
    const source = memoryStorage();
    const story = new SpellcraftStory(source);
    story.completePrologueStep('arrival');
    story.purify(2);
    story.rescueCitizen();
    story.setHiddenEasterEgg();
    const valid = source.dump();

    for (const key of Object.values(STORY_STORAGE_KEYS)) {
      const storage = memoryStorage(valid);
      storage.setItem(key, '{broken');
      const loaded = loadStory(storage);
      expect(loaded.prologue.index, key).toBe(key === STORY_STORAGE_KEYS.prologue ? 0 : 1);
      expect(loaded.coins, key).toBe(key === STORY_STORAGE_KEYS.coins ? 0 : 17);
      expect(loaded.anima, key).toBe(key === STORY_STORAGE_KEYS.anima ? 0 : 4);
      expect(loaded.quest.hiddenEasterEgg, key).toBe(key === STORY_STORAGE_KEYS.quest ? false : true);
      if (key === STORY_STORAGE_KEYS.quest) {
        expect(loaded.quest.chapter).toBe(1);
        expect(loaded.quest.completedEvents).toEqual([]);
      }
      if (key === STORY_STORAGE_KEYS.shop) expect(loaded.shop).toEqual({ inventory: {}, activeFocusCharm: null });
    }

    const negative = memoryStorage({ [STORY_STORAGE_KEYS.coins]: '-99' });
    expect(loadStory(negative).coins).toBe(0);
  });

  it('reset() 只删除五个新键并恢复内存默认，兼容键与宿主键不清除', () => {
    const storage = memoryStorage({ [TUTORIAL_SEEN_KEY]: 'seen', 'host.unrelated': 'keep' });
    const story = new SpellcraftStory(storage);
    finishPrologue(story);
    story.addCoins(50);
    story.rescueCitizen();
    story.setHiddenEasterEgg();
    expect(story.reset()).toBe(true);

    const dump = storage.dump();
    for (const key of Object.values(STORY_STORAGE_KEYS)) expect(dump[key]).toBeUndefined();
    expect(dump[TUTORIAL_SEEN_KEY]).toBe('seen');
    expect(dump['host.unrelated']).toBe('keep');
    expect(story.currentPrologueStep).toBe('arrival');
    expect(story.freeExploration).toBe(false);
    expect(story.chapter).toBe(1);
    expect(story.coins).toBe(0);
    expect(story.anima).toBe(0);
    expect(story.hiddenEasterEgg).toBe(false);
    expect(new SpellcraftStory(storage).snapshot()).toEqual(story.snapshot());
  });
});

describe('story：尾声隐藏彩蛋与 Anima 分支', () => {
  it('hiddenEasterEgg 追加三语手势台词', () => {
    const story = new SpellcraftStory(memoryStorage());
    completeThrough(story, 4);
    expect(story.epilogueDialogue('zh')).toHaveLength(4);
    story.setHiddenEasterEgg();
    for (const language of languages) {
      const lines = story.epilogueDialogue(language);
      expect(lines).toHaveLength(5);
      expect(lines.at(-1)).toBe(localize(HIDDEN_EASTER_EGG_LINE, language));
    }
    expect(story.epilogueDialogue('zh').at(-1)).toContain('……你也会那个手势');
  });

  it('高 Anima 市民接纳、低 Anima 市民警惕，并可与隐藏附句叠加', () => {
    for (const language of languages) {
      const high = eventDialogue(EPILOGUE_EVENT, language, true, HIGH_ANIMA_THRESHOLD);
      expect(high).toHaveLength(6);
      expect(high.at(-2)).toBe(localize(ANIMA_EPILOGUE_LINES.high, language));
      expect(high.at(-1)).toBe(localize(HIDDEN_EASTER_EGG_LINE, language));

      const low = eventDialogue(EPILOGUE_EVENT, language, false, -1);
      expect(low).toHaveLength(5);
      expect(low.at(-1)).toBe(localize(ANIMA_EPILOGUE_LINES.low, language));
      expect(eventDialogue(EPILOGUE_EVENT, language, false, 0)).toHaveLength(4);
    }

    const highStory = new SpellcraftStory(memoryStorage({ [STORY_STORAGE_KEYS.anima]: '20' }));
    highStory.setHiddenEasterEgg();
    expect(highStory.epilogueDialogue('zh').at(-2)).toContain('打开家门迎接');
    const lowStory = new SpellcraftStory(memoryStorage({ [STORY_STORAGE_KEYS.anima]: '-1' }));
    expect(lowStory.epilogueDialogue('ja').at(-1)).toContain('警戒');
  });
});
