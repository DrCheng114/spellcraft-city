/** 日常活动 NPC 的实例化渲染：只读取 CityActivities 的位置与活动类型。 */
import * as THREE from 'three';
import type { ActivityActor, ActivityKind } from './city-activities';

const MAX_ACTOR = 30;
const BODY_COLOR: Record<ActivityKind, number> = {
  camp: 0x9c6a3c, boat: 0xd8e2ea, fish: 0x4f7f9c, shop: 0x7c6da0, stroll: 0x5c7f72,
};
const SKIN = [0xd8ac8a, 0xc08c70, 0xe4c2a4];

export class ActivityView {
  private group = new THREE.Group();
  private torso: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private arms: THREE.InstancedMesh[] = [];
  private legs: THREE.InstancedMesh[] = [];
  private boats: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private scale = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.04 });
    this.torso = this.make(new THREE.BoxGeometry(0.6, 0.84, 0.34), mat);
    this.head = this.make(new THREE.SphereGeometry(0.25, 8, 6), mat);
    for (let i = 0; i < 2; i++) {
      this.arms.push(this.make(new THREE.BoxGeometry(0.16, 0.7, 0.16), mat));
      this.legs.push(this.make(new THREE.BoxGeometry(0.2, 0.76, 0.22), mat));
    }
    this.boats = this.make(new THREE.BoxGeometry(0.9, 0.34, 2.2), mat);
  }

  private make(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, MAX_ACTOR);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private part(mesh: THREE.InstancedMesh, i: number, a: ActivityActor, lx: number, y: number, lz: number, rx: number, rz: number, yOff: number, size: number, color: number, yaw: number) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.pos.set(a.x + (lx * c + lz * s) * size, y * size + yOff, a.z + (-lx * s + lz * c) * size);
    this.quat.setFromEuler(this.euler.set(rx, yaw, rz, 'YXZ'));
    this.scale.setScalar(size);
    this.matrix.compose(this.pos, this.quat, this.scale);
    mesh.setMatrixAt(i, this.matrix);
    mesh.setColorAt(i, this.color.setHex(color));
  }

  sync(actors: ActivityActor[], now: number, camera: THREE.Camera, mobile: boolean) {
    const count = Math.min(actors.length, MAX_ACTOR);
    const meshes = [this.torso, this.head, ...this.arms, ...this.legs, this.boats];
    let boatIndex = 0;
    for (let i = 0; i < count; i++) {
      const a = actors[i];
      if (mobile && Math.hypot(camera.position.x - a.x, camera.position.z - a.z) > 70) {
        for (const mesh of meshes) { this.scale.setScalar(0); this.matrix.compose(this.pos.set(0, -100, 0), this.quat.identity(), this.scale); mesh.setMatrixAt(i, this.matrix); }
        continue;
      }
      const size = 0.9 + (a.seed % 5) * 0.03;
      const body = BODY_COLOR[a.kind];
      const skin = SKIN[a.seed % 3];
      const walking = a.moving || a.kind === 'stroll';
      const walk = walking ? Math.sin(now * 0.008 + a.seed) : 0;
      let yOff = walking ? Math.abs(walk) * 0.03 : 0;
      let armSwing = walking ? walk * 0.5 : 0;
      let tilt = 0;
      if (a.kind === 'camp') { yOff -= 0.32; armSwing = -0.55 + Math.sin(now * 0.003 + a.seed) * 0.12; }
      else if (a.kind === 'fish') { armSwing = -1.75 + Math.sin(now * 0.002 + a.seed) * 0.08; tilt = -0.06; }
      else if (a.kind === 'shop') { armSwing = -0.25 + Math.sin(now * 0.005 + a.seed) * 0.18; }
      else if (a.kind === 'boat') {
        yOff += Math.sin(now * 0.0022 + a.seed) * 0.07;
        armSwing = -0.9 + Math.sin(now * 0.004 + a.seed) * 0.5;
        tilt = Math.sin(now * 0.0022 + a.seed) * 0.05;
        // 小船
        this.pos.set(a.x, 0.16 + yOff * 0.5, a.z);
        this.quat.setFromEuler(this.euler.set(0, a.facing, 0, 'YXZ'));
        this.scale.set(1, 1, 1);
        this.matrix.compose(this.pos, this.quat, this.scale);
        this.boats.setMatrixAt(boatIndex, this.matrix);
        this.boats.setColorAt(boatIndex, this.color.setHex(0x8b6a4a));
        boatIndex++;
      }
      this.part(this.torso, i, a, 0, 1.02 + (a.kind === 'camp' ? -0.32 : 0), 0, 0, tilt, yOff, size, body, a.facing);
      this.part(this.head, i, a, 0, 1.68 + (a.kind === 'camp' ? -0.32 : 0), 0, 0, tilt, yOff, size, skin, a.facing);
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        const swing = a.kind === 'stroll' || a.moving ? armSwing * sign : armSwing;
        this.part(this.arms[side], i, a, sign * 0.42, 1.02, 0, swing, tilt, yOff, size, body, a.facing);
        this.part(this.legs[side], i, a, sign * 0.17, 0.42, 0, 0, tilt, yOff, size, 0x2f3844, a.facing);
      }
    }
    this.boats.count = boatIndex;
    this.boats.instanceMatrix.needsUpdate = true;
    if (this.boats.instanceColor) this.boats.instanceColor.needsUpdate = true;
    for (const mesh of [this.torso, this.head, ...this.arms, ...this.legs]) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
