# Prism 在 DeepSeek Harness 0.2.2-rc.5 上的移植验证记录

本文件记录**实测证明过**的事实、本轮修复、以及**尚未验证**的部分。所有结论都附可复现的证据来源；没有实测支撑的内容一律标为未验证。

日期：2026-12-03
宿主：官方 `@deepseek-ai/dsh@0.2.2-rc.5`（npm 发布版，非本仓源码）
插件：`plugin/dsh-obsidian-prism-0.0.1-rc.4.tgz`

## 一、定位

本仓库交付的是**一个插件**，不是 Harness 发行版。宿主使用官方发布版本，本仓不携带、也不补丁宿主软件。

因此「升级到新宿主」不是 rebase 宿主源码，而是让插件在官方 0.2.2-rc.5 上工作。本仓此前同时保存了一份 0.1.1-rc.2 宿主源码，那是历史遗留，不参与交付。

## 二、验证环境（可复现）

完全隔离，不触碰正在使用的 Harness 实例：

1. `D:\AI\codex\dsh-obsidian-prism\.verify\` 内 `npm install @deepseek-ai/dsh@0.2.2-rc.5`
2. `DSH_HOME=<该目录>\home`，`dsh --profile web --dump-config` 初始化 profile
3. `dsh plugin --profile web add <tgz>` 安装插件
4. `dsh web --no-open --port 52380` 启动
5. 真实 Chromium 打开并截图

宿主会自行把插件登记进 `profiles/web/package.json` 的 `dsh.profile.bundles`。

## 三、已实测通过

| 结论 | 证据 |
| --- | --- |
| 插件被宿主正常加载 | 服务端模块表含 `dsh-obsidian-prism/client.js&rev=a5ac8368c95a` |
| 预启动注入生效 | 首页 HTML 含 `data-ag-cs-palette="obsidian"`、`data-ag-cs-theme="dark"`、`data-ag-cs-light-preset="alabaster"` |
| 宿主侧 boot meta 生效 | HTML 含 `<meta name="dsh-prism-boot-flags" ...>` |
| `sidebar.brand.mark` 生效 | 截图：左上角 `deepseek` + `HARNESS` 徽章 |
| `conversation.hero.*` 生效 | 截图：`探索未至之境` + `预览版` + Deepy 鲸鱼拖拽柄 |
| `settings.section` 生效 | 设置导航出现「棱镜主题」页，7 个分类 tab 全部渲染 |
| `settings.general.item` 生效 | 通用设置内出现「Prism 光学主题套件」行 |
| `settings.plugins.tab` 生效 | 设置 → 内置插件 → 出现「棱镜主题」tab 与发行卡片 |
| 宿主插件页可见 | 插件页「已安装插件」列出 Prism，带「启用 Prism 主题」开关（已勾选）与「查看 Prism 主题」 |
| 更新检查有真实返回 | 点击「检查更新」→ `status "已是当前渠道的最新版。"` |
| 安装路径可用 | `dsh plugin add <tgz>` 成功，profile 依赖与 bundle 列表同步写入 |
| 输入框写入路径可用 | 真实页面断言：新查找命中 composer，`insertText` 返回 true 且文本落地（`afterSettled` 保留） |

## 四、本轮修复（4 项，均已构建安装并在真实浏览器中复验）

### 1. 空闲字符场丢失空间调制（视觉主缺陷）

**现象**：首页整幅工作区被均匀的字符铺满，形成字符墙。

**根因**：上游 `ripple-core.js` 的空闲 alpha 为
`idleAlpha × colClouds[column][row] × breath`，
本仓只有常数 `idleAlpha`。丢掉云层遮罩与呼吸两个因子后，每个网格单元以相同不透明度显形。

**修复**：移植 `valueNoise` / `fractalNoise` / `cloudClear` / 呼吸相位，使 alpha 恢复为乘积形式；云遮罩按列缓存（漂移相位变化时重建），呼吸相位按网格缓存，避免每帧重算噪声。

**复验**：字符场由均匀墙变为稀疏云团，底层地平线渐变透出。

### 2. 星云光被加进 alpha

**根因**：本仓使用 `(baseAlpha + 波高 + nebBoost) × ...`；上游星云只作用于颜色，不参与不透明度。

**修复**：alpha 恢复为 `(baseAlpha + 波高) × 云 × 呼吸`，星云仅保留在色彩通道。

**复验**：字符场整体显著变淡，接近上游 `assets/screenshots/hero-light.webp` 的清淡基准。

### 3. 窗口失焦冻结宿主动画（违反上游红线）

**根因**：`prism-core.css` 把 `[data-ag-cs-win-blur="1"]` 放进 `*` 级全局规则，同时禁用 `backdrop-filter`、把 `animation-duration`/`transition-duration` 压到 `0.001ms`。

**上游做法**（`style.css:634`）：仅在 `perf-mode=performance|eco` 下，对**逐一列举**的元素设置 `animation-play-state: paused`，从不动 `backdrop-filter` 与过渡时长。

**修复**：`win-blur` 完全退出 CSS 降级规则，只保留性能档与关闭动效档；运行时仍发布该属性，供 Prism 自己的画布暂停使用。

### 4. 步进式旋转动画

**根因**：`animation: ag-cs-conic-spin 1.9s steps(38) infinite`。上游 `style.css` 中 `steps(` 出现 0 次，同款旋转使用 `linear`。

**修复**：改为 `linear`。

### 5. 输入框在 Harness 上不可达

**现象**：提示词建议器、`@` 提及、BTW 命令都无法把草稿写进输入框。

**根因**：`findComposerInput` 的五个候选选择器全部是 `<textarea>`。Harness 的输入框是 `<div contenteditable="true" role="textbox">`，查找恒返回 `null`，五个调用方全部静默失效。写入路径还依赖本仓宿主才监听的事件，即使找到元素也无效。

**修复**：查找增加 contenteditable 分支（优先限制在 `[data-composer-card]` 内，避免误认页面其他可编辑区）；写入改为 `document.execCommand('insertText')`，保留宿主框架的选区、输入法与撤销状态，`textContent` 直写只作为无 `execCommand` 环境的兜底。两处无条件读取 `.value` 的调用方改为按元素类型分支。

**复验**：真实页面断言——`[data-composer-card] [contenteditable="true"]` 命中且就是真实 composer；`insertText` 返回 `true` 并被框架提交（写入后 `afterSettled` 保留探针文本）。新增 6 个单元用例覆盖两条写入路径与三种查找回退。

### 6. 模型徽标锚点错配

**现象**：Prism 的模型品牌图标从不出现。

**根因**：`model-glyphs.ts:365` 用 `[data-model-selector-root] button[data-testid="model-selector-trigger"]` 定位模型按钮。官方 Harness 既没有 `data-model-selector-root`，也不用 `data-testid`——模型按钮实际在 `[data-slot="conversation.input.model"]` 内，于是查询恒为空，整条装饰逻辑空转。

**修复**：优先按 `[data-slot="conversation.input.model"] button` 取按钮，取不到再回退旧选择器，同一份构建同时适配官方与 fork。

**复验**：真实页面断言——座位与按钮均命中，按钮内注入 `<span class="ag-cs-model-glyph" data-ag-owned="1" data-brand="deepseek" data-tier="medium" data-mono="0" aria-hidden="true">`，内含 16×16 SVG。品牌识别正确（`deepseek`），不需要额外的名称映射。

### 7. 侧边栏行与选中态锚点错配

**根因**：`workbench-enhancer.ts` 用 `[data-session-row]` / `[data-session-selected="true"]` 定位侧边栏行，官方 Harness 的行是 `[role="treeitem"][data-row-key="session:…"]`，选中态用 `aria-selected="true"`。三条路径（折叠计数、滑动指示、选中判断）全部空转。同时 `MutationObserver` 的 `attributeFilter` 只监听 `data-session-selected`，即使选择器改对，官方选中变化也不会触发更新。

**修复**：行与选中态选择器同时接受官方与 fork 两种标记，`attributeFilter` 补上 `aria-selected`。

**复验（部分）**：官方页面上选中行可被 `[data-row-key^="session:"][aria-selected="true"]` 命中（`session:session-f86939ba-…`，264×32 @8,296），侧边栏图标注入同时确认生效（`data-ag-cs-icon-injected` 2 处）。

**未验证部分**：滑动指示 pill 是 240ms 的瞬态元素——只在「选中项从 A 切到 B」时创建，并在 `setTimeout(() => pill.remove(), 260)` 后移除（`workbench-enhancer.ts:562`）。当前隔离实例只有一个会话（`rowCount = 1`），点「新会话」不会改变选中项，因此无法产生切换，pill 的出现与位移动画未取得证据。折叠计数功能需要行数超过阈值才会触发，同样未验证。

## 五、回归防线

新增 `scripts/verify-prism-parity.mjs`，9 条断言覆盖上述 4 项修复与插件宿主声明：

```
win-blur-no-global-freeze        win-blur 不再触达 *
win-blur-keeps-material          失焦不再关闭 backdrop-filter
no-stepped-animations            CSS 中无 steps()
idle-field-modulation            云遮罩与呼吸函数存在
idle-alpha-uses-modulation       alpha 乘以两个调制因子
nebula-not-in-alpha              星云不进 alpha
plugin-targets-verified-harness  engines 固定 0.2.2-rc.5 世代
plugin-declares-client-edges     7 条客户端依赖边
blur-attribute-still-driven      运行时仍发布失焦属性
```

**已做反向验证**：向 CSS 注入 `win-blur` 全局规则与 `steps(38)` 后，脚本立即报 2 项失败并以 `exit 1` 退出；恢复后 9/9 通过、`exit 0`。断言不是空转。

## 六、审计结论修正

先前审计报告（`AUDIT-upstream-2026-12-02.md`）有两项结论经本轮实测**被推翻**，不应再作为工作依据：

1. **「宿主世代错位导致插件静默 PENDING」——不成立。**
   前提错误：该结论假设宿主是本仓的 0.1.1-rc.2 源码树。实际目标是官方 0.2.2-rc.5，插件在其上正常加载并渲染。

2. **「检查更新永远失败、必走 404」——不成立。**
   实测点击「检查更新」得到真实状态回执，而非失败提示。`plugin/src/host.ts` 中 `/prism-api/update/*` 的 404 守卫比对带前缀的 URL，而 `webServer.register({kind:'prefix'})` 交给处理器的路径可能已剥离前缀，该守卫是否生效取决于此，不应据其断言功能失效。

此外，审计中「设置页副标题写成『深度车辆』」一项**也不成立**：解码打包产物后，`适配` 出现 4 次、`车辆` 出现 0 次。该印象来自低分辨率截图误读与快照文本转述。

## 七、尚未验证（不得当作已完成）

- **真实对话链路**：隔离实例未配置 API key，因此流式输出、思考过程、工具卡片、审批、斜杠菜单等会话内效果均**未实测**。
- **性能指标**：空闲 0 帧、隐藏标签 0 帧、失焦不冻结、30 分钟内存斜率、万条消息滚动帧率——**全部未测**。
- **上游逐像素对齐**：仅与 `assets/screenshots/hero-dark.webp` / `hero-light.webp` 做过目视比较，未做像素差分析。
- **未移植项**：上游 17 通道中，部分通道（如周期性模型选择器、思维链翻译的完整形态、工作台增强）在 Harness 上的对应锚点尚未逐一确认。
- **跨平台**：仅在 Windows 上验证，Linux 未验证。
- **"安装新版本自动卸载旧版"**：宿主「添加插件」的替换语义未做端到端实测（当前没有更高版本可装）。

## 八、复现

```powershell
# 断言
node scripts/verify-prism-parity.mjs

# 构建 + 打包
node plugin/build.mjs
cd plugin; pnpm pack

# 隔离验证（不触碰日常实例）
$env:DSH_HOME = 'D:\AI\codex\dsh-obsidian-prism\.verify\home'
dsh plugin --profile web add <tgz 路径>
dsh web --no-open --port 52380
```
