import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_KEYS,
  DEFAULT_SETTINGS,
  POSE_NAMES,
  RENDER_SCALES,
  SPELL_NAMES,
  TIME_PRESETS,
  applySettingsToDocument,
  frameGapMs,
  keyLabel,
  loadSettings,
  resolvedFps,
  resolvedQuality,
  resolvedRenderScale,
  resolvedUiScale,
  saveSettings,
  t,
  type GameSettings,
  type Language,
} from '../src/spellcraft/settings';

const STORAGE_KEY = 'spellcraft_settings_v2';

function useStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage = {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, String(value)); }),
  };
  vi.stubGlobal('localStorage', storage);
  return { data, storage };
}

function storedSettings(value: unknown) {
  return { [STORAGE_KEY]: JSON.stringify(value) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('spellcraft settings defaults and resolution', () => {
  it('provides fresh desktop defaults when storage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined);
    const first = loadSettings();
    const second = loadSettings(false);

    expect(DEFAULT_SETTINGS).toEqual({
      language: 'zh', quality: 'auto', fps: 60, renderScale: 'auto', sensitivity: 1, music: true, sfx: true,
      uiScale: 1, weather: 'auto', timeOfDay: 'auto', enemyCount: 6, citizenCount: 10,
      keys: { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', thirdPerson: 'KeyV' },
    });
    expect(first).toEqual(DEFAULT_SETTINGS);
    expect(second).toEqual(DEFAULT_SETTINGS);
    expect(first).not.toBe(second);
  });

  it('uses 30 FPS for touch defaults and touch FPS resolution', () => {
    vi.stubGlobal('localStorage', undefined);

    expect(loadSettings(true)).toEqual({ ...DEFAULT_SETTINGS, fps: 30 });
    expect(resolvedFps(DEFAULT_SETTINGS as GameSettings, false)).toBe(60);
    expect(resolvedFps({ ...DEFAULT_SETTINGS, fps: 45 }, false)).toBe(45);
    expect(resolvedFps({ ...DEFAULT_SETTINGS, fps: 45 }, true)).toBe(45);
    expect(resolvedFps({ ...DEFAULT_SETTINGS, fps: 60 }, true)).toBe(60);
    expect(resolvedFps({ ...DEFAULT_SETTINGS, fps: 90 }, false)).toBe(90);
    expect(resolvedFps({ ...DEFAULT_SETTINGS, fps: 120 }, true)).toBe(120);
    expect(resolvedFps({ ...DEFAULT_SETTINGS, fps: 144 }, false)).toBe(144);
  });

  it('saves and reads the high refresh rate limits', () => {
    for (const fps of [90, 120, 144] as const) {
      const { data } = useStorage();
      expect(saveSettings({ ...DEFAULT_SETTINGS, fps })).toBe(true);
      expect(JSON.parse(data.get(STORAGE_KEY)!).fps).toBe(fps);

      useStorage({ [STORAGE_KEY]: data.get(STORAGE_KEY)! });
      expect(loadSettings().fps).toBe(fps);
      expect(resolvedFps(loadSettings())).toBe(fps);
    }
  });

  it('keeps 60 as the desktop default and 30 as the touch default', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(DEFAULT_SETTINGS.fps).toBe(60);
    expect(loadSettings().fps).toBe(60);
    expect(loadSettings(true).fps).toBe(30);
  });

  it('resolves automatic quality by device and preserves explicit quality', () => {
    expect(resolvedQuality(DEFAULT_SETTINGS as GameSettings, false)).toBe('high');
    expect(resolvedQuality(DEFAULT_SETTINGS as GameSettings, true)).toBe('medium');
    expect(resolvedQuality({ ...DEFAULT_SETTINGS, quality: 'low' }, false)).toBe('low');
    expect(resolvedQuality({ ...DEFAULT_SETTINGS, quality: 'high' }, true)).toBe('high');
  });

  it('clamps sensitivity to its inclusive range', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, sensitivity: -10 }));
    expect(loadSettings().sensitivity).toBe(0.4);
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, sensitivity: 10 }));
    expect(loadSettings().sensitivity).toBe(2);
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, sensitivity: 1.25 }));
    expect(loadSettings().sensitivity).toBe(1.25);
  });
});

describe('safe settings persistence and normalization', () => {
  it('normalizes every malformed field independently', () => {
    useStorage(storedSettings({
      language: 'fr',
      quality: 'ultra',
      fps: 59,
      renderScale: '3',
      sensitivity: 'loud',
      music: 'yes',
      sfx: null,
    }));

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('retains valid fields while replacing malformed fields', () => {
    useStorage(storedSettings({
      language: 'ja',
      quality: 'low',
      fps: 45,
      renderScale: '1.5',
      sensitivity: Number.POSITIVE_INFINITY,
      music: false,
      sfx: false,
    }));

    expect(loadSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      language: 'ja', quality: 'low', fps: 45, renderScale: '1.5', sensitivity: 1, music: false, sfx: false,
    });
  });

  it.each([null, [], 'settings', 42, true])('rejects a non-object payload: %s', (payload) => {
    useStorage(storedSettings(payload));
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('falls back safely for malformed JSON', () => {
    useStorage({ [STORAGE_KEY]: '{not-json' });
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('normalizes before saving to the versioned storage key', () => {
    const { data, storage } = useStorage();
    const malformed = {
      ...DEFAULT_SETTINGS,
      sensitivity: 99,
      fps: 59,
      music: 'off',
    } as unknown as GameSettings;

    expect(saveSettings(malformed)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledOnce();
    expect(data.has(STORAGE_KEY)).toBe(true);
    expect(JSON.parse(data.get(STORAGE_KEY)!)).toEqual({ ...DEFAULT_SETTINGS, sensitivity: 2 });
  });

  it('does not throw when storage access or writes fail', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('full'); },
    });

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS as GameSettings)).toBe(false);
  });

  it('returns false instead of throwing when saving without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(saveSettings(DEFAULT_SETTINGS as GameSettings)).toBe(false);
  });
});

describe('render scale setting', () => {
  it('defaults to auto for desktop and touch', () => {
    vi.stubGlobal('localStorage', undefined);

    expect(RENDER_SCALES).toEqual(['auto', '1', '1.5', '2']);
    expect(DEFAULT_SETTINGS.renderScale).toBe('auto');
    expect(loadSettings().renderScale).toBe('auto');
    expect(loadSettings(true).renderScale).toBe('auto');
    expect(resolvedRenderScale(DEFAULT_SETTINGS as GameSettings)).toBe('auto');
    expect(resolvedRenderScale(DEFAULT_SETTINGS as GameSettings, true)).toBe('auto');
  });

  it('round-trips every explicit scale through storage', () => {
    for (const renderScale of ['1', '1.5', '2'] as const) {
      const { data } = useStorage();
      expect(saveSettings({ ...DEFAULT_SETTINGS, renderScale })).toBe(true);
      expect(JSON.parse(data.get(STORAGE_KEY)!).renderScale).toBe(renderScale);

      useStorage({ [STORAGE_KEY]: data.get(STORAGE_KEY)! });
      expect(loadSettings().renderScale).toBe(renderScale);
    }
  });

  it('resolves explicit scales to numbers and auto to a string', () => {
    expect(resolvedRenderScale({ ...DEFAULT_SETTINGS, renderScale: '1' }, false)).toBe(1);
    expect(resolvedRenderScale({ ...DEFAULT_SETTINGS, renderScale: '1.5' }, true)).toBe(1.5);
    expect(resolvedRenderScale({ ...DEFAULT_SETTINGS, renderScale: '2' }, false)).toBe(2);
    expect(resolvedRenderScale({ ...DEFAULT_SETTINGS, renderScale: '2' }, true)).toBe(2);
    expect(resolvedRenderScale({ ...DEFAULT_SETTINGS, renderScale: 'auto' }, true)).toBe('auto');
  });

  it('falls back to auto for malformed values', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, renderScale: '3' }));
    expect(loadSettings().renderScale).toBe('auto');

    useStorage(storedSettings({ ...DEFAULT_SETTINGS, renderScale: 2 }));
    expect(loadSettings().renderScale).toBe('auto');

    useStorage(storedSettings({ ...DEFAULT_SETTINGS, renderScale: null }));
    expect(loadSettings().renderScale).toBe('auto');

    const malformed = { ...DEFAULT_SETTINGS, renderScale: 'ultra' } as unknown as GameSettings;
    expect(resolvedRenderScale(malformed)).toBe('auto');
  });
});

describe('translations and document application', () => {
  const requiredKeys = [
    'menu.title', 'menu.subtitle', 'menu.start', 'menu.settings', 'menu.guide', 'menu.back', 'menu.save',
    'settings.title', 'settings.language', 'settings.quality', 'settings.fps', 'settings.sensitivity',
    'settings.music', 'settings.sfx', 'quality.auto', 'quality.high', 'quality.medium', 'quality.low',
    'guide.title', 'hud.pose', 'hud.confidence', 'hud.sequence', 'hud.mode',
    'loading', 'resume', 'codex', 'mobile.stand', 'mobile.touch',
    'common.confirm', 'common.cancel', 'common.close', 'common.back', 'common.save', 'common.retry',
    'settings.renderScale', 'settings.advanced', 'renderScale.auto', 'renderScale.1', 'renderScale.1.5',
    'renderScale.2', 'fps.hint',
    'menu.newGame', 'menu.continue', 'menu.tutorial', 'menu.saveLocked', 'menu.credits',
    'pause.title', 'pause.resume', 'pause.save', 'pause.settings', 'pause.menu', 'pause.saved',
    'world.time', 'world.weather',
    'weather.clear', 'weather.cloudy', 'weather.rain', 'weather.storm', 'weather.snow', 'weather.fog',
    'tutorial.title', 'tutorial.step', 'tutorial.next', 'tutorial.skip', 'tutorial.done',
    'tutorial.hint.move', 'tutorial.hint.cast', 'tutorial.hint.hand', 'tutorial.hint.destroy',
    'tutorial.hint.finish',
    'hud.wave', 'hud.defeats', 'hud.citizens', 'hud.professions',
  ];

  it('provides every required translation in all three languages', () => {
    for (const language of ['zh', 'en', 'ja'] as const) {
      for (const key of requiredKeys) {
        expect(t(language, key), `${language}:${key}`).not.toBe(key);
        expect(t(language, key).trim().length, `${language}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('falls back to English for unsupported languages and to the key for missing entries', () => {
    expect(t('en', 'menu.start')).toBe('Start');
    expect(t('ja', 'menu.start')).toBe('スタート');
    expect(t('fr' as Language, 'menu.start')).toBe('Start');
    expect(t('zh', 'missing.translation')).toBe('missing.translation');
    expect(t('fr' as Language, 'missing.translation')).toBe('missing.translation');
  });

  it('translates both text and placeholder attributes without requiring a DOM global', () => {
    const makeElement = (attributes: Record<string, string>) => ({
      attributes,
      textContent: 'old',
      getAttribute(name: string) { return this.attributes[name] ?? null; },
      setAttribute(name: string, value: string) { this.attributes[name] = value; },
    });
    const title = makeElement({ 'data-i18n': 'menu.title' });
    const input = makeElement({ 'data-i18n-placeholder': 'settings.language' });
    const root = { querySelectorAll: () => [title, input] } as unknown as ParentNode;

    applySettingsToDocument(root, { ...DEFAULT_SETTINGS, language: 'en' });

    expect(title.textContent).toBe('Spellcraft');
    expect(input.attributes.placeholder).toBe('Language');
    expect(input.textContent).toBe('old');
  });
});

describe('spell and pose names', () => {
  const languages: Language[] = ['zh', 'en', 'ja'];
  const spellIds = ['fire', 'frost', 'life', 'shockwave', 'thunder', 'whirl', 'rockridge', 'rock', 'clap', 'skyward'] as const;
  const poseIds = ['point', 'pinch', 'open', 'fist', 'victory', 'thumbs-up', 'rock'] as const;

  it('contains a non-empty three-language name for every spell', () => {
    expect(Object.keys(SPELL_NAMES).sort()).toEqual([...spellIds].sort());
    for (const id of spellIds) {
      for (const language of languages) {
        expect(SPELL_NAMES[id][language].trim().length, `${id}:${language}`).toBeGreaterThan(0);
      }
    }
  });

  it('contains a non-empty three-language name for every pose', () => {
    expect(Object.keys(POSE_NAMES).sort()).toEqual([...poseIds].sort());
    for (const id of poseIds) {
      for (const language of languages) {
        expect(POSE_NAMES[id][language].trim().length, `${id}:${language}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('帧率上限：不设限与 240Hz', () => {
  it('接受 0（不设限）与 240 并正确换算帧间隔', () => {
    const unlimited = { ...DEFAULT_SETTINGS, fps: 0 } as GameSettings;
    expect(resolvedFps(unlimited)).toBe(0);
    expect(frameGapMs(unlimited)).toBe(0);

    const hz240 = { ...DEFAULT_SETTINGS, fps: 240 } as GameSettings;
    expect(resolvedFps(hz240, true)).toBe(240);
    expect(frameGapMs(hz240)).toBeCloseTo(1000 / 240, 5);

    useStorage(storedSettings({ ...DEFAULT_SETTINGS, fps: 240 }));
    expect(loadSettings().fps).toBe(240);
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, fps: 0 }));
    expect(loadSettings().fps).toBe(0);
  });

  it('拒绝不在列表里的帧率', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, fps: 233 }));
    expect(loadSettings().fps).toBe(DEFAULT_SETTINGS.fps);
  });
});

describe('界面缩放 / 世界设置', () => {
  it('clamps uiScale into 0.75~1.5', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, uiScale: 9 }));
    expect(loadSettings().uiScale).toBe(1.5);
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, uiScale: 0.1 }));
    expect(loadSettings().uiScale).toBe(0.75);
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, uiScale: 'big' }));
    expect(loadSettings().uiScale).toBe(1);
    expect(resolvedUiScale({ ...DEFAULT_SETTINGS, uiScale: 1.25 })).toBe(1.25);
  });

  it('persists weather / time presets and clamps population counts', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, weather: 'snow', timeOfDay: 'night', enemyCount: 99, citizenCount: 1 }));
    const loaded = loadSettings();
    expect(loaded.weather).toBe('snow');
    expect(loaded.timeOfDay).toBe('night');
    expect(loaded.enemyCount).toBe(20);
    expect(loaded.citizenCount).toBe(4);

    useStorage(storedSettings({ ...DEFAULT_SETTINGS, weather: 'hail', timeOfDay: 'noon' }));
    const fallback = loadSettings();
    expect(fallback.weather).toBe('auto');
    expect(fallback.timeOfDay).toBe('auto');
  });

  it('keeps every manual time preset inside the day', () => {
    for (const hour of Object.values(TIME_PRESETS)) {
      expect(hour).toBeGreaterThan(0);
      expect(hour).toBeLessThan(24);
    }
    expect(TIME_PRESETS.dusk).toBeGreaterThan(TIME_PRESETS.day);
    expect(TIME_PRESETS.night).toBeGreaterThan(TIME_PRESETS.dusk);
  });
});

describe('按键绑定', () => {
  it('defaults to WASD / Space / V', () => {
    expect(DEFAULT_KEYS).toEqual({ forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', thirdPerson: 'KeyV' });
    expect(DEFAULT_SETTINGS.keys).toEqual(DEFAULT_KEYS);
  });

  it('round-trips custom binds and rejects duplicates', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, keys: { ...DEFAULT_KEYS, forward: 'ArrowUp', jump: 'KeyJ' } }));
    const ok = loadSettings();
    expect(ok.keys.forward).toBe('ArrowUp');
    expect(ok.keys.jump).toBe('KeyJ');
    expect(ok.keys.back).toBe('KeyS');

    useStorage(storedSettings({ ...DEFAULT_SETTINGS, keys: { ...DEFAULT_KEYS, forward: 'KeyS' } }));
    const dup = loadSettings();
    // 与前一个动作冲突的键会回落到默认值
    expect(dup.keys.forward).toBe('KeyW');
    expect(dup.keys.back).toBe('KeyS');
  });

  it('falls back for malformed bind objects', () => {
    useStorage(storedSettings({ ...DEFAULT_SETTINGS, keys: 'nope' }));
    expect(loadSettings().keys).toEqual(DEFAULT_KEYS);
  });

  it('renders readable key labels', () => {
    expect(keyLabel('KeyQ')).toBe('Q');
    expect(keyLabel('Digit4')).toBe('4');
    expect(keyLabel('ArrowUp')).toBe('↑');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('')).toBe('—');
  });
});

describe('设置对象可写性', () => {
  it('默认设置加载后仍可改键（keys 不是冻结共享对象）', () => {
    useStorage();
    const s = loadSettings();
    s.keys.forward = 'ArrowUp';
    expect(s.keys.forward).toBe('ArrowUp');
    // 不改动常量本身
    expect(DEFAULT_SETTINGS.keys.forward).toBe('KeyW');
    expect(DEFAULT_KEYS.forward).toBe('KeyW');
  });
});
