/**
 * The look: a dusk city painted into the background (sky gradient, low sun, far skyline, haze), an instanced
 * skyline of lit buildings in front of it, and floating debris the player shoots. A palm light-spot follows the
 * hand: it grows and shifts cyan → orange while the fist charges, and the shot fires the instant the hand opens.
 *
 * No post-processing and no bloom: glow is painted halos (canvas textures), which is cheaper and easier to keep
 * tasteful, and avoids the shadow / MSAA bugs the playbook warns about. Rules work in screen space (0..1);
 * `toWorld` maps that onto the z = 0 plane the targets live on.
 *
 * The scene also owns the charge timing: it reads the per-frame pinch (the only hand signal the frozen input layer
 * exposes), accumulates a charge with hysteresis, detects the fist→open transition frame-by-frame, and calls
 * `rules.fire` on release. This keeps main.ts / input.ts / bot.ts untouched.
 */
import * as THREE from 'three';
import { fire, chargePower, PINCH_ON, PINCH_OFF, type Mote, type World } from './rules';
import { activeSound } from './audio';

const FOV = 50, CAM_Z = 10;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

/** A radial glow: a bright core fading out smoothly. Used for sparks, streetlights, the sun and the palm orb. */
function glowTexture(): THREE.Texture {
  const S = 128, { c, g } = canvas(S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let k = 0; k <= 16; k++) { const u = k / 16; grd.addColorStop(u, `rgba(255,255,255,${(Math.exp(-u * u * 60) * 0.9 + Math.pow(1 - u, 3) * 0.35).toFixed(3)})`); }
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

/** A thin ring with four ticks: the crosshair around the palm orb. */
function crosshairTexture(): THREE.Texture {
  const S = 256, { c, g } = canvas(S, S);
  g.strokeStyle = 'rgba(220, 245, 255, 0.9)'; g.lineWidth = 5; g.shadowColor = 'rgba(120, 220, 255, 0.8)'; g.shadowBlur = 12;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.34, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 9;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 2) {
    g.beginPath();
    g.moveTo(S / 2 + Math.cos(a) * S * 0.28, S / 2 + Math.sin(a) * S * 0.28);
    g.lineTo(S / 2 + Math.cos(a) * S * 0.42, S / 2 + Math.sin(a) * S * 0.42);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** A lit building facade: dark cool face with a grid of windows, some warm-lit. Tiled on every box face. */
function facadeTexture(): THREE.Texture {
  const W = 64, H = 128, { c, g } = canvas(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#28314a'); grd.addColorStop(1, '#161b2b');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const cols = 5, rows = 9, pad = 3;
  for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
    const lit = Math.random() < 0.42;
    g.fillStyle = lit ? `rgba(255, ${180 + Math.random() * 60 | 0}, ${110 + Math.random() * 40 | 0}, 0.95)` : 'rgba(10, 14, 24, 0.9)';
    const x = pad + col * ((W - pad * 2) / cols), y = pad + r * ((H - pad * 2) / rows);
    g.fillRect(x, y, (W - pad * 2) / cols - 2, (H - pad * 2) / rows - 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

/** A chunk of debris: a dark lumpy rock with a bright warm rim, on a transparent background. */
function debrisTexture(): THREE.Texture {
  const S = 64, { c, g } = canvas(S, S);
  g.save(); g.translate(S / 2, S / 2); g.rotate(0.3);
  const grd = g.createRadialGradient(-3, -3, 1, 0, 0, S * 0.42);
  grd.addColorStop(0, '#3a2f2a'); grd.addColorStop(0.6, '#1c1620'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.beginPath();
  const pts = 9;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2, rad = S * (0.3 + Math.sin(i * 12.9) * 0.05 + Math.cos(i * 5.1) * 0.04);
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
  }
  g.closePath(); g.fill();
  // warm rim light
  g.strokeStyle = 'rgba(255, 196, 130, 0.85)'; g.lineWidth = 2.5; g.shadowColor = 'rgba(255, 170, 90, 0.7)'; g.shadowBlur = 8;
  g.stroke(); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Sky, sun, haze and a far skyline silhouette at the window's aspect, so nothing stretches. */
function paintBackdrop(aspect: number): THREE.Texture {
  const H = 1024, W = Math.round(H * aspect), { c, g } = canvas(W, H);
  // cold blue top → bruised violet → warm orange horizon (warm vs cool contrast)
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#10142a'); sky.addColorStop(0.4, '#2a2750'); sky.addColorStop(0.66, '#8a4a52'); sky.addColorStop(0.8, '#e8915a'); sky.addColorStop(0.92, '#f3b878');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  // low sun with a tight warm halo
  const sx = W * 0.62, sy = H * 0.74;
  const halo = g.createRadialGradient(sx, sy, 0, sx, sy, H * 0.34);
  halo.addColorStop(0, 'rgba(255, 214, 160, 0.75)'); halo.addColorStop(0.3, 'rgba(255, 170, 110, 0.28)'); halo.addColorStop(1, 'rgba(255, 150, 90, 0)');
  g.fillStyle = halo; g.fillRect(0, 0, W, H);
  const disc = g.createRadialGradient(sx, sy, 0, sx, sy, H * 0.038);
  disc.addColorStop(0, '#fff3da'); disc.addColorStop(0.8, '#ffd9a0'); disc.addColorStop(1, 'rgba(255, 205, 150, 0)');
  g.fillStyle = disc; g.beginPath(); g.arc(sx, sy, H * 0.038, 0, Math.PI * 2); g.fill();
  // three distant skyline ridges, hazier with distance
  const ridges: [number, number, string][] = [[0.7, 0.035, '#3a2f4a'], [0.76, 0.045, '#241d33'], [0.82, 0.055, '#15111f']];
  ridges.forEach(([base, amp, col], i) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W + 8; x += 10) {
      const u = Math.min(x, W) / W;
      const y = base + amp * (Math.sin(u * 6 + i * 2.3) * 0.5 + Math.sin(u * 17 + i) * 0.25 + Math.sin(u * 41 + i * 5) * 0.07);
      g.lineTo(u * W, y * H);
    }
    g.lineTo(W, H); g.closePath(); g.fill();
  });
  // the street band at the bottom
  const street = g.createLinearGradient(0, H * 0.82, 0, H);
  street.addColorStop(0, '#1a1422'); street.addColorStop(1, '#0a0810');
  g.fillStyle = street; g.fillRect(0, H * 0.82, W, H * 0.18);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const BUILDING_COUNT = 180;

interface Spark { s: THREE.Sprite; vx: number; vy: number; life: number }

export class Scene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  private glow = glowTexture();
  private debrisTex = debrisTexture();
  private sprites = new Map<number, THREE.Sprite>();
  private sparks: Spark[] = [];
  private orb: THREE.Sprite;
  private cross: THREE.Sprite;
  private city!: THREE.InstancedMesh;
  private lamps: THREE.Sprite[] = [];
  private ads: THREE.Mesh[] = [];
  private viewW = 1; private viewH = 1;
  aspect = 1;

  // charge state (timed here from the per-frame pinch; rules.fire is called on release)
  private charging = false;
  private chargeS = 0;
  private prevPinch = 0;
  private aim = { x: 0.5, y: 0.5 };

  // HUD overlay (created lazily; populated from window.__game so main.ts stays untouched)
  private modeEl: HTMLElement | null = null;
  private chargeFill: HTMLElement | null = null;

  constructor(el: HTMLElement, dprCap = 2) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
    el.appendChild(this.renderer.domElement);
    this.camera.position.set(0, 0, CAM_Z);

    // palm orb (additive glow) + crosshair ring
    this.orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0x7fe9ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    this.orb.renderOrder = 4; this.scene.add(this.orb);
    this.cross = new THREE.Sprite(new THREE.SpriteMaterial({ map: crosshairTexture(), transparent: true, depthWrite: false, opacity: 0 }));
    this.cross.renderOrder = 4; this.scene.add(this.cross);

    this.buildCity();
    this.resize();
  }

  private buildCity() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ map: facadeTexture(), vertexColors: true });
    this.city = new THREE.InstancedMesh(geo, mat, BUILDING_COUNT);
    this.city.renderOrder = 1;
    this.scene.add(this.city);
  }

  /** Lay out the skyline boxes for the current view size. Cheap to rebuild on resize. */
  private layoutCity() {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const groundY = -this.viewH * 0.41; // where buildings stand
    let s = 1337;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < BUILDING_COUNT; i++) {
      const layer = i % 3; // 0 far, 1 mid, 2 near
      const depthZ = -layer * 0.6;
      const w = (0.05 + rnd() * 0.09) * this.viewW * (1 - layer * 0.2);
      const h = (0.08 + rnd() * (0.22 - layer * 0.04)) * this.viewH;
      const x = (rnd() - 0.5) * this.viewW * 1.05;
      const y = groundY + h / 2 - layer * this.viewH * 0.01;
      dummy.position.set(x, y, depthZ);
      dummy.scale.set(w, h, w * 0.7);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.city.setMatrixAt(i, dummy.matrix);
      // cool blue shadow vs warm lit tint
      const warm = rnd() < 0.5;
      col.setHSL(warm ? 0.07 : 0.6, 0.25, 0.5 + rnd() * 0.12);
      this.city.setColorAt(i, col);
    }
    this.city.instanceMatrix.needsUpdate = true;
    if (this.city.instanceColor) this.city.instanceColor.needsUpdate = true;
  }

  private buildLamps() {
    for (const l of this.lamps) { this.scene.remove(l); l.material.dispose(); }
    this.lamps = [];
    const n = 7;
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffd9a0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9 }));
      const x = -this.viewW * 0.5 + (i + 0.5) * (this.viewW / n);
      sp.position.set(x, -this.viewH * 0.36, 0.4);
      const sz = this.viewH * 0.05;
      sp.scale.set(sz, sz, 1);
      this.lamps.push(sp); this.scene.add(sp);
    }
  }

  private buildAds() {
    for (const a of this.ads) { this.scene.remove(a); (a.material as THREE.Material).dispose(); }
    this.ads = [];
    const mk = (text: string, color: string) => {
      const W = 256, H = 96, { c, g } = canvas(W, H);
      g.fillStyle = 'rgba(8,10,18,0.85)'; g.fillRect(0, 0, W, H);
      g.fillStyle = color; g.font = '700 40px Manrope, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = color; g.shadowBlur = 16; g.fillText(text, W / 2, H / 2);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const defs: [string, string][] = [['BREAK', '#ff8a5c'], ['PALM', '#6fd6ff'], ['DUSK', '#ffb24a']];
    defs.forEach(([text, color], i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: mk(text, color), transparent: true, depthWrite: false }));
      const x = (i - 1) * this.viewW * 0.28;
      m.position.set(x, -this.viewH * 0.05 - i * 0.02, 0.2);
      const s = this.viewH * 0.11;
      m.scale.set(s * 2.6, s, 1);
      this.ads.push(m); this.scene.add(m);
    });
  }

  /** Call on window resize. Ignores a 0x0 window (a hidden tab or pane), which would otherwise produce NaNs. */
  resize() {
    const w = innerWidth, h = innerHeight;
    if (w < 2 || h < 2) return;
    this.aspect = w / h;
    this.renderer.setSize(w, h);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.viewH = 2 * CAM_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.viewW = this.viewH * this.aspect;
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.scene.background = paintBackdrop(this.aspect);
    this.layoutCity();
    this.buildLamps();
    this.buildAds();
  }

  toWorld(x: number, y: number): THREE.Vector3 {
    return new THREE.Vector3((x - 0.5) * this.viewW, (0.5 - y) * this.viewH, 0);
  }

  /** A burst of sparks where a target was destroyed. */
  burst(m: Mote) {
    const p = this.toWorld(m.x, m.y);
    const col = m.kind === 'gold' ? 0xffb45a : 0xffe2b0;
    const n = m.kind === 'gold' ? 26 : 14;
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      s.position.copy(p);
      const a = Math.random() * Math.PI * 2, v = 0.7 + Math.random() * 1.8;
      this.sparks.push({ s, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 0.5, life: 1 });
      this.scene.add(s);
    }
  }

  private ensureHud() {
    if (!this.modeEl) {
      this.modeEl = document.getElementById('mode') || (() => {
        const e = document.createElement('div'); e.id = 'mode';
        e.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);font:700 12px/1 Manrope,system-ui,sans-serif;letter-spacing:2px;text-transform:uppercase;padding:6px 12px;border-radius:999px;background:rgba(10,12,20,0.55);border:1px solid rgba(255,233,207,0.25);color:#cfe8ff;pointer-events:none;z-index:5';
        document.body.appendChild(e); return e;
      })();
    }
    if (!this.chargeFill) {
      const wrap = document.getElementById('charge-wrap') || (() => {
        const w = document.createElement('div'); w.id = 'charge-wrap';
        w.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);width:min(320px,60vw);height:8px;border-radius:999px;background:rgba(10,12,20,0.5);border:1px solid rgba(255,233,207,0.2);overflow:hidden;pointer-events:none;z-index:5';
        document.body.appendChild(w); return w;
      })();
      this.chargeFill = wrap.querySelector('#charge-fill') as HTMLElement || (() => {
        const f = document.createElement('div'); f.id = 'charge-fill';
        f.style.cssText = 'height:100%;width:0%;background:#6fd6ff;transition:width 0.05s linear;';
        wrap.appendChild(f); return f;
      })();
    }
  }

  private setModeLabel() {
    if (!this.modeEl) return;
    const mode = (window as unknown as { __game?: { mode?: string } }).__game?.mode ?? 'none';
    this.modeEl.textContent = mode === 'camera' ? '摄像头' : mode === 'pointer' ? '鼠标' : mode === 'bot' ? '自动演示' : '';
  }

  render(w: World, hand: { x: number; y: number; pinch: number } | null, dt: number, t: number) {
    w.live = true;
    this.ensureHud();

    // ---- charge state machine (pinch proxies fist: >=PINCH_ON begins, <=PINCH_OFF fires) ----
    const pinch = hand ? hand.pinch : 0;
    if (hand) this.aim = { x: hand.x, y: hand.y };
    if (w.phase !== 'play') {
      this.charging = false; this.chargeS = 0;
    } else {
      if (!this.charging && pinch >= PINCH_ON) { this.charging = true; this.chargeS = 0; }
      if (this.charging) {
        if (pinch >= PINCH_OFF) {
          this.chargeS += dt;
        } else {
          // fist → open transition detected this frame: fire with the accumulated charge
          const power = chargePower(this.chargeS);
          const destroyed = fire(w, this.aim.x, this.aim.y, this.chargeS, this.aspect);
          this.charging = false; this.chargeS = 0;
          const snd = activeSound();
          snd?.launch(power);
          for (const m of destroyed) { this.burst(m); snd?.crack(); snd?.chime(w.combo, m.kind === 'gold'); }
        }
      }
      if (!hand) { this.charging = false; this.chargeS = 0; } // hand lost: cancel the charge
    }
    w.lastPinch = this.prevPinch;
    this.prevPinch = pinch;
    activeSound()?.charge(this.charging ? chargePower(this.chargeS) : 0);

    // ---- targets: one sprite each, created and removed as the rules add and remove them ----
    const alive = new Set<number>();
    for (const m of w.motes) {
      alive.add(m.id);
      let s = this.sprites.get(m.id);
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.debrisTex, color: m.kind === 'gold' ? 0xffd9a0 : 0xffffff, transparent: true, depthWrite: false }));
        this.sprites.set(m.id, s); this.scene.add(s);
      }
      const p = this.toWorld(m.x, m.y);
      s.position.copy(p).setZ(0.6);
      const pulse = 1 + Math.sin(t * 3 + m.seed) * 0.1;
      const size = m.r * this.viewH * 6.5 * pulse;
      s.scale.set(size, size, 1);
      s.material.opacity = Math.min(1, m.age * 2) * Math.min(1, (m.y + 0.05) * 5);
    }
    for (const [id, s] of this.sprites) if (!alive.has(id)) { this.scene.remove(s); s.material.dispose(); this.sprites.delete(id); }

    // ---- sparks ----
    for (const k of this.sparks) {
      k.life -= dt * 1.6;
      k.s.position.x += k.vx * dt; k.s.position.y += k.vy * dt;
      k.vy -= 1.2 * dt;
      const size = 0.22 * k.life + 0.04;
      k.s.scale.set(size, size, 1);
      k.s.material.opacity = Math.max(0, k.life);
    }
    for (const k of this.sparks.filter((q) => q.life <= 0)) { this.scene.remove(k.s); k.s.material.dispose(); }
    this.sparks = this.sparks.filter((q) => q.life > 0);

    // ---- palm orb + crosshair: follow the palm, grow and shift cyan→orange while charging ----
    const power = this.charging ? chargePower(this.chargeS) : 0;
    const orbMat = this.orb.material as THREE.SpriteMaterial;
    const crossMat = this.cross.material as THREE.SpriteMaterial;
    const target = hand ? 1 : 0;
    orbMat.opacity += (target * (0.85 + power * 0.15) - orbMat.opacity) * Math.min(1, dt * 12);
    crossMat.opacity += (target * 0.8 - crossMat.opacity) * Math.min(1, dt * 10);
    if (hand) {
      const p = this.toWorld(hand.x, hand.y).setZ(1);
      this.orb.position.copy(p); this.cross.position.copy(p);
      const base = this.viewH * 0.06;
      const orbSize = base * (1 + power * 2.4);
      this.orb.scale.set(orbSize, orbSize, 1);
      // cyan (0x6fd6ff) → orange (0xff923a) as charge builds
      const c = new THREE.Color(0x6fd6ff).lerp(new THREE.Color(0xff923a), power);
      orbMat.color.copy(c);
      // crosshair shrinks and turns warm as the fist tightens (tension)
      const crossSize = this.viewH * 0.17 * (1 - power * 0.45);
      this.cross.scale.set(crossSize, crossSize, 1);
      crossMat.color.copy(c);
    }

    // billboards flicker gently
    for (let i = 0; i < this.ads.length; i++) {
      (this.ads[i].material as THREE.MeshBasicMaterial).opacity = 0.85 + Math.sin(t * 4 + i * 2) * 0.12;
    }

    this.setModeLabel();
    if (this.chargeFill) {
      this.chargeFill.style.width = `${Math.round(power * 100)}%`;
      this.chargeFill.style.background = power > 0.66 ? '#ff923a' : '#6fd6ff';
    }

    this.renderer.render(this.scene, this.camera);
  }
}
