import { describe, expect, it } from 'vitest';
import { DAY_LENGTH_MS, Daylight, formatClock, mixHex } from '../src/spellcraft/daylight';

describe('daylight：昼夜时间', () => {
  it('推进真实时间会按时长换算成游戏小时', () => {
    const d = new Daylight({ hour: 12, seed: 1 });
    d.advance(DAY_LENGTH_MS / 24, 0); // 一天长度的 1/24 = 1 小时
    expect(d.hour).toBeCloseTo(13, 5);
  });

  it('小时数在 0..24 之间循环', () => {
    const d = new Daylight({ hour: 23.5, seed: 1 });
    d.advance(DAY_LENGTH_MS / 24, 0);
    expect(d.hour).toBeGreaterThanOrEqual(0);
    expect(d.hour).toBeLessThan(24);
    expect(d.hour).toBeCloseTo(0.5, 5);
    d.setHour(-3);
    expect(d.hour).toBeCloseTo(21, 5);
  });

  it('时段判定覆盖清晨 / 白天 / 黄昏 / 夜晚', () => {
    const d = new Daylight({ seed: 1 });
    d.setHour(3); expect(d.phase()).toBe('night');
    d.setHour(6.5); expect(d.phase()).toBe('dawn');
    d.setHour(12); expect(d.phase()).toBe('day');
    d.setHour(18.2); expect(d.phase()).toBe('dusk');
    d.setHour(22); expect(d.phase()).toBe('night');
  });

  it('负 dt 不会推进时间', () => {
    const d = new Daylight({ hour: 10, seed: 1 });
    const result = d.advance(-500, 0);
    expect(d.hour).toBe(10);
    expect(result.minuteChanged).toBe(false);
  });
});

describe('daylight：天气', () => {
  it('到达天气计时点后切换到合法天气', () => {
    const d = new Daylight({ weather: 'clear', seed: 7 });
    d.advance(16, 10 * 60 * 1000); // 超过 35~95 秒的天气周期
    expect(['clear', 'cloudy', 'rain', 'storm', 'snow', 'fog']).toContain(d.weather);
  });

  it('setWeather 在过渡时长内渐变到目标天气（不是瞬切）', () => {
    const d = new Daylight({ weather: 'clear', seed: 3 });
    const before = d.sky();
    d.setWeather('fog');
    // 刚切换的一瞬间，画面参数基本还没变 —— 这正是平滑过渡的表现
    const instant = d.sky();
    expect(Math.abs(instant.fogFar - before.fogFar)).toBeLessThan(1);
    expect(d.weatherSettled).toBe(false);

    let t = 0;
    for (let i = 0; i < 400; i++) { t += 16; d.advance(16, t); }
    const settled = d.sky();
    const fog = new Daylight({ weather: 'fog', seed: 3 }).sky();
    expect(settled.fogFar).toBeLessThan(before.fogFar);
    expect(Math.abs(settled.fogFar - fog.fogFar)).toBeLessThan(6);
    expect(settled.cloud).toBeGreaterThan(before.cloud);
    expect(d.weatherSettled).toBe(true);
  });

  it('手动切时段是平滑插值，并且跨 0 点走最短方向', () => {
    const d = new Daylight({ hour: 23.5, seed: 4 });
    d.setHourSmooth(0.5);
    expect(d.transitioning).toBe(true);
    d.advance(16, 0);
    // 朝 +1 小时的最短路径前进，而不是倒着走 23 小时
    expect(d.hour).toBeGreaterThan(23.5);
    let t = 16;
    let settledHour = d.hour;
    for (let i = 0; i < 400; i++) {
      t += 16;
      d.advance(16, t);
      if (!d.transitioning) { settledHour = d.hour; break; }
    }
    expect(d.transitioning).toBe(false);
    expect(Math.abs(settledHour - 0.5)).toBeLessThan(0.05);
  });

  it('雷雨会随机闪电，雨雪会提高降水强度', () => {
    const d = new Daylight({ weather: 'storm', seed: 11 });
    let flash = 0;
    for (let i = 0; i < 400; i++) {
      d.advance(16, i * 16);
      if (d.lightning > 0) flash++;
    }
    expect(flash).toBeGreaterThan(0);
    expect(d.sky().precipitation).toBeGreaterThan(0.2);
  });

  it('非法天气被忽略', () => {
    const d = new Daylight({ weather: 'rain', seed: 2 });
    d.setWeather('hail' as never);
    expect(d.weather).toBe('rain');
  });
});

describe('daylight：天空参数', () => {
  it('夜晚比白天暗，且太阳方向为单位向量', () => {
    const d = new Daylight({ seed: 5 });
    d.setHour(23);
    const night = d.sky();
    d.setHour(12);
    const day = d.sky();
    expect(night.night).toBeGreaterThan(0.9);
    expect(day.night).toBeLessThan(0.1);
    expect(day.sunIntensity).toBeGreaterThan(night.sunIntensity);
    expect(Math.hypot(day.sunDir.x, day.sunDir.y, day.sunDir.z)).toBeCloseTo(1, 4);
  });

  it('雾距始终为正且近小于远', () => {
    const d = new Daylight({ seed: 9 });
    for (const hour of [0, 4, 8, 12, 17, 19, 23]) {
      d.setHour(hour);
      const s = d.sky();
      expect(s.fogFar).toBeGreaterThan(s.fogNear);
      expect(s.exposure).toBeGreaterThan(0);
    }
  });

  it('serialize 输出可恢复的时间与天气', () => {
    const d = new Daylight({ hour: 20.5, weather: 'snow', seed: 4 });
    const snapshot = d.serialize();
    expect(snapshot.weather).toBe('snow');
    expect(snapshot.hour).toBeCloseTo(20.5, 2);
  });
});

describe('daylight：工具函数', () => {
  it('formatClock 补零', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(9.5)).toBe('09:30');
    expect(formatClock(23.99)).toBe('23:59');
    expect(formatClock(25)).toBe('01:00');
  });

  it('mixHex 端点与中间值', () => {
    expect(mixHex(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mixHex(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(mixHex(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });
});
