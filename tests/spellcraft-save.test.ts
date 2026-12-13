import { describe, expect, it } from 'vitest';
import {
  SAVE_KEY, clearSave, createSave, hasPlayableSave, isTutorialDone, markTutorialDone,
  readSave, writeSave, type StorageLike,
} from '../src/spellcraft/save';
import { TUTORIAL_STEPS, TutorialLevel } from '../src/spellcraft/tutorial-level';

function memoryStorage(): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    dump: () => Object.fromEntries(map),
  };
}

describe('save：存档', () => {
  it('空存储读不到存档', () => {
    const s = memoryStorage();
    expect(readSave(s)).toBeNull();
    expect(hasPlayableSave(s)).toBe(false);
  });

  it('未通关教学时拒绝写入', () => {
    const s = memoryStorage();
    const data = createSave({ tutorialDone: false });
    expect(writeSave(data, s)).toBe(false);
    expect(s.dump()[SAVE_KEY]).toBeUndefined();
  });

  it('通关教学后可以写入并读回', () => {
    const s = memoryStorage();
    const data = markTutorialDone({ player: { x: 12, z: -8, yaw: 1, pitch: 0 } }, s);
    expect(data.tutorialDone).toBe(true);
    const loaded = readSave(s);
    expect(loaded).not.toBeNull();
    expect(loaded!.player.x).toBe(12);
    expect(loaded!.player.z).toBe(-8);
    expect(isTutorialDone(s)).toBe(true);
    expect(hasPlayableSave(s)).toBe(true);
  });

  it('保留首次创建时间，更新 updatedAt', () => {
    const s = memoryStorage();
    const first = createSave({ tutorialDone: true, createdAt: 1000 });
    writeSave(first, s);
    const second = markTutorialDone({ codex: ['frost'] }, s);
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.codex).toEqual(['frost']);
  });

  it('损坏的 JSON / 版本不匹配一律当作没有存档', () => {
    const s = memoryStorage();
    s.setItem(SAVE_KEY, '{not json');
    expect(readSave(s)).toBeNull();
    s.setItem(SAVE_KEY, JSON.stringify({ version: 99, tutorialDone: true }));
    expect(readSave(s)).toBeNull();
  });

  it('clearSave 之后不能继续游戏', () => {
    const s = memoryStorage();
    markTutorialDone({}, s);
    expect(clearSave(s)).toBe(true);
    expect(hasPlayableSave(s)).toBe(false);
  });

  it('缺省字段会补上安全默认值', () => {
    const s = memoryStorage();
    s.setItem(SAVE_KEY, JSON.stringify({ version: 1, tutorialDone: true }));
    const loaded = readSave(s);
    expect(loaded!.world.hour).toBeGreaterThan(0);
    expect(loaded!.combat.wave).toBe(1);
    expect(loaded!.codex).toEqual([]);
  });
});

describe('tutorial：教学关卡流程', () => {
  const base = { moved: 0, casts: 0, poses: [] as string[], defeats: 0, hasCamera: true };

  it('依次完成移动 → 施法 → 手型 → 击退', () => {
    const t = new TutorialLevel();
    expect(t.current?.id).toBe('move');
    expect(t.update(base, 0).stepChanged).toBe(false);
    expect(t.update({ ...base, moved: 9 }, 100).stepChanged).toBe(true);
    expect(t.current?.id).toBe('cast');
    expect(t.update({ ...base, moved: 9, casts: 1 }, 200).stepChanged).toBe(true);
    expect(t.current?.id).toBe('hand');
    expect(t.update({ ...base, moved: 9, casts: 1, poses: ['point'] }, 300).stepChanged).toBe(false);
    expect(t.update({ ...base, moved: 9, casts: 1, poses: ['open'] }, 400).stepChanged).toBe(true);
    expect(t.current?.id).toBe('destroy');
    const result = t.update({ ...base, moved: 9, casts: 1, poses: ['open'], defeats: 2 }, 500);
    expect(result.finished).toBe(true);
    expect(t.done).toBe(true);
  });

  it('没有摄像头时跳过手型步骤', () => {
    const t = new TutorialLevel();
    t.update({ ...base, moved: 10 }, 0);
    t.update({ ...base, moved: 10, casts: 1 }, 100);
    const r = t.update({ ...base, moved: 10, casts: 1, hasCamera: false }, 200);
    expect(r.stepChanged).toBe(true);
    expect(t.current?.id).toBe('destroy');
  });

  it('跳过教学不算通关', () => {
    const t = new TutorialLevel();
    t.abandon();
    expect(t.done).toBe(true);
    expect(t.progress.index).toBe(0);
  });

  it('步骤数量与进度一致', () => {
    const t = new TutorialLevel();
    expect(t.progress.total).toBe(TUTORIAL_STEPS.length);
    expect(t.progress.index).toBe(0);
  });
});
