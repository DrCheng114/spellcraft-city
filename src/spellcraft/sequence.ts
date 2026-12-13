/**
 * 结印序列状态机（游戏层实现，不叠加 engine.on 事件）。
 *
 * 每帧由 main.ts 把 frame.hands[0].pose 喂进来：
 *   - idle：起手 pose 连续确认后开始该元素，进入 casting。
 *   - casting：只接受当前咒式的下一步；原始分数可补足稳定 pose 的切换迟滞。
 *   - 其他咒式起手式不会切换序列；换形宽限后才进入 tolerance，改对即恢复。
 *   - 静止未推进则自动重置，不惩罚（手放下/无识别不算丢失）。
 *
 * 纯逻辑、无 DOM / three 依赖，可在 Node 下单测。
 */
import { ELEMENTS, SEQUENCE, type ElementDef } from './rules';

export type SeqState = 'idle' | 'casting' | 'tolerance' | 'busy';

export interface SeqEvent {
  type: 'step' | 'complete' | 'collapse' | 'reset';
  spell: ElementDef | null;
  step?: number;   // 本次完成的步骤下标（0-based）
  total?: number;
}

export class SequenceEngine {
  state: SeqState = 'idle';
  spell: ElementDef | null = null;
  stepIndex = 0;          // 已完成的步数
  private lastStepTime = 0;
  private lastActivityTime = 0;
  private toleranceStart = 0;
  private confirmPose: string | null = null;
  private confirmCount = 0;
  private blockedStartPose: string | null = null;

  private clearConfirmation() { this.confirmPose = null; this.confirmCount = 0; }

  get progress(): number { return this.spell ? this.stepIndex / this.spell.steps.length : 0; }
  get total(): number { return this.spell?.steps.length ?? 0; }
  /** 当前期望的下一个 pose（HUD 提示玩家该结什么印）。 */
  get expectedPose(): string | null {
    return this.spell && this.stepIndex < this.spell.steps.length ? this.spell.steps[this.stepIndex] : null;
  }
  get toleranceRemaining(): number {
    if (this.state !== 'tolerance') return 0;
    return Math.max(0, this.toleranceMs() - (performance.now() - this.toleranceStart));
  }
  /** 当前咒式自己的宽容期（rules 里每个咒式可单独配置）。 */
  toleranceMs(): number { return this.spell?.toleranceMs ?? SEQUENCE.TOLERANCE_MS; }

  /** 演出期间锁住状态机，不接收结印输入；演出结束调 setBusy(false) 回到 idle。 */
  setBusy(b: boolean) {
    if (b) { this.state = 'busy'; this.spell = null; this.stepIndex = 0; this.clearConfirmation(); }
    else if (this.state === 'busy') { this.state = 'idle'; this.clearConfirmation(); }
  }

  /** 回车 / 空格取消当前序列，不判溃散。 */
  cancel() {
    if (this.state === 'busy') return;
    this.state = 'idle'; this.spell = null; this.stepIndex = 0;
    this.clearConfirmation();
  }

  /** 键鼠兜底：直接触发某元素（绕过序列），返回该元素定义。 */
  triggerById(id: string): ElementDef | null {
    const sp = ELEMENTS.find((s) => s.id === id);
    if (!sp) return null;
    this.spell = sp; this.stepIndex = sp.steps.length;
    return sp;
  }

  update(pose: string | null, now: number, scores: Record<string, number> = {}): SeqEvent | null {
    if (this.state === 'busy') return null;

    // 静止重置：既没推进也没活动 → 静默重置，不惩罚
    if (this.state !== 'idle'
        && now - this.lastStepTime > SEQUENCE.IDLE_RESET_MS
        && now - this.lastActivityTime > SEQUENCE.IDLE_RESET_MS) {
      const sp = this.spell;
      this.cancel();
      return { type: 'reset', spell: sp ?? null };
    }
    // 宽容超时 → 溃散
    if (this.state === 'tolerance' && now - this.toleranceStart > this.toleranceMs()) {
      const sp = this.spell;
      this.blockedStartPose = pose;
      this.cancel();
      return { type: 'collapse', spell: sp ?? null };
    }

    if (this.state === 'idle') {
      // 完成/溃散后，保持同一手型不会连锁触发另一术式；手离开画面或换形即重新武装。
      if (this.blockedStartPose !== null) {
        if (pose == null) { this.blockedStartPose = null; this.clearConfirmation(); return null; }
        if (pose === this.blockedStartPose || (scores[this.blockedStartPose] ?? 0) >= SEQUENCE.EXPECTED_SCORE) {
          this.clearConfirmation(); return null;
        }
        this.blockedStartPose = null;
      }
      const sp = pose == null ? undefined : ELEMENTS.find((s) => s.steps[0] === pose);
      if (!sp) { this.clearConfirmation(); return null; }
      if (pose === this.confirmPose) this.confirmCount++;
      else { this.confirmPose = pose; this.confirmCount = 1; }
      if (this.confirmCount < SEQUENCE.START_CONFIRM_FRAMES) return null;
      this.spell = sp; this.stepIndex = 1; this.state = 'casting';
      this.lastStepTime = now; this.lastActivityTime = now;
      this.clearConfirmation();
      return { type: 'step', spell: sp, step: 0, total: sp.steps.length };
    }

    if (!this.spell || this.stepIndex >= this.spell.steps.length) return null;
    const expected = this.spell.steps[this.stepIndex];
    const expectedScore = scores[expected] ?? 0;
    const stableScore = pose ? scores[pose] ?? 0 : 0;
    // 已起手后只认当前咒式的下一步。稳定 pose 尚未切换时，原始分数可补足短暂迟滞；
    // 其他咒式的起手式不会被当成重新开始，只会进入当前序列的换形宽容期。
    const assistedHit = expectedScore >= SEQUENCE.EXPECTED_SCORE
      && expectedScore + SEQUENCE.EXPECTED_SCORE_MARGIN >= stableScore;
    const hit = pose === expected || assistedHit;

    if (hit) {
      if (this.confirmPose === expected) this.confirmCount++;
      else { this.confirmPose = expected; this.confirmCount = 1; }
      if (this.confirmCount < SEQUENCE.POSE_CONFIRM_FRAMES) return null;
      this.lastActivityTime = now;
      if (this.state === 'tolerance') this.state = 'casting'; // 改对了，恢复
      this.stepIndex++;
      this.lastStepTime = now;
      this.clearConfirmation();
      const sp = this.spell;
      if (this.stepIndex >= sp.steps.length) {
        this.blockedStartPose = expected;
        return { type: 'complete', spell: sp, total: sp.steps.length };
      }
      return { type: 'step', spell: sp, step: this.stepIndex - 1, total: sp.steps.length };
    }

    this.clearConfirmation();
    if (pose == null) return null; // 手放下 / 未识别：由静止重置兜底，不立即失败

    // 刚完成一步后的短暂换形不判错；之后仍不对就只保留当前序列并进入宽容期。
    this.lastActivityTime = now;
    if (this.state === 'casting' && now - this.lastStepTime >= SEQUENCE.STEP_GRACE_MS) {
      this.state = 'tolerance'; this.toleranceStart = now;
    }
    return null;
  }
}
