/**
 * 《结印之城》剧情、序章与经济状态。
 *
 * 纯数据 + 纯状态迁移，不依赖 DOM / three / Audio。所有时间由调用方传入，
 * 五类进度分别写入独立 localStorage 键；StorageLike 可注入，便于测试与宿主接管。
 */
import type { Language } from './settings';
import { ELEMENTS, type ElementId } from './rules';
import type { StorageLike } from './save';

export type LocalizedText = Record<Language, string>;
export type LocalizedLines = Record<Language, readonly string[]>;
export type PrologueStepId = 'arrival' | 'tiara' | 'training' | 'purify' | 'coin' | 'shop' | 'gate';
export type Chapter = 1 | 2 | 3 | 4;
export type StoryDistrictId = 'east' | 'north' | 'central';
export type CharacterId = 'tiara' | 'qilian' | 'liesel' | 'finn' | 'dommie';
export type ShopId = StoryDistrictId;
export type ShopItemId =
  | 'focus-charm' | 'reveal-powder' | 'resonance-calculator'
  | 'street-fashion' | 'headwear' | 'journal-cover' | 'gift'
  | 'repair-voucher-small' | 'repair-voucher-medium' | 'repair-voucher-large'
  | 'codex-fragment' | 'chapter-unlock';

export const STORY_STORAGE_KEYS = {
  prologue: 'spellcraft_prologue_v1',
  quest: 'spellcraft_quest_v1',
  coins: 'spellcraft_coins_v1',
  anima: 'spellcraft_anima_v1',
  shop: 'spellcraft_shop_v1',
} as const;

/** 旧教学系统使用的兼容键。本模块只保留常量，从不读取、覆盖或清除它。 */
export const TUTORIAL_SEEN_KEY = 'spellcraft_tutorial_seen_v1';
export const FOCUS_CHARM_DURATION_MS = 60_000;
export const FOCUS_CHARM_STEP_BONUS_MS = 300;
export const HIGH_ANIMA_THRESHOLD = 20;
export const CHAPTER_THRESHOLDS = { east: 30, north: 60, central: 100 } as const;
export const PURIFY_COIN_REWARDS = [8, 12, 16, 20] as const;
const DISTRICT_ORDER: readonly StoryDistrictId[] = ['east', 'north', 'central'];

export interface PrologueStepDef {
  id: PrologueStepId;
  title: LocalizedText;
  description: LocalizedText;
}

export const PROLOGUE_STEPS: readonly PrologueStepDef[] = [
  {
    id: 'arrival',
    title: { zh: '抵达城门', en: 'Arrival at the gate', ja: '城門に到着' },
    description: { zh: '抵达星纹都市塞莱斯特，发现大钟已经停了214年，街区正在失去颜色。', en: 'Arrive in Celeste, the star-patterned city, where the great clock has stopped for 214 years and the streets are losing colour.', ja: '星紋都市セレストに着くと、大時計は214年前から止まり、街は色を失っていた。' },
  },
  {
    id: 'tiara',
    title: { zh: '遇见缇娅拉', en: 'Meet Tiara', ja: 'ティアラとの出会い' },
    description: { zh: '18岁的转生者缇娅拉递来空白手札；她烧失的印痕能预知约10秒后的蚀变。', en: 'Tiara, an eighteen-year-old reincarnator, hands you a blank journal; her burned-away seal mark foresees blight about ten seconds ahead.', ja: '18歳の転生者ティアラが白紙の手記を渡す。焼失した印痕で、約10秒先の蝕変を予知できるという。' },
  },
  {
    id: 'training',
    title: { zh: '结印训练', en: 'Seal training', ja: '印の訓練' },
    description: { zh: '手势是魔法语言，也仍是语言：练习把意图说清楚，再让咒式稳定成形。', en: 'Gestures are a magical language, but still a language: practise expressing intent before shaping a stable spell.', ja: '手振りは魔法の言語であり、言語であることに変わりはない。意図を伝える練習をしてから術式を安定させる。' },
  },
  {
    id: 'purify',
    title: { zh: '初次净化', en: 'First purification', ja: '初めての浄化' },
    description: { zh: '第一次净化面对的是失控源质而非敌人，引导它归位并观察修复度变化。', en: 'Your first purification faces runaway essence, not an enemy; guide it back into place and watch restoration rise.', ja: '最初の浄化で向き合うのは敵ではなく暴走した源質。本来の場所へ導き、修復度の変化を確かめる。' },
  },
  {
    id: 'coin',
    title: { zh: '第一枚星币', en: 'First star coin', ja: '初めての星貨' },
    description: { zh: '领取净化报酬，星币可在三条街的商店使用。', en: 'Collect the purification reward; star coins are accepted by every shop.', ja: '浄化の報酬を受け取る。星貨は各店で使える。' },
  },
  {
    id: 'shop',
    title: { zh: '东街商店', en: 'East Street shop', ja: '東街の店' },
    description: { zh: '查看商品、Anima 价格修正与库存。', en: 'Inspect goods, Anima price modifiers and your inventory.', ja: '商品、アニマによる価格補正、所持品を確認する。' },
  },
  {
    id: 'gate',
    title: { zh: '开启自由探索', en: 'Open the city', ja: '自由探索の開始' },
    description: { zh: '穿过城门，东区及后续章节将在城市中开放。', en: 'Pass the gate; the east district and later chapters await.', ja: '城門をくぐり、東区とその先の章へ進む。' },
  },
];

export interface CharacterDef {
  id: CharacterId;
  name: LocalizedText;
  color: number;
  position: { x: number; z: number };
  role: LocalizedText;
  /** 缇娅拉的跟随距离（米）；非跟随角色不设置。 */
  followDistance?: number;
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 'tiara', name: { zh: '缇娅拉', en: 'Tiara', ja: 'ティアラ' }, color: 0x8fd8ff,
    position: { x: 2, z: 2 }, followDistance: 2,
    role: { zh: '18岁转生者，也是玩家的搭档；印痕已经烧失，能预知约10秒后的蚀变，并把空白手札交给玩家。', en: 'An eighteen-year-old reincarnator and the player’s partner; her burned-away mark foresees blight about ten seconds ahead, and she gives the player a blank journal.', ja: '18歳の転生者で主人公の相棒。印痕は焼失したが約10秒先の蝕変を予知でき、白紙の手記を主人公に渡す。' },
  },
  {
    id: 'qilian', name: { zh: '祁连', en: 'Qilian', ja: 'チーリェン' }, color: 0xff9a62,
    position: { x: 66, z: -62 },
    role: { zh: '20岁的第二转生者，专精焰印；起初只是看客，最终主动留下断后。', en: 'A twenty-year-old second reincarnator specialising in fire seals; he begins as a bystander and finally chooses to hold the rear.', ja: '20歳の第二転生者で火炎印の使い手。初めは傍観者だが、終盤では自らしんがりを務める。' },
  },
  {
    id: 'liesel', name: { zh: '莉泽尔', en: 'Liesel', ja: 'リーゼル' }, color: 0xb9a2ff,
    position: { x: -68, z: 68 },
    role: { zh: '巡守队长，专精岩印，负责疏散市民、封闭道路并守住安全边界。', en: 'The patrol captain and a rock-seal specialist, responsible for evacuations, road closures and safe boundaries.', ja: '巡守隊長で岩石印の使い手。市民の避難、道路封鎖、安全境界の守備を担当する。' },
  },
  {
    id: 'finn', name: { zh: '菲恩', en: 'Finn', ja: 'フィン' }, color: 0x8ce6ad,
    position: { x: -68, z: -68 },
    role: { zh: '研究灵脉反噬的学者，专精生印，负责定位核心并解读源质节律。', en: 'A ley-line scholar specialising in life seals, responsible for locating the core and reading essence rhythms.', ja: '霊脈の反噬を研究する学者で生命印の使い手。コアの特定と源質の律動の解読を担当する。' },
  },
  {
    id: 'dommie', name: { zh: '多米', en: 'Dommie', ja: 'ドミー' }, color: 0xffd66e,
    position: { x: 0, z: 0 },
    role: { zh: '少年见习守印人，专精风印，负责在队伍之间传信并引导玩家前进。', en: 'A young apprentice Warden specialising in wind seals, carrying messages between the team and guiding the player onward.', ja: '少年の見習い印守りで旋風印の使い手。仲間への伝言と主人公の誘導を担当する。' },
  },
];

export interface StoryEventDef {
  id: string;
  chapter: Chapter;
  district: StoryDistrictId;
  position: { x: number; z: number };
  requiredSpell: ElementId | null;
  repair: number;
  title: LocalizedText;
  /** 每段关键台词为 3–5 句；尾声的隐藏附句单独追加。 */
  lines: LocalizedLines;
}

export const CHAPTER_EVENTS: readonly StoryEventDef[] = [
  {
    id: 'east-frozen-fountain', chapter: 1, district: 'east', position: { x: 60, z: -60 }, requiredSpell: 'fire', repair: 10,
    title: { zh: '冻结喷泉', en: 'The frozen fountain', ja: '凍った噴水' },
    lines: {
      zh: ['东区的喷泉在一瞬间冻成了灰蓝色。', '缇娅拉按住灼痛的烧失印痕：大约十秒后，冰壳还会再次扩张。', '祁连：又一个。你用焰印融开冰壳，我来守住退路。', '冰层退去后，池底露出一点微弱的青光。'],
      en: ['The eastern fountain turns grey-blue with ice in an instant.', 'Tiara touches her burned-away mark: in about ten seconds, the ice will spread again.', 'Qilian: Another one. Melt the shell with a fire seal; I will guard our retreat.', 'As the ice recedes, a faint cyan light appears at the bottom.'],
      ja: ['東区の噴水が一瞬で青灰色に凍りついた。', 'ティアラは焼失した印痕の痛みに触れる。あと約10秒で、再び氷が広がる。', 'チーリェン：またか。火炎印で氷を溶かせ。退路は俺が守る。', '氷が退くと、池の底にかすかな青い光が現れた。'],
    },
  },
  {
    id: 'east-burning-bookstore', chapter: 1, district: 'east', position: { x: 96, z: -78 }, requiredSpell: 'frost', repair: 10,
    title: { zh: '燃烧旧书店', en: 'The burning bookshop', ja: '燃える古書店' },
    lines: {
      zh: ['旧书店的窗页在无风处燃起冷火。', '缇娅拉：那些手札还没被记录下来，不能让它烧完。', '莉泽尔：我疏散市民并用岩印封住邻街，你用霜印压住火根。', '冷火熄灭，焦黑书脊上浮出相同的陌生印痕。'],
      en: ['Cold fire catches inside the old bookshop despite the still air.', 'Tiara: Those journals were never copied. We cannot lose them.', 'Liesel: I will evacuate the citizens and seal the next street with rock; use frost on the fire’s root.', 'The flames die, revealing the same unknown mark on every scorched spine.'],
      ja: ['風のない古書店で、冷たい炎が窓の頁に燃え上がる。', 'ティアラ：まだ記録していない手記よ。失うわけにはいかない。', 'リーゼル：市民を避難させ、隣街を岩石印で封鎖する。あなたは氷霜印で火元を抑えて。', '炎が消えると、焦げた背表紙に同じ未知の印痕が浮かんだ。'],
    },
  },
  {
    id: 'east-rampant-trees', chapter: 1, district: 'east', position: { x: 72, z: -108 }, requiredSpell: 'life', repair: 10,
    title: { zh: '疯长行道树', en: 'The rampant street trees', ja: '暴走する街路樹' },
    lines: {
      zh: ['行道树越过街格，根须封住了东区最后的出口。', '菲恩：别砍根，它们被灵脉噪声惊醒了，生印能让它们重新安定。', '你用生命印安抚枝叶，道路重新露出原来的颜色。', '三处节点同时亮起，一张隐藏在城市地下的灵脉图被揭示。'],
      en: ['Street trees burst across the blocks, their roots sealing the last eastern exit.', 'Finn: Do not cut the roots. Ley noise startled them; a life seal can settle them again.', 'Your life seal calms the branches and the road regains its colour.', 'Three nodes answer together, revealing a ley map beneath the city.'],
      ja: ['街路樹が街区を越えて伸び、根が東区の最後の出口を塞ぐ。', 'フィン：根を切らないで。霊脈の雑音に驚いただけだ。生命印なら落ち着かせられる。', '生命の印が枝を鎮めると、道路は元の色を取り戻した。', '三つの節点が同時に灯り、街の地下に隠された霊脈図が現れる。'],
    },
  },
  {
    id: 'north-finn-explanation', chapter: 2, district: 'north', position: { x: -60, z: -60 }, requiredSpell: 'frost', repair: 20,
    title: { zh: '北区封线', en: 'The northern boundary', ja: '北区の封鎖線' },
    lines: {
      zh: ['菲恩：北区不是被冰封，而是灵脉反噬让时间失去了节律。', '缇娅拉在界碑前止步：烧失的印痕开始灼痛，反噬将在约十秒后越过这里。', '你独自越过界碑支援市民，祁连则守住外侧阻断扩散。', '霜印落下后，停滞的钟针终于向前走了一格。'],
      en: ['Finn: The north is not frozen; ley-line backlash has knocked time out of rhythm.', 'Tiara stops at the boundary: her burned-away mark hurts, and the backlash will cross in about ten seconds.', 'You cross alone to aid the citizens while Qilian holds the outer line against the spread.', 'When your frost seal lands, the stalled clock hand finally advances.'],
      ja: ['フィン：北区は凍ったのではなく、霊脈の反噬で時間の律動が乱れたんだ。', 'ティアラは境碑の前で立ち止まる。焼失した印痕が痛む。約10秒で反噬がここを越える。', 'あなたは一人で市民の援護に入り、チーリェンは外側で拡大を食い止める。', '氷霜の印が落ちると、止まっていた時計の針が一つ進んだ。'],
    },
  },
  {
    id: 'north-inverted-seal', chapter: 2, district: 'north', position: { x: -96, z: -78 }, requiredSpell: 'life', repair: 20,
    title: { zh: '逆位之印', en: 'The inverted seal', ja: '逆位の印' },
    lines: {
      zh: ['缇娅拉：印痕不是伤口，而是一枚被反向书写的封印。', '她在空白手札中抄下档案：前代守印人并非离城，而是在完成封印前失踪。', '缇娅拉点出倒转的印位：这就是逆位之印，它正把城市生命力引向深处。', '你修正节点后，失踪者留下的坐标指向中央核心。'],
      en: ['Tiara: The mark is not a wound but a seal written in reverse.', 'She copies the archive into her blank journal: the previous Warden vanished before completing the seal, not after leaving the city.', 'Tiara points out the inverted positions: this is the inverted seal, drawing the city’s vitality into the depths.', 'Once you restore the node, the missing Warden’s coordinates point to the central core.'],
      ja: ['ティアラ：印痕は傷ではなく、逆向きに書かれた封印よ。', '彼女は白紙の手記に記録を写す。先代の印守りは街を出たのではなく、封印の完成前に失踪した。', 'ティアラは反転した印位を指す。これが逆位の印。街の生命力を深部へ流している。', '節点を修復すると、失踪者の座標は中央コアを示した。'],
    },
  },
  {
    id: 'north-dommie-message', chapter: 2, district: 'north', position: { x: -72, z: -108 }, requiredSpell: 'thunder', repair: 20,
    title: { zh: '多米的核心消息', en: 'Dommie’s core message', ja: 'ドミーのコア通信' },
    lines: {
      zh: ['雷鸣印接通旧线路，多米以风印把中央核心的记录送到北区广播柱。', '多米：中央核心的封印松动了，但三源质仍能逆转蚀变。', '前代把最后一段控制权留给了下一位能够结印的人。', '消息送达后，多米继续引导众人前往中央，大门的三重锁逐一解除。'],
      en: ['A thunder seal wakes the old lines, and Dommie uses a wind seal to carry the central core’s recording to the northern relay.', 'Dommie: The central core seal has come loose, but the three essences can still reverse the blight.', 'The previous Warden reserved the last control key for the next person able to weave a seal.', 'After delivering the message, Dommie guides everyone centralward as the gate’s three locks release.'],
      ja: ['雷鳴印が旧回線をつなぎ、ドミーは旋風印で中央コアの記録を北区の中継柱へ届ける。', 'ドミー：中央コアの封印が緩んでいる。でも三源質なら蝕変を逆転できる。', '先代は最後の制御鍵を、印を結べる次の者に残していた。', '伝言を届けたドミーが皆を中央へ導くと、門の三重錠が順に解かれた。'],
    },
  },
  {
    id: 'central-simultaneous-blight', chapter: 3, district: 'central', position: { x: 0, z: -42 }, requiredSpell: 'frost', repair: 34,
    title: { zh: '三区同蚀', en: 'Three districts blighted', ja: '三区同時蝕変' },
    lines: {
      zh: ['中央广场的三条分区同时蚀变，城市核心开始下沉。', '莉泽尔以岩印封路并疏散市民，祁连用焰印开路后转身断后。', '菲恩以生印定位核心，多米用风印在各区传信并为你引路。', '缇娅拉没有印痕，仍徒手按住第三印位，为你留出进入中心的路径。', '五人各司其职，同步崩塌第一次停了下来。'],
      en: ['All three central sectors blight at once and the city core begins to sink.', 'Liesel closes roads with rock seals and evacuates citizens while Qilian opens a path with fire, then turns to hold the rear.', 'Finn locates the core with a life seal as Dommie carries messages by wind and guides you forward.', 'Though Tiara has no seal mark, she presses her bare hand against the third seal position, keeping your route to the centre open.', 'With all five fulfilling their roles, the simultaneous collapse stops for the first time.'],
      ja: ['中央広場の三区が同時に蝕変し、街のコアが沈み始める。', 'リーゼルは岩石印で道路を封鎖して市民を避難させ、チーリェンは火炎印で道を開いてからしんがりへ回る。', 'フィンは生命印でコアを特定し、ドミーは旋風印で各地に伝言を送り、あなたを導く。', '印痕を持たないティアラは、素手で第三印位を押さえ、中心への道をつなぐ。', '五人がそれぞれの役目を果たし、同時崩壊が初めて止まった。'],
    },
  },
  {
    id: 'central-three-resonance', chapter: 3, district: 'central', position: { x: 42, z: 0 }, requiredSpell: 'life', repair: 33,
    title: { zh: '三源质共鸣', en: 'Resonance of three essences', ja: '三源質の共鳴' },
    lines: {
      zh: ['霜、焰、生三种源质分别落入核心的三个凹槽。', '菲恩：不要压制它们，让三种节律找到共同间隔。', '多米以风印送出统一起拍，缇娅拉则从手札上逐拍念给众人听。', '三源质在你的掌间共鸣，逆位之印第一次转为正向。'],
      en: ['Frost, fire and life settle into the three recesses of the core.', 'Finn: Do not suppress them; let their rhythms find a common interval.', 'Dommie sends the shared beat by wind seal while Tiara reads it aloud from her journal.', 'The three essences resonate between your palms, turning the inverted seal upright for the first time.'],
      ja: ['氷霜、火炎、生命の三源質がコアの三つの窪みに収まる。', 'フィン：抑えないで。三つの律動に共通の間隔を見つけさせて。', 'ドミーが旋風印で共通の拍を送り、ティアラは手記を読みながら皆に唱える。', '三源質が掌の間で共鳴し、逆位の印が初めて正位へ反転した。'],
    },
  },
  {
    id: 'central-city-warmth', chapter: 3, district: 'central', position: { x: 0, z: 42 }, requiredSpell: 'fire', repair: 33,
    title: { zh: '城市回暖', en: 'The city warms', ja: '街に戻る温もり' },
    lines: {
      zh: ['最后一枚焰印点亮核心，褪色沿着街道迅速退去。', '莉泽尔解除岩印路障，祁连则守到最后一位市民离开才撤下断后位置。', '菲恩确认灵脉回流，多米以风信送出平安消息，缇娅拉记下新生的印形。', '市民重新走上街头，整座城在掌心余温中回暖。'],
      en: ['The final fire seal lights the core and colour rushes back along the streets.', 'Liesel releases the rock barricades, while Qilian holds the rear until the last citizen is clear.', 'Finn confirms the returning ley flow, Dommie sends an all-clear on the wind, and Tiara records the newborn seal.', 'Citizens fill the streets, and the whole city warms in the afterglow of your palms.'],
      ja: ['最後の火炎印がコアを灯し、街路に沿って色が戻っていく。', 'リーゼルが岩石印の障壁を解き、チーリェンは最後の市民が離れるまでしんがりを守る。', 'フィンは霊脈の還流を確認し、ドミーは風の便りで無事を知らせ、ティアラは新しい印形を記録する。', '市民が通りへ戻り、掌の余温の中で街全体が温もりを取り戻した。'],
    },
  },
];

export const EPILOGUE_EVENT: StoryEventDef = {
  id: 'epilogue-tiara-codex', chapter: 4, district: 'central', position: { x: 4, z: 4 }, requiredSpell: null, repair: 0,
  title: { zh: '尾声：缇娅拉的印谱', en: 'Epilogue: Tiara’s codex', ja: '終章：ティアラの印譜' },
  lines: {
    zh: ['天亮前，缇娅拉坐在重开的旧书店里，写下空白手札的第一页。', '她把三源质共鸣的节拍、每一次净化与失踪者的坐标都逐一记下。', '第一页原本空白的位置上，她画下了你在城门前无意识做出的手势。', '缇娅拉合上手札：这一次，城市会记得它的守印人。'],
    en: ['Before dawn, Tiara sits in the reopened bookshop and writes page one of the once-blank codex.', 'She records the threefold rhythm, every purification and the missing Warden’s coordinates.', 'In the space that had been blank on page one, she draws the gesture you made unconsciously at the city gate.', 'Tiara closes the codex: this time, the city will remember its Warden.'],
    ja: ['夜明け前、ティアラは再開した古書店で、白紙だった手記の第一頁を書き始める。', '三源質の拍子、すべての浄化、失踪者の座標を一つずつ記した。', '第一頁の白紙だった場所に、城門であなたが無意識に作った手の形を描く。', 'ティアラは手記を閉じた。今度こそ、街は印守りを忘れない。'],
  },
};

export const HIDDEN_EASTER_EGG_LINE: LocalizedText = {
  zh: '缇娅拉停顿了一下：……你也会那个手势。',
  en: 'Tiara pauses: ...You know that gesture too.',
  ja: 'ティアラは少し言葉を止めた。……あなたも、その手の形を。',
};

/** 尾声根据 Anima 追加的市民态度；普通好感只播放基础尾声。 */
export const ANIMA_EPILOGUE_LINES: { high: LocalizedText; low: LocalizedText } = {
  high: {
    zh: '窗外，市民自发留下灯与花，打开家门迎接他们的守印人。',
    en: 'Outside, citizens leave lamps and flowers, opening their homes to welcome their trusted Warden.',
    ja: '窓の外では、市民が灯りと花を供え、信頼する印守りを家へ迎え入れる。',
  },
  low: {
    zh: '窗外，市民握紧护符并退到门后，仍警惕地避开你的目光。',
    en: 'Outside, citizens clutch their charms and withdraw behind doors, still watching you warily.',
    ja: '窓の外で、市民は護符を握って扉の陰へ下がり、今も警戒の視線を向ける。',
  },
};

export interface ShopItemDef {
  id: ShopItemId;
  shop: ShopId;
  name: LocalizedText;
  description: LocalizedText;
  price: number;
  kind: 'tool' | 'cosmetic' | 'gift' | 'repair-voucher' | 'chapter-unlock';
  repair?: number;
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  { id: 'focus-charm', shop: 'east', price: 20, kind: 'tool', name: { zh: '凝神符', en: 'Focus charm', ja: '凝神符' }, description: { zh: '激活后 60 秒内，目标咒式的 stepWindowMs 增加 300。', en: 'For 60 seconds after activation, adds 300 to the target spell’s stepWindowMs.', ja: '発動後60秒間、対象術式の stepWindowMs を300増やす。' } },
  { id: 'reveal-powder', shop: 'east', price: 30, kind: 'tool', name: { zh: '显印粉', en: 'Revealing powder', ja: '顕印粉' }, description: { zh: '让附近隐藏的印痕短暂显形。', en: 'Briefly reveals hidden seal marks nearby.', ja: '近くに隠れた印痕を短時間だけ可視化する。' } },
  { id: 'resonance-calculator', shop: 'east', price: 90, kind: 'tool', name: { zh: '共鸣计算器', en: 'Resonance calculator', ja: '共鳴計算器' }, description: { zh: '记录三源质节拍，辅助判断共鸣时机。', en: 'Tracks essence rhythms to help time a resonance.', ja: '三源質の拍子を記録し、共鳴の間合いを示す。' } },
  { id: 'street-fashion', shop: 'north', price: 60, kind: 'cosmetic', name: { zh: '街行时装', en: 'Street fashion', ja: '街歩きの衣装' }, description: { zh: '一套不影响结印动作的北街时装。', en: 'A northern outfit cut to leave every seal gesture unhindered.', ja: '印の動きを妨げない北街の衣装。' } },
  { id: 'headwear', shop: 'north', price: 45, kind: 'cosmetic', name: { zh: '结印头饰', en: 'Sealweaver headpiece', ja: '結印の頭飾り' }, description: { zh: '以北区钟针为形制的纪念头饰。', en: 'A commemorative headpiece shaped like a northern clock hand.', ja: '北区の時計針を模した記念の頭飾り。' } },
  { id: 'journal-cover', shop: 'north', price: 25, kind: 'cosmetic', name: { zh: '手札封面', en: 'Journal cover', ja: '手記の表紙' }, description: { zh: '为个人手札换上印谱风格封面。', en: 'A codex-style cover for the player’s journal.', ja: '手持ちの手記を印譜風の表紙に換える。' } },
  { id: 'gift', shop: 'north', price: 15, kind: 'gift', name: { zh: '赠礼', en: 'Gift', ja: '贈り物' }, description: { zh: '送给同伴的小礼物，包装带有灵脉纹样。', en: 'A small companion gift wrapped in a ley-line pattern.', ja: '霊脈模様の包装をした仲間への贈り物。' } },
  { id: 'repair-voucher-small', shop: 'central', price: 60, kind: 'repair-voucher', repair: 10, name: { zh: '小幅修复券', en: 'Small restoration voucher', ja: '小幅修復券' }, description: { zh: '投入已开放分区，增加 10 点修复度。', en: 'Adds 10 restoration to an unlocked district.', ja: '開放済み地区の修復度を10上げる。' } },
  { id: 'repair-voucher-medium', shop: 'central', price: 150, kind: 'repair-voucher', repair: 30, name: { zh: '中幅修复券', en: 'Medium restoration voucher', ja: '中幅修復券' }, description: { zh: '投入已开放分区，增加 30 点修复度。', en: 'Adds 30 restoration to an unlocked district.', ja: '開放済み地区の修復度を30上げる。' } },
  { id: 'repair-voucher-large', shop: 'central', price: 300, kind: 'repair-voucher', repair: 60, name: { zh: '大幅修复券', en: 'Large restoration voucher', ja: '大幅修復券' }, description: { zh: '投入已开放分区，增加 60 点修复度。', en: 'Adds 60 restoration to an unlocked district.', ja: '開放済み地区の修復度を60上げる。' } },
  { id: 'codex-fragment', shop: 'central', price: 40, kind: 'tool', name: { zh: '印谱残页', en: 'Codex fragment', ja: '印譜の残頁' }, description: { zh: '前代印谱的残页，记录一段城市旧史。', en: 'A predecessor’s fragment recording a piece of the city’s old history.', ja: '街の古い歴史を記した先代印譜の残頁。' } },
  { id: 'chapter-unlock', shop: 'central', price: 180, kind: 'chapter-unlock', name: { zh: '章节解锁', en: 'Chapter unlock', ja: '章の解放' }, description: { zh: '使用后开放下一章；已开放区域不会重新锁定。', en: 'Use to open the next chapter; unlocked districts never lock again.', ja: '使用すると次の章を開放する。開放済み地区は再び閉じない。' } },
];

export interface ShopDef {
  id: ShopId;
  name: LocalizedText;
  description: LocalizedText;
  itemIds: readonly ShopItemId[];
}

export const SHOPS: readonly ShopDef[] = [
  { id: 'east', name: { zh: '东街印具铺', en: 'East Street Sealworks', ja: '東街の印具店' }, description: { zh: '凝神、显印与共鸣工具。', en: 'Tools for focus, revelation and resonance.', ja: '凝神・顕印・共鳴の道具店。' }, itemIds: ['focus-charm', 'reveal-powder', 'resonance-calculator'] },
  { id: 'north', name: { zh: '北街衣橱', en: 'North Street Atelier', ja: '北街のアトリエ' }, description: { zh: '时装、头饰、手札与赠礼。', en: 'Outfits, headwear, journals and gifts.', ja: '衣装・頭飾り・手記・贈り物の店。' }, itemIds: ['street-fashion', 'headwear', 'journal-cover', 'gift'] },
  { id: 'central', name: { zh: '中央修复所', en: 'Central Restoration Bureau', ja: '中央修復局' }, description: { zh: '修复券、残页与章节解锁。', en: 'Restoration vouchers, fragments and chapter unlocks.', ja: '修復券・残頁・章解放を扱う。' }, itemIds: ['repair-voucher-small', 'repair-voucher-medium', 'repair-voucher-large', 'codex-fragment', 'chapter-unlock'] },
];

export interface PrologueState {
  /** 下一步下标，7 表示序章结束。 */
  index: number;
  completed: PrologueStepId[];
  skipped: PrologueStepId[];
  freeExplore: boolean;
}

export interface QuestState {
  chapter: Chapter;
  repair: Record<StoryDistrictId, number>;
  completedEvents: string[];
  unlockedDistricts: StoryDistrictId[];
  hiddenEasterEgg: boolean;
}

export interface ActiveFocusCharm {
  targetElement: ElementId;
  startedAt: number;
  expiresAt: number;
}

export type Inventory = Partial<Record<ShopItemId, number>>;
export interface ShopState {
  inventory: Inventory;
  activeFocusCharm: ActiveFocusCharm | null;
}

export interface StoryState {
  prologue: PrologueState;
  quest: QuestState;
  coins: number;
  anima: number;
  shop: ShopState;
}

export function localize(text: LocalizedText, language: Language): string {
  return text[language] ?? text.en;
}

/** 返回副本；尾声会依次追加 Anima 分支与隐藏附句。 */
export function eventDialogue(event: StoryEventDef, language: Language, hiddenEasterEgg = false, anima = 0): string[] {
  const lines = [...(event.lines[language] ?? event.lines.en)];
  if (event.id === EPILOGUE_EVENT.id) {
    const branch = anima >= HIGH_ANIMA_THRESHOLD ? ANIMA_EPILOGUE_LINES.high : anima < 0 ? ANIMA_EPILOGUE_LINES.low : null;
    if (branch) lines.push(localize(branch, language));
    if (hiddenEasterEgg) lines.push(localize(HIDDEN_EASTER_EGG_LINE, language));
  }
  return lines;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function isPrologueStep(value: unknown): value is PrologueStepId {
  return typeof value === 'string' && PROLOGUE_STEPS.some((step) => step.id === value);
}

function isDistrict(value: unknown): value is StoryDistrictId {
  return typeof value === 'string' && DISTRICT_ORDER.includes(value as StoryDistrictId);
}

function isElement(value: unknown): value is ElementId {
  return typeof value === 'string' && ELEMENTS.some((spell) => spell.id === value);
}

function isChapter(value: unknown): value is Chapter {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function defaultPrologue(): PrologueState {
  return { index: 0, completed: [], skipped: [], freeExplore: false };
}

function defaultQuest(): QuestState {
  return { chapter: 1, repair: { east: 0, north: 0, central: 0 }, completedEvents: [], unlockedDistricts: ['east'], hiddenEasterEgg: false };
}

function defaultShop(): ShopState {
  return { inventory: {}, activeFocusCharm: null };
}

function defaultStory(): StoryState {
  return { prologue: defaultPrologue(), quest: defaultQuest(), coins: 0, anima: 0, shop: defaultShop() };
}

function uniqueValidIds(value: unknown, valid: (id: unknown) => boolean): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && valid(id)))];
}

function normalizePrologue(raw: unknown): PrologueState {
  if (!isObject(raw)) return defaultPrologue();
  const index = finiteInt(raw.index, 0, 0, PROLOGUE_STEPS.length);
  const allowed = new Set(PROLOGUE_STEPS.slice(0, index).map((step) => step.id));
  const completed = uniqueValidIds(raw.completed, isPrologueStep).filter((id): id is PrologueStepId => isPrologueStep(id) && allowed.has(id));
  const done = new Set(completed);
  const skipped = uniqueValidIds(raw.skipped, (id) => isPrologueStep(id) && !done.has(id as PrologueStepId))
    .filter((id): id is PrologueStepId => isPrologueStep(id) && allowed.has(id));
  return { index, completed, skipped, freeExplore: index === PROLOGUE_STEPS.length };
}

/** 阈值只负责前进和开放；存档中的章节 / 区域不会被较低修复度反向锁回。 */
function applyThresholds(quest: QuestState): void {
  if (quest.repair.east >= CHAPTER_THRESHOLDS.east) quest.chapter = Math.max(quest.chapter, 2) as Chapter;
  if (quest.repair.north >= CHAPTER_THRESHOLDS.north) quest.chapter = Math.max(quest.chapter, 3) as Chapter;
  if (quest.repair.central >= CHAPTER_THRESHOLDS.central) quest.chapter = Math.max(quest.chapter, 4) as Chapter;
  const unlocked = new Set(quest.unlockedDistricts);
  unlocked.add('east');
  if (quest.chapter >= 2 || quest.repair.east >= CHAPTER_THRESHOLDS.east) unlocked.add('north');
  if (quest.chapter >= 3 || quest.repair.north >= CHAPTER_THRESHOLDS.north) unlocked.add('central');
  quest.unlockedDistricts = DISTRICT_ORDER.filter((id) => unlocked.has(id));
}

function normalizeQuest(raw: unknown): QuestState {
  if (!isObject(raw)) return defaultQuest();
  const repair = isObject(raw.repair) ? raw.repair : {};
  const quest: QuestState = {
    chapter: isChapter(raw.chapter) ? raw.chapter : 1,
    repair: {
      east: finiteInt(repair.east, 0, 0, 100),
      north: finiteInt(repair.north, 0, 0, 100),
      central: finiteInt(repair.central, 0, 0, 100),
    },
    completedEvents: uniqueValidIds(raw.completedEvents, (id) => CHAPTER_EVENTS.some((event) => event.id === id)),
    unlockedDistricts: uniqueValidIds(raw.unlockedDistricts, isDistrict).filter((id): id is StoryDistrictId => isDistrict(id)),
    hiddenEasterEgg: raw.hiddenEasterEgg === true,
  };
  applyThresholds(quest);
  return quest;
}

function normalizeShop(raw: unknown): ShopState {
  if (!isObject(raw)) return defaultShop();
  const source = isObject(raw.inventory) ? raw.inventory : {};
  const inventory: Inventory = {};
  for (const item of SHOP_ITEMS) {
    const count = source[item.id];
    if (typeof count === 'number' && Number.isFinite(count) && count > 0) inventory[item.id] = Math.floor(count);
  }
  let activeFocusCharm: ActiveFocusCharm | null = null;
  const focus = raw.activeFocusCharm;
  if (isObject(focus) && isElement(focus.targetElement)
      && typeof focus.startedAt === 'number' && Number.isFinite(focus.startedAt)
      && typeof focus.expiresAt === 'number' && Number.isFinite(focus.expiresAt)
      && focus.expiresAt - focus.startedAt === FOCUS_CHARM_DURATION_MS) {
    activeFocusCharm = { targetElement: focus.targetElement, startedAt: focus.startedAt, expiresAt: focus.expiresAt };
  }
  return { inventory, activeFocusCharm };
}

function defaultStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    return typeof storage === 'undefined' ? null : storage;
  } catch {
    return null;
  }
}

function readJson(storage: StorageLike | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw === null || raw === '' ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizeCoins(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

function normalizeAnima(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 0;
}

export function loadStory(storage: StorageLike | null = defaultStorage()): StoryState {
  return {
    prologue: normalizePrologue(readJson(storage, STORY_STORAGE_KEYS.prologue)),
    quest: normalizeQuest(readJson(storage, STORY_STORAGE_KEYS.quest)),
    coins: normalizeCoins(readJson(storage, STORY_STORAGE_KEYS.coins)),
    anima: normalizeAnima(readJson(storage, STORY_STORAGE_KEYS.anima)),
    shop: normalizeShop(readJson(storage, STORY_STORAGE_KEYS.shop)),
  };
}

/** 五个键分别尝试写入；某一个失败不会阻止其它键保存。 */
export function saveStory(data: StoryState, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  const normalized: StoryState = {
    prologue: normalizePrologue(data.prologue),
    quest: normalizeQuest(data.quest),
    coins: normalizeCoins(data.coins),
    anima: normalizeAnima(data.anima),
    shop: normalizeShop(data.shop),
  };
  const values: [string, string][] = [
    [STORY_STORAGE_KEYS.prologue, JSON.stringify(normalized.prologue)],
    [STORY_STORAGE_KEYS.quest, JSON.stringify(normalized.quest)],
    [STORY_STORAGE_KEYS.coins, JSON.stringify(normalized.coins)],
    [STORY_STORAGE_KEYS.anima, JSON.stringify(normalized.anima)],
    [STORY_STORAGE_KEYS.shop, JSON.stringify(normalized.shop)],
  ];
  let ok = true;
  for (const [key, value] of values) {
    try { storage.setItem(key, value); } catch { ok = false; }
  }
  return ok;
}

function cloneStory(data: StoryState): StoryState {
  return {
    prologue: { ...data.prologue, completed: [...data.prologue.completed], skipped: [...data.prologue.skipped] },
    quest: {
      ...data.quest,
      repair: { ...data.quest.repair },
      completedEvents: [...data.quest.completedEvents],
      unlockedDistricts: [...data.quest.unlockedDistricts],
    },
    coins: data.coins,
    anima: data.anima,
    shop: {
      inventory: { ...data.shop.inventory },
      activeFocusCharm: data.shop.activeFocusCharm ? { ...data.shop.activeFocusCharm } : null,
    },
  };
}

export interface CurrentObjective {
  readonly kind: 'prologue' | 'event' | 'epilogue' | 'free-explore';
  readonly text: LocalizedText;
  readonly step: PrologueStepDef | null;
  readonly event: StoryEventDef | null;
}

const FREE_EXPLORATION_OBJECTIVE: LocalizedText = {
  zh: '自由探索：巡视已开放街区，净化残余蚀变。',
  en: 'Free exploration: patrol unlocked districts and purify any remaining blight.',
  ja: '自由探索：開放済み地区を巡り、残った蝕変を浄化する。',
};

export interface PrologueResult {
  code: 'ok' | 'unknown-step' | 'out-of-order' | 'already-complete';
  ok: boolean;
  index: number;
  current: PrologueStepId | null;
  freeExplore: boolean;
}

export interface ChapterEventResult {
  code: 'ok' | 'unknown-event' | 'already-completed' | 'chapter-locked' | 'district-locked' | 'wrong-spell';
  ok: boolean;
  eventId: string;
  chapter: Chapter;
  repair: number;
}

export interface EconomyResult {
  code: 'ok' | 'partial' | 'invalid-level' | 'invalid-amount';
  ok: boolean;
  coins: number;
  anima: number;
  coinsDelta: number;
  animaDelta: number;
}

export type PriceModifier = 'normal' | 'anima-discount' | 'anima-surcharge';
export interface PriceQuote {
  itemId: ShopItemId;
  basePrice: number;
  price: number;
  modifier: PriceModifier;
}

export interface PurchaseResult {
  code: 'ok' | 'unknown-item' | 'shop-locked' | 'insufficient-funds';
  ok: boolean;
  itemId: string;
  basePrice: number;
  price: number;
  modifier: PriceModifier;
  coins: number;
  quantity: number;
}

export interface FocusActivationResult {
  code: 'ok' | 'unknown-spell' | 'invalid-time' | 'missing-item' | 'focus-charm-active';
  ok: boolean;
  targetElement: ElementId | null;
  expiresAt: number;
  quantity: number;
}

export interface FocusBonusResult {
  code: 'ok' | 'unknown-spell' | 'invalid-time' | 'no-active-charm' | 'focus-charm-expired' | 'wrong-target';
  ok: boolean;
  bonusMs: number;
  baseStepWindowMs: number;
  stepWindowMs: number;
  remainingMs: number;
}

export interface VoucherResult {
  code: 'ok' | 'unknown-item' | 'not-repair-voucher' | 'missing-item' | 'unknown-district' | 'district-locked';
  ok: boolean;
  repairAdded: number;
  chapter: Chapter;
  repair: number;
  quantity: number;
}

export interface ChapterUnlockResult {
  code: 'ok' | 'missing-item' | 'chapter-maxed';
  ok: boolean;
  chapter: Chapter;
  quantity: number;
}

export interface CitizenModifiers {
  avoidPlayer: boolean;
  avoidanceDistance: number;
  speedMultiplier: number;
  interactionRadiusMultiplier: number;
}

export function citizenModifiers(anima: number): CitizenModifiers {
  const low = anima < 0;
  return {
    avoidPlayer: low,
    avoidanceDistance: low ? 6 : 0,
    speedMultiplier: low ? 1.35 : 1,
    interactionRadiusMultiplier: low ? 0.5 : 1,
  };
}

function priceWithAnima(basePrice: number, anima: number): { price: number; modifier: PriceModifier } {
  if (anima >= HIGH_ANIMA_THRESHOLD) return { price: Math.ceil(basePrice * 0.8), modifier: 'anima-discount' };
  if (anima < 0) return { price: Math.ceil(basePrice * 1.25), modifier: 'anima-surcharge' };
  return { price: basePrice, modifier: 'normal' };
}

function itemDef(id: string): ShopItemDef | undefined {
  return SHOP_ITEMS.find((item) => item.id === id);
}

export class SpellcraftStory {
  private data: StoryState;
  readonly storage: StorageLike | null;

  constructor(storage: StorageLike | null = defaultStorage()) {
    this.storage = storage;
    this.data = loadStory(storage);
  }

  snapshot(): StoryState { return cloneStory(this.data); }
  get prologue(): PrologueState { return cloneStory(this.data).prologue; }
  get quest(): QuestState { return cloneStory(this.data).quest; }
  get shop(): ShopState { return cloneStory(this.data).shop; }
  get coins(): number { return this.data.coins; }
  get anima(): number { return this.data.anima; }
  get chapter(): Chapter { return this.data.quest.chapter; }
  get currentPrologueStep(): PrologueStepId | null { return PROLOGUE_STEPS[this.data.prologue.index]?.id ?? null; }
  get freeExploration(): boolean { return this.data.prologue.freeExplore; }
  get hiddenEasterEgg(): boolean { return this.data.quest.hiddenEasterEgg; }
  get activeFocusCharm(): ActiveFocusCharm | null { return this.data.shop.activeFocusCharm ? { ...this.data.shop.activeFocusCharm } : null; }
  /** 当前可执行且尚未完成的三章事件；旧章节区域开放后仍可补完。 */
  get availableEvents(): readonly StoryEventDef[] {
    return CHAPTER_EVENTS.filter((event) => event.chapter <= this.data.quest.chapter
      && this.isDistrictUnlocked(event.district) && !this.data.quest.completedEvents.includes(event.id));
  }
  get currentObjective(): CurrentObjective {
    const step = PROLOGUE_STEPS[this.data.prologue.index];
    if (step) return { kind: 'prologue', text: step.description, step, event: null };
    if (this.data.quest.chapter === 4) return { kind: 'epilogue', text: EPILOGUE_EVENT.title, step: null, event: EPILOGUE_EVENT };
    const event = this.availableEvents[0];
    if (event) return { kind: 'event', text: event.title, step: null, event };
    return { kind: 'free-explore', text: FREE_EXPLORATION_OBJECTIVE, step: null, event: null };
  }

  save(): boolean { return saveStory(this.data, this.storage); }
  /** 新游戏：清空且仅清空五个新键，兼容教学键及其它宿主数据原样保留。 */
  reset(): boolean {
    this.data = defaultStory();
    if (!this.storage) return false;
    let ok = true;
    for (const key of Object.values(STORY_STORAGE_KEYS)) {
      try { this.storage.removeItem(key); } catch { ok = false; }
    }
    return ok;
  }
  itemCount(itemId: ShopItemId): number { return this.data.shop.inventory[itemId] ?? 0; }
  isDistrictUnlocked(district: StoryDistrictId): boolean { return this.data.quest.unlockedDistricts.includes(district); }

  completePrologueStep(stepId: PrologueStepId): PrologueResult { return this.advancePrologue(stepId, false); }
  skipPrologueStep(stepId: PrologueStepId): PrologueResult { return this.advancePrologue(stepId, true); }

  private advancePrologue(stepId: PrologueStepId, skip: boolean): PrologueResult {
    const prologue = this.data.prologue;
    const result = (code: PrologueResult['code']): PrologueResult => ({
      code, ok: code === 'ok', index: prologue.index, current: this.currentPrologueStep, freeExplore: prologue.freeExplore,
    });
    if (!isPrologueStep(stepId)) return result('unknown-step');
    if (prologue.freeExplore) return result('already-complete');
    if (stepId !== this.currentPrologueStep) return result('out-of-order');
    (skip ? prologue.skipped : prologue.completed).push(stepId);
    prologue.index++;
    if (prologue.index === PROLOGUE_STEPS.length) {
      prologue.freeExplore = true;
      // gate 只开放移动与商店；章节仍由修复阈值 / 章节解锁道具推进。
      this.data.quest.unlockedDistricts = [...DISTRICT_ORDER];
    }
    this.save();
    return result('ok');
  }

  completeEvent(eventId: string, spell: ElementId): ChapterEventResult {
    return this.completeChapterEvent(eventId, spell);
  }

  completeChapterEvent(eventId: string, spell: ElementId): ChapterEventResult {
    const event = CHAPTER_EVENTS.find((entry) => entry.id === eventId);
    const repair = event ? this.data.quest.repair[event.district] : 0;
    const result = (code: ChapterEventResult['code']): ChapterEventResult => ({
      code, ok: code === 'ok', eventId, chapter: this.data.quest.chapter, repair: event ? this.data.quest.repair[event.district] : repair,
    });
    if (!event || event.chapter === 4 || !event.requiredSpell) return result('unknown-event');
    if (this.data.quest.completedEvents.includes(event.id)) return result('already-completed');
    if (this.data.quest.chapter < event.chapter) return result('chapter-locked');
    if (!this.isDistrictUnlocked(event.district)) return result('district-locked');
    if (spell !== event.requiredSpell) return result('wrong-spell');
    this.data.quest.repair[event.district] = Math.min(100, this.data.quest.repair[event.district] + event.repair);
    this.data.quest.completedEvents.push(event.id);
    applyThresholds(this.data.quest);
    this.save();
    return result('ok');
  }

  purify(level: number, resonance = false): EconomyResult {
    if (!Number.isInteger(level) || level < 1 || level > PURIFY_COIN_REWARDS.length) return this.economyResult('invalid-level', 0, 0);
    const multiplier = resonance ? 2 : 1;
    const coins = PURIFY_COIN_REWARDS[level - 1] * multiplier;
    const anima = 1 * multiplier;
    this.data.coins += coins;
    this.data.anima += anima;
    this.save();
    return this.economyResult('ok', coins, anima);
  }

  rescueCitizen(): EconomyResult {
    this.data.coins += 5;
    this.data.anima += 3;
    this.save();
    return this.economyResult('ok', 5, 3);
  }

  overload(): EconomyResult {
    this.data.anima -= 5;
    this.save();
    return this.economyResult('ok', 0, -5);
  }

  /** 主流程补发 / 扣除星币；负值扣除不会超过现有余额。 */
  addCoins(amount: number): EconomyResult {
    if (!Number.isFinite(amount) || Math.trunc(amount) === 0) return this.economyResult('invalid-amount', 0, 0);
    const requested = Math.trunc(amount);
    const deducted = requested < 0 ? Math.min(this.data.coins, -requested) : 0;
    const delta = requested < 0 ? (deducted === 0 ? 0 : -deducted) : requested;
    this.data.coins += delta;
    this.save();
    return this.economyResult(delta === requested ? 'ok' : 'partial', delta, 0);
  }

  /** 罚款最多扣到 0；余额不足时实际扣除 charged，并返回 partial。 */
  patrolFine(amount: number): EconomyResult & { charged: number } {
    if (!Number.isFinite(amount) || amount <= 0) return { ...this.economyResult('invalid-amount', 0, 0), charged: 0 };
    const requested = Math.max(1, Math.floor(amount));
    const charged = Math.min(this.data.coins, requested);
    this.data.coins -= charged;
    if (charged > 0) this.save();
    return { ...this.economyResult(charged === requested ? 'ok' : 'partial', -charged, 0), charged };
  }

  private economyResult(code: EconomyResult['code'], coinsDelta: number, animaDelta: number): EconomyResult {
    return { code, ok: code === 'ok' || code === 'partial', coins: this.data.coins, anima: this.data.anima, coinsDelta, animaDelta };
  }

  quotePrice(itemId: string): PriceQuote | null {
    const item = itemDef(itemId);
    if (!item) return null;
    return { itemId: item.id, basePrice: item.price, ...priceWithAnima(item.price, this.data.anima) };
  }

  purchase(itemId: string): PurchaseResult { return this.buyItem(itemId); }

  buyItem(itemId: string): PurchaseResult {
    const item = itemDef(itemId);
    const result = (code: PurchaseResult['code'], quote: PriceQuote | null): PurchaseResult => ({
      code, ok: code === 'ok', itemId, basePrice: quote?.basePrice ?? 0, price: quote?.price ?? 0,
      modifier: quote?.modifier ?? 'normal', coins: this.data.coins,
      quantity: item ? this.itemCount(item.id) : 0,
    });
    if (!item) return result('unknown-item', null);
    const quote = this.quotePrice(item.id)!;
    if (!this.isDistrictUnlocked(item.shop)) return result('shop-locked', quote);
    if (this.data.coins < quote.price) return result('insufficient-funds', quote);
    this.data.coins -= quote.price;
    this.data.shop.inventory[item.id] = this.itemCount(item.id) + 1;
    this.save();
    return result('ok', quote);
  }

  activateFocusCharm(targetElement: string, now = Date.now()): FocusActivationResult {
    const spell = ELEMENTS.find((entry) => entry.id === targetElement);
    const result = (code: FocusActivationResult['code']): FocusActivationResult => ({
      code, ok: code === 'ok', targetElement: spell?.id ?? null,
      expiresAt: this.data.shop.activeFocusCharm?.expiresAt ?? 0, quantity: this.itemCount('focus-charm'),
    });
    if (!spell) return result('unknown-spell');
    if (!Number.isFinite(now)) return result('invalid-time');
    const active = this.data.shop.activeFocusCharm;
    if (active && now < active.expiresAt) return result('focus-charm-active');
    if (this.itemCount('focus-charm') < 1) return result('missing-item');
    this.data.shop.inventory['focus-charm'] = this.itemCount('focus-charm') - 1;
    if (this.data.shop.inventory['focus-charm'] === 0) delete this.data.shop.inventory['focus-charm'];
    this.data.shop.activeFocusCharm = { targetElement: spell.id, startedAt: now, expiresAt: now + FOCUS_CHARM_DURATION_MS };
    this.save();
    return result('ok');
  }

  /** 凝神符只加成激活时选中的元素；到期时刻（含）不再提供加成。 */
  focusCharmBonus(targetElement: string, now = Date.now()): FocusBonusResult {
    const spell = ELEMENTS.find((entry) => entry.id === targetElement);
    const base = spell?.stepWindowMs ?? 0;
    const result = (code: FocusBonusResult['code'], bonusMs = 0, remainingMs = 0): FocusBonusResult => ({
      code, ok: code === 'ok', bonusMs, baseStepWindowMs: base, stepWindowMs: base + bonusMs, remainingMs,
    });
    if (!spell) return result('unknown-spell');
    if (!Number.isFinite(now)) return result('invalid-time');
    const active = this.data.shop.activeFocusCharm;
    if (!active) return result('no-active-charm');
    if (now < active.startedAt) return result('invalid-time');
    if (now >= active.expiresAt) return result('focus-charm-expired');
    if (active.targetElement !== spell.id) return result('wrong-target');
    return result('ok', FOCUS_CHARM_STEP_BONUS_MS, active.expiresAt - now);
  }

  useRepair(itemId: string, district: string): VoucherResult {
    return this.useRepairVoucher(itemId, district);
  }

  useRepairVoucher(itemId: string, district: string): VoucherResult {
    const item = itemDef(itemId);
    const validDistrict = isDistrict(district) ? district : null;
    const result = (code: VoucherResult['code'], repairAdded = 0): VoucherResult => ({
      code, ok: code === 'ok', repairAdded, chapter: this.data.quest.chapter,
      repair: validDistrict ? this.data.quest.repair[validDistrict] : 0,
      quantity: item ? this.itemCount(item.id) : 0,
    });
    if (!item) return result('unknown-item');
    if (item.kind !== 'repair-voucher' || !item.repair) return result('not-repair-voucher');
    if (!validDistrict) return result('unknown-district');
    if (!this.isDistrictUnlocked(validDistrict)) return result('district-locked');
    if (this.itemCount(item.id) < 1) return result('missing-item');
    const before = this.data.quest.repair[validDistrict];
    const after = Math.min(100, before + item.repair);
    this.data.quest.repair[validDistrict] = after;
    this.data.shop.inventory[item.id] = this.itemCount(item.id) - 1;
    if (this.data.shop.inventory[item.id] === 0) delete this.data.shop.inventory[item.id];
    applyThresholds(this.data.quest);
    this.save();
    const applied = result('ok', after - before);
    return { ...applied, repair: after };
  }

  useChapterUnlock(): ChapterUnlockResult {
    const result = (code: ChapterUnlockResult['code']): ChapterUnlockResult => ({
      code, ok: code === 'ok', chapter: this.data.quest.chapter, quantity: this.itemCount('chapter-unlock'),
    });
    if (this.data.quest.chapter >= 4) return result('chapter-maxed');
    if (this.itemCount('chapter-unlock') < 1) return result('missing-item');
    this.data.shop.inventory['chapter-unlock'] = this.itemCount('chapter-unlock') - 1;
    if (this.data.shop.inventory['chapter-unlock'] === 0) delete this.data.shop.inventory['chapter-unlock'];
    this.data.quest.chapter = (this.data.quest.chapter + 1) as Chapter;
    applyThresholds(this.data.quest);
    this.save();
    return result('ok');
  }

  setHiddenEasterEgg(found = true): void {
    if (this.data.quest.hiddenEasterEgg === found) return;
    this.data.quest.hiddenEasterEgg = found;
    this.save();
  }

  dialogue(eventId: string, language: Language): string[] | null {
    const event = eventId === EPILOGUE_EVENT.id ? EPILOGUE_EVENT : CHAPTER_EVENTS.find((entry) => entry.id === eventId);
    return event ? eventDialogue(event, language, this.data.quest.hiddenEasterEgg, this.data.anima) : null;
  }

  epilogueDialogue(language: Language): string[] {
    return eventDialogue(EPILOGUE_EVENT, language, this.data.quest.hiddenEasterEgg, this.data.anima);
  }

  getCitizenModifiers(): CitizenModifiers { return citizenModifiers(this.data.anima); }
}
