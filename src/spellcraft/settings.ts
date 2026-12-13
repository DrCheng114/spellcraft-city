export type Language = 'zh' | 'en' | 'ja';
export type Quality = 'auto' | 'high' | 'medium' | 'low';
/** 0 = 不设限（跟随显示器刷新率），其余为帧率上限。 */
export type FPS = 0 | 30 | 45 | 60 | 90 | 120 | 144 | 165 | 240;
export type Fps = FPS;
export type RenderScale = 'auto' | '1' | '1.5' | '2';
/** auto = 自然轮转；其余为玩家手动锁定的天气。 */
export type WeatherPref = 'auto' | 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog';
/** auto = 自然流逝；其余为玩家手动跳到的时段。 */
export type TimePreset = 'auto' | 'dawn' | 'day' | 'dusk' | 'night';

/** 手动时段对应的游戏小时。 */
export const TIME_PRESETS: Record<Exclude<TimePreset, 'auto'>, number> = {
  dawn: 6.4, day: 12, dusk: 18, night: 22,
};

/** 可改键的动作。 */
export interface KeyBinds {
  forward: string;
  back: string;
  left: string;
  right: string;
  jump: string;
  thirdPerson: string;
}
export type KeyAction = keyof KeyBinds;

export interface GameSettings {
  language: Language;
  quality: Quality;
  fps: FPS;
  renderScale: RenderScale;
  sensitivity: number;
  music: boolean;
  sfx: boolean;
  /** UI 缩放（含小地图），0.75 ~ 1.5。 */
  uiScale: number;
  weather: WeatherPref;
  timeOfDay: TimePreset;
  enemyCount: number;
  citizenCount: number;
  keys: KeyBinds;
}

export const DEFAULT_KEYS: Readonly<KeyBinds> = Object.freeze({
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', thirdPerson: 'KeyV',
});

export const DEFAULT_SETTINGS: Readonly<GameSettings> = Object.freeze({
  language: 'zh',
  quality: 'auto',
  fps: 60,
  renderScale: 'auto',
  sensitivity: 1,
  music: true,
  sfx: true,
  uiScale: 1,
  weather: 'auto',
  timeOfDay: 'auto',
  enemyCount: 6,
  citizenCount: 10,
  keys: DEFAULT_KEYS,
});

const STORAGE_KEY = 'spellcraft_settings_v2';
const LANGUAGES: readonly Language[] = ['zh', 'en', 'ja'];
const QUALITIES: readonly Quality[] = ['auto', 'high', 'medium', 'low'];
const FPS_VALUES: readonly FPS[] = [0, 30, 45, 60, 90, 120, 144, 165, 240];
export const RENDER_SCALES: readonly RenderScale[] = ['auto', '1', '1.5', '2'];
export const WEATHER_PREFS: readonly WeatherPref[] = ['auto', 'clear', 'cloudy', 'rain', 'storm', 'snow', 'fog'];
export const TIME_PRESETS_LIST: readonly TimePreset[] = ['auto', 'dawn', 'day', 'dusk', 'night'];
export const UI_SCALE_MIN = 0.75;
export const UI_SCALE_MAX = 1.5;

type ResolvedQuality = Exclude<Quality, 'auto'>;
type TranslationTable = Record<string, string>;

const EN: TranslationTable = {
  'menu.title': 'Spellcraft',
  'menu.subtitle': 'Build a spell deck. Weave seals to empower every card across five city districts.',
  'menu.privacy': 'Camera frames stay on this device. Keyboard, mouse and touch fallbacks are available.',
  'menu.start': 'Start',
  'menu.settings': 'Settings',
  'menu.guide': 'Guide',
  'menu.back': 'Back',
  'menu.save': 'Save',
  'menu.loading': 'Loading…',
  'menu.resume': 'Resume',
  'menu.codex': 'Codex',
  'settings.title': 'Settings',
  'settings.language': 'Language',
  'settings.quality': 'Graphics quality',
  'settings.fps': 'Frame rate limit',
  'settings.sensitivity': 'Look sensitivity',
  'settings.back': 'Save and return',
  'settings.music': 'Music',
  'settings.sfx': 'Sound effects',
  'quality.auto': 'Auto',
  'quality.high': 'High',
  'quality.medium': 'Medium',
  'quality.low': 'Low',
  'guide.title': 'Gesture Guide',
  'guide.basic': 'Hold your palm toward the camera and complete each gesture sequence.',
  'guide.cast': 'Complete a sequence to cast its spell.',
  'guide.move': 'Use WASD to move and drag to look around.',
  'hud.pose': 'Pose',
  'hud.confidence': 'Confidence',
  'hud.sequence': 'Sequence',
  'hud.mode': 'Mode',
  'hud.mode.hand': 'Hand gestures',
  'hud.mode.keyboard': 'Keyboard and mouse',
  loading: 'Awakening the city…',
  resume: 'Resume',
  codex: 'Spell Codex',
  'mobile.stand': 'Place your device on a stand and keep both hands visible to the camera.',
  'mobile.touch': 'Touch mode: tap a spell to cast and drag the view to look around.',
  'common.confirm': 'Confirm',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.back': 'Back',
  'common.save': 'Save',
  'common.start': 'Start',
  'common.resume': 'Resume',
  'common.retry': 'Retry',
  'common.reset': 'Reset',
  'common.next': 'Next',
  'common.previous': 'Previous',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.on': 'On',
  'common.off': 'Off',
  'common.pause': 'Pause',
  'common.play': 'Play',
  'common.fullscreen': 'Fullscreen',
  'common.exit': 'Exit',
  'settings.renderScale': 'Resolution',
  'settings.advanced': 'Advanced graphics',
  'renderScale.auto': 'Auto',
  'renderScale.1': '1x',
  'renderScale.1.5': '1.5x',
  'renderScale.2': '2x (2K/4K)',
  'fps.hint': 'High refresh displays can use up to 240, or "Unlimited" to follow the display',
  'fps.0': 'Unlimited',
  'settings.uiScale': 'UI scale',
  'settings.weather': 'Weather',
  'settings.time': 'Time of day',
  'settings.enemies': 'Monster count',
  'settings.citizens': 'Citizen count',
  'settings.keys': 'Key bindings',
  'settings.keyHint': 'Click a key slot, then press the new key',
  'settings.world': 'World',
  'time.auto': 'Natural',
  'time.dawn': 'Dawn',
  'time.day': 'Day',
  'time.dusk': 'Dusk',
  'time.night': 'Night',
  'weather.auto': 'Natural',
  'key.forward': 'Forward',
  'key.back': 'Back',
  'key.left': 'Left',
  'key.right': 'Right',
  'key.jump': 'Jump',
  'key.thirdPerson': 'Third person',
  'map.title': 'City map',
  'map.hint': 'Click the minimap for the full city map',
  'map.legend': 'Districts · You · Monsters · Lake',
  'map.open': 'Map',
  'map.current': 'Now in',
  'district.cbd': 'Central Business District',
  'district.office': 'Financial District',
  'district.commerce': 'Neon Shopping Street',
  'district.residential': 'Qingwa Residential',
  'district.oldtown': 'Westgate Old Town',
  'district.park': 'Ring Park',
  'district.lake': 'Mirror Lake Leisure',
  'district.forest': 'North Ridge Woods',
  'district.industry': 'East Industrial Park',
  'district.farm': 'Southfield Farm',
  'district.outskirt': 'West Settlement',
  'district.short.cbd': 'CBD',
  'district.short.office': 'Office',
  'district.short.commerce': 'Shops',
  'district.short.residential': 'Homes',
  'district.short.oldtown': 'Old Town',
  'district.short.park': 'Park',
  'district.short.lake': 'Lake',
  'district.short.forest': 'Woods',
  'district.short.industry': 'Industry',
  'district.short.farm': 'Farm',
  'district.short.outskirt': 'West',
  'player.name': 'Seal Warden',
  'player.intro': 'You are the Seal Warden of this city. Weave a seal with your palms and the streets answer. When monsters come, every citizen looks to you.',
  'hud.district': 'District',
  'third.on': 'Third person view',
  'third.off': 'First person view',
  'world.salute': 'The citizens salute you',
  'menu.newGame': 'Free city mode',
  'menu.continue': 'Continue city save',
  'menu.expedition': 'Begin Seal Expedition',
  'menu.tutorial': 'Tutorial',
  'menu.saveLocked': 'Finish the tutorial to unlock saves',
  'menu.credits': 'Credits',
  'pause.title': 'Paused',
  'pause.resume': 'Resume',
  'pause.save': 'Save progress',
  'pause.settings': 'Settings',
  'pause.menu': 'Main menu',
  'pause.saved': 'Saved',
  'world.time': 'Time',
  'world.weather': 'Weather',
  'weather.clear': 'Clear',
  'weather.cloudy': 'Cloudy',
  'weather.rain': 'Rain',
  'weather.storm': 'Storm',
  'weather.snow': 'Snow',
  'weather.fog': 'Fog',
  'tutorial.title': 'Tutorial',
  'tutorial.step': 'Step {n} / {m}',
  'tutorial.next': 'Continue',
  'tutorial.skip': 'Skip tutorial',
  'tutorial.done': 'Tutorial complete — saves unlocked',
  'tutorial.hint.move': 'Move with WASD or drag the screen',
  'tutorial.hint.cast': 'Weave a gesture or press a number key to cast',
  'tutorial.hint.hand': 'Face the camera and make an open hand or fist',
  'tutorial.hint.destroy': 'Defeat the monsters with spells and protect citizens',
  'tutorial.hint.finish': 'Tutorial complete!',
  'hud.wave': 'Wave {n}',
  'hud.defeats': 'Defeated',
  'hud.citizens': 'Citizens',
  'hud.professions': 'Police · Fire · Medic',
};

const ZH: TranslationTable = {
  'menu.title': '结印之城',
  'menu.subtitle': '抬手结印，让每一张法典牌回应你的手。穿越五个街区，构筑只属于这一局的术式牌组。',
  'menu.privacy': '摄像头画面仅在本机处理，不会上传。无摄像头也可使用键鼠或触屏按钮。',
  'menu.start': '开始游戏',
  'menu.settings': '设置',
  'menu.guide': '指南',
  'menu.back': '返回',
  'menu.save': '保存',
  'menu.loading': '加载中…',
  'menu.resume': '继续游戏',
  'menu.codex': '术式图鉴',
  'settings.title': '游戏设置',
  'settings.language': '语言',
  'settings.quality': '画质',
  'settings.fps': '帧率上限',
  'settings.sensitivity': '视角灵敏度',
  'settings.back': '保存并返回',
  'settings.music': '音乐',
  'settings.sfx': '音效',
  'quality.auto': '自动',
  'quality.high': '高',
  'quality.medium': '中',
  'quality.low': '低',
  'guide.title': '结印指南',
  'guide.basic': '将手掌朝向摄像头，依次完成每个术式的手势。',
  'guide.cast': '完成手势序列即可释放对应术式。',
  'guide.move': '使用 WASD 移动，拖动画面观察四周。',
  'hud.pose': '当前手势',
  'hud.confidence': '置信度',
  'hud.sequence': '结印序列',
  'hud.mode': '操作模式',
  'hud.mode.hand': '手势模式',
  'hud.mode.keyboard': '键鼠模式',
  loading: '正在唤醒城市…',
  resume: '继续游戏',
  codex: '术式图鉴',
  'mobile.stand': '建议将设备固定在支架上，并确保双手完整出现在摄像头画面中。',
  'mobile.touch': '触屏模式：点击术式按钮施法，拖动画面观察四周。',
  'common.confirm': '确定',
  'common.cancel': '取消',
  'common.close': '关闭',
  'common.back': '返回',
  'common.save': '保存',
  'common.start': '开始',
  'common.resume': '继续',
  'common.retry': '重试',
  'common.reset': '重置',
  'common.next': '下一步',
  'common.previous': '上一步',
  'common.yes': '是',
  'common.no': '否',
  'common.on': '开启',
  'common.off': '关闭',
  'common.pause': '暂停',
  'common.play': '播放',
  'common.fullscreen': '全屏',
  'common.exit': '退出',
  'settings.renderScale': '分辨率',
  'settings.advanced': '进阶画面',
  'renderScale.auto': '自适应',
  'renderScale.1': '1 倍',
  'renderScale.1.5': '1.5 倍',
  'renderScale.2': '2 倍（2K/4K）',
  'fps.hint': '高刷屏最高可选 240，选「不设限」则跟随显示器刷新率',
  'fps.0': '不设限',
  'settings.uiScale': '界面缩放',
  'settings.weather': '天气',
  'settings.time': '时间',
  'settings.enemies': '敌人数量',
  'settings.citizens': '市民数量',
  'settings.keys': '按键绑定',
  'settings.keyHint': '点击按键格后按下新按键',
  'settings.world': '世界',
  'time.auto': '自然流逝',
  'time.dawn': '黎明',
  'time.day': '白天',
  'time.dusk': '黄昏',
  'time.night': '夜晚',
  'weather.auto': '自然变化',
  'key.forward': '前进',
  'key.back': '后退',
  'key.left': '左移',
  'key.right': '右移',
  'key.jump': '跳跃',
  'key.thirdPerson': '第三人称',
  'map.title': '城市总地图',
  'map.hint': '点击左上角小地图查看全城',
  'map.legend': '分区 · 你 · 怪物 · 湖泊',
  'map.open': '全图',
  'map.current': '当前',
  'district.cbd': '云枢中央商务区',
  'district.office': '北辰金融办公区',
  'district.commerce': '东市霓虹商街',
  'district.residential': '南塘住宅区',
  'district.oldtown': '西坊旧城文化区',
  'district.park': '环城公园',
  'district.lake': '镜湖休闲区',
  'district.forest': '北岭林地',
  'district.industry': '东郊工业园',
  'district.farm': '南野农场',
  'district.outskirt': '西郊聚落',
  'district.short.cbd': 'CBD',
  'district.short.office': '办公',
  'district.short.commerce': '商街',
  'district.short.residential': '住宅',
  'district.short.oldtown': '旧城',
  'district.short.park': '公园',
  'district.short.lake': '镜湖',
  'district.short.forest': '林地',
  'district.short.industry': '工业',
  'district.short.farm': '农场',
  'district.short.outskirt': '西郊',
  'player.name': '守印人',
  'player.intro': '你是这座城的「守印人」——掌心结印，街区的元素便随你改写。怪物踏进城的那一刻，所有市民都会看向你。',
  'hud.district': '区域',
  'third.on': '第三人称视角',
  'third.off': '第一人称视角',
  'world.salute': '市民向你致敬',
  'menu.newGame': '城市自由模式',
  'menu.continue': '继续城市存档',
  'menu.expedition': '开始结印远征',
  'menu.tutorial': '教学关卡',
  'menu.saveLocked': '通关教学关卡后解锁存档',
  'menu.credits': '制作名单',
  'pause.title': '暂停',
  'pause.resume': '继续',
  'pause.save': '保存进度',
  'pause.settings': '设置',
  'pause.menu': '返回主菜单',
  'pause.saved': '已保存',
  'world.time': '时间',
  'world.weather': '天气',
  'weather.clear': '晴',
  'weather.cloudy': '多云',
  'weather.rain': '雨',
  'weather.storm': '雷雨',
  'weather.snow': '雪',
  'weather.fog': '雾',
  'tutorial.title': '教学关卡',
  'tutorial.step': '步骤 {n} / {m}',
  'tutorial.next': '继续',
  'tutorial.skip': '跳过教学',
  'tutorial.done': '教学完成，存档已解锁',
  'tutorial.hint.move': '用 WASD 或拖动画面移动',
  'tutorial.hint.cast': '结印或按数字键施法',
  'tutorial.hint.hand': '把手掌对准摄像头，做出张手或握拳动作',
  'tutorial.hint.destroy': '用术式击退怪物，保护市民',
  'tutorial.hint.finish': '教学完成！',
  'hud.wave': '第 {n} 波',
  'hud.defeats': '击倒',
  'hud.citizens': '市民',
  'hud.professions': '警察 / 消防 / 医护',
};

const JA: TranslationTable = {
  'menu.title': 'スペルクラフト',
  'menu.subtitle': '印を結んでカードを強化し、5つの街区で自分だけの術式デッキを組み上げよう。',
  'menu.privacy': 'カメラ映像は端末内だけで処理されます。キーボードとタッチ操作にも対応しています。',
  'menu.start': 'スタート',
  'menu.settings': '設定',
  'menu.guide': 'ガイド',
  'menu.back': '戻る',
  'menu.save': '保存',
  'menu.loading': '読み込み中…',
  'menu.resume': '再開',
  'menu.codex': '術式図鑑',
  'settings.title': 'ゲーム設定',
  'settings.language': '言語',
  'settings.quality': '画質',
  'settings.fps': 'フレームレート上限',
  'settings.sensitivity': '視点感度',
  'settings.back': '保存して戻る',
  'settings.music': '音楽',
  'settings.sfx': '効果音',
  'quality.auto': '自動',
  'quality.high': '高',
  'quality.medium': '中',
  'quality.low': '低',
  'guide.title': 'ジェスチャーガイド',
  'guide.basic': '手のひらをカメラに向け、各術式のジェスチャーを順番に行います。',
  'guide.cast': 'ジェスチャーシーケンスを完成させると術式を唱えられます。',
  'guide.move': 'WASD で移動し、画面をドラッグして見回します。',
  'hud.pose': '現在のポーズ',
  'hud.confidence': '信頼度',
  'hud.sequence': 'シーケンス',
  'hud.mode': '操作モード',
  'hud.mode.hand': 'ジェスチャーモード',
  'hud.mode.keyboard': 'キーボード・マウス',
  loading: '街を呼び覚ましています…',
  resume: 'ゲームを再開',
  codex: '術式図鑑',
  'mobile.stand': '端末をスタンドに置き、両手がカメラに写るようにしてください。',
  'mobile.touch': 'タッチモード：術式ボタンで唱え、画面をドラッグして見回します。',
  'common.confirm': '確認',
  'common.cancel': 'キャンセル',
  'common.close': '閉じる',
  'common.back': '戻る',
  'common.save': '保存',
  'common.start': '開始',
  'common.resume': '再開',
  'common.retry': '再試行',
  'common.reset': 'リセット',
  'common.next': '次へ',
  'common.previous': '前へ',
  'common.yes': 'はい',
  'common.no': 'いいえ',
  'common.on': 'オン',
  'common.off': 'オフ',
  'common.pause': '一時停止',
  'common.play': '再生',
  'common.fullscreen': '全画面',
  'common.exit': '終了',
  'settings.renderScale': '解像度',
  'settings.advanced': '詳細グラフィック',
  'renderScale.auto': '自動',
  'renderScale.1': '1倍',
  'renderScale.1.5': '1.5倍',
  'renderScale.2': '2倍（2K/4K）',
  'fps.hint': '高リフレッシュ表示は最大 240、または「無制限」で表示に追従します',
  'fps.0': '無制限',
  'settings.uiScale': 'UI スケール',
  'settings.weather': '天気',
  'settings.time': '時刻',
  'settings.enemies': 'モンスター数',
  'settings.citizens': '市民の数',
  'settings.keys': 'キー設定',
  'settings.keyHint': 'キー枠をクリックして新しいキーを押してください',
  'settings.world': 'ワールド',
  'time.auto': '自然',
  'time.dawn': '夜明け',
  'time.day': '昼',
  'time.dusk': '夕暮れ',
  'time.night': '夜',
  'weather.auto': '自然',
  'key.forward': '前進',
  'key.back': '後退',
  'key.left': '左移動',
  'key.right': '右移動',
  'key.jump': 'ジャンプ',
  'key.thirdPerson': '三人称',
  'map.title': '街のマップ',
  'map.hint': '左上のミニマップをクリックで全体マップ',
  'map.legend': 'エリア · あなた · モンスター · 湖',
  'map.open': '地図',
  'map.current': '現在',
  'district.cbd': '中央ビジネス地区',
  'district.office': '北辰金融オフィス地区',
  'district.commerce': '東市ネオン商店街',
  'district.residential': '南塘住宅街',
  'district.oldtown': '西坊旧市街',
  'district.park': '環状公園',
  'district.lake': '鏡湖レジャー地区',
  'district.forest': '北嶺の森',
  'district.industry': '東郊工業団地',
  'district.farm': '南野農場',
  'district.outskirt': '西郊集落',
  'district.short.cbd': 'CBD',
  'district.short.office': 'オフィス',
  'district.short.commerce': '商店街',
  'district.short.residential': '住宅',
  'district.short.oldtown': '旧市街',
  'district.short.park': '公園',
  'district.short.lake': '鏡湖',
  'district.short.forest': '森',
  'district.short.industry': '工業',
  'district.short.farm': '農場',
  'district.short.outskirt': '西郊',
  'player.name': '印守り',
  'player.intro': 'あなたはこの街の「印守り」。掌で印を結べば街の元素が応える。怪物が来れば、市民はあなたを見る。',
  'hud.district': 'エリア',
  'third.on': '三人称視点',
  'third.off': '一人称視点',
  'world.salute': '市民があなたに敬礼',
  'menu.newGame': '街の自由探索',
  'menu.continue': '街のセーブを再開',
  'menu.expedition': '結印遠征を始める',
  'menu.tutorial': 'チュートリアル',
  'menu.saveLocked': 'チュートリアルクリアでセーブ解禁',
  'menu.credits': 'クレジット',
  'pause.title': '一時停止',
  'pause.resume': '再開',
  'pause.save': 'セーブ',
  'pause.settings': '設定',
  'pause.menu': 'メインメニュー',
  'pause.saved': 'セーブしました',
  'world.time': '時刻',
  'world.weather': '天気',
  'weather.clear': '晴れ',
  'weather.cloudy': 'くもり',
  'weather.rain': '雨',
  'weather.storm': '雷雨',
  'weather.snow': '雪',
  'weather.fog': '霧',
  'tutorial.title': 'チュートリアル',
  'tutorial.step': 'ステップ {n} / {m}',
  'tutorial.next': '次へ',
  'tutorial.skip': 'チュートリアルをスキップ',
  'tutorial.done': 'チュートリアル完了、セーブ解禁',
  'tutorial.hint.move': 'WASD か画面ドラッグで移動',
  'tutorial.hint.cast': '印を結ぶか数字キーで発動',
  'tutorial.hint.hand': '手のひらをカメラに向け、開いた手や拳を作る',
  'tutorial.hint.destroy': '術式で怪物を倒し市民を守る',
  'tutorial.hint.finish': 'チュートリアル完了！',
  'hud.wave': '第 {n} 波',
  'hud.defeats': '撃破',
  'hud.citizens': '市民',
  'hud.professions': '警察 · 消防 · 救急',
};

const TRANSLATIONS: Record<Language, TranslationTable> = { zh: ZH, en: EN, ja: JA };

export const SPELL_NAMES = {
  fire: { zh: '火焰', en: 'Fire', ja: '火炎' },
  frost: { zh: '冰霜', en: 'Frost', ja: '氷霜' },
  life: { zh: '生命', en: 'Life', ja: '生命' },
  shockwave: { zh: '震荡', en: 'Shockwave', ja: '衝撃波' },
  thunder: { zh: '雷鸣', en: 'Thunder', ja: '雷鳴' },
  whirl: { zh: '风旋', en: 'Whirlwind', ja: '旋風' },
  rockridge: { zh: '岩脊', en: 'Rock Ridge', ja: '岩峰' },
  rock: { zh: '岩脊', en: 'Rock', ja: '岩石' },
  clap: { zh: '掌击', en: 'Clap', ja: '拍手' },
  skyward: { zh: '跃空', en: 'Skyward', ja: '天空' },
} as const satisfies Record<string, Record<Language, string>>;

export const POSE_NAMES = {
  point: { zh: '食指', en: 'Point', ja: '人差し指' },
  pinch: { zh: '捏合', en: 'Pinch', ja: 'つまみ' },
  open: { zh: '张手', en: 'Open hand', ja: '開いた手' },
  fist: { zh: '握拳', en: 'Fist', ja: '拳' },
  victory: { zh: 'V 手', en: 'Victory', ja: 'V サイン' },
  'thumbs-up': { zh: '点赞', en: 'Thumbs up', ja: 'サムズアップ' },
  rock: { zh: '摇滚', en: 'Rock', ja: 'ロックサイン' },
} as const satisfies Record<string, Record<Language, string>>;

function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && LANGUAGES.includes(value as Language);
}

function normalizeKeys(value: unknown): KeyBinds {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ...DEFAULT_KEYS };
  const input = value as Record<string, unknown>;
  const actions = Object.keys(DEFAULT_KEYS) as KeyAction[];
  const keys: KeyBinds = { ...DEFAULT_KEYS };
  // 先把默认键都占上，再逐个覆盖；与其它动作冲突的绑定直接丢弃，保留默认键。
  const used = new Set<string>(actions.map((a) => DEFAULT_KEYS[a]));
  for (const action of actions) {
    const raw = input[action];
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 24) continue;
    const others = new Set(used);
    others.delete(DEFAULT_KEYS[action]);
    if (others.has(raw)) continue;
    used.delete(DEFAULT_KEYS[action]);
    used.add(raw);
    keys[action] = raw;
  }
  return keys;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function normalizeSettings(value: unknown, isTouch: boolean): GameSettings {
  // keys 必须是一个可写的独立对象（DEFAULT_SETTINGS 是冻结的，共享引用会让改键失效）
  const defaults: GameSettings = { ...DEFAULT_SETTINGS, fps: isTouch ? 30 : DEFAULT_SETTINGS.fps, keys: { ...DEFAULT_KEYS } };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return defaults;

  const input = value as Record<string, unknown>;
  const sensitivity = typeof input.sensitivity === 'number' && Number.isFinite(input.sensitivity)
    ? Math.min(2, Math.max(0.4, input.sensitivity))
    : DEFAULT_SETTINGS.sensitivity;
  const uiScale = typeof input.uiScale === 'number' && Number.isFinite(input.uiScale)
    ? Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, input.uiScale))
    : DEFAULT_SETTINGS.uiScale;

  return {
    language: isLanguage(input.language) ? input.language : DEFAULT_SETTINGS.language,
    quality: QUALITIES.includes(input.quality as Quality) ? input.quality as Quality : DEFAULT_SETTINGS.quality,
    fps: FPS_VALUES.includes(input.fps as FPS) ? input.fps as FPS : defaults.fps,
    renderScale: RENDER_SCALES.includes(input.renderScale as RenderScale)
      ? input.renderScale as RenderScale
      : DEFAULT_SETTINGS.renderScale,
    sensitivity,
    music: typeof input.music === 'boolean' ? input.music : DEFAULT_SETTINGS.music,
    sfx: typeof input.sfx === 'boolean' ? input.sfx : DEFAULT_SETTINGS.sfx,
    uiScale,
    weather: WEATHER_PREFS.includes(input.weather as WeatherPref) ? input.weather as WeatherPref : DEFAULT_SETTINGS.weather,
    timeOfDay: TIME_PRESETS_LIST.includes(input.timeOfDay as TimePreset) ? input.timeOfDay as TimePreset : DEFAULT_SETTINGS.timeOfDay,
    enemyCount: clampInt(input.enemyCount, 2, 20, DEFAULT_SETTINGS.enemyCount),
    citizenCount: clampInt(input.citizenCount, 4, 26, DEFAULT_SETTINGS.citizenCount),
    keys: normalizeKeys(input.keys),
  };
}

function getStorage(): Storage | null {
  // 直接访问 localStorage 也可能因浏览器隐私策略抛错，因此访问本身也要保护。
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(isTouch = false): GameSettings {
  const fallback = normalizeSettings(null, isTouch);
  try {
    const raw = getStorage()?.getItem(STORAGE_KEY);
    return raw === null || raw === undefined ? fallback : normalizeSettings(JSON.parse(raw), isTouch);
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: GameSettings): boolean {
  try {
    const storage = getStorage();
    if (!storage) return false;
    // 保存前也规范化，避免内存中的异常值污染下一次读取。
    storage.setItem(STORAGE_KEY, JSON.stringify(normalizeSettings(settings, false)));
    return true;
  } catch {
    return false;
  }
}

export function resolvedQuality(settings: GameSettings, isTouch = false): ResolvedQuality {
  const quality = QUALITIES.includes(settings.quality) ? settings.quality : DEFAULT_SETTINGS.quality;
  if (quality !== 'auto') return quality;
  return isTouch ? 'medium' : 'high';
}

export function resolvedFps(settings: GameSettings, isTouch = false): FPS {
  // 0 表示不设限；其余非法值回落到设备默认。
  if (settings.fps === 0) return 0;
  return FPS_VALUES.includes(settings.fps) ? settings.fps : (isTouch ? 30 : DEFAULT_SETTINGS.fps);
}

/** 帧间隔（毫秒）：0 表示不限制（交给 rAF）。 */
export function frameGapMs(settings: GameSettings, isTouch = false): number {
  const fps = resolvedFps(settings, isTouch);
  return fps > 0 ? 1000 / fps : 0;
}

export function resolvedUiScale(settings: GameSettings): number {
  const scale = settings.uiScale;
  return typeof scale === 'number' && Number.isFinite(scale)
    ? Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, scale))
    : DEFAULT_SETTINGS.uiScale;
}

/** 键位标签：把 KeyboardEvent.code 转成玩家看得懂的短名。 */
export function keyLabel(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] ?? code;
  if (code === 'Space') return 'Space';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  return code;
}

export function resolvedRenderScale(settings: GameSettings, isTouch = false): number | 'auto' {
  // isTouch 与其它 resolved* 帮助函数保持一致的签名，目前不影响分辨率档位。
  const scale = RENDER_SCALES.includes(settings.renderScale)
    ? settings.renderScale
    : DEFAULT_SETTINGS.renderScale;
  return scale === 'auto' ? 'auto' : Number(scale);
}

export function t(language: Language, key: string): string {
  const table = TRANSLATIONS[isLanguage(language) ? language : 'en'];
  return table[key] ?? EN[key] ?? key;
}

export function applySettingsToDocument(root: ParentNode, settings: GameSettings): void {
  const language = isLanguage(settings.language) ? settings.language : DEFAULT_SETTINGS.language;
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n], [data-i18n-placeholder]')) {
    const textKey = element.getAttribute('data-i18n');
    if (textKey) element.textContent = t(language, textKey);
    const placeholderKey = element.getAttribute('data-i18n-placeholder');
    if (placeholderKey) element.setAttribute('placeholder', t(language, placeholderKey));
  }
}
