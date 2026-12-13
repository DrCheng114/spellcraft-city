import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/spellcraft/rules';
import { generateCity } from '../src/spellcraft/world';
import { CBD_HALF, DISTRICT_LABELS, PARK_INNER, districtAt, districtDef, districtRects } from '../src/spellcraft/districts';
import { GestureEngine } from '../src/kit/engine';
import { SYNTHETIC_POSES, syntheticHand } from '../src/kit/synthetic';

const city = generateCity(20261212);

describe('districts：城市规划分区', () => {
  it('按现代城市功能划分：CBD、四象限功能区、四角公园、郊区四片', () => {
    expect(districtAt(0, 0)).toBe('cbd');
    expect(districtAt(-72, -72)).toBe('office');
    expect(districtAt(72, -72)).toBe('commerce');
    expect(districtAt(-72, 72)).toBe('oldtown');
    expect(districtAt(72, 72)).toBe('residential');
    expect(districtAt(120, 120)).toBe('park');
    expect(districtAt(WORLD.LAKE_X, WORLD.LAKE_Z)).toBe('lake');
    expect(districtAt(0, -200)).toBe('forest');
    expect(districtAt(200, 0)).toBe('industry');
    expect(districtAt(0, 200)).toBe('farm');
    expect(districtAt(-200, 0)).toBe('outskirt');
  });

  it('分区边界落在环路上（与街格对齐），CBD 与公园互不重叠', () => {
    expect(CBD_HALF % 30).toBe(0);
    expect(PARK_INNER % 30).toBe(0);
    expect(PARK_INNER).toBeGreaterThan(CBD_HALF);
    // 边界内侧是功能区，外侧一格立刻换区
    expect(districtAt(CBD_HALF - 1, 0)).toBe('cbd');
    expect(districtAt(CBD_HALF + 1, -1)).toBe('commerce');
    expect(districtAt(PARK_INNER - 1, PARK_INNER - 1)).not.toBe('park');
    expect(districtAt(PARK_INNER + 1, PARK_INNER + 1)).toBe('park');
  });

  it('每个分区都有名字与地图标签，标签都落在世界内', () => {
    const ids = ['cbd', 'office', 'commerce', 'residential', 'oldtown', 'park', 'lake', 'forest', 'industry', 'farm', 'outskirt'] as const;
    for (const id of ids) {
      expect(districtDef(id).nameKey).toBe('district.' + id);
      expect(districtDef(id).color).toContain('rgba');
    }
    expect(DISTRICT_LABELS.length).toBeGreaterThanOrEqual(ids.length);
    for (const l of DISTRICT_LABELS) {
      expect(Math.abs(l.x)).toBeLessThanOrEqual(WORLD.CITY_HALF);
      expect(Math.abs(l.z)).toBeLessThanOrEqual(WORLD.CITY_HALF);
    }
    expect(districtRects().map((r) => r.id)).toEqual(['forest', 'farm', 'industry', 'outskirt']);
  });

  it('楼体都归属到自己所在的分区，公园不盖楼、湖边留空', () => {
    for (const b of city.buildings) {
      expect(b.district, `building@${b.x.toFixed(1)},${b.z.toFixed(1)}`).toBe(districtAt(b.x, b.z));
    }
    const inPark = city.buildings.filter((b) => !b.crown && districtAt(b.x, b.z) === 'park');
    expect(inPark.length).toBe(0);
    const nearLake = city.buildings.filter((b) => Math.hypot(b.x - WORLD.LAKE_X, b.z - WORLD.LAKE_Z) < WORLD.LAKE_R + 10);
    expect(nearLake.length).toBe(0);
  });

  it('各分区开发强度有明显差异：CBD 最高、商街与旧城最低矮', () => {
    const avg = (id: string) => {
      const list = city.buildings.filter((b) => !b.crown && b.district === id).map((b) => b.h);
      return list.reduce((s, h) => s + h, 0) / Math.max(1, list.length);
    };
    const cbd = avg('cbd');
    const office = avg('office');
    const commerce = avg('commerce');
    const residential = avg('residential');
    const oldtown = avg('oldtown');
    expect(cbd).toBeGreaterThan(office);
    expect(office).toBeGreaterThan(residential);
    expect(residential).toBeGreaterThan(commerce);
    expect(commerce).toBeLessThan(30);
    expect(oldtown).toBeLessThan(30);
    // 每栋 CBD 楼都是高层，不会混进小店铺
    expect(city.buildings.filter((b) => !b.crown && b.district === 'cbd').every((b) => b.h > 90)).toBe(true);
  });

  it('四个角是公园：有树、有草地，没有楼', () => {
    const parkTrees = city.trees.filter((t) => districtAt(t.x, t.z) === 'park');
    expect(parkTrees.length).toBeGreaterThan(30);
    expect(parkTrees.every((t) => Math.abs(t.x) < WORLD.CORE_HALF && Math.abs(t.z) < WORLD.CORE_HALF)).toBe(true);
  });
});

describe('kit：竖屏手机的双手距离', () => {
  const distance = (aspect: number) => {
    const engine = new GestureEngine();
    const hands = [
      syntheticHand(0.3, 0.5, SYNTHETIC_POSES.open, { handedness: 'Left', aspect }),
      syntheticHand(0.7, 0.5, SYNTHETIC_POSES.open, { handedness: 'Right', aspect }),
    ];
    const frame = engine.update(hands, 1000);
    return { d: frame.twoHand.distance, aspect: frame.hands[0]?.aspect };
  };

  it('横屏（16:9）数值与旧版一致，竖屏按宽高比收敛', () => {
    const land = distance(16 / 9);
    const portrait = distance(9 / 16);
    expect(land.aspect).toBeCloseTo(16 / 9, 5);
    expect(land.d).toBeGreaterThan(0.3);
    expect(portrait.d).toBeLessThan(land.d * 0.6);
    expect(portrait.d).toBeGreaterThan(0.05);
  });
});
