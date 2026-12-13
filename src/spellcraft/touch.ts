/**
 * spellcraft 移动端输入层（不调用 PointerLock）。
 *
 *   - isTouchDevice()：用 maxTouchPoints / ontouchstart 判断，作为 PC↔移动端 分支的唯一依据。
 *   - TouchControls：左半屏虚拟摇杆（输出 -1..1 移动向量，与 WASD 共用 scene.moveVector）、
 *     右半屏（支架模式为全屏）单指拖动转头（setPointerCapture + 增量 dx/dy）、
 *     底部八个咒式按钮（走与 PC 相同的 doCast）、跳跃按钮、摄像头手势开关（触屏模式默认关）。
 *
 * 触摸事件只用 Pointer Events 一条管线；CSS 给触摸层 touch-action:none 阻止浏览器滚动/缩放。
 */
import { ELEMENTS, type ElementId } from './rules';

export function isTouchDevice(): boolean {
  const mt = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
  const ots = typeof window !== 'undefined' && 'ontouchstart' in window;
  return mt > 0 || !!ots;
}

export type TouchMode = 'stand' | 'touch';

export interface TouchHandlers {
  onMove: (x: number, z: number) => void;   // x: 右为正, z: 前为正；范围 -1..1
  onLook: (dx: number, dy: number) => void; // 像素增量
  onSpell: (id: ElementId) => void;
  onJump: () => void;
  onGestureToggle: (on: boolean) => void;
}

const JOY_RADIUS = 52; // px，摇杆活动半径

export class TouchControls {
  private mode: TouchMode | null = null;
  private layer: HTMLElement;
  private joystick: HTMLElement;
  private knob: HTMLElement;
  private spellBar: HTMLElement;
  private gestureBtn: HTMLElement;
  private jumpBtn: HTMLElement;
  private handlers: TouchHandlers;

  private joyId: number | null = null;
  private joyAnchor = { x: 0, y: 0 };
  private lookId: number | null = null;
  private enabled = true;
  private lookLast = { x: 0, y: 0 };

  constructor(root: HTMLElement, handlers: TouchHandlers) {
    this.handlers = handlers;
    this.layer = root;
    this.joystick = this.q(root, 'joystick');
    this.knob = this.q(root, 'joy-knob');
    this.spellBar = this.q(root, 'spell-bar');
    this.gestureBtn = this.q(root, 'gesture-toggle');
    this.jumpBtn = this.q(root, 'jump-btn');
    this.buildSpellButtons();
  }

  private q(root: HTMLElement, id: string): HTMLElement {
    const el = root.querySelector('#' + id) as HTMLElement | null;
    if (!el) throw new Error('[touch] 缺少 #' + id);
    return el;
  }

  private buildSpellButtons() {
    this.spellBar.innerHTML = '';
    for (const sp of ELEMENTS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'spell-btn';
      b.dataset.id = sp.id;
      b.innerHTML = `<span class="sb-name">${sp.name}</span><span class="sb-key">${sp.hotkey}</span>`;
      b.addEventListener('click', (e) => { e.preventDefault(); this.handlers.onSpell(sp.id); });
      this.spellBar.appendChild(b);
    }
  }

  setEnabled(on: boolean) { this.enabled = on; if (!on) { this.resetJoy(); this.lookId = null; } }

  attach(mode: TouchMode) {
    this.mode = mode;
    this.layer.style.display = 'block';
    const touch = mode === 'touch';
    this.joystick.style.display = touch ? 'block' : 'none';
    this.spellBar.style.display = touch ? 'flex' : 'none';
    this.gestureBtn.style.display = touch ? 'block' : 'none';
    this.jumpBtn.style.display = 'block';
    this.layer.addEventListener('pointerdown', this.onDown);
    this.layer.addEventListener('pointermove', this.onMove);
    this.layer.addEventListener('pointerup', this.onUp);
    this.layer.addEventListener('pointercancel', this.onUp);
    this.gestureBtn.addEventListener('click', this.onGestureClick);
    this.jumpBtn.addEventListener('click', this.onJumpClick);
  }

  detach() {
    this.mode = null;
    this.layer.style.display = 'none';
    this.layer.removeEventListener('pointerdown', this.onDown);
    this.layer.removeEventListener('pointermove', this.onMove);
    this.layer.removeEventListener('pointerup', this.onUp);
    this.layer.removeEventListener('pointercancel', this.onUp);
    this.gestureBtn.removeEventListener('click', this.onGestureClick);
    this.jumpBtn.removeEventListener('click', this.onJumpClick);
    this.resetJoy();
    this.lookId = null;
  }

  setGesture(on: boolean) {
    this.gestureBtn.classList.toggle('on', on);
    this.gestureBtn.textContent = on ? '摄像头结印：开' : '摄像头结印：关';
  }

  private halfWidth() { return this.layer.clientWidth / 2; }

  private onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (!this.mode) return;
    // 咒式按钮 / 手势开关自己处理点击，不触发拖动或摇杆
    const t = e.target as HTMLElement;
    if (t.closest && t.closest('#spell-bar, #gesture-toggle, #jump-btn')) return;
    e.preventDefault();
    const touchMode = this.mode === 'touch';
    const leftSide = e.clientX < this.layer.getBoundingClientRect().left + this.halfWidth();
    if (touchMode && leftSide && this.joyId === null) {
      this.joyId = e.pointerId;
      this.joyAnchor = { x: e.clientX, y: e.clientY };
      this.joystick.style.left = e.clientX + 'px';
      this.joystick.style.top = e.clientY + 'px';
      this.joystick.style.display = 'block';
      this.knob.style.transform = 'translate(-50%, -50%)';
      try { this.layer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
      try { this.layer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (!this.mode) return;
    if (e.pointerId === this.joyId) {
      const dx = e.clientX - this.joyAnchor.x;
      const dy = e.clientY - this.joyAnchor.y;
      const dist = Math.hypot(dx, dy);
      const k = dist > JOY_RADIUS ? JOY_RADIUS / dist : 1;
      const kx = dx * k, ky = dy * k;
      this.knob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
      this.handlers.onMove(kx / JOY_RADIUS, -ky / JOY_RADIUS); // 上 = 前进
    } else if (e.pointerId === this.lookId) {
      const dx = e.clientX - this.lookLast.x;
      const dy = e.clientY - this.lookLast.y;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this.handlers.onLook(dx, dy);
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerId === this.joyId) { this.resetJoy(); }
    else if (e.pointerId === this.lookId) { this.lookId = null; }
  };

  private resetJoy() {
    this.joyId = null;
    this.joystick.style.display = 'none';
    this.knob.style.transform = 'translate(-50%, -50%)';
    this.handlers.onMove(0, 0);
  }

  private onJumpClick = () => { this.handlers.onJump(); };

  private onGestureClick = () => {
    const on = !this.gestureBtn.classList.contains('on');
    this.setGesture(on);
    this.handlers.onGestureToggle(on);
  };
}
