/** NPC 实例化人形渲染：只读取 Combat 状态，不在这里保存生命值或推进规则。 */
import * as THREE from 'three';
import type { NPC } from './combat';

const MAX_CITIZEN = 32;
const MAX_ENEMY = 28;
const CITIZEN_COLORS = [0x4f88a8, 0xb27668, 0x6f9a72, 0x9a7bac, 0xb49558, 0x608d91];
/** 敌人配色：暗紫 / 焦黑 / 暗红，靠自发光与平民的浅色衣柜彻底分开。 */
const ENEMY_BODY = [0x241528, 0x2c1220, 0x1a1a2e, 0x301a1a];
const ENEMY_SKIN = [0x3a1c33, 0x2b1a2e, 0x40202a];
const ENEMY_EYE = [0x8ef6ff, 0xff5470, 0xb98cff];

export class NpcView {
  private group = new THREE.Group();
  // 市民
  private torso: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private arms: THREE.InstancedMesh[] = [];
  private legs: THREE.InstancedMesh[] = [];
  // 敌人：更宽更驼的躯干、骨角、发光眼、背部骨刺、脚下光环
  private eTorso: THREE.InstancedMesh;
  private eHead: THREE.InstancedMesh;
  private eArms: THREE.InstancedMesh[] = [];
  private eLegs: THREE.InstancedMesh[] = [];
  private eHorns: THREE.InstancedMesh[] = [];
  private eEyes: THREE.InstancedMesh[] = [];
  private eSpikes: THREE.InstancedMesh;
  private eAura: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private scale = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private color = new THREE.Color();
  /** 玩家击败怪物后，附近市民会抬起手臂致敬一小段时间。 */
  private salutes = new Map<number, number>();

  /** 标记范围内的市民向玩家致敬（击败怪物、被救起时由 main 调用）。 */
  saluteNear(npcs: NPC[], x: number, z: number, now: number, radius = 26, duration = 2800) {
    for (const n of npcs) {
      if (n.kind !== 'citizen' || n.state === 'down' || n.state === 'reacting') continue;
      if (Math.hypot(n.x - x, n.z - z) > radius) continue;
      this.salutes.set(n.id, now + duration);
    }
    for (const [id, until] of this.salutes) if (until <= now) this.salutes.delete(id);
  }

  /** 正在致敬的市民数量（测试 / 验收用）。 */
  saluteCount(now: number): number {
    let count = 0;
    for (const [, until] of this.salutes) if (until > now) count++;
    return count;
  }

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.05 });
    this.torso = this.make(new THREE.BoxGeometry(0.62, 0.86, 0.34), material, MAX_CITIZEN);
    this.head = this.make(new THREE.SphereGeometry(0.27, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, emissive: 0x221111, emissiveIntensity: 0.25 }), MAX_CITIZEN);
    for (let i = 0; i < 2; i++) {
      this.arms.push(this.make(new THREE.BoxGeometry(0.17, 0.74, 0.17), material, MAX_CITIZEN));
      this.legs.push(this.make(new THREE.BoxGeometry(0.21, 0.78, 0.23), material, MAX_CITIZEN));
    }

    // ---- 敌人：暗色自发光躯壳 ----
    const hide = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.42, emissive: 0x160b26, emissiveIntensity: 0.32 });
    const hideHead = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.34, emissive: 0x24102e, emissiveIntensity: 0.38 });
    const bone = new THREE.MeshStandardMaterial({ color: 0xe6ddd0, roughness: 0.45, metalness: 0.1, emissive: 0x2a1a14, emissiveIntensity: 0.25 });
    const eye = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    const aura = new THREE.MeshBasicMaterial({ color: 0x7a2bff, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
    this.eTorso = this.make(new THREE.DodecahedronGeometry(0.58, 0), hide, MAX_ENEMY);
    this.eHead = this.make(new THREE.IcosahedronGeometry(0.3, 0), hideHead, MAX_ENEMY);
    for (let i = 0; i < 2; i++) {
      this.eArms.push(this.make(new THREE.ConeGeometry(0.17, 1.05, 5), hide, MAX_ENEMY));
      this.eLegs.push(this.make(new THREE.BoxGeometry(0.24, 0.8, 0.26), hide, MAX_ENEMY));
      this.eHorns.push(this.make(new THREE.ConeGeometry(0.085, 0.48, 5), bone, MAX_ENEMY));
      this.eEyes.push(this.make(new THREE.SphereGeometry(0.078, 7, 6), eye, MAX_ENEMY));
    }
    this.eSpikes = this.make(new THREE.ConeGeometry(0.09, 0.4, 4), bone, MAX_ENEMY * 3);
    this.eAura = this.make(new THREE.CircleGeometry(0.95, 18), aura, MAX_ENEMY);
  }

  private make(geo: THREE.BufferGeometry, mat: THREE.Material, max: number) {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false;
    mesh.renderOrder = mat instanceof THREE.MeshBasicMaterial ? 2 : 0;
    this.group.add(mesh); return mesh;
  }

  private part(mesh: THREE.InstancedMesh, i: number, n: NPC, lx: number, y: number, lz: number, sx: number, sy: number, sz: number, rx: number, rz: number, yOff: number, size: number, color: number, yaw = n.dir) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.pos.set(n.x + (lx * c + lz * s) * size, y * size + yOff, n.z + (-lx * s + lz * c) * size);
    this.quat.setFromEuler(this.euler.set(rx, yaw, rz, 'YXZ'));
    this.scale.set(sx * size, sy * size, sz * size);
    this.matrix.compose(this.pos, this.quat, this.scale); mesh.setMatrixAt(i, this.matrix);
    mesh.setColorAt(i, this.color.setHex(color));
  }

  /** 统一的反应表现：返回姿态修正，市民与敌人共用，只是配色不同。 */
  private reactionPose(n: NPC, now: number, enemy: boolean) {
    const pose = { body: -1, skin: -1, yOff: 0, tilt: 0, armRaise: 0, jitter: 0, yaw: n.dir };
    if (n.state !== 'reacting' || !n.reaction) return pose;
    const p = 1 - Math.max(0, Math.min(1, (n.stateUntil - now) / 2400));
    switch (n.reaction) {
      case 'freeze': pose.body = 0x82d9ed; pose.skin = 0xc3f3ff; break;
      case 'burn': pose.body = 0xb94c24; pose.skin = 0xffa044; pose.jitter = Math.sin(now * 0.045 + n.seed) * 0.055; break;
      case 'bloom': pose.body = enemy ? 0x704f86 : 0x5f9c68; pose.skin = 0xd5ffc8; pose.armRaise = -2.35; pose.yOff = Math.sin(p * Math.PI) * 0.45; break;
      case 'launch': pose.tilt = p * 1.45; pose.yOff = Math.sin(p * Math.PI) * (enemy ? 2.4 : 1.2); pose.body = 0x86679f; break;
      case 'shock': pose.body = 0xd5b946; pose.skin = 0xfff0a0; pose.jitter = Math.sin(now * 0.07 + n.seed) * 0.09; pose.tilt = Math.sin(now * 0.06) * 0.14; break;
      case 'petrify': pose.body = 0x77736b; pose.skin = 0xaaa59b; break;
      case 'ascend': pose.yOff = Math.sin(p * Math.PI * 0.75) * (enemy ? 5 : 2.4); pose.armRaise = -2.7; pose.body = 0x6c9db3; break;
      case 'spin': pose.yaw += p * Math.PI * 7; pose.yOff = Math.sin(p * Math.PI) * 2; pose.armRaise = -1.4; pose.body = 0x72bdd1; break;
    }
    return pose;
  }

  sync(npcs: NPC[], now: number, camera: THREE.Camera, mobile: boolean) {
    let ci = 0;
    let ei = 0;
    const citizenMeshes = [this.torso, this.head, ...this.arms, ...this.legs];
    const enemyMeshes = [this.eTorso, this.eHead, ...this.eArms, ...this.eLegs, ...this.eHorns, ...this.eEyes, this.eSpikes, this.eAura];

    for (const n of npcs) {
      const enemy = n.kind === 'enemy';
      if (enemy ? ei >= MAX_ENEMY : ci >= MAX_CITIZEN) continue;
      const index = enemy ? ei : ci;
      if (mobile && n.state !== 'reacting' && Math.hypot(camera.position.x - n.x, camera.position.z - n.z) > 60) {
        const meshes = enemy ? enemyMeshes : citizenMeshes;
        for (const mesh of meshes) { this.scale.setScalar(0); this.matrix.compose(this.pos.set(0, -100, 0), this.quat.identity(), this.scale); mesh.setMatrixAt(index, this.matrix); }
        if (enemy) ei++; else ci++;
        continue;
      }
      if (enemy) { this.drawEnemy(n, index, now); ei++; } else { this.drawCitizen(n, index, now, camera); ci++; }
    }

    this.torso.count = ci; this.head.count = ci; this.arms[0].count = ci; this.arms[1].count = ci; this.legs[0].count = ci; this.legs[1].count = ci;
    for (const mesh of [this.eTorso, this.eHead, this.eArms[0], this.eArms[1], this.eLegs[0], this.eLegs[1], this.eHorns[0], this.eHorns[1], this.eEyes[0], this.eEyes[1], this.eAura]) mesh.count = ei;
    this.eSpikes.count = ei * 3;
    for (const mesh of [...citizenMeshes, ...enemyMeshes]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private drawCitizen(n: NPC, i: number, now: number, camera: THREE.Camera) {
    const pose = this.reactionPose(n, now, false);
    let body = pose.body >= 0 ? pose.body : (n.color ?? CITIZEN_COLORS[n.seed % CITIZEN_COLORS.length]);
    let skin = pose.skin >= 0 ? pose.skin : [0xd6aa88, 0xbb896d, 0xe2bfa0][n.seed % 3];
    let { tilt, yOff, armRaise, jitter, yaw } = pose;
    const size = 0.94 + (n.seed % 5) * 0.025;
    let walk = 0;
    if (n.state === 'wander' || n.state === 'flee' || n.state === 'chase') {
      walk = Math.sin(now * 0.009 + n.seed) * (n.state === 'wander' ? 0.45 : 0.75);
      yOff = Math.abs(Math.sin(now * 0.009 + n.seed)) * 0.035;
    }
    const down = n.state === 'down';
    if (down) { tilt = Math.PI / 2; yOff = -0.58; body = 0x52545b; skin = 0x80766f; }
    const saluteUntil = this.salutes.get(n.id) ?? 0;
    if (!down && saluteUntil > now) {
      armRaise = -2.45;
      yaw = Math.atan2(camera.position.x - n.x, camera.position.z - n.z);
      yOff = Math.abs(Math.sin(now * 0.01 + n.seed)) * 0.05;
    }
    const baseY = down ? 0.65 : 1.04;
    this.part(this.torso, i, n, jitter, baseY, 0, 1, 1, 1, 0, tilt, yOff, size, body, yaw);
    this.part(this.head, i, n, jitter + (down ? 0.62 : 0), down ? 0.63 : 1.72, 0, 1, 1, 1, 0, tilt, yOff, size, skin, yaw);
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      const swing = armRaise || walk * sign;
      this.part(this.arms[side], i, n, sign * 0.43 + jitter, down ? 0.45 : 1.05, down ? sign * 0.22 : 0, 1, 1, 1, swing, tilt, yOff, size, body, yaw);
      this.part(this.legs[side], i, n, sign * 0.18 + jitter, down ? 0.28 : 0.43, down ? sign * 0.38 : 0, 1, 1, 1, down ? 0 : -walk * sign, tilt, yOff, size, 0x303944, yaw);
    }
  }

  /**
   * 敌人：驼背、利爪、双角、发光眼、背部骨刺与脚下紫色光环。
   * 体型比市民大一档，配合暗色自发光材质，一眼就能和「红衣 NPC」区分开。
   */
  private drawEnemy(n: NPC, i: number, now: number) {
    const pose = this.reactionPose(n, now, true);
    const tier = n.tier ?? 'normal';
    const defaultBody = tier === 'boss' ? 0x17132d : tier === 'elite' ? 0x4a203c : ENEMY_BODY[n.seed % ENEMY_BODY.length];
    const defaultSkin = tier === 'boss' ? 0x39294f : tier === 'elite' ? 0x60304c : ENEMY_SKIN[n.seed % ENEMY_SKIN.length];
    let body = pose.body >= 0 ? pose.body : defaultBody;
    let skin = pose.skin >= 0 ? pose.skin : defaultSkin;
    let { tilt, yOff, armRaise, jitter, yaw } = pose;
    const tierScale = tier === 'boss' ? 1.85 : tier === 'elite' ? 1.3 : 1;
    const size = (1.28 + (n.seed % 4) * 0.07) * tierScale;
    const down = n.state === 'down';
    const moving = n.state === 'chase' || n.state === 'wander' || n.state === 'flee';
    const step = moving ? Math.sin(now * 0.012 + n.seed) : 0;
    // 呼吸 / 怒气起伏：躯干上下轻微浮动，让静态敌人也不是一尊雕像
    const breath = Math.sin(now * 0.003 + n.seed) * 0.03;
    yOff += breath;
    if (down) { tilt = Math.PI / 2.1; yOff = -0.66; body = 0x241a24; skin = 0x2f2030; }
    const crouch = 0.16;
    const torsoY = down ? 0.62 : 1.02 - crouch;
    const headY = down ? 0.6 : 1.62 - crouch;
    this.part(this.eTorso, i, n, jitter, torsoY, 0.04, 1, 1.35, 0.86, down ? 0 : 0.22, tilt, yOff, size, body, yaw);
    this.part(this.eHead, i, n, jitter, headY, 0.16, 1, 0.94, 0.96, down ? 0 : 0.18, tilt, yOff, size, skin, yaw);
    // 双角：向后上方斜挑
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      this.part(this.eHorns[side], i, n, sign * 0.2 + jitter, headY + 0.3, 0.02, 1, 1, 1, -0.38, sign * 0.46 + tilt, yOff, size, 0xe6ddd0, yaw);
      // 发光眼：贴在头部正面外侧，跟随呼吸一闪一闪
      const blink = 0.78 + 0.22 * Math.sin(now * 0.006 + n.seed * 0.7);
      const eyeColor = tier === 'boss' ? 0xffd875 : tier === 'elite' ? 0xff7fd8 : ENEMY_EYE[n.seed % ENEMY_EYE.length];
      this.part(this.eEyes[side], i, n, sign * 0.13 + jitter, headY + 0.04, 0.44, blink, blink, blink, 0, tilt, yOff, size, eyeColor, yaw);
      // 前伸的爪臂
      const raise = armRaise || (down ? 0 : 0.5 + step * 0.25 * sign);
      this.part(this.eArms[side], i, n, sign * 0.5 + jitter, down ? 0.42 : 0.92 - crouch, down ? sign * 0.24 : 0.12, 1, 1, 1, raise, tilt, yOff, size, body, yaw);
      this.part(this.eLegs[side], i, n, sign * 0.2 + jitter, down ? 0.26 : 0.4, down ? sign * 0.4 : 0, 1, 1, 1, down ? 0 : -step * 0.5 * sign, tilt, yOff, size, 0x1a1420, yaw);
    }
    // 背部骨刺：三根沿脊椎排开
    for (let k = 0; k < 3; k++) {
      this.part(this.eSpikes, i * 3 + k, n, jitter, 0.72 + k * 0.24 - crouch, -0.2 - k * 0.03, 1 - k * 0.16, 1 - k * 0.12, 1 - k * 0.16,
        -0.9 - tilt * 0.4, tilt, yOff, size, 0xd8cfc2, yaw);
    }
    // 脚下光环：只有活着的敌人才显示
    const auraScale = down ? 0 : 1;
    const auraColor = tier === 'boss' ? 0xf0ce8c : tier === 'elite' ? 0xd858c8 : 0x8a3bff;
    this.part(this.eAura, i, n, jitter, 0.06, 0, auraScale, auraScale, auraScale, -Math.PI / 2, 0, yOff * 0.2, size, auraColor, yaw);
  }
}
