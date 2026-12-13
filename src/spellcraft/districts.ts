/**
 * 城市分区：参照现代城市的「中心商务 + 象限功能 + 环状郊区」规划。
 *
 * 核心城区（300×300）：
 *   - 正中 120×120 是中央商务区（CBD），摩天楼群；
 *   - 北半部按东西分：北西 = 金融办公区，北东 = 霓虹商街；
 *   - 南半部按东西分：南西 = 旧城文化区，南东 = 青瓦住宅区；
 *   - 四个角是环城公园（无楼，只有树与草地）。
 * 郊区（核心以外的环带）：
 *   - 西北镜湖休闲区（湖 + 湖心岛 + 湖岸）；
 *   - 北岭林地、东郊工业园、南野农场、西郊聚落。
 *
 * 这里是纯数据 + 纯函数，不依赖 three；world.ts 用它决定每块地怎么长楼，
 * minimap.ts 用它给地图填色与写分区名。
 */
import { WORLD } from './rules';

export type DistrictId =
  | 'cbd' | 'office' | 'commerce' | 'residential' | 'oldtown' | 'park'
  | 'lake' | 'forest' | 'industry' | 'farm' | 'outskirt';

export interface DistrictDef {
  id: DistrictId;
  /** settings.ts 里的多语言键。 */
  nameKey: string;
  /** 地图上的短标签（空间不够时用它）。 */
  short: string;
  /** 小地图填色（rgba，叠在底图上）。 */
  color: string;
  /** 分区代表色，用于地图标签圆点与图例。 */
  accent: string;
}

/** 中心商务区边界：|x|、|z| 都小于它才算 CBD（60 正好落在环路上，与街格对齐）。 */
export const CBD_HALF = 60;
/** 环城公园的角部起点：|x|、|z| 都不小于它才算公园（90 也是环路）。 */
export const PARK_INNER = 90;

export const DISTRICTS: readonly DistrictDef[] = [
  { id: 'cbd', nameKey: 'district.cbd', short: 'CBD', color: 'rgba(118,168,255,0.17)', accent: '#7fb0ff' },
  { id: 'office', nameKey: 'district.office', short: '办公', color: 'rgba(110,196,232,0.15)', accent: '#6ec4e8' },
  { id: 'commerce', nameKey: 'district.commerce', short: '商街', color: 'rgba(255,176,96,0.19)', accent: '#ffb060' },
  { id: 'residential', nameKey: 'district.residential', short: '住宅', color: 'rgba(148,216,164,0.16)', accent: '#94d8a4' },
  { id: 'oldtown', nameKey: 'district.oldtown', short: '旧城', color: 'rgba(226,150,120,0.19)', accent: '#e29678' },
  { id: 'park', nameKey: 'district.park', short: '公园', color: 'rgba(92,198,124,0.32)', accent: '#5cc67c' },
  { id: 'lake', nameKey: 'district.lake', short: '镜湖', color: 'rgba(72,152,224,0.26)', accent: '#4898e0' },
  { id: 'forest', nameKey: 'district.forest', short: '林地', color: 'rgba(64,124,84,0.18)', accent: '#407c54' },
  { id: 'industry', nameKey: 'district.industry', short: '工业', color: 'rgba(152,158,172,0.20)', accent: '#989eac' },
  { id: 'farm', nameKey: 'district.farm', short: '农场', color: 'rgba(196,178,92,0.20)', accent: '#c4b25c' },
  { id: 'outskirt', nameKey: 'district.outskirt', short: '西郊', color: 'rgba(108,118,94,0.18)', accent: '#6c765e' },
];

const BY_ID = new Map<DistrictId, DistrictDef>(DISTRICTS.map((d) => [d.id, d]));
export function districtDef(id: DistrictId): DistrictDef { return BY_ID.get(id) ?? DISTRICTS[DISTRICTS.length - 1]; }

/** 地图文字的落点：公园四个角各标一次。 */
export const DISTRICT_LABELS: readonly { id: DistrictId; x: number; z: number }[] = [
  { id: 'cbd', x: 0, z: 0 },
  { id: 'office', x: -72, z: -72 },
  { id: 'commerce', x: 72, z: -72 },
  { id: 'oldtown', x: -72, z: 72 },
  { id: 'residential', x: 72, z: 72 },
  { id: 'park', x: -122, z: -122 },
  { id: 'park', x: 122, z: -122 },
  { id: 'park', x: -122, z: 122 },
  { id: 'park', x: 122, z: 122 },
  { id: 'lake', x: WORLD.LAKE_X, z: WORLD.LAKE_Z },
  { id: 'forest', x: 0, z: -204 },
  { id: 'industry', x: 206, z: 0 },
  { id: 'farm', x: 0, z: 204 },
  { id: 'outskirt', x: -206, z: 0 },
];

/** 点所属的分区。纯函数：同一坐标永远得到同一分区，生成与地图共用。 */
export function districtAt(x: number, z: number): DistrictId {
  const core = WORLD.CORE_HALF;
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax < core && az < core) {
    if (ax >= PARK_INNER && az >= PARK_INNER) return 'park';
    if (ax < CBD_HALF && az < CBD_HALF) return 'cbd';
    if (z < 0) return x < 0 ? 'office' : 'commerce';
    return x < 0 ? 'oldtown' : 'residential';
  }
  // 郊区：湖优先（湖岸也是休闲区），其余按方位分成林地 / 工业园 / 农场 / 聚落。
  if (Math.hypot(x - WORLD.LAKE_X, z - WORLD.LAKE_Z) < WORLD.LAKE_R + 40) return 'lake';
  if (z <= -core) return 'forest';
  if (z >= core) return 'farm';
  if (x >= core) return 'industry';
  return 'outskirt';
}

/** 郊区四片区（不含湖）的外环矩形，供地图填色与生成时判断。 */
export function districtRects(): { id: DistrictId; x0: number; z0: number; x1: number; z1: number }[] {
  const H = WORLD.CITY_HALF, C = WORLD.CORE_HALF;
  return [
    { id: 'forest', x0: -H, z0: -H, x1: H, z1: -C },
    { id: 'farm', x0: -H, z0: C, x1: H, z1: H },
    { id: 'industry', x0: C, z0: -C, x1: H, z1: C },
    { id: 'outskirt', x0: -H, z0: -C, x1: -C, z1: C },
  ];
}

/** 分区在核心区里的矩形块（CBD 与四象限），地图填色用。 */
export function coreDistrictRects(): { id: DistrictId; x0: number; z0: number; x1: number; z1: number }[] {
  const C = WORLD.CORE_HALF, B = CBD_HALF, P = PARK_INNER;
  return [
    { id: 'office', x0: -C, z0: -C, x1: 0, z1: 0 },
    { id: 'commerce', x0: 0, z0: -C, x1: C, z1: 0 },
    { id: 'oldtown', x0: -C, z0: 0, x1: 0, z1: C },
    { id: 'residential', x0: 0, z0: 0, x1: C, z1: C },
    { id: 'park', x0: -C, z0: -C, x1: -P, z1: -P },
    { id: 'park', x0: P, z0: -C, x1: C, z1: -P },
    { id: 'park', x0: -C, z0: P, x1: -P, z1: C },
    { id: 'park', x0: P, z0: P, x1: C, z1: C },
    { id: 'cbd', x0: -B, z0: -B, x1: B, z1: B },
  ];
}
