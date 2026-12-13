/**
 * spellcraft 页面入口：第一人称城市结印施法。
 *
 * 输入层：onFrame 将稳定 pose 与原始分数喂 SequenceEngine；双手事件只在双手出现时处理。
 * 独立 rAF 循环负责渲染、HUD、图鉴、摄像头预览骨骼绘制、busy 解锁与 bot 自动行走/结印。
 */
import { createHands, drawHand, syntheticHand, SYNTHETIC_POSES as P } from '../kit';
import { ELEMENTS, CODEX, WORLD, HAND_POSE_CONFIG, type ElementId, type CodexId } from './rules';
import { SequenceEngine } from './sequence';
import { Scene3D } from './scene';
import { Sound } from './audio';
import { World } from './world';
import { isTouchDevice, TouchControls, type TouchMode } from './touch';
import { cameraPlacementSVG, pcControlsSVG, standControlsSVG, touchControlsSVG } from './illustrations';
import { loadSettings, saveSettings, resolvedQuality, resolvedFps, frameGapMs, resolvedRenderScale, resolvedUiScale, applySettingsToDocument, SPELL_NAMES, POSE_NAMES, TIME_PRESETS, DEFAULT_KEYS, keyLabel, t, type GameSettings, type KeyAction } from './settings';
import { Combat, type CombatEvent, type NPC } from './combat';
import { Ceremony, HiddenCeremonyGesture, analyzeTwoFingers, explainTwoHandCeremony, type HiddenHand, type SessionStats } from './ceremony';
import { Daylight, formatClock, type WeatherKind } from './daylight';
import { Emergency, Traffic } from './city-life';
import { Hazards } from './hazards';
import { TutorialLevel } from './tutorial-level';
import { createSave, readSave, writeSave, hasPlayableSave, markTutorialDone, type SaveData } from './save';
import { CityActivities } from './city-activities';
import { Minimap, type MapMarks } from './minimap';
import { districtAt, districtDef, type DistrictId } from './districts';
import { SpellcraftStory, CHARACTERS, CHAPTER_EVENTS, PROLOGUE_STEPS, SHOPS, SHOP_ITEMS, EPILOGUE_EVENT, localize, type PrologueStepId, type ShopId, type ShopItemId, type StoryDistrictId } from './story';
import { StoryUI, type ShopView } from './story-ui';
import { CityIncidents } from './incidents';
import { CARDS, type ElementCardId } from './deck';
import { RoguelikeRun, RUN_STAGES, type RunEvent } from './run';
import { RunUI } from './run-ui';

const params = new URLSearchParams(location.search);
const BOT = params.get('bot') === '1';
const IS_TOUCH = !BOT && isTouchDevice();          // 移动端分支唯一依据；bot 始终走桌面路径
const FORCE_TUTORIAL = params.get('tutorial') === '1';
const settings: GameSettings = loadSettings(IS_TOUCH);
/** 按设置里的敌人数 / 市民数建一局战斗。 */
function createCombat(): Combat {
  return new Combat(20261211, { citizens: settings.citizenCount, enemies: settings.enemyCount });
}
let combat = createCombat();
const traffic = new Traffic(20261212, 16);
const emergency = new Emergency(traffic, 771);
const hazards = new Hazards(4242);
const daylight = new Daylight({ seed: 20261213 });
let activities: CityActivities | null = null;
let minimap: Minimap | null = null;
let tutorialLevel: TutorialLevel | null = null;
let pendingRun: 'new' | 'continue' | 'tutorial' | 'roguelike' = 'new';
let run: RoguelikeRun | null = null;
let runUI: RunUI | null = null;
let runMode = false;
let runModalRelease = false;
const TEST = params.get('test') === '1';

/**
 * 移动端摄像头：960×540 前置、30fps —— 分辨率太低（旧 640×480）时 MediaPipe 看不清远处的手指，
 * 是移动端「结印识别不出来」的主因。Overconstrained 时回退 { video: true }（在 startCameraFlow 里处理）。
 */
const MOBILE_CAM: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30, max: 60 } },
};

/** 设备/玩法模式：pc 桌面端；stand 支架桌面；touch 纯手持触屏。 */
type DeviceMode = 'pc' | TouchMode;
let deviceMode: DeviceMode = 'pc';
let tutorialOpen = false;

// localStorage 键
const TUTORIAL_KEY = 'spellcraft_tutorial_seen_v1';   // 引导是否已完成
const TOUCH_GESTURE_KEY = 'spellcraft_touch_gesture_v1'; // 触屏模式是否开启摄像头结印（默认关）

// 移动端手动转头（yaw/pitch），PointerLock 不可用，直接写相机旋转
let camYaw = 0, camPitch = 0;
const LOOK_SENS = 0.0036;
function applyLookDelta(dx: number, dy: number) {
  camYaw -= dx * LOOK_SENS * settings.sensitivity;
  camPitch -= dy * LOOK_SENS * settings.sensitivity;
  camPitch = Math.max(-WORLD.PITCH_LIMIT, Math.min(WORLD.PITCH_LIMIT, camPitch));
  scene.camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
}

// 移动端帧率目标 30fps：主循环按帧间隔跳渲染（引擎仍按摄像头帧独立推进）
let lastFrameTime = 0;
let FRAME_GAP = frameGapMs(settings, IS_TOUCH);
/** 逻辑（战斗 / 城市 / HUD 文本）最高 60Hz；渲染可以 240Hz。 */
const LOGIC_INTERVAL = 1000 / 60;
let lastLogicAt = 0;
let lastHudTextAt = 0;
let lastPreviewAt = 0;
let lastAimAt = 0;

// DOM / 运行时对象在 init() 中赋值（确保 DOM 就绪后再取）
let view!: HTMLElement;
let poseEl!: HTMLElement, confEl!: HTMLElement, seqEl!: HTMLElement, modeEl!: HTMLElement;
let crosshair!: HTMLElement, aimHint!: HTMLElement;
let movesPanel!: HTMLElement, mvPose!: HTMLElement, mvList!: HTMLElement, mvRef!: HTMLElement, mvRefBtn!: HTMLButtonElement;
let menu!: HTMLElement, lockHint!: HTMLElement, codexPanel!: HTMLElement, codexGrid!: HTMLElement;
let handCanvas!: HTMLCanvasElement, video!: HTMLVideoElement;
let hctx: CanvasRenderingContext2D | null = null;
let errEl: HTMLElement | null = null;
let statusTimer = 0;
let world!: World, scene!: Scene3D, sound!: Sound, engine!: SequenceEngine;
let ceremony: Ceremony | null = null;
/** 双手彩蛋的现场读数（仅桌面端、两只手都在画面里时显示）。 */
let ceremonyChip: HTMLElement | null = null;
let ceremonyState: HTMLElement | null = null;
const hiddenCeremony = new HiddenCeremonyGesture();
const sessionStats: SessionStats = { casts: 0, cleared: 0, maxChain: 0 };
let palmHoldStart: number | null = null, palmHoldLatched = false;
const PALM_HOLD_MS = 450, PALM_CLOSE_DISTANCE = 0.24, PALM_RELEASE_DISTANCE = 0.34;
// hands 由 createHands 返回，类型较宽，用 any 避免与 kit 内部类型耦合
let hands: any;
let mobileEntry!: HTMLElement, touchLayer!: HTMLElement, tutEl!: HTMLElement, tutReopenBtn!: HTMLButtonElement;
let touchControls: TouchControls | null = null;
let settingsOpen = false;
let settingsPanel!: HTMLElement;
let attackFlash!: HTMLElement;
let pausePanel!: HTMLElement;
let tutorialObjective!: HTMLElement;
let saveHintEl: HTMLElement | null = null;
let clockEl: HTMLElement | null = null;
let weatherEl: HTMLElement | null = null;
let professionEl: HTMLElement | null = null;

// ---- 主线 / 序章 / 经济：规则在 story，掉落与出警在 incidents，DOM 在 story-ui ----
const story = new SpellcraftStory();
let incidents = new CityIncidents();
let storyUI!: StoryUI;
let currentShop: ShopId | null = null;
let prologueArrivalSince: number | null = null;
let prologueEnemyId: number | null = null;
let resonanceUntil = 0;
let resonanceTaught = false;
let epilogueShown = false;
const prologueTraining = new Set<ElementId>();
const announcedEvents = new Set<string>();
const STORY_GATE = { x: 0, z: 30 };
const NORTH_ALLEY = { x: -42, z: -42 };
const SHOP_SPOTS: Record<ShopId, { x: number; z: number }> = {
  east: { x: 30, z: 0 }, north: { x: 0, z: -60 }, central: { x: 0, z: 30 },
};
const storyNpcs: NPC[] = CHARACTERS.map((character, index) => ({
  id: 10000 + index, kind: 'citizen', x: character.position.x, z: character.position.z,
  dir: 0, state: 'wander', reaction: null, stateUntil: 0, downUntil: 0,
  seed: 700 + index, color: character.color, storyId: character.id,
}));

/** 取元素：参数是裸 id（不带 #）；拿不到时打印明确错误并返回 null。 */
function byId(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  if (!el) console.error('[spellcraft] 找不到 DOM 元素 #' + id);
  return el;
}

/** 页面上的失败提示（不依赖 console）。 */
function showStatus(msg: string) {
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.style.display = 'block';
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => { if (errEl) errEl.style.display = 'none'; }, 9000);
}
function clearStatus() {
  if (errEl) errEl.style.display = 'none';
  window.clearTimeout(statusTimer);
}

/** 把 startCamera 抛出的错误归类成一句人话。 */
function describeError(err: unknown): string {
  const e = err as { name?: string; message?: string } | null;
  const name = e?.name ? String(e.name) : '';
  const msg = e?.message ? String(e.message) : String(err);
  const cameraErrors = ['NotAllowedError', 'PermissionDeniedError', 'NotFoundError', 'DevicesNotFoundError',
    'NotReadableError', 'TrackStartError', 'OverconstrainedError', 'NotSupportedError', 'SecurityError'];
  if (cameraErrors.includes(name)) {
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return '摄像头权限被拒绝，已切换键鼠模式（数字键 1~8 施法）';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '未检测到摄像头，已切换键鼠模式（数字键 1~8 施法）';
    return '摄像头启动失败（' + (name || '未知错误') + '），已切换键鼠模式（数字键 1~8 施法）';
  }
  return 'MediaPipe 模型下载失败（' + msg + '），已切换键鼠模式（数字键 1~8 施法）';
}

function syncSettingsControls() {
  (document.getElementById('setting-language') as HTMLSelectElement).value = settings.language;
  (document.getElementById('setting-quality') as HTMLSelectElement).value = settings.quality;
  (document.getElementById('setting-fps') as HTMLSelectElement).value = String(settings.fps);
  const renderSelect = document.getElementById('setting-renderscale') as HTMLSelectElement | null;
  if (renderSelect) renderSelect.value = settings.renderScale;
  (document.getElementById('setting-sensitivity') as HTMLInputElement).value = String(settings.sensitivity);
  (document.getElementById('setting-music') as HTMLInputElement).checked = settings.music;
  (document.getElementById('setting-sfx') as HTMLInputElement).checked = settings.sfx;
  document.getElementById('sensitivity-value')!.textContent = `${settings.sensitivity.toFixed(1)}×`;
  const uiScaleInput = document.getElementById('setting-uiscale') as HTMLInputElement | null;
  if (uiScaleInput) uiScaleInput.value = String(settings.uiScale);
  const uiScaleOut = document.getElementById('uiscale-value');
  if (uiScaleOut) uiScaleOut.textContent = `${Math.round(settings.uiScale * 100)}%`;
  const weatherSelect = document.getElementById('setting-weather') as HTMLSelectElement | null;
  if (weatherSelect) weatherSelect.value = settings.weather;
  const timeSelect = document.getElementById('setting-time') as HTMLSelectElement | null;
  if (timeSelect) timeSelect.value = settings.timeOfDay;
  const enemiesInput = document.getElementById('setting-enemies') as HTMLInputElement | null;
  if (enemiesInput) enemiesInput.value = String(settings.enemyCount);
  const enemiesOut = document.getElementById('enemies-value');
  if (enemiesOut) enemiesOut.textContent = String(settings.enemyCount);
  const citizensInput = document.getElementById('setting-citizens') as HTMLInputElement | null;
  if (citizensInput) citizensInput.value = String(settings.citizenCount);
  const citizensOut = document.getElementById('citizens-value');
  if (citizensOut) citizensOut.textContent = String(settings.citizenCount);
  document.querySelectorAll<HTMLButtonElement>('[data-key-action]').forEach((button) => {
    const action = button.dataset.keyAction as KeyAction;
    button.textContent = keyLabel(settings.keys[action] ?? DEFAULT_KEYS[action]);
  });
}

/** 把设置里的世界选项（天气 / 时段 / 人数 / 日常活动）同步到运行时。 */
function applyWorldSettings() {
  if (!scene) return;
  daylight.setAutoWeather(settings.weather === 'auto');
  if (settings.weather !== 'auto') daylight.setWeather(settings.weather as WeatherKind);
  if (settings.timeOfDay !== 'auto') daylight.setHourSmooth(TIME_PRESETS[settings.timeOfDay]);
  combat.setPopulation({ citizens: settings.citizenCount, enemies: settings.enemyCount });
  rebuildActivities();
}

function rebuildActivities() {
  if (!world) return;
  activities = new CityActivities(world.city, {
    count: Math.max(4, Math.min(24, Math.round(settings.citizenCount * 0.9))),
    seed: 20261214,
  });
  scene.setActivities(activities);
}

function applySettings() {
  applySettingsToDocument(document, settings);
  renderStoryObjective();
  renderStoryShop();
  document.documentElement.lang = settings.language === 'zh' ? 'zh-CN' : settings.language === 'ja' ? 'ja' : 'en';
  document.documentElement.style.setProperty('--ui-scale', String(resolvedUiScale(settings)));
  scene.setQuality(resolvedQuality(settings, IS_TOUCH));
  scene.setRenderScale(resolvedRenderScale(settings, IS_TOUCH));
  scene.setTargetFps(resolvedFps(settings, IS_TOUCH));
  scene.setSensitivity(settings.sensitivity);
  FRAME_GAP = frameGapMs(settings, IS_TOUCH);
  sound.setMusicEnabled(settings.music); sound.setSfxEnabled(settings.sfx);
  applyWorldSettings();
  syncSettingsControls(); buildMoves(); buildRef();
  document.querySelectorAll<HTMLElement>('.spell-btn').forEach((button) => {
    const id = button.dataset.id as ElementId;
    const label = button.querySelector('.sb-name');
    if (label) label.textContent = SPELL_NAMES[id]?.[settings.language] ?? id;
  });
}
function openSettings() {
  settingsOpen = true; syncSettingsControls(); settingsPanel.classList.add('open');
  touchControls?.setEnabled(false);
  if (!IS_TOUCH && scene.controls.isLocked) scene.controls.unlock();
}
function closeSettings() {
  saveSettings(settings); settingsOpen = false; settingsPanel.classList.remove('open');
  if (started) touchControls?.setEnabled(true);
}

const STORY_COPY = {
  zh: {
    prologue: '序章', chapters: ['第一章 · 初印之城', '第二章 · 裂脉', '第三章 · 共鸣', '尾声 · 第一页'],
    districts: { east: '东区', north: '北区', central: '中央区' }, interact: 'E · 交互', gate: 'E · 请莉泽尔解除封路',
    tiara: 'E · 接过缇娅拉的空白手札', shop: 'E · 打开商店', buy: '购买', use: '投入', activate: '激活',
    target: '凝神符目标', repair: '修复分区', inventory: '已购物品', balance: '星币', training: '霜 / 焰 / 生',
    event: '前往金色印纹，使用所需术式。', free: '自由探索：净化残余蚀变，补完旧事件或投入修复券。',
    overload: '缇娅拉：那是禁印，记下了。源质正在向目标之外溢出！',
    noFunds: '星币不足。', locked: '该商店尚未开放。', purchased: '已购入。', used: '已使用。',
    focus: '凝神符已激活：60 秒内目标咒式 stepWindowMs +300。',
    chapterRepair: '东 {east} · 北 {north} · 中央 {central}',
    needIcebloom: '先在印纹内留下霜，再施放生，完成第一次霜→生共鸣。',
    needCelestial: '让霜、焰、生三态在同一印纹内存续，再以生印完成三源质共鸣。',
    restored: '节点已稳定，分区修复度上升。', rescued: '市民获救：星币 +5 · Anima +3。',
    fine: '巡守记录了禁印现场：星币 -{amount}，道路暂时封闭。',
    resonance: ['霜的节律没有熄灭，而是被生印接续。', '缇娅拉：这就是共鸣。让下一印接住上一印，净化报酬也会翻倍。'],
  },
  en: {
    prologue: 'Prologue', chapters: ['Chapter I · First Seals', 'Chapter II · Broken Lines', 'Chapter III · Resonance', 'Epilogue · Page One'],
    districts: { east: 'East', north: 'North', central: 'Central' }, interact: 'E · Interact', gate: 'E · Ask Liesel to open the gate',
    tiara: 'E · Take Tiara’s blank journal', shop: 'E · Open shop', buy: 'Buy', use: 'Invest', activate: 'Activate',
    target: 'Focus spell', repair: 'Restoration district', inventory: 'Inventory', balance: 'Star coins', training: 'Frost / Fire / Life',
    event: 'Reach the golden sigil and cast the required spell.', free: 'Free exploration: purify blight, finish old events or invest restoration vouchers.',
    overload: 'Tiara: That is a forbidden seal. I have recorded it. Essence is spilling beyond the target!',
    noFunds: 'Not enough star coins.', locked: 'This shop is not open yet.', purchased: 'Purchased.', used: 'Used.',
    focus: 'Focus charm active: target spell stepWindowMs +300 for 60 seconds.',
    chapterRepair: 'East {east} · North {north} · Central {central}',
    needIcebloom: 'Leave frost inside the sigil, then cast life to complete your first frost→life resonance.',
    needCelestial: 'Keep frost, fire and life together inside one sigil, then cast life for three-essence resonance.',
    restored: 'The node is stable and district restoration has risen.', rescued: 'Citizen rescued: +5 star coins · +3 Anima.',
    fine: 'The patrol recorded the forbidden seal: -{amount} star coins and a temporary road closure.',
    resonance: ['The frost rhythm is not extinguished; the life seal carries it onward.', 'Tiara: This is resonance. Let the next seal catch the previous one; purification rewards will double.'],
  },
  ja: {
    prologue: '序章', chapters: ['第一章・初印の街', '第二章・裂脈', '第三章・共鳴', '終章・最初の頁'],
    districts: { east: '東区', north: '北区', central: '中央区' }, interact: 'E・話す', gate: 'E・リーゼルに封鎖解除を頼む',
    tiara: 'E・ティアラの白紙の手記を受け取る', shop: 'E・店を開く', buy: '購入', use: '投入', activate: '発動',
    target: '凝神符の対象', repair: '修復する地区', inventory: '所持品', balance: '星貨', training: '霜 / 焰 / 生',
    event: '金色の印紋へ進み、指定の術式を使う。', free: '自由探索：蝕変を浄化し、旧事件や修復券で街を直す。',
    overload: 'ティアラ：それは禁印よ。記録した。源質が対象の外へ溢れている！',
    noFunds: '星貨が足りない。', locked: 'この店はまだ開放されていない。', purchased: '購入した。', used: '使用した。',
    focus: '凝神符を発動：60秒間、対象術式の stepWindowMs +300。',
    chapterRepair: '東 {east} · 北 {north} · 中央 {central}',
    needIcebloom: '印紋に霜を残してから生を唱え、初めての霜→生共鳴を起こそう。',
    needCelestial: '同じ印紋に霜・焰・生を共存させ、生の印で三源質共鳴を完成させる。',
    restored: '節点が安定し、地区の修復度が上がった。', rescued: '市民を救助：星貨 +5・アニマ +3。',
    fine: '巡守が禁印現場を記録：星貨 -{amount}、道路を一時封鎖。',
    resonance: ['霜の律動は消えず、生の印へ受け継がれる。', 'ティアラ：これが共鳴よ。次の印で前の印を受け止めると、浄化報酬も倍になる。'],
  },
} as const;
function storyText(key: keyof typeof STORY_COPY.zh): string | readonly string[] | Record<string, string> { return STORY_COPY[settings.language][key]; }
function storyString(key: 'interact' | 'gate' | 'tiara' | 'shop' | 'buy' | 'use' | 'activate' | 'target' | 'repair' | 'inventory' | 'balance' | 'training' | 'event' | 'free' | 'overload' | 'noFunds' | 'locked' | 'purchased' | 'used' | 'focus' | 'needIcebloom' | 'needCelestial' | 'restored' | 'rescued' | 'fine'): string {
  return STORY_COPY[settings.language][key];
}
function storyDistrictName(id: StoryDistrictId): string { return STORY_COPY[settings.language].districts[id]; }

const PROLOGUE_LINES: Record<PrologueStepId, Record<GameSettings['language'], string[]>> = {
  arrival: {
    zh: ['星纹都市塞莱斯特的钟，停在了 214 年。', '手势在这里是魔法语言——但它仍然是一种语言。', '沿金色印纹走到钟楼前，看清这座城市。'],
    en: ['The clock of Celeste, the city of star sigils, stopped in the year 214.', 'Gestures are the language of magic here—but they are still a language.', 'Follow the golden sigil to the clock tower and look at the city.'],
    ja: ['星紋都市セレストの時計は、214年のまま止まっている。', 'ここでは手振りが魔法の言語。けれど、それもやはり言語だ。', '金色の印紋に沿って時計塔へ進もう。'],
  },
  tiara: {
    zh: ['缇娅拉·芬：我是转生者。印痕已经烧失，只能预知蚀约十秒。', '她递来一本空白手札：从今天起，它就是你的印谱。'],
    en: ['Tiara Fenn: I am a reincarnator. My seal mark burned away; I can only foresee blight about ten seconds ahead.', 'She offers a blank journal: from today, it is your codex.'],
    ja: ['ティアラ・フェン：私は転生者。印痕は焼き失われ、蝕を十秒ほど先読みすることしかできない。', '彼女は白紙の手記を差し出す。今日から、これがあなたの印譜よ。'],
  },
  training: {
    zh: ['先做霜、焰、生三印；每个手势都有明确的起手与收束。', '跟随手型剪影完成三次施法，不必追求速度。'],
    en: ['Begin with frost, fire and life. Every gesture has a clear opening and closing.', 'Follow the silhouettes and cast all three; there is no need to rush.'],
    ja: ['霜・焰・生の三印から始める。どの手振りにも明確な起手印と収束がある。', '手型の影に合わせ、三つの術式を唱えよう。'],
  },
  purify: {
    zh: ['一只小蚀体挡住了道路。', '蚀不是敌人，而是失控的源质。让它回到节律，而不是消灭它。'],
    en: ['A small blight blocks the road.', 'Blight is not an enemy but essence out of control. Return it to rhythm; do not destroy it.'],
    ja: ['小さな蝕体が道を塞いでいる。', '蝕は敵ではなく、制御を失った源質。消すのではなく、律動へ戻すんだ。'],
  },
  coin: {
    zh: ['净化留下了一枚旋转的金色印纹。', '走近即可拾取，HUD 中的星币会随之增加。'],
    en: ['The purification leaves a rotating golden sigil.', 'Walk close to collect it and watch your star coins increase.'],
    ja: ['浄化の跡に金色の印紋が回転している。', '近づけば拾える。HUD の星貨が増えるはずだ。'],
  },
  shop: {
    zh: ['东街印具铺已经亮灯。花 20 星币买一张凝神符。', '激活后 60 秒内，所选咒式的 stepWindowMs 增加 300。'],
    en: ['The East Street Sealworks is lit. Buy a focus charm for 20 star coins.', 'Once activated, it adds 300 to the chosen spell’s stepWindowMs for 60 seconds.'],
    ja: ['東街の印具店に灯りが点いた。20星貨で凝神符を買おう。', '発動後60秒間、選んだ術式の stepWindowMs が300増える。'],
  },
  gate: {
    zh: ['莉泽尔已撤去巡守封路，三分区现在都能自由前往。', '从城门出发，东区的第一起蚀变正在等待你。'],
    en: ['Liesel has lifted the patrol barricade. All three districts are now open.', 'Beyond the gate, the first eastern blight awaits.'],
    ja: ['リーゼルが巡守の封鎖を解き、三区すべてへ行けるようになった。', '城門の先で、東区最初の蝕変が待っている。'],
  },
};

function showStoryDialogue(lines: string[], speaker = '') { storyUI?.showDialogue(speaker, lines); }
function showPrologueDialogue(step: PrologueStepId) { showStoryDialogue(PROLOGUE_LINES[step][settings.language]); }

function chapterRepairText(): string {
  const repair = story.quest.repair;
  return STORY_COPY[settings.language].chapterRepair.replace('{east}', String(repair.east)).replace('{north}', String(repair.north)).replace('{central}', String(repair.central));
}

function renderStoryObjective() {
  if (!storyUI) return;
  if (!started || BOT || tutorialLevel || tutorialOpen) { storyUI.showObjective(null); return; }
  const currentStep = story.currentPrologueStep;
  if (currentStep) {
    const index = PROLOGUE_STEPS.findIndex((step) => step.id === currentStep);
    const def = PROLOGUE_STEPS[index];
    let progress = `${storyString('interact')} · N`;
    if (currentStep === 'training') progress = `${storyString('training')} · ${(['frost', 'fire', 'life'] as ElementId[]).map((id) => `${SPELL_NAMES[id][settings.language]} ${prologueTraining.has(id) ? '✓' : '○'}`).join(' · ')}`;
    else if (currentStep === 'shop') progress = `${storyString('balance')} ${story.coins} / 20`;
    else if (currentStep === 'gate') progress = chapterRepairText();
    storyUI.showObjective({
      kicker: `${STORY_COPY[settings.language].prologue} · ${index + 1}/${PROLOGUE_STEPS.length}`,
      title: localize(def.title, settings.language), goal: localize(def.description, settings.language), progress,
      trainingHtml: currentStep === 'training' ? poseStripHTML() : '', canSkip: true,
    });
    return;
  }
  const objective = story.currentObjective;
  const chapter = story.chapter;
  storyUI.showObjective({
    kicker: `${STORY_COPY[settings.language].chapters[chapter - 1]} · ${chapterRepairText()}`,
    title: localize(objective.text, settings.language),
    goal: objective.kind === 'event' ? storyString('event') : objective.kind === 'epilogue' ? EPILOGUE_EVENT.lines[settings.language][0] : storyString('free'),
    progress: objective.event?.requiredSpell ? `${SPELL_NAMES[objective.event.requiredSpell][settings.language]} · X ${objective.event.position.x} Z ${objective.event.position.z}` : chapterRepairText(),
    canSkip: false,
  });
}

function preparePrologueEnemy() {
  const enemy = combat.aliveEnemies()[0];
  if (!enemy) return;
  const player = scene.getPlayerPosition();
  enemy.x = player.x; enemy.z = player.z - 9; enemy.state = 'chase'; enemy.reaction = null;
  prologueEnemyId = enemy.id;
}

function ensurePrologueCoin() {
  if (incidents.drops.some((drop) => drop.amount >= 20) || story.coins >= 20) return;
  const player = scene.getPlayerPosition();
  incidents.addDrop('prologue-coin', player.x + 2, player.z, 20, performance.now());
}

function handleChapterProgress(previous: number) {
  const now = performance.now();
  scene.setStoryRestoration(story.quest.repair);
  renderStoryObjective();
  if (story.chapter >= 3 && previous < 3) {
    // 第三章开幕：三区同时出现可见蚀变，沿用既有消防 / 巡守 / 医护调度。
    hazards.spawn('fire', 66, -66, now, { ttl: 60_000 });
    hazards.spawn('ice', -66, -66, now, { ttl: 60_000 });
    hazards.spawn('rubble', 0, -36, now, { ttl: 60_000 });
    scene.setHazards(hazards.hazards);
  }
  if (story.chapter === 4) {
    daylight.setHourSmooth(17.6);
    rebuildActivities();
    for (const npc of combat.npcs) if (npc.kind === 'citizen' && npc.state === 'down') npc.downUntil = 0;
    for (const npc of storyNpcs) { npc.state = 'wander'; npc.reaction = null; }
    if (!epilogueShown) {
      epilogueShown = true;
      showStoryDialogue(story.epilogueDialogue(settings.language), localize(EPILOGUE_EVENT.title, settings.language));
    }
    return;
  }
  if (story.chapter === previous) return;
  const nextEvent = story.availableEvents[0];
  if (nextEvent) showStoryDialogue(story.dialogue(nextEvent.id, settings.language) ?? [], localize(nextEvent.title, settings.language));
}

function afterPrologueAdvance(previous: PrologueStepId) {
  if (previous === 'training') markTutorialSeen();
  if (previous === 'gate') {
    markTutorialSeen();
    tutorialCompleted = true;
    markTutorialDone(currentSaveData());
    scene.setStoryRestoration(story.quest.repair);
  }
  const next = story.currentPrologueStep;
  if (next) {
    showPrologueDialogue(next);
    if (next === 'purify') preparePrologueEnemy();
    if (next === 'coin') ensurePrologueCoin();
    if (next === 'shop' && story.coins < 20) story.addCoins(20 - story.coins);
  } else {
    prologueEnemyId = null;
    const first = story.availableEvents[0];
    if (first && previous !== 'gate') showStoryDialogue(story.dialogue(first.id, settings.language) ?? [], localize(first.title, settings.language));
  }
  renderStoryObjective();
}

function completePrologue(step: PrologueStepId) {
  if (story.currentPrologueStep !== step) return false;
  const result = story.completePrologueStep(step);
  if (result.ok) afterPrologueAdvance(step);
  return result.ok;
}

function skipCurrentPrologue() {
  const step = story.currentPrologueStep;
  if (!step || !started) return;
  const result = story.skipPrologueStep(step);
  if (result.ok) afterPrologueAdvance(step);
}

function storyShopView(shopId: ShopId): ShopView {
  const def = SHOPS.find((shop) => shop.id === shopId)!;
  const targetLabels = Object.fromEntries(ELEMENTS.map((spell) => [spell.id, SPELL_NAMES[spell.id][settings.language]]));
  return {
    title: localize(def.name, settings.language), district: storyDistrictName(shopId),
    balance: `${storyString('balance')} ${story.coins} · Anima ${story.anima}`,
    targetLabel: storyString('target'), repairLabel: storyString('repair'), inventoryTitle: storyString('inventory'),
    districtLabels: { east: storyDistrictName('east'), north: storyDistrictName('north'), central: storyDistrictName('central') },
    showRepairTargets: shopId === 'central', targetLabels,
    items: SHOP_ITEMS.filter((item) => item.shop === shopId).map((item) => {
      const quote = story.quotePrice(item.id)!;
      return {
        id: item.id, name: localize(item.name, settings.language), description: localize(item.description, settings.language),
        price: quote.price, actionLabel: storyString('buy'), disabled: story.coins < quote.price || !story.isDistrictUnlocked(shopId),
      };
    }),
    inventory: SHOP_ITEMS.filter((item) => story.itemCount(item.id) > 0).map((item) => ({
      id: item.id, name: localize(item.name, settings.language), count: story.itemCount(item.id),
      useLabel: item.kind === 'repair-voucher' || item.kind === 'chapter-unlock' ? storyString('use') : item.id === 'focus-charm' ? storyString('activate') : undefined,
    })),
  };
}

function renderStoryShop() { if (currentShop && storyUI?.shopOpen) storyUI.openShop(storyShopView(currentShop)); }

function openStoryShop(shopId: ShopId) {
  if (!story.isDistrictUnlocked(shopId)) { showStoryDialogue([storyString('locked')]); return; }
  currentShop = shopId;
  storyUI.openShop(storyShopView(shopId));
  if (!IS_TOUCH && scene.controls.isLocked) scene.controls.unlock();
  touchControls?.setEnabled(false);
}

function closeStoryShop() {
  currentShop = null;
  storyUI.closeShop();
  if (started && !BOT) { if (IS_TOUCH) touchControls?.setEnabled(true); else tryLock(); }
}

function activateStoryFocus(target: ElementId): boolean {
  const result = story.activateFocusCharm(target, Date.now());
  if (result.ok) showStoryDialogue([storyString('focus')]);
  return result.ok;
}

function buyStoryItem(itemId: string, target: ElementId) {
  const id = itemId as ShopItemId;
  const result = story.buyItem(id);
  if (!result.ok) { showStoryDialogue([result.code === 'insufficient-funds' ? storyString('noFunds') : storyString('locked')]); return; }
  sound.feedback('coin');
  showStoryDialogue([`${localize(SHOP_ITEMS.find((item) => item.id === id)!.name, settings.language)} · ${storyString('purchased')}`]);
  if (id === 'focus-charm' && story.currentPrologueStep === 'shop' && activateStoryFocus(target)) completePrologue('shop');
  renderStoryShop(); renderStoryObjective();
}

function useStoryItem(itemId: string) {
  const id = itemId as ShopItemId;
  let ok = false;
  if (id === 'focus-charm') ok = activateStoryFocus(storyUI.focusElement);
  else if (id === 'chapter-unlock') {
    const previous = story.chapter;
    ok = story.useChapterUnlock().ok;
    if (ok) handleChapterProgress(previous);
  } else {
    const previous = story.chapter;
    const result = story.useRepairVoucher(id, storyUI.repairDistrict);
    ok = result.ok;
    if (ok) handleChapterProgress(previous);
  }
  if (ok) { sound.bell(); showStoryDialogue([storyString('used')]); }
  renderStoryShop(); renderStoryObjective();
}

function nearestStoryShop(): ShopId | null {
  const player = scene.getPlayerPosition();
  let best: ShopId | null = null, bestDistance = 5;
  for (const id of ['east', 'north', 'central'] as ShopId[]) {
    if (!story.isDistrictUnlocked(id)) continue;
    const spot = SHOP_SPOTS[id];
    const distance = Math.hypot(player.x - spot.x, player.z - spot.z);
    if (distance < bestDistance) { best = id; bestDistance = distance; }
  }
  return best;
}

function interactWithStory() {
  if (!started || storyUI.shopOpen) return;
  const step = story.currentPrologueStep;
  const player = scene.getPlayerPosition();
  const tiara = storyNpcs.find((npc) => npc.storyId === 'tiara')!;
  if (step === 'tiara' && Math.hypot(player.x - tiara.x, player.z - tiara.z) <= 4) { completePrologue('tiara'); return; }
  if (step === 'gate' && Math.hypot(player.x - STORY_GATE.x, player.z - STORY_GATE.z) <= 7) { completePrologue('gate'); return; }
  if (story.chapter === 4 && Math.hypot(player.x - tiara.x, player.z - tiara.z) <= 5) {
    epilogueShown = true;
    showStoryDialogue(story.epilogueDialogue(settings.language), localize(EPILOGUE_EVENT.title, settings.language));
    return;
  }
  const shop = nearestStoryShop();
  if (shop) openStoryShop(shop);
}

function prepareStoryRun() {
  scene.setStoryRestoration(story.quest.repair);
  const step = story.currentPrologueStep;
  if (step && !BOT) showPrologueDialogue(step);
  if (step === 'purify') preparePrologueEnemy();
  if (step === 'coin') ensurePrologueCoin();
  if (step === 'shop' && story.coins < 20) story.addCoins(20 - story.coins);
  renderStoryObjective();
}

function eventRequirementMet(event: (typeof CHAPTER_EVENTS)[number], reaction: string | null): boolean {
  if (event.id === 'east-rampant-trees') return reaction === 'icebloom';
  if (event.id === 'central-three-resonance') return reaction === 'celestial';
  return true;
}

function completeNearbyStoryEvents(id: ElementId, x: number, z: number, reaction: string | null): boolean {
  let completed = false;
  for (const event of [...story.availableEvents]) {
    if (event.requiredSpell !== id || Math.hypot(event.position.x - x, event.position.z - z) > WORLD.CAST_RADIUS) continue;
    if (!eventRequirementMet(event, reaction)) {
      showStoryDialogue([storyString(event.id === 'east-rampant-trees' ? 'needIcebloom' : 'needCelestial')], localize(event.title, settings.language));
      continue;
    }
    const previous = story.chapter;
    const result = story.completeChapterEvent(event.id, id);
    if (!result.ok) continue;
    completed = true;
    announcedEvents.add(event.id);
    sound.feedback('purify');
    handleChapterProgress(previous);
    if (story.chapter === previous) showStoryDialogue([`${localize(event.title, settings.language)} · ${storyString('restored')}`], localize(event.title, settings.language));
  }
  return completed;
}

/** 剧情 NPC 的落点是否压到楼体（0.6m 缓冲）。 */
function npcBlocked(x: number, z: number): boolean {
  for (const b of world.city.buildings) {
    if (b.crown) continue;
    if (Math.abs(x - b.x) < b.w / 2 + 0.6 && Math.abs(z - b.z) < b.d / 2 + 0.6) return true;
  }
  return false;
}

function moveStoryNpc(npc: NPC, target: { x: number; z: number }, dt: number, speed = 12, stopDistance = 0) {
  const dx = target.x - npc.x, dz = target.z - npc.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= Math.max(0.05, stopDistance)) return;
  const step = Math.min(distance - stopDistance, speed * dt);
  if (step <= 0) return;
  npc.dir = Math.atan2(dx, dz);
  const nx = npc.x + dx / distance * step, nz = npc.z + dz / distance * step;
  // 先走整步，被楼挡住就单轴滑行：剧情 NPC 也不会穿墙。
  if (!npcBlocked(nx, nz)) { npc.x = nx; npc.z = nz; return; }
  if (!npcBlocked(nx, npc.z)) { npc.x = nx; return; }
  if (!npcBlocked(npc.x, nz)) { npc.z = nz; }
}

function updateStoryNpcs(dt: number) {
  const player = scene.getPlayerPosition();
  const step = story.currentPrologueStep;
  const tiara = storyNpcs.find((npc) => npc.storyId === 'tiara')!;
  const tiaraHome = story.chapter === 1 ? { x: 40, z: -40 }
    : story.chapter === 2 ? { x: -40, z: -40 }
    : story.chapter === 3 ? { x: 6, z: -24 } : { x: 6, z: 30 };
  const tiaraGap = Math.hypot(player.x - tiara.x, player.z - tiara.z);
  if (step === 'arrival' || step === 'tiara') moveStoryNpc(tiara, CHARACTERS[0].position, dt);
  else if (story.chapter === 2 && player.x < -30 && player.z < -30) moveStoryNpc(tiara, NORTH_ALLEY, dt, 10);
  // 序章带路时也只保持一个「跟随半径」：走远才跟上来，靠近就停下，
  // 不会像贴身追踪一样一直压在玩家身后；序章结束后回自己的位置，超过 26m 才追。
  const FOLLOW_START = 8.5, FOLLOW_STOP = 5.0;
  if (step === 'arrival' || step === 'tiara') moveStoryNpc(tiara, CHARACTERS[0].position, dt);
  else if (story.chapter === 2 && player.x < -30 && player.z < -30) moveStoryNpc(tiara, NORTH_ALLEY, dt, 10);
  else if (step !== null) {
    if (tiaraGap > FOLLOW_START) moveStoryNpc(tiara, player, dt, 7, FOLLOW_STOP);
  }
  else if (tiaraGap > 26) moveStoryNpc(tiara, player, dt, 10, 12);
  else moveStoryNpc(tiara, tiaraHome, dt, 6);

  const chapter = story.chapter;
  const targets: Record<string, { x: number; z: number }> = chapter === 1 ? {
    qilian: { x: 64, z: -56 }, liesel: { x: 90, z: -72 }, finn: { x: 72, z: -102 }, dommie: { x: 26, z: 0 },
  } : chapter === 2 ? {
    qilian: { x: -48, z: -48 }, liesel: { x: -54, z: -54 }, finn: { x: -60, z: -54 }, dommie: { x: -72, z: -102 },
  } : chapter === 3 ? {
    qilian: { x: 12, z: -30 }, liesel: { x: 0, z: -30 }, finn: { x: 6, z: -36 }, dommie: { x: 12, z: -12 },
  } : {
    qilian: { x: 60, z: -72 }, liesel: { x: 0, z: 36 }, finn: { x: 90, z: -78 }, dommie: { x: 0, z: 30 },
  };
  for (const npc of storyNpcs) {
    const target = npc.storyId ? targets[npc.storyId] : undefined;
    if (target) moveStoryNpc(npc, target, dt, 18);
  }
}

function storyMarkers(): { id: string; x: number; z: number; color?: number }[] {
  const step = story.currentPrologueStep;
  if (step) {
    if (step === 'arrival' || step === 'gate') return [{ id: `prologue-${step}`, ...STORY_GATE, color: 0xffd66e }];
    if (step === 'tiara') {
      const tiara = storyNpcs.find((npc) => npc.storyId === 'tiara')!;
      return [{ id: 'prologue-tiara', x: tiara.x, z: tiara.z, color: 0x8fd8ff }];
    }
    if (step === 'purify') {
      const enemy = combat.npcs.find((npc) => npc.id === prologueEnemyId) ?? combat.aliveEnemies()[0];
      return enemy ? [{ id: 'prologue-purify', x: enemy.x, z: enemy.z, color: 0xb9a2ff }] : [];
    }
    if (step === 'coin') return incidents.drops.map((drop) => ({ id: drop.id, x: drop.x, z: drop.z, color: 0xffd66e }));
    if (step === 'shop') return [{ id: 'prologue-shop', ...SHOP_SPOTS.east, color: 0xffd66e }];
    return [];
  }
  const markers = story.availableEvents.map((event) => ({ id: event.id, x: event.position.x, z: event.position.z, color: 0xffd66e }));
  if (story.chapter === 4) {
    const tiara = storyNpcs.find((npc) => npc.storyId === 'tiara')!;
    markers.push({ id: EPILOGUE_EVENT.id, x: tiara.x, z: tiara.z, color: 0x8fd8ff });
  }
  return markers.concat(incidents.activeRoadblocks(performance.now()).map((roadblock) => ({ ...roadblock, color: 0xff6a2a })));
}

function handleStoryPoliceArrival(x: number, z: number, now: number) {
  const incident = incidents.policeArrived(x, z, now);
  if (!incident) return;
  const fine = story.patrolFine(15);
  showStoryDialogue([storyString('fine').replace('{amount}', String(fine.charged))], localize(CHARACTERS.find((c) => c.id === 'liesel')!.name, settings.language));
}

function updateStoryRuntime(dt: number, now: number) {
  updateStoryNpcs(dt);
  const player = scene.getPlayerPosition();
  const step = story.currentPrologueStep;
  if (step === 'arrival') {
    const near = Math.hypot(player.x - STORY_GATE.x, player.z - STORY_GATE.z) <= 6;
    if (!near) prologueArrivalSince = null;
    else {
      if (prologueArrivalSince === null) prologueArrivalSince = now;
      if (now - prologueArrivalSince >= 1200) { prologueArrivalSince = null; completePrologue('arrival'); }
    }
  }

  for (const event of story.availableEvents) {
    if (!announcedEvents.has(event.id) && Math.hypot(player.x - event.position.x, player.z - event.position.z) <= 20) {
      announcedEvents.add(event.id);
      showStoryDialogue(story.dialogue(event.id, settings.language) ?? [], localize(event.title, settings.language));
    }
  }

  const collected = incidents.collectDrops(player.x, player.z, now);
  if (collected.length) {
    for (const drop of collected) story.addCoins(drop.amount);
    sound.feedback('coin');
    const coinEl = document.getElementById('coin-count');
    coinEl?.animate?.([{ transform: 'scale(1)', color: '#fff' }, { transform: 'scale(1.3)', color: '#ffd66e' }, { transform: 'scale(1)', color: '#fff' }], { duration: 360 });
    if (story.currentPrologueStep === 'coin') completePrologue('coin');
  }

  for (const due of incidents.dueDispatches(now)) {
    if (emergency.dispatch(due.kind, due.incident.x, due.incident.z, now)) incidents.markDispatched(due.incident, due.kind);
  }
  incidents.incidents = incidents.incidents.filter((incident) => now < incident.dispatchAt + 180_000 || incident.roadblockUntil > now);

  const modifiers = story.getCitizenModifiers();
  if (modifiers.avoidPlayer) {
    for (const npc of combat.npcs) {
      if (npc.kind !== 'citizen' || npc.state === 'down' || npc.state === 'reacting') continue;
      const dx = npc.x - player.x, dz = npc.z - player.z, distance = Math.hypot(dx, dz);
      if (distance <= 0.01 || distance > modifiers.avoidanceDistance) continue;
      const shift = Math.min(distance, dt * 4 * modifiers.speedMultiplier);
      npc.x += dx / distance * shift; npc.z += dz / distance * shift; npc.state = 'flee';
    }
  }

  scene.syncStoryDrops(incidents.drops, now);
  scene.syncStoryMarkers(storyMarkers(), now);
  if (BOT) { storyUI.setPrompt(null); return; }
  const tiara = storyNpcs.find((npc) => npc.storyId === 'tiara')!;
  let prompt: string | null = null;
  if (step === 'tiara' && Math.hypot(player.x - tiara.x, player.z - tiara.z) <= 4) prompt = storyString('tiara');
  else if (step === 'gate' && Math.hypot(player.x - STORY_GATE.x, player.z - STORY_GATE.z) <= 7) prompt = storyString('gate');
  else if (story.chapter === 4 && Math.hypot(player.x - tiara.x, player.z - tiara.z) <= 5) prompt = storyString('interact');
  else if (nearestStoryShop()) prompt = storyString('shop');
  storyUI.setPrompt(prompt);
}

function handleCombatEvents(events: CombatEvent[]) {
  for (const ev of events) {
    if (ev.type === 'reaction' && ev.reaction) scene.playNpcReaction(ev.reaction, ev.x, ev.z);
    else if (ev.type === 'defeat') {
      // 净化只立即结算 Anima；星币先转为地面印纹，拾取时才入账。
      scene.saluteAround(ev.x, ev.z);
      const now = performance.now();
      const firstPurify = story.currentPrologueStep === 'purify';
      const reward = story.purify(firstPurify ? 4 : Math.max(1, Math.min(4, combat.wave)), now < resonanceUntil);
      story.addCoins(-reward.coinsDelta);
      incidents.addDrop(`purify-${ev.npcId}-${Math.round(now)}`, ev.x, ev.z, reward.coinsDelta, now);
      sound.feedback('purify');
      if (firstPurify) completePrologue('purify');
      if (seqEl) seqEl.textContent = t(settings.language, 'world.salute');
    } else if (ev.type === 'attack') {
      sound.enemyAttack(); scene.enemyPulse(ev.x, ev.z);
      attackFlash.classList.add('on'); window.setTimeout(() => attackFlash.classList.remove('on'), 90);
      // 怪物攻击同时破坏环境：喷火 / 结冰 / 崩岩
      const npc = combat.npcs.find((n) => n.id === ev.npcId);
      const element = npc && npc.seed % 3 === 0 ? 'rockridge' : npc && npc.seed % 2 === 0 ? 'fire' : 'frost';
      hazards.monsterAttack(element, ev.x, ev.z, performance.now());
      scene.setHazards(hazards.hazards);
    } else if (ev.type === 'wave') {
      sound.bell(); seqEl.textContent = `第 ${ev.wave} 波敌人抵达`;
    }
  }
}
function updateCombatHud() {
  const alive = combat.npcs.filter((n) => n.kind === 'enemy' && n.state !== 'down').length;
  document.getElementById('wave-label')!.textContent = `${t(settings.language, 'hud.wave').replace('{n}', String(combat.wave))}`;
  document.getElementById('enemy-count')!.textContent = `敌人 ${alive}`;
  document.getElementById('defeat-count')!.textContent = `净化 ${combat.defeats}`;
  const label = document.getElementById('disaster-label');
  if (label) {
    if (disaster) {
      label.style.display = '';
      label.textContent = `灾难 ${Math.max(0, Math.ceil((disaster.until - performance.now()) / 1000))}s`;
    } else label.style.display = 'none';
  }
}

// ---- 存档 / 教学关卡 / 暂停 ----
let tutorialCompleted = hasPlayableSave();
const TUTORIAL_START = { x: 0, z: 0 };
const seenPoses = new Set<string>();

function currentSaveData(): SaveData {
  const yaw = IS_TOUCH ? camYaw : scene.camera.rotation.y;
  const pitch = IS_TOUCH ? camPitch : scene.camera.rotation.x;
  const where = scene.getPlayerPosition();
  return createSave({
    tutorialDone: tutorialCompleted,
    player: { x: where.x, z: where.z, yaw, pitch },
    world: daylight.serialize(),
    combat: { wave: combat.wave, defeats: combat.defeats, citizenHits: combat.citizenHits },
    codex: [...unlockedCodex()],
  });
}

/** 新开一局：清空元素、灾害与战斗，回到城市中心、黄昏。 */
function resetRun(resetStory = true) {
  runMode = false;
  run = null;
  runModalRelease = false;
  document.body.classList.remove('roguelike');
  combat = createCombat();
  if (resetStory) story.reset();
  incidents = new CityIncidents();
  prologueArrivalSince = null; prologueEnemyId = null;
  resonanceUntil = 0; resonanceTaught = false; epilogueShown = story.chapter === 4;
  prologueTraining.clear(); announcedEvents.clear();
  for (let i = 0; i < storyNpcs.length; i++) Object.assign(storyNpcs[i], {
    x: CHARACTERS[i].position.x, z: CHARACTERS[i].position.z, dir: 0, state: 'wander', reaction: null, stateUntil: 0, downUntil: 0,
  });
  hazards.hazards = [];
  scene.setHazards(hazards.hazards);
  disaster = null;
  disasterReadyAt = 0;
  const disasterLabel = document.getElementById('disaster-label');
  if (disasterLabel) disasterLabel.style.display = 'none';
  scene.setThirdPerson(false);
  const preset = settings.timeOfDay !== 'auto' ? TIME_PRESETS[settings.timeOfDay] : 17.6;
  daylight.setHour(preset);
  daylight.setWeather(settings.weather !== 'auto' ? settings.weather as WeatherKind : 'clear');
  daylight.setAutoWeather(settings.weather === 'auto');
  rebuildActivities();
  sessionStats.casts = 0; sessionStats.cleared = 0; sessionStats.maxChain = 0;
  seenPoses.clear();
  const start = resetStory && story.currentPrologueStep === 'arrival' ? { x: 0, z: 42 } : TUTORIAL_START;
  scene.camera.position.set(start.x, WORLD.PLAYER_HEIGHT, start.z);
  camYaw = 0; camPitch = 0;
  scene.camera.rotation.set(0, 0, 0, 'YXZ');
  lastLogicAt = performance.now();
  scene.setStoryRestoration(story.quest.repair);
  renderStoryObjective();
}

// ---- 结印远征：独立的五场 Roguelike，城市仅作为关卡舞台 ----
function runModalOpen(): boolean {
  return !!runMode && !!run && run.phase !== 'battle';
}

function releaseRunPointer(open: boolean) {
  runModalRelease = open;
  uiRelease = open;
  document.body.classList.toggle('cursor-mode', open || altCursor || handbookOpen());
  if (open) {
    if (scene.controls.isLocked) scene.controls.unlock();
    ['KeyW', 'KeyA', 'KeyS', 'KeyD'].forEach((key) => scene.setKey(key, false));
    touchControls?.setEnabled(false);
  } else {
    if (!IS_TOUCH && !BOT) tryLock();
    else touchControls?.setEnabled(true);
  }
}

function enterRunStage() {
  if (!run) return;
  const spawn = run.playerSpawn;
  scene.camera.position.set(spawn.x, WORLD.PLAYER_HEIGHT, spawn.z);
  camYaw = 0; camPitch = 0;
  scene.camera.rotation.set(0, 0, 0, 'YXZ');
  daylight.setHour(run.stage.hour);
  sound.setRunMood(run.stageIndex === RUN_STAGES.length - 1 ? 'boss' : 'battle');
  runUI?.notice(run.stageIndex === RUN_STAGES.length - 1 ? '终印开启 · 蚀城之主' : `${run.stage.name} · 战斗开始`, run.stageIndex >= 3, 1900);
}

function startExpedition(seed = Date.now() & 0x7fffffff) {
  resetRun(false);
  runMode = true;
  document.body.classList.add('roguelike');
  if (IS_TOUCH) toggleMoves(false);
  run = new RoguelikeRun(seed);
  combat.autoWaves = false;
  combat.npcs = combat.npcs.filter((npc) => npc.kind === 'citizen');
  enterRunStage();
  runUI?.render(run, scene.getPlayerPosition());
  seqEl.textContent = '打出手牌施法 · 对应结印可完美强化';
}

function runFailure(reason: string) {
  const messages: Record<string, string> = {
    'not-in-hand': '对应元素牌不在手中 · 本次结印不消耗灵息',
    energy: '灵息不足 · 等待回复或打出 0 费牌',
    phase: '现在无法出牌', missing: '没有这张手牌',
  };
  runUI?.notice(messages[reason] ?? '无法出牌');
  sound.invalid();
}

function handleRunEvents(events: RunEvent[]) {
  const skillElements: Record<string, ElementId> = { echo: 'frost', chain: 'thunder', 'wind-eye': 'whirl', wall: 'rockridge', focus: 'skyward', charge: 'shockwave', bloom: 'life' };
  for (const ev of events) {
    if (ev.type === 'card' && ev.card) {
      const def = CARDS[ev.card];
      const element = (ev.element && ev.element !== 'bloom' ? ev.element : undefined) ?? skillElements[ev.card] ?? 'life';
      const x = ev.x ?? scene.camera.position.x, z = ev.z ?? scene.camera.position.z;
      sound.bell(); sound.element(element);
      scene.playElementFX(element, x, z, false);
      for (const target of ev.targets ?? []) scene.runImpactFX(target.x, target.z, parseInt(def.color.slice(1), 16));
      if (ev.perfect) {
        sound.perfectCast(element); scene.perfectCastFX(x, z);
        runUI?.notice(`完美结印 · ${def.name} ×${ev.charge ?? 1.5}`, true, 1750);
        seqEl.textContent = `完美结印 · ${def.name} 强化 ${Math.round((ev.charge ?? 1.5) * 100)}%`;
      } else {
        runUI?.notice(def.name, false, 650);
        seqEl.textContent = `${def.name} 已打出`;
      }
    } else if (ev.type === 'hit' && ev.reaction) {
      scene.playNpcReaction(ev.reaction, ev.x ?? 0, ev.z ?? 0);
    } else if (ev.type === 'basic') {
      scene.runImpactFX(ev.x ?? 0, ev.z ?? 0, 0x7fd4ff);
    } else if (ev.type === 'defeat') {
      sound.runCue('enemy-down');
      if (ev.x !== undefined && ev.z !== undefined) scene.saluteAround(ev.x, ev.z);
    } else if (ev.type === 'player-hit') {
      sound.enemyAttack(); sound.runCue('player-hit'); scene.enemyPulse(ev.x ?? 0, ev.z ?? 0);
      attackFlash.classList.add('on'); window.setTimeout(() => attackFlash.classList.remove('on'), 100);
    } else if (ev.type === 'reward') {
      sound.runCue('reward'); sound.setRunMood('explore');
      releaseRunPointer(true);
    } else if (ev.type === 'won' || ev.type === 'lost') {
      sound.runCue(ev.type === 'won' ? 'victory' : 'defeat'); sound.setRunMood('explore');
      releaseRunPointer(true);
    }
  }
}

function playRunCard(index: number, perfect = false) {
  if (!runMode || !run || !started) return false;
  const player = scene.getPlayerPosition();
  const target = run.nearestEnemy(player.x, player.z, 46);
  const aim = scene.isAimValid() ? scene.getAim() : target ? { x: target.x, z: target.z } : player;
  const result = run.playCard(index, perfect, aim, player, performance.now());
  if (!result.ok) { runFailure(result.reason); return false; }
  handleRunEvents(result.events);
  runUI?.render(run, player);
  return true;
}

function playRunElement(id: ElementId, perfect: boolean): boolean {
  if (!runMode || !run || !started) return false;
  const elemental: ElementCardId[] = ['frost', 'fire', 'life', 'thunder', 'whirl', 'rockridge'];
  if (!elemental.includes(id as ElementCardId)) { runUI?.notice('扩展术式未编入本次远征'); return false; }
  const player = scene.getPlayerPosition();
  const target = run.nearestEnemy(player.x, player.z, 46);
  const aim = scene.isAimValid() ? scene.getAim() : target ? { x: target.x, z: target.z } : player;
  const result = perfect
    ? run.playElement(id, aim, player, performance.now())
    : (() => {
      const index = run!.deck.hand.findIndex((card) => CARDS[card].element === id);
      return index < 0 ? { ok: false as const, reason: 'not-in-hand' as const } : run!.playCard(index, false, aim, player, performance.now());
    })();
  if (!result.ok) { runFailure(result.reason); return false; }
  handleRunEvents(result.events);
  runUI?.render(run, player);
  return true;
}

function chooseRunReward(index: number): boolean {
  if (!run?.chooseReward(index)) return false;
  sound.feedback('coin');
  enterRunStage();
  releaseRunPointer(false);
  return true;
}

function applySaveData(data: SaveData) {
  resetRun(false);
  daylight.setHour(data.world.hour);
  daylight.setWeather(data.world.weather as WeatherKind);
  scene.camera.position.set(data.player.x, WORLD.PLAYER_HEIGHT, data.player.z);
  camYaw = data.player.yaw; camPitch = data.player.pitch;
  scene.camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
  combat.wave = Math.max(1, data.combat.wave);
  combat.defeats = Math.max(0, data.combat.defeats);
  combat.citizenHits = Math.max(0, data.combat.citizenHits);
  if (data.codex.length) { try { localStorage.setItem(CODEX_KEY, JSON.stringify(data.codex)); } catch { /* ignore */ } }
  seqEl.textContent = '已载入存档';
}

function refreshMenuSaveState() {
  const save = readSave();
  const btn = document.getElementById('continue-btn') as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = !save;
    btn.title = save ? '' : t(settings.language, 'menu.saveLocked');
  }
  if (saveHintEl) {
    saveHintEl.textContent = save
      ? `${formatClock(save.world.hour)} · ${t(settings.language, `weather.${save.world.weather}`)} · 第 ${save.combat.wave} 波`
      : t(settings.language, 'menu.saveLocked');
  }
}

function saveProgress(): boolean {
  if (!scene) return false;
  const ok = writeSave(currentSaveData());
  if (ok) { seqEl.textContent = t(settings.language, 'pause.saved'); sound.bell(); }
  else showStatus(t(settings.language, 'menu.saveLocked'));
  return ok;
}

function startTutorialLevel() {
  resetRun(false);
  tutorialLevel = new TutorialLevel(true);
  renderTutorialObjective();
  seqEl.textContent = t(settings.language, 'tutorial.title');
}

function finishTutorialLevel() {
  tutorialCompleted = true;
  markTutorialDone(currentSaveData());
  tutorialLevel = null;
  if (tutorialObjective) tutorialObjective.style.display = 'none';
  refreshMenuSaveState();
  seqEl.textContent = t(settings.language, 'tutorial.done');
  sound.bell();
}

function renderTutorialObjective() {
  if (!tutorialObjective) return;
  const step = tutorialLevel?.current;
  if (!step) { tutorialObjective.style.display = 'none'; return; }
  const p = tutorialLevel!.progress;
  tutorialObjective.style.display = 'grid';
  tutorialObjective.innerHTML = `<div class="to-head">${t(settings.language, 'player.name')} · ${p.index + 1}/${p.total}</div>`
    + `<div class="to-body">${t(settings.language, step.hintKey)}</div>`
    + `<button class="to-skip" type="button">${t(settings.language, 'tutorial.skip')}</button>`;
  const skip = tutorialObjective.querySelector('.to-skip') as HTMLButtonElement | null;
  if (skip) skip.onclick = () => { tutorialLevel = null; tutorialObjective.style.display = 'none'; };
}

function updateTutorialLevel(now: number) {
  if (!tutorialLevel?.active) return;
  const dx = scene.camera.position.x - TUTORIAL_START.x;
  const dz = scene.camera.position.z - TUTORIAL_START.z;
  const result = tutorialLevel.update({
    moved: Math.hypot(dx, dz),
    casts: sessionStats.casts,
    poses: [...seenPoses],
    defeats: combat.defeats,
    hasCamera: document.body.classList.contains('camera-on'),
  }, now);
  if (result.stepChanged) renderTutorialObjective();
  if (result.finished) finishTutorialLevel();
}

function openPause() {
  if (!started || BOT || !pausePanel || storyUI?.shopOpen) return;
  pausePanel.classList.add('open');
  if (!IS_TOUCH && scene.controls.isLocked) scene.controls.unlock();
  touchControls?.setEnabled(false);
}
function closePause() {
  if (!pausePanel) return;
  pausePanel.classList.remove('open');
  if (started && !BOT) { if (IS_TOUCH) touchControls?.setEnabled(true); else tryLock(); }
}
function pauseOpen(): boolean { return !!pausePanel && pausePanel.classList.contains('open'); }

// ---- 第三人称：按键切换，相机退到角色身后 ----
function toggleThirdPerson() {
  if (!scene || BOT) return;
  const on = scene.toggleThirdPerson();
  document.body.classList.toggle('third-person', on);
  if (seqEl) seqEl.textContent = t(settings.language, on ? 'third.on' : 'third.off');
}

// ---- 小地图 / 全城地图 ----
let minimapCanvas: HTMLCanvasElement | null = null;
let mapCanvas: HTMLCanvasElement | null = null;
let mapPanel: HTMLElement | null = null;
let mapLocationEl: HTMLElement | null = null;
let mapDistrictsEl: HTMLElement | null = null;
let districtEl: HTMLElement | null = null;
let minimapCapEl: HTMLElement | null = null;
let lastMapAt = 0;

function mapViewNow(): { x: number; z: number; yaw: number } {
  const p = scene.getPlayerPosition();
  return { x: p.x, z: p.z, yaw: IS_TOUCH ? camYaw : scene.camera.rotation.y };
}

function mapMarksNow(): MapMarks {
  return {
    enemies: runMode && run
      ? run.aliveEnemies().map((n) => ({ x: n.x, z: n.z }))
      : combat.npcs.filter((n) => n.kind === 'enemy' && n.state !== 'down').map((n) => ({ x: n.x, z: n.z })),
    citizens: combat.npcs.filter((n) => n.kind === 'citizen' && n.state !== 'down').map((n) => ({ x: n.x, z: n.z })),
    responders: emergency.responders.map((r) => ({ x: r.x, z: r.z })),
    activities: activities ? activities.actors.map((a) => ({ x: a.x, z: a.z, kind: a.kind })) : [],
  };
}

/** 分区名（当前语言）：小地图用短名，总地图用全名。 */
function districtName(id: string): string { return t(settings.language, districtDef(id as DistrictId).nameKey); }
function districtShort(id: string): string { return t(settings.language, `district.short.${id}`); }
/** 玩家当前所在分区。 */
function districtHere(): string {
  const p = scene.getPlayerPosition();
  return districtAt(p.x, p.z);
}

function drawMinimap(now: number) {
  if (!minimap || !minimapCanvas || now - lastMapAt < 110) return;
  lastMapAt = now;
  // 小地图不放分区文字（192px 下会糊成一片），分区名放在下方 caption 与全城地图里。
  minimap.render(minimapCanvas, { view: mapViewNow(), zoom: 3.4, marks: mapMarksNow(), round: true, labels: false });
  if (mapPanel?.classList.contains('open') && mapCanvas) {
    minimap.render(mapCanvas, { view: mapViewNow(), zoom: 1, marks: mapMarksNow(), round: false, label: districtName });
    syncMapLocation();
  }
}

/** 全城地图标题下的一行：当前分区 + 坐标。 */
function syncMapLocation() {
  if (!mapLocationEl || !scene) return;
  const p = scene.getPlayerPosition();
  mapLocationEl.textContent = `${t(settings.language, 'map.current')}：${districtName(districtHere())} · X ${Math.round(p.x)} Z ${Math.round(p.z)}`;
}

function openMap() {
  if (!mapPanel) return;
  mapPanel.classList.add('open');
  if (mapDistrictsEl) {
    const ids: DistrictId[] = ['cbd', 'office', 'commerce', 'residential', 'oldtown', 'park', 'lake', 'forest', 'industry', 'farm', 'outskirt'];
    mapDistrictsEl.innerHTML = ids
      .map((id) => `<span><i style="background:${districtDef(id).accent}"></i>${districtName(id)}</span>`)
      .join('');
  }
  if (minimap && mapCanvas) {
    minimap.render(mapCanvas, { view: mapViewNow(), zoom: 1, marks: mapMarksNow(), round: false, label: districtName });
    syncMapLocation();
  }
  if (!IS_TOUCH && scene.controls.isLocked) scene.controls.unlock();
  touchControls?.setEnabled(false);
}
function closeMap() {
  if (!mapPanel) return;
  mapPanel.classList.remove('open');
  if (started && !BOT) { if (IS_TOUCH) touchControls?.setEnabled(true); else tryLock(); }
}

let nextMonsterHavoc = 0;
let nextBurnTick = 0;
let nextDispatchAt = 0;
let lastHudSync = 0;

/**
 * 灾难：一段时间的全城混乱。
 * 触发时市民成片倒地、其余市民逃离现场，三个职业共六组全部出警到场，敌人成批涌出；
 * 灾难期间怪物破坏环境的频率也提高，避免出现「敌人追着你打、旁人还在安静散步」。
 */
interface DisasterState {
  x: number;
  z: number;
  until: number;
  nextKnock: number;
  nextSurge: number;
  knocked: number;
}
const DISASTER_MS = 90_000;
let disaster: DisasterState | null = null;
let disasterReadyAt = 0;

function beginDisaster(x: number, z: number, now: number) {
  if (disaster || now < disasterReadyAt) return;
  disaster = { x, z, until: now + DISASTER_MS, nextKnock: now + 900, nextSurge: now + 1600, knocked: 0 };
  combat.panic(now, DISASTER_MS, { x, z });
  // 现场先倒下一大片市民
  const batch = Math.max(3, Math.round(combat.citizenCount * 0.35));
  const down = combat.knockDown(x, z, 62, batch, now, DISASTER_MS);
  for (const npc of down) scene.playNpcReaction('launch', npc.x, npc.z);
  disaster.knocked += down.length;
  // 职业 NPC 全部到场：警 / 消 / 医各两组一起出发
  for (const kind of ['police', 'fire', 'medic'] as const) {
    for (let i = 0; i < 2; i++) emergency.dispatch(kind, x, z, now);
  }
  // 现场起火 + 敌人涌出
  hazards.monsterAttack('fire', x, z, now);
  scene.setHazards(hazards.hazards);
  for (const npc of combat.surge(x, z, 4)) scene.playNpcReaction('shock', npc.x, npc.z);
  scene.enemyPulse(x, z);
  sound.bell();
  sound.enemyAttack();
  const label = document.getElementById('disaster-label');
  if (label) label.style.display = '';
  if (seqEl) seqEl.textContent = '灾难降临：街区失守';
}

function endDisaster(now: number) {
  if (!disaster) return;
  disaster = null;
  disasterReadyAt = now + 45_000;
  const label = document.getElementById('disaster-label');
  if (label) label.style.display = 'none';
  if (seqEl) seqEl.textContent = '灾难结束：街区恢复';
}

/** 灾难期间持续补倒地的市民、补涌出的敌人；灾难结束就收尾。 */
function tickDisaster(now: number) {
  if (!disaster) return;
  if (now >= disaster.until) { endDisaster(now); return; }
  if (now >= disaster.nextKnock) {
    disaster.nextKnock = now + 2800;
    const down = combat.knockDown(disaster.x, disaster.z, 52, 1 + Math.floor(Math.random() * 2), now, 14_000);
    for (const npc of down) scene.playNpcReaction('launch', npc.x, npc.z);
    disaster.knocked += down.length;
  }
  if (now >= disaster.nextSurge) {
    disaster.nextSurge = now + 5600;
    const spawned = combat.surge(disaster.x, disaster.z, 3);
    for (const npc of spawned) scene.playNpcReaction('shock', npc.x, npc.z);
    if (spawned.length) sound.enemyAttack();
  }
}

/** 每帧推进城市生活（车流、出警、灾害、火势蔓延、时间天气）。 */
function updateCitySystems(dt: number, now: number) {
  const weather = daylight.advance(dt * 1000, now);
  if (weather.weatherChanged && seqEl) {
    seqEl.textContent = `天气转为${t(settings.language, `weather.${daylight.weather}`)}`;
  }

  traffic.update(dt, now);
  activities?.update(dt, now);
  hazards.update(now);
  scene.setHazards(hazards.hazards);

  // ---- 灾难：严重过载事件到点，或街上敌人成群时爆发 ----
  if (!disaster) {
    const severe = incidents.incidents.find((item) => item.severe && now >= item.dispatchAt);
    if (severe) beginDisaster(severe.x, severe.z, now);
    else {
      const alive = combat.aliveEnemies();
      if (alive.length >= 8) {
        const cx = alive.reduce((sum, npc) => sum + npc.x, 0) / alive.length;
        const cz = alive.reduce((sum, npc) => sum + npc.z, 0) / alive.length;
        beginDisaster(cx, cz, now);
      }
    }
  }
  tickDisaster(now);

  // 怪物破坏环境：隔一段时间让一只怪物喷火 / 砸冰 / 崩岩；灾难期间破坏更频繁
  if (now >= nextMonsterHavoc) {
    nextMonsterHavoc = now + (disaster ? 1300 : 2400);
    const enemies = combat.aliveEnemies();
    if (enemies.length) {
      const enemy = enemies[Math.floor(Math.random() * enemies.length)];
      const element = enemy.seed % 3 === 0 ? 'rockridge' : enemy.seed % 2 === 0 ? 'fire' : 'frost';
      hazards.monsterAttack(element, enemy.x + (Math.random() - 0.5) * 9, enemy.z + (Math.random() - 0.5) * 9, now);
      scene.playNpcReaction(element === 'fire' ? 'burn' : element === 'rockridge' ? 'petrify' : 'freeze', enemy.x, enemy.z);
      sound.enemyAttack();
    }
  }

  // 火势灼烧附近市民（医护因此有活干）
  if (now >= nextBurnTick) {
    nextBurnTick = now + 900;
    for (const fire of hazards.heatSources()) {
      handleCombatEvents(combat.castAt('fire', fire.x, fire.z, fire.radius * 0.85, now, (npc) => npc.kind === 'citizen'));
    }
  }

  // 出警调度：火场 → 消防，倒地市民 → 医护，怪物成群 → 警察
  if (now >= nextDispatchAt) {
    nextDispatchAt = now + 1100;
    const fires = hazards.list('fire');
    if (fires.length) {
      const target = fires.reduce((best, f) => (Math.hypot(f.x - scene.camera.position.x, f.z - scene.camera.position.z) < Math.hypot(best.x - scene.camera.position.x, best.z - scene.camera.position.z) ? f : best), fires[0]);
      emergency.dispatch('fire', target.x, target.z, now);
    }
    const downed = combat.downedCitizens();
    if (downed.length) emergency.dispatch('medic', downed[0].x, downed[0].z, now);
    const enemies = combat.aliveEnemies();
    if (enemies.length >= 2) emergency.dispatch('police', enemies[0].x, enemies[0].z, now);
  }

  const lifeEvents = emergency.update(dt, now, {
    monsters: combat.aliveEnemies().map((n) => ({ id: n.id, x: n.x, z: n.z })),
    fires: hazards.list('fire').map((f) => ({ id: f.id, x: f.x, z: f.z })),
    downed: combat.downedCitizens().map((n) => ({ id: n.id, x: n.x, z: n.z })),
  });
  for (const ev of lifeEvents) {
    if (ev.type === 'arrive') {
      sound.bell(); scene.playNpcReaction('shock', ev.x, ev.z);
      if (ev.kind === 'police') handleStoryPoliceArrival(ev.x, ev.z, now);
    }
    else if (ev.type === 'policeShot') {
      scene.policeShot(ev.x, ev.z, ev.targetX, ev.targetZ);
      const hit = combat.hitEnemy(ev.targetId, now);
      if (hit) handleCombatEvents([hit]);
    } else if (ev.type === 'extinguish') {
      scene.sprayWater(ev.x, ev.z);
      hazards.extinguishAt(ev.x, ev.z, 5.5);
    } else if (ev.type === 'heal') {
      scene.healSpark(ev.x, ev.z);
      const revived = combat.reviveCitizen(ev.targetId, now);
      if (revived) {
        handleCombatEvents([revived]);
        // 起身后转身对着玩家高举双手欢呼
        scene.cheerNear(ev.x, ev.z, now, 7);
        story.rescueCitizen();
        sound.feedback('thanks');
        showStoryDialogue([storyString('rescued')]);
      }
    }
  }

  scene.syncCityLife(now);
  updateTutorialLevel(now);
}

function updateWorldHud(now: number) {
  if (now - lastHudSync < 220) return;
  lastHudSync = now;
  if (clockEl) clockEl.textContent = formatClock(daylight.hour);
  if (weatherEl) weatherEl.textContent = t(settings.language, `weather.${daylight.weather}`);
  const coinEl = document.getElementById('coin-count');
  const animaEl = document.getElementById('anima-count');
  const chapterEl = document.getElementById('chapter-label');
  if (coinEl) coinEl.textContent = `${storyString('balance')} ${story.coins}`;
  if (animaEl) animaEl.textContent = `Anima ${story.anima}`;
  if (chapterEl) chapterEl.textContent = story.currentPrologueStep
    ? `${STORY_COPY[settings.language].prologue} ${PROLOGUE_STEPS.findIndex((step) => step.id === story.currentPrologueStep) + 1}/7`
    : STORY_COPY[settings.language].chapters[story.chapter - 1];
  if (professionEl) {
    const p = emergency.busyCount('police');
    const f = emergency.busyCount('fire');
    const m = emergency.busyCount('medic');
    professionEl.textContent = `警 ${p} · 消 ${f} · 医 ${m}`;
  }
  // 当前分区：HUD 与左上角小地图同源，随玩家位置切换
  const here = districtHere();
  if (districtEl) districtEl.textContent = districtName(here);
  if (minimapCapEl) minimapCapEl.textContent = districtShort(here);
}

function handleEvent(ev: ReturnType<SequenceEngine['update']>) {
  if (!ev) return;
  if (ev.type === 'complete' && ev.spell) doCast(ev.spell.id);
  else if (ev.type === 'collapse') { sound.collapse(); scene.collapseCircle(); seqEl.textContent = '印阵溃散'; }
  else if (ev.type === 'reset') { scene.setCast(false, 0, 0, null); }
}

/** 双手都在画面时显示彩蛋读数：按上下手顺序标出四指归一化距离、方向与整对判定结果。 */
function updateCeremonyHint(hands: HiddenHand[]) {
  if (!ceremonyChip || !ceremonyState) return;
  if (BOT || IS_TOUCH || hands.length !== 2) { ceremonyChip.style.display = 'none'; return; }
  ceremonyChip.style.display = '';
  const ordered = [...hands].sort((a, b) => a.features.center.y - b.features.center.y);
  const pair = explainTwoHandCeremony(hands);
  const rows = ordered.map((h, index) => {
    const a = analyzeTwoFingers(h.landmarks);
    const role = index === 0 ? '上手' : '下手';
    const arrow = a.direction === 'up' ? '↑' : a.direction === 'down' ? '↓' : '·';
    const nums = `食${a.distances[1].toFixed(2)} 中${a.distances[2].toFixed(2)} 无${a.distances[3].toFixed(2)} 小${a.distances[4].toFixed(2)}`;
    return `${role}${arrow}${a.passed ? '✓' : '✗'} ${nums}`;
  });
  ceremonyState.textContent = `${rows.join('   ')}   ${pair.matched ? '双指彩蛋 ✓' : pair.reasons[0] ?? '再调一下'}`;
}

let castLockUntil = 0;
let invalidUntil = 0;
/** 施法结束后短暂忽略手势输入，避免上一式的收尾手型接到下一式的起手。 */
let poseIgnoreUntil = 0;
function doCast(id: ElementId) {
  if (runMode && run) {
    if (ceremony?.active || !started || settingsOpen || tutorialOpen || storyUI?.shopOpen || runModalOpen()) return;
    playRunElement(id, true);
    const now = performance.now();
    engine.setBusy(true);
    scene.setCast(false, 0, 0, null); scene.setProgress(0);
    castLockUntil = now + 520; poseIgnoreUntil = now + 650;
    return;
  }
  if (ceremony?.active || !started || settingsOpen || tutorialOpen || storyUI?.shopOpen) return;
  const now = performance.now();
  if (now < castLockUntil || scene.isBusy()) return;
  // 距离限制：射线未命中或超出 MAX_CAST_DISTANCE → 不生成法术、不触发演出
  if (!scene.isAimValid()) {
    if (now > invalidUntil) { sound.invalid(); invalidUntil = now + 350; }
    engine.cancel();
    scene.setCast(false, 0, 0, null);
    seqEl.textContent = '目标过远';
    return;
  }
  const spell = ELEMENTS.find((e) => e.id === id)!;
  const jumped = id === 'skyward' ? scene.jump(WORLD.SKYWARD_JUMP_MULT) : false;
  const airborne = scene.isAirborne();
  const castRadius = WORLD.CAST_RADIUS * (airborne ? WORLD.AIR_CAST_RADIUS_MULT : 1);
  sound.bell();
  sound.element(id);
  engine.setBusy(true);
  scene.setCast(false, 0, 0, null);
  scene.setProgress(0);
  const aim = scene.getAim();
  // 破坏：攻击性术式会打塌楼体、击毁车辆；「生」是治愈系，不破坏。
  if (id !== 'life') {
    const smashed = scene.damageBuildings(aim.x, aim.z, castRadius * 0.85);
    const wrecks = traffic.wreckAt(aim.x, aim.z, castRadius * 0.9, now);
    if (smashed) hazards.spawn('rubble', aim.x, aim.z, now, { radius: 3.5 + smashed * 0.8, ttl: 9000 });
    if (wrecks.length) sound.feedback('purify');
    if (smashed || wrecks.length) scene.setHazards(hazards.hazards);
  }
  const priorElements = world.zones.filter((zone) => now - zone.born < zone.ttl
    && zone.element !== id && Math.hypot(zone.x - aim.x, zone.z - aim.z) < WORLD.CAST_RADIUS);
  const hasStoryTarget = story.availableEvents.some((event) => Math.hypot(event.position.x - aim.x, event.position.z - aim.z) <= castRadius);
  const hasCombatTarget = combat.npcs.some((npc) => npc.state !== 'down' && Math.hypot(npc.x - aim.x, npc.z - aim.z) <= castRadius);
  const offTarget = story.freeExploration && !hasStoryTarget && !hasCombatTarget && priorElements.length === 0;
  const nearbyCitizens = combat.npcs.filter((npc) => npc.kind === 'citizen' && npc.state !== 'down'
    && Math.hypot(npc.x - aim.x, npc.z - aim.z) <= castRadius).length;
  const overloadIncident = offTarget ? incidents.considerOverload(id, aim.x, aim.z, now, nearbyCitizens >= 2) : null;
  const { reaction, spreadTargets, cleared, chain } = world.castAt(id, aim.x, aim.z, now, airborne);
  sessionStats.casts++;
  sessionStats.cleared += cleared;
  sessionStats.maxChain = Math.max(sessionStats.maxChain, chain);
  const resonanceWith = reaction ? priorElements[0]?.element : undefined;
  const focus = story.focusCharmBonus(id, Date.now());
  scene.playElementFX(id, aim.x, aim.z, airborne, {
    overload: !!overloadIncident, resonance: resonanceWith, stepWindowMs: focus.stepWindowMs,
  });
  if (overloadIncident) {
    story.overload();
    sound.overload();
    hazards.monsterAttack(overloadIncident.element === 'life' ? 'rockridge' : overloadIncident.element, aim.x, aim.z, now);
    scene.setHazards(hazards.hazards);
    showStoryDialogue([storyString('overload')], localize(CHARACTERS[0].name, settings.language));
  }
  const combatEvents = combat.castAt(id, aim.x, aim.z, castRadius, now);
  handleCombatEvents(combatEvents);
  if (story.currentPrologueStep === 'training' && ['frost', 'fire', 'life'].includes(id)) {
    prologueTraining.add(id);
    if (prologueTraining.size === 3) completePrologue('training');
    else renderStoryObjective();
  }
  completeNearbyStoryEvents(id, aim.x, aim.z, reaction);
  if (CODEX.some((c) => c.id === id)) unlockCodex(id as CodexId);
  if (reaction) {
    resonanceUntil = now + 5000;
    if (resonanceWith) sound.resonance(resonanceWith, id);
    if (reaction === 'steam') sound.steam();
    else if (reaction === 'celestial') { sound.bell(); setTimeout(() => sound.slam(), 1400); }
    else sound.bell();
    scene.playReaction(reaction, aim.x, aim.z, spreadTargets);
    unlockCodex(reaction);
    if (reaction === 'icebloom' && !resonanceTaught) {
      resonanceTaught = true;
      showStoryDialogue([...STORY_COPY[settings.language].resonance], localize(CHARACTERS[0].name, settings.language));
    }
  }
  const notes = [...(jumped ? ['强化跃起'] : []), ...(airborne ? ['腾空强化'] : []), ...(focus.ok ? ['凝神 +300ms'] : [])];
  seqEl.textContent = `${SPELL_NAMES[id]?.[settings.language] ?? spell.name} 已释放${reaction ? ' · ' + reaction : ''}${notes.length ? ' · ' + notes.join(' · ') : ''}`;
  castLockUntil = now + 700;
  // 一式结束后清空识别：等玩家重新起手，避免「收尾手型 → 下一式起手」自动衔接。
  poseIgnoreUntil = now + 620;
  scene.setProgress(0);
}

// ---- 图鉴（localStorage，唯一进度）----
const CODEX_KEY = 'spellcraft_codex_v1';
function unlockedCodex(): Set<CodexId> {
  try { return new Set(JSON.parse(localStorage.getItem(CODEX_KEY) || '[]') as CodexId[]); } catch { return new Set(); }
}
function unlockCodex(id: CodexId) {
  const set = unlockedCodex();
  if (!set.has(id)) {
    set.add(id);
    try { localStorage.setItem(CODEX_KEY, JSON.stringify([...set])); } catch { /* ignore */ }
    const col = ELEMENTS.find((e) => e.id === id)?.color ?? 0xffd86b;
    scene.codexFlash(col);
    const def = CODEX.find((c) => c.id === id);
    if (def) seqEl.textContent = `图鉴解锁：${def.name}`;
  }
}
function renderCodex() {
  const set = unlockedCodex();
  codexGrid.innerHTML = '';
  for (const c of CODEX) {
    const card = document.createElement('div');
    card.className = 'codex-card' + (set.has(c.id) ? '' : ' locked');
    if (set.has(c.id)) card.innerHTML = `<div class="cn">${c.name}</div><div class="ch">${c.hint}</div>`;
    else card.innerHTML = `<div class="cn">?</div><div class="ch">未解锁</div>`;
    codexGrid.appendChild(card);
  }
}
let codexOpen = false;
function toggleCodex(force?: boolean) {
  codexOpen = force === undefined ? !codexOpen : force;
  codexPanel.style.display = codexOpen ? 'flex' : 'none';
  if (codexOpen) renderCodex();
}

// ---- 左侧常驻招式面板（Tab 折叠）----
/** 单用手型与双手动作的中文名、形态描述（不显示英文 id）。 */
const POSE_META: Record<string, { name: string; desc: string }> = {
  point: { name: '食指直伸', desc: '只食指伸出，其余四指弯曲' },
  pinch: { name: '拇指捏合', desc: '拇指尖与食指尖相触' },
  open: { name: '五指张开', desc: '五指全部伸展' },
  fist: { name: '握拳', desc: '四指弯向掌心' },
  victory: { name: '剪刀手', desc: '食指与中指伸直并分开' },
  'thumbs-up': { name: '竖拇指', desc: '只伸拇指，拇指朝上' },
  rock: { name: '摇滚手', desc: '拇指、食指、小指伸直' },
  clap: { name: '双掌拍合', desc: '双掌张开，快速拍合' },
  'zoom-in': { name: '双拳拉开', desc: '双拳握好，向两侧拉开' },
};
const REF_ORDER = ['point', 'open', 'fist', 'victory', 'thumbs-up', 'rock'];

/** 手部剪影：单色线稿（24x24），一眼能看出哪几根手指伸出。 */
function poseSilhouette(pose: string): string {
  const wrap = (body: string) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" `
    + `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const palm = '<path d="M7.5 12.5 V17 Q7.5 21 11.5 21 Q16 21 16 17 V12.5"/>';
  switch (pose) {
    case 'point': // 食指直伸，其余四指弯曲
      return wrap(palm
        + '<path stroke-width="2" d="M9 12.5 V4.5"/>'
        + '<path d="M10.9 12.5 q1.3 -2.6 2.6 0"/><path d="M13.1 12.5 q1.3 -2.6 2.6 0"/><path d="M15.2 12.5 q1 -2.1 1.6 0"/>'
        + '<path d="M7.7 15.6 q-1.7 -0.6 -2.1 -2.2"/>');
    case 'pinch': // 拇指尖与食指尖相触
      return wrap(palm
        + '<path stroke-width="2" d="M11 12.5 Q10 8.5 9 7"/>'
        + '<path stroke-width="2" d="M7.8 15 Q6.8 9.6 9 7"/>'
        + '<circle cx="9" cy="7" r="0.85"/>'
        + '<path d="M11.6 12.5 q1.3 -2.6 2.6 0"/><path d="M13.7 12.5 q1.3 -2.6 2.6 0"/><path d="M15.5 12.5 q0.9 -2 1.5 0"/>');
    case 'open': // 五指全部伸展
      return wrap(palm
        + '<path stroke-width="2" d="M8.6 12.5 L7 4"/><path stroke-width="2" d="M10.8 12.5 L10.3 2.6"/>'
        + '<path stroke-width="2" d="M13 12.5 L14.2 3.4"/><path stroke-width="2" d="M15.2 12.5 L17 5"/>'
        + '<path stroke-width="2" d="M7.6 15 L4.2 10.5"/>');
    case 'fist': // 四指弯向掌心
      return wrap(palm
        + '<path d="M8.4 12.5 q1 -2 2 0"/><path d="M10.6 12.5 q1 -2 2 0"/><path d="M12.8 12.5 q1 -2 2 0"/><path d="M15 12.5 q0.9 -1.8 1.6 0"/>'
        + '<path stroke-width="2" d="M8 16.6 q3 2 6 0.6"/>');
    case 'victory': // 食指与中指伸直并分开
      return wrap(palm
        + '<path stroke-width="2" d="M9 12.5 L7 3.5"/><path stroke-width="2" d="M11.4 12.5 L14.6 3.5"/>'
        + '<path d="M13.4 12.5 q1.3 -2.6 2.6 0"/><path d="M15.3 12.5 q0.9 -2 1.5 0"/>'
        + '<path d="M7.7 15.6 q-1.7 -0.6 -2.1 -2.2"/>');
    case 'thumbs-up': // 只伸拇指，拇指朝上
      return wrap(palm
        + '<path stroke-width="2" d="M8.2 15.5 L6.4 5.5"/>'
        + '<path d="M8.4 12.5 q1 -2 2 0"/><path d="M10.6 12.5 q1 -2 2 0"/><path d="M12.8 12.5 q1 -2 2 0"/><path d="M15 12.5 q0.9 -1.8 1.6 0"/>');
    case 'rock': // 拇指、食指、小指伸直
      return wrap(palm
        + '<path stroke-width="2" d="M9 12.5 V4"/><path stroke-width="2" d="M15.4 12.5 V6"/>'
        + '<path d="M11.1 12.5 q1.3 -2.6 2.6 0"/><path d="M13.2 12.5 q1.2 -2.4 2.2 0"/>'
        + '<path stroke-width="2" d="M7.6 15 L4.2 9.5"/>');
    case 'clap': // 双掌快速拍合
      return wrap('<path d="M3 5 v8 q0 4 4 4 q4 0 4 -4 V5"/><path d="M21 5 v8 q0 4 -4 4 q-4 0 -4 -4 V5"/>'
        + '<path d="M4 5 V2 M7 5 V1 M20 5 V2 M17 5 V1"/><path d="M11 9 h2 M12 8 v2"/>');
    case 'zoom-in': // 双拳向两侧拉开
      return wrap('<rect x="3" y="9" width="6" height="6" rx="2"/><rect x="15" y="9" width="6" height="6" rx="2"/>'
        + '<path d="M11 6 H5 M5 6 l2 -2 M5 6 l2 2 M13 6 h6 M19 6 l-2 -2 M19 6 l-2 2"/>');
    default:
      return wrap('<circle cx="12" cy="12" r="5"/>');
  }
}

interface MoveRow { id: ElementId; el: HTMLElement; steps: HTMLElement[]; prog: HTMLElement; }
const moveRows: MoveRow[] = [];
let movesCollapsed = false;
/** 手动放开鼠标（打开手册 / 按住 Alt）时，不要弹出暂停面板。 */
let uiRelease = false;
function handbookOpen(): boolean { return !!movesPanel && movesPanel.classList.contains('open'); }
function toggleMoves(force?: boolean) {
  if (!movesPanel) return;
  const open = force === undefined ? !handbookOpen() : force;
  movesPanel.classList.toggle('open', open);
  movesCollapsed = !open;
  movesPanel.classList.toggle('collapsed', false);
  document.body.classList.toggle('handbook-open', open);
  if (open) {
    uiRelease = true;
    document.body.classList.add('cursor-mode');
    if (scene?.controls.isLocked) scene.controls.unlock();
  } else {
    uiRelease = false;
    if (!altCursor) document.body.classList.remove('cursor-mode');
    tryLock();
  }
}

function handBlock(pose: string): HTMLElement {
  const meta = POSE_META[pose] ?? { name: '未识别', desc: '' };
  const hand = document.createElement('div'); hand.className = 'mv-hand';
  const icon = document.createElement('span'); icon.className = 'mv-hicon'; icon.innerHTML = poseSilhouette(pose);
  const top = document.createElement('div'); top.className = 'mv-htop';
  const nm = document.createElement('div'); nm.className = 'mv-hname'; nm.textContent = POSE_NAMES[pose as keyof typeof POSE_NAMES]?.[settings.language] ?? meta.name;
  top.append(icon, nm);
  const ds = document.createElement('div'); ds.className = 'mv-hdesc'; ds.textContent = meta.desc; ds.title = meta.desc;
  hand.append(top, ds);
  return hand;
}
function buildMoves() {
  mvList.innerHTML = '';
  moveRows.length = 0;
  for (const sp of ELEMENTS) {
    const row = document.createElement('div'); row.className = 'mv-row'; row.dataset.id = sp.id;
    const name = document.createElement('div'); name.className = 'mv-name'; name.textContent = SPELL_NAMES[sp.id]?.[settings.language] ?? sp.name;
    const seq = document.createElement('div'); seq.className = 'mv-seq';
    const steps: HTMLElement[] = [];
    const poses = sp.twoHand ? [sp.twoHand] : sp.steps;
    poses.forEach((pose, i) => {
      if (i > 0) { const ar = document.createElement('span'); ar.className = 'mv-arw'; ar.textContent = '→'; seq.appendChild(ar); }
      const hand = handBlock(pose); seq.appendChild(hand); steps.push(hand);
    });
    const prog = document.createElement('div'); prog.className = 'mv-prog';
    row.append(name, seq, prog); mvList.appendChild(row);
    moveRows.push({ id: sp.id, el: row, steps, prog });
  }
}
function updateMoves(currentPose: string | null) {
  if (!mvPose) return;
  const cn = currentPose ? (POSE_NAMES[currentPose as keyof typeof POSE_NAMES]?.[settings.language] ?? POSE_META[currentPose]?.name ?? '未识别') : '未识别';
  mvPose.textContent = '当前手型：' + cn;
  const activeId = (engine.state === 'casting' || engine.state === 'tolerance') ? (engine.spell?.id ?? null) : null;
  const done = activeId ? engine.stepIndex : 0;
  for (const row of moveRows) {
    const active = row.id === activeId;
    row.el.classList.toggle('active', active);
    const total = row.steps.length;
    row.steps.forEach((hand, i) => {
      const isDone = active && i < done;
      hand.classList.toggle('done', isDone);
      hand.classList.toggle('pending', active && i > done);
      hand.classList.toggle('current', active && i === done);
      const chk = hand.querySelector('.mv-check') as HTMLElement | null;
      if (isDone && !chk) { const cchk = document.createElement('span'); cchk.className = 'mv-check'; cchk.textContent = '✓'; hand.appendChild(cchk); }
      else if (!isDone && chk) chk.remove();
    });
    row.prog.textContent = active ? `${Math.min(done, total)}/${total}` : '';
  }
}

// ---- 手型速查（底部折叠区，首次自动展开，关闭状态记忆）----
const REF_KEY = 'spellcraft_handref_open';
function buildRef() {
  if (!mvRef) return;
  mvRef.innerHTML = '';
  for (const pose of REF_ORDER) {
    const meta = POSE_META[pose];
    const item = document.createElement('div'); item.className = 'ref-item';
    const icon = document.createElement('span'); icon.className = 'ref-icon'; icon.innerHTML = poseSilhouette(pose);
    const txt = document.createElement('div'); txt.className = 'ref-txt';
    const nm = document.createElement('div'); nm.className = 'ref-name'; nm.textContent = POSE_NAMES[pose as keyof typeof POSE_NAMES]?.[settings.language] ?? meta.name;
    const ds = document.createElement('div'); ds.className = 'ref-desc'; ds.textContent = meta.desc; ds.title = meta.desc;
    txt.append(nm, ds); item.append(icon, txt); mvRef.appendChild(item);
  }
}
let refOpen = true;
function setRefOpen(open: boolean, persist = true) {
  refOpen = open;
  if (mvRef) mvRef.style.display = open ? 'grid' : 'none';
  if (mvRefBtn) mvRefBtn.textContent = open ? '手型说明（收起）' : '手型说明（展开）';
  if (persist) { try { localStorage.setItem(REF_KEY, open ? '1' : '0'); } catch { /* ignore */ } }
}

// ---- 键鼠兜底（1~8）+ 面板/Tab + 键盘移动 ----
let capturingKey: KeyAction | null = null;
/** 把玩家自定义的键位映射回场景内部使用的规范键（WASD）。 */
function canonicalKey(code: string): string {
  if (code === settings.keys.forward) return 'KeyW';
  if (code === settings.keys.back) return 'KeyS';
  if (code === settings.keys.left) return 'KeyA';
  if (code === settings.keys.right) return 'KeyD';
  return code;
}
// 改键捕获：优先于所有其它键盘逻辑，避免同一次按键又被当成移动或施法。
window.addEventListener('keydown', (e) => {
  if (!capturingKey) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  if (e.code !== 'Escape') settings.keys[capturingKey] = e.code;
  capturingKey = null;
  applySettings();
}, true);

window.addEventListener('keydown', (e) => {
  if (ceremony?.active) { e.preventDefault(); return; }
  if (e.code === 'Tab') { e.preventDefault(); toggleMoves(); return; }
  // 长按左 Alt：临时释放鼠标、显示光标，可以直接点画面上的 UI；松开后自动回到鼠标视角。
  if (e.code === 'AltLeft') {
    e.preventDefault();
    if (!e.repeat) altCursorMode(true);
    return;
  }
  if (BOT) return;
  if (settingsOpen) return;
  if (runMode && run && started && !e.repeat) {
    if (run.phase === 'reward' && ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].includes(e.code)) {
      e.preventDefault(); chooseRunReward(Number(e.key) - 1); return;
    }
    if ((run.phase === 'won' || run.phase === 'lost') && (e.code === 'Enter' || e.code === 'KeyR')) {
      e.preventDefault(); startExpedition(); releaseRunPointer(false); return;
    }
    if (run.phase === 'battle' && /^[1-8]$/.test(e.key)) {
      e.preventDefault(); playRunCard(Number(e.key) - 1, false); return;
    }
  }
  if (runModalOpen() && e.code === 'Escape') { e.preventDefault(); return; }
  if (storyUI?.shopOpen) { if (e.code === 'Escape') { e.preventDefault(); closeStoryShop(); } return; }
  if (e.code === 'KeyN' && started && !e.repeat) { e.preventDefault(); skipCurrentPrologue(); return; }
  if (e.code === 'KeyE' && started && !e.repeat) { e.preventDefault(); interactWithStory(); return; }
  if (e.code === settings.keys.jump && started && !tutorialOpen && !codexOpen) {
    e.preventDefault();
    if (!e.repeat) scene.jump();
    return;
  }
  if (e.code === settings.keys.thirdPerson && started && !codexOpen) {
    if (!e.repeat) toggleThirdPerson();
    return;
  }
  if (e.code === 'Escape' && codexOpen) { toggleCodex(false); return; }
  if (e.code === 'Escape') {
    if (mapPanel?.classList.contains('open')) { closeMap(); return; }
    if (settingsOpen) { closeSettings(); return; }
    if (started && !tutorialOpen) { e.preventDefault(); if (pauseOpen()) closePause(); else openPause(); return; }
  }
  if (e.code === 'KeyC') { toggleCodex(); return; }
  // 指针锁定时鼠标不可见，用 M 键开合全城地图
  if (e.code === 'KeyM') { e.preventDefault(); if (mapPanel?.classList.contains('open')) closeMap(); else openMap(); return; }
  if (codexOpen) return;
  const sp = ELEMENTS.find((s) => s.hotkey === e.key);
  if (sp) { doCast(sp.id); return; }
  if (e.code === 'Enter') { engine.cancel(); scene.setCast(false, 0, 0, null); seqEl.textContent = '已取消'; }
});
window.addEventListener('keydown', (e) => { if (!ceremony?.active && !storyUI?.shopOpen && !runModalOpen()) scene.setKey(canonicalKey(e.code), true); });
window.addEventListener('keyup', (e) => {
  if (e.code === 'AltLeft') { altCursorMode(false); return; }
  scene.setKey(canonicalKey(e.code), false);
});
window.addEventListener('blur', () => {
  ['KeyW', 'KeyA', 'KeyS', 'KeyD'].forEach((k) => scene.setKey(k, false));
  altCursorMode(false);
});

// ---- bot 模式：合成手驱动结印 + 相机沿中心街自动行走 ----
function startBot() {
  scene.bot = true;
  modeEl.textContent = 'bot 自动演示';
  const clip: string[] = [];
  for (let r = 0; r < 40; r++) {
    clip.push('point', 'point', 'open', 'open');
    for (let i = 0; i < 6; i++) clip.push('');
  }
  let i = 0, last = 0;
  const POSE_MAP: Record<string, unknown> = P as Record<string, unknown>;
  const loop = (t: number) => {
    if (!BOT) return;
    if (t - last > 380) {
      last = t;
      const pose = clip[i++ % clip.length];
      hands.inject(pose ? [syntheticHand(0.5, 0.5, POSE_MAP[pose] as never)] : null);
    }
    const s = t / 1000;
    const z = Math.sin(s * 0.6) * 108; // 沿中心街 z=0 南北向行走，两侧都是楼
    scene.camera.position.set(0, 1.7 + Math.sin(s * 3) * 0.04, z);
    scene.camera.rotation.set(0, Math.sin(s * 0.35) * 0.3, 0, 'YXZ');
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

let started = false;
function showLockHint(text: string) {
  if (!lockHint) return;
  lockHint.textContent = text;
  lockHint.style.display = 'flex';
}

/** 进入游戏（摄像头成功或失败都会走到这里）。仅 PC 与 bot 调用；移动端走 enterMode。 */
function beginPlay() {
  started = true;
  sound.start();
  if (BOT) { resetRun(false); prepareStoryRun(); menu.style.display = 'none'; startBot(); return; }
  // 关键：真正隐藏菜单，否则 z-index 30 的菜单一直盖在画面上，点按钮看起来没反应
  menu.style.display = 'none';
  applyPendingRun();
  if (!runMode) prepareStoryRun();
  if (!runMode && shouldShowTutorial()) {
    showTutorial(); // 引导结束前不请求 PointerLock，鼠标可正常移动与点击
  } else {
    showLockHint('点击画面开始（鼠标控制视角）');
    tryLock();
  }
}

/** 按主菜单的选择决定这一局是继续存档、教学关卡还是新游戏。 */
function applyPendingRun() {
  if (pendingRun === 'roguelike') {
    startExpedition();
  } else if (pendingRun === 'continue') {
    const save = readSave();
    if (save) applySaveData(save);
    else resetRun();
  } else if (pendingRun === 'tutorial') {
    startTutorialLevel();
  } else {
    resetRun();
  }
  pendingRun = 'new';
  refreshMenuSaveState();
}

/** 长按左 Alt：临时放开鼠标、显示光标，可以直接点击画面上的 UI。 */
let altCursor = false;
function altCursorMode(on: boolean) {
  if (!scene || !started || BOT || IS_TOUCH) { altCursor = false; document.body.classList.remove('cursor-mode'); return; }
  if (on === altCursor) return;
  altCursor = on;
  document.body.classList.toggle('cursor-mode', on || handbookOpen());
  if (on) {
    uiRelease = true;
    if (scene.controls.isLocked) scene.controls.unlock();
    scene.setKey('KeyW', false); scene.setKey('KeyA', false); scene.setKey('KeyS', false); scene.setKey('KeyD', false);
  } else {
    uiRelease = false;
    if (!handbookOpen() && !pauseOpen() && !settingsOpen && !tutorialOpen && !storyUI?.shopOpen) tryLock();
  }
}


/** 请求 PointerLock；失败时（浏览器要求用户手势）给出明确提示，不静默失败。移动端绝不调用。 */
function tryLock() {
  if (!scene || !started || BOT || IS_TOUCH || tutorialOpen || ceremony?.active || storyUI?.shopOpen || altCursor || runModalOpen() || runModalRelease) return;
  try {
    scene.controls.lock();
    console.log('[enter] 已请求 PointerLock');
  } catch (err) {
    console.error('[enter] PointerLock 调用失败：', err);
    showLockHint('请再次点击画面');
  }
}

// ---- 模式标签 ----
function modeBaseLabel(): string {
  if (BOT) return 'bot 自动演示';
  if (deviceMode === 'stand') return '支架模式';
  if (deviceMode === 'touch') return '触屏模式';
  return '摄像头';
}
function setModeCamera(ok: boolean) {
  document.body.classList.toggle('camera-on', ok);
  if (BOT) { modeEl.textContent = 'bot 自动演示'; return; }
  if (deviceMode === 'pc') modeEl.textContent = ok ? '摄像头' : '键鼠（无摄像头）';
  else modeEl.textContent = ok ? `${modeBaseLabel()} · 摄像头` : modeBaseLabel();
}

// ---- 摄像头启动（移动端 960x540，Overconstrained 回退 {video:true}）----
async function startCameraFlow() {
  const opts = hands.tracker.options;
  opts.camera = IS_TOUCH ? MOBILE_CAM : undefined; // 桌面端用 kit 默认 1280x720
  try {
    await hands.startCamera();
    video.style.opacity = '1';
    setModeCamera(true);
    clearStatus();
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (IS_TOUCH && name === 'OverconstrainedError') {
      opts.camera = { video: true }; // 回退：不指定分辨率/前置，交给浏览器选
      try { hands.tracker.stop(); } catch { /* ignore */ }
      try {
        await hands.startCamera();
        video.style.opacity = '1';
        setModeCamera(true);
        clearStatus();
        return;
      } catch (e) { err = e; }
    }
    setModeCamera(false);
    showStatus(describeError(err));
  }
}

// ---- 触屏模式摄像头手势开关记忆（默认关）----
function readTouchGesture(): boolean { try { return localStorage.getItem(TOUCH_GESTURE_KEY) === '1'; } catch { return false; } }
function writeTouchGesture(on: boolean) { try { localStorage.setItem(TOUCH_GESTURE_KEY, on ? '1' : '0'); } catch { /* ignore */ } }

// ---- 移动端两种模式入口（用户点选，不自动猜测）----
async function enterMode(mode: TouchMode) {
  deviceMode = mode;
  mobileEntry.style.display = 'none';
  started = true;
  sound.start();
  document.body.classList.add('mode-' + mode);
  updatePortraitClass();
  applyPendingRun();
  if (!runMode) prepareStoryRun();
  if (mode === 'stand') {
    setModeCamera(false);
    touchControls?.attach('stand');
    void startCameraFlow();
  } else {
    setModeCamera(false);
    touchControls?.attach('touch');
    const gestureOn = readTouchGesture();
    touchControls?.setGesture(gestureOn);
    if (gestureOn) void startCameraFlow();
  }
  if (shouldShowTutorial() && !runMode) showTutorial();
}

// ---- 新手引导（首次出现，可跳过，可在设置里重开；bot 跳过）----
function tutorialSeen(): boolean { try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch { return false; } }
function markTutorialSeen() { try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* ignore */ } }
function shouldShowTutorial(): boolean { if (BOT) return false; if (FORCE_TUTORIAL) return true; return !story.currentPrologueStep && !story.freeExploration && !tutorialSeen(); }

/** 六种单用手型剪影 + 中文名的横排（引导第 3 步用）。 */
function poseStripHTML(): string {
  return REF_ORDER.map((pose) => {
    const meta = POSE_META[pose];
    return `<div class="tut-hand"><span class="tut-hicon">${poseSilhouette(pose)}</span><span class="tut-hname">${meta.name}</span></div>`;
  }).join('');
}

interface TutStep { title: string; svg: string; text: string; strip?: boolean }
/** 引导第一页：先把玩家身份（守印人）与城市设定讲清楚，再讲操作。 */
function welcomeStep(): TutStep {
  return {
    title: `${t(settings.language, 'player.name')} · ${t(settings.language, 'tutorial.title')}`,
    svg: '',
    text: t(settings.language, 'player.intro'),
  };
}
function tutorialSteps(mode: DeviceMode): TutStep[] {
  if (mode === 'stand') return [
    welcomeStep(),
    { title: '第 1 步 · 摄像头与光线', svg: cameraPlacementSVG(), text: '手机横放于支架，正对前置摄像头；手掌朝屏幕，距离 40–80cm，避免逆光。' },
    { title: '第 2 步 · 移动与转头', svg: standControlsSVG(), text: 'OTG / 蓝牙键盘 WASD 移动、空格跳跃；单指在屏幕上拖动转头，也可点跳跃按钮。' },
    { title: '第 3 步 · 结印施法', svg: poseStripHTML(), text: '六个单手术式都只有两步；双掌拍合或双拳拉开可放双手术式，腾空施法会强化范围。', strip: true },
  ];
  if (mode === 'touch') return [
    welcomeStep(),
    { title: '第 1 步 · 按钮施法', svg: touchControlsSVG(), text: '触屏模式默认用底部咒式按钮施法，无需摄像头。' },
    { title: '第 2 步 · 移动与转头', svg: touchControlsSVG(), text: '左半屏虚拟摇杆移动，右半屏单指拖动转头，右侧「跳跃」按钮起跳；腾空点咒式可强化。' },
    { title: '第 3 步 · 摄像头结印（可选）', svg: poseStripHTML(), text: '单手术式均为两步，无需捏合；底部按钮也可直接释放双掌与双拳术式。', strip: true },
  ];
  return [ // pc
    welcomeStep(),
    { title: '第 1 步 · 摄像头与光线', svg: cameraPlacementSVG(), text: '正对摄像头，手掌朝屏幕，距离 40–80cm，避免逆光。' },
    { title: '第 2 步 · 移动与转头', svg: pcControlsSVG(), text: 'WASD 移动，Shift 加速，空格跳跃；引导期间鼠标不锁定，完成后点击画面控制视角。' },
    { title: '第 3 步 · 结印施法', svg: poseStripHTML(), text: '六个单手术式均为两步，无需捏合；双掌拍合放震荡，双拳拉开放跃空；腾空施法范围更大。', strip: true },
  ];
}

let tutIdx = 0;
function showTutorial() {
  tutorialOpen = true;
  lockHint.style.display = 'none';
  if (started) menu.style.display = 'none';
  if (!IS_TOUCH && scene.controls.isLocked) scene.controls.unlock();
  const steps = tutorialSteps(!started && IS_TOUCH ? 'stand' : deviceMode);
  tutIdx = 0;
  const render = () => {
    const s = steps[tutIdx];
    tutEl.innerHTML = `<div class="tut-card">
      <div class="tut-title">${s.title}</div>
      ${s.svg ? `<div class="tut-svg${s.strip ? ' strip' : ''}">${s.svg}</div>` : ''}
      <div class="tut-text">${s.text}</div>
      <div class="tut-nav">
        <button class="tut-prev" type="button" ${tutIdx === 0 ? 'disabled' : ''}>上一步</button>
        <span class="tut-dots">${steps.map((_, i) => `<i class="${i === tutIdx ? 'on' : ''}"></i>`).join('')}</span>
        <button class="tut-next" type="button">${tutIdx === steps.length - 1 ? '完成' : '下一步'}</button>
      </div>
      <button class="tut-skip" type="button">跳过</button>
    </div>`;
    (tutEl.querySelector('.tut-prev') as HTMLButtonElement).onclick = () => { tutIdx = Math.max(0, tutIdx - 1); render(); };
    (tutEl.querySelector('.tut-next') as HTMLButtonElement).onclick = () => { if (tutIdx < steps.length - 1) { tutIdx++; render(); } else hideTutorial(); };
    (tutEl.querySelector('.tut-skip') as HTMLButtonElement).onclick = hideTutorial;
  };
  render();
  tutEl.style.display = 'flex';
}
function hideTutorial() {
  markTutorialSeen();
  tutorialOpen = false;
  tutEl.style.display = 'none';
  if (started && !BOT && !IS_TOUCH) { showLockHint('点击画面开始（鼠标控制视角）'); tryLock(); }
}

/** 竖屏时折叠招式面板并切换 body 类（CSS 据此改小窗样式）。 */
function updatePortraitClass() {
  const portrait = window.innerHeight > window.innerWidth;
  document.body.classList.toggle('is-portrait', IS_TOUCH && portrait);
  if (IS_TOUCH && portrait) toggleMoves(!runMode);
}

function drawPreview() {
  if (!hctx) return;
  hctx.clearRect(0, 0, handCanvas.width, handCanvas.height);
  const frameHands: any[] = hands?.frame?.hands ?? [];
  if (frameHands.length === 0 || video.style.opacity !== '1') {
    hctx.fillStyle = 'rgba(255,255,255,0.04)'; hctx.fillRect(0, 0, handCanvas.width, handCanvas.height);
    hctx.fillStyle = '#5a6a85'; hctx.font = '12px system-ui'; hctx.fillText('无摄像头', 8, handCanvas.height / 2);
    return;
  }
  try { hctx.save(); hctx.scale(-1, 1); hctx.translate(-handCanvas.width, 0); hctx.drawImage(video, 0, 0, handCanvas.width, handCanvas.height); hctx.restore(); } catch { /* video 未就绪 */ }
  for (const hand of frameHands) {
    // kit 的 landmarks 已经是 selfie（镜像）空间，而视频在上一行也画成了镜像，
    // 所以这里必须原样绘制；再翻一次 x 会让骨骼和真实的手左右对称。
    drawHand(hctx, hand.landmarks, handCanvas.width, handCanvas.height, { color: hand.handedness === 'Left' ? '#7cf' : '#fda', lineWidth: 3, jointRadius: 3 });
  }
}

function init() {
  // 统一用裸 id + null 判断；缺失时 byId 会 console.error 报出 id 名
  const viewEl = byId('view');
  const pose0 = byId('pose');
  const conf0 = byId('conf');
  const seq0 = byId('seq');
  const mode0 = byId('mode');
  const crosshairEl = byId('crosshair');
  const aimHintEl = byId('aim-hint');
  const movesEl = byId('moves');
  const mvPoseEl = byId('mv-pose');
  const mvListEl = byId('mv-list');
  const mvRefEl = byId('mv-ref');
  const mvRefBtnEl = byId('mv-ref-toggle') as HTMLButtonElement | null;
  const menuEl = byId('menu');
  const lockHintEl = byId('lock-hint');
  const codexEl = byId('codex');
  const codexGridEl = byId('codex-grid');
  const canvasEl = byId('hand-canvas') as HTMLCanvasElement | null;
  const videoEl = byId('cam-video') as HTMLVideoElement | null;
  const ceremonyCanvasEl = byId('ceremony-canvas') as HTMLCanvasElement | null;
  const ceremonyChipEl = byId('ceremony-chip');
  const ceremonyStateEl = byId('ceremony-state');
  const enterBtn = byId('enter-btn');
  const mobileEntryEl = byId('mobile-entry');
  const touchLayerEl = byId('touch-layer');
  const tutEl0 = byId('tutorial');
  const reopenEl = byId('tutorial-reopen') as HTMLButtonElement | null;
  const handbookBtnEl = byId('handbook-btn') as HTMLButtonElement | null;
  const settingsEl = byId('settings-panel');
  const attackFlashEl = byId('attack-flash');
  const pauseEl = byId('pause-panel');
  const tutObjectiveEl = byId('tutorial-objective');
  if (!viewEl || !pose0 || !conf0 || !seq0 || !mode0 || !crosshairEl || !aimHintEl || !movesEl
    || !mvPoseEl || !mvListEl || !mvRefEl || !mvRefBtnEl || !menuEl || !lockHintEl || !codexEl || !codexGridEl || !canvasEl || !videoEl || !ceremonyCanvasEl || !enterBtn
    || !tutEl0 || !reopenEl || !settingsEl || !attackFlashEl || (IS_TOUCH && (!mobileEntryEl || !touchLayerEl))) {
    console.error('[spellcraft] 初始化中止：关键 DOM 元素缺失，请检查 spellcraft.html');
    return;
  }

  view = viewEl;
  poseEl = pose0; confEl = conf0; seqEl = seq0; modeEl = mode0;
  ceremonyChip = ceremonyChipEl; ceremonyState = ceremonyStateEl;
  crosshair = crosshairEl; aimHint = aimHintEl;
  movesPanel = movesEl; mvPose = mvPoseEl; mvList = mvListEl; mvRef = mvRefEl; mvRefBtn = mvRefBtnEl;
  menu = menuEl; lockHint = lockHintEl; codexPanel = codexEl; codexGrid = codexGridEl;
  handCanvas = canvasEl;
  video = videoEl;
  errEl = byId('enter-error');
  hctx = handCanvas.getContext('2d');
  tutEl = tutEl0; tutReopenBtn = reopenEl;
  settingsPanel = settingsEl; attackFlash = attackFlashEl;
  if (pauseEl) pausePanel = pauseEl;
  if (tutObjectiveEl) tutorialObjective = tutObjectiveEl;
  saveHintEl = byId('menu-save-hint');
  clockEl = byId('clock');
  weatherEl = byId('weather');
  professionEl = byId('profession-count');
  if (mobileEntryEl) mobileEntry = mobileEntryEl;
  if (touchLayerEl) touchLayer = touchLayerEl;

  world = new World();
  scene = new Scene3D(view, world, { mobile: IS_TOUCH });
  scene.attachDaylight(daylight);
  scene.setCityLife(traffic, emergency);
  scene.setHazards(hazards.hazards);
  sound = new Sound();
  engine = new SequenceEngine();
  storyUI = new StoryUI({
    onSkip: skipCurrentPrologue, onCloseShop: closeStoryShop,
    onPurchase: buyStoryItem, onUseItem: useStoryItem,
  });
  runUI = new RunUI({
    onPlay: (index) => { playRunCard(index, false); },
    onReward: (index) => { chooseRunReward(index); },
    onRestart: () => { startExpedition(); releaseRunPointer(false); },
  });
  scene.setStoryRestoration(story.quest.repair);
  ceremony = new Ceremony(ceremonyCanvasEl, sound, () => scene.captureFrame(), () => {
    scene.controls.enabled = true; touchControls?.setEnabled(true);
  }, { mobile: IS_TOUCH });

  video.muted = true; video.playsInline = true;

  // 所有摄像头模式统一跟踪两只手；触屏默认不启动摄像头，开启结印时也能使用双手事件。
  hands = createHands({
    video,
    assetBase: './',
    numHands: 2,
    config: { pose: HAND_POSE_CONFIG },
    // 移动端摄像头噪点多、光弱：放宽检测/跟踪阈值，否则手一歪就丢跟踪（移动端结印失败的主因之一）。
    detection: IS_TOUCH
      ? { minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45 }
      : undefined,
    onFrame(frame: any) {
      if (ceremony?.active || settingsOpen) return;
      const now = performance.now();
      updateCeremonyHint(frame.hands);
      // 教程打开时也继续识别手势（玩家在引导页做手势能看到 HUD 响应），只是不施法、不触发彩蛋。
      const canDetect = !BOT && !IS_TOUCH && started && !settingsOpen && !storyUI.shopOpen && !runModalOpen() && engine.state !== 'busy' && !scene.isBusy() && ceremony !== null;
      if (canDetect && !tutorialOpen && hiddenCeremony.update(frame.hands, now)) {
        story.setHiddenEasterEgg(true);
        if (ceremony!.start(sessionStats)) { scene.controls.enabled = false; touchControls?.setEnabled(false); return; }
      } else if (!canDetect || tutorialOpen) hiddenCeremony.reset();
      if (engine.state === 'busy') return;
      if (frame.twoHand.present) {
        const bothOpen = frame.hands.length === 2 && frame.hands.every((h: any) => h.pose === 'open');
        if (frame.twoHand.distance > PALM_RELEASE_DISTANCE) { palmHoldStart = null; palmHoldLatched = false; }
        // 快速拍合仍走 kit 的 clap；缓慢或保持合掌由这里兜底，分开双手后才重新武装。
        if (bothOpen && frame.twoHand.distance <= PALM_CLOSE_DISTANCE && !palmHoldLatched) {
          if (palmHoldStart === null) palmHoldStart = now;
          if (now - palmHoldStart >= PALM_HOLD_MS) { palmHoldLatched = true; palmHoldStart = null; doCast('shockwave'); }
        } else palmHoldStart = null;
        const ev = engine.update(null, now); // 双手操作时不让单手序列误推进或换咒
        if (ev) handleEvent(ev);
        for (const e of frame.events) {
          if (e.kind !== 'two-hand') continue;
          const spell = ELEMENTS.find((sp) => sp.twoHand === e.name);
          if (spell) {
            if (e.name === 'clap') { palmHoldLatched = true; palmHoldStart = null; }
            doCast(spell.id);
          }
        }
        return;
      }
      palmHoldStart = null; palmHoldLatched = false;
      const hand = frame.hands[0];
      const locked = now < poseIgnoreUntil;
      const ev = engine.update(locked ? null : (hand?.pose ?? null), now, locked ? {} : hand?.scores);
      if (ev) handleEvent(ev);
    },
  });

  scene.controls.addEventListener('unlock', () => {
    if (BOT || IS_TOUCH || uiRelease || altCursor) return;
    lockHint.style.display = 'none';
    const mapOpen = !!mapPanel?.classList.contains('open');
    if (tutorialOpen || settingsOpen || !started || mapOpen || storyUI.shopOpen) { menu.style.display = 'none'; return; }
    menu.style.display = 'none';
    openPause();
  });
  scene.controls.addEventListener('lock', () => {
    if (tutorialOpen || storyUI.shopOpen || runModalOpen()) { scene.controls.unlock(); return; }
    if (!IS_TOUCH) { menu.style.display = 'none'; lockHint.style.display = 'none'; }
  });
  // PointerLock 被拒绝（通常是没有用户手势）时，明确提示再次点击，而不是静默失败
  document.addEventListener('pointerlockerror', () => {
    console.error('[enter] PointerLock 被拒绝（浏览器要求用户手势）');
    if (started && !BOT && !IS_TOUCH && !tutorialOpen) showLockHint('请再次点击画面');
  });

  // PC：远征是主入口；摄像头在后台启动，无摄像头时数字键完整可玩。
  byId('expedition-btn')?.addEventListener('click', () => {
    pendingRun = 'roguelike';
    if (IS_TOUCH) { menu.style.display = 'none'; mobileEntry.style.display = 'flex'; return; }
    void startCameraFlow();
    beginPlay();
  });
  // PC：城市自由模式沿用旧剧情与存档。
  enterBtn.addEventListener('click', () => {
    pendingRun = 'new';
    if (started) {
      menu.style.display = 'none';
      if (!IS_TOUCH) tryLock(); else touchControls?.setEnabled(true);
      return;
    }
    if (IS_TOUCH) { menu.style.display = 'none'; mobileEntry.style.display = 'flex'; return; }
    void startCameraFlow();
    beginPlay();
  });
  // 继续游戏 / 教学关卡：与「开始游戏」走同一条进入流程，只是进入后应用不同的局面
  byId('continue-btn')?.addEventListener('click', () => {
    if (!hasPlayableSave()) { showStatus(t(settings.language, 'menu.saveLocked')); return; }
    pendingRun = 'continue';
    if (IS_TOUCH) { menu.style.display = 'none'; mobileEntry.style.display = 'flex'; return; }
    void startCameraFlow();
    beginPlay();
  });
  byId('tutorial-btn')?.addEventListener('click', () => {
    pendingRun = 'tutorial';
    if (IS_TOUCH) { menu.style.display = 'none'; mobileEntry.style.display = 'flex'; return; }
    void startCameraFlow();
    beginPlay();
  });
  byId('pause-resume')?.addEventListener('click', closePause);
  byId('pause-save')?.addEventListener('click', () => { saveProgress(); });
  byId('pause-settings')?.addEventListener('click', openSettings);
  byId('pause-menu')?.addEventListener('click', () => { saveProgress(); location.reload(); });
  document.querySelectorAll('.settings-open').forEach((el) => el.addEventListener('click', openSettings));
  byId('settings-close')?.addEventListener('click', closeSettings);
  byId('settings-done')?.addEventListener('click', closeSettings);
  byId('guide-open')?.addEventListener('click', () => showTutorial());
  (byId('setting-language') as HTMLSelectElement).addEventListener('change', (e) => { settings.language = (e.target as HTMLSelectElement).value as GameSettings['language']; applySettings(); });
  (byId('setting-quality') as HTMLSelectElement).addEventListener('change', (e) => { settings.quality = (e.target as HTMLSelectElement).value as GameSettings['quality']; applySettings(); });
  (byId('setting-fps') as HTMLSelectElement).addEventListener('change', (e) => { settings.fps = Number((e.target as HTMLSelectElement).value) as GameSettings['fps']; applySettings(); });
  (byId('setting-renderscale') as HTMLSelectElement | null)?.addEventListener('change', (e) => { settings.renderScale = (e.target as HTMLSelectElement).value as GameSettings['renderScale']; applySettings(); });
  (byId('setting-sensitivity') as HTMLInputElement).addEventListener('input', (e) => { settings.sensitivity = Number((e.target as HTMLInputElement).value); applySettings(); });
  (byId('setting-music') as HTMLInputElement).addEventListener('change', (e) => { settings.music = (e.target as HTMLInputElement).checked; applySettings(); });
  (byId('setting-sfx') as HTMLInputElement).addEventListener('change', (e) => { settings.sfx = (e.target as HTMLInputElement).checked; applySettings(); });
  // 界面缩放 / 天气 / 时间 / 人数 / 按键绑定
  (byId('setting-uiscale') as HTMLInputElement | null)?.addEventListener('input', (e) => { settings.uiScale = Number((e.target as HTMLInputElement).value); applySettings(); });
  (byId('setting-weather') as HTMLSelectElement | null)?.addEventListener('change', (e) => { settings.weather = (e.target as HTMLSelectElement).value as GameSettings['weather']; applySettings(); });
  (byId('setting-time') as HTMLSelectElement | null)?.addEventListener('change', (e) => { settings.timeOfDay = (e.target as HTMLSelectElement).value as GameSettings['timeOfDay']; applySettings(); });
  (byId('setting-enemies') as HTMLInputElement | null)?.addEventListener('input', (e) => { settings.enemyCount = Number((e.target as HTMLInputElement).value); applySettings(); });
  (byId('setting-citizens') as HTMLInputElement | null)?.addEventListener('input', (e) => { settings.citizenCount = Number((e.target as HTMLInputElement).value); applySettings(); });
  // 按键绑定：点击格子后按任意键即绑定，ESC 取消
  document.querySelectorAll<HTMLButtonElement>('[data-key-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.keyAction as KeyAction;
      capturingKey = action;
      button.textContent = '…';
      button.classList.add('capturing');
    });
  });

  // 小地图 / 全城地图
  minimap = new Minimap(world.city);
  minimapCanvas = byId('minimap') as HTMLCanvasElement | null;
  mapCanvas = byId('map-canvas') as HTMLCanvasElement | null;
  mapPanel = byId('map-panel');
  mapLocationEl = byId('map-location');
  mapDistrictsEl = byId('map-districts');
  districtEl = byId('district');
  minimapCapEl = byId('minimap-cap');
  byId('minimap-wrap')?.addEventListener('click', openMap);
  byId('map-open')?.addEventListener('click', (e) => { e.stopPropagation(); openMap(); });
  byId('map-close')?.addEventListener('click', closeMap);
  byId('map-panel')?.addEventListener('click', (e) => { if (e.target === mapPanel) closeMap(); });
  byId('third-btn')?.addEventListener('click', toggleThirdPerson);
  // 移动端与引导期间绝不请求 PointerLock
    view.addEventListener('click', () => { if (started && !BOT && !IS_TOUCH && !tutorialOpen && !storyUI.shopOpen && !runModalOpen() && !scene.controls.isLocked) tryLock(); });
  lockHint.addEventListener('click', () => { if (started && !BOT && !IS_TOUCH && !tutorialOpen && !storyUI.shopOpen && !runModalOpen() && !scene.controls.isLocked) tryLock(); });
  byId('shop-prompt')?.addEventListener('click', interactWithStory);
  tutReopenBtn.addEventListener('click', () => showTutorial());
  // 手册按钮：展开/收起结印术式面板（Tap 也可，Tab 同效）
  handbookBtnEl?.addEventListener('click', (e) => { e.preventDefault(); toggleMoves(); });

  // ---- 彩蛋典礼纪念照：只生成预览，由玩家决定要不要保存 ----
  window.addEventListener('spellcraft:ceremony-shot', ((e: CustomEvent<{ dataUrl: string }>) => {
    const toolbar = byId('shot-toolbar');
    const save = byId('shot-save') as HTMLButtonElement | null;
    const close = byId('shot-close') as HTMLButtonElement | null;
    if (!toolbar || !save || !close) return;
    toolbar.classList.add('show');
    save.onclick = () => {
      const a = document.createElement('a');
      a.download = '结印之城-颁奖典礼.png';
      a.href = e.detail.dataUrl;
      document.body.appendChild(a); a.click(); a.remove();
      toolbar.classList.remove('show');
    };
    close.onclick = () => toolbar.classList.remove('show');
  }) as EventListener);

  // ---- 移动端：模式选择入口（用户主动点选，不自动猜测）----
  if (IS_TOUCH) {
    document.body.classList.add('is-touch');
    menu.style.display = 'flex';
    mobileEntry.style.display = 'none';
    touchControls = new TouchControls(touchLayer, {
      onMove: (x, z) => { scene.moveVector.x = x; scene.moveVector.z = z; },
      onLook: (dx, dy) => applyLookDelta(dx, dy),
      onSpell: (id) => { if (runMode) playRunElement(id, false); else doCast(id); },
      onJump: () => { scene.jump(); },
      onGestureToggle: (on) => {
        writeTouchGesture(on);
        if (on) { void startCameraFlow(); }
        else { try { hands.tracker.stop(); } catch { /* ignore */ } video.style.opacity = '0'; setModeCamera(false); }
      },
    });
    const standBtn = byId('mode-stand');
    const touchBtn = byId('mode-touch');
    standBtn?.addEventListener('click', () => { void enterMode('stand'); });
    touchBtn?.addEventListener('click', () => { void enterMode('touch'); });
  } else {
    modeEl.textContent = '未启动';
  }

  renderCodex();
  refreshMenuSaveState();
  if (BOT || TEST) {
    (window as any).__spellcraft = { scene, engine, hands, world, doCast, syntheticHand, poses: P, ceremony, sessionStats, hiddenCeremony, get combat() { return combat; }, settings, sound, daylight, hazards, traffic, emergency, saveProgress, get tutorialLevel() { return tutorialLevel; }, get activities() { return activities; }, minimap, toggleThirdPerson, minimapCanvas,
      story, storyNpcs, get incidents() { return incidents; }, get currentShop() { return currentShop; },
      get run() { return run; }, get runMode() { return runMode; }, startExpedition, playRunCard, playRunElement, chooseRunReward,
      completePrologue, skipCurrentPrologue, updateStoryRuntime, prepareStoryRun, interactWithStory, openStoryShop, closeStoryShop, buyStoryItem, useStoryItem,
      /** 性能快照（帧率 / DPR / 速度模式），验收与调试用。 */
      getPerf: () => scene.getPerf(),
      /** 灾难控制：验收脚本可以直接在指定位置引发 / 结束一场灾难。 */
      beginDisaster, endDisaster, get disaster() { return disaster; },
      /** 分区查询：世界坐标 → 分区 id / 名称。 */
      districtAt,
      districtHere: () => districtHere(),
      districtName: () => districtName(districtHere()),
      /** 移动端摄像头约束（验收用）。 */
      mobileCamera: MOBILE_CAM,
      /** 与真实触发路径一致：启动颁奖演出并锁住操作（验收用）。 */
      startCeremony() {
        if (!ceremony) return false;
        const ok = ceremony.start(sessionStats);
        if (ok) { scene.controls.enabled = false; touchControls?.setEnabled(false); }
        return ok;
      } };
  }
  buildMoves();
  buildRef();
  applySettings();
  // 首次进入自动展开一次；玩家关闭后记住状态
  let refStored: string | null = null;
  try { refStored = localStorage.getItem(REF_KEY); } catch { /* ignore */ }
  setRefOpen(refStored !== '0', false);
  mvRefBtn.addEventListener('click', () => setRefOpen(!refOpen));
  window.addEventListener('resize', () => { scene.resize(); updatePortraitClass(); });
  updatePortraitClass();
  requestAnimationFrame(loop);
  if (BOT) setTimeout(() => beginPlay(), 80);
  // ?tutorial=1：桌面端加载后即展示引导（不依赖进入游戏），便于截图验证
  if (FORCE_TUTORIAL && !BOT && !IS_TOUCH) showTutorial();
}

// 主循环（无摄像头也运行）
function loop(now: number) {
  if (FRAME_GAP > 0 && now - lastFrameTime < FRAME_GAP) { requestAnimationFrame(loop); return; }
  lastFrameTime = now;
  if (ceremony?.active) { requestAnimationFrame(loop); return; } // 世界、HUD 与输入冻结；Ceremony 自己驱动演出 Canvas
  if (IS_TOUCH && started) scene.camera.rotation.set(camPitch, camYaw, 0, 'YXZ'); // 每帧重写，防止被覆盖
  world.update(now);

  if (engine.state === 'busy' && !scene.isBusy() && now >= castLockUntil) engine.setBusy(false);

  const casting = engine.state === 'casting' || engine.state === 'tolerance';
  if (casting && !scene.isBusy() && now >= castLockUntil) {
    scene.setCast(true, engine.progress, engine.total, engine.spell?.id ?? null);
    scene.setProgress(engine.progress);
  } else if (!scene.isBusy()) {
    scene.setCast(false, 0, 0, null); scene.setProgress(0);
  }
  sound.drone(casting ? engine.progress : 0);

  const allHands = hands?.frame?.hands ?? [];
  const hand = allHands[0];
  const pose = hand?.pose ?? null;

  // ---- 逻辑与渲染解耦：世界 / 战斗 / HUD 文本最高 60Hz，渲染按目标帧率跑 ----
  // 240Hz 下如果逻辑也每帧跑，CPU 会被 HUD 写入与战斗模拟拖住，反而掉帧。
  const logicDue = now - lastLogicAt >= LOGIC_INTERVAL;
  if (logicDue) {
    const logicDt = Math.min(0.05, Math.max(0, (now - lastLogicAt) / 1000));
    lastLogicAt = now;
    for (const h of allHands) if (h.pose) seenPoses.add(h.pose);
    const gameplayActive = started && !settingsOpen && !tutorialOpen && !pauseOpen() && !storyUI.shopOpen && !runModalOpen() && menu.style.display === 'none';
    if (gameplayActive) {
      const player = scene.getPlayerPosition();
      if (runMode && run) {
        handleRunEvents(run.update(logicDt, now, player));
        // 旧 Combat 在远征里只负责市民漫游；敌人、生命与场次全部由 run 管理。
        handleCombatEvents(combat.update(logicDt, now, player));
        sound.setCombatIntensity(Math.min(1, run.aliveEnemies().length / 5));
      } else {
        handleCombatEvents(combat.update(logicDt, now, player));
        updateCitySystems(logicDt, now);
        updateStoryRuntime(logicDt, now);
        const pressure = combat.npcs.filter((n) => n.kind === 'enemy' && n.state === 'chase').length;
        sound.setCombatIntensity(Math.min(1, pressure / 4));
      }
    } else sound.setCombatIntensity(0);
    scene.syncNPCs(runMode && run ? [...combat.npcs, ...run.npcs()] : [...storyNpcs, ...combat.npcs], now);
    if (!runMode) updateCombatHud();
    updateWorldHud(now);
  }

  // HUD 文本与手型预览按 20~30Hz 刷新：DOM 写入比渲染更贵，240Hz 下必须限流。
  if (now - lastHudTextAt >= 50) {
    lastHudTextAt = now;
    if (hand) {
      poseEl.textContent = allHands.map((h: any) => `${h.handedness === 'Left' ? '左手' : '右手'} ${h.pose ? (POSE_NAMES[h.pose as keyof typeof POSE_NAMES]?.[settings.language] ?? POSE_META[h.pose]?.name ?? '未识别') : '未识别'}`).join(' · ');
    } else poseEl.textContent = '无手';
    confEl.textContent = hand ? `${Math.round((hand.confidence ?? 0) * 100)}%` : '—';
    if (engine.state === 'tolerance') {
      seqEl.textContent = `${SPELL_NAMES[engine.spell!.id]?.[settings.language] ?? engine.spell?.name ?? ''} ${engine.stepIndex}/${engine.total} · 容错 ${(engine.toleranceRemaining / 1000).toFixed(1)}s`;
    } else if (casting) {
      const exp = engine.expectedPose;
      seqEl.textContent = `${SPELL_NAMES[engine.spell!.id]?.[settings.language] ?? engine.spell?.name ?? ''} ${engine.stepIndex}/${engine.total} · 已锁定 · 下一步：${exp ? (POSE_NAMES[exp as keyof typeof POSE_NAMES]?.[settings.language] ?? POSE_META[exp]?.name ?? '未识别') : '—'}`;
    }
    updateMoves(pose);
    if (runMode && run && started) runUI?.render(run, scene.getPlayerPosition());
  }

  if (!runMode) drawMinimap(now);
  if (now - lastPreviewAt >= 33) { lastPreviewAt = now; drawPreview(); }
  scene.update();
  // 准星反馈：有效=实线亮色放大；无效/超距=灰色虚线 + “目标过远”
  if (started && !BOT && now - lastAimAt >= 100) {
    lastAimAt = now;
    const valid = runMode ? true : scene.isAimValid();
    crosshair.classList.toggle('valid', valid);
    crosshair.classList.toggle('invalid', !valid);
    aimHint.style.display = runMode || valid ? 'none' : 'block';
  }
  requestAnimationFrame(loop);
}

// 轮询守卫：某些加载时序下模块执行早于 DOM 就绪，等到关键元素出现再初始化
function boot() {
  if (!document.getElementById('view')) { requestAnimationFrame(boot); return; }
  init();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
