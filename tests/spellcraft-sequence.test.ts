import { describe, expect, it } from 'vitest';
import { ELEMENTS, WORLD } from '../src/spellcraft/rules';
import { World } from '../src/spellcraft/world';
import { SequenceEngine } from '../src/spellcraft/sequence';

const singleHand = ELEMENTS.filter((sp) => sp.steps.length > 0);

function begin(engine: SequenceEngine, pose: string, now = 0) {
  engine.update(pose, now, { [pose]: 0.98 });
  return engine.update(pose, now + 33, { [pose]: 0.98 });
}

describe('spellcraft sequence commitment', () => {
  it('uses six distinct two-step single-hand sequences without pinch', () => {
    expect(singleHand).toHaveLength(6);
    expect(new Set(singleHand.map((sp) => sp.steps[0])).size).toBe(6);
    for (const sp of singleHand) {
      expect(sp.steps).toHaveLength(2);
      expect(sp.steps).not.toContain('pinch');
    }
  });

  it('completes every single-hand sequence with two confirmed frames per step', () => {
    for (const sp of singleHand) {
      const engine = new SequenceEngine();
      let now = 0;
      let event = begin(engine, sp.steps[0], now);
      now += 66;
      for (const pose of sp.steps.slice(1)) {
        engine.update(pose, now, { [pose]: 0.98 });
        event = engine.update(pose, now + 33, { [pose]: 0.98 });
        now += 66;
      }
      expect(event?.type, sp.id).toBe('complete');
      expect(event?.spell?.id).toBe(sp.id);
    }
  });

  it('does not switch spells when another opening pose appears mid-sequence', () => {
    const engine = new SequenceEngine();
    begin(engine, 'point');
    engine.update('fist', 300, { fist: 0.98 });
    expect(engine.spell?.id).toBe('frost');
    expect(engine.state).toBe('tolerance');
    engine.update('open', 316, { open: 0.98 });
    const event = engine.update('open', 349, { open: 0.98 });
    expect(event?.type).toBe('complete');
    expect(event?.spell?.id).toBe('frost');
  });

  it('accepts the expected pose from raw scores while stable pose lags behind', () => {
    const engine = new SequenceEngine();
    begin(engine, 'point');
    const scores = { point: 0.62, open: 0.54 };
    engine.update('point', 80, scores);
    const event = engine.update('point', 113, scores);
    expect(event?.type).toBe('complete');
    expect(event?.spell?.id).toBe('frost');
  });

  it('ignores a different pose during the post-step transition grace', () => {
    const engine = new SequenceEngine();
    begin(engine, 'point');
    engine.update('fist', 100, { fist: 0.98 });
    expect(engine.spell?.id).toBe('frost');
    expect(engine.state).toBe('casting');
  });

  it('requires leaving the final pose before another spell can start', () => {
    const engine = new SequenceEngine();
    begin(engine, 'point');
    engine.update('open', 80, { open: 0.98 });
    expect(engine.update('open', 113, { open: 0.98 })?.type).toBe('complete');
    engine.setBusy(true);
    engine.setBusy(false);
    engine.update('open', 160, { open: 0.98 });
    engine.update('open', 193, { open: 0.98 });
    expect(engine.state).toBe('idle');
    expect(engine.spell).toBeNull();
    engine.update(null, 226);
    begin(engine, 'open', 260);
    expect(engine.spell?.id).toBe('life');
  });

  it('defines pinch-free two-hand spells for clap and two-fist expansion', () => {
    expect(ELEMENTS.find((sp) => sp.id === 'shockwave')?.twoHand).toBe('clap');
    expect(ELEMENTS.find((sp) => sp.id === 'skyward')?.twoHand).toBe('zoom-in');
  });
});

describe('airborne casting', () => {
  it('increases zone radius and duration without changing base casting', () => {
    const normal = new World().castAt('frost', 0, 0, 100).reaction;
    const normalWorld = new World();
    normalWorld.castAt('frost', 0, 0, 100);
    const boostedWorld = new World();
    boostedWorld.castAt('frost', 0, 0, 100, true);
    const base = normalWorld.zones[0];
    const boosted = boostedWorld.zones[0];
    expect(normal).toBeNull();
    expect(boosted.radius).toBeCloseTo(base.radius * WORLD.AIR_CAST_RADIUS_MULT);
    expect(boosted.ttl).toBeCloseTo(base.ttl * WORLD.AIR_CAST_TTL_MULT);
  });
});
