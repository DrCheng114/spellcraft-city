/** 灾害可视化：火焰锥、冰晶、废墟块，全部实例化并按强度脉动。 */
import * as THREE from 'three';
import type { Hazard, HazardKind } from './hazards';

const MAX_FIRE = 120;
const MAX_ICE = 90;
const MAX_RUBBLE = 60;

export class HazardView {
  private group = new THREE.Group();
  private flames: THREE.InstancedMesh;
  private ice: THREE.InstancedMesh;
  private rubble: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private pos = new THREE.Vector3();
  private scale = new THREE.Vector3();
  private color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.82,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const iceMat = new THREE.MeshStandardMaterial({
      color: 0xbfefff, transparent: true, opacity: 0.62, roughness: 0.15,
      metalness: 0.1, emissive: 0x3f7f9f, emissiveIntensity: 0.5,
    });
    const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x6b6a66, roughness: 0.95, metalness: 0.05 });
    this.flames = this.make(new THREE.ConeGeometry(0.5, 1, 6), flameMat, MAX_FIRE);
    this.ice = this.make(new THREE.OctahedronGeometry(0.6, 0), iceMat, MAX_ICE);
    this.rubble = this.make(new THREE.DodecahedronGeometry(0.7, 0), rubbleMat, MAX_RUBBLE);
  }

  private make(geo: THREE.BufferGeometry, mat: THREE.Material, max: number) {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private place(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry: number, color: number) {
    this.quat.setFromEuler(this.euler.set(0, ry, 0, 'YXZ'));
    this.pos.set(x, y, z);
    this.scale.set(sx, sy, sz);
    this.matrix.compose(this.pos, this.quat, this.scale);
    mesh.setMatrixAt(index, this.matrix);
    mesh.setColorAt(index, this.color.setHex(color));
  }

  sync(hazards: Hazard[], now: number, mobile: boolean) {
    let f = 0, i = 0, r = 0;
    // 移动端只画离镜头近的灾害，远处交给雾。
    const near = mobile ? hazards.filter((h) => Math.hypot(h.x, h.z) < 130) : hazards;
    for (const [index, h] of near.entries()) {
      if (h.kind === 'fire') {
        const tongues = mobile ? 2 : 3;
        for (let k = 0; k < tongues && f < MAX_FIRE; k++) {
          const a = (k / tongues) * Math.PI * 2 + index;
          const off = (h.radius * 0.42) * Math.cos(a);
          const off2 = (h.radius * 0.42) * Math.sin(a);
          const pulse = 0.75 + 0.35 * Math.sin(now / 130 + index * 2.1 + k);
          const height = (1.6 + (h.strength ?? 1) * 2.4) * pulse;
          const wide = (0.9 + (h.strength ?? 1) * 0.5) * (0.8 + 0.25 * Math.cos(now / 90 + k));
          this.place(this.flames, f, h.x + off, height / 2, h.z + off2, wide, height, wide, a, k === 1 ? 0xffd27a : k === 0 ? 0xff7a24 : 0xff4d1a);
          f++;
        }
      } else if (h.kind === 'ice') {
        const crystals = mobile ? 2 : 4;
        for (let k = 0; k < crystals && i < MAX_ICE; k++) {
          const a = (k / crystals) * Math.PI * 2 + index * 0.7;
          const rad = h.radius * 0.45 * (0.4 + ((index + k * 7) % 5) / 6);
          const height = 1.1 + ((index * 13 + k * 5) % 7) * 0.32;
          this.place(this.ice, i, h.x + Math.cos(a) * rad, height / 2, h.z + Math.sin(a) * rad, 0.7, height, 0.7, a, 0xcfeeff);
          i++;
        }
      } else {
        const chunks = mobile ? 2 : 3;
        for (let k = 0; k < chunks && r < MAX_RUBBLE; k++) {
          const a = (k / chunks) * Math.PI * 2 + index * 1.3;
          const rad = h.radius * 0.5 * (0.3 + ((index + k * 3) % 4) / 5);
          this.place(this.rubble, r, h.x + Math.cos(a) * rad, 0.5, h.z + Math.sin(a) * rad, 1.1, 0.9, 1.1, a, 0x6b6a66);
          r++;
        }
      }
    }
    this.flames.count = f; this.ice.count = i; this.rubble.count = r;
    for (const mesh of [this.flames, this.ice, this.rubble]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** 消防水柱 / 医护治疗的小范围特效（供 scene 复用）。 */
  static isHazardKind(kind: string): kind is HazardKind {
    return kind === 'fire' || kind === 'ice' || kind === 'rubble';
  }
}
