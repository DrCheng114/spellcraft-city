/**
 * 昼夜与天气：纯逻辑模块，不依赖 three / DOM。
 * scene.ts 只读取 sky() 返回的参数去改光照、雾、天空着色器与雨雪强度，
 * 因此这里的任何改动都可以在 Node 里用测试覆盖。
 */

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog';
export type TimePhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface SkyState {
  hour: number;
  phase: TimePhase;
  /** 0 = 白天，1 = 深夜。 */
  night: number;
  /** 指向太阳（夜间指向月亮）的单位向量。 */
  sunDir: { x: number; y: number; z: number };
  sunColor: number;
  sunIntensity: number;
  hemiIntensity: number;
  ambientIntensity: number;
  skyTop: number;
  skyHorizon: number;
  skyBottom: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  exposure: number;
  /** 雨/雪强度 0..1（用于粒子数量）。 */
  precipitation: number;
  /** 云量 0..1（天空压暗、星星减少）。 */
  cloud: number;
  /** 闪电亮度 0..1，雷雨时随机闪。 */
  lightning: number;
}

interface SkyKey {
  h: number;
  top: number; horizon: number; bottom: number;
  exposure: number;
  hemi: number; ambient: number;
  fogNear: number; fogFar: number;
}

/** 12 分钟走完一整天；玩家在游戏里能明显看到黄昏转夜。 */
export const DAY_LENGTH_MS = 12 * 60 * 1000;
/** 首次进入停在黄昏偏早的时刻，保证有夕阳斜光而不是一进来就天黑。 */
export const DEFAULT_HOUR = 17.6;
export const START_WEATHER: WeatherKind = 'clear';

const NIGHT: SkyKey = {
  h: 0, top: 0x101c38, horizon: 0x2a3a5c, bottom: 0x141a28,
  exposure: 1.3, hemi: 1.05, ambient: 1.2, fogNear: 48, fogFar: 470,
};
const NIGHT_LATE: SkyKey = { ...NIGHT, h: 5.2 };
const DAWN: SkyKey = {
  h: 6.4, top: 0x213a5e, horizon: 0xe0a070, bottom: 0x2a2130,
  exposure: 0.95, hemi: 0.62, ambient: 0.52, fogNear: 52, fogFar: 520,
};
const DAY: SkyKey = {
  h: 9, top: 0x3f7bd0, horizon: 0xbcd8f0, bottom: 0x5f6d7c,
  exposure: 1.14, hemi: 1.1, ambient: 0.86, fogNear: 70, fogFar: 680,
};
const DAY_LATE: SkyKey = { ...DAY, h: 16.2 };
const DUSK: SkyKey = {
  h: 18, top: 0x0b1633, horizon: 0xe0894a, bottom: 0x241a2a,
  exposure: 1.0, hemi: 0.88, ambient: 0.72, fogNear: 52, fogFar: 560,
};
const NIGHT_2: SkyKey = { ...NIGHT, h: 19.6 };
const NIGHT_3: SkyKey = { ...NIGHT, h: 24 };

const KEYS: readonly SkyKey[] = [NIGHT, NIGHT_LATE, DAWN, DAY, DAY_LATE, DUSK, NIGHT_2, NIGHT_3];

const PHASE_BY_HOUR: readonly { until: number; phase: TimePhase }[] = [
  { until: 5.4, phase: 'night' },
  { until: 7.6, phase: 'dawn' },
  { until: 16.6, phase: 'day' },
  { until: 19.4, phase: 'dusk' },
  { until: 24, phase: 'night' },
];

function clamp01(v: number): number { return Math.max(0, Math.min(1, v)); }

function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }

/** 逐通道整数混色（避免引入 THREE.Color，测试可在 Node 里跑）。 */
export function mixHex(a: number, b: number, t: number): number {
  const k = clamp01(t);
  const r = Math.round(mix((a >> 16) & 255, (b >> 16) & 255, k));
  const g = Math.round(mix((a >> 8) & 255, (b >> 8) & 255, k));
  const bl = Math.round(mix(a & 255, b & 255, k));
  return (r << 16) | (g << 8) | bl;
}

function smooth(t: number): number { return t * t * (3 - 2 * t); }

function lerpKey(a: SkyKey, b: SkyKey, t: number): SkyKey {
  return {
    h: mix(a.h, b.h, t),
    top: mixHex(a.top, b.top, t),
    horizon: mixHex(a.horizon, b.horizon, t),
    bottom: mixHex(a.bottom, b.bottom, t),
    exposure: mix(a.exposure, b.exposure, t),
    hemi: mix(a.hemi, b.hemi, t),
    ambient: mix(a.ambient, b.ambient, t),
    fogNear: mix(a.fogNear, b.fogNear, t),
    fogFar: mix(a.fogFar, b.fogFar, t),
  };
}

function mulberry32(a: number): () => number {
  let s = a >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEATHER_NEXT: Record<WeatherKind, readonly [WeatherKind, number][]> = {
  clear: [['clear', 5], ['cloudy', 5], ['rain', 2], ['fog', 1]],
  cloudy: [['cloudy', 3], ['clear', 4], ['rain', 3], ['fog', 1], ['snow', 1]],
  rain: [['rain', 3], ['storm', 2], ['cloudy', 3], ['clear', 2]],
  storm: [['storm', 2], ['rain', 4], ['cloudy', 3]],
  snow: [['snow', 3], ['cloudy', 3], ['clear', 1]],
  fog: [['fog', 2], ['cloudy', 3], ['clear', 3], ['rain', 1]],
};

const WEATHER_FOG: Record<WeatherKind, { near: number; far: number; dim: number; cloud: number; precip: number }> = {
  clear: { near: 1, far: 1, dim: 1, cloud: 0.08, precip: 0 },
  cloudy: { near: 0.9, far: 0.82, dim: 0.82, cloud: 0.62, precip: 0 },
  rain: { near: 0.62, far: 0.6, dim: 0.66, cloud: 0.86, precip: 0.62 },
  storm: { near: 0.44, far: 0.44, dim: 0.5, cloud: 0.96, precip: 1 },
  snow: { near: 0.58, far: 0.5, dim: 0.78, cloud: 0.8, precip: 0.55 },
  fog: { near: 0.34, far: 0.28, dim: 0.72, cloud: 0.5, precip: 0 },
};

export interface DaylightOptions {
  hour?: number;
  weather?: WeatherKind;
  seed?: number;
  dayLengthMs?: number;
}

/** 手动切换天气时的过渡时长：足够看清雨雾渐起，又不会让人等得不耐烦。 */
export const WEATHER_BLEND_MS = 3400;
/** 手动切换时段时的过渡时长。 */
export const HOUR_BLEND_MS = 2600;

type WeatherParams = { near: number; far: number; dim: number; cloud: number; precip: number };

function lerpParams(a: WeatherParams, b: WeatherParams, t: number): WeatherParams {
  return {
    near: mix(a.near, b.near, t),
    far: mix(a.far, b.far, t),
    dim: mix(a.dim, b.dim, t),
    cloud: mix(a.cloud, b.cloud, t),
    precip: mix(a.precip, b.precip, t),
  };
}

export class Daylight {
  hour: number;
  weather: WeatherKind;
  readonly dayLengthMs: number;
  /** 平滑后的降水强度，避免天气切换时雨滴数量瞬间跳变。 */
  precipitation = 0;
  lightning = 0;

  private rng: () => number;
  private nextWeatherAt: number;
  private nextFlashAt = 0;
  private flashLeft = 0;
  /** 视觉上正在生效的天气参数（切换天气时在 WEATHER_BLEND_MS 内渐变到目标）。 */
  private weatherEff: WeatherParams;
  /** 手动跳时段的目标小时；null 表示按自然时间流逝。 */
  private hourTarget: number | null = null;
  /** 是否允许天气自然轮转（设置里锁定天气时关掉）。 */
  private autoWeather = true;

  constructor(opts: DaylightOptions = {}) {
    this.hour = typeof opts.hour === 'number' ? this.normalizeHour(opts.hour) : DEFAULT_HOUR;
    this.weather = opts.weather ?? START_WEATHER;
    this.dayLengthMs = opts.dayLengthMs && opts.dayLengthMs > 0 ? opts.dayLengthMs : DAY_LENGTH_MS;
    this.rng = mulberry32(opts.seed ?? 0x5eed);
    this.nextWeatherAt = this.rollWeatherDelay();
    this.weatherEff = { ...WEATHER_FOG[this.weather] };
  }

  private normalizeHour(hour: number): number {
    const h = Number.isFinite(hour) ? hour : DEFAULT_HOUR;
    return ((h % 24) + 24) % 24;
  }

  /** 天气持续 35~95 秒真实时间，玩家一局里能经历两三种天气。 */
  private rollWeatherDelay(): number {
    return 35_000 + this.rng() * 60_000;
  }

  /** 立即跳到某个小时（读档 / 重置用），会取消正在进行的时段过渡。 */
  setHour(hour: number): void { this.hour = this.normalizeHour(hour); this.hourTarget = null; }

  /** 玩家手动切时段：在 HOUR_BLEND_MS 内平滑走过去，避免天空猛跳。 */
  setHourSmooth(hour: number): void {
    this.hourTarget = this.normalizeHour(hour);
  }

  /** 是否正在做时段过渡（HUD / 测试用）。 */
  get transitioning(): boolean { return this.hourTarget !== null; }

  /** 视觉上生效的天气是否已接近目标天气（指数逼近有长尾，用容差判断）。 */
  get weatherSettled(): boolean {
    const target = WEATHER_FOG[this.weather];
    return Math.abs(this.weatherEff.dim - target.dim) < 0.05 && Math.abs(this.weatherEff.precip - target.precip) < 0.06
      && Math.abs(this.weatherEff.far - target.far) < 30;
  }

  setWeather(weather: WeatherKind): void {
    if (!(weather in WEATHER_FOG)) return;
    this.weather = weather;
    this.nextWeatherAt = this.rollWeatherDelay();
  }

  /** 设置里选了具体天气时关掉自动轮转，选「自然」时再打开。 */
  setAutoWeather(enabled: boolean): void {
    this.autoWeather = enabled;
    if (enabled) this.nextWeatherAt = this.rollWeatherDelay();
  }

  /** 手动跳到下一个时段（HUD / 测试用）。 */
  shiftHours(delta: number): void { this.setHour(this.hour + delta); }

  private pickWeather(): WeatherKind {
    const table = WEATHER_NEXT[this.weather] ?? WEATHER_NEXT.clear;
    const total = table.reduce((sum, [, w]) => sum + w, 0);
    let roll = this.rng() * total;
    for (const [kind, weight] of table) {
      roll -= weight;
      if (roll <= 0) return kind;
    }
    return table[0][0];
  }

  /**
   * 推进模拟：dtMs 为真实毫秒，now 为同一时间基准的毫秒（用于天气计时）。
   * 返回值告知调用方是否需要刷新 HUD 文本。
   */
  advance(dtMs: number, now: number): { minuteChanged: boolean; weatherChanged: boolean } {
    if (!(dtMs > 0)) return { minuteChanged: false, weatherChanged: false };
    const beforeMinute = Math.floor(this.hour * 60);
    const beforeWeather = this.weather;
    if (this.hourTarget !== null) {
      // 手动跳时段：按指数逼近目标，跨 0 点时走最短方向。
      const delta = shortestHourDelta(this.hour, this.hourTarget);
      if (Math.abs(delta) < 0.02) { this.hour = this.hourTarget; this.hourTarget = null; }
      else this.hour = this.normalizeHour(this.hour + delta * (1 - Math.exp(-dtMs / (HOUR_BLEND_MS / 3))));
    } else {
      this.hour = this.normalizeHour(this.hour + (dtMs / this.dayLengthMs) * 24);
    }
    const minuteChanged = Math.floor(this.hour * 60) !== beforeMinute;

    if (this.autoWeather && now >= this.nextWeatherAt) {
      this.weather = this.pickWeather();
      this.nextWeatherAt = now + this.rollWeatherDelay();
    }

    // 天气参数在 WEATHER_BLEND_MS 内渐变，玩家手动切换时画面不会突然变脸。
    this.weatherEff = lerpParams(this.weatherEff, WEATHER_FOG[this.weather], 1 - Math.exp(-dtMs / (WEATHER_BLEND_MS / 3)));
    const target = this.weatherEff.precip;
    const speed = 1 - Math.exp(-dtMs / 900);
    this.precipitation += (target - this.precipitation) * speed;

    if (this.weather === 'storm') {
      if (this.flashLeft > 0) {
        this.flashLeft = Math.max(0, this.flashLeft - dtMs);
        this.lightning = clamp01(this.flashLeft / 180);
      } else if (now >= this.nextFlashAt) {
        this.flashLeft = 120 + this.rng() * 120;
        this.lightning = 1;
        this.nextFlashAt = now + 3200 + this.rng() * 5200;
      } else this.lightning = Math.max(0, this.lightning - dtMs / 240);
    } else {
      this.lightning = Math.max(0, this.lightning - dtMs / 240);
      this.flashLeft = 0;
    }

    return { minuteChanged, weatherChanged: this.weather !== beforeWeather };
  }

  phase(): TimePhase {
    const h = this.hour;
    for (const row of PHASE_BY_HOUR) if (h < row.until) return row.phase;
    return 'night';
  }

  /** 当前时刻的天空 / 光照参数；scene 每帧调用一次即可。 */
  sky(): SkyState {
    const hour = this.hour;
    let a = KEYS[0];
    let b = KEYS[KEYS.length - 1];
    for (let i = 0; i < KEYS.length - 1; i++) {
      if (hour >= KEYS[i].h && hour <= KEYS[i + 1].h) { a = KEYS[i]; b = KEYS[i + 1]; break; }
    }
    const span = Math.max(1e-6, b.h - a.h);
    const t = smooth(clamp01((hour - a.h) / span));
    const key = hour >= KEYS[KEYS.length - 1].h ? KEYS[KEYS.length - 1] : lerpKey(a, b, t);

    // 太阳轨迹：5:36 东升，18:24 西落；夜间用同一方向的“月光”。
    // dayT 不夹在 0..1，这样夜里 elevation 会变成负值，天空才真的暗下去。
    const dayT = (hour - 5.6) / 12.8;
    const elevation = Math.sin(dayT * Math.PI);
    const azimuth = dayT * Math.PI;
    const dir = {
      x: -Math.cos(azimuth) * 0.92,
      y: Math.max(-0.34, elevation),
      z: 0.42,
    };
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    dir.x /= len; dir.y /= len; dir.z /= len;

    const night = clamp01(1 - smooth(clamp01((elevation + 0.16) / 0.3)));
    const weather = this.weatherEff;
    const sunUp = elevation > 0.02;

    // 低角度偏橙、正午偏白；夜间换成冷色月光。
    const sunColor = sunUp
      ? mixHex(0xff8a4a, 0xfff3dc, clamp01(elevation * 1.5))
      : 0x9cc0f2;
    // 夜间月光保留一点方向性，让楼体轮廓和街道不糊成一片黑。
    const sunIntensity = (sunUp ? 0.25 + elevation * 1.25 : 0.55) * (sunUp ? weather.dim : 1);
    const fogColor = mixHex(key.horizon, key.top, 0.45);

    return {
      hour,
      phase: this.phase(),
      night,
      sunDir: dir,
      sunColor,
      sunIntensity,
      hemiIntensity: key.hemi * (0.72 + weather.dim * 0.28),
      ambientIntensity: key.ambient * (0.78 + weather.dim * 0.22),
      skyTop: key.top,
      skyHorizon: key.horizon,
      skyBottom: key.bottom,
      fogColor,
      fogNear: key.fogNear * weather.near,
      fogFar: key.fogFar * weather.far,
      exposure: key.exposure * (0.92 + weather.dim * 0.08),
      precipitation: this.precipitation,
      cloud: weather.cloud,
      lightning: this.lightning,
    };
  }

  serialize(): { hour: number; weather: WeatherKind } {
    return { hour: Number(this.hour.toFixed(3)), weather: this.weather };
  }
}

/** 24 小时制显示为 HH:MM。 */
export function formatClock(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** 从 from 到 to 的最短时针方向（-12..12）。 */
export function shortestHourDelta(from: number, to: number): number {
  let delta = (((to - from) % 24) + 24) % 24;
  if (delta > 12) delta -= 24;
  return delta;
}
