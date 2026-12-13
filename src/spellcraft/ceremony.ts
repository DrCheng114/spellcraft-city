/**
 * 桌面端隐藏双手彩蛋：game 层双指几何触发 + 纯 Canvas / Web Audio 颁奖演出。
 * 不改 kit 的 pose 定义，也不复用 point / victory；双指并拢和 V 形都接受。
 */
import { type HandResult } from '../kit';
import { Sound } from './audio';
import { CEREMONY_GESTURE, matchesTwoHandCeremony } from './two-fingers';

export { analyzeTwoFingers, explainTwoHandCeremony, isTwoFingers, CEREMONY_GESTURE } from './two-fingers';

export type HiddenHand = Pick<HandResult, 'handedness' | 'landmarks'> & {
  features: Pick<HandResult['features'], 'center'>;
};

export interface SessionStats { casts: number; cleared: number; maxChain: number }

/** 只描述 landmark 几何条件，不包含 MediaPipe 会给出哪个 pose 的假设。 */
export function matchesCeremonyGesture(hands: HiddenHand[]): boolean {
  return matchesTwoHandCeremony(hands);
}

export class HiddenCeremonyGesture {
  private since: number | null = null;
  private cooldownUntil = 0;

  reset() { this.since = null; }

  update(hands: HiddenHand[], now: number): boolean {
    if (now < this.cooldownUntil || !matchesCeremonyGesture(hands)) { this.since = null; return false; }
    if (this.since === null) { this.since = now; return false; }
    if (now - this.since < CEREMONY_GESTURE.HOLD_MS) return false;
    this.since = null;
    this.cooldownUntil = now + CEREMONY_GESTURE.COOLDOWN_MS;
    return true;
  }
}

const FREEZE_MS = 650;
const FINAL_SOUND_MS = 5500;
const END_MS = 8500;
const STAT_ROWS = ['施法次数', '清掉的元素数', '最大连锁'] as const;
const CONFETTI_COLORS = ['#ffd86b', '#76d8ff', '#ef8cff', '#8dffca', '#ffffff'];

interface Confetti { x: number; y: number; speed: number; sway: number; phase: number; size: number; color: string; spin: number }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

export class Ceremony {
  active = false;
  played = false;
  private ctx: CanvasRenderingContext2D;
  private startedAt = 0;
  private stats: SessionStats = { casts: 0, cleared: 0, maxChain: 0 };
  private confetti: Confetti[] = [];
  private baseImage: HTMLImageElement | null = null;
  private baseReady: Promise<boolean> = Promise.resolve(false);
  private openingPlayed = false;
  private finalPlayed = false;
  private finishing = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private sound: Sound,
    private captureFrame: () => string,
    private onDone: () => void,
    private options: { mobile?: boolean } = {},
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('颁奖 Canvas 2D 不可用');
    this.ctx = ctx;
    window.addEventListener('resize', () => { if (this.active) this.resize(); });
  }

  start(stats: SessionStats): boolean {
    if (this.active || this.played) return false;
    this.played = true; this.active = true; this.finishing = false;
    this.stats = { ...stats };
    this.openingPlayed = false; this.finalPlayed = false;
    this.sound.setMuted(true, true); // 冻结一拍期间彻底静音，包括已在播放的游戏音效
    const frozenFrame = this.captureFrame();
    this.baseImage = new Image();
    this.baseReady = new Promise<boolean>((resolve) => {
      this.baseImage!.onload = () => resolve(true);
      this.baseImage!.onerror = () => resolve(false);
    });
    this.baseImage.src = frozenFrame;
    this.canvas.style.display = 'block';
    this.resize();
    this.startedAt = performance.now();
    this.draw(0);
    requestAnimationFrame(this.tick);
    return true;
  }

  private resize() {
    const dpr = Math.min(devicePixelRatio || 1, this.options.mobile ? 1.25 : 2);
    this.canvas.width = Math.max(2, Math.round(innerWidth * dpr));
    this.canvas.height = Math.max(2, Math.round(innerHeight * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.makeConfetti();
  }

  private makeConfetti() {
    const w = innerWidth, h = innerHeight;
    this.confetti = Array.from({ length: this.options.mobile ? 45 : 90 }, (_, i) => ({
      x: Math.random() * w,
      y: -Math.random() * h * 0.9 - 20,
      speed: 28 + Math.random() * 42,
      sway: 12 + Math.random() * 28,
      phase: Math.random() * Math.PI * 2,
      size: 4 + Math.random() * 6,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      spin: (Math.random() - 0.5) * 5,
    }));
  }

  private tick = (now: number) => {
    if (!this.active || this.finishing) return;
    const elapsed = now - this.startedAt;
    if (elapsed >= FREEZE_MS && !this.openingPlayed) {
      this.openingPlayed = true;
      this.sound.setMuted(false);
      this.sound.ceremony('opening');
    }
    if (elapsed >= FINAL_SOUND_MS && !this.finalPlayed) {
      this.finalPlayed = true;
      this.sound.ceremony('final');
    }
    if (elapsed >= END_MS) { void this.finish(); return; }
    this.draw(elapsed);
    requestAnimationFrame(this.tick);
  };

  private draw(elapsed: number) {
    const ctx = this.ctx, w = innerWidth, h = innerHeight;
    ctx.clearRect(0, 0, w, h);
    if (elapsed < FREEZE_MS) return; // 一拍：只冻结原始游戏帧，不叠加任何演出元素
    const reveal = ease((elapsed - FREEZE_MS) / 1500);
    ctx.fillStyle = `rgba(2,4,12,${0.38 * reveal})`;
    ctx.fillRect(0, 0, w, h);
    this.drawSpotlights(reveal);
    this.drawConfetti((elapsed - FREEZE_MS) / 1000, reveal);
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(255,232,166,${reveal})`;
    ctx.font = '600 25px system-ui, sans-serif';
    ctx.shadowColor = '#ffd86b'; ctx.shadowBlur = 16;
    ctx.fillText('颁 奖 典 礼', w / 2, Math.max(48, h * 0.09));
    ctx.shadowBlur = 0;

    const trophyReveal = ease((elapsed - 1500) / 850);
    if (trophyReveal > 0) {
      const scale = Math.max(0.6, Math.min(1.05, Math.min(w / 1020, h / 820))) * (0.9 + 0.1 * trophyReveal);
      this.drawTrophy(w / 2, h * 0.42, scale, trophyReveal, (elapsed - 1500) / 1000);
    }
    this.drawStats(elapsed);
  }

  private drawSpotlights(p: number) {
    const ctx = this.ctx, w = innerWidth, h = innerHeight;
    const tx = w / 2, ty = h * 0.65;
    const sources = [[-30, h * 0.12], [w + 30, h * 0.12], [w * 0.2, -30], [w * 0.8, h + 30]];
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < sources.length; i++) {
      const [sx, sy] = sources[i];
      const radius = 130 - 82 * p;
      const g = ctx.createLinearGradient(sx, sy, tx, ty);
      g.addColorStop(0, `rgba(${i % 2 ? '115,190,255' : '255,222,145'},0)`);
      g.addColorStop(1, `rgba(${i % 2 ? '115,190,255' : '255,222,145'},${0.22 * p})`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx - radius, ty); ctx.lineTo(tx + radius, ty); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = `rgba(255,224,145,${0.65 * p})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(tx, ty, 105 - 45 * p, 28 - 10 * p, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  private drawConfetti(seconds: number, alpha: number) {
    const ctx = this.ctx, h = innerHeight;
    ctx.save();
    for (const c of this.confetti) {
      const y = c.y + seconds * c.speed;
      if (y > h + 20) continue;
      const x = c.x + Math.sin(seconds * 1.4 + c.phase) * c.sway;
      ctx.save(); ctx.translate(x, y); ctx.rotate(seconds * c.spin + c.phase);
      ctx.globalAlpha = alpha * 0.9; ctx.fillStyle = c.color;
      ctx.fillRect(-c.size / 2, -c.size, c.size, c.size * 2.1);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * 冠军奖杯：金属渐变杯身 + 双侧杯耳 + 星徽 + 大理石底座与铭牌，
   * 并叠加高光扫过与闪烁星芒。全部程序化绘制，不依赖任何图片素材。
   */
  private drawTrophy(x: number, y: number, s: number, alpha: number, t: number) {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // 背后光晕，让奖杯从夜色里浮起来
    const glow = ctx.createRadialGradient(0, -46, 12, 0, -46, 215);
    glow.addColorStop(0, 'rgba(255,216,120,0.30)');
    glow.addColorStop(0.45, 'rgba(255,186,72,0.10)');
    glow.addColorStop(1, 'rgba(255,186,72,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, -46, 215, 0, Math.PI * 2); ctx.fill();

    const metal = (x0: number, x1: number) => {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, '#7d4f10');
      g.addColorStop(0.14, '#f6c85c');
      g.addColorStop(0.34, '#fff8dd');
      g.addColorStop(0.52, '#f0bb46');
      g.addColorStop(0.72, '#a96c15');
      g.addColorStop(0.88, '#ffe6a4');
      return g;
    };

    // 杯耳先画，接缝被杯身盖住
    for (const dir of [-1, 1]) {
      const handle = new Path2D();
      handle.moveTo(dir * 64, -106);
      handle.bezierCurveTo(dir * 152, -142, dir * 154, -16, dir * 52, -14);
      handle.bezierCurveTo(dir * 104, -32, dir * 118, -110, dir * 64, -106);
      handle.closePath();
      ctx.save();
      ctx.shadowColor = 'rgba(255,196,86,0.55)'; ctx.shadowBlur = 18;
      ctx.fillStyle = metal(dir * 150, dir * 50);
      ctx.fill(handle);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,246,214,0.7)'; ctx.lineWidth = 2; ctx.stroke(handle);
    }

    // 杯身
    const bowl = new Path2D();
    bowl.moveTo(-78, -118);
    bowl.bezierCurveTo(-76, -46, -46, 8, 0, 18);
    bowl.bezierCurveTo(46, 8, 76, -46, 78, -118);
    bowl.closePath();
    ctx.save();
    ctx.shadowColor = 'rgba(255,198,90,0.7)'; ctx.shadowBlur = 26;
    ctx.fillStyle = metal(-80, 80);
    ctx.fill(bowl);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,250,224,0.85)'; ctx.lineWidth = 2.4; ctx.stroke(bowl);

    // 高光从杯身上缓慢扫过
    ctx.save();
    ctx.clip(bowl);
    const sweep = -0.4 + ((t * 0.42) % 1.5);
    const sx = -140 + sweep * 290;
    const shine = ctx.createLinearGradient(sx - 46, -120, sx + 46, 20);
    shine.addColorStop(0, 'rgba(255,255,255,0)');
    shine.addColorStop(0.5, 'rgba(255,255,255,0.42)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine;
    ctx.fillRect(-90, -130, 180, 160);
    ctx.restore();

    // 杯口：外圈金边 + 内壁暗面
    const rimGrad = ctx.createLinearGradient(-78, -136, 78, -100);
    rimGrad.addColorStop(0, '#b07a1c');
    rimGrad.addColorStop(0.35, '#fff6d4');
    rimGrad.addColorStop(0.65, '#f2c257');
    rimGrad.addColorStop(1, '#8d5a12');
    ctx.beginPath(); ctx.ellipse(0, -118, 78, 17, 0, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad; ctx.fill();
    ctx.strokeStyle = 'rgba(255,252,236,0.9)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -118, 66, 11.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(74,38,6,0.62)'; ctx.fill();

    // 星徽
    const star = new Path2D();
    for (let i = 0; i < 10; i++) {
      const radius = i % 2 === 0 ? 27 : 11.5;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = Math.cos(angle) * radius, py = -74 + Math.sin(angle) * radius;
      if (i === 0) star.moveTo(px, py); else star.lineTo(px, py);
    }
    star.closePath();
    ctx.save();
    ctx.shadowColor = 'rgba(255,226,150,0.95)'; ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(255,246,206,0.92)'; ctx.fill(star);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.2; ctx.stroke(star);

    // 杯脚
    const stem = new Path2D();
    stem.moveTo(-18, 14);
    stem.bezierCurveTo(-12, 50, -26, 68, -34, 82);
    stem.lineTo(34, 82);
    stem.bezierCurveTo(26, 68, 12, 50, 18, 14);
    stem.closePath();
    ctx.fillStyle = metal(-34, 34); ctx.fill(stem);
    ctx.strokeStyle = 'rgba(255,244,206,0.75)'; ctx.lineWidth = 1.8; ctx.stroke(stem);

    // 颈环
    const collar = new Path2D();
    collar.moveTo(-40, 80); collar.lineTo(40, 80); collar.lineTo(34, 94); collar.lineTo(-34, 94);
    collar.closePath();
    ctx.fillStyle = metal(-40, 40); ctx.fill(collar);
    ctx.strokeStyle = 'rgba(255,250,228,0.7)'; ctx.lineWidth = 1.6; ctx.stroke(collar);

    // 大理石底座
    const marble = ctx.createLinearGradient(0, 94, 0, 152);
    marble.addColorStop(0, '#39456a');
    marble.addColorStop(0.42, '#1b2338');
    marble.addColorStop(1, '#0a0e18');
    const plinth = new Path2D();
    plinth.moveTo(-92, 94); plinth.lineTo(92, 94); plinth.lineTo(104, 152); plinth.lineTo(-104, 152);
    plinth.closePath();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    ctx.fillStyle = marble; ctx.fill(plinth);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,214,120,0.6)'; ctx.lineWidth = 1.6; ctx.stroke(plinth);
    // 大理石纹路
    ctx.save(); ctx.clip(plinth);
    ctx.strokeStyle = 'rgba(150,180,230,0.16)'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-100, 104 + i * 16);
      ctx.bezierCurveTo(-40, 96 + i * 18, 20, 118 + i * 14, 104, 108 + i * 16);
      ctx.stroke();
    }
    ctx.restore();

    // 铭牌
    const plaque = ctx.createLinearGradient(-86, 108, 86, 140);
    plaque.addColorStop(0, '#b98526');
    plaque.addColorStop(0.3, '#ffeeb8');
    plaque.addColorStop(0.6, '#f0c55e');
    plaque.addColorStop(1, '#a8741c');
    ctx.beginPath();
    ctx.moveTo(-84, 106); ctx.lineTo(84, 106); ctx.lineTo(88, 140); ctx.lineTo(-88, 140);
    ctx.closePath();
    ctx.fillStyle = plaque; ctx.fill();
    ctx.strokeStyle = 'rgba(90,56,10,0.55)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = '#3b2405'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('结印之城 · 冠军赛', 0, 118, 158);
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.fillText('CHAMPION 2024', 0, 132, 158);

    // 最底一层石阶
    const step = new Path2D();
    step.moveTo(-114, 152); step.lineTo(114, 152); step.lineTo(102, 168); step.lineTo(-102, 168);
    step.closePath();
    ctx.fillStyle = '#11172a'; ctx.fill(step);
    ctx.strokeStyle = 'rgba(255,214,120,0.4)'; ctx.lineWidth = 1.4; ctx.stroke(step);

    // 星芒闪烁
    const sparkle = (px: number, py: number, r: number, a: number) => {
      ctx.globalAlpha = alpha * a;
      ctx.fillStyle = '#fff8da';
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.quadraticCurveTo(px + r * 0.16, py - r * 0.16, px + r, py);
      ctx.quadraticCurveTo(px + r * 0.16, py + r * 0.16, px, py + r);
      ctx.quadraticCurveTo(px - r * 0.16, py + r * 0.16, px - r, py);
      ctx.quadraticCurveTo(px - r * 0.16, py - r * 0.16, px, py - r);
      ctx.fill();
    };
    const spots: Array<[number, number, number]> = [[-126, -104, 12], [124, -74, 9], [104, 6, 7], [-108, -6, 7], [6, -158, 10]];
    for (let i = 0; i < spots.length; i++) {
      const pulse = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.2 + i * 1.7));
      sparkle(spots[i][0], spots[i][1], spots[i][2] * pulse, 0.4 + 0.6 * pulse);
    }
    ctx.globalAlpha = alpha;
    ctx.restore();
  }

  private drawStats(elapsed: number) {
    const values = [this.stats.casts, this.stats.cleared, this.stats.maxChain];
    const ctx = this.ctx, cx = innerWidth / 2, baseY = innerHeight * 0.72;
    ctx.save(); ctx.textBaseline = 'middle';
    for (let i = 0; i < STAT_ROWS.length; i++) {
      const local = (elapsed - 3100 - i * 650) / 600;
      if (local <= 0) continue;
      const p = ease(local), y = baseY + i * 39 + (1 - p) * 34;
      ctx.globalAlpha = Math.min(1, local * 2);
      ctx.font = '500 18px system-ui, sans-serif'; ctx.fillStyle = '#b9d9ff'; ctx.textAlign = 'right';
      ctx.fillText(STAT_ROWS[i], cx - 18, y);
      ctx.font = '700 23px system-ui, sans-serif'; ctx.fillStyle = '#ffe29a'; ctx.textAlign = 'left';
      ctx.fillText(String(values[i]), cx + 18, y);
    }
    const slogan = ease((elapsed - FINAL_SOUND_MS) / 650);
    if (slogan > 0) {
      ctx.globalAlpha = slogan; ctx.textAlign = 'center'; ctx.fillStyle = '#fff0bd';
      ctx.font = '600 21px system-ui, sans-serif'; ctx.shadowColor = '#ffd86b'; ctx.shadowBlur = 12;
      ctx.fillText('以手为印，此刻加冕。', cx, baseY + 143);
    }
    ctx.restore();
  }

  private async finish() {
    if (this.finishing) return;
    this.finishing = true;
    this.draw(END_MS);
    try { await this.exportFrame(); }
    finally {
      this.active = false;
      this.canvas.style.display = 'none';
      this.sound.setMuted(false);
      this.onDone();
    }
  }

  /**
   * 导出的是数据定格后的同一帧：冻结的游戏画面 + 最终颁奖 Canvas。
   * 只把图交给界面（存成 blob 地址派发事件），**不自动下载**——
   * 由玩家自己点「保存纪念照」再下载，避免浏览器突然弹出下载。
   */
  private async exportFrame() {
    const loaded = await this.baseReady;
    const out = document.createElement('canvas');
    out.width = this.canvas.width; out.height = this.canvas.height;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, out.width, out.height);
    if (loaded && this.baseImage) ctx.drawImage(this.baseImage, 0, 0, out.width, out.height);
    ctx.drawImage(this.canvas, 0, 0);
    const dataUrl = out.toDataURL('image/png');
    window.dispatchEvent(new CustomEvent('spellcraft:ceremony-shot', { detail: { dataUrl } }));
  }
}
