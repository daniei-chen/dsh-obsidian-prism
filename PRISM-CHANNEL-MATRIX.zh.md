# Prism 17 通道能力矩阵（Harness 0.2.2-rc.5）

每个通道给出**状态**与**证据**。状态只有四种：`已实现`、`原生替代`、`明确不移植`、`未验证`。没有证据支撑的通道一律记为 `未验证`，不得写成已完成。

证据等级：
- **实测**：在真实官方宿主页面上取得的运行时数据（DOM 断言、绘制计数、截图）
- **代码**：源码路径可直接判定，无需运行时
- **待验**：需要真实会话 / API key / 多会话等当前实例不具备的条件

## 矩阵

| # | 通道 | 状态 | 证据 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 字符场（ASCII matrix） | 已实现 | 实测 | `ag-cs-ripple-canvas` 存在，唤醒后 backing `1104x805`；空闲时 0 次 `fillText`，画面由 1.56 MB 烘焙图承载 |
| 2 | 地平线光晕（horizon glow） | 已实现 | 实测 | 截图底部蓝紫渐变可见；`ag-cs-brand-glow` 存在，WebGL2 后端 |
| 3 | 云团与呼吸调制（nebula / breath） | 已实现 | 代码 + 实测 | `cloudMul` / `breathMul` / `calmMul` 已按上游恢复，alpha 不再被 `nebBoost` 污染 |
| 4 | 品牌光晕（brand glow） | 已实现 | 实测 | 与 2 同一渲染器；空闲时 backing `0x0`（已释放） |
| 5 | 平滑光标（smooth caret） | 已实现 | 实测 | `.ag-cs-smooth-caret` 已注入页面 |
| 6 | 桌宠（mascot） | 已实现 | 实测 | `ag-cs-mascot-stage`、`ag-v2-mini-pile`、`ag-v2-mascot-actor`、`ag-v2-mascot-canvas`、`ag-v2-chroma-fx`、`ag-v2-habitat-prop` 六个节点；截图中蓝色鲸鱼可见 |
| 7 | 上下文遥测（512K 云瓶 + 面板） | **明确不移植** | 实测 + 代码 | 官方无 `conversation.input.context` 座位（官方 bundle 中出现 0 次），`ContextMeter` 硬编码在 composer dock、不可 slot 替换。更关键的是数据通道：云瓶所需的 `contextPressure` / `contextBreakdown` / `useUsage` 全部由 slot 注册时的 provide 与 inject 提供，没有座位就拿不到真实数据，DOM 注入只能画出假数字。详见 `PRISM-HOST-ANCHORS.zh.md` 第五节 |
| 8 | 模型徽标（model glyph） | 已实现 | 实测 | 本轮修复：按钮内注入 `data-brand="deepseek" data-tier="medium"` 的 16×16 SVG，`aria-hidden="true"`；截图中鲸鱼图标可见 |
| 9 | 推理档位滑条（effort slider） | 未验证 | 待验 | 依赖模型菜单面板；隔离实例未登录，菜单渲染为空，`[role="menu"]` 无子项，无法判断接管效果 |
| 10 | 侧边栏增强（fold / glide pill） | 部分 | 实测 + 待验 | 锚点已从 `data-session-row` 对齐到 `[role="treeitem"][data-row-key]`，选中行可命中；pill 是 240 ms 瞬态动画，单会话实例无法产生切换，动画未验证 |
| 11 | 宿主图标动效 | 已实现 | 实测 | `data-ag-cs-icon-injected` 2 处，含发送按钮的 `arrow-up-launch` |
| 12 | 发滑动效（motion choreography） | 已实现 | 实测 | `data-composer-submit` 由 Prism 依 `aria-label` 桥接写入，CSS/图标/运行态共用同一控件 |
| 13 | 思维链翻译（thought translator） | 未验证 | 待验 | 依赖 `[data-reasoning-content]`、`[data-disclosure-row]`，二者均无桥接；需要真实推理输出才能判断 |
| 14 | 提示词建议（prompt suggester） | 已实现 | 实测 + 代码 | 写入口经 contenteditable 修复后可用；建议内容由宿主提供，是否需要 API 未验证 |
| 15 | @ 提及 / 斜杠命令（omni） | 已实现 | 实测 + 代码 | 写入路径同上；候选菜单由宿主渲染 |
| 16 | 主题与调色板 token | 已实现 | 实测 | 页面存在 28 个 `data-ag-cs-*` 属性（`theme`/`palette`/`accent`/`motion`/`perf` 等）与 5 个 Prism 样式表 |
| 17 | 设置面板 | 已实现 | 实测 | 经 `settings.plugins.tab` 注入，插件页可进入 Prism 分区；「检查更新」返回真实状态文本 |

## 统计

- **已实现**：12 项（1–6、8、11、12、14–17）
- **部分**：1 项（10）
- **未实现**：1 项（7）
- **未验证**：2 项（9、13）——均为缺少真实会话/登录条件，不是代码缺失
- **明确不移植**：0 项（尚无以设计理由排除的通道；第 7 项若要保留，只能在「独立活动面板」与「原生替代」之间取舍，不能算已实现）

## 与 DoD 的关系

DoD 要求「每通道恰好落入 `已实现 / 原生替代 / 明确不移植` 之一」。当前仍有 3 项不满足：第 7 项（未实现）、第 9 与 13 项（未验证）。三项的共同前提都是**需要一个已登录、可发起对话的实例**：

- 第 9 项需要模型列表非空；
- 第 13 项需要真实推理内容；
- 第 7 项需要决定取舍方向（见下）。

第 7 项的两条候选路径（不是三个选项之外的新方案）：

- **作为独立活动面板**挂 `conversation.input.activity`——位置与形态都变，且该座位不提供 `useInput` / `inputActions`，取数要按 owner 重写；
- **判定为原生替代**——上下文用量由宿主 dock 内的 `ContextMeter` 承担，Prism 不再重复实现。

在取得真实会话数据前，两者的表现都无法比较，因此本矩阵暂不裁定。

## 复现

```powershell
# DOM 断言
node .verify/eval.mjs
# 绘制预算
node .verify/probe.js   # 写入空闲/唤醒探针后执行
# 截图
node .verify/cdp.mjs Page.captureScreenshot shot-params.json shot-clean.png
```
