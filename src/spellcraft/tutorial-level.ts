/**
 * 教学关卡：独立于“手势引导浮层”的一小段任务流程。
 * 纯逻辑，由 main 每帧喂入玩家行为（移动距离、施法次数、出现过的手型、击退数），
 * 全部目标达成就通关并解锁存档。
 */

export type TutorialStepId = 'move' | 'cast' | 'hand' | 'destroy';

export interface TutorialStep {
  id: TutorialStepId;
  /** settings.ts 里的多语言键（hint 文本）。 */
  hintKey: string;
  /** 需要达成多少次 / 多少米。 */
  goal: number;
}

export interface TutorialContext {
  /** 玩家离教学起点的水平距离（米）。 */
  moved: number;
  /** 本局施法次数。 */
  casts: number;
  /** 本局出现过的手型（unit）。 */
  poses: readonly string[];
  /** 本局击退的怪物数。 */
  defeats: number;
  /** 是否已成功开启摄像头；没有摄像头时跳过手型步骤。 */
  hasCamera: boolean;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  { id: 'move', hintKey: 'tutorial.hint.move', goal: 8 },
  { id: 'cast', hintKey: 'tutorial.hint.cast', goal: 1 },
  { id: 'hand', hintKey: 'tutorial.hint.hand', goal: 1 },
  { id: 'destroy', hintKey: 'tutorial.hint.destroy', goal: 2 },
];

const HAND_POSES = new Set(['open', 'fist']);

export class TutorialLevel {
  active: boolean;
  index = 0;
  private stepEnteredAt = 0;

  constructor(active = true) {
    this.active = active;
  }

  get current(): TutorialStep | null {
    if (!this.active || this.index >= TUTORIAL_STEPS.length) return null;
    return TUTORIAL_STEPS[this.index];
  }

  get done(): boolean { return !this.active || this.index >= TUTORIAL_STEPS.length; }

  get progress(): { index: number; total: number } {
    return { index: Math.min(this.index, TUTORIAL_STEPS.length), total: TUTORIAL_STEPS.length };
  }

  /** 当前步骤是否已满足条件。 */
  private satisfied(ctx: TutorialContext): boolean {
    const step = this.current;
    if (!step) return true;
    switch (step.id) {
      case 'move': return ctx.moved >= step.goal;
      case 'cast': return ctx.casts >= step.goal;
      case 'hand': return !ctx.hasCamera || ctx.poses.some((p) => HAND_POSES.has(p));
      case 'destroy': return ctx.defeats >= step.goal;
      default: return true;
    }
  }

  /** 推进一帧；返回本帧是否换了步骤、以及是否刚刚全部完成。 */
  update(ctx: TutorialContext, now: number): { stepChanged: boolean; finished: boolean } {
    if (!this.active) return { stepChanged: false, finished: false };
    if (this.index >= TUTORIAL_STEPS.length) return { stepChanged: false, finished: false };
    if (!this.satisfied(ctx)) { this.stepEnteredAt = this.stepEnteredAt || now; return { stepChanged: false, finished: false }; }
    this.index++;
    this.stepEnteredAt = 0;
    const finished = this.index >= TUTORIAL_STEPS.length;
    if (finished) this.active = false;
    return { stepChanged: true, finished };
  }

  /** 跳过教学：不算通关，存档仍然锁着。 */
  abandon(): void { this.active = false; }

  /** 直接判定通关（测试 / 调试用）。 */
  complete(): void { this.index = TUTORIAL_STEPS.length; this.active = false; }
}
