/**
 * spellcraft：three.js 第一人称城市场景（全部程序化，无外部素材；光晕用手绘 halo 贴片，无 bloom）。
 *
 *   - PointerLockControls（显式 import 自 three/addons）：鼠标视角，pitch ±89°。
 *   - WASD 移动（Shift 加速），Space 跳跃；重力运动与落地检测独立于横向 AABB 碰撞。
 *   - 楼体用 InstancedMesh + 程序窗格纹理（部分窗格暖黄自发光）；屋顶设备箱/天线/水塔，底层店招与遮阳棚。
 *   - 街道：程序路面 + 车道线，抬高人行道，细杆路灯（自发光球）。
 *   - 天空：黄昏渐变着色器 + 三层视差城市剪影；夕阳方向光 + 环境光 + 距离雾。
 *   - 准星射线 far = MAX_CAST_DISTANCE，命中且距离内才可施法（有效态由 main 读取驱动准星）。
 *   - 法阵 + 元素演出 + 四组反应 + 天象巨手（保留）。
 */
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { WORLD, MAX_CAST_DISTANCE, type ElementId, type ReactionId, ELEMENTS } from './rules';
import { World, resolveCollision, type Building, type Lamp } from './world';
import { CityDetails, type RenderQuality } from './city-details';
import { NpcView } from './npc-view';
import type { NPC, NpcReaction } from './combat';
import { Daylight, mixHex, type SkyState } from './daylight';
import { CityLifeView } from './city-life-view';
import { HazardView } from './hazard-view';
import { ActivityView } from './activity-view';
import type { CityActivities } from './city-activities';
import type { Emergency, Traffic } from './city-life';
import type { Hazard } from './hazards';

const FOV = 75;
const FOG_COLOR = new THREE.Color('#3a3550');
const SKY_FIRE = new THREE.Color('#3a1414');
const SKY_CELESTIAL = new THREE.Color('#08060f');
const STORY_LAMP_ON_DIM = new THREE.Color(0xb08a52);
const STORY_LAMP_ON_WARM = new THREE.Color(0xffd894);
/** 白天熄灭的灯罩玻璃色。 */
const LAMP_OFF = new THREE.Color(0x3a3d46);
/** 单盏路灯真实光源的强度（夜 + 满修复度）。 */
const LAMP_LIGHT_INTENSITY = 130;
const STORY_SUN_WARM = new THREE.Color(0xffbd7a);
const STORY_FOG_WARM = new THREE.Color(0x6b4d43);

function canvas(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

function mulberry32(a: number) {
  return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 径向辉光 halo（粒子 / 节点 / 光柱，加色混合）。 */
function glowTexture(): THREE.Texture {
  const S = 128, { c, g } = canvas(S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let k = 0; k <= 16; k++) {
    const u = k / 16;
    grd.addColorStop(u, `rgba(255,255,255,${(Math.exp(-u * u * 60) * 0.9 + Math.pow(1 - u, 3) * 0.35).toFixed(3)})`);
  }
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

/** 元素场的光柱贴图：底部亮、顶部淡出、两侧羽化，避免出现「一根白柱子」。 */
let beamTex: THREE.Texture | null = null;
function beamTexture(): THREE.Texture {
  if (beamTex) return beamTex;
  const { c, g } = canvas(64, 256);
  const vg = g.createLinearGradient(0, 256, 0, 0);
  vg.addColorStop(0, 'rgba(255,255,255,0.95)');
  vg.addColorStop(0.42, 'rgba(255,255,255,0.42)');
  vg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = vg; g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in';
  const hg = g.createLinearGradient(0, 0, 64, 0);
  hg.addColorStop(0, 'rgba(0,0,0,0)');
  hg.addColorStop(0.5, 'rgba(0,0,0,1)');
  hg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = hg; g.fillRect(0, 0, 64, 256);
  beamTex = new THREE.CanvasTexture(c);
  return beamTex;
}

/** 法阵纹理：同心圆 + 符文。 */
function circleTexture(): THREE.Texture {
  const S = 512, { c, g } = canvas(S, S);
  g.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  g.strokeStyle = 'rgba(200,235,255,0.9)'; g.lineWidth = 4;
  for (const r of [S * 0.46, S * 0.4, S * 0.3, S * 0.16]) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
  g.setLineDash([10, 10]); g.lineWidth = 2; g.strokeStyle = 'rgba(150,210,255,0.6)';
  g.beginPath(); g.arc(cx, cy, S * 0.35, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  g.strokeStyle = 'rgba(255,210,140,0.7)'; g.lineWidth = 3;
  const tri = (rot: number) => { g.beginPath(); for (let i = 0; i <= 3; i++) { const a = rot + (i / 3) * Math.PI * 2; const x = cx + Math.cos(a) * S * 0.28, y = cy + Math.sin(a) * S * 0.28; i === 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); };
  tri(-Math.PI / 2); tri(Math.PI / 2);
  g.strokeStyle = 'rgba(200,235,255,0.8)'; g.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, x = cx + Math.cos(a) * S * 0.43, y = cy + Math.sin(a) * S * 0.43;
    g.save(); g.translate(x, y); g.rotate(a);
    g.beginPath(); g.moveTo(-8, -14); g.lineTo(-8, 14); g.stroke();
    g.beginPath(); g.moveTo(8, -10); g.lineTo(8, 10); g.stroke(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** 窗光配色：白光为主，少量冷白与彩色点缀，避免整座城只有一片暖黄。 */
const WINDOW_TINTS = [
  '#ffffff', '#ffffff', '#ffffff', '#f6faff', '#eef5ff',
  '#fff8ea', '#ffe9c9', '#cfe6ff', '#c8ffe2', '#ffd9ec',
  '#ffe6a8', '#d9d2ff',
];

/**
 * 楼体窗格纹理：albedo（暗立面 + 多色亮窗）+ 自发光贴图（只点亮窗格）。
 * cols/rows 由楼体高度档位决定，保证一栋 190m 的塔楼有 40+ 层窗、一栋 12m 的小楼只有 4 层，
 * 窗户的物理尺寸始终在 2.5~4.5m 之间，不会出现「一层楼占 20m」的假横向条。
 */
function facadeTextures(seed: number, cols = 6, rows = 10): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const S = cols > 6 || rows > 20 ? 512 : 256;
  const al = canvas(S, S), em = canvas(S, S);
  const rnd = mulberry32(seed);
  al.g.fillStyle = '#8a93a2'; al.g.fillRect(0, 0, S, S);
  em.g.fillStyle = '#000000'; em.g.fillRect(0, 0, S, S);
  const cw = S / cols, ch = S / rows;
  // 楼层线：每层底部的结构梁，让立面有真实的横向分节
  al.g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let r = 0; r <= rows; r++) al.g.fillRect(0, Math.min(S - 1, r * ch), S, Math.max(1, ch * 0.1));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // 窗洞：左右各留 22% 的窗间墙，上下留 26% 的层间墙
      const x = c * cw + cw * 0.22, y = r * ch + ch * 0.2;
      const w = cw * 0.56, h = ch * 0.54;
      const lit = rnd() < 0.46;
      if (lit) {
        const tint = WINDOW_TINTS[Math.floor(rnd() * WINDOW_TINTS.length)];
        al.g.globalAlpha = 0.78 + rnd() * 0.22;
        al.g.fillStyle = tint; al.g.fillRect(x, y, w, h);
        em.g.globalAlpha = 0.5 + rnd() * 0.5;
        em.g.fillStyle = tint; em.g.fillRect(x, y, w, h);
        al.g.globalAlpha = 1; em.g.globalAlpha = 1;
      } else {
        // 未开灯：深色玻璃 + 一点天光反射
        al.g.fillStyle = `rgba(18,32,52,${0.7 + rnd() * 0.24})`;
        al.g.fillRect(x, y, w, h);
        al.g.fillStyle = `rgba(150,190,235,${0.05 + rnd() * 0.1})`;
        al.g.fillRect(x, y, w, h * 0.42);
      }
      // 窗框
      al.g.strokeStyle = 'rgba(12,18,28,0.55)'; al.g.lineWidth = Math.max(1, S / 512);
      al.g.strokeRect(x, y, w, h);
    }
  }
  const mk = (cv: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: mk(al.c), emissiveMap: mk(em.c) };
}

/** 沥青路面。 */
function roadTexture(): THREE.Texture {
  const S = 256, { c, g } = canvas(S, S);
  g.fillStyle = '#232830'; g.fillRect(0, 0, S, S);
  const rnd = mulberry32(7);
  for (let i = 0; i < 1600; i++) {
    const v = 20 + Math.floor(rnd() * 40);
    g.fillStyle = `rgba(${v},${v + 4},${v + 10},${0.12 + rnd() * 0.2})`;
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(26, 26); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** 人行道混凝土 + 铺装缝。 */
function sidewalkTexture(): THREE.Texture {
  const S = 128, { c, g } = canvas(S, S);
  g.fillStyle = '#363b45'; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  for (let i = 0; i <= S; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** 车道虚线贴图（透明底 + 白色短划）。 */
function laneTexture(): THREE.Texture {
  const { c, g } = canvas(16, 128);
  g.clearRect(0, 0, 16, 128);
  g.fillStyle = 'rgba(220,225,235,0.7)';
  g.fillRect(5, 18, 6, 44);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** 广告牌图集：4×2 共 8 种抽象灯箱画面（无外链素材，纯程序绘制）。 */
let boardTex: THREE.Texture | null = null;
function billboardAtlas(): THREE.Texture {
  if (boardTex) return boardTex;
  const CW = 256, CH = 128, cols = 4, rows = 2;
  const { c, g } = canvas(CW * cols, CH * rows);
  const palettes = [
    ['#ff6a2a', '#ffd166'], ['#2f7fd6', '#7ff0ff'], ['#c93b6a', '#ffd6ea'],
    ['#1f8a5a', '#a8ffdc'], ['#6a3fd6', '#d6c2ff'], ['#d68a1f', '#ffe6a8'],
    ['#1a2b48', '#6fd0ff'], ['#40223a', '#ff9ec4'],
  ];
  for (let i = 0; i < palettes.length; i++) {
    const ox = (i % cols) * CW, oy = Math.floor(i / cols) * CH;
    const [a, b] = palettes[i];
    const grd = g.createLinearGradient(ox, oy, ox + CW, oy + CH);
    grd.addColorStop(0, a); grd.addColorStop(1, b);
    g.fillStyle = grd; g.fillRect(ox, oy, CW, CH);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(ox + 8, oy + 8, CW - 16, CH - 16);
    // 抽象：圆 + 斜条 + 两行字块
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath(); g.arc(ox + CW * 0.72, oy + CH * 0.42, CH * 0.28, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(ox + 22, oy + CH * 0.34, CW * 0.42, CH * 0.13);
    g.fillRect(ox + 22, oy + CH * 0.54, CW * 0.3, CH * 0.08);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fillRect(ox + 22, oy + CH * 0.7, CW * 0.18, CH * 0.05);
  }
  boardTex = new THREE.CanvasTexture(c);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  return boardTex;
}


/** 同屏粒子硬上限（超出即回收最旧的）。 */
const MAX_PARTICLES = 260;

interface Particle { s: THREE.Sprite; vx: number; vy: number; vz: number; life: number; max: number; }
interface Ring { mesh: THREE.Mesh; t: number; dur: number; maxR: number; }
interface ZoneVisual { column: THREE.Mesh; disc: THREE.Mesh; lastBurst: number; }
interface BuildingRef { data: Building; variant: number; index: number; base: THREE.Color; damage?: number; }

export interface ElementFXOptions {
  overload?: boolean;
  resonance?: ElementId;
  stepWindowMs?: number;
}
export interface ElementFXStats { active: number; pooled: number; count: number; drawCalls: number; }
export interface StoryRestoration { east: number; north: number; central: number; }
export interface StoryDrop { id: string; x: number; z: number; amount: number; }
export interface StoryMarker { id: string; x: number; z: number; color?: number; }
export interface StoryVisualStats { drops: number; markers: number; drawCalls: number; }
interface ElementFXSlot {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  duration: number;
  timeScale: number;
  count: number;
}

const ELEMENT_FX_MODE: Record<ElementId, number> = { frost: 0, fire: 1, life: 2, thunder: 3, whirl: 4, rockridge: 5, shockwave: 6, skyward: 7 };
const ELEMENT_FX_DURATION: Record<ElementId, number> = { frost: 1.9, fire: 1.65, life: 2.05, thunder: 0.58, whirl: 1.75, rockridge: 1.8, shockwave: 1.05, skyward: 1.35 };
const ELEMENT_FX_COUNT: Record<ElementId, number> = { frost: 210, fire: 220, life: 230, thunder: 256, whirl: 200, rockridge: 190, shockwave: 220, skyward: 180 };
const ELEMENT_FX_ACCENT: Record<ElementId, number> = { frost: 0xe1f8ff, fire: 0xffc45c, life: 0xb7ff8b, thunder: 0xffffff, whirl: 0x55ffd5, rockridge: 0x765033, shockwave: 0xf0ccff, skyward: 0xffffff };

/** 单个 Points 的一次施法 = 一次 draw call；所有运动与三段节奏均在 GPU 上演化。 */
const ELEMENT_FX_VERTEX = /* glsl */`
  attribute vec4 aSeed;
  attribute float aSize;
  uniform float uTime;
  uniform float uTimeScale;
  uniform float uDuration;
  uniform float uElement;
  uniform float uOverload;
  uniform float uAirborne;
  uniform float uPointScale;
  varying float vFade;
  varying float vMix;
  varying float vElement;
  const float PI = 3.14159265359;
  void main() {
    float t = clamp(uTime * uTimeScale / max(0.01, uDuration), 0.0, 1.0);
    float wind = smoothstep(0.0, 0.18, t);
    float hit = smoothstep(0.16, 0.52, t);
    float tail = smoothstep(0.52, 1.0, t);
    float angle = atan(position.z, position.x);
    vec2 dir = normalize(position.xz + vec2(0.0001));
    vec2 side = vec2(-dir.y, dir.x);
    float radius = 0.8 + aSeed.x * 5.2;
    float incoming = radius * (1.0 - wind) * (1.0 - uOverload);
    float spread = smoothstep(0.12, 0.5, t);
    vec3 p = vec3(0.0, 0.5, 0.0);
    float fade = smoothstep(0.0, 0.045, t) * (1.0 - smoothstep(0.72, 1.0, t));
    float mixAmount = aSeed.z * 0.65;
    float size = aSize;

    if (uElement < 0.5) {
      // 霜：起手聚拢，命中扩散，短暂停格后碎裂下落；超载只向外。
      float freeze = smoothstep(0.4, 0.52, t);
      float fall = smoothstep(0.58, 1.0, t);
      float r = 0.35 + incoming + radius * spread * (1.0 + uOverload * 0.65);
      float jitter = sin(uTime * 19.0 + aSeed.z * 30.0) * 0.18 * (1.0 - freeze);
      p.xz = dir * r + side * jitter;
      p.y = 1.0 + aSeed.y * 3.8 + (1.0 - spread) * position.y * 0.7 - fall * fall * (4.0 + aSeed.z * 5.0);
      fade *= 1.0 - smoothstep(0.86, 1.0, t);
      size *= 1.15;
    } else if (uElement < 1.5) {
      // 焰：火舌上卷，较细的种子点成为滞空余烬。
      float ember = step(0.72, aSeed.w);
      float rise = smoothstep(0.1, 0.76, t);
      float r = 0.2 + incoming * 0.4 + radius * (0.16 + hit * 0.5) * (1.0 + uOverload * 0.5);
      float curl = angle + hit * (1.8 + aSeed.z * 2.0) + sin(t * 10.0 + aSeed.y * 8.0) * 0.25;
      p.xz = vec2(cos(curl), sin(curl)) * r;
      p.y = 0.25 + rise * (2.2 + aSeed.y * 5.0 + ember * 3.0) + sin(t * 16.0 + aSeed.x * 12.0) * 0.25 * (1.0 - tail);
      fade *= mix(1.0 - smoothstep(0.56, 0.92, t), 1.0, ember);
      mixAmount = 0.25 + aSeed.z * 0.55 + ember * 0.2;
      size *= mix(1.35, 0.55, ember);
    } else if (uElement < 2.5) {
      // 生：大部分叶片贴地蔓延，余下灵气沿双螺旋上升。
      if (aSeed.w < 0.72) {
        float groundSpread = smoothstep(0.14, 0.68, t);
        float r = 0.3 + incoming + radius * 1.25 * groundSpread * (1.0 + uOverload * 0.55);
        p.xz = dir * r;
        p.y = 0.13 + sin(angle * 5.0 + t * 9.0) * 0.1 * hit;
        size *= 1.15;
      } else {
        float h = aSeed.y;
        float spiral = angle + h * 7.0 + t * 11.0;
        float r = 0.7 + incoming * 0.35 + hit * (1.2 + aSeed.x * 1.8 + uOverload * 2.0);
        p.xz = vec2(cos(spiral), sin(spiral)) * r;
        p.y = 0.35 + h * 1.4 + hit * (2.0 + h * 4.0);
        mixAmount = 0.55 + aSeed.z * 0.45;
        size *= 0.65;
      }
    } else if (uElement < 3.5) {
      // 雷：五条锯齿分支同时短闪，点列在顶点着色器里组成电弧。
      float branch = floor(aSeed.w * 5.0);
      float along = aSeed.x;
      float a = branch * 2.399 + position.y * 0.35;
      vec2 d = vec2(cos(a), sin(a));
      float bolt = smoothstep(0.02, 0.2, t);
      float zig = sin(along * 43.0 + branch * 4.0) + sin(along * 91.0 + aSeed.y * 9.0) * 0.45;
      float reach = (2.0 + aSeed.z * 7.0) * (1.0 + uOverload * 0.5);
      p.xz = d * along * reach * bolt + vec2(-d.y, d.x) * zig * 0.55 * along;
      p.y = 0.4 + along * (2.0 + aSeed.y * 5.0) + abs(zig) * 0.2;
      fade = smoothstep(0.0, 0.025, t) * (1.0 - smoothstep(0.28, 0.58, t));
      fade *= 0.65 + 0.35 * step(0.0, sin(uTime * 80.0 + aSeed.z * 20.0));
      mixAmount = 0.65 + aSeed.z * 0.35;
      size *= 0.55;
    } else if (uElement < 4.5) {
      // 风：青色气流螺旋抬升；普通版先收束，超载版直接外扩。
      float h = aSeed.y;
      float turns = angle + h * 9.0 + t * 13.0;
      float r = 0.65 + incoming * 0.7 + (1.0 + aSeed.x * 3.0) * (0.35 + hit * 0.65) + uOverload * hit * 2.0;
      p.xz = vec2(cos(turns), sin(turns)) * r;
      p.y = 0.25 + h * 1.2 + smoothstep(0.1, 0.8, t) * (2.0 + h * 6.0);
      mixAmount = 0.25 + h * 0.65;
      size *= 0.65;
    } else if (uElement < 5.5) {
      // 岩：碎石从地面拱起，到顶后在收尾阶段落回地面。
      float launch = clamp((t - 0.14) / 0.75, 0.0, 1.0);
      float arch = sin(launch * PI);
      float r = 0.3 + incoming * 0.45 + radius * 1.1 * spread * (1.0 + uOverload * 0.5);
      p.xz = dir * r + side * sin(aSeed.z * 18.0 + t * 7.0) * 0.3;
      p.y = 0.12 + arch * (1.8 + aSeed.y * 4.5 + uOverload * 1.5);
      fade = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.86, 1.0, t));
      mixAmount = aSeed.z * 0.8;
      size *= 1.4;
    } else if (uElement < 6.5) {
      // 双手震荡保留给同一池：贴地冲击环向外传播。
      float ring = smoothstep(0.04, 0.68, t);
      float r = 0.4 + ring * (9.0 + aSeed.x * 11.0) * (1.0 + uOverload * 0.45);
      p.xz = dir * r;
      p.y = 0.4 + sin(ring * PI) * (0.8 + aSeed.y * 2.0);
      fade *= 1.0 - smoothstep(0.64, 1.0, t);
      size *= 0.75;
    } else {
      // 跃空：窄螺旋气流向上抛升。
      float h = aSeed.y;
      float turns = angle + h * 8.0 + t * 10.0;
      float r = 0.4 + incoming * 0.3 + hit * (0.8 + aSeed.x * 2.2);
      p.xz = vec2(cos(turns), sin(turns)) * r;
      p.y = 0.3 + h * 2.0 + smoothstep(0.08, 0.82, t) * (4.0 + h * 9.0);
      mixAmount = 0.45 + aSeed.z * 0.55;
      size *= 0.6;
    }

    p.xz *= mix(1.0, 1.25, uAirborne);
    p.y *= mix(1.0, 1.12, uAirborne);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(size * uPointScale * (150.0 / max(1.0, -mv.z)) * (1.0 + uOverload * 0.25), 1.0, 42.0);
    gl_Position = projectionMatrix * mv;
    vFade = clamp(fade, 0.0, 1.0);
    vMix = clamp(mixAmount, 0.0, 1.0);
    vElement = uElement;
  }
`;
const ELEMENT_FX_FRAGMENT = /* glsl */`
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform float uResonance;
  uniform float uOverload;
  varying float vFade;
  varying float vMix;
  varying float vElement;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float shape = 1.0 - smoothstep(0.12, 0.5, length(d));
    if (vElement < 0.5) {
      float shard = abs(d.x) * 0.75 + abs(d.y) * 1.35;
      shape = 1.0 - smoothstep(0.3, 0.5, shard);
    } else if (vElement < 1.5) {
      vec2 q = d; q.x *= 1.4 + q.y * 0.8;
      shape = 1.0 - smoothstep(0.16, 0.5, length(q));
    } else if (vElement < 2.5) {
      float leaf = abs(d.x) * 1.5 + abs(d.y) * 0.75;
      shape = 1.0 - smoothstep(0.3, 0.5, leaf);
    } else if (vElement < 3.5) {
      float arc = abs(d.x) * 2.4 + abs(d.y) * 0.45;
      shape = 1.0 - smoothstep(0.28, 0.5, arc);
    } else if (vElement < 4.5) {
      shape = 1.0 - smoothstep(0.14, 0.5, length(vec2(d.x * 0.7, d.y * 1.6)));
    } else if (vElement < 5.5) {
      shape = 1.0 - smoothstep(0.38, 0.5, max(abs(d.x), abs(d.y)));
    }
    vec3 col = mix(uColorA, uColorB, vMix);
    col = mix(col, uColorC, uResonance * (0.35 + vMix * 0.65));
    col = mix(col, vec3(0.65, 0.24, 1.0), uOverload * (0.55 + vMix * 0.35));
    col += (1.0 - smoothstep(0.0, 0.18, length(d))) * 0.28;
    float alpha = shape * vFade;
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: PointerLockControls;
  private scene = new THREE.Scene();
  private world: World;
  private container: HTMLElement;
  private glow = glowTexture();
  private circleTex = circleTexture();

  private buildings: BuildingRef[] = [];
  private buildingMeshes: THREE.InstancedMesh[] = [];
  private zoneVisuals = new Map<number, ZoneVisual>();
  private particles: Particle[] = [];
  private elementFXPool: ElementFXSlot[] = [];
  private rings: Ring[] = [];
  private lampBulbs: THREE.InstancedMesh | null = null;
  /** 夜间灯罩光晕（一个 Points）与地面光斑（一个 InstancedMesh），各一次 draw call。 */
  private lampGlowMesh: THREE.Points | null = null;
  private lampPoolMesh: THREE.InstancedMesh | null = null;
  /** 只给离玩家最近的几盏灯挂真实点光源，路灯总数再多也不增加灯光数量。 */
  private lampLights: THREE.PointLight[] = [];
  private lampLightRepair: number[] = [];
  private lampRepair: number[] = [];
  private lampLightAt = 0;
  private nightFactor = 0;
  private lastLampNight = -1;
  private storyRepairs: StoryRestoration = { east: 0, north: 0, central: 0 };
  private storyDropsMesh!: THREE.InstancedMesh;
  private storyMarkerColumns!: THREE.InstancedMesh;
  private storyMarkerDiscs!: THREE.InstancedMesh;
  private storyDropCapacity = 24;
  private storyMarkerCapacity = 8;
  private storyDropCount = 0;
  private storyMarkerCount = 0;
  private storyMatrix = new THREE.Matrix4();
  private storyPos = new THREE.Vector3();
  private storyScale = new THREE.Vector3();
  private storyQuat = new THREE.Quaternion();
  private storyEuler = new THREE.Euler();

  private circleGroup: THREE.Group;
  private circleMat: THREE.MeshBasicMaterial;
  private segLights: { sprite: THREE.Sprite; angle: number; on: boolean }[] = [];
  private circleVisible = false;

  private sky!: THREE.Mesh;
  private skyMat!: THREE.ShaderMaterial;

  private hand: THREE.Group | null = null;
  private fingerPivots: { prox: THREE.Group; med: THREE.Group }[] = [];
  private celestialT = -1;

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2(0, 0);
  private aimPoint = new THREE.Vector3(0, 0, 0);
  private aimValid = false;
  private aimDistance = Infinity;
  private rayTargets: THREE.Object3D[] = [];
  private groundMesh!: THREE.Mesh;

  private keys = new Set<string>();
  private bobPhase = 0;
  private shakeT = 0;
  private castElement: ElementId | null = null;
  private jumpOffset = 0;
  private verticalVelocity = 0;
  private grounded = true;

  bot = false;
  private lastT = performance.now();
  private tmpColor = new THREE.Color();
  private tmpLamp = new THREE.Color();
  // 帧率保护：DPR 过高或掉帧时按需降级（降 DPR、减粒子），保 60fps
  private dprCap: number;
  private perfAccum = 0; private perfFrames = 0; private lowQuality = false;
  /** 移动端渲染降级标记（仅影响渲染参数，不改变玩法逻辑）。 */
  private mobile: boolean;
  /** 粒子生成预算（0..1），移动端降到桌面端的约三分之一。 */
  private particleBudget: number;
  /** 远景楼体实例：移动端隐藏以按可视距离裁剪。 */
  private farBuildingMeshes: THREE.InstancedMesh[] = [];
  private cityDetails!: CityDetails;
  private npcView!: NpcView;
  private cityLifeView!: CityLifeView;
  private hazardView!: HazardView;
  private activityView!: ActivityView;
  private activities: CityActivities | null = null;
  private lastNpcs: NPC[] = [];
  private daylight: Daylight | null = null;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private ambient!: THREE.AmbientLight;
  private facadeMats: THREE.MeshStandardMaterial[] = [];
  private weatherPoints: THREE.Points | null = null;
  private weatherMat: THREE.ShaderMaterial | null = null;
  private weatherKind: string = 'clear';
  private skyState: SkyState | null = null;
  private waterMat: THREE.ShaderMaterial | null = null;
  private clockT = 0;
  /** 第三人称：相机退到角色身后，角色模型可见。 */
  private thirdPerson = false;
  private playerPos = new THREE.Vector3(0, 0, 0);
  private playerModel!: THREE.Group;
  private playerArms: THREE.Object3D[] = [];
  private playerLegs: THREE.Object3D[] = [];
  private playerBob = 0;
  private renderScale: number | 'auto' = 'auto';
  private traffic: Traffic | null = null;
  private emergency: Emergency | null = null;
  private hazardList: Hazard[] = [];
  private quality: RenderQuality = 'high';
  private targetFps = 60;
  /** 鼠标视角灵敏度（设置面板可调）。 */
  private lookSensitivity = 1;
  /** 高刷（>=165Hz 或不设限）时进入速度模式：分辨率可下探、隐藏远景楼体、粒子更省。 */
  private speedMode = false;
  private lastFps = 0;
  private lastBuildingSync = 0;
  private buildingIdle = true;
  private preferredDprCap = 2;
  /** 外部移动输入（移动端虚拟摇杆）：x 右、z 前，-1..1；与键盘合并为同一向量。 */
  readonly moveVector = { x: 0, z: 0 };

  constructor(el: HTMLElement, world: World, opts?: { mobile?: boolean }) {
    this.container = el;
    this.world = world;
    this.mobile = !!opts?.mobile;
    this.dprCap = Math.min(devicePixelRatio, this.mobile ? 1.25 : 2);
    this.particleBudget = this.mobile ? 0.34 : 1;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.dprCap);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    el.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1200);
    this.camera.position.set(0, WORLD.PLAYER_HEIGHT, 0);
    this.scene.add(this.camera);

    this.controls = new PointerLockControls(this.camera, this.renderer.domElement);
    this.controls.minPolarAngle = Math.PI / 2 - WORLD.PITCH_LIMIT;
    this.controls.maxPolarAngle = Math.PI / 2 + WORLD.PITCH_LIMIT;
    // 视角完全由下面的自绘逻辑接管：PointerLockControls 只负责指针锁定本身（isLocked / lock / unlock）。
    this.controls.pointerSpeed = 0;

    // 自绘鼠标视角：单帧位移做硬限幅。
    // PointerLockControls 自己监听的是 mousemove，而且不做任何过滤；系统手势、触控板惯性、
    // 重新锁定后的第一帧都可能给出 300~2000px 的 movementX，表现为「原地瞬间转向」。
    // 这里把每个事件限制在 LOOK_CLAMP 像素内（正常甩动远小于该值），异常尖峰直接削平。
    const LOOK_CLAMP = 110;
    const euler = new THREE.Euler();
    this.renderer.domElement.ownerDocument.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      const dx = Math.max(-LOOK_CLAMP, Math.min(LOOK_CLAMP, event.movementX || 0));
      const dy = Math.max(-LOOK_CLAMP, Math.min(LOOK_CLAMP, event.movementY || 0));
      if (!dx && !dy) return;
      const sens = 0.0018 * (this.lookSensitivity || 1);
      euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      const pitch = Math.max(-WORLD.PITCH_LIMIT, Math.min(WORLD.PITCH_LIMIT, euler.x - dy * sens));
      const yaw = euler.y - dx * sens;
      this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    }, true);

    this.buildSky();
    // 移动端缩短雾距：远景自然淡入雾中，配合远景楼体隐藏，降低 overdraw。
    this.scene.fog = new THREE.Fog(FOG_COLOR.getHex(), this.mobile ? 44 : 48, this.mobile ? 300 : 470);

    // 夕阳方向光 + 半球环境光（数值每帧由 Daylight 覆盖）
    const sun = new THREE.DirectionalLight(0xffb877, 1.15); sun.position.set(-140, 62, 90); this.scene.add(sun);
    this.sun = sun;
    const hemi = new THREE.HemisphereLight(0x8aa4d8, 0x1a1a22, 0.85); this.scene.add(hemi);
    this.hemi = hemi;
    const ambient = new THREE.AmbientLight(0x3c4a66, 0.65); this.scene.add(ambient);
    this.ambient = ambient;

    // 路灯真实光源：固定数量、常驻场景（只改强度与位置），避免运行时增删灯光触发着色器重编译。
    const lampLightCount = this.mobile ? 2 : 4;
    for (let i = 0; i < lampLightCount; i++) {
      const light = new THREE.PointLight(0xffc27a, 0, this.mobile ? 30 : 46, 2);
      light.position.set(0, 5.1, 0);
      this.scene.add(light);
      this.lampLights.push(light);
      this.lampLightRepair.push(1);
    }

    this.buildCity();
    this.buildStoryVisuals();
    this.cityDetails = new CityDetails(this.scene, this.world.city.buildings, this.mobile);
    this.npcView = new NpcView(this.scene);
    this.cityLifeView = new CityLifeView(this.scene);
    this.hazardView = new HazardView(this.scene);
    this.activityView = new ActivityView(this.scene);
    this.buildWeather();
    this.buildElementFXPool();
    this.setQuality(this.mobile ? 'medium' : 'high');
    this.circleGroup = new THREE.Group(); this.scene.add(this.circleGroup);
    const cgeo = new THREE.CircleGeometry(6, 64);
    this.circleMat = new THREE.MeshBasicMaterial({ map: this.circleTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const circle = new THREE.Mesh(cgeo, this.circleMat); circle.rotation.x = -Math.PI / 2; this.circleGroup.add(circle);
    this.buildHand();
    this.buildPlayer();

    this.resize();
  }

  private buildSky() {
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color('#0b1633') },
        horizon: { value: new THREE.Color('#e0894a') },
        bottom: { value: new THREE.Color('#241a2a') },
        sunDir: { value: new THREE.Vector3(-0.55, 0.14, 0.82).normalize() },
        sunColor: { value: new THREE.Color('#ffd9a0') },
        uNight: { value: 0 },
        uCloud: { value: 0.1 },
        uLightning: { value: 0 },
        uTime: { value: 0 },
        uDetail: { value: this.mobile ? 0 : 1 },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vDir;
        uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor;
        uniform float uNight; uniform float uCloud; uniform float uLightning; uniform float uTime; uniform float uDetail;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float noise3(vec3 x) {
          vec3 i = floor(x); vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          float n000 = hash(i), n100 = hash(i + vec3(1,0,0));
          float n010 = hash(i + vec3(0,1,0)), n110 = hash(i + vec3(1,1,0));
          float n001 = hash(i + vec3(0,0,1)), n101 = hash(i + vec3(1,0,1));
          float n011 = hash(i + vec3(0,1,1)), n111 = hash(i + vec3(1,1,1));
          return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
                     mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
        }

        void main() {
          vec3 dir = normalize(vDir);
          float hy = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizon, top, pow(hy, 0.55));
          col = mix(col, bottom, clamp(-dir.y * 2.5, 0.0, 1.0));

          vec3 sd = normalize(sunDir);
          float sdot = max(dot(dir, sd), 0.0);
          // 太阳 / 月亮本体 + 两层光晕
          col += sunColor * pow(sdot, 4200.0) * 3.0;
          col += sunColor * pow(sdot, 220.0) * 0.85;
          col += sunColor * pow(sdot, 9.0) * 0.2;
          col += sunColor * pow(sdot, 2.2) * 0.05 * (1.0 - hy);

          // 云层：三维噪声切片，随风缓慢漂移（薄、半透明，避免糊成一面白墙）
          if (uDetail > 0.5) {
            float t = uTime * 0.012;
            vec3 q = dir * 3.2 + vec3(t, 0.0, t * 0.55);
            float n = noise3(q) * 0.58 + noise3(q * 2.3) * 0.28 + noise3(q * 5.1) * 0.14;
            float band = smoothstep(0.0, 0.22, dir.y) * (1.0 - smoothstep(0.5, 0.98, dir.y));
            float coverage = smoothstep(0.56, 0.94, n + uCloud * 0.26) * uCloud * band;
            vec3 cloudCol = mix(vec3(0.42, 0.46, 0.56), sunColor, 0.26) * (1.0 - uNight * 0.8);
            col = mix(col, cloudCol, clamp(coverage, 0.0, 1.0) * 0.55);
          }

          // 星空：只在夜间、云少时出现，并缓慢闪烁
          if (uNight > 0.05) {
            float star = hash(floor(dir * 240.0));
            float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + star * 42.0);
            float mask = smoothstep(0.9986, 1.0, star) * smoothstep(0.02, 0.2, dir.y) * (1.0 - uCloud);
            col += vec3(0.86, 0.92, 1.0) * mask * twinkle * 1.7 * uNight;
          }

          col += vec3(0.72, 0.82, 1.0) * uLightning * 0.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), this.skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.buildSkyline();
  }

  /** 三层视差城市剪影：越远越淡。 */
  private buildSkyline() {
    const rnd = mulberry32(4242);
    const allLayers = [
      { r: 360, color: 0x141d2c, hMin: 26, hMax: 90, wMin: 14, wMax: 30, count: 70 },
      { r: 470, color: 0x1e2a42, hMin: 34, hMax: 120, wMin: 18, wMax: 40, count: 62 },
      { r: 610, color: 0x2b3a58, hMin: 40, hMax: 150, wMin: 24, wMax: 54, count: 54 },
    ];
    // 移动端只保留最近一层天际线，减少远景绘制。
    const layers = this.mobile ? allLayers.slice(0, 1) : allLayers;
    for (const L of layers) {
      const mat = new THREE.MeshBasicMaterial({ color: L.color, fog: false });
      const items: { x: number; y: number; z: number; sx: number; sy: number; rot: number }[] = [];
      for (let i = 0; i < L.count; i++) {
        const a = (i / L.count) * Math.PI * 2 + rnd() * 0.05;
        const rad = L.r + (rnd() - 0.5) * 40;
        const h = L.hMin + rnd() * (L.hMax - L.hMin);
        items.push({ x: Math.cos(a) * rad, y: h / 2, z: Math.sin(a) * rad, sx: L.wMin + rnd() * (L.wMax - L.wMin), sy: h, rot: a + Math.PI / 2 });
      }
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
      items.forEach((it, i) => { q.setFromEuler(e.set(0, it.rot, 0)); p.set(it.x, it.y, it.z); s.set(it.sx, it.sy, it.sx * 0.8); m.compose(p, q, s); mesh.setMatrixAt(i, m); });
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh);
    }
  }

  private buildCity() {
    const { buildings, lamps, billboards } = this.world.city;

    // ---- 地面：郊区草地 + 城区铺装（两层，草地在下） ----
    this.groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD.CITY_HALF * 2 + 80, WORLD.CITY_HALF * 2 + 80),
      new THREE.MeshStandardMaterial({ color: 0x2f4030, roughness: 1, metalness: 0 }),
    );
    this.groundMesh.rotation.x = -Math.PI / 2; this.groundMesh.position.y = -0.04; this.scene.add(this.groundMesh);

    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD.CORE_HALF * 2 + 40, WORLD.CORE_HALF * 2 + 40),
      new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.96, metalness: 0 }),
    );
    asphalt.rotation.x = -Math.PI / 2; asphalt.position.y = 0.01; this.scene.add(asphalt);

    // ---- 抬高的人行道（城区每街区一块） ----
    const CELL = 30, n = Math.floor((WORLD.CORE_HALF * 2) / CELL), start = -((n - 1) * CELL) / 2;
    const swMat = new THREE.MeshStandardMaterial({ map: sidewalkTexture(), roughness: 0.9, metalness: 0 });
    const sw = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.24, 1), swMat, n * n);
    {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
      let i = 0;
      for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) {
        p.set(start + ix * CELL, 0.12, start + iz * CELL); s.set(CELL - 10, 1, CELL - 10); m.compose(p, q, s); sw.setMatrixAt(i++, m);
      }
      sw.instanceMatrix.needsUpdate = true; this.scene.add(sw);
    }

    // ---- 车道虚线（沿街道中心线，只画城区） ----
    const laneTex = laneTexture();
    laneTex.repeat.set(1, (WORLD.CORE_HALF * 2) / 8);
    const laneMat = new THREE.MeshBasicMaterial({ map: laneTex, transparent: true, depthWrite: false, fog: true });
    const laneLen = WORLD.CORE_HALF * 2;
    for (let k = -4; k <= 4; k++) {
      const coord = k * 30;
      const alongZ = new THREE.Mesh(new THREE.PlaneGeometry(0.4, laneLen), laneMat);
      alongZ.rotation.x = -Math.PI / 2; alongZ.position.set(coord, 0.03, 0); this.scene.add(alongZ);
      const alongX = new THREE.Mesh(new THREE.PlaneGeometry(laneLen, 0.4), laneMat);
      alongX.rotation.x = -Math.PI / 2; alongX.position.set(0, 0.03, coord); this.scene.add(alongX);
    }

    this.buildLake();
    this.buildTrees();
    this.buildCamps();
    this.buildHills();
    this.buildMountains();
    this.buildOverpasses();
    this.buildUnderpasses();

    // ---- 楼体：InstancedMesh + 窗格纹理 ----
    // 按高度分 4 档（窗户密度随楼层数变化），每档 3 种配色变体；再按距原点距离拆近/远两组。
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const BANDS = [{ max: 18, cols: 5, rows: 6 }, { max: 40, cols: 6, rows: 12 }, { max: 85, cols: 7, rows: 22 }, { max: Infinity, cols: 8, rows: 42 }];
    const VARIANTS = 3;
    const bandOf = (h: number) => BANDS.findIndex((b) => h < b.max);
    const facades = BANDS.map((band, bi) => Array.from({ length: VARIANTS }, (_, v) => facadeTextures(11 + bi * 97 + v * 31, band.cols, band.rows)));
    const groups: Building[][] = Array.from({ length: BANDS.length * VARIANTS }, () => []);
    buildings.forEach((b, i) => {
      const bi = Math.max(0, bandOf(b.h));
      groups[bi * VARIANTS + ((b.variant ?? i) % VARIANTS)].push(b);
    });
    const FAR = 130;
    groups.forEach((list, g) => {
      const bi = Math.floor(g / VARIANTS), v = g % VARIANTS;
      const near = list.filter((b) => Math.hypot(b.x, b.z) < FAR);
      const far = list.filter((b) => Math.hypot(b.x, b.z) >= FAR);
      const mat = new THREE.MeshStandardMaterial({
        map: facades[bi][v].map, emissiveMap: facades[bi][v].emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.65,
        roughness: 0.82, metalness: 0.06,
      });
      this.facadeMats.push(mat);
      const makeMesh = (items: Building[], register: boolean) => {
        const mesh = new THREE.InstancedMesh(unitBox, mat, Math.max(1, items.length));
        mesh.count = items.length;
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
        items.forEach((b, i) => {
          p.set(b.x, b.h / 2, b.z); s.set(b.w, b.h, b.d); m.compose(p, q, s); mesh.setMatrixAt(i, m);
          // 楼体基色整体提亮：原来 0.25 左右的明度乘上深色贴图后接近纯黑，白天也看不出立面。
          const base = new THREE.Color(b.color).lerp(new THREE.Color(0xffffff), 0.42); mesh.setColorAt(i, base);
          if (register) this.buildings.push({ data: b, variant: g, index: i, base });
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        return mesh;
      };
      // 近组始终创建（即使为空也占住分组索引，保证 buildingMeshes[g] 对齐）。
      const nearMesh = makeMesh(near, true);
      this.scene.add(nearMesh); this.buildingMeshes.push(nearMesh);
      const farMesh = makeMesh(far, false);
      this.scene.add(farMesh); this.farBuildingMeshes.push(farMesh);
    });
    // 远景楼体在移动端也保留：雾距已经拉到 300m+，隐藏它们反而会让远处只剩一片糊的雾。
    // 需要极限帧率时由画质档位（quality）统一降级。

    // ---- 屋顶构件 / 底层店招与遮阳棚 ----
    const rnd = mulberry32(9091);
    const equip: Inst[] = [], antennas: Inst[] = [], towers: Inst[] = [], towerTops: Inst[] = [];
    const villaRoofs: Inst[] = [], mallBands: Inst[] = [];
    for (const b of buildings) {
      const roofY = b.h;
      // 设备箱
      if (rnd() < 0.85) {
        const w = 1.5 + rnd() * 2.5, hh = 0.8 + rnd() * 1.4, d = 1.5 + rnd() * 2.5;
        equip.push({ x: b.x + (rnd() - 0.5) * (b.w - 2), y: roofY + hh / 2, z: b.z + (rnd() - 0.5) * (b.d - 2), sx: w, sy: hh, sz: d, c: 0x2b323c });
      }
      // 天线
      if (rnd() < 0.5) {
        const hh = 4 + rnd() * 10;
        antennas.push({ x: b.x + (rnd() - 0.5) * (b.w - 1), y: roofY + hh / 2, z: b.z + (rnd() - 0.5) * (b.d - 1), sx: 0.12, sy: hh, sz: 0.12, c: 0x3a4250 });
      }
      // 水塔
      if (rnd() < 0.24) {
        const tx = b.x + (rnd() - 0.5) * (b.w - 3), tz = b.z + (rnd() - 0.5) * (b.d - 3), th = 3 + rnd() * 2;
        towers.push({ x: tx, y: roofY + th / 2, z: tz, sx: 2.4, sy: th, sz: 2.4, c: 0x3f4a58 });
        towerTops.push({ x: tx, y: roofY + th + 0.6, z: tz, sx: 2.6, sy: 1.2, sz: 2.6, c: 0x4a5666 });
      }
      // 别墅：四坡屋顶；商场：顶部一圈发光带，远看就是商业综合体
      if (b.tier === 'villa') {
        villaRoofs.push({ x: b.x, y: roofY + 1.3, z: b.z, sx: b.w * 0.62, sy: 2.8, sz: b.d * 0.62, c: 0x7c3b34 });
      } else if (b.tier === 'mall') {
        mallBands.push({ x: b.x, y: roofY - 1.8, z: b.z, sx: b.w * 1.04, sy: 2.2, sz: b.d * 1.04, c: [0xff7a3c, 0x6fd0ff, 0xffd05a, 0xff5c8a][Math.floor(rnd() * 4)] });
      }
    }
    const metalMat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.5, color: 0xffffff });
    this.addInstances(unitBox, metalMat, equip, true);
    this.addInstances(unitBox, metalMat, antennas, true);
    this.addInstances(new THREE.CylinderGeometry(0.5, 0.5, 1, 10), metalMat, towers, true);
    this.addInstances(new THREE.ConeGeometry(0.62, 1, 10), metalMat, towerTops, true);
    this.addInstances(new THREE.ConeGeometry(1, 1, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), villaRoofs, true);
    this.addInstances(unitBox, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.5 }), mallBands, true);

    // ---- 路灯：细杆 + 自发光球（沿人行道每边一盏） ----
    // 灯头朝马路一侧探出 1.1m，看起来像真的路灯，而不是一根杆顶一颗球。
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1c222c, roughness: 0.6, metalness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    const poles: Inst[] = [], arms: Inst[] = [], bulbs: Inst[] = [];
    for (const l of lamps) {
      // 灯头朝最近的街道中心线探出
      const nx = Math.round(l.x / 30) * 30, nz = Math.round(l.z / 30) * 30;
      const towardX = Math.abs(nx - l.x) > Math.abs(nz - l.z);
      const armX = towardX ? Math.sign(nx - l.x) * 0.85 : 0;
      const armZ = towardX ? 0 : Math.sign(nz - l.z) * 0.85;
      poles.push({ x: l.x, y: 2.6, z: l.z, sx: 1, sy: 5.2, sz: 1, c: 0x1c222c });
      arms.push({ x: l.x + armX * 0.5, y: 5.12, z: l.z + armZ * 0.5, sx: Math.abs(armX) || 0.12, sy: 0.12, sz: Math.abs(armZ) || 0.12, c: 0x1c222c });
      bulbs.push({ x: l.x + armX, y: 5.0, z: l.z + armZ, sx: 0.34, sy: 0.34, sz: 0.34, c: 0xffd28a });
    }
    this.addInstances(new THREE.CylinderGeometry(0.09, 0.11, 1, 6), poleMat, poles, false);
    this.addInstances(unitBox, poleMat, arms, false);
    this.lampBulbs = this.addInstances(new THREE.SphereGeometry(1, 10, 8), bulbMat, bulbs, true);
    this.buildLampNightVisuals(lamps);
    this.applyStoryRestoration();

    // ---- 广告牌：贴在立面上，带金属背板与边框，不再飘在半空 ----
    const boardAtlas = billboardAtlas();
    billboards.forEach((bb, i) => {
      const cols = 4, rows = 2;
      const cell = i % (cols * rows);
      const quad = new THREE.PlaneGeometry(bb.w, bb.h);
      const uv = quad.getAttribute('uv') as THREE.BufferAttribute;
      const cu = 1 / cols, cv = 1 / rows;
      const cx0 = (cell % cols) * cu, cy0 = 1 - (Math.floor(cell / cols) + 1) * cv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, cx0 + uv.getX(k) * cu, cy0 + uv.getY(k) * cv);
      uv.needsUpdate = true;
      const m = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({ map: boardAtlas, side: THREE.DoubleSide, fog: true }));
      m.position.set(bb.x, bb.y, bb.z); m.rotation.y = bb.rot; this.scene.add(m);
      const back = new THREE.Mesh(new THREE.BoxGeometry(bb.w + 0.3, bb.h + 0.3, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x1a1f28, roughness: 0.8, metalness: 0.2 }));
      back.position.set(bb.x - Math.sin(bb.rot) * 0.16, bb.y, bb.z - Math.cos(bb.rot) * 0.16);
      back.rotation.y = bb.rot; this.scene.add(back);
    });

    // ---- 空中连廊：商业区楼与楼之间的玻璃走廊 ----
    this.buildConnectors();

    this.rayTargets = [this.groundMesh, ...this.buildingMeshes, ...this.farBuildingMeshes];
  }

  /** 湖泊：程序化波纹水面 + 湖心岛（草地、石块、几棵树）。 */
  private buildLake() {
    const lake = this.world.city.lake;
    this.waterMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color('#0d3550') },
        uShallow: { value: new THREE.Color('#2f7fa5') },
        uSky: { value: new THREE.Color('#8fb6d8') },
        uSun: { value: new THREE.Color('#ffd9a0') },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vWorld;
        uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky; uniform vec3 uSun;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = clamp(length(p), 0.0, 1.0);
          float w1 = sin(vWorld.x * 0.55 + uTime * 1.4) * sin(vWorld.z * 0.42 - uTime * 1.1);
          float w2 = sin((vWorld.x + vWorld.z) * 0.23 + uTime * 0.7);
          float ripple = w1 * 0.6 + w2 * 0.4;
          vec3 col = mix(uDeep, uShallow, 0.35 + 0.3 * ripple);
          col = mix(col, uSky, pow(1.0 - r, 2.2) * 0.45);
          col += uSun * pow(max(0.0, ripple), 6.0) * 0.35;
          float alpha = 0.88 + 0.06 * ripple;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const water = new THREE.Mesh(new THREE.CircleGeometry(lake.r, 72), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(lake.x, 0.14, lake.z);
    this.scene.add(water);

    // 湖岸沙滩：比水面略低的沙环，避免水边出现硬边
    const shore = new THREE.Mesh(
      new THREE.RingGeometry(lake.r - 0.6, lake.r + 5, 64),
      new THREE.MeshStandardMaterial({ color: 0x6b6350, roughness: 1, metalness: 0 }),
    );
    shore.rotation.x = -Math.PI / 2;
    shore.position.set(lake.x, 0.05, lake.z);
    this.scene.add(shore);

    // 湖心岛
    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(lake.islandR, lake.islandR * 1.08, 0.9, 28),
      new THREE.MeshStandardMaterial({ color: 0x35543a, roughness: 1, metalness: 0 }),
    );
    island.position.set(lake.x, 0.42, lake.z);
    this.scene.add(island);
    // 岛上的小亭子
    const pav = new THREE.Group();
    const pavMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c2, roughness: 0.8 });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x9c4a3c, roughness: 0.8 }));
    roof.position.y = 3.4; pav.add(roof);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.4, 6), pavMat);
      post.position.set(Math.cos(a) * 2.2, 1.2, Math.sin(a) * 2.2);
      pav.add(post);
    }
    pav.position.set(lake.x + 2, 0.85, lake.z - 1.5);
    this.scene.add(pav);
  }

  /** 绿化：行道树（松 / 阔叶）+ 路缘灌木绿篱。 */
  private buildTrees() {
    const trees = this.world.city.trees;
    if (!trees.length) return;
    const pine = trees.filter((t) => t.kind === 'pine');
    const round = trees.filter((t) => t.kind === 'round');
    const bush = trees.filter((t) => t.kind === 'bush');
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x54402f, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const trunks: Inst[] = [];
    for (const t of pine.concat(round)) trunks.push({ x: t.x, y: 1.1 * t.s, z: t.z, sx: 0.28 * t.s, sy: 2.2 * t.s, sz: 0.28 * t.s, c: 0x4c3a2b });
    if (trunks.length) this.addInstances(new THREE.CylinderGeometry(0.5, 0.65, 1, 6), trunkMat, trunks, true);
    this.addInstances(new THREE.ConeGeometry(1.5, 5.4, 7), leafMat, pine.map((t) => ({
      x: t.x, y: 4.7 * t.s, z: t.z, sx: t.s, sy: t.s, sz: t.s, c: 0x2f5a3c,
    })), true);
    this.addInstances(new THREE.IcosahedronGeometry(1.7, 1), leafMat, round.map((t) => ({
      x: t.x, y: 2.2 * t.s + 1.1 * t.s, z: t.z, sx: t.s * 1.1, sy: t.s * 0.95, sz: t.s * 1.1, c: 0x3f6b3d,
    })), true);
    this.addInstances(new THREE.IcosahedronGeometry(1.1, 0), leafMat, bush.map((t) => ({
      x: t.x, y: 0.5 * t.s, z: t.z, sx: t.s * 1.5, sy: t.s * 0.75, sz: t.s * 1.5, c: 0x35603a,
    })), true);
  }

  /** 公园里的小山丘：压扁的球体 + 顶部树冠色。 */
  private buildHills() {
    const hills = this.world.city.hills;
    if (!hills.length) return;
    const hills2: Inst[] = [], caps: Inst[] = [];
    for (const h of hills) {
      hills2.push({ x: h.x, y: 0, z: h.z, sx: h.r, sy: h.h, sz: h.r, c: 0x3e6b41 });
      caps.push({ x: h.x + h.r * 0.2, y: h.h * 0.62, z: h.z - h.r * 0.15, sx: h.r * 0.42, sy: h.h * 0.45, sz: h.r * 0.42, c: 0x4b7d47 });
    }
    this.addInstances(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), hills2, true);
    this.addInstances(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), caps, true);
  }

  /** 地图外的大山：远景圆锥，山顶覆雪，作为城市天际线的背景。 */
  private buildMountains() {
    const mountains = this.world.city.mountains;
    if (!mountains.length) return;
    const rock: Inst[] = [], snow: Inst[] = [];
    for (const m of mountains) {
      rock.push({ x: m.x, y: m.h / 2, z: m.z, sx: m.r, sy: m.h, sz: m.r, c: 0x424c52 });
      snow.push({ x: m.x, y: m.h * 0.82, z: m.z, sx: m.r * 0.42, sy: m.h * 0.36, sz: m.r * 0.42, c: 0xe9f2f8 });
    }
    this.addInstances(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), rock, true);
    this.addInstances(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), snow, true);
  }

  /**
   * 空中连廊：商业区相邻两栋楼之间架一条封闭玻璃走廊（香港式连体楼）。
   * 走廊两端各嵌进楼体 1m，中间悬空，下面有细钢索吊挂，夜里透出暖光。
   */
  private buildConnectors() {
    const list = this.world.city.connectors;
    if (!list.length) return;
    const glass: Inst[] = [], floors: Inst[] = [], frames: Inst[] = [];
    for (const c of list) {
      const H = 3.0, W = c.w;
      const along = c.axis === 'x';
      glass.push({ x: c.x, y: c.y, z: c.z, sx: along ? c.len : W, sy: H, sz: along ? W : c.len, c: 0x6d8296 });
      floors.push({ x: c.x, y: c.y - H / 2, z: c.z, sx: along ? c.len : W + 0.3, sy: 0.26, sz: along ? W + 0.3 : c.len, c: 0x3a4552 });
      // 两端与中间的框：把玻璃分成几段，看起来像连廊而不是一根管子
      for (const t of [-0.5, -0.17, 0.17, 0.5]) {
        frames.push({
          x: c.x + (along ? c.len * t : 0), y: c.y, z: c.z + (along ? 0 : c.len * t),
          sx: along ? 0.2 : W + 0.12, sy: H + 0.15, sz: along ? W + 0.12 : 0.2, c: 0x2b3440,
        });
      }
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.addInstances(box, new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.3, metalness: 0.35, transparent: true, opacity: 0.5,
      emissive: 0x16303f, emissiveIntensity: 0.35,
    }), glass, true);
    this.addInstances(box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.3 }), floors, true);
    this.addInstances(box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4 }), frames, true);
  }

  /**
   * 人行天桥：在街区中段横跨街道，桥面高 6.3m，两端沿人行道下行台阶。
   * 只做视觉，不参与碰撞；桥面落在人行道 2~3m 的范围内，不会切进楼体。
   */
  private buildOverpasses() {
    const list = this.world.city.overpasses;
    if (!list.length) return;
    const deck: Inst[] = [], rails: Inst[] = [], steps: Inst[] = [], posts: Inst[] = [];
    const Y = 5.4, WIDE = 2.8, HALF = 7.4;
    for (const o of list) {
      const along = o.axis === 'z';
      const span = HALF * 2;
      deck.push({ x: o.x, y: Y, z: o.z, sx: along ? WIDE : span, sy: 0.42, sz: along ? span : WIDE, c: 0x717b86 });
      for (const side of [-1, 1]) {
        // 护栏：低矮的混凝土侧墙 + 一条细扶手，夜里不再是一整片发光板
        rails.push({
          x: o.x + (along ? side * WIDE / 2 : 0), y: Y + 0.55, z: o.z + (along ? 0 : side * WIDE / 2),
          sx: along ? 0.1 : span, sy: 0.9, sz: along ? span : 0.1, c: 0x5c6672,
        });
      }
      // 两端台阶：沿人行道（与马路平行）下行，不占用车道
      for (const end of [-1, 1]) {
        for (let k = 0; k < 12; k++) {
          const t = (k + 1) / 12;
          const stepH = Y * (1 - t) + 0.24;
          const walk = WIDE / 2 + 0.4 + k * 0.46;
          steps.push({
            x: o.x + (along ? walk : end * (HALF - 0.9)),
            y: stepH / 2,
            z: o.z + (along ? end * (HALF - 0.9) : walk),
            sx: along ? 0.5 : 1.7, sy: stepH, sz: along ? 1.7 : 0.5, c: 0x848e9a,
          });
        }
      }
      // 桥墩：立在两侧人行道上
      for (const side of [-1, 1]) {
        posts.push({
          x: o.x + (along ? 0 : side * (HALF - 1.4)), y: Y / 2, z: o.z + (along ? side * (HALF - 1.4) : 0),
          sx: 0.5, sy: Y, sz: 0.5, c: 0x59636e,
        });
      }
    }
    const concrete = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.12 });
    const bridgeBox = new THREE.BoxGeometry(1, 1, 1);
    this.addInstances(bridgeBox, concrete, deck, true);
    this.addInstances(bridgeBox, concrete, steps, true);
    this.addInstances(bridgeBox, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), posts, true);
    this.addInstances(bridgeBox, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x2a8fd0, emissiveIntensity: 0.9, roughness: 0.5 }), rails, true);
  }

  /**
   * 地下商场入口：地上是玻璃雨棚 + 下行扶梯 + 霓虹招牌。
   * 用一块下沉的暗色井口表现「往下走」，配合发光扶手，晚上一眼可见。
   */
  private buildUnderpasses() {
    const list = this.world.city.underpasses;
    if (!list.length) return;
    const pitMat = new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.9 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b3441, roughness: 0.5, metalness: 0.4 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x7ff0ff, fog: true });
    const signMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    // 招牌贴图：青底白字的「地下商场 / UNDERGROUND MALL」，夜里自发光
    const signCanvas = canvas(512, 128);
    signCanvas.g.fillStyle = '#0b2430'; signCanvas.g.fillRect(0, 0, 512, 128);
    signCanvas.g.strokeStyle = '#5fe3ff'; signCanvas.g.lineWidth = 8;
    signCanvas.g.strokeRect(6, 6, 500, 116);
    signCanvas.g.fillStyle = '#d9fbff';
    signCanvas.g.font = '700 62px system-ui, sans-serif';
    signCanvas.g.textAlign = 'center'; signCanvas.g.textBaseline = 'middle';
    signCanvas.g.fillText('地下商场', 256, 52);
    signCanvas.g.font = '600 26px system-ui, sans-serif';
    signCanvas.g.fillStyle = '#7fe6ff';
    signCanvas.g.fillText('UNDERGROUND MALL', 256, 98);
    signMat.map = new THREE.CanvasTexture(signCanvas.c);
    signMat.needsUpdate = true;
    for (const u of list) {
      // 下沉井口
      const pit = new THREE.Mesh(new THREE.BoxGeometry(9, 3.6, 5.4), pitMat);
      pit.position.set(u.x, -1.7, u.z); pit.rotation.y = u.rot; this.scene.add(pit);
      // 井口四周的框
      const frame = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.4, 6), frameMat);
      frame.position.set(u.x, 0.15, u.z); frame.rotation.y = u.rot; this.scene.add(frame);
      // 扶梯（倾斜的发光条 + 台阶）
      for (let i = 0; i < 9; i++) {
        const t = i / 9;
        const step = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 0.7), i % 2 ? glowMat : frameMat);
        const along = -3.4 + t * 6.8;
        step.position.set(u.x + Math.cos(u.rot) * along, 0.1 - t * 2.6, u.z + Math.sin(u.rot) * along);
        step.rotation.y = u.rot;
        this.scene.add(step);
      }
      // 玻璃雨棚立柱 + 招牌
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 6), frameMat);
      post.position.set(u.x + Math.cos(u.rot + Math.PI / 2) * 4.2, 2.6, u.z + Math.sin(u.rot + Math.PI / 2) * 4.2);
      this.scene.add(post);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.5), signMat);
      sign.position.set(post.position.x, 5.2, post.position.z);
      sign.rotation.y = u.rot + Math.PI / 2;
      this.scene.add(sign);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0x6fe0ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.75 }));
      glow.position.set(u.x, 1.2, u.z); glow.scale.set(12, 8, 1); this.scene.add(glow);
    }
  }

  /** 野营地：帐篷 + 营火（火的辉光由 hazard/粒子系统负责闪烁）。 */
  private buildCamps() {
    const camps = this.world.city.campsites;
    if (!camps.length) return;
    const tent: Inst[] = [], logs: Inst[] = [];
    for (const c of camps) {
      for (let i = 0; i < 2; i++) {
        tent.push({ x: c.x + (i === 0 ? -4 : 4.5), y: 1.15, z: c.z + (i === 0 ? 2.5 : -2), sx: 2.6, sy: 2.3, sz: 2.6, c: i === 0 ? 0xc2703f : 0x3f6e7a });
      }
      logs.push({ x: c.x, y: 0.16, z: c.z, sx: 1.5, sy: 0.3, sz: 1.5, c: 0x4a3a2a });
      const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff9840, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85 }));
      fire.position.set(c.x, 0.85, c.z); fire.scale.set(4.4, 4.4, 1);
      this.scene.add(fire);
    }
    this.addInstances(new THREE.ConeGeometry(1.6, 2.3, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), tent, true);
    this.addInstances(new THREE.CylinderGeometry(1, 1.25, 1, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), logs, true);
  }

  private addInstances(geo: THREE.BufferGeometry, mat: THREE.Material, items: Inst[], withColor: boolean) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    items.forEach((it, i) => {
      p.set(it.x, it.y, it.z); s.set(it.sx, it.sy, it.sz); m.compose(p, q, s); mesh.setMatrixAt(i, m);
      if (withColor && it.c !== undefined) mesh.setColorAt(i, new THREE.Color(it.c));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** 剧情掉落 / 标记均预建 InstancedMesh；同步只改写少量实例矩阵和颜色。 */
  private buildStoryVisuals() {
    this.storyDropCapacity = this.mobile ? 12 : 24;
    this.storyMarkerCapacity = this.mobile ? 4 : 8;
    const prepare = (mesh: THREE.InstancedMesh) => {
      mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(mesh);
    };
    this.storyDropsMesh = new THREE.InstancedMesh(
      new THREE.TorusGeometry(0.44, 0.085, 5, 6),
      new THREE.MeshStandardMaterial({ color: 0xffcf58, emissive: 0x8a4c08, emissiveIntensity: 0.9, metalness: 0.65, roughness: 0.28 }),
      this.storyDropCapacity,
    );
    prepare(this.storyDropsMesh);

    this.storyMarkerColumns = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.7, 1.25, 1, 12, 1, true),
      new THREE.MeshBasicMaterial({ map: beamTexture(), color: 0xffffff, transparent: true, opacity: 0.58, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }),
      this.storyMarkerCapacity,
    );
    this.storyMarkerDiscs = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.58, 1, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }),
      this.storyMarkerCapacity,
    );
    prepare(this.storyMarkerColumns); prepare(this.storyMarkerDiscs);
    this.storyMarkerColumns.renderOrder = 2; this.storyMarkerDiscs.renderOrder = 2;
    for (let i = 0; i < this.storyMarkerCapacity; i++) {
      this.storyMarkerColumns.setColorAt(i, this.tmpColor.setHex(0xffffff));
      this.storyMarkerDiscs.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    if (this.storyMarkerColumns.instanceColor) this.storyMarkerColumns.instanceColor.needsUpdate = true;
    if (this.storyMarkerDiscs.instanceColor) this.storyMarkerDiscs.instanceColor.needsUpdate = true;
  }

  /** 立方体巨手：掌 + 四指（三节）+ 拇指。 */
  private buildHand() {
    const hand = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x5a7ab0, roughness: 0.5, metalness: 0.3, emissive: 0x0a1830, emissiveIntensity: 0.8, transparent: true, opacity: 1 });
    const edge = new THREE.LineBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 1 });
    const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), edge); e.position.copy(m.position); parent.add(e); return m;
    };
    addBox(hand, 3.6, 1.0, 3.6, 0, 0.5, 0);
    const xs = [-1.8, -0.6, 0.6, 1.8], lens = [1.8, 2.0, 1.9, 1.6];
    for (let i = 0; i < 4; i++) {
      const prox = new THREE.Group(); prox.position.set(xs[i], 1.0, 1.8); hand.add(prox);
      addBox(prox, 1.05, 1.05, lens[i], 0, 0, lens[i] / 2);
      const med = new THREE.Group(); med.position.set(0, 0, lens[i]); prox.add(med);
      const l2 = lens[i] * 0.82;
      addBox(med, 0.98, 0.98, l2, 0, 0, l2 / 2);
      addBox(med, 0.88, 0.88, lens[i] * 0.65, 0, 0, l2 + lens[i] * 0.32);
      this.fingerPivots.push({ prox, med });
    }
    hand.visible = false; hand.position.y = 80; this.scene.add(hand);
    this.hand = hand;
  }

  /** 玩家角色模型：第三人称时可见，附带行走摆动与施法抬手的动画。 */
  private buildPlayer() {
    const g = new THREE.Group();
    const robeMat = new THREE.MeshStandardMaterial({ color: 0x3b4f74, roughness: 0.72, metalness: 0.12, emissive: 0x0d1830, emissiveIntensity: 0.6 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd9c78a, roughness: 0.45, metalness: 0.35, emissive: 0x2a2410, emissiveIntensity: 0.5 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0b48f, roughness: 0.85 });
    const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.47, 1.12, 10), robeMat);
    robe.position.y = 1.02; g.add(robe);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 10), trimMat);
    belt.position.y = 1.06; g.add(belt);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.5, 0.3), robeMat);
    chest.position.y = 1.56; g.add(chest);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), skinMat);
    head.position.y = 1.92; g.add(head);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.34, 10), robeMat);
    hood.position.y = 2.07; g.add(hood);
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      const pivot = new THREE.Group();
      pivot.position.set(sign * 0.33, 1.72, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.62, 0.15), robeMat);
      arm.position.y = -0.31; pivot.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), skinMat);
      hand.position.y = -0.66; pivot.add(hand);
      g.add(pivot); this.playerArms.push(pivot);
    }
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      const pivot = new THREE.Group();
      pivot.position.set(sign * 0.14, 0.82, 0);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.8, 0.2), new THREE.MeshStandardMaterial({ color: 0x2b3348, roughness: 0.9 }));
      leg.position.y = -0.4; pivot.add(leg);
      g.add(pivot); this.playerLegs.push(pivot);
    }
    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.9), trimMat);
    scarf.position.set(0, 1.74, 0.52); scarf.rotation.x = 0.35; g.add(scarf);
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0x7fc4ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.16 }));
    aura.position.set(0, 0.08, 0); aura.scale.set(1.6, 0.6, 1); g.add(aura);

    g.visible = false;
    g.position.set(0, 0, 0);
    this.scene.add(g);
    this.playerModel = g;
  }

  /** 第三人称开 / 关。开启时把当前相机位置当作角色位置，避免角色瞬移。 */
  setThirdPerson(on: boolean) {
    if (on === this.thirdPerson) return;
    if (on) this.playerPos.set(this.camera.position.x, 0, this.camera.position.z);
    else this.playerPos.set(this.camera.position.x, 0, this.camera.position.z);
    this.thirdPerson = on;
    this.playerModel.visible = on;
  }
  toggleThirdPerson(): boolean { this.setThirdPerson(!this.thirdPerson); return this.thirdPerson; }
  isThirdPerson(): boolean { return this.thirdPerson; }
  /** 角色所在位置（第三人称时相机在其身后）。 */
  getPlayerPosition(): { x: number; z: number } {
    return this.thirdPerson ? { x: this.playerPos.x, z: this.playerPos.z } : { x: this.camera.position.x, z: this.camera.position.z };
  }

  /** 附近的市民向玩家致敬（击败怪物后调用）。 */
  saluteAround(x: number, z: number) {
    this.npcView.saluteNear(this.lastNpcs, x, z, performance.now(), 30);
  }
  /** 正在致敬的市民数量（验收用）。 */
  saluteCount(): number { return this.npcView.saluteCount(performance.now()); }
  setActivities(activities: CityActivities) { this.activities = activities; }
  syncActivities(now: number) {
    if (!this.activities) return;
    this.activityView.sync(this.activities.actors, now, this.camera, this.mobile);
  }

  setQuality(q: RenderQuality) {
    this.quality = q;
    this.particleBudget = q === 'low' ? 0.25 : q === 'medium' ? 0.6 : 1;
    this.lowQuality = q === 'low';
    this.applyFarVisibility();
    this.cityDetails?.setQuality(q);
    if (this.renderScale === 'auto') {
      this.preferredDprCap = Math.min(devicePixelRatio, q === 'low' ? 1 : q === 'medium' ? (this.mobile ? 1.25 : 1.5) : 2);
    }
    this.dprCap = this.preferredDprCap;
    this.renderer.setPixelRatio(this.dprCap); this.resize();
  }
  /** 远景楼体：只在低画质下隐藏（雾里也看不出来）。速度模式不再隐藏，否则远处的高楼会整片消失。 */
  private applyFarVisibility() {
    const show = this.quality !== 'low';
    for (const m of this.farBuildingMeshes) m.visible = show;
  }
  /** 渲染性能快照（调试 / 验收用）。 */
  getPerf() {
    return {
      fpsTarget: this.targetFps,
      fps: Math.round(this.lastFps),
      dpr: this.dprCap,
      speedMode: this.speedMode,
      quality: this.quality,
    };
  }
  /** 术式粒子池快照：pooled 为可立即复用的空闲 Points 数。 */
  getElementFXStats(): ElementFXStats {
    let active = 0, count = 0;
    for (const slot of this.elementFXPool) if (slot.active) { active++; count += slot.count; }
    return { active, pooled: this.elementFXPool.length - active, count, drawCalls: active };
  }
  /** 剧情分区修复度只在数值变化时更新灯泡实例颜色，不进入逐帧楼体/路灯遍历。 */
  setStoryRestoration(repairs: StoryRestoration) {
    const next = {
      east: Math.max(0, Math.min(100, repairs.east)),
      north: Math.max(0, Math.min(100, repairs.north)),
      central: Math.max(0, Math.min(100, repairs.central)),
    };
    const old = this.storyRepairs;
    if (next.east === old.east && next.north === old.north && next.central === old.central) return;
    this.storyRepairs = next;
    this.applyStoryRestoration();
  }
  getStoryRestoration(): StoryRestoration { return { ...this.storyRepairs }; }
  /** 单盏路灯所属分区的修复度（沿用原剧情分区规则）。 */
  private repairOfLamp(lamp: Lamp): number {
    const inCore = Math.abs(lamp.x) <= WORLD.CORE_HALF && Math.abs(lamp.z) <= WORLD.CORE_HALF;
    return lamp.x > 30 ? this.storyRepairs.east : lamp.z < -30 ? this.storyRepairs.north : inCore ? this.storyRepairs.central : 100;
  }

  /**
   * 路灯夜间表现全部预建：灯罩光晕一个 Points、地面光斑一个 InstancedMesh。
   * 亮灭由夜间系数（0 = 白天、1 = 深夜）统一插值，黄昏自动开灯、清晨自动关灯。
   */
  private buildLampNightVisuals(lamps: Lamp[]) {
    const positions = new Float32Array(lamps.length * 3);
    const colors = new Float32Array(lamps.length * 3);
    lamps.forEach((lamp, i) => {
      positions[i * 3] = lamp.x; positions[i * 3 + 1] = 5.3; positions[i * 3 + 2] = lamp.z;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const glowMat = new THREE.PointsMaterial({
      size: this.mobile ? 5.2 : 6.4, map: this.glow, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, vertexColors: true, sizeAttenuation: true, fog: true,
    });
    const glow = new THREE.Points(geo, glowMat);
    glow.name = 'lamp-glow';
    glow.frustumCulled = false; glow.visible = false;
    this.scene.add(glow);
    this.lampGlowMesh = glow;

    const poolMat = new THREE.MeshBasicMaterial({
      map: this.glow, color: 0xffffff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
    });
    const pools = new THREE.InstancedMesh(new THREE.CircleGeometry(this.mobile ? 6.4 : 8, 20), poolMat, lamps.length);
    pools.name = 'lamp-pools';
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    lamps.forEach((lamp, i) => { p.set(lamp.x, 0.26, lamp.z); m.compose(p, q, s); pools.setMatrixAt(i, m); });
    pools.instanceMatrix.needsUpdate = true;
    pools.frustumCulled = false; pools.visible = false;
    this.scene.add(pools);
    this.lampPoolMesh = pools;
  }

  /** 修复度 + 夜间系数决定灯泡、光晕、地面光斑颜色；只在修复度或夜间系数变化时调用。 */
  private applyStoryRestoration() {
    const lamps = this.world.city.lamps;
    if (!this.lampBulbs) return;
    this.lampRepair = lamps.map((lamp) => this.repairOfLamp(lamp));
    const night = this.nightFactor;
    const glowColors = this.lampGlowMesh?.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    for (let i = 0; i < lamps.length; i++) {
      const repair = this.lampRepair[i] / 100;
      const warm = this.tmpLamp.copy(STORY_LAMP_ON_DIM).lerp(STORY_LAMP_ON_WARM, repair);
      // 灯泡：白天是灰玻璃，夜里按修复度点亮成暖黄。
      this.lampBulbs.setColorAt(i, this.tmpColor.copy(LAMP_OFF).lerp(warm, night));
      // 光晕与地面光斑用加色混合，颜色越亮越显眼，因此把修复度直接烘进颜色。
      const k = 0.7 + 0.3 * repair;
      glowColors?.setXYZ(i, warm.r * k, warm.g * k, warm.b * k);
      this.lampPoolMesh?.setColorAt(i, this.tmpColor.setRGB(warm.r * k, warm.g * k, warm.b * k));
    }
    if (this.lampBulbs.instanceColor) this.lampBulbs.instanceColor.needsUpdate = true;
    if (glowColors) glowColors.needsUpdate = true;
    if (this.lampPoolMesh?.instanceColor) this.lampPoolMesh.instanceColor.needsUpdate = true;
  }

  /** 路灯开关：光晕与地面光斑随夜色淡入；最近的几盏灯挂真实点光源，灯再多也只增加固定灯光数。 */
  private updateLampNight(now: number) {
    const night = this.nightFactor;
    const on = night > 0.02;
    if (this.lampGlowMesh) {
      (this.lampGlowMesh.material as THREE.PointsMaterial).opacity = night;
      this.lampGlowMesh.visible = on;
    }
    if (this.lampPoolMesh) {
      (this.lampPoolMesh.material as THREE.MeshBasicMaterial).opacity = night * 0.95;
      this.lampPoolMesh.visible = on;
    }

    const lamps = this.world.city.lamps;
    if (on && lamps.length && now - this.lampLightAt > 300) {
      this.lampLightAt = now;
      const cam = this.camera.position;
      const nearest = lamps
        .map((lamp, index) => ({ index, d: (lamp.x - cam.x) ** 2 + (lamp.z - cam.z) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, this.lampLights.length);
      this.lampLights.forEach((light, i) => {
        const pick = nearest[i];
        if (!pick) return;
        const lamp = lamps[pick.index];
        light.position.set(lamp.x, 5.1, lamp.z);
        this.lampLightRepair[i] = (this.lampRepair[pick.index] ?? 100) / 100;
      });
    }
    this.lampLights.forEach((light, i) => {
      light.intensity = on ? night * (0.55 + 0.45 * this.lampLightRepair[i]) * LAMP_LIGHT_INTENSITY : 0;
    });
  }
  /** 分辨率档位：'auto' 跟随画质自适应，1 / 1.5 / 2 为固定像素比（2 即 2K/4K 清晰度优先）。 */
  setRenderScale(scale: number | 'auto') {
    this.renderScale = scale;
    if (scale === 'auto') { this.setQuality(this.quality); return; }
    this.preferredDprCap = Math.max(1, Math.min(2.5, scale));
    this.dprCap = this.preferredDprCap;
    this.renderer.setPixelRatio(this.dprCap); this.resize();
  }
  setTargetFps(fps: number) {
    this.targetFps = fps;
    // 不设限或 >=165Hz：玩家要的是高刷，优先保帧率而不是远景细节。
    this.speedMode = fps === 0 || fps >= 165;
    this.applyFarVisibility();
    this.resize();
  }
  setSensitivity(value: number) { this.lookSensitivity = value; this.controls.pointerSpeed = 0; }
  syncNPCs(npcs: NPC[], now: number) {
    this.lastNpcs = npcs;
    this.npcView.sync(npcs, now, this.camera, this.mobile);
  }
  /** 金色印纹掉落：单个实例网格，按玩家距离裁剪并限制数量。 */
  syncStoryDrops(drops: StoryDrop[], now: number) {
    const player = this.getPlayerPosition(), maxDistance = this.mobile ? 60 : 95;
    let count = 0;
    for (const drop of drops) {
      if (count >= this.storyDropCapacity) break;
      const dx = drop.x - player.x, dz = drop.z - player.z;
      if (dx * dx + dz * dz > maxDistance * maxDistance) continue;
      const phase = now * 0.0018 + count * 0.73;
      const size = 0.78 + Math.min(100, Math.max(0, drop.amount)) * 0.0035;
      this.storyPos.set(drop.x, 0.9 + Math.sin(phase * 1.4) * 0.18, drop.z);
      this.storyQuat.setFromEuler(this.storyEuler.set(Math.sin(phase * 0.7) * 0.3, phase, Math.sin(phase) * 0.18));
      this.storyScale.setScalar(size);
      this.storyMatrix.compose(this.storyPos, this.storyQuat, this.storyScale);
      this.storyDropsMesh.setMatrixAt(count++, this.storyMatrix);
    }
    this.storyDropCount = count;
    this.storyDropsMesh.count = count; this.storyDropsMesh.visible = count > 0;
    if (count) this.storyDropsMesh.instanceMatrix.needsUpdate = true;
  }
  /** 当前剧情事件：同一批实例同时绘制光柱与地面印纹，材质只创建一次。 */
  syncStoryMarkers(markers: StoryMarker[], now: number) {
    const player = this.getPlayerPosition(), maxDistance = this.mobile ? 85 : 150;
    let count = 0;
    for (const marker of markers) {
      if (count >= this.storyMarkerCapacity) break;
      const dx = marker.x - player.x, dz = marker.z - player.z;
      if (dx * dx + dz * dz > maxDistance * maxDistance) continue;
      const phase = now * 0.002 + count * 0.91, pulse = 0.5 + Math.sin(phase * 1.7) * 0.5;
      this.storyPos.set(marker.x, 4.2 + pulse * 0.3, marker.z);
      this.storyQuat.identity(); this.storyScale.set(1.05 + pulse * 0.16, 8 + pulse * 0.8, 1.05 + pulse * 0.16);
      this.storyMatrix.compose(this.storyPos, this.storyQuat, this.storyScale);
      this.storyMarkerColumns.setMatrixAt(count, this.storyMatrix);

      this.storyPos.y = 0.12;
      this.storyQuat.setFromEuler(this.storyEuler.set(-Math.PI / 2, 0, phase * 0.45));
      this.storyScale.setScalar(1.9 + pulse * 0.35);
      this.storyMatrix.compose(this.storyPos, this.storyQuat, this.storyScale);
      this.storyMarkerDiscs.setMatrixAt(count, this.storyMatrix);
      this.storyMarkerColumns.setColorAt(count, this.tmpColor.setHex(marker.color ?? 0x8fd8ff));
      this.storyMarkerDiscs.setColorAt(count, this.tmpColor);
      count++;
    }
    this.storyMarkerCount = count;
    for (const mesh of [this.storyMarkerColumns, this.storyMarkerDiscs]) {
      mesh.count = count; mesh.visible = count > 0;
      if (count) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
    }
  }
  getStoryVisualStats(): StoryVisualStats {
    return { drops: this.storyDropCount, markers: this.storyMarkerCount, drawCalls: (this.storyDropCount ? 1 : 0) + (this.storyMarkerCount ? 2 : 0) };
  }
  attachDaylight(daylight: Daylight) { this.daylight = daylight; }
  setCityLife(traffic: Traffic, emergency: Emergency) { this.traffic = traffic; this.emergency = emergency; }
  setHazards(hazards: Hazard[]) { this.hazardList = hazards; }
  syncCityLife(now: number) {
    if (!this.traffic) return;
    this.cityLifeView.sync(this.traffic.vehicles, this.emergency?.responders ?? [], now, this.camera, this.mobile);
  }
  syncHazards(now: number) { this.hazardView.sync(this.hazardList, now, this.mobile); }
  /** 警察开枪：枪口闪光 + 目标处命中环。 */
  policeShot(x: number, z: number, tx: number, tz: number) {
    this.spawnRing(x, z, 1.6, 0xfff2b0, 0.3);
    this.spawnRing(tx, tz, 2.6, 0xffd166, 0.45);
    for (let i = 0; i < 5; i++) this.spawnParticle(tx, 1 + Math.random() * 1.2, tz, 0xffe066, 1.2);
  }
  /** 消防水柱。 */
  sprayWater(x: number, z: number) {
    this.spawnRing(x, z, 4.2, 0x8fd8ff, 0.6);
    for (let i = 0; i < 12; i++) this.spawnParticle(x + (Math.random() - 0.5) * 4, 0.8, z + (Math.random() - 0.5) * 4, 0xbfefff, 2.2, true);
  }
  /** 医护施救。 */
  healSpark(x: number, z: number) {
    this.spawnRing(x, z, 2.8, 0x7dffb0, 0.55);
    for (let i = 0; i < 10; i++) this.spawnParticle(x, 0.6 + Math.random() * 1.4, z, 0x9dffbd, 0.5, false, 3 + Math.random() * 3);
  }
  /** 被救起的市民站起来，转身面向玩家高举双手欢呼。 */
  cheerNear(x: number, z: number, now: number, radius = 6) {
    this.npcView.saluteNear(this.lastNpcs, x, z, now, radius, 4200);
    this.spawnRing(x, z, 2.4, 0x9dffbd, 0.42);
    const count = this.quality === 'low' ? 4 : 10;
    for (let i = 0; i < count; i++) {
      this.spawnParticle(x + (Math.random() - 0.5) * 1.8, 1.1 + Math.random() * 1.5, z + (Math.random() - 0.5) * 1.8, 0xc8ffd8, 0.6, false, 2.5 + Math.random() * 3);
    }
  }
  playNpcReaction(reaction: NpcReaction, x: number, z: number) {
    const colors: Record<NpcReaction, number> = { burn: 0xff6a2a, freeze: 0x9fe6ff, bloom: 0x6ee78b, launch: 0xc99bff, shock: 0xffe066, petrify: 0xaaa59b, ascend: 0x8fe8ff, spin: 0x9fe8ff };
    const color = colors[reaction]; this.spawnRing(x, z, reaction === 'launch' || reaction === 'ascend' ? 5 : 3, color, 0.65);
    const count = this.quality === 'low' ? 3 : 8;
    for (let i = 0; i < count; i++) this.spawnParticle(x, 0.8 + Math.random() * 1.5, z, color, 0.6 + Math.random(), false, reaction === 'ascend' ? 5 : undefined);
  }
  enemyPulse(x: number, z: number) { this.spawnRing(x, z, 2.4, 0xff4f64, 0.45); this.shakeT = Math.max(this.shakeT, 0.08); }

  /** 完美结印：金青双环与向上收束的符文雨，和普通出牌形成明确强弱层级。 */
  perfectCastFX(x: number, z: number) {
    this.spawnRing(x, z, 18, 0xf0ce8c, 1.15);
    this.spawnRing(x, z, 12, 0x7fd4ff, 0.85);
    const count = this.quality === 'low' ? 10 : 26;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 5;
      this.spawnParticle(x + Math.cos(a) * r, 0.5 + Math.random() * 2, z + Math.sin(a) * r, i % 2 ? 0xf0ce8c : 0x7fd4ff, 0.35, false, 4 + Math.random() * 5);
    }
    this.shakeT = Math.max(this.shakeT, 0.16);
  }

  /** 远征普攻 / 修正牌的轻量反馈，复用粒子池与硬上限。 */
  runImpactFX(x: number, z: number, color = 0xf0ce8c) {
    this.spawnRing(x, z, 3.2, color, 0.35);
    for (let i = 0; i < 4; i++) this.spawnParticle(x, 0.8 + Math.random(), z, color, 0.8, false, 2 + Math.random() * 2);
  }

  /**
   * 术式命中楼体：楼体逐次变暗、顶部被削低，并炸出碎屑与尘土。
   * 返回被打中的楼栋数，调用方据此在废墟位置生成 rubble 灾害。
   */
  damageBuildings(x: number, z: number, radius: number): number {
    let hits = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (const ref of this.buildings) {
      const b = ref.data;
      const dx = Math.max(0, Math.abs(x - b.x) - b.w / 2);
      const dz = Math.max(0, Math.abs(z - b.z) - b.d / 2);
      if (Math.hypot(dx, dz) > radius) continue;
      const mesh = this.buildingMeshes[ref.variant];
      if (!mesh) continue;
      ref.damage = Math.min(1, (ref.damage ?? 0) + 0.34);
      hits++;
      // 焦黑
      this.tmpColor.copy(ref.base).multiplyScalar(1 - 0.55 * ref.damage);
      mesh.setColorAt(ref.index, this.tmpColor);
      // 顶部塌陷：楼体变矮，像被削掉一截
      const h = b.h * (1 - 0.2 * ref.damage);
      p.set(b.x, h / 2, b.z);
      s.set(b.w, h, b.d);
      m.compose(p, q, s);
      mesh.setMatrixAt(ref.index, m);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      // 碎屑与尘土
      const color = ref.damage > 0.6 ? 0x6b6060 : 0x9a8d7c;
      for (let i = 0; i < 10; i++) {
        this.spawnParticle(b.x + (Math.random() - 0.5) * b.w, 1 + Math.random() * Math.min(b.h, 14), b.z + (Math.random() - 0.5) * b.d, color, 4 + Math.random() * 5);
      }
      this.spawnRing(b.x, b.z, Math.max(b.w, b.d) * 0.9, 0xd6c4a8, 0.7);
    }
    if (hits) this.buildingIdle = false;
    return hits;
  }

  setKey(code: string, down: boolean) { if (down) this.keys.add(code); else this.keys.delete(code); }
  /** 落地时才可再次起跳；multiplier 供「跃空」术式复用同一套重力运动。 */
  jump(multiplier = 1): boolean {
    if (!this.grounded || this.bot) return false;
    this.grounded = false;
    this.verticalVelocity = WORLD.JUMP_SPEED * multiplier;
    return true;
  }
  isAirborne() { return !this.grounded; }
  getAim() { return { x: this.aimPoint.x, z: this.aimPoint.z }; }
  isAimValid() { return this.aimValid; }
  getAimDistance() { return this.aimDistance; }

  setCast(active: boolean, progress: number, total: number, element: ElementId | null) {
    this.castElement = element;
    this.circleVisible = active;
    this.circleGroup.visible = active && this.aimValid;
    if (!active) { this.circleMat.opacity = 0; return; }
    if (this.segLights.length !== total) this.rebuildSegs(total);
    const done = Math.round(progress * total);
    for (let i = 0; i < this.segLights.length; i++) {
      const s = this.segLights[i];
      if (i < done && !s.on) { s.on = true; (s.sprite.material as THREE.SpriteMaterial).opacity = 1; }
      else if (i >= done) { s.on = false; (s.sprite.material as THREE.SpriteMaterial).opacity = 0.4; }
    }
  }
  private rebuildSegs(total: number) {
    for (const s of this.segLights) { this.circleGroup.remove(s.sprite); s.sprite.material.dispose(); }
    this.segLights = [];
    const col = this.castElement ? ELEMENTS.find((e) => e.id === this.castElement)!.color : 0x6fd0ff;
    for (let i = 0; i < total; i++) {
      const a = (i / Math.max(total, 1)) * Math.PI * 2 - Math.PI / 2;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.4 }));
      sp.position.set(Math.cos(a) * 6, 0.4, Math.sin(a) * 6); sp.scale.set(1.6, 1.6, 1);
      this.circleGroup.add(sp); this.segLights.push({ sprite: sp, angle: a, on: false });
    }
  }
  collapseCircle() {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 5;
      this.spawnParticle(this.aimPoint.x + Math.cos(a) * r, 2, this.aimPoint.z + Math.sin(a) * r, 0x8ab6ff, 0.5 + Math.random());
    }
    this.setCast(false, 0, 0, null);
  }

  private buildElementFXPool() {
    const poolSize = this.mobile ? 4 : 8, maxCount = this.mobile ? 160 : 256;
    for (let n = 0; n < poolSize; n++) {
      const positions = new Float32Array(maxCount * 3);
      const seeds = new Float32Array(maxCount * 4);
      const sizes = new Float32Array(maxCount);
      for (let i = 0; i < maxCount; i++) {
        const a = Math.random() * Math.PI * 2;
        positions[i * 3] = Math.cos(a); positions[i * 3 + 1] = Math.random() * 2 - 1; positions[i * 3 + 2] = Math.sin(a);
        for (let k = 0; k < 4; k++) seeds[i * 4 + k] = Math.random();
        sizes[i] = 0.45 + Math.random() * 0.9;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
      geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geometry.setDrawRange(0, 0);
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        uniforms: {
          uTime: { value: 0 }, uTimeScale: { value: 1 }, uDuration: { value: 1 },
          uElement: { value: 0 }, uOverload: { value: 0 }, uAirborne: { value: 0 }, uPointScale: { value: 1 },
          uResonance: { value: 0 },
          uColorA: { value: new THREE.Color() }, uColorB: { value: new THREE.Color() }, uColorC: { value: new THREE.Color() },
        },
        vertexShader: ELEMENT_FX_VERTEX,
        fragmentShader: ELEMENT_FX_FRAGMENT,
      });
      const points = new THREE.Points(geometry, material);
      points.visible = false; points.frustumCulled = false; points.renderOrder = 3;
      this.scene.add(points);
      this.elementFXPool.push({ points, geometry, material, active: false, age: 0, duration: 1, timeScale: 1, count: 0 });
    }
  }

  playElementFX(element: ElementId, x: number, z: number, airborne = false, options: ElementFXOptions = {}) {
    const col = ELEMENTS.find((e) => e.id === element)?.color ?? 0x6fd0ff;
    const overload = options.overload ? 1 : 0;
    this.spawnRing(x, z, (airborne ? 16 : 12) * (overload ? 1.25 : 1), overload ? 0xb46cff : col, airborne ? 1.1 : 0.9);
    if (element === 'shockwave') this.spawnRing(x, z, 20, overload ? 0xb46cff : col, 1.15);

    // 满池时复用进度最老的槽位，draw call 上限恒为池大小（PC 8 / 移动端 4）。
    let slot = this.elementFXPool.find((s) => !s.active);
    if (!slot) slot = this.elementFXPool.reduce((a, b) => a.age * a.timeScale / a.duration > b.age * b.timeScale / b.duration ? a : b);
    const qualityScale = this.lowQuality || this.quality === 'low' ? 0.42 : this.quality === 'medium' ? 0.7 : 1;
    const deviceScale = this.mobile ? 0.62 : 1, speedScale = this.speedMode ? 0.65 : 1;
    const count = Math.max(40, Math.min(ELEMENT_FX_COUNT[element], Math.round(ELEMENT_FX_COUNT[element] * qualityScale * deviceScale * speedScale)));
    const windowMs = options.stepWindowMs ?? 0;
    const timeScale = windowMs > 0 ? Math.max(0.5, Math.min(2, 1000 / windowMs)) : 1;
    const duration = ELEMENT_FX_DURATION[element];
    slot.active = true; slot.age = 0; slot.duration = duration; slot.timeScale = timeScale; slot.count = count;
    slot.geometry.setDrawRange(0, count);
    slot.points.position.set(x, 0, z); slot.points.visible = true;
    const u = slot.material.uniforms;
    u.uTime.value = 0; u.uTimeScale.value = timeScale; u.uDuration.value = duration;
    u.uElement.value = ELEMENT_FX_MODE[element]; u.uOverload.value = overload; u.uAirborne.value = airborne ? 1 : 0;
    u.uPointScale.value = this.lowQuality ? 1.15 : 1;
    u.uResonance.value = options.resonance ? 0.55 : 0;
    (u.uColorA.value as THREE.Color).setHex(col);
    (u.uColorB.value as THREE.Color).setHex(ELEMENT_FX_ACCENT[element]);
    (u.uColorC.value as THREE.Color).setHex(options.resonance ? ELEMENTS.find((e) => e.id === options.resonance)?.color ?? 0xffffff : 0xffffff);
  }

  playReaction(reaction: ReactionId, x: number, z: number, spreadTargets: { x: number; z: number }[]): boolean {
    if (reaction === 'steam') {
      for (let i = 0; i < 80; i++) this.spawnParticle(x + (Math.random() - 0.5) * 24, Math.random() * 12, z + (Math.random() - 0.5) * 24, 0xffffff, 0.3 + Math.random() * 0.6, true);
      return true;
    }
    if (reaction === 'spread') {
      for (const t of spreadTargets) { this.spawnRing(t.x, t.z, 10, 0xff6a2a, 0.8); for (let i = 0; i < 18; i++) this.spawnParticle(t.x, 1, t.z, 0xff6a2a, 1.5 + Math.random() * 2); }
      return true;
    }
    if (reaction === 'icebloom') {
      this.spawnRing(x, z, 16, 0xbfefff, 1.0);
      for (let i = 0; i < 40; i++) this.spawnParticle(x + (Math.random() - 0.5) * 20, 1 + Math.random() * 8, z + (Math.random() - 0.5) * 20, 0xbfefff, 0.4 + Math.random() * 0.6);
      return true;
    }
    if (reaction === 'celestial') { this.celestialT = 0; this.startCelestial(x, z); return true; }
    return false;
  }

  codexFlash(color: number) { this.spawnRing(this.aimPoint.x, this.aimPoint.z, 18, color, 1.2); }

  private startCelestial(x: number, z: number) {
    if (!this.hand) return;
    this.hand.visible = true; this.hand.position.set(x, 80, z); this.hand.rotation.set(0, 0, 0);
    this.hand.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.LineBasicMaterial | undefined; if (m) { m.transparent = true; m.opacity = 1; } });
    for (const f of this.fingerPivots) { f.prox.rotation.x = 0; f.med.rotation.x = 0; }
  }

  private spawnRing(x: number, z: number, maxR: number, color: number, dur: number) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.6, z); this.scene.add(m);
    this.rings.push({ mesh: m, t: 0, dur, maxR });
  }

  private spawnParticle(x: number, y: number, z: number, color: number, speed: number, fog = false, up?: number) {
    const budget = this.particleBudget * (this.speedMode ? 0.5 : 1);
    if (budget < 1 && Math.random() > budget) return; // 移动端 / 高刷模式粒子预算更低
    if (this.lowQuality && !fog && Math.random() < 0.5) return; // 掉帧时再减半粒子
    const mat = new THREE.SpriteMaterial({ map: this.glow, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: fog, opacity: 0.55 });
    const s = new THREE.Sprite(mat); s.position.set(x, y, z); const sc = fog ? 6 : 0.7; s.scale.set(sc, sc, 1); this.scene.add(s);
    const a = Math.random() * Math.PI * 2;
    this.particles.push({ s, vx: Math.cos(a) * speed, vy: up ?? (0.6 + Math.random() * 2.2), vz: Math.sin(a) * speed, life: 1, max: 1 });
    // 粒子硬上限：超了就立刻回收最旧的，杜绝「一次性放太多导致粒子永远挂在天上」。
    while (this.particles.length > MAX_PARTICLES) {
      const old = this.particles.shift()!;
      this.scene.remove(old.s);
      (old.s.material as THREE.SpriteMaterial).dispose();
    }
  }

  isBusy() { return this.celestialT >= 0; }

  /** 先重绘再读取，避免 preserveDrawingBuffer=false 时导出一帧空画面。 */
  captureFrame(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  update() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;

    // 动态分辨率按用户帧率目标调节；30fps 手机不会再被误降到最低画质。
    // 「不设限」（0）时用一个较高的参考值，避免自适应逻辑误判而狂降 DPR。
    const fpsTarget = this.targetFps > 0 ? this.targetFps : 90;
    // 分辨率不降到 CSS 像素以下：DPR < 1 会让整屏（尤其是远景）发糊，宁可掉一点帧。
    const dprFloor = 1;
    this.perfAccum += dt; this.perfFrames++;
    if (this.perfAccum >= 0.75) {
      const fps = this.perfFrames / this.perfAccum;
      this.lastFps = fps;
      this.perfAccum = 0; this.perfFrames = 0;
      if (fps < fpsTarget * 0.78 && this.dprCap > dprFloor) {
        this.dprCap = Math.max(dprFloor, this.dprCap - 0.25); this.renderer.setPixelRatio(this.dprCap); this.resize();
      } else if (fps > fpsTarget * 0.97 && this.dprCap < this.preferredDprCap) {
        this.dprCap = Math.min(this.preferredDprCap, this.dprCap + 0.25); this.renderer.setPixelRatio(this.dprCap); this.resize();
      }
      if (fps < fpsTarget * 0.68) this.lowQuality = true;
      else if (fps > fpsTarget * 0.94) this.lowQuality = this.quality === 'low';
    }

    if (!this.bot) this.updateMovement(dt);
    this.updateAim();
    this.updateCircle(dt);
    this.updateZones(now, dt);
    this.updateBuildings(now);
    this.clockT += dt;
    this.sky.position.copy(this.camera.position);
    this.updateSky(now);
    this.updateWeather(dt);
    this.syncCityLife(now);
    this.syncHazards(now);
    this.syncActivities(now);
    this.updatePlayerVisual(dt);
    this.updateElementFX(dt);
    this.updateParticles(dt);
    this.updateRings(dt);
    this.updateCelestial(dt, now);
    this.updateShake(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateMovement(dt: number) {
    // 第一人称时相机就是角色位置：外部直接写相机（读档 / 重置 / bot）也能同步过来。
    if (!this.thirdPerson) this.playerPos.set(this.camera.position.x, 0, this.camera.position.z);
    let speed = WORLD.WALK_SPEED;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) speed *= WORLD.RUN_MULT;
    // 键盘 + 虚拟摇杆合并为同一移动向量；仅摇杆激活时归一化，保持键盘原手感不变。
    const kx = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const kz = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    let mx = kx + this.moveVector.x;
    let mz = kz + this.moveVector.z;
    const joyActive = this.moveVector.x !== 0 || this.moveVector.z !== 0;
    if (joyActive) {
      const mag = Math.hypot(mx, mz);
      if (mag > 1) { mx /= mag; mz /= mag; }
    }
    // 由相机 yaw 推导前进 / 右移方向（PointerLock 只负责转向，位移由我们自己算，第三人称也适用）。
    const yaw = this.camera.rotation.y;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let moving = false;
    if (mz !== 0) { this.playerPos.x += fx * mz * speed * dt; this.playerPos.z += fz * mz * speed * dt; moving = true; }
    if (mx !== 0) { this.playerPos.x += rx * mx * speed * dt; this.playerPos.z += rz * mx * speed * dt; moving = true; }
    const r = resolveCollision(this.playerPos.x, this.playerPos.z, WORLD.PLAYER_RADIUS, this.world.city);
    this.playerPos.x = r.x; this.playerPos.z = r.z;
    this.bobPhase += dt * (moving ? 9 : 2);
    if (!this.grounded) {
      this.jumpOffset += this.verticalVelocity * dt;
      this.verticalVelocity -= WORLD.GRAVITY * dt;
      if (this.jumpOffset <= 0) {
        this.jumpOffset = 0; this.verticalVelocity = 0; this.grounded = true;
        this.spawnRing(this.playerPos.x, this.playerPos.z, 3.5, 0xa7f3ff, 0.45);
      }
    }
    const bob = moving && this.grounded ? Math.sin(this.bobPhase) * WORLD.WALK_BOB : 0;
    const eye = WORLD.PLAYER_HEIGHT + this.jumpOffset + bob;
    if (this.thirdPerson) {
      const dist = this.cameraDistance(4.6);
      this.camera.position.set(this.playerPos.x - fx * dist, eye + 0.7, this.playerPos.z - fz * dist);
    } else {
      this.camera.position.set(this.playerPos.x, eye, this.playerPos.z);
    }
    this.playerBob = moving && this.grounded ? Math.sin(this.bobPhase) : 0;
  }

  /** 第三人称相机与楼体碰撞：贴墙时自动拉近，避免穿模。 */
  private cameraDistance(max: number): number {
    const yaw = this.camera.rotation.y;
    const origin = new THREE.Vector3(this.playerPos.x, WORLD.PLAYER_HEIGHT + this.jumpOffset + 0.8, this.playerPos.z);
    this.raycaster.set(origin, new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize());
    this.raycaster.far = max;
    const hits = this.raycaster.intersectObjects(this.buildingMeshes, false);
    return hits.length ? Math.max(1.5, hits[0].distance - 0.45) : max;
  }

  /** 第三人称角色动画：走路时手脚摆动，施法时双臂前抬。 */
  private updatePlayerVisual(dt: number) {
    if (!this.thirdPerson) return;
    const yaw = this.camera.rotation.y;
    this.playerModel.position.set(this.playerPos.x, this.jumpOffset + Math.abs(this.playerBob) * 0.03, this.playerPos.z);
    this.playerModel.rotation.y = yaw;
    const swing = this.playerBob * 0.55;
    this.playerLegs.forEach((leg, i) => { leg.rotation.x = swing * (i === 0 ? 1 : -1); });
    const casting = this.circleVisible || this.castElement !== null;
    this.playerArms.forEach((arm, i) => {
      const target = casting ? -1.5 + i * 0.16 : -swing * (i === 0 ? 1 : -1);
      arm.rotation.x += (target - arm.rotation.x) * Math.min(1, dt * 12);
    });
  }

  private updateAim() {
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.raycaster.far = MAX_CAST_DISTANCE;
    const hits = this.raycaster.intersectObjects(this.rayTargets, false);
    if (hits.length && hits[0].distance <= MAX_CAST_DISTANCE) {
      this.aimPoint.copy(hits[0].point);
      this.aimDistance = hits[0].distance;
      this.aimValid = true;
    } else {
      this.aimValid = false;
      this.aimDistance = Infinity;
      this.raycaster.ray.at(MAX_CAST_DISTANCE, this.aimPoint);
    }
    this.circleGroup.position.set(this.aimPoint.x, 0.35, this.aimPoint.z);
    this.circleGroup.visible = this.circleVisible && this.aimValid;
  }

  private updateCircle(dt: number) {
    if (!this.circleVisible) return;
    const p = this.engineProgress();
    this.circleGroup.rotation.y -= dt * (0.6 + p * 2.6);
    this.circleMat.opacity = 0.3 + p * 0.65;
    const base = this.castElement ? ELEMENTS.find((e) => e.id === this.castElement)!.color : 0x6fd0ff;
    this.circleMat.color.setHex(base);
    for (const s of this.segLights) s.sprite.position.set(Math.cos(s.angle) * 6, 0.5, Math.sin(s.angle) * 6);
  }
  private _progress = 0;
  setProgress(p: number) { this._progress = p; }
  private engineProgress() { return this._progress; }

  /** 雨雪粒子：一个跟随相机的 Points，靠顶点着色器循环下落，CPU 零开销。 */
  private buildWeather() {
    const count = this.mobile ? 700 : 2200;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 140;
      positions[i * 3 + 1] = Math.random() * 80;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 140;
      speeds[i] = 10 + Math.random() * 22;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.weatherMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: {
        uTime: { value: 0 }, uOpacity: { value: 0 }, uSize: { value: 0.09 },
        uWind: { value: new THREE.Vector2(0.2, 0.05) }, uColor: { value: new THREE.Color(0xbfd8ff) },
      },
      vertexShader: /* glsl */`
        attribute float aSpeed;
        uniform float uTime; uniform float uSize; uniform vec2 uWind;
        varying float vFade;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * aSpeed, 80.0);
          p.x += uWind.x * (80.0 - p.y) * 0.35;
          p.z += uWind.y * (80.0 - p.y) * 0.35;
          vFade = smoothstep(0.0, 10.0, p.y) * smoothstep(80.0, 62.0, p.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(uSize * 320.0 / max(1.0, -mv.z), 1.0, 8.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uOpacity; uniform vec3 uColor; varying float vFade;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float a = smoothstep(0.5, 0.08, length(d)) * uOpacity * vFade;
          if (a <= 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const points = new THREE.Points(geo, this.weatherMat);
    points.frustumCulled = false; points.visible = false;
    this.scene.add(points);
    this.weatherPoints = points;
  }

  private updateWeather(dt: number) {
    const state = this.skyState;
    if (!this.weatherPoints || !this.weatherMat || !state) return;
    const intensity = state.precipitation;
    const visible = intensity > 0.04;
    this.weatherPoints.visible = visible;
    if (!visible) return;
    const snow = this.weatherKind === 'snow';
    const mat = this.weatherMat;
    mat.uniforms.uTime.value += dt;
    mat.uniforms.uOpacity.value = Math.min(1, intensity * 1.15) * (snow ? 0.85 : 0.62);
    mat.uniforms.uSize.value = snow ? 0.18 : 0.085;
    (mat.uniforms.uColor.value as THREE.Color).setHex(snow ? 0xffffff : 0xbfd8ff);
    (mat.uniforms.uWind.value as THREE.Vector2).set(snow ? 0.4 : 0.2, snow ? 0.14 : 0.05);
    this.weatherPoints.position.set(this.camera.position.x, 0, this.camera.position.z);
  }

  private updateZones(now: number, dt: number) {
    const active = new Set<number>();
    for (const z of this.world.zones) {
      if (now - z.born >= z.ttl) continue;
      active.add(z.id);
      let vis = this.zoneVisuals.get(z.id);
      if (!vis) {
        const col = ELEMENTS.find((e) => e.id === z.element)!.color;
        const column = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 2.05, 1, 24, 1, true), new THREE.MeshBasicMaterial({ map: beamTexture(), color: col, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        column.position.set(z.x, 0, z.z); this.scene.add(column);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(z.radius, 48), new THREE.MeshBasicMaterial({ map: this.glow, color: col, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        disc.rotation.x = -Math.PI / 2; disc.position.set(z.x, 0.05, z.z); this.scene.add(disc);
        vis = { column, disc, lastBurst: now }; this.zoneVisuals.set(z.id, vis);
      }
      const age = now - z.born, fade = age > z.ttl - 8000 ? Math.max(0, 1 - (age - (z.ttl - 8000)) / 8000) : 1;
      const col = ELEMENTS.find((e) => e.id === z.element)!.color;
      (vis.column.material as THREE.MeshBasicMaterial).opacity = 0.5 * fade;
      (vis.column.material as THREE.MeshBasicMaterial).color.setHex(col);
      // 相机钻进光柱内部时，加色混合会糊成一整面白墙：贴近就隐藏，地面法阵仍然保留。
      vis.column.visible = Math.hypot(this.camera.position.x - z.x, this.camera.position.z - z.z) > 4;
      const h = 10.5 + Math.sin(now / 400 + z.id) * 1.5;
      vis.column.scale.y = h; vis.column.position.y = h / 2;
      (vis.disc.material as THREE.MeshBasicMaterial).opacity = 0.42 * fade;
      (vis.disc.material as THREE.MeshBasicMaterial).color.setHex(col);
      if (now - vis.lastBurst > 120) {
        vis.lastBurst = now;
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2, rr = Math.random() * z.radius;
          const px = z.x + Math.cos(a) * rr, pz = z.z + Math.sin(a) * rr;
          if (z.element === 'fire') this.spawnParticle(px, 0.5 + Math.random() * 10, pz, 0xff7a2a, 0.5 + Math.random());
          else if (z.element === 'frost') this.spawnParticle(px, 1 + Math.random() * 6, pz, 0x9fe6ff, 0.3 + Math.random() * 0.4);
          else if (z.element === 'thunder') this.spawnParticle(px, 1, pz, 0xffe066, 0.3, false, 8 + Math.random() * 8);
          else if (z.element === 'whirl') this.spawnParticle(px, 1 + Math.random() * 5, pz, 0x9fe8ff, 1.2 + Math.random());
          else if (z.element === 'rockridge') this.spawnParticle(px, 0.5, pz, 0xc9a36b, 0.4 + Math.random() * 0.4, false, 2 + Math.random() * 3);
          else if (z.element === 'shockwave') this.spawnParticle(px, 0.5 + Math.random() * 3, pz, 0xd8a6ff, 1.2 + Math.random());
          else if (z.element === 'skyward') this.spawnParticle(px, 0.5, pz, 0xa7f3ff, 0.5, false, 5 + Math.random() * 5);
          else this.spawnParticle(px, 0.5, pz, 0x4ed96a, 0.3 + Math.random() * 0.5);
        }
      }
    }
    for (const [id, vis] of this.zoneVisuals) {
      if (!active.has(id)) {
        this.scene.remove(vis.column); this.scene.remove(vis.disc);
        vis.column.geometry.dispose(); (vis.column.material as THREE.Material).dispose();
        vis.disc.geometry.dispose(); (vis.disc.material as THREE.Material).dispose();
        this.zoneVisuals.delete(id);
      }
    }
    void dt;
  }

  private updateBuildings(now: number) {
    // 240Hz 下这里每帧要遍历 300+ 楼体并重新上传实例颜色缓冲，是最大的纯 CPU 开销。
    // 只有元素 / 灾害存在时才重算，并且最多 10Hz；空闲时直接跳过。
    const busy = this.world.zones.length > 0 || this.hazardList.length > 0;
    if (!busy && this.buildingIdle) return;
    if (now - this.lastBuildingSync < 100) return;
    this.lastBuildingSync = now;
    this.buildingIdle = !busy;
    const tmp = this.tmpColor;
    for (const ref of this.buildings) {
      const els = this.world.elementsOn(ref.data, now);
      tmp.copy(ref.base);
      // 被术式打塌的楼体保持焦黑，不会再被颜色重算刷白
      if (ref.damage) tmp.multiplyScalar(1 - 0.55 * ref.damage);
      if (els.size) {
        let r = 0, g = 0, b = 0, n = 0;
        els.forEach((id) => { const col = ELEMENTS.find((e) => e.id === id)!.color; r += ((col >> 16) & 255) / 255; g += ((col >> 8) & 255) / 255; b += (col & 255) / 255; n++; });
        if (n) tmp.lerp(new THREE.Color(r / n, g / n, b / n), 0.5);
      }
      // 怪物造成的灾害：火焰烧灼、冰封、废墟压暗
      const hz = this.hazardOn(ref.data);
      if (hz) {
        const col = hz.kind === 'fire' ? 0xff6a2a : hz.kind === 'ice' ? 0x9fd8ff : 0x2b2b2b;
        tmp.lerp(new THREE.Color(col), hz.kind === 'rubble' ? 0.55 : 0.32 * hz.strength);
      }
      this.buildingMeshes[ref.variant].setColorAt(ref.index, tmp);
    }
    for (const m of this.buildingMeshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  private hazardOn(b: Building): { kind: string; strength: number } | null {
    let found: { kind: string; strength: number } | null = null;
    for (const h of this.hazardList) {
      if (Math.abs(h.x - b.x) > h.radius + b.w / 2) continue;
      if (Math.abs(h.z - b.z) > h.radius + b.d / 2) continue;
      if (!found || h.strength > found.strength) found = { kind: h.kind, strength: h.strength };
    }
    return found;
  }

  private updateSky(now: number) {
    const state = this.daylight?.sky() ?? null;
    this.skyState = state;
    if (state) {
      const u = this.skyMat.uniforms;
      (u.top.value as THREE.Color).setHex(state.skyTop);
      (u.horizon.value as THREE.Color).setHex(state.skyHorizon);
      (u.bottom.value as THREE.Color).setHex(state.skyBottom);
      (u.sunDir.value as THREE.Vector3).set(state.sunDir.x, state.sunDir.y, state.sunDir.z);
      (u.sunColor.value as THREE.Color).setHex(state.sunColor);
      this.sun.color.setHex(state.sunColor);
      this.sun.intensity = state.sunIntensity;
      this.sun.position.set(state.sunDir.x * 200, Math.max(14, state.sunDir.y * 200), state.sunDir.z * 200);
      this.hemi.intensity = state.hemiIntensity;
      this.ambient.intensity = state.ambientIntensity;
      const fog = this.scene.fog as THREE.Fog;
      fog.color.setHex(state.fogColor);
      fog.near = state.fogNear * (this.mobile ? 0.85 : 1);
      fog.far = state.fogFar * (this.mobile ? 0.78 : 1);
      this.renderer.toneMappingExposure = state.exposure + state.lightning * 0.5;
      const repairWarmth = (this.storyRepairs.east + this.storyRepairs.north + this.storyRepairs.central) / 300;
      this.sun.color.lerp(STORY_SUN_WARM, repairWarmth * 0.28);
      fog.color.lerp(STORY_FOG_WARM, repairWarmth * 0.12);
      this.renderer.toneMappingExposure += repairWarmth * 0.04;
      // 夜间点亮更多窗格（楼体立面在夜里要有明显的自发光层次）
      for (const mat of this.facadeMats) mat.emissiveIntensity = 0.18 + state.night * 1.9;
      // 路灯：黄昏自动开灯、清晨自动关灯；夜间系数变化时才重算实例颜色。
      this.nightFactor = state.night;
      if (Math.abs(state.night - this.lastLampNight) > 0.01) {
        this.lastLampNight = state.night;
        this.applyStoryRestoration();
      }
      this.updateLampNight(now);
      this.weatherKind = this.daylight?.weather ?? 'clear';

      // 天空细节：昼夜 / 云量 / 闪电 / 时间
      const su = this.skyMat.uniforms;
      su.uNight.value = state.night;
      su.uCloud.value = state.cloud;
      su.uLightning.value = state.lightning;
      su.uTime.value = this.clockT;
      if (this.waterMat) {
        const wu = this.waterMat.uniforms;
        wu.uTime.value = this.clockT;
        (wu.uSky.value as THREE.Color).setHex(mixHex(state.skyHorizon, state.skyTop, 0.5));
        (wu.uSun.value as THREE.Color).setHex(state.sunColor);
      }
    }

    // 元素区域对天空的额外影响（旧版表现，叠加在昼夜之上）
    let fireCount = 0;
    for (const z of this.world.zones) {
      if (now - z.born >= z.ttl) continue;
      if (z.element === 'fire') fireCount++;
    }
    const fog = this.scene.fog as THREE.Fog;
    if (this.celestialT >= 0) fog.color.lerp(SKY_CELESTIAL, 0.08);
    else if (fireCount > 0) fog.color.lerp(SKY_FIRE, Math.min(0.5, fireCount * 0.18));
    void FOG_COLOR;
  }

  private updateElementFX(dt: number) {
    // 每帧只推进槽位时间 uniform；单个粒子的位置、颜色和尺寸全部由顶点着色器计算。
    for (const slot of this.elementFXPool) {
      if (!slot.active) continue;
      slot.age += dt;
      slot.material.uniforms.uTime.value = slot.age;
      if (slot.age * slot.timeScale >= slot.duration || slot.age > slot.duration + 3) {
        slot.active = false; slot.points.visible = false; slot.count = 0;
      }
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt * 0.7;
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
      p.vy -= 1.2 * dt;
      const mat = p.s.material as THREE.SpriteMaterial;
      mat.opacity = Math.max(0, p.life) * 0.55;
      if (p.life <= 0) { this.scene.remove(p.s); mat.dispose(); this.particles.splice(i, 1); }
    }
  }

  private updateRings(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt; const u = r.t / r.dur;
      const sc = r.maxR * u; r.mesh.scale.set(sc, sc, sc);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.58 * (1 - u);
      if (u >= 1) { this.scene.remove(r.mesh); r.mesh.geometry.dispose(); (r.mesh.material as THREE.Material).dispose(); this.rings.splice(i, 1); }
    }
  }

  private updateCelestial(dt: number, _now: number) {
    if (this.celestialT < 0 || !this.hand) return;
    this.celestialT += dt;
    const u = this.celestialT / 3.2;
    if (u < 0.45) {
      const c = u / 0.45;
      this.fingerPivots.forEach((f, i) => { const local = Math.max(0, Math.min(1, (c - i * 0.05) / 0.5)); const curl = Math.sin(local * Math.PI / 2) * 1.7; f.prox.rotation.x = -curl; f.med.rotation.x = -curl * 0.9; });
      this.hand.position.y = 80;
    } else if (u < 0.7) {
      const s = (u - 0.45) / 0.25; const ease = s * s;
      this.hand.position.y = 80 - ease * 76;
      if (this.hand.position.y <= 6 && this.shakeT <= 0) this.shakeT = 0.15;
    } else {
      const s = (u - 0.7) / 0.3; const op = Math.max(0, 1 - s);
      this.hand.position.y = 4 + s * 30;
      this.hand.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.LineBasicMaterial | undefined; if (m) m.opacity = op; });
    }
    if (u >= 1) { this.celestialT = -1; this.hand.visible = false; }
  }

  private updateShake(dt: number) {
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      const k = this.shakeT / 0.15;
      this.camera.position.x += (Math.random() - 0.5) * k * 0.8;
      this.camera.position.y += (Math.random() - 0.5) * k * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * k * 0.8;
    }
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
}

interface Inst { x: number; y: number; z: number; sx: number; sy: number; sz: number; c?: number; }
