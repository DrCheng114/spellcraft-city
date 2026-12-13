import { describe, expect, it } from 'vitest';
import { CITY_LIMIT, Emergency, ROAD_STEP, Traffic } from '../src/spellcraft/city-life';

const noContext = { monsters: [], fires: [], downed: [] };

describe('traffic：民用车辆', () => {
  it('车辆会移动并保持在路网上', () => {
    const t = new Traffic(1234, 12);
    const before = t.vehicles.map((v) => (v.axis === 'x' ? v.x : v.z));
    t.update(0.2, 0);
    const moved = t.vehicles.filter((v, i) => (v.axis === 'x' ? v.x : v.z) !== before[i]);
    expect(moved.length).toBeGreaterThan(0);
    for (const v of t.vehicles) {
      expect(Math.abs(v.x)).toBeLessThanOrEqual(CITY_LIMIT + 1e-6);
      expect(Math.abs(v.z)).toBeLessThanOrEqual(CITY_LIMIT + 1e-6);
      // 垂直方向必须贴在 30 米路网上
      const lane = v.axis === 'x' ? v.z : v.x;
      expect(Math.abs(lane - Math.round(lane / ROAD_STEP) * ROAD_STEP)).toBeLessThan(5.01);
    }
  });

  it('玩家没有可驾驶的车辆（不存在 driver 字段）', () => {
    const t = new Traffic(99, 8);
    for (const v of t.vehicles) expect('driver' in v).toBe(false);
  });

  it('同一辆车不会在两个方向同时漂移', () => {
    const t = new Traffic(7, 10);
    for (let i = 0; i < 200; i++) t.update(0.05, i * 50);
    for (const v of t.vehicles) {
      expect(['x', 'z']).toContain(v.axis);
      expect([1, -1]).toContain(v.dir);
    }
  });

  it('被术式击毁的车会停在原地，并在超时后换成新车', () => {
    const t = new Traffic(11, 6);
    const target = t.vehicles[0];
    const wrecked = t.wreckAt(target.x, target.z, 3, 1000);
    expect(wrecked).toContain(target);
    expect(target.wrecked).toBe(true);
    const { x, z } = target;
    t.update(0.2, 2000);
    expect(target.x).toBe(x);
    expect(target.z).toBe(z);
    // 清理时刻之后变成一辆正常行驶的车
    t.update(0.2, (target.wreckUntil ?? 0) + 1);
    expect(target.wrecked).toBe(false);
  });
});

describe('emergency：职业 NPC 出警', () => {
  it('每个职业都有可用的车辆与人员', () => {
    const t = new Traffic(5, 4);
    const e = new Emergency(t, 5);
    expect(e.count('police')).toBe(2);
    expect(e.count('fire')).toBe(2);
    expect(e.count('medic')).toBe(2);
    const emergencyVehicles = t.vehicles.filter((v) => v.responderId !== null);
    expect(emergencyVehicles.length).toBe(6);
    expect(emergencyVehicles.map((v) => v.kind).sort()).toEqual(['ambulance', 'ambulance', 'fire', 'fire', 'police', 'police']);
  });

  it('警察抵达后会向怪物开枪', () => {
    const t = new Traffic(5, 4);
    const e = new Emergency(t, 5);
    const r = e.dispatch('police', 0, 60, 0);
    expect(r).not.toBeNull();
    const events = [];
    for (let i = 0; i < 400; i++) {
      events.push(...e.update(0.05, i * 50, { ...noContext, monsters: [{ id: 42, x: 0, z: 60 }] }));
    }
    expect(events.some((ev) => ev.type === 'arrive')).toBe(true);
    const shots = events.filter((ev) => ev.type === 'policeShot');
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0].type === 'policeShot' && shots[0].targetId).toBe(42);
  });

  it('消防员抵达火场后持续灭火，然后归队', () => {
    const t = new Traffic(5, 4);
    const e = new Emergency(t, 5);
    e.dispatch('fire', 0, 30, 0);
    const events = [];
    // 出警车沿路网行驶，比直线飞行更远，给足 35 秒
    for (let i = 0; i < 700; i++) {
      events.push(...e.update(0.05, i * 50, { ...noContext, fires: [{ id: 7, x: 0, z: 30 }] }));
    }
    expect(events.filter((ev) => ev.type === 'extinguish').length).toBeGreaterThan(2);
    expect(events.some((ev) => ev.type === 'leave')).toBe(true);
  });

  it('医护会去救助倒地的市民', () => {
    const t = new Traffic(5, 4);
    const e = new Emergency(t, 5);
    e.dispatch('medic', 20, 0, 0);
    const events = [];
    for (let i = 0; i < 500; i++) {
      events.push(...e.update(0.05, i * 50, { ...noContext, downed: [{ id: 3, x: 20, z: 0 }] }));
    }
    const heals = events.filter((ev) => ev.type === 'heal');
    expect(heals.length).toBeGreaterThan(0);
    expect(heals[0].type === 'heal' && heals[0].targetId).toBe(3);
  });

  it('没有目标时会提前结束动作并返回待命', () => {
    const t = new Traffic(5, 4);
    const e = new Emergency(t, 5);
    e.dispatch('police', 0, 30, 0);
    let idle = false;
    for (let i = 0; i < 800; i++) {
      e.update(0.05, i * 50, noContext);
      if (e.busyCount('police') === 0) { idle = true; break; }
    }
    expect(idle).toBe(true);
  });

  it('同职业两组都在出警时不会再派单', () => {
    const t = new Traffic(5, 4);
    const e = new Emergency(t, 5);
    expect(e.dispatch('police', 0, 30, 0)).not.toBeNull();
    expect(e.dispatch('police', 0, 33, 0)).not.toBeNull();
    expect(e.dispatch('police', 0, 36, 0)).toBeNull();
  });
});
