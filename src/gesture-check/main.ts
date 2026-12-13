/**
 * 手势自检页（gesture-check）：复用仓库自带的 createHands / drawHand / toScreen，不重新实现
 * MediaPipe 接线，也不修改 src/kit。用途是在内测阶段用真实摄像头观察握拳/张手是否被正确识别。
 *
 *  - 只有点击「开启摄像头」才调用 startCamera()。
 *  - 镜像视频预览 + drawHand 骨骼。
 *  - 每帧显示 pose / confidence / heldMs / pinch / fps。
 *  - 事件日志只记录 fist → open 的转换时刻，并显示本次蓄力时长（本页逐帧累计）与引擎 heldMs 对照。
 *  - 屏幕中央一块石头：握拳蓄力、张手发射可打碎，作为最小可玩闭环。
 *  - 键鼠兜底：鼠标移动瞄准，按住左键 / 空格蓄力，松开发射。HUD 标明当前是「手势」还是「键鼠」。
 *
 * 本轮刻意不调阈值、不加美术场景：所有识别走仓库默认阈值，方便把真实手感与默认值对比。
 */
import { createHands, drawHand, toScreen, DEFAULT_REGION, POSES, scorePose, type HandResult, type GestureFrame } from '../kit';
import { analyzeTwoFingers } from '../spellcraft/two-fingers';

const HIT_R = 0.08;          // 命中半径（屏高为单位， generous）
const CHARGE_HEAVY_MS = 1500;

const stage = document.getElementById('stage') as HTMLElement;
const cam = document.getElementById('cam') as HTMLVideoElement;
const overlay = document.getElementById('overlay') as HTMLCanvasElement;
const startEl = document.getElementById('start') as HTMLElement;
const bStart = document.getElementById('b-start') as HTMLButtonElement;
const bKbm = document.getElementById('b-kbm') as HTMLButtonElement;
const errEl = document.getElementById('start-err') as HTMLElement;
const modeEl = document.getElementById('mode') as HTMLElement;
const logEl = document.getElementById('log') as HTMLUListElement;

const tele = {
  pose: document.getElementById('v-pose') as HTMLElement,
  conf: document.getElementById('v-conf') as HTMLElement,
  held: document.getElementById('v-held') as HTMLElement,
  pinch: document.getElementById('v-pinch') as HTMLElement,
  fps: document.getElementById('v-fps') as HTMLElement,
  facing: document.getElementById('v-facing') as HTMLElement,
  back: document.getElementById('v-back') as HTMLElement,
  open: document.getElementById('v-open') as HTMLElement,
  handedness: document.getElementById('v-handedness') as HTMLElement,
  twoPose: document.getElementById('v-two-pose') as HTMLElement,
  twoFingers: document.getElementById('v-two-fingers') as HTMLElement,
  direction: document.getElementById('v-direction') as HTMLElement,
};

// back 是实验姿势，本页引擎未启用它（experimental:false），故不在 hand.scores 里。
// 直接用引擎同一套 scorePose 在 features 上打分，只读、不改动任何判定逻辑。
const BACK_DEF = POSES.find((p) => p.id === 'back')!;
const OPEN_DEF = POSES.find((p) => p.id === 'open')!;

// ---- charge state (single mechanism, driven by either gesture or keyboard/mouse) ----
type ChargeSrc = 'gesture' | 'kbm' | null;
let charging = false;
let chargeSrc: ChargeSrc = null;
let chargeStart = 0;
let chargeMs = 0;
let prevPose: string | null = null;
let lastFistHeldMs = 0;

let hasHand = false;
let aim = { x: 0.5, y: 0.5 };
const mouseAim = { x: 0.5, y: 0.5 };

let stoneState: 'intact' | 'breaking' = 'intact';
let stoneBreakAt = 0;
interface Shard { x: number; y: number; vx: number; vy: number; life: number }
const shards: Shard[] = [];

let frameCount = 0, lastFpsT = 0, fps = 0;

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  overlay.width = Math.round(stage.clientWidth * dpr);
  overlay.height = Math.round(stage.clientHeight * dpr);
  const ctx = overlay.getContext('2d');
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ---- hands engine (repo default config; thresholds NOT tuned this round) ----
const hands = createHands({
  video: cam,
  numHands: 2,
  config: { pose: { experimental: false } },
  onFrame: (frame) => onFrame(frame),
});

cam.addEventListener('loadedmetadata', () => {
  if (cam.videoWidth && cam.videoHeight) stage.style.aspectRatio = `${cam.videoWidth} / ${cam.videoHeight}`;
  resizeCanvas();
});
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

function onFrame(frame: GestureFrame) {
  // fps
  frameCount++;
  const now = performance.now();
  if (now - lastFpsT >= 1000) {
    fps = Math.round((frameCount * 1000) / (now - lastFpsT));
    frameCount = 0; lastFpsT = now;
  }

  const hand: HandResult | undefined = frame.hands[0];
  hasHand = !!hand;
  updateMode();

  const ctx = overlay.getContext('2d');
  if (ctx) {
    const w = stage.clientWidth, h = stage.clientHeight;
    ctx.clearRect(0, 0, w, h);
    if (frame.hands.length > 0) {
      // landmarks are already mirrored selfie-space; <video> is mirrored with scaleX(-1) → they align
      for (const item of frame.hands) drawHand(ctx, item.landmarks, w, h, { color: '#6fd6ff', lineWidth: 3, jointRadius: 3 });
      aim = toScreen(hand!.features.center, DEFAULT_REGION);
      writeTelemetry(frame.hands, fps);
    } else {
      clearTelemetry();
    }
  }

  // ---- gesture: fist → open, detected frame-by-frame (not via engine.on) ----
  const pose = hand?.pose ?? null;
  if (pose === 'fist') lastFistHeldMs = hand ? hand.heldMs : 0;

  if (pose === 'fist' && !charging) startCharge('gesture');
  if (charging && chargeSrc === 'gesture') {
    if (pose === 'open' && prevPose === 'fist') {
      logFire(chargeMs, lastFistHeldMs);
      tryBreakStone();
      endCharge();
    } else if (pose && pose !== 'fist' && prevPose === 'fist') {
      // 离开了 fist 但没到 open（例如被识别成 throw/flick）：不发射，结束本次蓄力
      endCharge();
    }
  }
  prevPose = pose;
}

function startCharge(src: Exclude<ChargeSrc, null>) {
  if (charging) return;
  charging = true; chargeSrc = src; chargeStart = performance.now(); chargeMs = 0;
  aim = hasHand ? aim : { ...mouseAim };
}
function endCharge() { charging = false; chargeSrc = null; chargeMs = 0; }

function fireFromKbm() {
  if (!charging || chargeSrc !== 'kbm') return;
  logFire(chargeMs, 0);
  tryBreakStone();
  endCharge();
}

function updateMode() {
  const gesture = hands.source === 'camera' && hasHand;
  modeEl.textContent = gesture ? '手势' : '键鼠';
}

function writeTelemetry(hands: HandResult[], f: number) {
  const h = hands[0];
  tele.pose.textContent = h.pose ?? '—';
  tele.conf.textContent = h.confidence.toFixed(3);
  tele.held.textContent = Math.round(h.heldMs).toString();
  tele.pinch.textContent = h.pinch.toFixed(2);
  tele.fps.textContent = f.toString();
  tele.facing.textContent = h.features.facing.toFixed(3);
  tele.back.textContent = scorePose(BACK_DEF, h.features).toFixed(3);
  tele.open.textContent = scorePose(OPEN_DEF, h.features).toFixed(3);
  const analyses = hands.map((item) => analyzeTwoFingers(item.landmarks));
  const label = (item: HandResult) => item.handedness === 'Left' ? 'L' : 'R';
  tele.handedness.textContent = hands.map((item) => `${label(item)} ${item.handedness}`).join(' | ');
  tele.twoPose.textContent = hands.map((item) => `${label(item)} ${item.pose ?? '—'} (${item.confidence.toFixed(3)})`).join(' | ');
  tele.twoFingers.textContent = hands.map((item, index) => `${label(item)} ${analyses[index].passed}`).join(' | ');
  tele.direction.textContent = hands.map((item, index) => `${label(item)} ${analyses[index].directionValue.toFixed(4)} (${analyses[index].direction})`).join(' | ');
}
function clearTelemetry() {
  tele.pose.textContent = '—'; tele.conf.textContent = '—'; tele.held.textContent = '—';
  tele.pinch.textContent = '—'; tele.fps.textContent = fps.toString();
  tele.facing.textContent = '—'; tele.back.textContent = '—'; tele.open.textContent = '—';
  tele.handedness.textContent = '—'; tele.twoPose.textContent = '—'; tele.twoFingers.textContent = '—'; tele.direction.textContent = '—';
}

function logFire(ms: number, engineHeldMs: number) {
  const t = new Date();
  const stamp = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
  const li = document.createElement('li');
  const heavy = ms >= CHARGE_HEAVY_MS;
  li.innerHTML = `<span>${stamp}</span> <span class="ok">fist → open</span> 蓄力 <span class="ms">${ms.toFixed(0)}ms</span>` +
    (engineHeldMs ? ` · 引擎 heldMs <span class="ms">${engineHeldMs.toFixed(0)}ms</span>` : '') +
    (heavy ? ' · <b>重击</b>' : ' · 轻击');
  logEl.prepend(li);
  while (logEl.children.length > 40) logEl.removeChild(logEl.lastChild!);
}

function tryBreakStone() {
  const w = overlay.width, h = overlay.height;
  const aspect = w / h;
  const dx = (aim.x - 0.5) * aspect, dy = aim.y - 0.5;
  if (Math.hypot(dx, dy) >= HIT_R) return;
  stoneState = 'breaking';
  stoneBreakAt = performance.now();
  const cx = stage.clientWidth * 0.5, cy = stage.clientHeight * 0.5;
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 3.5;
    shards.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.2, life: 1 });
  }
}

function drawScene() {
  const ctx = overlay.getContext('2d');
  if (!ctx) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  const cx = w * 0.5, cy = h * 0.5;

  // stone target at screen center
  if (stoneState === 'intact') drawStone(ctx, cx, cy);

  // shards
  const now = performance.now();
  for (const s of shards) {
    s.life -= 1 / 60; s.x += s.vx; s.y += s.vy; s.vy += 0.18;
    if (s.life > 0) { ctx.globalAlpha = Math.max(0, s.life); ctx.fillStyle = '#cbb89a'; ctx.fillRect(s.x, s.y, 5, 5); }
  }
  ctx.globalAlpha = 1;
  for (let i = shards.length - 1; i >= 0; i--) if (shards[i].life <= 0) shards.splice(i, 1);
  if (shards.length === 0 && stoneState === 'breaking' && now - stoneBreakAt > 700) stoneState = 'intact';

  // aim + charge ring
  const ax = aim.x * w, ay = aim.y * h;
  const power = Math.min(1, chargeMs / CHARGE_HEAVY_MS);
  const col = charging ? '#ff923a' : '#6fd6ff';
  ctx.strokeStyle = col; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ax, ay, 10 + power * 20, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.arc(ax, ay, 3, 0, Math.PI * 2); ctx.fill();
  if (charging) {
    ctx.fillStyle = '#fff'; ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`蓄力 ${chargeMs.toFixed(0)}ms${power >= 1 ? ' 重击' : ''}`, ax + 14, ay - 12);
  }
}

function drawStone(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  const r = Math.min(stage.clientWidth, stage.clientHeight) * 0.06;
  ctx.save(); ctx.translate(cx, cy);
  ctx.beginPath();
  const pts = 9;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const rad = r * (0.85 + Math.sin(i * 12.9) * 0.08 + Math.cos(i * 5.1) * 0.05);
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#5a5260'); g.addColorStop(1, '#2a2430');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}

// ---- camera start (only from a click) ----
bStart.addEventListener('click', async () => {
  errEl.textContent = '';
  bStart.disabled = true; bStart.textContent = '正在开启摄像头…';
  try {
    await hands.startCamera();
    startEl.style.display = 'none';
  } catch (e) {
    errEl.textContent = e instanceof Error ? e.message : String(e);
    bStart.disabled = false; bStart.textContent = '开启摄像头';
  }
});
bKbm.addEventListener('click', () => { startEl.style.display = 'none'; });

// ---- mouse / keyboard fallback ----
function aimFromEvent(e: MouseEvent) {
  const r = stage.getBoundingClientRect();
  mouseAim.x = (e.clientX - r.left) / r.width;
  mouseAim.y = (e.clientY - r.top) / r.height;
  if (!hasHand) aim = { ...mouseAim };
}
stage.addEventListener('mousemove', aimFromEvent);
stage.addEventListener('mousedown', (e) => { if (e.button === 0) { aimFromEvent(e); startCharge('kbm'); } });
window.addEventListener('mouseup', (e) => { if (e.button === 0) fireFromKbm(); });
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat) { e.preventDefault(); startCharge('kbm'); }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') { e.preventDefault(); fireFromKbm(); }
});

// 独立渲染循环：即使没开摄像头（纯键鼠模式）也持续绘制石块 / 准星 / 碎片，并更新蓄力计时与模式。
function loop() {
  if (charging) chargeMs = performance.now() - chargeStart;
  updateMode();
  drawScene();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
