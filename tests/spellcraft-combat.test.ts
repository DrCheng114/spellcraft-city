import { describe, expect, it } from 'vitest';
import {
  Combat,
  type CombatElement,
  type NPC,
  type NpcReaction,
} from '../src/spellcraft/combat';

const FAR_PLAYER = { x: 999, z: 999 };
const ELEMENT_CASES: [CombatElement, NpcReaction][] = [
  ['fire', 'burn'],
  ['frost', 'freeze'],
  ['life', 'bloom'],
  ['shockwave', 'launch'],
  ['clap', 'launch'],
  ['thunder', 'shock'],
  ['whirl', 'spin'],
  ['rockridge', 'petrify'],
  ['rock', 'petrify'],
  ['skyward', 'ascend'],
];

function enemies(combat: Combat): NPC[] {
  return combat.npcs.filter((npc) => npc.kind === 'enemy');
}

function onRoadLine(value: number): boolean {
  return Math.abs(value - Math.round(value / 30) * 30) <= 5 + 1e-8;
}

describe('spellcraft NPC combat reactions', () => {
  it('maps all eight elements to their distinct visible reactions', () => {
    for (const [element, reaction] of ELEMENT_CASES) {
      const combat = new Combat(17);
      const target = enemies(combat)[0];
      const now = 1000;
      const events = combat.castAt(element, target.x, target.z, 0, now);
      const event = events.find((item) => item.npcId === target.id);

      expect(event, element).toMatchObject({
        type: 'reaction', npcId: target.id, kind: 'enemy', element, reaction,
      });
      expect(target.state, element).toBe('reacting');
      expect(target.reaction, element).toBe(reaction);
      expect(target.stateUntil - now).toBeGreaterThanOrEqual(1500);
      expect(target.stateUntil - now).toBeLessThanOrEqual(3000);
    }
  });

  it('moves an enemy through reacting to down and counts one defeat', () => {
    const combat = new Combat(23);
    const target = enemies(combat)[0];
    combat.castAt('frost', target.x, target.z, 0, 0);
    const reactionEnd = target.stateUntil;

    combat.update(0, reactionEnd - 1, FAR_PLAYER);
    expect(target.state).toBe('reacting');
    const events = combat.update(0, reactionEnd, FAR_PLAYER);

    expect(target.state).toBe('down');
    expect(target.reaction).toBe('freeze');
    expect(combat.defeats).toBe(1);
    expect(events.filter((event) => event.type === 'defeat' && event.npcId === target.id)).toHaveLength(1);
    expect(combat.update(0, reactionEnd + 1000, FAR_PLAYER)
      .some((event) => event.type === 'defeat' && event.npcId === target.id)).toBe(false);
    expect(combat.defeats).toBe(1);
  });

  it('lets citizens react, briefly go down, then respawn without adding defeats', () => {
    const combat = new Combat(29);
    const citizen = combat.npcs.find((npc) => npc.kind === 'citizen')!;
    combat.castAt('life', citizen.x, citizen.z, 0, 200);

    expect(citizen.state).toBe('reacting');
    expect(citizen.reaction).toBe('bloom');
    expect(combat.citizenHits).toBe(1);
    combat.update(0, citizen.stateUntil, FAR_PLAYER);
    expect(citizen.state).toBe('down');
    expect(combat.defeats).toBe(0);

    const respawnAt = citizen.downUntil;
    combat.update(0, respawnAt - 1, FAR_PLAYER);
    expect(citizen.state).toBe('down');
    combat.update(0, respawnAt, FAR_PLAYER);
    expect(citizen.state).toBe('wander');
    expect(citizen.reaction).toBeNull();
    expect(citizen.downUntil).toBe(0);
    expect(citizen.stateUntil).toBeGreaterThan(respawnAt);
    expect(onRoadLine(citizen.x) || onRoadLine(citizen.z)).toBe(true);
  });

  it('keeps wandering, fleeing and chasing NPCs on the 30m road grid', () => {
    const combat = new Combat(31);
    expect(combat.npcs.filter((npc) => npc.kind === 'citizen')).toHaveLength(10);
    expect(enemies(combat)).toHaveLength(6);

    for (let frame = 1; frame <= 240; frame++) {
      combat.update(0.1, frame * 100, { x: 0, z: 0 });
    }
    for (const npc of combat.npcs) {
      expect(onRoadLine(npc.x) || onRoadLine(npc.z), `NPC ${npc.id}`).toBe(true);
    }
    expect(combat.npcs.some((npc) => npc.state === 'flee' || npc.state === 'chase')).toBe(true);
  });
});

describe('spellcraft combat attacks and waves', () => {
  it('emits cooldown-limited attack events without player health or damage', () => {
    const combat = new Combat(37);
    const enemy = enemies(combat)[0];
    combat.npcs = [enemy];
    enemy.x = 0;
    enemy.z = 0;

    const player = { x: 0, z: 0 };
    const first = combat.update(0, 10_000, player);
    const attack = first.find((event) => event.type === 'attack');
    expect(attack).toMatchObject({ npcId: enemy.id, kind: 'enemy', x: 0, z: 0 });
    expect(enemy.state).toBe('chase');
    expect(combat.update(0, 10_500, player).some((event) => event.type === 'attack')).toBe(false);
    expect(combat.update(0, 11_199, player).some((event) => event.type === 'attack')).toBe(false);
    expect(combat.update(0, 11_200, player).some((event) => event.type === 'attack')).toBe(true);

    expect(combat).not.toHaveProperty('health');
    expect(combat).not.toHaveProperty('playerHealth');
    expect(combat).not.toHaveProperty('damage');
    expect(attack).not.toHaveProperty('health');
    expect(attack).not.toHaveProperty('damage');
    expect(player).toEqual({ x: 0, z: 0 });
  });

  it('starts a wave 2.5s after all enemies fall, adds one enemy, and caps at ten', () => {
    const combat = new Combat(41);
    let now = 0;

    for (const expectedCount of [7, 8, 9, 10, 10]) {
      combat.castAt('thunder', 0, 0, 1000, now);
      const reactionEnd = Math.max(...enemies(combat).map((npc) => npc.stateUntil));
      combat.update(0, reactionEnd, FAR_PLAYER);
      expect(enemies(combat).every((npc) => npc.state === 'down')).toBe(true);
      expect(combat.update(0, reactionEnd + 2499, FAR_PLAYER)
        .some((event) => event.type === 'wave')).toBe(false);

      now = reactionEnd + 2500;
      const events = combat.update(0, now, FAR_PLAYER);
      const waveEvent = events.find((event) => event.type === 'wave');
      expect(waveEvent).toMatchObject({ type: 'wave', wave: combat.wave });
      expect(enemies(combat)).toHaveLength(expectedCount);
      expect(enemies(combat).every((npc) => npc.state === 'wander')).toBe(true);
    }
    expect(combat.wave).toBe(6);
    expect(combat.defeats).toBe(40);
  });
});

describe('spellcraft disaster behaviour', () => {
  it('knocks a batch of citizens down around the epicentre and keeps them down', () => {
    const combat = new Combat(51);
    const citizens = combat.npcs.filter((npc) => npc.kind === 'citizen');
    const centre = citizens[0];
    const down = combat.knockDown(centre.x, centre.z, 60, 3, 1000, 20_000);
    expect(down.length).toBeGreaterThan(0);
    expect(down.length).toBeLessThanOrEqual(3);
    for (const npc of down) {
      expect(npc.state).toBe('down');
      expect(npc.downUntil).toBe(21_000);
    }
    combat.update(0, 20_000, FAR_PLAYER);
    expect(down.every((npc) => npc.state === 'down')).toBe(true);
  });

  it('makes every citizen flee while a disaster panic is active', () => {
    const combat = new Combat(53);
    const before = combat.npcs.filter((npc) => npc.kind === 'citizen');
    combat.panic(1000, 30_000, { x: 0, z: 0 });
    expect(combat.panicking(5000)).toBe(true);
    combat.update(0.2, 5000, FAR_PLAYER);
    // 远处玩家不再触发躲闪，恐慌期间仍然全部逃跑
    expect(before.every((npc) => npc.state === 'flee')).toBe(true);
    expect(combat.panicking(31_001)).toBe(false);
  });

  it('surges extra enemies onto the road grid and respects the cap', () => {
    const combat = new Combat(55, { citizens: 4, enemies: 2 });
    const spawned = combat.surge(0, 0, 5, 10);
    expect(spawned).toHaveLength(5);
    for (const npc of spawned) {
      expect(npc.kind).toBe('enemy');
      expect(onRoadLine(npc.x) || onRoadLine(npc.z)).toBe(true);
    }
    expect(combat.surge(0, 0, 20, 10)).toHaveLength(3);
    expect(combat.surge(0, 0, 20, 10)).toHaveLength(0);
  });
});

describe('spellcraft combat determinism', () => {
  it('replays identical casts and updates exactly for the same seed', () => {
    const a = new Combat(43);
    const b = new Combat(43);
    const different = new Combat(44);
    expect(a.npcs).toEqual(b.npcs);
    expect(a.npcs).not.toEqual(different.npcs);

    expect(a.castAt('rock', 0, 0, 40, 0)).toEqual(b.castAt('rock', 0, 0, 40, 0));
    for (const now of [100, 500, 1600, 3200, 5000]) {
      expect(a.update(0.1, now, { x: 0, z: 0 }))
        .toEqual(b.update(0.1, now, { x: 0, z: 0 }));
    }
    expect({
      npcs: a.npcs, wave: a.wave, defeats: a.defeats, citizenHits: a.citizenHits,
    }).toEqual({
      npcs: b.npcs, wave: b.wave, defeats: b.defeats, citizenHits: b.citizenHits,
    });
  });
});
