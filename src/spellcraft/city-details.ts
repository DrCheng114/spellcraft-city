/** 程序化街区细节：每栋楼的风格由确定性的位置/尺寸索引决定，无需外部模型或贴图。 */
import * as THREE from 'three';
import type { Building } from './world';

export type RenderQuality = 'low' | 'medium' | 'high';

interface Item { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry?: number; color?: number }

function seeded(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function front(b: Building) {
  const sx = Math.round(b.x / 30) * 30, sz = Math.round(b.z / 30) * 30;
  return Math.abs(b.x - sx) <= Math.abs(b.z - sz)
    ? { axis: 'x' as const, dir: (Math.sign(sx - b.x) || 1) }
    : { axis: 'z' as const, dir: (Math.sign(sz - b.z) || 1) };
}

/** 招牌上的店名：32 家，和颜色一起画进一张图集，整条街只用一次 draw call。 */
const SHOP_NAMES = [
  '月桂茶屋', '星尘书铺', '萤火花房', '街角咖啡', '银月面馆', '青草药局', '灯塔修理', '符文百货',
  '旧港唱片', '夜雨花店', '铁匠铺', '云顶药妆', '时光当铺', '小满食堂', '北极冰室', '碎星玩具',
  '南巷布庄', '晨雾 bakery', '环城钟表', '半山酒馆', '银河洗衣', '拾光影像', '风铃杂货', '长街寿司',
  '青鸟旅店', '琥珀珠宝', '白鹿药房', '小满茶室', '铜雀当铺', '远山钓具', '夜航书店', '酥月糕点',
];
const SHOP_COLORS = [
  '#ffd28a', '#8fd8ff', '#ffa8d5', '#ffb38a', '#a8efff', '#9dffbd', '#ffe69d', '#d3b2ff',
  '#ffce8a', '#b7f0ff', '#ffb0c8', '#c9e8b0', '#ffe08a', '#b8c8ff', '#a8ffe4', '#ffc2f0',
  '#ffd6a0', '#9fe0c8', '#ffe3a8', '#ffb0b0', '#b0d8ff', '#e0c8ff', '#c8ffcf', '#ffd0a8',
  '#a8e8ff', '#ffdca8', '#d8ffb0', '#ffc8e8', '#c8d8ff', '#ffe8b0', '#b0ffd8', '#ffc0b8',
];

let signAtlas: THREE.Texture | null = null;
/** 招牌图集：4 列 × 8 行，每格 256×64，深色底 + 发光字。 */
function shopSignAtlas(): THREE.Texture {
  if (signAtlas) return signAtlas;
  const CW = 256, CH = 64, cols = 4, rows = 8;
  const c = document.createElement('canvas');
  c.width = CW * cols; c.height = CH * rows;
  const g = c.getContext('2d')!;
  for (let i = 0; i < SHOP_NAMES.length; i++) {
    const ox = (i % cols) * CW, oy = Math.floor(i / cols) * CH;
    const color = SHOP_COLORS[i] ?? '#ffd28a';
    g.fillStyle = '#0b1220'; g.fillRect(ox, oy, CW, CH);
    // 内框 + 细描边，远看是一块发光灯箱
    g.strokeStyle = color; g.lineWidth = 4; g.globalAlpha = 0.85;
    g.strokeRect(ox + 4, oy + 5, CW - 8, CH - 10);
    g.globalAlpha = 1;
    g.shadowColor = color; g.shadowBlur = 10;
    g.fillStyle = color;
    g.font = '700 30px "Microsoft YaHei", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(SHOP_NAMES[i], ox + CW / 2, oy + CH / 2 + 2, CW - 26);
    g.shadowBlur = 0;
  }
  signAtlas = new THREE.CanvasTexture(c);
  signAtlas.colorSpace = THREE.SRGBColorSpace;
  signAtlas.anisotropy = 4;
  return signAtlas;
}

/** 店面玻璃：两段橱窗 + 一扇门，暖色室内光。 */
let glassTex: THREE.Texture | null = null;
function shopGlassTexture(): THREE.Texture {
  if (glassTex) return glassTex;
  const S = 128;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#141c26'; g.fillRect(0, 0, S, S);
  // 室内暖光
  const grd = g.createLinearGradient(0, 0, 0, S);
  grd.addColorStop(0, 'rgba(255,214,150,0.55)');
  grd.addColorStop(0.55, 'rgba(255,190,120,0.28)');
  grd.addColorStop(1, 'rgba(20,28,38,0.9)');
  g.fillStyle = grd; g.fillRect(6, 6, S - 12, S - 12);
  // 竖向窗棂
  g.fillStyle = '#0d141d';
  for (const x of [0, 0.33, 0.66, 1]) g.fillRect(x * (S - 12) + 6 - 2, 6, 5, S - 12);
  g.fillRect(0, S * 0.52, S, 4);
  // 门
  g.fillStyle = 'rgba(240,248,255,0.16)'; g.fillRect(S * 0.68, S * 0.2, S * 0.26, S * 0.72);
  g.strokeStyle = '#0b1119'; g.lineWidth = 3; g.strokeRect(S * 0.68, S * 0.2, S * 0.26, S * 0.72);
  // 门把手
  g.fillStyle = '#ffe6a8'; g.fillRect(S * 0.7, S * 0.58, 4, 12);
  glassTex = new THREE.CanvasTexture(c);
  glassTex.colorSpace = THREE.SRGBColorSpace;
  return glassTex;
}

/** 遮阳棚条纹布。 */
let awningTex: THREE.Texture | null = null;
function awningTexture(): THREE.Texture {
  if (awningTex) return awningTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4e6cf'; g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#c0432f';
  for (let i = 0; i < 64; i += 16) g.fillRect(i, 0, 8, 32);
  awningTex = new THREE.CanvasTexture(c);
  awningTex.wrapS = awningTex.wrapT = THREE.RepeatWrapping;
  awningTex.repeat.set(3, 1);
  awningTex.colorSpace = THREE.SRGBColorSpace;
  return awningTex;
}

/** 一块朝外的竖立四边形：axis 是立面法线方向，sign 是朝向符号。 */
function pushFacadeQuad(
  pos: number[], nrm: number[], uvs: number[], cols: number[],
  axis: 'x' | 'z', sign: number, face: number,
  u0: number, u1: number, y0: number, y1: number,
  uv: [number, number, number, number],
) {
  const lo = Math.min(u0, u1), hi = Math.max(u0, u1);
  // 让 p0→p1 与 p0→p3 的叉积指向外侧（正面可见）
  const uA = sign > 0 ? hi : lo, uB = sign > 0 ? lo : hi;
  const at = (u: number, y: number): [number, number, number] =>
    axis === 'x' ? [face, y, u] : [u, y, face];
  const p0 = at(uA, y0), p1 = at(uB, y0), p2 = at(uB, y1), p3 = at(uA, y1);
  const [su0, sv0, su1, sv1] = uv;
  const quad: [[number, number, number], [number, number]][] = [
    [p0, [su0, sv0]], [p1, [su1, sv0]], [p2, [su1, sv1]],
    [p0, [su0, sv0]], [p2, [su1, sv1]], [p3, [su0, sv1]],
  ];
  for (const [p, t] of quad) {
    pos.push(p[0], p[1], p[2]);
    nrm.push(axis === 'x' ? sign : 0, 0, axis === 'x' ? 0 : sign);
    uvs.push(t[0], t[1]);
    cols.push(1, 1, 1);
  }
}

export class CityDetails {
  readonly group = new THREE.Group();
  private roofGroup = new THREE.Group();
  private trees: THREE.InstancedMesh[] = [];
  private treeCount = 0;

  constructor(scene: THREE.Scene, buildings: Building[], mobile: boolean) {
    scene.add(this.group); this.group.add(this.roofGroup);
    const rnd = seeded(88421);
    const roofs: Item[][] = [[], [], [], []];
    const pillars: Item[] = [];
    buildings.forEach((b, i) => {
      // 退台顶块只做体块，不再加屋顶、立柱与店铺。
      if (b.crown) return;
      const f = front(b);
      const style = (b.variant ?? i) % 4;
      if (style === 0) roofs[0].push({ x: b.x, y: b.h + 1.4, z: b.z, sx: b.w * 0.7, sy: 2.8, sz: b.d * 0.7, color: 0x455a72 });
      else if (style === 1) roofs[1].push({ x: b.x, y: b.h + 2.2, z: b.z, sx: Math.min(b.w, b.d) * 0.34, sy: 4.4, sz: Math.min(b.w, b.d) * 0.34, color: 0x66546f });
      else if (style === 2) roofs[2].push({ x: b.x, y: b.h + 1.8, z: b.z, sx: b.w * 0.62, sy: 3.6, sz: b.d * 0.62, color: 0x526758 });
      else roofs[3].push({ x: b.x, y: b.h + 2.5, z: b.z, sx: Math.min(b.w, b.d) * 0.26, sy: 5, sz: Math.min(b.w, b.d) * 0.26, color: 0x72604a });
      const accent = [0x6b7890, 0x886a63, 0x668078, 0x81745e][style];
      for (const side of [-1, 1]) {
        if (f.axis === 'x') pillars.push({ x: b.x + f.dir * (b.w / 2 + 0.08), y: b.h * 0.48, z: b.z + side * b.d * 0.34, sx: 0.24, sy: b.h * 0.9, sz: 0.32, color: accent });
        else pillars.push({ x: b.x + side * b.w * 0.34, y: b.h * 0.48, z: b.z + f.dir * (b.d / 2 + 0.08), sx: 0.32, sy: b.h * 0.9, sz: 0.24, color: accent });
      }
    });
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.instances(this.roofGroup, box, roofs[0], 0.8, 0.1);
    this.instances(this.roofGroup, new THREE.ConeGeometry(0.5, 1, 4), roofs[1], 0.7, 0.15);
    this.instances(this.roofGroup, new THREE.CylinderGeometry(0.5, 0.62, 1, 8), roofs[2], 0.85, 0.05);
    this.instances(this.roofGroup, new THREE.ConeGeometry(0.5, 1, 8), roofs[3], 0.7, 0.2);
    this.instances(this.roofGroup, box, pillars, 0.85, 0.05);
    this.buildStorefronts(buildings);
    this.buildTrees(mobile, rnd);
  }

  /**
   * 底层店面：按 4m 左右为一个铺面切分立面，每个铺面 = 橱窗玻璃 + 招牌灯箱 + 遮阳棚。
   * 全部合成 3 个 BufferGeometry（玻璃 / 招牌 / 遮阳棚），3 次 draw call，
   * 而且每个铺面只落在自己的宽度里，不会出现两块招牌互相穿插的贴图冲突。
   */
  private buildStorefronts(buildings: Building[]) {
    const pos: Record<'glass' | 'sign' | 'awn', number[]> = { glass: [], sign: [], awn: [] };
    const nrm: Record<'glass' | 'sign' | 'awn', number[]> = { glass: [], sign: [], awn: [] };
    const uv: Record<'glass' | 'sign' | 'awn', number[]> = { glass: [], sign: [], awn: [] };
    const col: Record<'glass' | 'sign' | 'awn', number[]> = { glass: [], sign: [], awn: [] };
    const rnd = seeded(50711);
    const COLS = 4, ROWS = 8;
    let lastCell = -1;

    for (const b of buildings) {
      if (b.crown || b.outskirts) continue;
      // 只有商业 / 住宅 / 旧城临街楼有店面；商场整层做橱窗带。
      if (b.district !== 'commerce' && b.district !== 'residential' && b.district !== 'oldtown') continue;
      const f = front(b);
      const facadeW = f.axis === 'x' ? b.d : b.w;
      const face = f.axis === 'x' ? b.x + f.dir * (b.w / 2 + 0.05) : b.z + f.dir * (b.d / 2 + 0.05);
      const center = f.axis === 'x' ? b.z : b.x;
      const units = Math.max(1, Math.min(7, Math.round(facadeW / 4.2)));
      const uw = facadeW / units;
      for (let u = 0; u < units; u++) {
        const u0 = center - facadeW / 2 + u * uw + 0.28;
        const u1 = center - facadeW / 2 + (u + 1) * uw - 0.28;
        if (u1 - u0 < 1.2) continue;
        // 橱窗玻璃
        pushFacadeQuad(pos.glass, nrm.glass, uv.glass, col.glass, f.axis, f.dir, face, u0, u1, 0.32, 3.0, [0, 0, 1, 1]);
        // 招牌灯箱：高度固定 0.9m，宽度贴着铺面，绝不越界
        let cell = Math.floor(rnd() * SHOP_NAMES.length);
        if (cell === lastCell) cell = (cell + 1 + Math.floor(rnd() * 5)) % SHOP_NAMES.length;
        lastCell = cell;
        const cu = 1 / COLS, cv = 1 / ROWS;
        const cx0 = (cell % COLS) * cu, cy0 = 1 - (Math.floor(cell / COLS) + 1) * cv;
        pushFacadeQuad(
          pos.sign, nrm.sign, uv.sign, col.sign, f.axis, f.dir,
          face + f.dir * 0.12,
          u0, u1, 3.12, 4.02, [cx0, cy0, cx0 + cu, cy0 + cv],
        );
        // 遮阳棚：斜面向外下倾 0.9m，只有部分铺面有
        if (uw > 3 && rnd() < 0.62) {
          const depth = 0.95;
          const y = 2.92, yOut = 2.66;
          const pA: [number, number, number] = f.axis === 'x' ? [face, y, u0] : [u0, y, face];
          const pB: [number, number, number] = f.axis === 'x' ? [face, y, u1] : [u1, y, face];
          const pC: [number, number, number] = f.axis === 'x' ? [face + f.dir * depth, yOut, u1] : [u1, yOut, face + f.dir * depth];
          const pD: [number, number, number] = f.axis === 'x' ? [face + f.dir * depth, yOut, u0] : [u0, yOut, face + f.dir * depth];
          // 每条棚布都要有真实 UV，否则整块只采样到一个像素，看起来就是一块纯色塑料板。
          const awnUv: [[number, number], [number, number], [number, number], [number, number]] = [[0, 0], [1, 0], [1, 1], [0, 1]];
          const quad: [[number, number, number], [number, number]][] = [
            [pA, awnUv[0]], [pD, awnUv[3]], [pC, awnUv[2]],
            [pA, awnUv[0]], [pC, awnUv[2]], [pB, awnUv[1]],
          ];
          for (const [p, t] of quad) {
            pos.awn.push(p[0], p[1], p[2]);
            nrm.awn.push(0, 1, 0);
            uv.awn.push(t[0], t[1]);
            col.awn.push(1, 1, 1);
          }
        }
      }
    }

    const mkMesh = (key: 'glass' | 'sign' | 'awn', mat: THREE.Material) => {
      if (!pos[key].length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos[key], 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm[key], 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv[key], 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col[key], 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 1;
      this.group.add(mesh);
    };
    mkMesh('glass', new THREE.MeshStandardMaterial({
      map: shopGlassTexture(), emissiveMap: shopGlassTexture(), emissive: 0xffffff, emissiveIntensity: 0.55,
      roughness: 0.22, metalness: 0.35, vertexColors: true,
    }));
    mkMesh('sign', new THREE.MeshBasicMaterial({ map: shopSignAtlas(), side: THREE.DoubleSide, fog: true, vertexColors: true }));
    const awningMat = new THREE.MeshStandardMaterial({
      map: awningTexture(), roughness: 0.85, metalness: 0, side: THREE.DoubleSide, vertexColors: true,
    });
    mkMesh('awn', awningMat);
  }

  private instances(parent: THREE.Group, geo: THREE.BufferGeometry, items: Item[], roughness: number, metalness: number, emissive = 0, emissiveIntensity = 0, material?: THREE.Material) {
    const mat = material ?? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness, emissive, emissiveIntensity, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler();
    items.forEach((it, i) => {
      q.setFromEuler(e.set(0, it.ry ?? 0, 0)); p.set(it.x, it.y, it.z); s.set(it.sx, it.sy, it.sz); m.compose(p, q, s);
      mesh.setMatrixAt(i, m); if (it.color !== undefined) mesh.setColorAt(i, new THREE.Color(it.color));
    });
    mesh.count = items.length; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    parent.add(mesh); return mesh;
  }

  private buildTrees(mobile: boolean, rnd: () => number) {
    const positions: { x: number; z: number }[] = [];
    const limit = mobile ? 56 : 112;
    for (let road = -90; road <= 90 && positions.length < limit; road += 30) {
      for (let t = -126; t <= 126 && positions.length < limit; t += 18) {
        positions.push({ x: road + 7.2, z: t + 3 });
        if (positions.length < limit) positions.push({ x: t - 3, z: road - 7.2 });
      }
    }
    positions.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    this.treeCount = positions.length;
    const trunks: Item[] = [], crowns: Item[] = [], flowers: Item[] = [];
    for (const p of positions) {
      const h = 2.9 + rnd() * 1.2;
      trunks.push({ x: p.x, y: h / 2, z: p.z, sx: 0.3, sy: h, sz: 0.3, color: 0x574434 });
      crowns.push({ x: p.x, y: h + 1.25, z: p.z, sx: 1.3 + rnd() * 0.7, sy: 1.4 + rnd() * 0.6, sz: 1.3 + rnd() * 0.7, color: [0x3f7550, 0x5d884c, 0x827443, 0x35685a][Math.floor(rnd() * 4)] });
      flowers.push({ x: p.x + 0.7, y: 0.22, z: p.z - 0.4, sx: 0.9, sy: 0.32, sz: 0.7, color: [0xca6f8e, 0xe3b65e, 0x748fc9][Math.floor(rnd() * 3)] });
    }
    this.instances(this.group, new THREE.CylinderGeometry(0.5, 0.62, 1, 6), trunks, 1, 0);
    this.trees.push(this.instances(this.group, new THREE.IcosahedronGeometry(0.75, 1), crowns, 0.95, 0));
    this.instances(this.group, new THREE.BoxGeometry(1, 1, 1), flowers, 0.9, 0, 0x442233, 0.25);
  }

  setQuality(q: RenderQuality) {
    this.roofGroup.visible = q !== 'low';
    for (const tree of this.trees) tree.count = q === 'low' ? Math.floor(this.treeCount * 0.45) : this.treeCount;
  }
}
