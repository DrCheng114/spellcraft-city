import { describe, expect, it } from 'vitest';
import { analyzeTwoFingers, CEREMONY_GESTURE, HiddenCeremonyGesture, matchesCeremonyGesture, type HiddenHand } from '../src/spellcraft/ceremony';
import { World } from '../src/spellcraft/world';

function hand(
  handedness: 'Left' | 'Right',
  centerY: number,
  direction: 'up' | 'down' | 'neutral',
  options: { gap?: number; ringExtended?: boolean; pinkyExtended?: boolean; thumbExtended?: boolean; half?: number } = {},
): HiddenHand {
  // neutral：手指几乎水平（沿 -x 伸出），指尖高度仍接近手腕，归一化方向值落在阈值内
  const axis = direction === 'up' ? { x: 0, y: -1 } : direction === 'down' ? { x: 0, y: 1 } : { x: -1, y: 0.03 };
  const perp = { x: -axis.y, y: axis.x };
  const gap = options.gap ?? 0.01;
  const length = 0.18;
  const point = (along: number, side: number) => ({
    x: 0.5 + axis.x * along + perp.x * side,
    y: centerY + axis.y * along + perp.y * side,
    z: 0,
  });
  const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: centerY, z: 0 }));
  landmarks[0] = { x: 0.5, y: centerY, z: 0 };
  landmarks[5] = { x: 0.56, y: centerY, z: 0 }; // base = 0.1
  landmarks[4] = point(options.thumbExtended ? length : 0.03, -0.03);
  landmarks[8] = point(length, -gap / 2);
  landmarks[12] = point(length, gap / 2);
  const folded = options.half ?? 0.1;
  landmarks[16] = point(options.ringExtended ? length : folded, -0.02);
  landmarks[20] = point(options.pinkyExtended ? length : folded, 0.02);
  return { handedness, landmarks, features: { center: { x: 0.5, y: centerY } } };
}

function validHands(gap = 0.01) {
  return [hand('Right', 0.2, 'up', { gap }), hand('Left', 0.58, 'down', { gap })];
}

describe('hidden ceremony two-finger geometry', () => {
  it('accepts both tightly joined fingers and a wide V without consulting pose or facing', () => {
    expect(matchesCeremonyGesture(validHands(0.001))).toBe(true);
    expect(matchesCeremonyGesture(validHands(0.3))).toBe(true);
  });

  it('ignores thumb posture and input array order', () => {
    const hands = validHands();
    hands[0] = hand('Right', 0.2, 'up', { thumbExtended: true });
    expect(matchesCeremonyGesture(hands.reverse())).toBe(true);
  });

  it('accepts half-folded ring and pinky so a loosely held hand still triggers', () => {
    const hands = [hand('Right', 0.2, 'up', { half: 0.14 }), hand('Left', 0.58, 'down', { half: 0.14 })];
    const analysis = analyzeTwoFingers(hands[0].landmarks);
    expect(analysis.distances[3]).toBeGreaterThan(1.35);
    expect(analysis.distances[3]).toBeLessThanOrEqual(CEREMONY_GESTURE.CURLED_MAX);
    expect(analysis.passed).toBe(true);
    expect(matchesCeremonyGesture(hands)).toBe(true);
  });

  it('requires exactly index and middle extended with ring and pinky curled', () => {
    expect(matchesCeremonyGesture([hand('Right', 0.2, 'up', { ringExtended: true }), hand('Left', 0.58, 'down')])).toBe(false);
    expect(matchesCeremonyGesture([hand('Right', 0.2, 'up', { pinkyExtended: true }), hand('Left', 0.58, 'down')])).toBe(false);
    const analysis = analyzeTwoFingers(hand('Right', 0.2, 'up', { ringExtended: true }).landmarks);
    expect(analysis.failures.some((failure) => failure.includes('无名指'))).toBe(true);
  });

  it('orders the two hands by vertical position instead of the handedness label', () => {
    // 左右手互换、甚至两只手都被标成同一侧，都仍然能触发
    expect(matchesCeremonyGesture([hand('Left', 0.2, 'up'), hand('Right', 0.58, 'down')])).toBe(true);
    expect(matchesCeremonyGesture([hand('Right', 0.2, 'up'), hand('Right', 0.58, 'down')])).toBe(true);
    expect(matchesCeremonyGesture([hand('Right', 0.3, 'up'), hand('Left', 0.3 + CEREMONY_GESTURE.MIN_VERTICAL_GAP - 0.002, 'down')])).toBe(false);
    expect(matchesCeremonyGesture([hand('Right', 0.2, 'down'), hand('Left', 0.58, 'up')])).toBe(false);
    // 近水平（中性方向）不会否决整对
    expect(matchesCeremonyGesture([hand('Right', 0.2, 'neutral'), hand('Left', 0.58, 'down')])).toBe(true);
  });

  it('requires continuous hold and applies an independent cooldown', () => {
    const detector = new HiddenCeremonyGesture();
    const hands = validHands();
    expect(detector.update(hands, 1000)).toBe(false);
    expect(detector.update(hands, 1000 + CEREMONY_GESTURE.HOLD_MS - 1)).toBe(false);
    expect(detector.update(hands, 1000 + CEREMONY_GESTURE.HOLD_MS)).toBe(true);
    const released = 1000 + CEREMONY_GESTURE.HOLD_MS;
    const cooldownEnd = released + CEREMONY_GESTURE.COOLDOWN_MS;
    expect(detector.update(hands, cooldownEnd - 1)).toBe(false);
    expect(detector.update(hands, cooldownEnd)).toBe(false);
    expect(detector.update(hands, cooldownEnd + CEREMONY_GESTURE.HOLD_MS)).toBe(true);
  });

  it('restarts the hold timer when the geometry breaks', () => {
    const detector = new HiddenCeremonyGesture();
    const hands = validHands();
    detector.update(hands, 0);
    detector.update([hand('Right', 0.2, 'up', { ringExtended: true }), hands[1]], 300);
    detector.update(hands, 400);
    expect(detector.update(hands, 400 + CEREMONY_GESTURE.HOLD_MS - 1)).toBe(false);
    expect(detector.update(hands, 400 + CEREMONY_GESTURE.HOLD_MS)).toBe(true);
  });
});

describe('real session reaction metrics', () => {
  it('reports two-element chains without claiming uncleared zones were removed', () => {
    const world = new World();
    expect(world.castAt('frost', 0, 0, 0)).toMatchObject({ cleared: 0, chain: 0 });
    expect(world.castAt('fire', 0, 0, 100)).toMatchObject({ reaction: 'steam', cleared: 0, chain: 2 });
  });

  it('counts all active zones actually consumed by a three-element reaction', () => {
    const world = new World();
    world.castAt('frost', 0, 0, 0);
    world.castAt('fire', 0, 0, 50);
    expect(world.castAt('life', 0, 0, 100)).toMatchObject({ reaction: 'celestial', cleared: 3, chain: 3 });
  });
});
