# Handover

Keep this file current. Write it for a person, or a coding agent, who has never seen this project and none of your
conversation. They should be able to run, understand, change and verify the game from this file and the README
alone.

## Status

The starter as shipped: a playable 45-second round with camera, mouse and touch input, a bot, a title screen and a
results screen. Next step: replace the rules, scene and sound with your own game.

## What works, and how it was verified

- `npm test`: 7 tests (rules, and pinch recognition from synthetic hands for both hands).
- `npm run build` passes.
- `npm run capture` and `npm run capture -- mobile`: the bot catches motes and restarts with a pinch, with no console
  errors and no `GL_INVALID` lines. The screenshots were checked by eye.
- `npm run fps`: 60 fps, p95 16.7 ms at DPR 2 (GPU headless Chrome, M-series Mac).
- `npm run loud`: p90 -27.8 dBFS, peak -16 dBFS.

## Not verified

Say plainly what nobody has done yet. For the starter:
- A real webcam, by a person. Only synthetic hands drove it.
- Listening by ear.
- Real phones, Safari and Firefox.

## Known problems and next steps

1. (Your list, in priority order.)

## Tuning knobs

| Constant | File | What it does |
| --- | --- | --- |
| `PINCH_ON`, `PINCH_OFF` | `src/pinch.ts` | pinch press / release thresholds |
| `CATCH_R` | `src/rules.ts` | how close counts as a catch |
| `ROUND_S`, `SPAWN_EVERY`, `GOLD_CHANCE` | `src/rules.ts` | pacing |
| `REGION` | `src/input.ts` | the part of the camera image that maps onto the screen |
| master gain (0.6) | `src/audio.ts` | overall loudness |

## Design decisions and why

- Rules are pure functions in screen space, so they can be unit-tested and the bot can read them.
- Mouse, touch and bot hands are synthetic landmarks sent through the real engine, so there is one input path and the
  bot tests the code a player uses.
- No post-processing. The glow is a painted halo texture, which is cheap and stays tasteful.

## Gotchas hit while building

(Add yours. The repo's `docs/MAKING-A-GAME.md` lists the ones we already hit.)

## Progress log

- (date): started from the open-source-hands starter.

## 摄像头内测记录（gesture-check 自检页）

> 用根目录 `gesture-check.html` 自检页实测后填写。所有识别走仓库默认阈值，本轮未调参，用来暴露
> 真实手感与默认值的差距。测完把异常项连同大概阈值方向（调高/调低）记下来，下一轮据此调参。

**测试日期 / 环境：**
- 日期：____
- 设备 / 摄像头：____
- 光线条件：____
- 浏览器：____

**观察项：**

1. 握拳是否被稳定识别为 fist，还是被识别成 throw / flick：
   - 现象（稳定 fist / 偶发 throw / 偶发 flick / 完全不触发）：____
   - 备注（握拳速度、手指是否贴紧掌心等）：____

2. 张手是否被识别为 open：
   - 现象（稳定 open / 延迟 / 不触发 / 被判成别的姿势）：____
   - 备注：____

3. heldMs 累计是否与我实际握拳时长一致（对照自检页「蓄力」与「引擎 heldMs」两列）：
   - 一致 / 偏短 / 偏长：____
   - 大概偏差：____ ms

4. 逆光、戴眼镜、手在画面边缘时的表现：
   - 逆光：____
   - 戴眼镜：____
   - 手在画面边缘：____

5. 检测帧率（自检页右上角 / 遥测 fps）：
   - 平均 fps：____
   - 是否有明显掉帧（伴随丢识别）：____

**其他发现：**
- ____

**下一轮调参候选（由测试结论推导，先不要改）：**
- ____

## 结印之城（spellcraft 根页面）

> 根目录 `spellcraft.html`：第一人称、身处其中的城市，用手势结印施法改写街区状态。
> 本轮为方向重置后的全新玩法层：**已删除** 旧的破坏计分 / 承重节点 / 误伤约束 / 肉鸽词条（旧
> `demolition.html` 与 `src/demolition/` 已移除）。
> 不修改 `src/kit/`、`src/hand-gesture-kit/`；`gesture-check.html` 与 `src/gesture-check/` 保持不动。
> 全部视觉与音效程序化生成，不引入任何外部模型 / 贴图 / 素材。

**访问地址（同一根 dev 服务器 `npm run dev`，以 Vite 打印端口为准，常见 5173/5174）：**
- `http://localhost:<port>/spellcraft.html`
- 自动演示（无摄像头、免点击，合成手循环结印 + 相机沿街道自动移动）：`http://localhost:<port>/spellcraft.html?bot=1`

**核心玩法：** 准星固定屏幕正中；每帧从准星方向 raycaster 取世界坐标，法术在该落点生成。
落点半径 15 米内若已有其它元素，触发反应。元素持续 40 秒后缓慢消退。

| 元素 | 序列（只 point/fist/pinch/open） | 效果 |
| --- | --- | --- |
| 霜 frost | `point → pinch → open` | 楼体与地面结冰，冷蓝色调，结晶粒子，地面反光增强 |
| 焰 fire | `fist → point → open` | 建筑燃烧，浓烟上升，天空压暗血红，热浪顶点扰动 |
| 生 life | `pinch → fist → open` | 藤蔓从裂缝生长包裹楼体，绿化沿街道蔓延 |

**四组反应（落点 15m 内检测已有元素）：**
- 霜 + 焰 → 蒸汽爆发：白雾吞没 3 秒 + 巨响 + 冲击波
- 焰 + 生 → 火线蔓延：火沿藤蔓跳跃扩散到相邻楼体
- 生 + 霜 → 冰花绽放：藤蔓半透明结晶，沿生长路径扩散
- 三态共存 → 天象：天空裂开，立方体拼装的符文巨手垂落握拳砸下，全屏震动 0.15 秒，该区域清空

**序列与时间窗口常量（改数值只动这里）：`src/spellcraft/rules.ts`**
- `ELEMENTS`：第 25–29 行——三种序列定义与每步 `stepWindowMs`（当前均为 1000ms）。
  - 霜：`['point','pinch','open']`（第 26 行）
  - 焰：`['fist','point','open']`（第 27 行）
  - 生：`['pinch','fist','open']`（第 28 行）
- `SEQUENCE`：第 43–47 行——
  - `TOLERANCE_MS` 1200（某步出错后宽容期，改对即继续；超时判溃散）
  - `IDLE_RESET_MS` 2000（静止未推进自动重置，不惩罚）
  - `POSE_CONFIRM_FRAMES` 2（期望 pose 需连续命中帧数，防抖）
- `WORLD`：第 50–61 行——街区 300m（`CITY_HALF 150`）、相机高度 1.7m、pitch ±89°、
  施法半径 `CAST_RADIUS 15`、元素 TTL `ELEMENT_TTL_MS 40000`、蒸汽 `STEAM_TTL_MS 3000`、行走起伏。
- `CODEX`：第 32–40 行——七条图鉴定义。

**状态机实现：** `src/spellcraft/sequence.ts` 的 `SequenceEngine` 为纯逻辑，每帧由 `main.ts`
用 `hands.frame.hands[0].pose` 喂入（**不叠加 `engine.on` 事件**）。起手三种互不相同
（point / fist / pinch），无歧义；全部用形态差异明显的可靠手型，不区分三四根手指。

**容错 / 锁输入：**
- 某步出错 → 1.2s 宽容期，改对即继续；超时溃散（低频下坠音 + 法阵碎裂）。
- 静止 2s 未推进 → 自动重置，不惩罚。
- 演出播放期间锁输入，玩家可把手放下休息，不判手势丢失。

**控制与职责分离：**
- 第一人称用 `three/addons/controls/PointerLockControls.js`（显式 import），WASD 移动、Shift 加速、
  鼠标视角，pitch ±89°，相机高度锁定 1.7m + 轻微行走起伏，楼体与街区边界 AABB 碰撞。
- 准星固定屏幕正中（DOM），**不跟随手掌**；鼠标只管视角，手势只管结印，互不干扰。
- 右下角常驻 160×120 镜像摄像头预览 + `drawHand` 骨骼。
- HUD 常驻：当前 pose、confidence、结印进度（第几步/共几步）、模式。
- 页面顶部一行声明：视频永不出设备。

**启动流程与兜底：** 首页「进入城市」→ 请求摄像头 → 成功/失败后「点击画面开始」触发 PointerLock；
ESC 释放鼠标回菜单。无摄像头或拒绝授权自动切键鼠模式（HUD 标注）：数字键 `1`/`2`/`3` 直接触发
霜/焰/生，`Enter` 取消当前序列，`Tab` 打开图鉴。

**图鉴（唯一进度）：** 七条记录（霜/焰/生/蒸汽/火线/冰花/天象）写入
`localStorage['spellcraft_codex_v1']`；首次触发播额外演出；Tab 打开面板，未解锁显示轮廓 + 问号、
无提示文字。无失败、无得分、无结算页、无倒计时。

**音效：** 全部 Web Audio 实时合成（法阵旋转持续音、结印成功钟声、溃散下坠音、落地噪声爆发 + 低频
冲击、蒸汽宽带噪声 + 混响）。`AudioContext` 在点击开始游戏时创建。

**改动文件清单：**
- 新增：`spellcraft.html`、`src/spellcraft/rules.ts`、`src/spellcraft/sequence.ts`、
  `src/spellcraft/world.ts`、`src/spellcraft/scene.ts`、`src/spellcraft/audio.ts`、
  `src/spellcraft/main.ts`、`src/spellcraft/style.css`、`scripts/capture.mjs`
- 修改：`vite.config.ts`（新增 `spellcraft` 构建入口）、`package.json`（新增 `capture` 脚本）、
  `templates/game/HANDOVER.md`（本文件）
- 未触碰：`src/kit/`、`src/hand-gesture-kit/`、`gesture-check.html`、`src/gesture-check/`

**三种序列实测成功率（待真实摄像头测试后填写，本轮留空）：**

| 序列 | 成功率 | 易误识别 / 易溃散的步骤 | 备注 |
| --- | --- | --- | --- |
| 霜 point → pinch → open | ____ % | ____ | 重点记录 `point→pinch`（食指收回捏合）过渡 |
| 焰 fist → point → open | ____ % | ____ | 重点记录 `fist→point`（握拳伸食指）过渡 |
| 生 pinch → fist → open | ____ % | ____ | 重点记录 `pinch→fist`（捏合收拳）过渡 |

**未用真实摄像头测试：** 本轮仅用 `npm test`（58/58 通过）、`npm run build`（通过）与
`npm run capture`（`?bot=1` 合成手自动演示，首屏截图 `.screenshots/spellcraft.png` 显示 3D 城市 + HUD）
验证了状态机、演出与反应逻辑；真实摄像头下各序列的识别成功率、1.2s 宽容期体感、三步过渡是否稳定，
均待你用 `spellcraft.html` 实测填写上表。手势识别阈值走 `src/kit` 默认值，本轮未调参。

**本轮不做（明确留白）：** 敌人、血量、词条、排行榜、手机适配、美术打磨、新手势、外部素材、阈值调参。

## 第二轮迭代：场景升级 · 距离限制 · 六咒式 · 招式面板

> 在既有 spellcraft 玩法层上**增量修改**（未重写架构，未触碰 `src/kit/`、`src/hand-gesture-kit/`、gesture-check）。
> 全部程序化生成，不引入任何外部模型与贴图。

**访问地址（`npm run dev`，以 Vite 打印端口为准）：**
- `http://localhost:<port>/spellcraft.html`
- 自动演示：`http://localhost:<port>/spellcraft.html?bot=1`

**场景升级（scene.ts / world.ts）：**
- 楼体 `InstancedMesh` + 程序窗格纹理（3 套变体，约 30% 窗格暖黄自发光，emissiveMap 点亮）；实例色随元素反应染色。
- 屋顶设备箱 / 天线 / 水塔（InstancedMesh），底层店招与遮阳棚（朝最近的街）。
- 街道：程序沥青路面 + 车道虚线，抬高人行道（InstancedMesh），路灯沿街每 **25m**（细杆 + 自发光球）。
- 天空：黄昏渐变 `ShaderMaterial`（棕橙地平线 + 太阳光斑）+ 三层视差城市剪影（越远越淡，单独配色不走雾）。
- 光照：夕阳方向光 + 半球光 + 环境光 + 距离雾（`Fog` 45→380m，远处楼体自然渐隐）。
- 无 bloom；光晕仍用手绘 halo 贴片（加色混合）。

**施法距离限制（rules.ts 第 14 行 `MAX_CAST_DISTANCE = 45`）：**
- `scene.ts` 每帧 `raycaster.far = MAX_CAST_DISTANCE`，距离以**相机位置**为起点（`setFromCamera`），非屏幕坐标。
- 未命中或超距：不生成法术、不触发演出；准星变灰色虚线 + 显示「目标过远」，播短促无效音（`audio.invalid()`）。
- 命中有效：准星恢复实线亮色并放大 1.14 倍。

**六咒式（rules.ts `ELEMENTS` 第 31–38 行；每咒式 `stepWindowMs` / `toleranceMs` / `color` 都在这里）：**

| 咒式 | 序列 | 步窗 | 宽容期 | 键 | 演出色 |
| --- | --- | --- | --- | --- | --- |
| 霜 | point → pinch → open | 1000ms | 1200ms | 1 | 冷蓝 |
| 焰 | fist → point → open | 1000ms | 1200ms | 2 | 橙红 |
| 生 | pinch → fist → open | 1000ms | 1200ms | 3 | 翠绿 |
| 雷鸣 | thumbs-up → fist → open | 900ms | 1100ms | 4 | 电黄 |
| 风旋 | victory → open → point | 1000ms | 1200ms | 5 | 青白 |
| 岩脊 | rock → pinch → open | 1000ms | 1200ms | 6 | 土褐 |

> 注：kit 里「peace / V 手」的稳定 pose id 是 `victory`（未新增手势）；判定仍用现有逐帧状态机，不叠加 `engine.on`。

**招式面板（main.ts）：** 左侧常驻六条（名称 + 简笔线图标 + pose 文字，不用 emoji）；当前咒式高亮、其余灰化；已完成步骤打勾并显示「已步/总步」；顶部显示当前识别到的 pose 名；`Tab` 折叠/展开（默认展开）；图鉴改按 `C` 打开。
**键鼠兜底：** 数字键 `1`~`6` 直接释放对应咒式（与手势释放走同一 `doCast`，同样受距离校验），`Enter` 取消。

**改动文件清单：**
- 修改 `src/spellcraft/rules.ts`：`MAX_CAST_DISTANCE`、3→6 咒式、每咒式 `toleranceMs`/`color`、`CodexId` 收窄（新增咒式不入 7 条图鉴）
- 修改 `src/spellcraft/sequence.ts`：宽容期改为读每咒式 `toleranceMs`
- 修改 `src/spellcraft/scene.ts`：实例化楼体/窗格纹理/屋顶构件/店招遮阳棚、人行道、车道线、路灯、黄昏天空着色器、三层视差天际线、距离雾、射线 far 与有效态、新元素粒子
- 修改 `src/spellcraft/world.ts`：路灯改为沿街 25m 间距
- 修改 `src/spellcraft/audio.ts`：新增 `invalid()`
- 修改 `src/spellcraft/main.ts`：距离校验、准星状态、招式面板、1~6 / C / Tab、bot 视角
- 修改 `spellcraft.html`、`src/spellcraft/style.css`：准星态、目标过远提示、招式面板
- 未触碰：`src/kit/`、`src/hand-gesture-kit/`、`gesture-check.html`、`src/gesture-check/`

**六个咒式实测成功率（待真实摄像头测试后填写，本轮留空）：**

| 咒式 | 成功率 | 最易出错 / 最易溃散的一步 | 备注 |
| --- | --- | --- | --- |
| 霜 point → pinch → open | ____ % | `point→pinch`（食指收回捏合） | 易提前判成 pinch 或保持 fist |
| 焰 fist → point → open | ____ % | `fist→point`（握拳伸食指） | 易残留 fist |
| 生 pinch → fist → open | ____ % | `pinch→fist`（捏合收拳） | 捏合易抖动成 open |
| 雷鸣 thumbs-up → fist → open | ____ % | `thumbs-up→fist`（拇指伸出到全握） | 过渡易先判成 rock / gun |
| 风旋 victory → open → point | ____ % | `open→point`（张开收四指） | 易与 open 反复，确认帧需拉开 |
| 岩脊 rock → pinch → open | ____ % | `rock→pinch`（小指+食指到捏合） | 腕部翻转时最不稳 |

**未用真实摄像头测试：** 本轮仅用 `npm test`（58/58 通过）、`npm run build`（通过）与
`npm run capture`（`?bot=1` 合成手自动演示，首屏截图 `.screenshots/spellcraft.png` 可见楼体窗格、街道/车道线/路灯、雾效远景与招式面板）
验证了状态机、演出与场景逻辑；真实摄像头下六咒式成功率、1.1~1.2s 宽容期体感、各过渡稳定性待实测填写。
手势识别阈值走 `src/kit` 默认值，本轮未调参。

## 第三轮：HUD 显示层中文化（仅显示层，无玩法改动）

> 本轮**只改显示层**，未触碰 `rules.ts`、`sequence.ts`、`scene.ts`、`src/kit/`，判定逻辑与序列完全不变。

- 顶部 HUD 的 pose chip 值由 `POSE_LABEL`（含英文 id）改为 `POSE_META` 中文手型名（如「五指张开」「握拳」）；检测到手但 pose 为空/未知时显示「未识别」，无手时显示「无手」。
- chip 标签 `pose`/`conf` 改为「手型」「置信」；置信度仍显示百分比数值，未改。
- 结印进度的「下一步：…」提示同步改用 `POSE_META` 中文名；容错秒数、咒式名（霜/焰/生/雷鸣/风旋/岩脊）本就为中文，未动。
- 底部 help 栏六个咒式序列的英文 pose id 全部替换为中文手型名（如「霜 食指直伸→拇指捏合→五指张开」）。
- 图鉴面板提示由过时的「Tab 关闭」改为「C 关闭」（Tab 现为招式面板折叠）。
- 改动文件：`src/spellcraft/main.ts`、`spellcraft.html`。
- 验证：`npm run build` 通过（含 typecheck）。仍未用真实摄像头测试。

## 第四轮：移动端双模式 + 新手引导 + 图片化指示 + 公开部署准备

> 本轮**未触碰** `src/kit/`、`src/hand-gesture-kit/`、`gesture-check.html`、`src/gesture-check/`；
> `rules.ts`、`sequence.ts`、`world.ts`、`audio.ts` 的游戏逻辑未改；
> `scene.ts` 仅改渲染降级参数 + 一个 `moveVector` 输入通道，玩法逻辑（移动/碰撞/施法）不变。

### 一、移动端两种模式（不调用 requestPointerLock）

设备分支唯一依据：`navigator.maxTouchPoints > 0 || 'ontouchstart' in window`（`?bot=1` 强制走桌面路径，便于截图）。桌面端 PointerLockControls 路径完全不变。

移动端首页（`#mobile-entry`）给出两个按钮，**用户主动选择，不自动猜测**：

| | 模式 A 支架桌面模式 | 模式 B 纯手持触屏模式 |
| --- | --- | --- |
| 移动 | OTG / 蓝牙键盘 WASD（与 PC 同一套 `scene.moveVector`/键盘向量） | 左半屏虚拟摇杆，输出同一套移动向量 |
| 转头 | 单指拖动屏幕（Pointer Events + setPointerCapture），pitch ±89° | 右半屏单指拖动转头 |
| 施法 | 前置摄像头结印（默认开） | 底部 6 个咒式按钮（走同一 `doCast`，同样受 `MAX_CAST_DISTANCE` 校验）；摄像头结印为**可开关**选项，默认关，开启后与按钮并存 |
| 摄像头 | `facingMode:'user'` + 640×480；`OverconstrainedError` 回退 `{ video:true }` | 同上，仅在手势开关开启时请求 |
| HUD 标注 | 「支架模式」 / 「支架模式 · 摄像头」 | 「触屏模式」 / 「触屏模式 · 摄像头」 |
| 视频元素 | `playsinline`、`muted`、`autoplay`（在 main.ts 里显式设置） | 同左 |

### 二、性能降级参数表（scene.ts 渲染层，仅移动端）

| 参数 | 桌面端 | 移动端 |
| --- | --- | --- |
| DPR 上限 | `min(devicePixelRatio, 2)` | `min(devicePixelRatio, 1.25)` |
| 摄像头分辨率 | kit 默认 1280×720 | 640×480（失败回退 `{video:true}`） |
| MediaPipe `maxNumHands` | 2 | 1 |
| 粒子生成预算 | 100% | ≈34%（`particleBudget=0.34`，再叠加原有掉帧减半） |
| 天际线视差层数 | 3 层 | 1 层（仅最近一层） |
| 远景楼体（>130m） | 绘制 | 隐藏（`farBuildingMeshes` 按可视距离裁剪） |
| 雾距 far | 380m | 210m（配合远景隐藏降低 overdraw） |
| 招式面板 | 常驻展开 | 竖屏默认折叠，改为可滚动小窗（CSS `.is-touch.is-portrait`） |
| 渲染帧率目标 | 60fps（rAF） | 主循环按 33ms 间隔跳渲染（≈30fps）；引擎仍按摄像头帧独立推进 |

实现位置：`Scene3D` 构造新增 `opts.mobile`；主循环在 `main.ts` 用 `FRAME_GAP` 节流。

### 三、新手引导（PC / 支架 / 触屏各一套）

- 三步浮层，每步一张示意图 + 一行短文案：①摄像头与光线 ②移动与转头 ③结印施法 / 手型说明。
- 内容按当前设备模式切换（`tutorialSteps(deviceMode)`）：PC 用键盘+鼠标图；支架用键盘+拖动图；触屏用摇杆+按钮图。
- 首次出现；写入 `localStorage['spellcraft_tutorial_seen_v1']`；HUD 内「引导」按钮可随时重开。
- 可任意跳过，不阻塞进入游戏（浮层 backdrop `pointer-events:none`，仅卡片捕获）。
- `?bot=1` 跳过引导（不影响 capture 首屏）；`?tutorial=1` 强制显示（用于截图验证）。

### 四、图片化指示（全部内联 SVG / CSS，无外部图片）

- 新增 `src/spellcraft/illustrations.ts`：`cameraPlacementSVG()`（摄像头摆放：正对 / 手掌朝屏幕 / 40–80cm / 避免逆光）、`pcControlsSVG()`（WASD + 鼠标 + 摄像头小窗）、`standControlsSVG()`（支架 + 键盘 + 拖动箭头）、`touchControlsSVG()`（左摇杆 + 右拖动 + 底部按钮栏）。
- 引导第 3 步手型复用现有 `poseSilhouette()` 七种剪影 + `POSE_META` 中文名。
- 所有 SVG 用 `viewBox` + CSS `max-width:100%; height:auto`，小屏按屏宽缩放不裁切。
- 招式面板里的手型剪影不动，判定逻辑不动。

### 五、公开部署准备

- MediaPipe 模型（`public/models/hand_landmarker.task`）与 wasm（`public/wasm/*`，`npm run assets` 同步）已在本地，`createHands({ assetBase: './' })` 显式同源相对路径加载，**不再请求外部域名**（capture 已验证无外部请求）。
- `vite.config.ts` 新增 `cacheHeadersPlugin`：`/wasm/*`、`/models/*` → `Cache-Control: public, max-age=31536000, immutable`；`*.html` → `no-cache`（dev 与 preview 生效；真实托管需在服务侧配等价头）。
- 首页 topbar 与移动端入口均保留「视频不出设备」声明，并提示「无摄像头可用键鼠 / 触屏按钮模式」。
- 本轮**未真的部署**，仅完成资源本地化 + 同源验证。

### 改动文件清单

- 新增 `src/spellcraft/touch.ts`：`isTouchDevice()` + `TouchControls`（摇杆 / 拖动转头 / 咒式按钮 / 手势开关）
- 新增 `src/spellcraft/illustrations.ts`：四张引导示意图
- 修改 `src/spellcraft/main.ts`：设备分支、双模式入口与流程、摄像头 640×480 + 回退、`numHands`/`assetBase`、引导浮层、移动端 30fps 节流、`?tutorial=1`
- 修改 `src/spellcraft/scene.ts`：`opts.mobile` 渲染降级参数 + `moveVector` 输入通道（玩法逻辑不变）
- 修改 `spellcraft.html`：视口禁缩放、`#mobile-entry`、`#touch-layer`（摇杆/按钮栏/手势开关）、`#tutorial`、HUD「引导」按钮、隐私 + 无摄像头提示
- 修改 `src/spellcraft/style.css`：入口卡、触屏 HUD、引导浮层、移动端响应式（竖屏面板折叠小窗等）
- 修改 `vite.config.ts`：缓存头插件
- 修改 `scripts/capture.mjs`：PC 引导截图 + `-- mobile` 三图 + 外部域名检测
- 修改 `templates/game/HANDOVER.md`：本节

### 移动端入口地址 / localStorage 键名

- 入口：`http://localhost:<port>/spellcraft.html`（触屏设备自动显示模式选择卡）
- 强制引导：`?tutorial=1`；自动演示：`?bot=1`（走桌面路径）
- `localStorage['spellcraft_tutorial_seen_v1']`：引导是否已完成
- `localStorage['spellcraft_touch_gesture_v1']`：触屏模式是否开启摄像头结印（默认关）
- （沿用）`spellcraft_handref_open`、`spellcraft_codex_v1`

### 未用真实 Android / iOS 设备与真实摄像头测试

本轮用 `npm test`（58/58 通过）、`npm run build`（typecheck + 构建通过）、
`npm run capture` 与 `npm run capture -- mobile`（Playwright 合成触屏 + 强制引导截图）验证了
双模式入口、引导浮层、示意图、触屏 HUD 布局与「无外部域名请求」。
**未用真实 Android 设备 / 真实前置摄像头测试**：640×480 约束在各机型的实际回退行为、
`facingMode:'user'` 的可用性、触屏摇杆与拖动在真实手指下的手感、支架模式 OTG 键盘共存、
以及移动端 30fps 体感均待真机验证。手势识别阈值仍走 `src/kit` 默认值，本轮未调参。

## 第五轮：修复 kit 掌心朝向（facing）判定反号缺陷

> 本轮**改了 `src/kit/`**（真实缺陷修复，非调参），并同步到 `templates/game/src/hand-gesture-kit/`（两份逐字节一致，`npm test` 校验）。
> 未改 `createHands` 对外签名、未引入新依赖、`@mediapipe/tasks-vision` 版本不变；除 facing 外**未改任何特征 / 姿势 / 动作 / 阈值**。

### 缺陷

`HandFeatures.facing` 约定「+1 = 掌心朝镜头，−1 = 手背朝镜头」（见 `types.ts`）。实测掌心朝镜头时 `facing` 为负、`back` 分升高，引擎把掌心判成了手背（`back`），手背判成 `open`——`open`/`back` 的 soft 约束 `extra` 都吃 `facing` 的符号，符号一反两个姿势就互换。

### 根因

MediaPipe 假设输入图像已镜像；kit 的 `fromMediaPipe()` 把 landmarks 的 `x` 翻到 selfie 空间（`1-x`，world 用 `-x`），但掌心法向 `n = cross(P5−P0, P17−P0)` 的 z 分量由 x/y 决定，x 翻转后法向符号未同步取反，导致 `facing` 在镜像空间里反号。

### 修正方式（两处，均在 kit 内）

1. `src/kit/features.ts:92`（计算 facing 的那一行）：结果乘 −1，行上方加注释「MediaPipe 假设输入已镜像；kit 把 x 翻到 selfie 空间后，掌心法向需同步取反」。只动这一个数的符号，其它特征 / 姿势 / 动作一概未碰。
2. `src/kit/synthetic.ts:129`（`screenHandLandmarks`）：合成手的 x 同步镜像（`x + …` → `x − …`）。合成手是引擎输入的测试夹具，必须与真实管线（selfie 空间）同手性，否则修正 facing 后合成「掌心手」会被判成 back。此改动只翻转合成手在屏幕上的左右手性，不改变任何姿态的 curl/spread/pinch，也不改变识别结果。

### 新增读数（gesture-check 实时遥测，只读不改判定）

`gesture-check.html` + `src/gesture-check/main.ts` 新增三行：`facing`（原始值，3 位小数）、`back 分`、`open 分`。back 是实验姿势、本页引擎未启用（`experimental:false`），不在 `hand.scores` 里，故用引擎同一套 `scorePose` 在 features 上现算，**只读、不启用实验姿势、不改判定**。

### 新增测试

`tests/engine.test.ts` 新增 `describe('palm facing sign (mirrored selfie space)')`：用 `syntheticHand` 造掌心手，把全部 `x` 镜像（手性翻转、标签不变）造手背手；左右手各一组，断言 facing 符号、`open`/`back` 得分高低、以及最优姿势判定（掌心→open、手背→back）。

### 修正前后 facing 对照（同一组合成手，左右手数值一致）

| 动作 | 修正前 facing | 修正后 facing | 修正前最优姿势 | 修正后最优姿势 |
| --- | --- | --- | --- | --- |
| 掌心朝镜头 | −1.000 | +1.000 | back（0.980） | open（0.990） |
| 手背朝镜头 | +1.000 | −1.000 | open（0.990） | back（0.980） |

### 影响范围

- `open` / `back` / `chop` 三个姿势的 `extra` 用到 facing；其中 `chop` 用 `|facing|`，对符号不敏感、不受影响；`open`/`back` 因符号修正恢复正确判定。其余姿势、全部动作（swipe/circle/tap/throw/hold/双手）不用 facing，行为不变。
- `hand.handedness`、镜像视频 + `drawHand` 骨骼对齐、toScreen/fromScreen 均不受影响。
- 合成手 x 镜像只影响测试夹具与 demo/lab 里合成手的左右手性显示，识别结果不变。

### 验证

- `npm test`：60/60 通过（含新增 2 项 facing 用例 + 模板一致性校验）。
- `npm run build`：typecheck + 构建通过。
- 模板工程 `templates/game`：`npm test` 7/7 通过、`npm run build` 通过。
- **未用真实摄像头验证**：本环境无 webcam，`lab.html` 里「掌心→open、手背→back」的真机表现未实测；gesture-check 已加好 facing / back 分 / open 分三行读数，供真机一眼确认。

## 第六轮：结印之城主线、经济、GPU 术式与「以下犯上」

### 本轮边界

- 本轮没有改 `src/kit/`、`src/hand-gesture-kit/`、`src/spellcraft/rules.ts` 或 `src/spellcraft/sequence.ts`。git 工作区里这些路径可能带有更早轮次的改动，不应把它们误算到本轮。
- 主线只读取 `doCast()` / `world.castAt()` / `combat.castAt()` 的既有结果；没有替换六咒式判定，也没有重建警察、消防、医护或市民 AI。
- 全部粒子由 `THREE.Points + ShaderMaterial` 和程序几何生成；全部新音效由 Web Audio 实时合成。没有引入外部图片、模型或音频资源。

### 操作与流程

- `E`：与缇娅拉、城门、商店和尾声交互；触屏可点击交互提示。`N` 或目标卡按钮：只跳过当前序章步骤。
- 序章依次为：抵达停钟 214 年的城市 → 接过空白手札 → 霜/焰/生训练 → 初次净化 → 拾取实体星币 → 20 星币购买并激活凝神符 → 开启三区。步骤只能顺序完成；跳步不会越级完成后续步骤，跳过全部序章后三章仍可正常推进。
- 第一章东区：焰融喷泉、霜灭书店冷火；疯长树节点需在同一印纹先霜后生，完成首次 `icebloom` 共鸣。东 30 修复度开北区。
- 第二章北区：菲恩解读灵脉反噬，缇娅拉停在巷口，玩家独自越界；逆位印与前代失踪档案、多米的核心封印松动消息随后开放。北 60 修复度开中央区。
- 第三章中央区：三区同蚀；三源质节点需让霜、焰、生同时存续，再以生印触发 `celestial`。最后焰印回暖，中央 100 修复度进入缇娅拉写下第一页的尾声。
- 旧章节未完成事件会继续留在 `availableEvents` 中，已开放区域不会随修复度或章节变化重新锁回。
- 星币以旋转金色印纹落地，走近 2.4 米自动拾取。净化按等级给 8/12/16/20，共鸣期间双倍；救助市民 +5 星币/+3 Anima；禁印 −5 Anima，巡守到场另罚款并短暂显示封路印纹。
- 东街工具、北街时装/赠礼、中央修复券/残页/章节解锁均可用。Anima ≥20 价格八折，Anima <0 价格 1.25 倍且市民主动避开；没有通缉星系统。
- 凝神符持续 60 秒，`story.focusCharmBonus()` 返回目标咒式原 `stepWindowMs +300`，主流程把该值传给 GPU 演出节奏；识别状态机本身未改。

### 五个新存储键

| 键 | 内容 |
| --- | --- |
| `spellcraft_prologue_v1` | 当前序章下标、已完成/已跳过步骤、自由探索标记 |
| `spellcraft_quest_v1` | 章节、三区修复度、事件完成、区域开放、彩蛋记录 |
| `spellcraft_coins_v1` | 星币余额（JSON 数字） |
| `spellcraft_anima_v1` | Anima 数值（JSON 数字，可为负） |
| `spellcraft_shop_v1` | 库存与激活中的凝神符 |

`spellcraft_tutorial_seen_v1` 保留，不由剧情模块清除。新游戏只重置上述五个新键；继续游戏保留剧情状态。旧 `spellcraft_save_v1`、图鉴和设置键仍由原系统管理。

### 六元素 GPU 粒子分级

基础定义在 `src/spellcraft/scene.ts:186-189`，池和计数在 `scene.ts:1254-1315`。每个活动术式一个 `THREE.Points`、一个 draw call；位置演化、节奏、形状和尺寸均在顶点/片元着色器内计算，CPU 每帧只更新槽位时间 uniform。PC 池 8 个，移动端池 4 个；满池复用最老槽位。剧情掉落 1 call、事件光柱与地环合计 2 calls。

| 元素 | PC 高 | PC 中 ×0.70 | PC 低 ×0.42 | 移动端高 ×0.62 | 形态 |
| --- | ---: | ---: | ---: | ---: | --- |
| 霜 frost | 210 | 147 | 88 | 130 | 冰晶聚拢、扩散、停格、碎裂下落 |
| 焰 fire | 220 | 154 | 92 | 136 | 火舌上卷与滞空余烬 |
| 生 life | 230 | 161 | 97 | 143 | 贴地叶片与双螺旋灵气 |
| 雷 thunder | 256 | 179 | 108 | 159 | 五条短促锯齿电弧 |
| 风 whirl | 200 | 140 | 84 | 124 | 青色螺旋抬升气流 |
| 岩 rockridge | 190 | 133 | 80 | 118 | 碎石拱起后落回地面 |
| 震荡 shockwave | 220 | 154 | 92 | 136 | 贴地冲击环 |
| 跃空 skyward | 180 | 126 | 76 | 112 | 窄螺旋向上抛升 |

- 移动端中/低档继续乘对应画质系数；速度模式再乘 0.65；任何档位最少 40 粒。
- 超载把 `uOverload` 设为 1：紫色、取消向心收束并扩大外扩范围。共鸣写入第二元素颜色。
- 非六术式的旧环境/NPC 反馈仍可能使用原有 CPU sprite；它们不属于这个 GPU 池，验收时应分开统计。

### Web Audio

`src/spellcraft/audio.ts` 用一个共享的两秒白噪声 buffer 合成霜、焰、生、雷、风、岩、震荡、跃空，以及共鸣、禁印、净化、星币和致谢。包络指数收尾到 `0.0001`，同类音效有独立触发间隔，仍经过既有 master、音乐/音效开关与静音路径。自检后为叠加峰值保留余量，`SFX_GAIN=0.7`（第 9 行）。

### 「以下犯上」game 层判定

- 实现在 `src/spellcraft/two-fingers.ts`，`ceremony.ts` 只调用该几何判定；不复用 `point` / `victory`，不看掌心朝向，不限制食指/中指间距，拇指只打印读数、不参与通过条件。
- 常量集中在 `two-fingers.ts:10-19`：伸直 ≥1.5、弯曲 ≤1.3、方向阈值 0.05、双手纵向间隔 ≥0.04、`UPPER_HAND='Right'`、保持 500ms、冷却 8000ms。
- 通过 `handedness` 找上方 Right 手与另一只 Left 手（`two-fingers.ts:65-74`），不依赖数组顺序。桌面双手输入才在主入口检测，移动端和 BOT 均禁用。
- **归一化修正：**最初公式中的 `dist(0,5)` 实测是掌长，不是掌宽，会把正确伸直的手指比例压低。因此 `two-fingers.ts:45-49` 改用食指根到小指掌根的 `dist(5,17)/0.6` 作为真实掌宽；1.5/1.3 阈值没有放宽。双指间隔也没有新增上限。
- `gesture-check.html` 新增左右 handedness、每手姿势/分数、`isTwoFingers`、方向值遥测。`node tools/verify-easter-egg.mjs` 用真实 MediaPipe 对两张照片做全图与区域裁剪回退，并打印每只手的完整读数。

| 照片 / 手 | 五指归一化距离 [拇, 食, 中, 无名, 小] | base | 方向值 | center.y | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| 1000020286 并拢 / Right 上 | [0.8179, 1.8829, 2.0071, 0.3349, 0.2781] | 0.31790 | −0.61705 up | 0.46689 | true |
| 1000020286 并拢 / Left 下 | [1.2212, 1.6190, 1.6149, 0.6489, 0.5843] | 0.32514 | +0.51416 down | 0.51769 | true |
| 1000020288 V 形 / Right 上 | [0.7969, 1.6201, 1.6573, 0.0397, 0.1387] | 0.31455 | −0.50704 up | 0.36746 | true |
| 1000020288 V 形 / Left 下 | [1.2714, 1.8865, 1.6079, 0.6159, 0.5229] | 0.25862 | +0.44559 down | 0.41803 | true |

两张照片的双手纵向间隔分别约 0.05080、0.05057，最终均打印 `彩蛋条件 = true`。彩蛋触发后写入剧情状态，尾声追加「……你也会那个手势」。

### 验证记录（2026-12-12）

- `npm test`：15 个文件、201/201 通过；`npm run build`：typecheck 与 Vite 构建通过。
- `npm run capture`：12 张桌面/系统截图完成并已检查。首轮发现地图画布盖住关闭按钮，已用 `.map-head` / `#map-close` 的明确层级修复并复跑通过。只有 MediaPipe 的 Google 日志请求提示，没有外部美术或音频资源请求。
- `npm run e2e`：设置 `CHROMIUM_PATH` 到本机 Edge 后 10/10 通过（Playwright 自带 Chromium 未安装）。
- Playwright 实际渲染跑通七步序章（含真实战斗结算后的星币拾取、购买和激活）、全部 9 个章节事件、30/60/100 阈值、尾声、三个商店商品数、禁印惩罚和低 Anima 避让。另开一局跳过全部序章，第一章事件仍能完成。
- 六元素在 500ms 附近逐张截图检查（雷为 120ms）：冰晶、火焰、叶片、电弧、旋风、岩块形态可区分；禁印截图为紫色外扩。
- 30 次连续施法：平均 131.0fps，最长帧 22ms，>34ms 帧数 0；粒子最多 3 个活动 draw calls，池始终 8 槽。音频分析峰值 0.784，AudioContext 为 running。
- 等待元素区域 40 秒 TTL 并强制 GC：`worldZones=0`、`zoneVisuals=0`、`rings=0`、CPU 粒子=0；堆从 20,043,551 到 21,969,707 bytes，净增 1,926,156 bytes（约 1.84MiB），几何体只比探索前多 6 个，未出现随施法次数无界增长。
- BOT 走真实渲染/合成手循环，未误触发桌面彩蛋；截图未见 `GL_INVALID`、WebGL context loss 或未捕获异常。

### 尚未验证 / 后续重点

1. **两张静态照片通过不等于实时摄像头通过。**尚未由真人双手在实时 webcam 下验证 500ms 保持、8 秒冷却、左右手镜像和当前 `UPPER_HAND='Right'` 开关；如现场左右相反，只改第 16 行常量并重跑两张照片与 telemetry。
2. 没有真实 Android/iOS、Safari/Firefox 或移动端双指彩蛋测试；移动端本应不触发该彩蛋。
3. 音频使用分析节点验证了峰值，但未由人耳试听；真实摄像头、实时音色与设备性能仍应做一轮人工验收。
4. 全城既有渲染的总 draw calls 高于新增粒子池；本轮保证的是六术式每个活动效果 1 call、池 PC 8 / 移动 4，不代表整个城市已优化到 200 calls 内。

## 第七轮：夜间亮度与路灯自动亮灯

### 改了什么

- **夜晚整体亮度拉高**（`src/spellcraft/daylight.ts` 的 `NIGHT` 关键帧，第 50–53 行）：
  - `exposure` 0.82 → 1.12、`hemi` 0.34 → 0.8、`ambient` 0.42 → 0.92；
  - 天空 `top` 0x05070f → 0x0d1730、`horizon` 0x101a2e → 0x22304c、`bottom` 0x05060a → 0x101420，雾色随之抬亮，远景不再糊成纯黑；
  - 夜间月光（同一盏方向光）0.18 → 0.42，冷色 0x8fb4e8 → 0x9cc0f2，保留楼体轮廓与街道方向感。
  - `NIGHT_LATE` / `NIGHT_2` / `NIGHT_3` 都由 `NIGHT` 展开，自动继承。
- **路灯夜间自动开灯**（`src/spellcraft/scene.ts`）：
  - 灯泡实例色由「固定按修复度上色」改为 `LAMP_OFF → 该分区暖黄` 按夜间系数 `night` 插值：黄昏自动亮、清晨自动灭；修复度仍决定暖度（`STORY_LAMP_ON_DIM → STORY_LAMP_ON_WARM`）。
  - 新增灯罩光晕 `Points`（`lamp-glow`，`PointsMaterial` + halo 贴图，加色混合）与地面光斑 `InstancedMesh`（`lamp-pools`，`CircleGeometry` + 同一 halo 贴图）。两者各 **1 个 draw call**，不透明度由 `night` 控制，白天 `visible=false`。
  - 新增固定数量真实点光源：桌面 4 盏、移动端 2 盏，常驻场景（避免运行时增删灯光触发着色器重编译），每 300ms 重新分配给距离相机最近的路灯；强度 `night × (0.55 + 0.45 × 分区修复度) × LAMP_LIGHT_INTENSITY(66)`。
  - 灯光数量与路灯总数解耦：全城 577 盏灯，真实光源恒为 4 / 2 盏。
  - 实例颜色只在「夜间系数变化 > 0.01」或「修复度变化」时重算，不进入逐帧楼体遍历。

### 验证（2026-12-12）

- `npm test` 15 文件 201/201 通过；`npm run build`（typecheck + Vite）通过；`npm run e2e` 10/10 通过。
- Playwright 实测（1440×900，`?bot=1`，Edge）：
  - 22:00 晴：`night=1`、`exposure=1.12`、`hemi=0.8`、`ambient=0.92`、月光 0.42；4 盏路灯点光源强度各 36.3；`lamp-glow` 可见、opacity 1；`lamp-pools` 可见、opacity 0.75、577 实例。
  - 12:00：路灯点光源总强度 0，`lamp-glow` 不可见——白天自动关灯。
  - 画面中部平均亮度 8.03 → 21.12（约为原来 2.6 倍；旧值取自更早的雪夜截图，天气不同，仅作量级参考）。
  - 夜间 176.9 fps、116 draw calls（DPR 0.75）。新增路灯表现共 +2 draw call，真实光源恒 4 盏。
- 未验证：真实移动端 GPU 下 577 个地面光斑的填充开销、以及夜间人工手感；建议在真机上再确认一次夜间帧率。

## 第八轮：修复摄像头预览骨骼左右镜像

- **现象：** 左手出现在摄像头前，预览里骨骼却画在画面另一侧，与视频中的手左右对称。
- **根因（`src/spellcraft/main.ts` 的 `drawPreview()`）：** 视频用 `hctx.scale(-1,1)` 画成了 selfie（镜像）视图，而 kit 的 `hand.landmarks` **本来就是 selfie 空间**（`src/kit/types.ts` 第 5–7 行、`kit/mediapipe.ts` 第 13 行），旧代码又给骨骼加了 `map: p => ({ x: 1 - p.x })`，等于翻了第二次，正好和视频里的手相反。
- **修法：** 删掉那次额外的 x 翻转，骨骼按 selfie 空间原样绘制（第 1652–1657 行）。`#cam-preview` 的 CSS `scaleX(-1)` 与 `gesture-check`（本来就原样绘制）未改，其它页面（demo / pop）的映射不含翻转，无需改动。
- **验证（2026-12-12）：** Playwright 在 `?bot=1` 页注入合成手，读取 `#hand-canvas` 实际像素重心：
  - 手中心 x = 0.22 → 骨骼像素重心 **0.227**（修复前会是 0.773）
  - 手中心 x = 0.78 → 骨骼像素重心 **0.788**（修复前会是 0.212）
  - 画布跨度为 0.144–0.344 / 0.706–0.906，跟随手位置线性移动，无左右反转。
  - `npm test` 201/201 通过，`npm run build` 通过，无页面报错。
- **仍未验证：** 真实摄像头下的肉眼对齐（本环境无 webcam，用合成手与像素重心代替）。

## 第九轮：彩蛋判定放宽 · 路灯归位 · 夜间再提亮 · 红绿灯 · 出警节奏 · 职业标识 · 施法后清空识别

### 1. 「以下犯上」判定（`src/spellcraft/two-fingers.ts`）

用户截图骨骼是「上手食指中指朝上、下手朝下，但无名指与小指只半握（没有贴掌）」。旧阈值 `CURLED_MAX 1.3` 会把半握指判成伸直，因此永远不触发。

- 归一化尺度改为 `max(掌宽/0.6, 掌长×0.85)`：手掌侧对镜头、掌宽塌缩时不再失真。
- `EXTENDED_MIN 1.5 → 1.4`；`CURLED_MAX 1.3 → 1.5`，并新增相对条件 `CURLED_MAX_RATIO 0.85`：折叠指必须明显短于伸出的食指/中指，张开手掌仍被拒绝。
- 方向、`MIN_VERTICAL_GAP 0.04`、`UPPER_HAND='Right'`、500ms 保持、8s 冷却、handedness 取手都不变。
- HUD 新增「彩蛋」chip（`#ceremony-chip`）：只有桌面端两只手同时在画面里才出现，实时显示每只手的 `食/中/无/小` 归一化距离、方向与是否通过，差哪一条当场可见。
- 两张历史照片仍全部 `彩蛋条件 = true`；新增单测覆盖「半握 1.4 也通过」与「张开手掌仍被拒」。

### 2. 路灯不再站在马路上（`src/spellcraft/world.ts`）

- 旧偏移 `SIDE = 3.2` 正好压在 3m 半宽的路缘上，看起来立在车道里。改为 `4.8`（人行道靠路缘一侧）。
- 新增 `hitsBuilding` 判定：灯杆不再插进楼体；湖边照旧跳过。
- 实测 546 盏灯全部距街道中心线 4.8m，0 盏落在车道内（原 577 盏，31 盏因让开楼体被剔除）。

### 3. 夜间亮度（`daylight.ts` + `scene.ts`）

- `NIGHT`：`exposure 1.12 → 1.3`、`hemi 0.8 → 1.05`、`ambient 0.92 → 1.2`、月光 `0.42 → 0.55`；天空/雾色再抬亮一档。
- 楼体窗格自发光 `0.18 + night×1.05 → 0.18 + night×1.9`，夜里整片窗户明显发亮。
- 路灯：单灯光强 `66 → 130`、照射距离 `38 → 46m`；灯罩光晕直径 `6.2 → 6.4`、地面光斑半径 `6.5 → 8`、不透明度 `0.75 → 0.95`、灯泡球 `0.34 → 0.42`。
- 实测 22:30 画面中部平均亮度 `21.12 → 25.94`（最初版本为 `8.03`）。

### 4. 红绿灯与车速（`city-life.ts` + `city-life-view.ts`）

- 新增 `signalFor(axis, now)`：周期 14s，绿 6.4s + 黄 0.8s，x / z 两轴反相。
- 平民车辆在红灯 / 黄灯时停到「路口前 1.2m 停止线」；`responderId !== null` 的出警车辆完全不受信号约束（由 `Emergency` 驱动）。
- 车速：民用车 `bus 7.5→5`、`taxi 12.5→8`、其余 `9~13 → 5.5~8`；出警车 `RESPONDER_SPEED 17 → 9`，`Vehicle.speed 18 → 12`。
- 渲染：每个路口一根灯杆 + 两枚灯珠（x 轴 / z 轴各一），共 3 个 draw call；灯珠颜色每帧按信号更新。覆盖 ±120m、每 30m 一个路口（81 个）。

### 5. 职业 NPC 出警变慢（`city-life.ts`）

- `DISPATCH_DELAY_MS`：警察 2.6s、消防 3.6s、医护 2.2s。派单后先在驻地整备（警灯已亮），到点才上路。
- 叠加 `RESPONDER_SPEED 9`，同样距离的到场时间约为原来的 2 倍。

### 6. 职业 NPC 与车辆标识（`city-life-view.ts`）

- 制服主色提亮：警察 `0x24407f`、消防 `0xa8341c`、医护 `0xeef4fa`。
- 新增高亮反光背心（警察黄 `0xf2d94a`、消防 `0xffe066`、医护蓝 `0x2f8fdd`）与职业帽（深蓝 / 红 / 白）。
- 职业车辆新增车身反光条：警车白、消防黄、救护红；原有红蓝爆闪灯条保留。

### 7. 施法后清空识别（`src/spellcraft/main.ts`）

- `doCast()` 结束时设置 `poseIgnoreUntil = now + 620ms`，这段时间内喂给 `SequenceEngine` 的是 `null`。
- 效果：上一式的收尾手型不会直接接成下一式的起手（例如风旋以 `point` 收尾、霜以 `point` 起手），必须重新起手。

### 验证（2026-12-12）

- `npm test`：16 文件 **207/207 通过**（新增 `tests/city-life.test.ts` 5 项：双轴不同时绿灯、红灯停在停止线前、出警车不受交通更新影响、民用车速上限、派单整备延迟）。
- `npm run build` 通过；`npm run e2e` **10/10 通过**（首跑 demo 的 fist 用例偶发超时，重跑通过）。
- `node tools/verify-easter-egg.mjs`：两张照片均 `彩蛋条件 = true`。
- Playwright 实测：22:30 夜间 240fps / 103 draw calls；路灯 546 盏全部在人行道偏移 4.8m 处。
- 未验证：真机摄像头下彩蛋的实际手感与 `UPPER_HAND` 左右；职业 NPC 制服的近景观感（自动化镜头被 BOT 移动覆盖，未能取到近景截图，仅确认夜间截图里警车白色反光条可见）；真机移动端夜间帧率。

## 第十轮：视角闪现 · 车道 · 市民欢呼 · 跟随 · 窗色 · 远景 · 移动端

1. **原地转视角"闪现"**（`scene.ts` 指针锁创建处）：指针锁在重锁 / 触控板惯性 / 系统手势时会抛出异常大的 `movementX/Y`，被 PointerLockControls 直接积分成一次大角度跳转。新增捕获阶段监听，单次事件超过 140px 直接丢弃；正常快速甩动远低于该值。
2. **车辆开上人行道**（`city-life.ts` 的 `LANE`）：路面半宽只有 3m（人行道 3~27m），旧车道 `2.3m` 加上 1.9m 车宽会让车身压过路缘。`LANE 2.3 → 1.45`，实测 16 辆民用车横向偏移全部 1.45m，0 辆越界。
3. **被救市民起身欢呼**（`scene.cheerNear` + `npc-view.saluteNear` 支持自定义时长）：生术式救起市民后，市民起身并转向玩家高举双手 4.2s，同时有绿色光环 + 上升粒子；`reviveCitizen` 原本就已把状态切回 `wander`（站立）。
4. **剧情 NPC 一直追玩家**（`main.ts` 的提亚拉移动分支）：旧逻辑在非指定章节时无条件以玩家为目标。改为只有序章步骤未完成时贴身跟随；序章结束后回到自己的位置，只有被落在 26m 外才追上来。
5. **楼体窗光多色**（`scene.ts` 的 `facadeTextures`）：新增 `WINDOW_TINTS`（12 色，白 / 冷白为主，少量蓝、绿、粉、琥珀、紫），亮窗比例 0.3 → 0.42；立面材质 `emissive` 由暖黄 `0xffd9a0` 改为 `0xffffff`，让自发光贴图自己的颜色透出来；anisotropy 4 → 8。
6. **远景糊**：
   - 动态分辨率下限 `0.5 / 0.75 → 1.0`（低于 CSS 像素必然整屏发糊），"不设限"时的参考帧率 144 → 90，减少误降档；实测桌面 DPR 从 0.75 回到 **1.0**。
   - 雾距整体推远：夜 `340 → 470`、黄昏 `380 → 560`、白天 `520 → 680`、黎明 `400 → 520`；移动端系数 `0.62 → 0.78`。
   - 远景楼体不再在移动端无条件隐藏，只在速度模式 / 低画质时隐藏。
7. **移动端**：竖屏小屏隐藏遥测 chip（`#hud`），剧情面板收窄；实测 `?test=1` + iPhone 13 模拟：`is-touch is-portrait mode-touch`、DPR 1.25、96 draw calls、远景可见、无报错。

**验证（2026-12-12）：** `npm test` 207/207；`npm run build` 通过；`npm run e2e` 10/10；桌面 240fps / 140 calls / DPR 1.0。

**未验证：** 指针锁"闪现"的修复只做了参数级防护，本环境无法复现真实鼠标异常事件；市民欢呼与提亚拉跟随未取到近景截图，仅有逻辑与代码路径检查。

## 第十一轮：彩蛋门槛 · 奖杯 · 穿模 · 怪物 · 灾难 · 破坏 · 城市格局

1. **「以下犯上」彩蛋门槛（`two-fingers.ts`）**
   - 删掉 `UPPER_HAND='Right'` 的 handedness 硬约束，改为**按 `center.y` 决定上下手**；两只手都被识别成同一侧也能触发。
   - 方向值改为除以手掌尺度（`rawDirection / base`），阈值 `0.05 → 0.12`；只要上下手方向不互相违背（近水平算中性）就通过。
   - 折叠指上限 `1.5 → 1.6`、相对比例 `0.85 → 0.9`，纵向最小间距 `0.04 → 0.012`，保持 `400ms`、冷却 `8s → 5s`。
   - HUD chip 改为「上手↑✓ 食… 中… 无… 小…  下手↓✓ …  双指彩蛋 ✓ / 第一条失败原因」，可直接定位卡在哪一条件。
   - `tools/verify-easter-egg.mjs` 同步改成按 center.y 排序，两张照片仍 `彩蛋条件 = true`。
2. **冠军奖杯重绘（`ceremony.ts` 的 `drawTrophy`）**：金属横向渐变杯身 + 双侧杯耳 + 杯口金边与内壁暗面 + 星徽 + 锥形杯脚 + 大理石底座（纹理、金边、铭牌「结印之城·冠军赛 / CHAMPION 2024」）+ 背后光晕 + 高光扫过 + 五处脉动星芒；全部 Canvas 程序化，无图片素材。
3. **车辆 / 路灯穿模**：三处根因一起修
   - `lampFits` 增加 `clearOfRoad`：灯杆与行道树到任意街道中心线必须 > 5.4m，清掉了原先立在十字路口车道中央的灯。
   - `SERVICE_BAYS`（world.ts）统一声明 6 个职业车位，`city-life` 的 `DEPOTS` 直接复用它，且灯 / 树避开车位 4.2m —— 修掉「警车停在灯杆里（中心距 0.2m）」。
   - 出警车改为沿路网折线行驶（`roadRoute` + `advance`），不再斜穿街区与楼体；停车点取「离现场最近的路边」，车头朝下一个航点。
   - 实测：车流与 572 盏路灯最小中心距 **4.00m**，0 辆压人行道。
4. **怪物外观（`npc-view.ts`）**：市民与敌人拆成两套 InstancedMesh。敌人改为暗紫 / 焦黑自发光躯壳 + 驼背 + 双骨角 + 两只发光眼（青 / 红 / 紫，随呼吸缩放）+ 前伸利爪 + 背部三根骨刺 + 脚下紫色光环；体型 1.28~1.49 倍，与平民彻底区分。
5. **灾难逻辑（`combat.panic/knockDown/surge` + `main.beginDisaster`）**
   - 触发：严重过载事件到点，或街上活着的敌人 ≥ 8（冷却 45s）。
   - 触发时：35% 市民当场倒地（持续 90s）、其余全部逃离灾区、警消医六组同时出警、现场起火、立刻涌出 4 只敌人；之后每 2.8s 补倒地市民、每 5.6s 补 3 只敌人（上限 24）。
   - 市民平时改为躲**最近的敌人**（16m），不再是躲玩家；HUD 增加「灾难 90s」倒计时 chip。
6. **楼体与车辆破坏**：攻击性术式命中后 `scene.damageBuildings` 逐次焦黑（×0.45 亮度）、削顶（每级 −20% 高）、炸出碎屑与尘土，并在现场生成 `rubble` 灾害；`traffic.wreckAt` 把命中车辆变废车（车身压塌 62%、油漆焦黑、45s 后换新车）。
7. **城市改造**：路面半宽 3 → 5m（`BLOCK 22 → 18`，建筑最小退线 2.8m，人行道真有 2~3m）；`LANE 1.45 → 2.2`；灯杆偏移 6.2m；新增 7 座中段人行天桥（桥面 5.4m + 沿人行道下行的台阶 + 桥墩 + 发光扶手）、3 处地下商场入口（下沉井口 + 发光扶梯 + 玻璃雨棚立柱 + 「地下商场 / UNDERGROUND MALL」招牌 + 顶光）；人行道新增行道树与路缘灌木绿篱（`lampFits` 统一避让），小地图标出天桥 / 地下入口 / 山丘。
8. **分区**：商街以「商场」为主（12 栋宽体商场 + 顶部发光带），住宅以「别墅」为主（成对出现 + 四坡屋顶），非 CBD / 商街街格 7.5% 变成口袋公园并带小土丘，共 18 座山丘；地图外 16 座大山（圆锥 + 雪顶）形成盆地远景。

**验证（2026-12-12）：** `npm test` 16 文件 **211/211 通过**（新增恐慌 / 成片倒地 / 涌出敌人 / 废车 4 项）；`npm run build` 通过；`npm run e2e` **10/10**；`npm run capture` 全流程通过；`node tools/verify-easter-egg.mjs` 两张照片均 `彩蛋条件 = true`；实测车-灯最小距离 4.00m、出警航点全部落在路网中心线上、灾难触发后倒地 3 人 / 敌人 10 / 6 组出警 / panicking=true。

**未验证：** 真机摄像头下新阈值的手感（本机无摄像头，只能验证静态照片与合成手势）；天桥与地下商场入口只是视觉场景，玩家不能真的走上桥或下到商场；楼体破坏没有物理塌落动画（只有焦黑 + 削顶 + 碎屑）。

