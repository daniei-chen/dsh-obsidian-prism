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
| 9 | 推理档位滑条（effort slider） | 已实现 | 实测 | 官方宿主没有 `[data-model-selector-panel]`，也没有 `dsh:prism:model-state`；推理等级藏在两级菜单的第二层：`[role="menuitemradio"]` × 4（Off / Low / High / Max），当前值在 `aria-checked` 上。新增 `runtime/effort-menu-bridge.ts` 作为适配器（不是选择器补丁）：观察 `[role="menu"]`，命中含 radio 的那一层后在菜单顶部注入 Prism 材质轨道——`.ces-ag-effort-row[data-effort-material]` 包 `.ces-track` + `.ces-fill` + `.ces-knob`，与 Prism 其余滑条同款；指针 `pointerdown`/`pointermove` 实时预览、`pointerup` 提交，键盘 Arrow / Home / End 同样可用，提交方式一律是点击对应 radio，沿用宿主自己的选择路径。实测：注入后 `role="slider"`、`aria-valuetext="Low"`、fill 与 knob 位于 1/3 处、轨道 192×28；指针拖到右端时 `aria-valuenow` 由 1 变 3，触发器 `aria-label` 从「推理等级 Low」变为「推理等级 Max」，菜单关闭且桥接自清理 |
| 10 | 侧边栏增强（fold / glide pill） | 部分 | 实测 | **glide pill 已验证**。`motion="ultra"`、`restyle="on"` 下从会话 `a8dfad` 切到 `832de5`，`.ag-cs-sidebar-glide-pill` 被挂到 `BODY`（`left:10px` / `top:300px` / `height:24px`），同一节点上跑两个动画：`CSSAnimation` `ag-cs-glide-fade` 250 ms linear，以及 Web Animations 弹簧 240 ms——`linear()` 缓动带 `1.0057` 过冲峰值，与源码 `durationMs:240 / stiffness:390 / damping:32 / mass:0.9` 完全吻合；260 ms 后 pill 自行移除。**fold 未验证**：`.ag-cs-sb-more-btn` 需要 `sidebarNavFold="on"` 且侧边栏项数大于 `SIDEBAR_FOLD_LIMIT`（`workbench-enhancer.ts:22` 定为 8）。设置已在 patch 里打开，但当前实例只有 3 项（1 workspace + 2 session），而**空会话不落盘**：连点 6 次「新建会话」后项数仍是 3。改用复制会话目录伪造时被存储层 header 校验拒绝（`assertStoredIdentity` 要求文件内 id 与所在目录名一致），并连带使 workspace 服务无法激活，已回滚。要验证需 9 个以上**带消息的**真实会话
| 11 | 宿主图标动效 | 已实现 | 实测 | `data-ag-cs-icon-injected` 2 处，含发送按钮的 `arrow-up-launch` |
| 12 | 发滑动效（motion choreography） | 已实现 | 实测 | `data-composer-submit` 由 Prism 依 `aria-label` 桥接写入，CSS/图标/运行态共用同一控件 |
| 13 | 思维链翻译（thought translator） | 已实现 | 实测 | 默认 `thoughtTranslate: "off"`（`shared/schema.ts:362`），需在 profile patch 的 `ui-prism` 行开启。折叠时不接管是对的（没有正文）；**展开后立即接管**，内部 DOM 换成 Prism 的 `_root_l4nv8_*` 结构。**关键前提是翻译配置文件存在**：`$DSH_HOME/ui-prism-thought.json`。缺这个文件时 `machine` 档会去走网络路径并报 `fetch failed`，补上后（哪怕 `profiles` 为空也可）`machine` 档走内置机器翻译，全程不出网。实测：RPC `{"action":"translate","text":"I should look at the repository layout first, …","mode":"machine","targetLang":"zh-CN"}` 返回 `{"ok":true,"translatedText":"我应该首先查看存储库布局，然后决定要触摸哪个表面。","engine":"machine"}`（HTTP 200，鉴权头 `X-Prism-Token`）；页面上 `.ag-prism-thought-translated` 容器出现，译文正文 CJK 占比 **0.931**，原文经 `data-ag-prism-thought-source` 完整保留，meta 区只有标准「重试翻译」按钮、无 fallback 徽章，即非降级结果 |
| 14 | 提示词建议（prompt suggester） | 已实现 | 实测 + 代码 | 写入口经 contenteditable 修复后可用；建议内容由宿主提供，是否需要 API 未验证 |
| 15 | @ 提及 / 斜杠命令（omni） | 已实现 | 实测 + 代码 | 写入路径同上；候选菜单由宿主渲染 |
| 16 | 主题与调色板 token | 已实现 | 实测 | 页面存在 28 个 `data-ag-cs-*` 属性（`theme`/`palette`/`accent`/`motion`/`perf` 等）与 5 个 Prism 样式表 |
| 17 | 设置面板 | 部分 | 实测 + 待验 | 插件管理已实测：插件页「已安装插件」列出 **Prism 主题 v0.0.1-rc.4**，详情页有卸载按钮、启用开关，并渲染包 README。主题设置分区依赖 `settings.section` / `settings.plugins.tab` / `settings.general.item` 三个座位，它们在官方包中分别出现 15 / 8 / 11 次，均存在；但侧边栏唯一的设置入口是 `sidebar.settings` 内的**账号菜单**（`aria-label="账号菜单"`），未登录状态下展开只有插件相关项、没有设置项，因此设置页与 Prism 主题分区无法进入验证 |

## 统计

- **已实现**：14 项（1–6、8、9、11–16）
- **部分**：2 项（10、17）
- **未实现**：0 项
- **明确不移植**：1 项（7）
- 合计 17 项，无一项同时落入两种状态。

## 与 DoD 的关系

DoD 要求「每通道恰好落入 `已实现 / 原生替代 / 明确不移植` 之一」。当前仍有 3 项不满足：第 10、17 项（部分），加上已裁定的第 7 项（明确不移植，符合 DoD 但不算实现）：

- 第 9 项：模型菜单已可打开，缺口是锚点——`effort-slider.ts` 只认 `[data-model-selector-panel]`，官方用 `[role="menuitemradio"]` 组。
- 第 13 项：思维链已能真实渲染，缺口同样是锚点——Prism 找 `[data-reasoning-content]`，官方用 `[data-disclosure-row][data-expandable]`。
- 第 10 项：需要两个以上会话产生「选中项切换」，滑动指示只在切换时存活 240 ms；目前已能创建两个会话，尚未在该时序下取到证据。
- 第 17 项：插件页管理已实测；主题设置分区仍进不去，因为设置入口（账号菜单）在未登录状态下不含设置项。

第 7 项已裁定为 `明确不移植`，依据记在该行与 `PRISM-HOST-ANCHORS.zh.md` 第五节：座位不存在，且 `contextPressure` / `contextBreakdown` / `useUsage` 只能经 slot 注册获得，DOM 注入无法取得真实数据。

## 复现

```powershell
# DOM 断言
node .verify/eval.mjs
# 绘制预算
node .verify/probe.js   # 写入空闲/唤醒探针后执行
# 截图
node .verify/cdp.mjs Page.captureScreenshot shot-params.json shot-clean.png
```
