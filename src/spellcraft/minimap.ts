/**
 * 小地图 / 全城地图：把 world 的 CityData 预烘焙到一张离屏 canvas，
 * 之后每帧只做一次裁剪绘制 + 少数标记，CPU 开销可以忽略。
 */
import { WORLD } from './rules';
import type { CityData } from './world';
import { DISTRICT_LABELS, coreDistrictRects, districtDef, districtRects } from './districts';

export interface MapView { x: number; z: number; yaw: number; }
export interface MapMarks {
  enemies: { x: number; z: number }[];
  citizens: { x: number; z: number }[];
  responders: { x: number; z: number }[];
  activities: { x: number; z: number; kind: string }[];
}

const BASE_PX = 640;

const ACTIVITY_COLOR: Record<string, string> = {
  camp: '#ffae6a', boat: '#d6ecff', fish: '#7fd8ff', shop: '#f0d08a', stroll: '#9fb3c8',
};

export class Minimap {
  readonly city: CityData;
  private base: HTMLCanvasElement;

  constructor(city: CityData) {
    this.city = city;
    this.base = this.bake();
  }

  /** 世界坐标 → 烘焙图像素。 */
  private px(x: number): number { return ((x + WORLD.CITY_HALF) / (WORLD.CITY_HALF * 2)) * BASE_PX; }
  private pz(z: number): number { return ((z + WORLD.CITY_HALF) / (WORLD.CITY_HALF * 2)) * BASE_PX; }
  private pxLen(v: number): number { return (v / (WORLD.CITY_HALF * 2)) * BASE_PX; }

  private bake(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = BASE_PX; c.height = BASE_PX;
    const g = c.getContext('2d')!;
    const { city } = this;

    // 底色：郊区草地
    g.fillStyle = '#1b2a1d';
    g.fillRect(0, 0, BASE_PX, BASE_PX);

    // 郊区分区色块（林地 / 农场 / 工业园 / 西郊）
    for (const r of districtRects()) {
      g.fillStyle = districtDef(r.id).color;
      g.fillRect(this.px(r.x0), this.pz(r.z0), this.pxLen(r.x1 - r.x0), this.pxLen(r.z1 - r.z0));
    }
    // 湖岸休闲区
    g.beginPath();
    g.arc(this.px(city.lake.x), this.pz(city.lake.z), this.pxLen(city.lake.r + 40), 0, Math.PI * 2);
    g.fillStyle = districtDef('lake').color; g.fill();

    // 城区铺装
    const coreX = this.px(-WORLD.CORE_HALF), coreZ = this.pz(-WORLD.CORE_HALF);
    const coreW = this.pxLen(WORLD.CORE_HALF * 2);
    g.fillStyle = '#262b33';
    g.fillRect(coreX, coreZ, coreW, coreW);

    // 核心功能分区的色块：办公 / 商街 / 旧城 / 住宅 / 公园 / CBD
    for (const r of coreDistrictRects()) {
      g.fillStyle = districtDef(r.id).color;
      g.fillRect(this.px(r.x0), this.pz(r.z0), this.pxLen(r.x1 - r.x0), this.pxLen(r.z1 - r.z0));
    }

    // 街道网格
    g.strokeStyle = 'rgba(150,170,195,0.20)';
    g.lineWidth = 1.4;
    for (let v = -WORLD.CITY_HALF; v <= WORLD.CITY_HALF; v += 30) {
      g.beginPath(); g.moveTo(this.px(v), this.pz(-WORLD.CORE_HALF)); g.lineTo(this.px(v), this.pz(WORLD.CORE_HALF)); g.stroke();
      g.beginPath(); g.moveTo(this.px(-WORLD.CORE_HALF), this.pz(v)); g.lineTo(this.px(WORLD.CORE_HALF), this.pz(v)); g.stroke();
    }

    // 分区边界：沿主干道画虚线，让地图一眼看出「哪块是什么区」
    g.save();
    g.setLineDash([6, 6]);
    g.lineWidth = 1.6;
    for (const v of [0, 60, 90, -60, -90, -WORLD.CORE_HALF, WORLD.CORE_HALF]) {
      g.strokeStyle = Math.abs(v) === WORLD.CORE_HALF || v === 0 ? 'rgba(240,208,138,0.55)' : 'rgba(200,222,255,0.28)';
      g.beginPath(); g.moveTo(this.px(v), this.pz(-WORLD.CORE_HALF)); g.lineTo(this.px(v), this.pz(WORLD.CORE_HALF)); g.stroke();
      g.beginPath(); g.moveTo(this.px(-WORLD.CORE_HALF), this.pz(v)); g.lineTo(this.px(WORLD.CORE_HALF), this.pz(v)); g.stroke();
    }
    g.restore();

    // 楼体：越高的楼颜色越亮，摩天大楼一眼可见
    for (const b of city.buildings) {
      if (b.crown) continue;
      const shade = Math.min(0.92, 0.34 + b.h / 260);
      g.fillStyle = b.outskirts
        ? 'rgba(150,132,100,0.85)'
        : `rgba(${Math.round(120 + shade * 90)},${Math.round(136 + shade * 80)},${Math.round(158 + shade * 70)},0.92)`;
      g.fillRect(this.px(b.x - b.w / 2), this.pz(b.z - b.d / 2), Math.max(1.6, this.pxLen(b.w)), Math.max(1.6, this.pxLen(b.d)));
    }

    // 湖泊 + 湖心岛
    const lake = city.lake;
    g.beginPath(); g.arc(this.px(lake.x), this.pz(lake.z), this.pxLen(lake.r), 0, Math.PI * 2);
    g.fillStyle = '#27628f'; g.fill();
    g.strokeStyle = 'rgba(160,215,255,0.55)'; g.lineWidth = 1.6; g.stroke();
    g.beginPath(); g.arc(this.px(lake.x), this.pz(lake.z), this.pxLen(lake.islandR), 0, Math.PI * 2);
    g.fillStyle = '#3f6b3a'; g.fill();

    // 野营地 / 店铺
    for (const camp of city.campsites) {
      g.fillStyle = '#ffae6a';
      g.beginPath(); g.arc(this.px(camp.x), this.pz(camp.z), 3, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = 'rgba(240,208,138,0.85)';
    for (const shop of city.shops) g.fillRect(this.px(shop.x) - 1.2, this.pz(shop.z) - 1.2, 2.4, 2.4);

    // 山丘：公园里的绿地小圆
    for (const hill of city.hills) {
      g.beginPath(); g.arc(this.px(hill.x), this.pz(hill.z), Math.max(2, this.pxLen(hill.r)), 0, Math.PI * 2);
      g.fillStyle = 'rgba(110,170,112,0.55)'; g.fill();
    }

    // 人行天桥：横跨街道的亮色短线
    g.strokeStyle = 'rgba(150,222,255,0.95)'; g.lineWidth = 2;
    for (const o of city.overpasses) {
      const a = o.axis === 'z' ? 7 : 0, b = o.axis === 'z' ? 0 : 7;
      g.beginPath();
      g.moveTo(this.px(o.x - a), this.pz(o.z - b));
      g.lineTo(this.px(o.x + a), this.pz(o.z + b));
      g.stroke();
    }

    // 地下商场入口：青色方块 + 中心点
    for (const u of city.underpasses) {
      g.fillStyle = 'rgba(60,220,255,0.9)';
      g.fillRect(this.px(u.x) - 2.4, this.pz(u.z) - 2.4, 4.8, 4.8);
      g.fillStyle = '#08222c';
      g.fillRect(this.px(u.x) - 1, this.pz(u.z) - 1, 2, 2);
    }

    return c;
  }

  /**
   * 渲染到目标 canvas。zoom = 1 显示全城；小地图用一个较小的 zoom 值只看附近。
   */
  render(target: HTMLCanvasElement, opts: { view: MapView; zoom: number; marks?: MapMarks; round?: boolean; label?: (id: string) => string; labels?: boolean }) {
    const g = target.getContext('2d');
    if (!g) return;
    const W = target.width, H = target.height;
    g.clearRect(0, 0, W, H);
    const zoom = Math.max(1, Math.min(14, opts.zoom));
    // 裁剪区域（世界坐标 → 烘焙图像素）
    const halfWorld = WORLD.CITY_HALF / zoom;
    const span = halfWorld * 2;
    const x0 = opts.view.x - halfWorld;
    const z0 = opts.view.z - halfWorld;
    // 烘焙图左上角（世界 -CITY_HALF）在目标画布上的像素位置与整体缩放
    const offsetX = ((-WORLD.CITY_HALF - x0) / span) * W;
    const offsetY = ((-WORLD.CITY_HALF - z0) / span) * H;
    const scale = (W / span) * (WORLD.CITY_HALF * 2);

    g.save();
    if (opts.round) { g.beginPath(); g.arc(W / 2, H / 2, W / 2, 0, Math.PI * 2); g.clip(); }
    g.fillStyle = '#141a20';
    g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.base, offsetX, offsetY, scale, scale);

    const toX = (x: number) => ((x - (opts.view.x - halfWorld)) / (halfWorld * 2)) * W;
    const toY = (z: number) => ((z - (opts.view.z - halfWorld)) / (halfWorld * 2)) * H;

    // 分区名：屏幕空间绘制，缩放时始终清晰；只画视野内的分区。
    if (opts.labels !== false) {
      const font = Math.max(9, Math.min(20, W / 24));
      g.font = `600 ${font}px "Microsoft YaHei", system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const lab of DISTRICT_LABELS) {
        const lx = toX(lab.x), ly = toY(lab.z);
        if (lx < -24 || ly < -24 || lx > W + 24 || ly > H + 24) continue;
        const text = opts.label ? opts.label(lab.id) : districtDef(lab.id).short;
        g.save();
        g.lineWidth = Math.max(2, font * 0.22);
        g.strokeStyle = 'rgba(8,12,18,0.72)';
        g.strokeText(text, lx, ly);
        g.fillStyle = 'rgba(226,238,252,0.82)';
        g.fillText(text, lx, ly);
        g.restore();
      }
    }

    const marks = opts.marks;
    if (marks) {
      const dot = (x: number, z: number, color: string, r: number) => {
        const cx = toX(x), cy = toY(z);
        if (cx < -r || cy < -r || cx > W + r || cy > H + r) return;
        g.fillStyle = color;
        g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      };
      for (const a of marks.activities) dot(a.x, a.z, ACTIVITY_COLOR[a.kind] ?? '#aab8c6', 1.6);
      for (const c of marks.citizens) dot(c.x, c.z, 'rgba(150,235,190,0.9)', 1.8);
      for (const r of marks.responders) dot(r.x, r.z, '#8fd0ff', 2.2);
      for (const e of marks.enemies) dot(e.x, e.z, '#ff5b6e', 2.6);
    }

    // 玩家：三角箭头 + 视野扇形
    const cx = toX(opts.view.x), cy = toY(opts.view.z);
    g.save();
    g.translate(cx, cy);
    g.rotate(-opts.view.yaw);
    g.fillStyle = 'rgba(255,236,160,0.2)';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 30, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,240,190,0.22)';
    g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffe8a3';
    g.strokeStyle = 'rgba(20,26,32,0.85)';
    g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(0, -9.5); g.lineTo(6.5, 6.5); g.lineTo(0, 3); g.lineTo(-6.5, 6.5); g.closePath();
    g.fill(); g.stroke();
    g.restore();

    g.restore();
    if (opts.round) {
      g.strokeStyle = 'rgba(240,208,138,0.5)';
      g.lineWidth = 2;
      g.beginPath(); g.arc(W / 2, H / 2, W / 2 - 1, 0, Math.PI * 2); g.stroke();
    }
  }
}
