import { describe, expect, it } from 'vitest';
import { Hazards } from '../src/spellcraft/hazards';

describe('hazards：怪物破坏环境', () => {
  it('火焰 / 冰封 / 废墟三种灾害都能生成', () => {
    const h = new Hazards(1);
    h.spawn('fire', 0, 0, 0);
    h.spawn('ice', 10, 10, 0);
    h.spawn('rubble', -10, 5, 0);
    expect(h.list('fire')).toHaveLength(1);
    expect(h.list('ice')).toHaveLength(1);
    expect(h.list('rubble')).toHaveLength(1);
  });

  it('怪物喷火与结冰产生对应灾害', () => {
    const h = new Hazards(2);
    const fire = h.monsterAttack('fire', 5, 5, 0);
    const ice = h.monsterAttack('frost', -5, 5, 0);
    const rock = h.monsterAttack('rockridge', 0, -5, 0);
    expect(fire.kind).toBe('fire');
    expect(ice.kind).toBe('ice');
    expect(rock.kind).toBe('rubble');
    expect(h.totalSpawns).toBe(3);
  });

  it('到达存活时间后自动消失', () => {
    const h = new Hazards(3);
    h.spawn('fire', 0, 0, 0, { ttl: 1000 });
    expect(h.update(500)).toHaveLength(0);
    const events = h.update(1200);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('expire');
    expect(h.hazards).toHaveLength(0);
  });

  it('消防员能扑灭范围内的火与冰，但扑不掉废墟', () => {
    const h = new Hazards(4);
    h.spawn('fire', 0, 0, 0);
    h.spawn('fire', 40, 40, 0);
    h.spawn('ice', 2, 0, 0);
    h.spawn('rubble', 0, 2, 0);
    const out = h.extinguishAt(0, 0, 8);
    expect(out).toHaveLength(2);
    expect(h.list('fire')).toHaveLength(1);
    expect(h.list('ice')).toHaveLength(0);
    expect(h.list('rubble')).toHaveLength(1);
    expect(h.extinguished).toBe(2);
  });

  it('nearest 只在限定距离内返回最近目标', () => {
    const h = new Hazards(5);
    h.spawn('fire', 30, 0, 0);
    expect(h.nearest('fire', 0, 0, 10)).toBeNull();
    expect(h.nearest('fire', 0, 0, 40)?.x).toBe(30);
  });

  it('affects 报告覆盖到某栋楼的灾害种类', () => {
    const h = new Hazards(6);
    h.spawn('ice', 0, 0, 0, { radius: 6 });
    const building = { x: 0, z: 0, w: 10, d: 10 };
    expect(h.affects(building)?.kind).toBe('ice');
    expect(h.affects({ x: 120, z: 120, w: 8, d: 8 })).toBeNull();
  });

  it('火焰强度随时间波动，冰块会融化', () => {
    const h = new Hazards(7);
    const fire = h.spawn('fire', 0, 0, 0);
    const ice = h.spawn('ice', 5, 0, 0, { ttl: 10_000 });
    h.update(5000);
    expect(fire.strength).toBeGreaterThan(0.5);
    expect(ice.strength).toBeLessThan(0.9);
  });
});
