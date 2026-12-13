import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/spellcraft/rules';
import { generateCity, inLake, onIsland, resolveCollision } from '../src/spellcraft/world';
import { CityActivities, isLegalPlace } from '../src/spellcraft/city-activities';

const city = generateCity(20261212);

describe('world：扩大后的地图', () => {
  it('世界比老城更大，但中心城区仍是原来那块', () => {
    expect(WORLD.CITY_HALF).toBeGreaterThan(WORLD.CORE_HALF);
    expect(WORLD.CORE_HALF).toBe(150);
    // 城中心依然有楼（bot 沿 z=0 行走时不会撞墙）
    expect(city.buildings.some((b) => !b.crown && Math.hypot(b.x, b.z) < 60)).toBe(true);
    expect(city.buildings.length).toBeGreaterThan(200);
    expect(city.buildings.filter((b) => b.outskirts && !b.crown).length).toBeGreaterThan(15);
  });

  it('市中心有几栋摩天大楼', () => {
    const talls = city.buildings.filter((b) => !b.crown && b.h >= 150);
    expect(talls.length).toBeGreaterThanOrEqual(4);
  });

  it('湖面没有楼、没有树，湖心岛周围是水', () => {
    for (const b of city.buildings) expect(inLake(b.x, b.z), `building@${b.x},${b.z}`).toBe(false);
    for (const t of city.trees) expect(inLake(t.x, t.z)).toBe(false);
    expect(onIsland(city.lake.x, city.lake.z)).toBe(true);
    expect(inLake(city.lake.x + city.lake.r * 0.6, city.lake.z)).toBe(true);
  });

  it('郊区有树林、野营地与店门口', () => {
    const outskirtsTrees = city.trees.filter((t) => Math.abs(t.x) > WORLD.CORE_HALF || Math.abs(t.z) > WORLD.CORE_HALF);
    expect(outskirtsTrees.length).toBeGreaterThan(60);
    expect(city.campsites.length).toBeGreaterThanOrEqual(4);
    expect(city.shops.length).toBeGreaterThan(0);
  });

  it('玩家走不进湖里，也不会被推出世界边界', () => {
    const p = resolveCollision(city.lake.x, city.lake.z, 0.4, city);
    const d = Math.hypot(p.x - city.lake.x, p.z - city.lake.z);
    expect(d).toBeGreaterThanOrEqual(WORLD.LAKE_R - 0.01);
    const edge = resolveCollision(9999, -9999, 0.4, city);
    expect(Math.abs(edge.x)).toBeLessThanOrEqual(WORLD.CITY_HALF);
    expect(Math.abs(edge.z)).toBeLessThanOrEqual(WORLD.CITY_HALF);
  });
});

describe('city-activities：NPC 的日常', () => {
  const pick = (kind: string) => activities.actors.filter((a) => a.kind === kind);
  const activities = new CityActivities(city, { count: 14, seed: 99 });

  it('每个 NPC 出生时就落在合法地点', () => {
    expect(activities.actors.length).toBe(14);
    for (const a of activities.actors) {
      expect(isLegalPlace(a.kind, a.x, a.z, city), `${a.kind}@${a.x.toFixed(1)},${a.z.toFixed(1)}`).toBe(true);
    }
  });

  it('划船的一定在水面、且不在岛上；钓鱼的一定在岸上', () => {
    for (const a of pick('boat')) {
      expect(inLake(a.x, a.z)).toBe(true);
      expect(onIsland(a.x, a.z)).toBe(false);
    }
    for (const a of pick('fish')) {
      expect(inLake(a.x, a.z)).toBe(false);
      const d = Math.hypot(a.x - city.lake.x, a.z - city.lake.z);
      expect(d).toBeGreaterThanOrEqual(city.lake.r - 1);
      expect(d).toBeLessThanOrEqual(city.lake.r + 12);
    }
  });

  it('露营的都在野营地附近，购物的都在店门口', () => {
    for (const a of pick('camp')) {
      expect(city.campsites.some((c) => Math.hypot(c.x - a.x, c.z - a.z) <= 21)).toBe(true);
    }
    for (const a of pick('shop')) {
      expect(city.shops.some((s) => Math.hypot(s.x - a.x, s.z - a.z) <= 10)).toBe(true);
    }
  });

  it('时间推进后活动会轮换，但位置始终合法', () => {
    const before = activities.actors.map((a) => `${a.kind}`);
    let now = 0;
    for (let i = 0; i < 3600; i++) { now += 100; activities.update(0.1, now); }
    const after = activities.actors.map((a) => a.kind);
    for (const a of activities.actors) {
      // 正在走路的 NPC 检查目标点；站着做事的 NPC 检查脚点，都必须合法
      const x = a.moving ? a.tx : a.x;
      const z = a.moving ? a.tz : a.z;
      expect(isLegalPlace(a.kind, x, z, city), `${a.kind}@${x.toFixed(1)},${z.toFixed(1)}`).toBe(true);
    }
    expect(after.some((k, i) => k !== before[i])).toBe(true);
  });

  it('招牌活动始终有人：划船 / 钓鱼 / 野营 / 购物不会同时断档', () => {
    const acts = new CityActivities(city, { count: 9, seed: 20261214 });
    let now = 0;
    for (let i = 0; i < 900; i++) {
      now += 100; acts.update(0.1, now);
      const c = acts.counts();
      expect(c.camp, `camp@${now}`).toBeGreaterThan(0);
      expect(c.boat, `boat@${now}`).toBeGreaterThan(0);
      expect(c.fish, `fish@${now}`).toBeGreaterThan(0);
      expect(c.shop, `shop@${now}`).toBeGreaterThan(0);
    }
  });

  it('不合理的地点会被直接拒绝', () => {
    expect(isLegalPlace('boat', 0, 0, city)).toBe(false);
    expect(isLegalPlace('camp', 0, 0, city)).toBe(false);
    expect(isLegalPlace('fish', 0, 0, city)).toBe(false);
    expect(isLegalPlace('shop', 0, 0, city)).toBe(false);
    expect(isLegalPlace('stroll', city.lake.x, city.lake.z, city)).toBe(false);
    expect(isLegalPlace('stroll', 0, 30, city)).toBe(true);
  });

  it('没有湖和野营地的地图只会产生散步', () => {
    const bare = { ...city, lake: { x: 0, z: 0, r: 0, islandR: 0 }, campsites: [], shops: [] };
    const acts = new CityActivities(bare, { count: 8, seed: 7 });
    expect(acts.actors.length).toBeGreaterThan(0);
    for (const a of acts.actors) expect(a.kind).toBe('stroll');
  });
});
