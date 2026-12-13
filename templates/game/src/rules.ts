/**
 * The game's rules, with no DOM, no three.js and no camera, so they can be unit-tested and driven by the bot.
 * Everything is in screen space: x 0..1 left to right, y 0..1 top to bottom. Distances are measured in screen
 * heights (x offsets are multiplied by the aspect), so a hit feels the same on a wide or a tall screen.
 *
 * Game ("palm-breaker / 掌心破袭"): floating debris drifts over a dusk city. Aim with the palm, make a fist to
 * charge (the orb grows and shifts cyan → orange), open the hand to fire. A short charge (< CHARGE_LIGHT_S) is a
 * light strike that only breaks small stones; a long charge (>= CHARGE_HEAVY_S) is a heavy strike that can also
 * topple a building body. One round lasts ROUND_S seconds.
 *
 * The charge itself is timed in the presentation layer (scene.ts reads the per-frame pinch), which calls `fire`
 * the moment a charge is released. `tryCatch` is kept for the unit tests and for the starter wiring; in a live
 * game its press-onset call is suppressed (see `live` / `lastPinch`) so a press begins a charge instead of firing.
 */
import { PINCH_OFF, PINCH_ON } from './pinch';

export type Phase = 'title' | 'play' | 'results';
export type Kind = 'mote' | 'gold';
/** mote = small stone, gold = building body (the heavier target). */

export interface Mote { id: number; kind: Kind; x: number; y: number; vx: number; vy: number; r: number; age: number; seed: number }

export interface World {
  phase: Phase;
  /** Seconds into the current round. */
  time: number;
  roundS: number;
  score: number;
  caught: number;
  /** Hits in a row, each within COMBO_S of the last. Drives the chime's pitch. */
  combo: number;
  lastCatchT: number;
  motes: Mote[];
  nextId: number;
  spawnIn: number;
  rand: () => number;
  /** True once the scene has rendered at least one frame (i.e. this is a live browser, not a unit test). */
  live: boolean;
  /** The previous frame's pinch strength, written by the scene. Used to tell a charge-onset press apart. */
  lastPinch: number;
}

/** Round length. Short rounds keep "one more go" cheap. */
export const ROUND_S = 45;
/** How close the palm must be to a target's edge to hit it, in screen heights. Generous on purpose: tracking
 * jitters by about 0.01 to 0.02 and people fire slightly off target. The target's own radius is added on top. */
export const CATCH_R = 0.075;
export const COMBO_S = 1.8;
export const POINTS: Record<Kind, number> = { mote: 1, gold: 5 };
/** Seconds between spawns at the start and at the end of a round (it speeds up a little). */
const SPAWN_EVERY: [number, number] = [0.75, 0.42];
const GOLD_CHANCE = 0.1;

/** A charge shorter than this is a light strike (small stones only). */
export const CHARGE_LIGHT_S = 0.6;
/** A charge at least this long is a heavy strike (can also break a building body). */
export const CHARGE_HEAVY_S = 1.5;

/** Small deterministic PRNG, so `?seed=` reproduces a round exactly in tests and captures. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createWorld(seed = Date.now(), roundS = ROUND_S): World {
  return {
    phase: 'title', time: 0, roundS, score: 0, caught: 0, combo: 0, lastCatchT: -99,
    motes: [], nextId: 1, spawnIn: 0, rand: mulberry32(seed),
    live: false, lastPinch: 0,
  };
}

export function startRound(w: World) {
  w.phase = 'play';
  w.time = 0; w.score = 0; w.caught = 0; w.combo = 0; w.lastCatchT = -99;
  w.motes = []; w.spawnIn = 0;
  // a few targets already in the air, so the first second is not empty
  for (let i = 0; i < 5; i++) spawn(w, 0.35 + w.rand() * 0.5);
}

function spawn(w: World, y = 1.08) {
  const gold = w.rand() < GOLD_CHANCE;
  w.motes.push({
    id: w.nextId++, kind: gold ? 'gold' : 'mote',
    x: 0.08 + w.rand() * 0.84, y,
    vx: (w.rand() - 0.5) * 0.03,
    // building bodies drift slower, so lining up a heavy shot takes intent
    vy: -(gold ? 0.05 : 0.07) - w.rand() * 0.04,
    r: gold ? 0.034 : 0.018 + w.rand() * 0.01,
    age: 0, seed: w.rand() * 1000,
  });
}

/** Advances the world by dt seconds. Targets drift and sway even on the title and results screens (it is pretty). */
export function step(w: World, dt: number) {
  if (w.phase === 'play') {
    w.time += dt;
    if (w.time >= w.roundS) { w.phase = 'results'; w.time = w.roundS; }
  }
  const k = Math.min(1, w.time / w.roundS);
  w.spawnIn -= dt;
  if (w.spawnIn <= 0) {
    spawn(w);
    w.spawnIn = (SPAWN_EVERY[0] + (SPAWN_EVERY[1] - SPAWN_EVERY[0]) * (w.phase === 'play' ? k : 0)) * (0.7 + w.rand() * 0.6);
  }
  for (const m of w.motes) {
    m.age += dt;
    m.x += (m.vx + Math.sin(m.age * 1.3 + m.seed) * 0.025) * dt;
    m.y += m.vy * dt;
  }
  w.motes = w.motes.filter((m) => m.y > -0.08 && m.x > -0.1 && m.x < 1.1);
}

/** A press at (x, y): kept for the unit tests and the starter wiring. In a live game the scene has already marked
 * `lastPinch` with the previous frame's pinch, so a charge-onset press (lastPinch < PINCH_ON) returns null and
 * starts a charge instead of firing. Outside play it always returns null. */
export function tryCatch(w: World, x: number, y: number, aspect: number): Mote | null {
  if (w.phase !== 'play') return null;
  if (w.live && w.lastPinch < PINCH_ON) return null;
  let best: Mote | null = null, bestD = Infinity;
  for (const m of w.motes) {
    const d = Math.hypot((m.x - x) * aspect, m.y - y) - m.r;
    if (d < CATCH_R && d < bestD) { best = m; bestD = d; }
  }
  if (!best) return null;
  w.motes = w.motes.filter((m) => m !== best);
  w.combo = w.time - w.lastCatchT < COMBO_S ? w.combo + 1 : 1;
  w.lastCatchT = w.time;
  w.score += POINTS[best.kind];
  w.caught++;
  return best;
}

/** A fired shot at (x, y) after a `chargeS`-second charge. Destroys every target in reach that the charge is
 * strong enough to break: light/medium charges only break small stones; a heavy charge (>= CHARGE_HEAVY_S) also
 * breaks building bodies. Returns the destroyed targets (newest hit first) so the scene can burst them. */
export function fire(w: World, x: number, y: number, chargeS: number, aspect: number): Mote[] {
  if (w.phase !== 'play') return [];
  const allowBuilding = chargeS >= CHARGE_HEAVY_S;
  const hits: { m: Mote; d: number }[] = [];
  for (const m of w.motes) {
    const d = Math.hypot((m.x - x) * aspect, m.y - y) - m.r;
    if (d < CATCH_R) hits.push({ m, d });
  }
  hits.sort((a, b) => a.d - b.d);
  const destroyed: Mote[] = [];
  for (const { m } of hits) {
    if (m.kind === 'gold' && !allowBuilding) continue;
    destroyed.push(m);
  }
  if (!destroyed.length) return [];
  const gone = new Set(destroyed);
  w.motes = w.motes.filter((m) => !gone.has(m));
  w.combo = w.time - w.lastCatchT < COMBO_S ? w.combo + 1 : 1;
  w.lastCatchT = w.time;
  for (const m of destroyed) { w.score += POINTS[m.kind]; w.caught++; }
  return destroyed;
}

/** 0 = light, 1 = fully charged heavy. Used by the scene to size/colour the orb and by audio for the launch. */
export function chargePower(chargeS: number): number {
  return Math.min(1, chargeS / CHARGE_HEAVY_S);
}

export { PINCH_ON, PINCH_OFF };
