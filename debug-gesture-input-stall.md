# Debug Session: gesture-input-stall
- **Status**: [OPEN — 真机复验]
- **progress_status**: deployed-real-camera-pending
- **Issue**: 真机单手术式无法识别；以下犯上不触发；合掌 HUD 显示五指张开，需区分稳定 pose、clap 动作事件、序列 busy 与彩蛋冻结。
- **Project Root**: d:\page-game
- **Evidence Source**: HTTP Debug Server http://127.0.0.1:7777/event（health + probe 已写入日志）
- **Debug Server**: http://127.0.0.1:7777/event
- **Evidence Directory**: C:\Users\hp\AppData\Local\Temp\page-game-gesture-input-stall
- **Log File**: C:\Users\hp\AppData\Local\Temp\page-game-gesture-input-stall\trae-debug-log-gesture-input-stall.ndjson
- **Env File**: C:\Users\hp\AppData\Local\Temp\page-game-gesture-input-stall\gesture-input-stall.env

## Reproduction Steps
1. 电脑端进入 spellcraft，摄像头正常显示后分别做 point/fist/open/victory。
2. 双掌快速拍合，观察 HUD pose、twoHand.present 与 clap 事件，而不只看手型文字。
3. 保持左手在上斜上指、右手在下斜下指，记录并拢距离、方向与掌心间距。
4. 无摄像头条件先用合成手与 fake webcam 自动复现；真机专属现象标记为待用户采集。

## Hypotheses & Verification
| ID | Hypothesis | Likelihood | Effort | Expected Signal |
|----|------------|------------|--------|-----------------|
| A | 摄像头或 MediaPipe 帧停止，导致没有新 pose | Medium | Low | frame.t 不增长、tracker.running/fps/videoTime 异常 |
| B | 稳定 pose 被阈值或切换 margin 卡住，原始分却已达标 | High | Low | scores 有高分但 pose=null 或长期停留旧 pose |
| C | ceremony.active / engine.busy / castLock 让 onFrame 提前返回 | High | Low | 有有效 pose 但 state=busy 或 ceremony.active=true，SequenceEngine 不更新 |
| D | 合掌只显示 open 是正常 pose，但 clap 动作因双手数、速度或距离未触发 | High | Low | twoHand.present、distance、events 中无 clap 或有 clap |
| E | 以下犯上的并拢、方向、上下间距坐标或阈值与真机不符 | Medium | Medium | 各几何量与阈值对照，明确哪一项不满足 |

## Log Evidence
- Probe: HTTP transport confirmed; pre-fix log cleared after transport validation.
- Instrumentation: `src/spellcraft/main.ts` onFrame，500ms A/B/C 状态采样；双手 200ms 与动作事件即时 D/E 采样。
- Pre-fix synthetic NDJSON（第一轮，行号按当次文件）：单手 frameTime 持续增长且 ceremonyActive=false（A/C 样本行 1-18、23-31）；合掌时两手 pose=open 且 events=[clap]（D/E 行 19-22）；clap 后单手仍有有效 point（行 26-31）。
- 结论边界：合成输入不能证明真实摄像头帧与 MediaPipe 正常；当前没有永久 busy/ceremony 卡死证据，也没有真机以下犯上几何量。

## Verification Conclusion
- Pre-fix：合成输入确认 open 与 clap 可同时存在；没有永久 busy/ceremony 卡死证据。真实摄像头不可用，A/B/E 的真机根因不能宣称已确认。
- Post-fix：NDJSON 行 13-21 记录 casts=1，持续合掌未连发；行 95-108 记录分开后再次合掌达到 casts=2，且 events=[]，证明新增保持合掌兜底与 rearm 生效。彩蛋全过程 ceremonyActive=false。
- 单元测试：77/77，通过 null-pose 双指几何候补、point/victory 四组合、间距/方向/持续保持、世界统计与 kit 套件。生产 build 通过。
- 发布：dep_6b1c10a4323769bd8d3903e3，status=9 succeeded，access_policy=2 public。调试 fetch 已全部移除，生产 dist 无 127.0.0.1:7777 / localhost:4191。

## Final Evidence Gate
- **Evidence Sources**: pre/post HTTP NDJSON；Vitest 77/77；production build；deployment wait terminal success。
- **progress_status**: deployed-real-camera-pending
- **Hypothesis Conclusions**:
  - A（摄像头帧停止）：INCONCLUSIVE（真机不可用；合成帧正常）。
  - B（稳定 pose 迟滞）：INCONCLUSIVE（已把 enter/exit/margin/debounce 从 .56/.34/.12/55 调整为 .50/.30/.06/45，待真机比较）。
  - C（busy/彩蛋永久吞输入）：REJECTED（合成 pre/post 均无永久卡死）。
  - D（open 与 clap 混为一谈）：CONFIRMED（open 是手型、clap 是动作；保持合掌兜底已验证不连发且可 rearm）。
  - E（彩蛋几何/稳定 pose 候补不足）：INCONCLUSIVE（已加入 null-pose 双指几何候补并放宽为 gap=.38、vertical=.14、hold=500ms；真机待验）。

## Cleanup
- 已删除 A/B/C/D/E 调试插桩与 runId 上报，停止本地游戏与 Debug Server，删除部署临时源。
- 另一台电脑需验证真实 MediaPipe pose、合掌与以下犯上；未把真机结果伪装成已验证。
