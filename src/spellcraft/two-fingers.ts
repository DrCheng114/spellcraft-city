/**
 * 「以下犯上」的 game 层几何判定：恰好食指 / 中指伸直，无名指 / 小指弯曲。
 * 拇指、掌心朝向、双指间距、左右手标签与 kit 的稳定 pose 均不参与判定。
 * 上下手只按 center.y 决定：真实使用时用户可能左右手互换，按 handedness 取手太容易漏判。
 */

export interface TwoFingerLandmark { x: number; y: number }
export type CeremonyHandedness = 'Left' | 'Right';

/** 所有阈值集中在这里；距离先以掌宽归一化，y 轴在 selfie 空间向下。 */
export const CEREMONY_GESTURE = {
  PALM_WIDTH_REF: 0.6,
  /** 掌宽在手掌侧对镜头时会塌缩，用掌长兜底，避免归一化失真。 */
  PALM_LENGTH_REF: 0.85,
  EXTENDED_MIN: 1.4,
  /** 半握是常态（无名指 / 小指不会完全贴掌），上限给到 1.6 仍然能挡住张开的手。 */
  CURLED_MAX: 1.6,
  /** 折叠指必须短于伸出的食指 / 中指，防止张开手掌被误判。 */
  CURLED_MAX_RATIO: 0.9,
  /** 方向值除以手掌尺度后比较；0.12 ≈ 手指接近水平时也算有方向。 */
  DIRECTION_THRESHOLD: 0.12,
  /** 上下手只要错开一点点就算，避免双手几乎并排时漏判。 */
  MIN_VERTICAL_GAP: 0.012,
  HOLD_MS: 400,
  COOLDOWN_MS: 5000,
} as const;

export interface TwoFingerAnalysis {
  base: number;
  distances: [number, number, number, number, number];
  directionValue: number;
  direction: 'up' | 'down' | 'neutral';
  passed: boolean;
  failures: string[];
}

export interface CeremonyGeometryHand {
  handedness?: CeremonyHandedness;
  landmarks: TwoFingerLandmark[];
  features: { center: { x: number; y: number } };
}

function distance(a: TwoFingerLandmark, b: TwoFingerLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 返回完整读数，便于静态照片逐项定位是哪条几何条件未通过。 */
export function analyzeTwoFingers(landmarks: TwoFingerLandmark[]): TwoFingerAnalysis {
  if (landmarks.length < 21) {
    return { base: 0, distances: [0, 0, 0, 0, 0], directionValue: 0, direction: 'neutral', passed: false, failures: ['需要 21 个 landmarks'] };
  }
  // 5→17 是食指根到小指根的实际掌宽；0→5 是掌长，会把伸直比例错误压低。
  // 手掌侧对镜头时掌宽会明显塌缩，取掌宽 / 掌长两个尺度里较大的那个更稳。
  const palmWidth = distance(landmarks[5], landmarks[17]) / CEREMONY_GESTURE.PALM_WIDTH_REF;
  const palmLength = distance(landmarks[0], landmarks[9]) * CEREMONY_GESTURE.PALM_LENGTH_REF;
  const base = Math.max(palmWidth, palmLength);
  const safeBase = Math.max(base, 1e-6);
  const tips = [4, 8, 12, 16, 20];
  const distances = tips.map((index) => distance(landmarks[0], landmarks[index]) / safeBase) as TwoFingerAnalysis['distances'];
  // 方向也按手掌尺度归一化：远一点 / 近一点的手不应该靠像素差决定通过与否。
  const rawDirection = (landmarks[8].y + landmarks[12].y) / 2 - landmarks[0].y;
  const directionValue = rawDirection / safeBase;
  const direction = directionValue < -CEREMONY_GESTURE.DIRECTION_THRESHOLD ? 'up'
    : directionValue > CEREMONY_GESTURE.DIRECTION_THRESHOLD ? 'down' : 'neutral';
  const failures: string[] = [];
  if (distances[1] < CEREMONY_GESTURE.EXTENDED_MIN) failures.push(`食指伸直 ${distances[1].toFixed(3)} < ${CEREMONY_GESTURE.EXTENDED_MIN}`);
  if (distances[2] < CEREMONY_GESTURE.EXTENDED_MIN) failures.push(`中指伸直 ${distances[2].toFixed(3)} < ${CEREMONY_GESTURE.EXTENDED_MIN}`);
  // 折叠指：既要短于绝对上限，也要明显短于伸出的两指（用户的实际手势是半握，不会完全贴掌）。
  const curledLimit = Math.min(CEREMONY_GESTURE.CURLED_MAX, Math.max(distances[1], distances[2]) * CEREMONY_GESTURE.CURLED_MAX_RATIO);
  if (distances[3] > curledLimit) failures.push(`无名指弯曲 ${distances[3].toFixed(3)} > ${curledLimit.toFixed(3)}`);
  if (distances[4] > curledLimit) failures.push(`小指弯曲 ${distances[4].toFixed(3)} > ${curledLimit.toFixed(3)}`);
  return { base, distances, directionValue, direction, passed: failures.length === 0, failures };
}

export function isTwoFingers(landmarks: TwoFingerLandmark[]): boolean {
  return analyzeTwoFingers(landmarks).passed;
}

/** 上方手朝上、下方手朝下；只要不互相违背（近水平算中性）就接受，避免真机上频繁漏判。 */
export function matchesTwoHandCeremony(hands: CeremonyGeometryHand[]): boolean {
  if (hands.length !== 2) return false;
  const [a, b] = hands;
  const gap = Math.abs(b.features.center.y - a.features.center.y);
  if (gap < CEREMONY_GESTURE.MIN_VERTICAL_GAP) return false;
  const upper = a.features.center.y <= b.features.center.y ? a : b;
  const lower = upper === a ? b : a;
  const up = analyzeTwoFingers(upper.landmarks);
  const down = analyzeTwoFingers(lower.landmarks);
  if (!up.passed || !down.passed) return false;
  return up.direction !== 'down' && down.direction !== 'up';
}

/** 整对手势的判定细节，供 HUD / 验证脚本逐条显示。 */
export function explainTwoHandCeremony(hands: CeremonyGeometryHand[]): { matched: boolean; reasons: string[] } {
  if (hands.length !== 2) return { matched: false, reasons: [`画面里 ${hands.length} 只手`] };
  const [a, b] = hands;
  const upper = a.features.center.y <= b.features.center.y ? a : b;
  const lower = upper === a ? b : a;
  const up = analyzeTwoFingers(upper.landmarks), down = analyzeTwoFingers(lower.landmarks);
  const reasons: string[] = [];
  for (const failure of up.failures) reasons.push(`上手：${failure}`);
  for (const failure of down.failures) reasons.push(`下手：${failure}`);
  if (up.direction === 'down') reasons.push('上手朝下');
  if (down.direction === 'up') reasons.push('下手朝上');
  if (Math.abs(b.features.center.y - a.features.center.y) < CEREMONY_GESTURE.MIN_VERTICAL_GAP) reasons.push('两手高度差过小');
  return { matched: matchesTwoHandCeremony(hands), reasons };
}
