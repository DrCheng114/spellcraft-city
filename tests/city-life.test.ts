import { describe, expect, it } from 'vitest';
import { Emergency, ROAD_STEP, SIGNAL_PERIOD_MS, Traffic, signalFor } from '../src/spellcraft/city-life';

describe('traffic signals and vehicle pace', () => {
  it('never gives both directions a green light at the same time', () => {
    for (let t = 0; t < SIGNAL_PERIOD_MS; t += 100) {
      expect(signalFor('x', t) === 'green' && signalFor('z', t) === 'green').toBe(false);
    }
    expect(new Set(Array.from({ length: 14 }, (_, i) => signalFor('x', i * 1000))).size).toBeGreaterThan(1);
  });

  it('stops civilian cars before the stop line on red and lets them go on green', () => {
    const traffic = new Traffic(1, 0);
    const v = traffic.spawnCivilian();
    v.axis = 'x'; v.dir = 1; v.speed = 8; v.x = 20; v.z = 7.3;
    let red = 0;
    while (signalFor('x', red) === 'green') red += 100;
    for (let i = 0; i < 120; i++) traffic.update(1 / 30, red + i * 33);
    expect(v.x).toBeGreaterThan(20);
    expect(v.x).toBeLessThan(ROAD_STEP - 1);
  });

  it('keeps emergency vehicles out of the civilian traffic update', () => {
    const traffic = new Traffic(1, 0);
    const ambulance = traffic.addEmergencyVehicle('ambulance', 20, 8);
    ambulance.responderId = 7; // Emergency 绑定后即由出警逻辑驱动，交通信号不再约束它
    for (let i = 0; i < 60; i++) traffic.update(1 / 30, i * 33);
    expect(ambulance.x).toBe(20);
    expect(ambulance.z).toBe(8);
  });

  it('keeps civilian speeds well below the old 7~13 m/s range', () => {
    const traffic = new Traffic(99, 14);
    for (const v of traffic.vehicles) {
      expect(v.speed).toBeGreaterThan(4);
      expect(v.speed).toBeLessThanOrEqual(8);
    }
  });

  it('holds a dispatched responder at the depot before it starts driving', () => {
    const traffic = new Traffic(1, 0);
    const emergency = new Emergency(traffic, 2);
    const ctx = { monsters: [], fires: [], downed: [] };
    const r = emergency.dispatch('fire', 0, 0, 1000)!;
    const start = { x: r.x, z: r.z };
    emergency.update(0.5, 1200, ctx);
    expect(r.x).toBe(start.x);
    expect(r.z).toBe(start.z);
    emergency.update(0.5, 5000, ctx);
    expect(Math.hypot(r.x - start.x, r.z - start.z)).toBeGreaterThan(0);
  });
});
