/**
 * spellcraft：程序化城市数据 + 元素区域 / 反应规则（纯逻辑，不依赖 three）。
 * scene.ts 根据这里的数据建 mesh；这里只负责“在哪、是什么、互相怎么反应”。
 *
 * 世界 520x520：中心 300x300 仍是原来那块密集城区（CORE_HALF = 150），
 * 外围是郊区——草地、树林、野营地、几栋小木屋；西北角有一片湖，湖心一座小岛。
 * 中心十字街道（x=0 / z=0）永远存在，bot 模式沿 z=0 自动行走不撞墙。
 */
import { WORLD, type ElementId, type ReactionId } from './rules';
import { districtAt, type DistrictId } from './districts';

export type BuildingTier = 'tower' | 'mid' | 'shop' | 'mall' | 'villa';
export type TreeKind = 'pine' | 'round' | 'bush';

export interface Building {
  x: number; z: number; w: number; d: number; h: number; color: number; edge: boolean;
  /** 楼体档位：超高层 / 中层 / 沿街小店 / 商场 / 别墅。 */
  tier?: BuildingTier;
  /** 退台顶部体块：不参与碰撞、不再生成底层店铺。 */
  crown?: boolean;
  /** 立面变体索引（0..4），scene 用它挑窗格贴图。 */
  variant?: number;
  /** 郊区小屋：不生成店招与遮阳棚。 */
  outskirts?: boolean;
  /** 所属分区（地图标注与分区规则用，生成时写入）。 */
  district?: DistrictId;
}
export interface Lamp { x: number; z: number; }
/** 广告牌：挂在楼体临街面上，y 是牌子中心的高度（米）。 */
export interface Billboard { x: number; z: number; w: number; h: number; rot: number; y: number; }
export interface Zone { id: number; element: ElementId; x: number; z: number; radius: number; born: number; ttl: number; }
export interface TreeSpot { x: number; z: number; s: number; kind: TreeKind; }
export interface LakeData { x: number; z: number; r: number; islandR: number; }
/** 野营地：帐篷与营火的位置（NPC 露营表演的合法地点）。 */
export interface Campsite { x: number; z: number; }
/** 店门口：NPC 购物表演的合法地点。 */
export interface ShopSpot { x: number; z: number; facing: number; }
/** 天桥：在街区中段横跨街道的人行桥。axis 是桥面延伸方向（与街道垂直）。 */
export interface Overpass { x: number; z: number; axis: 'x' | 'z'; }
/** 地下商场入口：地上是下行扶梯与玻璃雨棚。 */
export interface Underpass { x: number; z: number; rot: number; }
/** 空中连廊：商业区楼与楼之间横跨的玻璃走廊（香港式）。 */
export interface Connector { x: number; z: number; axis: 'x' | 'z'; len: number; y: number; w: number; }

export interface CityData {
  buildings: Building[];
  lamps: Lamp[];
  billboards: Billboard[];
  skyline: { x: number; z: number; w: number; h: number }[];
  lake: LakeData;
  trees: TreeSpot[];
  campsites: Campsite[];
  shops: ShopSpot[];
  /** 山丘：公园里的小土丘（半径 / 高度，米）。 */
  hills: { x: number; z: number; r: number; h: number }[];
  /** 地图外的大山：远景剪影，不参与碰撞。 */
  mountains: { x: number; z: number; r: number; h: number }[];
  /** 天桥：跨街人行桥。 */
  overpasses: Overpass[];
  /** 地下商场入口。 */
  underpasses: Underpass[];
  /** 空中连廊：商业区楼与楼之间的连体走廊。 */
  connectors: Connector[];
}

/** 与城区路网一致的格距；建筑中心总在 15 (mod 30) 上，因此不会压到街道。 */
export const CELL = 30;
/** 街区内的可建深度。缩小到 18 是为了给「拓宽后的 10 米马路 + 人行道」腾地方。 */
const BLOCK = 18;
/** 车道半宽（与 city-life.ts 的车道 / 人行道规划保持一致）。 */
export const ROAD_MARGIN = 6.2;

/**
 * 职业车辆的固定待命车位（警 / 消 / 医各两组）。
 * 车位停在**靠路缘的车道上**（不是人行道，也不是路中央），
 * world 生成路灯/行道树时会避开，避免「警车停在灯杆里」的穿模。
 */
export const SERVICE_BAYS: Record<'police' | 'fire' | 'medic', { x: number; z: number }[]> = {
  police: [{ x: -4.0, z: 132 }, { x: 4.0, z: -132 }],
  fire: [{ x: -132, z: 4.0 }, { x: 132, z: -4.0 }],
  medic: [{ x: 54, z: 4.0 }, { x: -54, z: -4.0 }],
};
/** 待命车位周围不立灯、不种树的半径。 */
const BAY_CLEAR = 4.2;

function mulberry32(a: number) {
  return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** HSL → 0xRRGGBB：楼体配色偏灰，靠明度/色相拉开差异。 */
function hsl(h: number, s: number, l: number): number {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (to(f(0)) << 16) | (to(f(8)) << 8) | to(f(4));
}

/** 找到离楼最近街道的面，用来挂广告牌。 */
function streetFace(b: Building): { x: number; z: number; rot: number } {
  const sx = Math.round(b.x / CELL) * CELL;
  const sz = Math.round(b.z / CELL) * CELL;
  if (Math.abs(b.x - sx) <= Math.abs(b.z - sz)) {
    const dir = Math.sign(sx - b.x) || 1;
    return { x: b.x + dir * (b.w / 2 + 0.4), z: b.z, rot: dir > 0 ? Math.PI / 2 : -Math.PI / 2 };
  }
  const dir = Math.sign(sz - b.z) || 1;
  return { x: b.x, z: b.z + dir * (b.d / 2 + 0.4), rot: dir > 0 ? 0 : Math.PI };
}

/** 点是否落在湖面（pad > 0 时把范围外扩）。 */
export function inLake(x: number, z: number, pad = 0): boolean {
  return Math.hypot(x - WORLD.LAKE_X, z - WORLD.LAKE_Z) < WORLD.LAKE_R + pad;
}

/** 点是否落在湖心岛上。 */
export function onIsland(x: number, z: number): boolean {
  return Math.hypot(x - WORLD.LAKE_X, z - WORLD.LAKE_Z) < WORLD.ISLAND_R;
}

export function inCore(x: number, z: number): boolean {
  return Math.abs(x) < WORLD.CORE_HALF && Math.abs(z) < WORLD.CORE_HALF;
}

/** 一个分区的开发强度：高度区间、色相/饱和度/明度区间、每格楼栋数、楼体宽度比例。 */
interface DistrictStyle {
  h: [number, number];
  hue: [number, number];
  sat: [number, number];
  light: [number, number];
  count: [number, number];
  width: [number, number];
}

/**
 * 分区规划表。核心区按现代城市功能分区开发：
 *   CBD 全是塔楼，办公区中高层冷色，商街低矮暖色密排，住宅区中层米砖，旧城低层砖红；
 *   郊区按林地 / 工业园 / 农场 / 聚落给出不同的低层体量。
 */
const STYLES: Record<DistrictId, DistrictStyle> = {
  cbd: { h: [120, 215], hue: [204, 220], sat: [0.08, 0.16], light: [0.22, 0.34], count: [1, 1], width: [0.42, 0.62] },
  office: { h: [40, 120], hue: [198, 224], sat: [0.1, 0.2], light: [0.24, 0.36], count: [2, 3], width: [0.38, 0.68] },
  commerce: { h: [6, 27], hue: [18, 46], sat: [0.28, 0.46], light: [0.3, 0.44], count: [3, 5], width: [0.24, 0.46] },
  residential: { h: [15, 50], hue: [26, 44], sat: [0.2, 0.32], light: [0.3, 0.42], count: [2, 4], width: [0.32, 0.58] },
  oldtown: { h: [9, 25], hue: [6, 30], sat: [0.24, 0.4], light: [0.22, 0.34], count: [3, 5], width: [0.26, 0.5] },
  park: { h: [6, 12], hue: [20, 40], sat: [0.2, 0.3], light: [0.24, 0.34], count: [0, 0], width: [0.3, 0.4] },
  lake: { h: [3, 6], hue: [20, 34], sat: [0.2, 0.3], light: [0.22, 0.32], count: [0, 0], width: [0.28, 0.4] },
  forest: { h: [3.2, 7.2], hue: [22, 36], sat: [0.22, 0.34], light: [0.22, 0.32], count: [0, 1], width: [0.26, 0.4] },
  industry: { h: [6, 16], hue: [200, 214], sat: [0.05, 0.12], light: [0.2, 0.3], count: [1, 2], width: [0.5, 0.9] },
  farm: { h: [4, 9], hue: [10, 30], sat: [0.24, 0.34], light: [0.26, 0.36], count: [0, 1], width: [0.3, 0.5] },
  outskirt: { h: [3.4, 8], hue: [24, 36], sat: [0.26, 0.38], light: [0.24, 0.34], count: [0, 1], width: [0.26, 0.42] },
};

function pickTier(district: DistrictId, r: number): BuildingTier {
  switch (district) {
    case 'cbd': return 'tower';
    case 'office': return r < 0.42 ? 'tower' : 'mid';
    // 商街以大型商场为主，少量中层与小店穿插，形成集中的商业带。
    case 'commerce': return r < 0.56 ? 'mall' : r < 0.82 ? 'mid' : 'shop';
    // 住宅区以成片别墅为主，其余为多层公寓与沿街小店。
    case 'residential': return r < 0.52 ? 'villa' : r < 0.74 ? 'shop' : 'mid';
    case 'oldtown': return r < 0.6 ? 'shop' : 'mid';
    default: return 'shop';
  }
}

export function generateCity(seed = 20260401): CityData {
  const rnd = mulberry32(seed);
  const H = WORLD.CITY_HALF;
  const CORE = WORLD.CORE_HALF;
  const buildings: Building[] = [];
  const lamps: Lamp[] = [];
  const billboards: Billboard[] = [];

  // 核心城区沿用老城的 10x10 单元（中心 15 (mod 30)，街道 8m），按分区决定楼型与配色。
  const n = Math.floor((CORE * 2) / CELL); // 10
  const start = -((n - 1) * CELL) / 2;

  const addBuilding = (b: Building) => { buildings.push(b); };
  /** 环城公园的街格：不盖楼，只种树。 */
  const parkCells: { x: number; z: number }[] = [];
  const hills: CityData['hills'] = [];
  const overpasses: Overpass[] = [];
  const underpasses: Underpass[] = [];

  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < n; iz++) {
      const cx = start + ix * CELL, cz = start + iz * CELL;
      const district = districtAt(cx, cz);
      // 零散小公园：非商务 / 商街的街格里偶尔留一块绿地，配一个小土丘。
      const pocketPark = district !== 'cbd' && district !== 'commerce' && rnd() < 0.075;
      if (district === 'park' || pocketPark) {
        parkCells.push({ x: cx, z: cz });
        if (district === 'park' || rnd() < 0.55) {
          hills.push({
            x: cx + (rnd() - 0.5) * 6, z: cz + (rnd() - 0.5) * 6,
            r: (district === 'park' ? 9 : 5) + rnd() * 5, h: 1.4 + rnd() * (district === 'park' ? 3 : 1.6),
          });
        }
        continue;
      }
      const style = STYLES[district];
      const edge = Math.abs(cx) >= CORE - CELL || Math.abs(cz) >= CORE - CELL;
      const tier = pickTier(district, rnd());
      // 宽体楼：整块地皮一栋长条形大楼（商业街 / 住宅区常见），不再是每栋都独立的小盒子。
      const wideBody = (tier === 'mid' || tier === 'shop') && district !== 'industry' && rnd() < 0.26;
      // 商场独占一个街格；别墅成对出现；其余按分区的密度表生成。
      const count = tier === 'mall' || wideBody ? 1 : tier === 'villa' ? 2
        : Math.max(1, Math.round(style.count[0] + rnd() * (style.count[1] - style.count[0])));

      for (let k = 0; k < count; k++) {
        // 沿街对齐：每个街格选一条边，把楼的临街面贴到人行道内侧（塔楼留更大的前广场），
        // 这样一条街的立面是齐的，不会像随机撒豆子一样参差错落。
        // 注意：最小退线 2.8m，保证拓宽后的马路旁边真的有 2~3m 人行道可以种树、立灯、上天桥。
        // 同一个街格里如果随机出来的位置和已有楼体压在一起就重试，
        // 楼与楼之间永远留 ≥0.4m 的缝——这是之前「几栋楼糊成一坨、墙面互相穿插」的根因。
        let bx = 0, bz = 0, w = 0, d = 0, h = 0, hue = 0, color = 0, variant = 0;
        let placed = false;
        for (let attempt = 0; attempt < 20 && !placed; attempt++) {
          // 后几次尝试逐步缩小体量，塞进越来越小的空地，保证街格不会被随机碰撞「放空」。
          const shrink = Math.max(0.45, 1 - attempt * 0.055);
          const side = Math.floor(rnd() * 4);
          const setback = tier === 'tower' ? 3.2 + rnd() * 2.2 : tier === 'villa' ? 3 + rnd() * 1.8 : 2.8 + rnd() * 1.5;
          const widthRatio = tier === 'mall' ? 0.94 + rnd() * 0.05
            : tier === 'villa' ? 0.32 + rnd() * 0.14
              : style.width[0] + rnd() * (style.width[1] - style.width[0]);
          // 退线之后剩下的可建深度不足时，楼体自动缩到人行道以内，绝不越过路缘。
          const maxSpan = Math.max(3.2, BLOCK - setback * 2 - 0.3);
          const ww = wideBody ? maxSpan * (0.96 + rnd() * 0.04) : Math.min(BLOCK * widthRatio, maxSpan) * shrink;
          const dd = (wideBody ? maxSpan * (0.66 + rnd() * 0.22)
            : Math.min(BLOCK * (tier === 'mall' ? 0.82 + rnd() * 0.14
              : tier === 'villa' ? 0.32 + rnd() * 0.14
                : style.width[0] + rnd() * (style.width[1] - style.width[0])), maxSpan)) * shrink;
          let ox = 0, oz = 0;
          if (tier === 'villa') {
            // 别墅：两栋并排、留院子，不贴满整个街格
            ox = (k === 0 ? -1 : 1) * Math.min(ww / 2 + 1.4, BLOCK / 2 - ww / 2);
            oz = (rnd() - 0.5) * 2;
          } else if (side < 2) {
            ox = (side === 0 ? -1 : 1) * ((BLOCK - ww) / 2 - setback);
            oz = (rnd() - 0.5) * Math.max(0, BLOCK - dd - 4);
          } else {
            oz = (side === 2 ? -1 : 1) * ((BLOCK - dd) / 2 - setback);
            ox = (rnd() - 0.5) * Math.max(0, BLOCK - ww - 4);
          }
          const [hMin, hMax] = style.h;
          // 同一分区里，塔楼 / 中层 / 小店各自占高度区间的不同段，避免高低乱插。
          let hh = tier === 'mall'
            ? 11 + rnd() * 9
            : tier === 'villa' ? 6 + rnd() * 4
              : tier === 'tower'
                ? hMax * (0.74 + rnd() * 0.26)
                : tier === 'mid'
                  ? hMin + (hMax - hMin) * (0.3 + rnd() * 0.7)
                  : hMin + (hMax - hMin) * rnd() * 0.34;
          hh *= 0.94 + rnd() * 0.12;
          const hu = style.hue[0] + rnd() * (style.hue[1] - style.hue[0]);
          const col = hsl(hu,
            style.sat[0] + rnd() * (style.sat[1] - style.sat[0]),
            style.light[0] + rnd() * (style.light[1] - style.light[0]));
          const px = cx + ox, pz = cz + oz;
          // 楼体不跨分区：中心偏出本区（湖岸圆弧 / 环路）就放弃这一栋，保证地图分区干净。
          if (districtAt(px, pz) !== district) continue;
          const clash = buildings.some((b) => !b.outskirts && !b.crown
            && Math.abs(px - b.x) < (b.w + ww) / 2 + 0.4 && Math.abs(pz - b.z) < (b.d + dd) / 2 + 0.4);
          if (clash) continue;
          bx = px; bz = pz; w = ww; d = dd; h = hh; hue = hu; color = col;
          variant = Math.floor(rnd() * 5);
          placed = true;
        }
        if (!placed) continue;
        addBuilding({ x: bx, z: bz, w, d, h, color, edge, tier, variant, district });

        // 退台 / 塔冠：让高楼不是一根等宽的柱子。
        const crownRoll = tier === 'tower' ? 0.85 : tier === 'mid' && h > 28 ? 0.3 : 0;
        if (h > 22 && rnd() < crownRoll) {
          const crownH = h * (0.06 + rnd() * 0.16);
          const crownW = w * (0.42 + rnd() * 0.34);
          const crownD = d * (0.42 + rnd() * 0.34);
          addBuilding({
            x: bx + (rnd() - 0.5) * (w - crownW) * 0.6,
            z: bz + (rnd() - 0.5) * (d - crownD) * 0.6,
            w: crownW, d: crownD, h: h + crownH,
            color: hsl((hue + 6) % 360, style.sat[0] * 0.8, style.light[0] * 0.85),
            edge, tier, crown: true, variant, district,
          });
        }

        // 广告牌挂在高楼临街面（商街最多，办公/旧城少量）。
        const boardChance = district === 'commerce' ? 0.72 : district === 'office' ? 0.4 : district === 'oldtown' ? 0.28 : 0;
        if (h > 20 && rnd() < boardChance) {
          const face = streetFace({ x: bx, z: bz, w, d, h, color, edge });
          // 牌子贴在立面上、高度落在 9~30m 之间，不再飘在半空。
          const boardY = Math.min(h - 4, 9 + rnd() * Math.max(0, Math.min(h, 34) - 9));
          billboards.push({
            x: face.x, z: face.z, w: Math.min(6.4, 3.4 + rnd() * 3), h: Math.min(4.2, 2.2 + rnd() * 2),
            rot: face.rot, y: Math.max(7, boardY),
          });
        }
      }
    }
  }

  // ---- 摩天大楼：把 CBD 最高的几栋抬到 190~250m，加塔冠与尖顶 ----
  const towers = buildings
    .filter((b) => !b.crown && b.tier === 'tower')
    .sort((a, b) => b.h - a.h)
    .slice(0, 5);
  for (const t of towers) {
    const h = 190 + rnd() * 60;
    t.h = h;
    const crownW = t.w * (0.5 + rnd() * 0.24);
    const crownD = t.d * (0.5 + rnd() * 0.24);
    addBuilding({
      x: t.x, z: t.z, w: crownW, d: crownD, h: h + 10 + rnd() * 16,
      color: hsl(214, 0.12, 0.24), edge: t.edge, tier: 'tower', crown: true, variant: t.variant, district: t.district,
    });
    addBuilding({ x: t.x, z: t.z, w: 0.9, d: 0.9, h: h + 34 + rnd() * 26, color: 0x2a3340, edge: t.edge, tier: 'tower', crown: true, variant: t.variant, district: t.district });
  }

  // ---- 人行天桥：架在街区中段的街道上方，两端落在人行道上，不切楼体 ----
  for (const [px, pz, axis] of [
    [45, 0, 'z'], [-45, 0, 'z'], [105, 0, 'z'], [-105, 0, 'z'], [0, 45, 'x'], [0, -45, 'x'], [0, 105, 'x'],
  ] as const) {
    overpasses.push({ x: px, z: pz, axis });
  }

  // ---- 地下商场入口：集中在商街靠马路的人行道上，避开楼体 ----
  for (const [px, pz, rot] of [[66, -44, Math.PI / 2], [66, -74, Math.PI / 2], [84, -56, Math.PI / 2], [24, -84, 0]] as const) {
    if (districtAt(px, pz) !== 'commerce') continue;
    const blocked = buildings.some((b) => Math.abs(px - b.x) < b.w / 2 + 2.6 && Math.abs(pz - b.z) < b.d / 2 + 2.4);
    if (blocked) continue;
    underpasses.push({ x: px, z: pz, rot });
  }

  // ---- 空中连廊：商业街 / 办公区的楼与楼之间架玻璃走廊（香港式连体楼）----
  // 主要跨街连接：街两侧各一栋楼，走廊从一栋的立面直通对面那栋的立面，桥下就是马路。
  const connectors: Connector[] = [];
  {
    const cands = buildings.filter((b) => !b.crown && !b.outskirts
      && (b.district === 'commerce' || b.district === 'office' || b.district === 'cbd') && b.h > 11);
    const used = new Set<number>();
    for (let i = 0; i < cands.length && connectors.length < 36; i++) {
      if (used.has(i)) continue;
      const a = cands[i];
      let best = -1, bestGap = Infinity, bestAxis: 'x' | 'z' = 'x', bestLen = 0;
      for (let j = 0; j < cands.length; j++) {
        if (i === j || used.has(j)) continue;
        const b = cands[j];
        const dz = Math.abs(a.z - b.z), dx = Math.abs(a.x - b.x);
        // 隔着一条街：中心相距 ~30m，横向错位不超过半个楼宽
        if (dx > 22 && dx < 38 && dz < Math.min(9, (a.d + b.d) / 2)) {
          const gap = dx - a.w / 2 - b.w / 2;
          if (gap > 2 && gap < 22 && gap < bestGap) { bestGap = gap; best = j; bestAxis = 'x'; bestLen = gap + 3; }
        }
        if (dz > 22 && dz < 38 && dx < Math.min(9, (a.w + b.w) / 2)) {
          const gap = dz - a.d / 2 - b.d / 2;
          if (gap > 2 && gap < 22 && gap < bestGap) { bestGap = gap; best = j; bestAxis = 'z'; bestLen = gap + 3; }
        }
      }
      if (best < 0) continue;
      const b = cands[best];
      used.add(i); used.add(best);
      connectors.push({
        x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, axis: bestAxis,
        len: bestLen, y: Math.min(a.h, b.h) * (0.58 + rnd() * 0.18), w: 2.6,
      });
    }
  }


  // ---- 地图外的大山：远景剪影环，营造「城市被群山环抱」的盆地感 ----
  const mountains: CityData['mountains'] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rnd() * 0.18;
    const r = 55 + rnd() * 75;
    // 山脚必须完全落在城区之外：中心距 = 地图半宽 + 山半径 + 余量。
    const dist = H + r + 40 + rnd() * 90;
    mountains.push({ x: Math.cos(a) * dist, z: Math.sin(a) * dist, r, h: 90 + rnd() * 130 });
  }

  // ---- 郊区：按分区放木屋 / 仓库 / 农舍，湖边留给树与营地 ----
  const campsites: Campsite[] = [];
  const span = Math.floor(H / CELL);
  for (let ix = -span; ix <= span; ix++) {
    for (let iz = -span; iz <= span; iz++) {
      const cx = 15 + ix * CELL, cz = 15 + iz * CELL;
      if (Math.abs(cx) > H - 15 || Math.abs(cz) > H - 15) continue;
      if (inCore(cx, cz) || inLake(cx, cz, 6)) continue;
      const district = districtAt(cx, cz);
      if (district === 'lake') continue;
      const roll = rnd();
      const style = STYLES[district];
      const cabinChance = district === 'industry' ? 0.52 : district === 'farm' ? 0.3 : district === 'forest' ? 0.16 : 0.26;
      if (roll < cabinChance) {
        const wide = district === 'industry';
        const w = wide ? 10 + rnd() * 8 : 6 + rnd() * 5;
        const d = wide ? 9 + rnd() * 7 : 6 + rnd() * 5;
        const [hMin, hMax] = style.h;
        const bx = cx + (rnd() - 0.5) * 4, bz = cz + (rnd() - 0.5) * 4;
        if (districtAt(bx, bz) !== district) continue;
        addBuilding({
          x: bx, z: bz, w, d,
          h: hMin + rnd() * (hMax - hMin),
          color: hsl(style.hue[0] + rnd() * (style.hue[1] - style.hue[0]),
            style.sat[0] + rnd() * (style.sat[1] - style.sat[0]),
            style.light[0] + rnd() * (style.light[1] - style.light[0])),
          edge: false, tier: 'shop', variant: Math.floor(rnd() * 5), outskirts: true, district,
        });
      } else if (roll > 0.955 && (district === 'forest' || district === 'farm' || district === 'outskirt')) {
        // 林地 / 农场 / 西郊聚落里才允许野营（合理地点）
        campsites.push({ x: cx, z: cz });
      }
    }
  }
  // 保证至少 4 个野营地，且都在适合露营的郊区
  const CAMP_FALLBACK: Campsite[] = [
    { x: -200, z: -190 }, { x: 150, z: -205 }, { x: 205, z: 120 }, { x: -60, z: 200 },
  ];
  for (const c of CAMP_FALLBACK) {
    if (campsites.length >= 4) break;
    if (!campsites.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 40) && !inLake(c.x, c.z, 8)) campsites.push(c);
  }


  // ---- 路灯：一街格四条边各一盏，全部立在人行道靠路缘的位置 ----
  // 马路 10m 宽（半宽 5m），人行道是 5..10m；灯杆取离路中心 8.5m 的街格内缘，
  // 因此灯永远在抬高的行道板上，绝不会出现在车道或路口中间。
  const hitsBuilding = (x: number, z: number) => buildings.some((b) =>
    !b.crown && Math.abs(x - b.x) < b.w / 2 + 1.1 && Math.abs(z - b.z) < b.d / 2 + 1.1);
  const bays = Object.values(SERVICE_BAYS).flat();
  const hitsBay = (x: number, z: number) => bays.some((b) => Math.hypot(x - b.x, z - b.z) < BAY_CLEAR);
  const hitsStructure = (x: number, z: number) =>
    overpasses.some((o) => Math.hypot(o.x - x, o.z - z) < 6)
    || underpasses.some((u) => Math.hypot(u.x - x, u.z - z) < 5);
  const lampFits = (x: number, z: number) => !inLake(x, z, 2) && !hitsBuilding(x, z) && !hitsBay(x, z) && !hitsStructure(x, z);
  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < n; iz++) {
      const cx = start + ix * CELL, cz = start + iz * CELL;
      // 街格内缘：离本街格中心 8.5m，正好落在 5..10m 的人行道带里。
      const spots: [number, number][] = [
        [cx - 8.5, cz], [cx + 8.5, cz], [cx, cz - 8.5], [cx, cz + 8.5],
      ];
      for (const [lx, lz] of spots) if (lampFits(lx, lz)) lamps.push({ x: lx, z: lz });
    }
  }

  // ---- 街边绿化：人行道内侧的行道树 + 路缘的灌木绿篱 ----
  const streetTrees: TreeSpot[] = [];
  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < n; iz++) {
      const cx = start + ix * CELL, cz = start + iz * CELL;
      const tree = (x: number, z: number) => { if (lampFits(x, z)) streetTrees.push({ x, z, s: 0.75 + rnd() * 0.4, kind: rnd() < 0.5 ? 'round' : 'pine' }); };
      const shrub = (x: number, z: number) => { if (lampFits(x, z)) streetTrees.push({ x, z, s: 0.55 + rnd() * 0.2, kind: 'bush' }); };
      // 每边两棵树夹着灯杆，路口四角留空。
      for (const [tx, tz] of [[cx - 8.6, cz - 5], [cx - 8.6, cz + 5], [cx + 8.6, cz - 5], [cx + 8.6, cz + 5],
        [cx - 5, cz - 8.6], [cx + 5, cz - 8.6], [cx - 5, cz + 8.6], [cx + 5, cz + 8.6]] as const) tree(tx, tz);
      for (const [sx, sz] of [[cx - 9.2, cz - 1.6], [cx - 9.2, cz + 1.6], [cx + 9.2, cz - 1.6], [cx + 9.2, cz + 1.6]] as const) shrub(sx, sz);
    }
  }

  // ---- 远景天际线：城市外围远处的剪影盒 ----
  const skyline: CityData['skyline'] = [];
  for (let i = -12; i <= 12; i++) {
    const s = i * 26;
    skyline.push({ x: s, z: -H - 90 - rnd() * 60, w: 18 + rnd() * 10, h: 40 + rnd() * 90 });
    skyline.push({ x: s, z: H + 90 + rnd() * 60, w: 18 + rnd() * 10, h: 40 + rnd() * 90 });
    skyline.push({ x: -H - 90 - rnd() * 60, z: s, w: 18 + rnd() * 10, h: 40 + rnd() * 90 });
    skyline.push({ x: H + 90 + rnd() * 60, z: s, w: 18 + rnd() * 10, h: 40 + rnd() * 90 });
  }

  const lake: LakeData = { x: WORLD.LAKE_X, z: WORLD.LAKE_Z, r: WORLD.LAKE_R, islandR: WORLD.ISLAND_R };
  const trees = [...parkTrees(parkCells, seed), ...scatterTrees(buildings, seed), ...streetTrees];
  const shops = shopFronts(buildings);

  return { buildings, lamps, billboards, skyline, lake, trees, campsites, shops, hills, mountains, overpasses, underpasses, connectors };
}

/** 环城公园：每个公园街格种一圈树，避开街道路口，形成成片的城市绿地。 */
function parkTrees(cells: { x: number; z: number }[], seed: number): TreeSpot[] {
  const rnd = mulberry32(seed ^ 0x5bd1e995);
  const out: TreeSpot[] = [];
  for (const c of cells) {
    const n = 4 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const x = c.x + (rnd() - 0.5) * 20, z = c.z + (rnd() - 0.5) * 20;
      // 街格四周是马路：留出 8m 的边距
      if (Math.abs(x - Math.round(x / CELL) * CELL) < 8) continue;
      if (Math.abs(z - Math.round(z / CELL) * CELL) < 8) continue;
      out.push({ x, z, s: 0.85 + rnd() * 0.75, kind: rnd() < 0.55 ? 'round' : 'pine' });
    }
  }
  return out;
}

/** 郊区与湖岸的树：不进湖、不压路、不插进楼里。 */
function scatterTrees(buildings: Building[], seed: number): TreeSpot[] {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const trees: TreeSpot[] = [];
  const H = WORLD.CITY_HALF;
  const blocked = (x: number, z: number, pad: number) => {
    if (inLake(x, z, pad + 2)) return true;
    // 城区街道中心线 8m 内留空（马路半宽 5m + 人行道），郊区本来没有路，不必避让。
    const rx = Math.abs(x - Math.round(x / CELL) * CELL);
    const rz = Math.abs(z - Math.round(z / CELL) * CELL);
    if (inCore(x, z) && (rx < 8 || rz < 8)) return true;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) return true;
    }
    return false;
  };
  // 湖岸一圈
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rnd() * 0.1;
    const r = WORLD.LAKE_R + 4 + rnd() * 9;
    const x = WORLD.LAKE_X + Math.cos(a) * r, z = WORLD.LAKE_Z + Math.sin(a) * r;
    if (blocked(x, z, 1.5)) continue;
    trees.push({ x, z, s: 0.9 + rnd() * 0.7, kind: rnd() < 0.45 ? 'pine' : 'round' });
  }
  // 郊区散落
  for (let i = 0; i < 900; i++) {
    const x = (rnd() * 2 - 1) * (H - 10), z = (rnd() * 2 - 1) * (H - 10);
    if (inCore(x, z)) continue;
    if (blocked(x, z, 2.2)) continue;
    trees.push({ x, z, s: 0.8 + rnd() * 0.8, kind: rnd() < 0.5 ? 'pine' : 'round' });
  }
  return trees;
}

/** 沿街店铺门口：凡是沿街的楼（商业 / 住宅 / 旧城）底层都有店面，供 NPC 购物活动使用。 */
function shopFronts(buildings: Building[]): ShopSpot[] {
  const out: ShopSpot[] = [];
  for (const b of buildings) {
    if (b.crown || b.outskirts) continue;
    if (b.district !== 'commerce' && b.district !== 'residential' && b.district !== 'oldtown') continue;
    const sx = Math.round(b.x / CELL) * CELL, sz = Math.round(b.z / CELL) * CELL;
    if (Math.abs(b.x - sx) <= Math.abs(b.z - sz)) {
      const dir = Math.sign(sx - b.x) || 1;
      out.push({ x: b.x + dir * (b.w / 2 + 2.2), z: b.z, facing: dir > 0 ? Math.PI / 2 : -Math.PI / 2 });
    } else {
      const dir = Math.sign(sz - b.z) || 1;
      out.push({ x: b.x, z: b.z + dir * (b.d / 2 + 2.2), facing: dir > 0 ? 0 : Math.PI });
    }
    if (out.length >= 120) break;
  }
  return out;
}

/** 判断点是否在街区内（含边界碰撞内缩）。 */
export function inBounds(x: number, z: number): boolean {
  const m = WORLD.CITY_HALF - 1;
  return Math.abs(x) <= m && Math.abs(z) <= m;
}

/** 轴对齐盒碰撞：返回修正后的 (x,z)，不穿楼、不出界、不下水。 */
export function resolveCollision(x: number, z: number, r: number, data: CityData): { x: number; z: number } {
  let nx = x, nz = z;
  for (const b of data.buildings) {
    if (b.crown) continue; // 退台顶块在楼顶，不参与地面碰撞
    const hx = b.w / 2 + r, hz = b.d / 2 + r;
    const dx = nx - b.x, dz = nz - b.z;
    if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
      // 沿穿透较小的轴推出
      const ox = hx - Math.abs(dx), oz = hz - Math.abs(dz);
      if (ox < oz) nx = b.x + Math.sign(dx || 1) * hx;
      else nz = b.z + Math.sign(dz || 1) * hz;
    }
  }
  // 湖泊不可涉水（湖心岛由影片化小桥不可达，属于远景）
  const dl = Math.hypot(nx - WORLD.LAKE_X, nz - WORLD.LAKE_Z);
  if (dl < WORLD.LAKE_R + r) {
    if (dl < 1e-4) { nx = WORLD.LAKE_X + WORLD.LAKE_R + r; }
    else {
      const k = (WORLD.LAKE_R + r) / dl;
      nx = WORLD.LAKE_X + (nx - WORLD.LAKE_X) * k;
      nz = WORLD.LAKE_Z + (nz - WORLD.LAKE_Z) * k;
    }
  }
  const m = WORLD.CITY_HALF - 1;
  nx = Math.max(-m, Math.min(m, nx));
  nz = Math.max(-m, Math.min(m, nz));
  return { x: nx, z: nz };
}

export class World {
  readonly city: CityData;
  zones: Zone[] = [];
  private nextId = 1;

  constructor(seed?: number) { this.city = generateCity(seed); }

  /** 半径内仍存活的区域。 */
  private activeNear(x: number, z: number, now: number): Zone[] {
    return this.zones.filter((zn) => now - zn.born < zn.ttl && Math.hypot(zn.x - x, zn.z - z) < WORLD.CAST_RADIUS);
  }

  /**
   * 在 (x,z) 施放 element。airborne 为 true 时扩大本元素范围并延长持续时间。
   * 反应优先级：三态共存(天象) > 霜+焰(蒸汽) > 焰+生(火线) > 生+霜(冰花)。
   */
  castAt(element: ElementId, x: number, z: number, now: number, airborne = false): { reaction: ReactionId | null; spreadTargets: { x: number; z: number }[]; cleared: number; chain: number } {
    const activeBefore = new Set(this.zones.filter((zn) => now - zn.born < zn.ttl).map((zn) => zn.id));
    const near = this.activeNear(x, z, now);
    const els = new Set<ElementId>(near.map((z) => z.element));
    els.add(element);

    let reaction: ReactionId | null = null;
    if (els.has('frost') && els.has('fire') && els.has('life')) reaction = 'celestial';
    else if (els.has('frost') && els.has('fire')) reaction = 'steam';
    else if (els.has('fire') && els.has('life')) reaction = 'spread';
    else if (els.has('life') && els.has('frost')) reaction = 'icebloom';

    const spreadTargets: { x: number; z: number }[] = [];
    if (reaction === 'celestial') {
      // 清空该区域所有元素
      this.zones = this.zones.filter((zn) => Math.hypot(zn.x - x, zn.z - z) >= WORLD.CAST_RADIUS || now - zn.born >= zn.ttl);
    } else if (reaction === 'spread') {
      // 火沿藤蔓跳跃到相邻楼体：取附近几栋楼作为新火点
      const cands = this.city.buildings
        .filter((b) => !b.crown && Math.hypot(b.x - x, b.z - z) < WORLD.CAST_RADIUS * 1.6)
        .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
        .slice(0, 3);
      for (const b of cands) spreadTargets.push({ x: b.x, z: b.z });
    }

    // 落地本元素（天象清空时也先落地再清，视觉上是“被吸走”）
    const radius = WORLD.CAST_RADIUS * (airborne ? WORLD.AIR_CAST_RADIUS_MULT : 1);
    const ttl = WORLD.ELEMENT_TTL_MS * (airborne ? WORLD.AIR_CAST_TTL_MULT : 1);
    const newZoneId = this.nextId++;
    this.zones.push({ id: newZoneId, element, x, z, radius, born: now, ttl });
    if (reaction === 'celestial') {
      this.zones = this.zones.filter((zn) => Math.hypot(zn.x - x, zn.z - z) >= WORLD.CAST_RADIUS);
    }
    for (const t of spreadTargets) {
      this.zones.push({ id: this.nextId++, element: 'fire', x: t.x, z: t.z, radius: WORLD.CAST_RADIUS, born: now, ttl: WORLD.ELEMENT_TTL_MS });
    }
    const surviving = new Set(this.zones.map((zn) => zn.id));
    const cleared = [...activeBefore].filter((id) => !surviving.has(id)).length + (surviving.has(newZoneId) ? 0 : 1);
    const chain = reaction === 'celestial' ? 3 : reaction ? 2 : 0;
    return { reaction, spreadTargets, cleared, chain };
  }

  /** 清理过期区域，返回本次过期的元素 id 列表（场景用来淡出）。 */
  update(now: number): ElementId[] {
    const expired: ElementId[] = [];
    const kept: Zone[] = [];
    for (const z of this.zones) {
      if (now - z.born < z.ttl) kept.push(z);
      else expired.push(z.element);
    }
    this.zones = kept;
    return expired;
  }

  /** 给场景：某建筑当前受哪些元素影响（用于染色 / 粒子）。 */
  elementsOn(b: Building, now: number): Set<ElementId> {
    const s = new Set<ElementId>();
    for (const z of this.zones) {
      if (now - z.born >= z.ttl) continue;
      if (Math.abs(z.x - b.x) < z.radius + b.w / 2 && Math.abs(z.z - b.z) < z.radius + b.d / 2) s.add(z.element);
    }
    return s;
  }
}
