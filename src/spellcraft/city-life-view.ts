/** 车辆与职业 NPC 的实例化渲染：只读 CityLife 的位置，不做任何规则推进。 */
import * as THREE from 'three';
import { ROAD_STEP, signalFor, type Responder, type Vehicle, type VehicleKind } from './city-life';

const MAX_VEHICLES = 56;
const MAX_RESPONDERS = 10;
/** 红绿灯覆盖的路口范围（-120..120，每 30m 一个）。 */
const SIGNAL_EXTENT = 120;
/** 信号杆立在路口四角的人行道上（马路半宽 5m）。 */
const SIGNAL_OFFSET = 6.4;
/** 每个路口 4 根杆、每根杆 2 个灯头（分别管 x / z 两个方向），每灯头 3 颗灯珠。 */
const SIGNAL_LINES = Math.floor(SIGNAL_EXTENT / ROAD_STEP) * 2 + 1;
const SIGNAL_INTERSECTIONS = SIGNAL_LINES * SIGNAL_LINES;
const SIGNAL_POLES = SIGNAL_INTERSECTIONS * 4;
const SIGNAL_HEADS = SIGNAL_POLES * 2;
const SIGNAL_LAMPS = SIGNAL_HEADS * 3;
const SIGNAL_COLORS = { green: 0x3ce38a, yellow: 0xffc53d, red: 0xff3b4e } as const;
/** 熄灭的灯珠颜色（深色玻璃）。 */
const SIGNAL_DARK = { red: 0x2a1418, yellow: 0x2a2418, green: 0x14261c } as const;

/** 车身体积（宽 / 高 / 长，米）。 */
const SIZE: Record<VehicleKind, [number, number, number]> = {
  car: [1.9, 1.25, 4.3],
  van: [2.1, 2.15, 5.2],
  taxi: [1.9, 1.3, 4.3],
  bus: [2.4, 2.9, 9.4],
  police: [2.0, 1.5, 4.6],
  fire: [2.5, 3.1, 8.4],
  ambulance: [2.2, 2.3, 5.6],
};

/** 制服主色、反光背心、帽子：越显眼越容易在街上一眼认出职业。 */
const PROFESSION_COLOR: Record<Responder['kind'], number> = {
  police: 0x24407f,
  fire: 0xa8341c,
  medic: 0xeef4fa,
};
const PROFESSION_ACCENT: Record<Responder['kind'], number> = {
  police: 0xf2d94a,
  fire: 0xffe066,
  medic: 0x2f8fdd,
};
const PROFESSION_CAP: Record<Responder['kind'], number> = {
  police: 0x16224a,
  fire: 0xc23a1c,
  medic: 0xffffff,
};
/** 职业车辆的车身反光条。 */
const VEHICLE_STRIPE: Partial<Record<VehicleKind, number>> = {
  police: 0xe8eefc,
  fire: 0xffd34d,
  ambulance: 0xff5a5a,
};

export class CityLifeView {
  private group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private cabin: THREE.InstancedMesh;
  private bar: THREE.InstancedMesh;
  private person: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private stripe: THREE.InstancedMesh;
  private vest: THREE.InstancedMesh;
  private cap: THREE.InstancedMesh;
  private signalPole: THREE.InstancedMesh;
  private signalArm: THREE.InstancedMesh;
  private signalHead: THREE.InstancedMesh;
  private signalLamp: THREE.InstancedMesh;
  private wheel: THREE.InstancedMesh;
  /** 每颗灯珠管哪个方向、是什么颜色位（0 红 / 1 黄 / 2 绿）。 */
  private lampAxis: ('x' | 'z')[] = [];
  private lampRole: number[] = [];
  private lastSignal: { x: string; z: string } = { x: '', z: '' };
  private matrix = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private wheelQuat = new THREE.Quaternion();
  private wheelEuler = new THREE.Euler();
  private pos = new THREE.Vector3();
  private scale = new THREE.Vector3();
  private color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.32 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.16, metalness: 0.7, emissive: 0x0a1420, emissiveIntensity: 0.4 });
    const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff3344, emissiveIntensity: 1.4, roughness: 0.4 });
    const personMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.05 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xd8b49a, roughness: 0.85 });
    this.body = this.make(new THREE.BoxGeometry(1, 1, 1), bodyMat, MAX_VEHICLES);
    this.cabin = this.make(new THREE.BoxGeometry(1, 1, 1), glassMat, MAX_VEHICLES);
    this.bar = this.make(new THREE.BoxGeometry(1, 1, 1), barMat, MAX_VEHICLES);
    this.person = this.make(new THREE.BoxGeometry(0.52, 0.78, 0.32), personMat, MAX_RESPONDERS);
    this.head = this.make(new THREE.SphereGeometry(0.2, 8, 6), headMat, MAX_RESPONDERS);
    this.stripe = this.make(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true }), MAX_VEHICLES);
    this.vest = this.make(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true }), MAX_RESPONDERS);
    this.cap = this.make(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 }), MAX_RESPONDERS);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x22282f, roughness: 0.7, metalness: 0.35 });
    const headBoxMat = new THREE.MeshStandardMaterial({ color: 0x181d24, roughness: 0.55, metalness: 0.4 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    this.signalPole = this.make(new THREE.CylinderGeometry(0.09, 0.11, 1, 6), poleMat, SIGNAL_POLES);
    this.signalArm = this.make(new THREE.BoxGeometry(1, 1, 1), poleMat, SIGNAL_HEADS);
    this.signalHead = this.make(new THREE.BoxGeometry(0.34, 1.24, 0.34), headBoxMat, SIGNAL_HEADS);    this.signalLamp = this.make(new THREE.SphereGeometry(0.135, 8, 6), lampMat, SIGNAL_LAMPS);
    this.wheel = this.make(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10), new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.85, metalness: 0.1 }), MAX_VEHICLES * 4);
    this.buildSignals();
  }

  /**
   * 路口红绿灯：四个角各一根杆，每根杆伸出两条横臂，挂两个三灯头灯箱，
   * 分别控制「沿 x 走」和「沿 z 走」的车流——现实里四个方向都有灯，而不是路中间一个球。
   */
  private buildSignals() {
    let pi = 0, ai = 0, hi = 0, li = 0;
    for (let x = -SIGNAL_EXTENT; x <= SIGNAL_EXTENT; x += ROAD_STEP) {
      for (let z = -SIGNAL_EXTENT; z <= SIGNAL_EXTENT; z += ROAD_STEP) {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const px = x + sx * SIGNAL_OFFSET, pz = z + sz * SIGNAL_OFFSET;
            const mastH = 4.6;
            this.place(this.signalPole, pi++, px, mastH / 2, pz, 1, mastH, 1, 0, 0x22282f);
            // 两个灯头：一个管沿 x 的车流（灯面朝 ±x），一个管沿 z 的车流（灯面朝 ±z）
            for (const alongX of [true, false]) {
              const hx = alongX ? px : x + sx * (SIGNAL_OFFSET - 1.5);
              const hz = alongX ? z + sz * (SIGNAL_OFFSET - 1.5) : pz;
              // 横臂（从杆到灯头）
              const mx = (px + hx) / 2, mz = (pz + hz) / 2;
              this.place(this.signalArm, ai++, mx, mastH - 0.55, mz,
                alongX ? Math.max(0.08, Math.abs(px - hx)) : 0.09, 0.09,
                alongX ? 0.09 : Math.max(0.08, Math.abs(pz - hz)), 0, 0x22282f);
              this.place(this.signalHead, hi++, hx, mastH - 0.55, hz, 1, 1, 1, 0, 0x181d24);
              const axis: 'x' | 'z' = alongX ? 'x' : 'z';
              // 灯面朝向路口中心：沿 x 的灯头法线朝 -sx，沿 z 的朝 -sz
              const nx = alongX ? -sx * 0.19 : 0;
              const nz = alongX ? 0 : -sz * 0.19;
              for (let k = 0; k < 3; k++) {
                const oy = (1 - k) * 0.38; // k=0 红（上）/ 1 黄 / 2 绿（下）
                this.place(this.signalLamp, li, hx + nx, mastH - 0.55 + oy, hz + nz, 1, 1, 1, 0, 0xffffff);
                this.lampAxis[li] = axis;
                this.lampRole[li] = k;
                li++;
              }
            }
          }
        }
      }
    }
    this.signalPole.count = pi; this.signalArm.count = ai; this.signalHead.count = hi; this.signalLamp.count = li;
    for (const mesh of [this.signalPole, this.signalArm, this.signalHead, this.signalLamp]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.paintSignals('x', 'green');
    this.paintSignals('z', 'red');
  }

  /** 把某个方向的灯珠刷成当前相位：亮的那颗用信号色，其余压暗。 */
  private paintSignals(axis: 'x' | 'z', color: string) {
    const roleName = ['red', 'yellow', 'green'] as const;
    for (let i = 0; i < this.lampRole.length; i++) {
      if (this.lampAxis[i] !== axis) continue;
      const role = roleName[this.lampRole[i]] ?? 'red';
      const lit = role === color;
      this.signalLamp.setColorAt(i, this.color.setHex(lit ? SIGNAL_COLORS[role] : SIGNAL_DARK[role]));
    }
    if (this.signalLamp.instanceColor) this.signalLamp.instanceColor.needsUpdate = true;
  }

  private make(geo: THREE.BufferGeometry, mat: THREE.Material, max: number) {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private place(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, heading: number, color: number) {
    this.quat.setFromEuler(this.euler.set(0, heading, 0, 'YXZ'));
    this.pos.set(x, y, z);
    this.scale.set(sx, sy, sz);
    this.matrix.compose(this.pos, this.quat, this.scale);
    mesh.setMatrixAt(index, this.matrix);
    mesh.setColorAt(index, this.color.setHex(color));
  }

  /** 四个轮子：按车头方向摆到车身四角，圆柱轴沿车身左右方向。 */
  private placeWheels(index: number, x: number, z: number, w: number, l: number, heading: number) {
    const q = this.wheelQuat.setFromEuler(this.wheelEuler.set(0, heading, Math.PI / 2, 'YXZ'));
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const halfW = w / 2 - 0.04;
    let k = 0;
    for (const dz of [l * 0.32, -l * 0.32]) {
      for (const dx of [-halfW, halfW]) {
        this.pos.set(x + dx * cos + dz * sin, 0.34, z - dx * sin + dz * cos);
        this.scale.set(1, 1, 1);
        this.matrix.compose(this.pos, q, this.scale);
        this.wheel.setMatrixAt(index * 4 + k, this.matrix);
        this.wheel.setColorAt(index * 4 + k, this.color.setHex(0x14161c));
        k++;
      }
    }
  }

  sync(vehicles: Vehicle[], responders: Responder[], now: number, camera: THREE.Camera, mobile: boolean) {
    // 红绿灯：两个方向反相，整条街的同向车共用同一个相位；只在相位变化时刷灯珠颜色。
    const sx = signalFor('x', now), sz = signalFor('z', now);
    if (sx !== this.lastSignal.x) { this.paintSignals('x', sx); this.lastSignal.x = sx; }
    if (sz !== this.lastSignal.z) { this.paintSignals('z', sz); this.lastSignal.z = sz; }
    let n = 0;
    for (const v of vehicles) {
      if (n >= MAX_VEHICLES) break;
      if (mobile && Math.hypot(camera.position.x - v.x, camera.position.z - v.z) > 95) continue;
      const [w, h, l] = SIZE[v.kind] ?? SIZE.car;
      const wheelY = 0.42;
      // 被击毁的车：车身压塌、油漆焦黑、警灯不再闪。
      const wreck = v.wrecked === true;
      const bodyH = wreck ? h * 0.62 : h;
      const bodyColor = wreck ? 0x211c1c : v.color;
      this.placeWheels(n, v.x, v.z, w, l, v.heading);
      this.place(this.body, n, v.x, wheelY + bodyH / 2, v.z, w * (wreck ? 1.06 : 1), bodyH, l, v.heading, bodyColor);
      // 车顶 / 车窗：比车身窄一点、靠前一点
      const cabinH = v.kind === 'bus' || v.kind === 'fire' ? h * 0.5 : h * 0.52;
      this.place(this.cabin, n, v.x, wheelY + bodyH + cabinH / 2 - 0.05, v.z, w * 0.82, cabinH * (wreck ? 0.7 : 1), l * (v.kind === 'bus' || v.kind === 'fire' ? 0.72 : 0.46), v.heading, wreck ? 0x120e0e : 0x0e161f);
      if (v.siren) {
        const blink = Math.floor(now / 180) % 2 === 0;
        this.place(this.bar, n, v.x, wheelY + h + cabinH + 0.12, v.z, w * 0.52, 0.16, 0.42, v.heading, blink ? 0xff2f4a : 0x2f6bff);
      } else {
        this.place(this.bar, n, 0, -200, 0, 0.001, 0.001, 0.001, 0, 0x000000);
      }
      // 职业车辆的反光条：警车白、消防黄、救护红，民用车辆不画；废车不画。
      const stripeColor = wreck ? undefined : VEHICLE_STRIPE[v.kind];
      if (stripeColor !== undefined) {
        this.place(this.stripe, n, v.x, wheelY + h * 0.56, v.z, w * 1.05, h * 0.15, l * 1.05, v.heading, stripeColor);
      } else {
        this.place(this.stripe, n, 0, -200, 0, 0.001, 0.001, 0.001, 0, 0x000000);
      }
      n++;
    }
    this.body.count = n; this.cabin.count = n; this.bar.count = n; this.stripe.count = n;
    this.wheel.count = n * 4;

    let m = 0;
    for (const r of responders) {
      if (m >= MAX_RESPONDERS) break;
      if (r.state !== 'working') continue;
      if (mobile && Math.hypot(camera.position.x - r.x, camera.position.z - r.z) > 95) continue;
      const side = r.seed % 2 === 0 ? 1 : -1;
      const px = r.x + side * 1.9;
      const pz = r.z + 0.4;
      const facing = Math.atan2(r.x - px, r.z - pz);
      this.place(this.person, m, px, 0.95, pz, 1, 1, 1, facing, PROFESSION_COLOR[r.kind]);
      // 高亮反光背心 + 职业帽：远看也能立刻区分警察 / 消防 / 医护。
      this.place(this.vest, m, px, 1.12, pz, 0.62, 0.3, 0.4, facing, PROFESSION_ACCENT[r.kind]);
      this.place(this.cap, m, px, 1.72, pz, 0.36, 0.13, 0.36, facing, PROFESSION_CAP[r.kind]);
      this.place(this.head, m, px, 1.55, pz, 1, 1, 1, 0, 0xd8b49a);
      m++;
    }
    this.person.count = m; this.head.count = m; this.vest.count = m; this.cap.count = m;

    for (const mesh of [this.body, this.cabin, this.bar, this.stripe, this.wheel, this.person, this.vest, this.cap, this.head]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
