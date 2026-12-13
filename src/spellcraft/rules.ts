/**
 * spellcraft：全部可调常量集中在这里。
 *
 * 主题：第一人称城市，手势结印施法改写街区状态（霜 / 焰 / 生 + 四组反应）。
 * 改数值只动这里；sequence.ts / main.ts / scene.ts / world.ts 都从这里读。
 */

export type BaseElementId = 'frost' | 'fire' | 'life';
export type ElementId = BaseElementId | 'thunder' | 'whirl' | 'rockridge' | 'shockwave' | 'skyward';
export type ReactionId = 'steam' | 'spread' | 'icebloom' | 'celestial';
export type TwoHandGesture = 'clap' | 'zoom-in';
export type CodexId = BaseElementId | ReactionId; // 7 条基础图鉴（扩展咒式不入图鉴）

/** 施法距离上限（米）：准星射线 far 与此一致，超出不生成法术。 */
export const MAX_CAST_DISTANCE = 45;

export interface ElementDef {
  id: ElementId;
  name: string;          // 展示名
  steps: string[];       // 单手术式的 pose 序列；双手术式为空数组
  twoHand?: TwoHandGesture; // 双手事件触发方式；单手咒式不设置
  stepWindowMs: number;  // 每步时间窗口（可调， pacing 参考）
  toleranceMs: number;   // 该咒式的出错宽容期
  hotkey: string;        // 键鼠兜底直接触发的按键
  color: number;         // 演出主色（0xRRGGBB）
}

/**
 * 六个单手术式均为两步，起手互不相同；不再要求拇指捏合，减少手指负担。
 * 两个双手扩展术式直接使用 kit 双手事件：双掌拍合、双拳向两侧拉开。
 */
export const ELEMENTS: ElementDef[] = [
  { id: 'frost',     name: '霜',   steps: ['point', 'open'],          stepWindowMs: 1000, toleranceMs: 1600, hotkey: '1', color: 0x6fd0ff },
  { id: 'fire',      name: '焰',   steps: ['fist', 'open'],           stepWindowMs: 1000, toleranceMs: 1600, hotkey: '2', color: 0xff6a2a },
  { id: 'life',      name: '生',   steps: ['open', 'fist'],           stepWindowMs: 1000, toleranceMs: 1600, hotkey: '3', color: 0x4ed96a },
  { id: 'thunder',   name: '雷鸣', steps: ['thumbs-up', 'open'],      stepWindowMs: 1000, toleranceMs: 1600, hotkey: '4', color: 0xffe066 },
  { id: 'whirl',     name: '风旋', steps: ['victory', 'open'],        stepWindowMs: 1000, toleranceMs: 1600, hotkey: '5', color: 0x9fe8ff },
  { id: 'rockridge', name: '岩脊', steps: ['rock', 'open'],           stepWindowMs: 1000, toleranceMs: 1600, hotkey: '6', color: 0xc9a36b },
  { id: 'shockwave', name: '震荡', steps: [], twoHand: 'clap',        stepWindowMs: 0,    toleranceMs: 0,    hotkey: '7', color: 0xd8a6ff },
  { id: 'skyward',   name: '跃空', steps: [], twoHand: 'zoom-in',     stepWindowMs: 0,    toleranceMs: 0,    hotkey: '8', color: 0xa7f3ff },
];

/** 七条图鉴。 */
export const CODEX: { id: CodexId; name: string; hint: string }[] = [
  { id: 'frost', name: '霜', hint: '食指直伸 → 五指张开' },
  { id: 'fire', name: '焰', hint: '握拳 → 五指张开' },
  { id: 'life', name: '生', hint: '五指张开 → 握拳' },
  { id: 'steam', name: '蒸汽', hint: '霜 + 焰' },
  { id: 'spread', name: '火线', hint: '焰 + 生' },
  { id: 'icebloom', name: '冰花', hint: '生 + 霜' },
  { id: 'celestial', name: '天象', hint: '三态共存' },
];

/** 序列引擎行为常量。 */
export const SEQUENCE = {
  TOLERANCE_MS: 1600,        // 某步出错后的宽容期，期间改对即继续；超时判溃散
  IDLE_RESET_MS: 2400,       // 静止 N 毫秒未推进则自动重置，不惩罚
  POSE_CONFIRM_FRAMES: 2,    // 期望 pose 需连续命中的帧数（防抖）
  START_CONFIRM_FRAMES: 2,   //  idle 起手也需确认，避免路过手型直接开术式
  STEP_GRACE_MS: 220,        // 上一步完成后的换形时间，不立刻显示容错或判错
  EXPECTED_SCORE: 0.5,       // 当前术式下一步的原始分达到此值可辅助确认
  EXPECTED_SCORE_MARGIN: 0.12, // 下一步分数允许略低于稳定手型，弥补切换迟滞
};

/** 仅调整本游戏实例：降低切换迟滞；起手确认与序列锁定仍在游戏层防误触。 */
export const HAND_POSE_CONFIG = {
  experimental: false,
  enter: 0.5,
  exit: 0.3,
  margin: 0.06,
  debounceMs: 45,
};

/** 世界 / 玩法常量。 */
export const WORLD = {
  CITY_HALF: 260,            // 世界边长 520m（含四周郊区）
  CORE_HALF: 150,            // 密集城区半径：老城 300m 的范围保持不变
  LAKE_X: -196,              // 湖泊中心（西北角郊区）
  LAKE_Z: 196,
  LAKE_R: 56,                // 湖半径
  ISLAND_R: 15,              // 湖心岛半径
  PLAYER_HEIGHT: 1.7,        // 相机高度锁定 1.7 米
  PLAYER_RADIUS: 0.4,        // 碰撞半径
  WALK_SPEED: 5,             // m/s
  RUN_MULT: 1.7,             // shift 加速倍率
  PITCH_LIMIT: (89 * Math.PI) / 180,
  CAST_RADIUS: 15,           // 施法落点半径内检测已有元素
  ELEMENT_TTL_MS: 40000,     // 元素持续 40 秒后缓慢消退
  STEAM_TTL_MS: 3000,        // 蒸汽爆发吞没 3 秒
  WALK_BOB: 0.06,            // 行走上下起伏幅度
  JUMP_SPEED: 6.2,           // 起跳竖直速度 m/s
  GRAVITY: 16,               // 跳跃重力 m/s²
  SKYWARD_JUMP_MULT: 1.35,   // 「跃空」术式的强化跳跃倍率
  AIR_CAST_RADIUS_MULT: 1.35,// 腾空施法作用范围倍率
  AIR_CAST_TTL_MULT: 1.25,   // 腾空施法持续时间倍率
};

/** HUD 用的 pose 中文名。 */
export const POSE_LABEL: Record<string, string> = {
  point: '食指 point', fist: '握拳 fist', pinch: '捏 pinch', open: '张手 open',
  victory: 'V 手 victory', claw: '爪 claw', rock: '摇滚 rock', shaka: '六 shaka', gun: '枪 gun',
  'thumbs-up': '赞', 'thumbs-down': '踩', ok: 'OK', middle: '中指', three: '三', four: '四',
};
