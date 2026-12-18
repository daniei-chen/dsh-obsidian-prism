**v0.1.2，发布候选。** 固定 beta.10 夹具下 **285 个测试文件、4,369 项测试**通过，类型检查、构建和包验证通过。隔离 Harness 0.3.0-rc.4 上，相同 18 个安装 JavaScript 通过 **82 项不重复功能检查**：伙伴生命周期 16、Host 翻译与配置冲突 2、自定义 CSS 11、侧栏/浏览器 18、代码折叠 4、更新/检查 5 和 Host 服务 26。另有添加插件与冷启动 4 项安装检查，30 个归档文件全部匹配。归档 2,814,359 字节，SHA-256 为 `5abdea9134d5ebeec240bd5bc47ce672b699cd7a31c5dc248081f16a141ddfb7`。[安装证据](upstream-evidence/native-v0.1.2.json) · [归档收据](upstream-evidence/release-v0.1.2.json)。继续保持 `completeParity:false`。

**v0.1.1，已发布。** [发行页](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.1.1)。固定 beta.10 夹具下 **283 个测试文件、4,331 项测试**通过，类型检查、构建和包验证通过。隔离 Harness 0.3.0-rc.3 上，相同 18 个安装 JavaScript 通过 **162 项不重复功能检查**：伙伴生命周期 16、设置与翻译边界 2、壁纸 56、自定义 CSS 11、侧栏/浏览器 24、更新/检查 5、rc.3 语义色 3、Host 边界 19 和 Host 服务 26。另有添加插件与冷启动 4 项安装检查，30 个归档文件全部匹配。归档 2,807,279 字节，SHA-256 为 `d655c4e5bfd004c102668e4c49b9ab4bbdffb4968c5602a848a136e8669103a8`。[安装证据](upstream-evidence/native-v0.1.1.json) · [归档收据](upstream-evidence/release-v0.1.1.json)。继续保持 `completeParity:false`。

**v0.1.0，已发布。** 固定 beta.10 夹具下 **282 个测试文件、4,310 项测试**通过，类型检查、构建和包验证通过。最终 2,796,652 字节归档在隔离 Harness 0.3.0-rc.3 上通过 **192 项不重复安装态功能检查**：原生模型入口 2、rc.3 语义色 3、更新/Inspector 5、遥测 16、侧栏/浏览器 24、设置搜索 8、原生代码折叠 4、Worker 动效 14、字体外观 16、自定义 CSS 10、伙伴队列 8、壁纸 56、Host 服务 26，另有添加插件/冷启动 4 项。18 个安装 JavaScript 与全部 30 个归档文件均匹配。SHA-256：`b92f05fa9ad4c49d85bb4220ec0ab34b17bcdb6137798270784c426b7f7398da`。[安装证据](upstream-evidence/native-v0.1.0.json) · [归档收据](upstream-evidence/release-v0.1.0.json)。继续保持 `completeParity:false`。

**v0.0.42 已发布复测。** [发布页](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.42)。 固定 beta.10 夹具下 272 个测试文件、4,239 项测试通过，类型检查、构建和包验证通过。Harness 0.3.0-rc.3 隔离安装态通过 70 项不重复功能检查：原生模型名称与菜单 2 项、rc.3 语义色 3 项、更新/Inspector 5 项、遥测 16 项、侧栏/浏览器 18 项、Host 服务 26 项，另有添加插件/冷启动 4 项。18 个安装 JavaScript 与 30 个归档文件全部匹配。在隔离配置中对 `node tests/native-browser-isolated.mjs --model-trigger` 与 `--theme-tokens` 复测，两者都会阻止会话提示提交。上游整体迁移仍在继续，保持 `completeParity:false`。

# 插件开发

**v0.0.41 复测。** 固定 beta.10 夹具下 272 个测试文件、4,236 项测试通过，类型检查、构建和包验证通过。Harness 0.3.0-rc.3 隔离安装态通过 54 项不重复功能检查：两种原生链接目标合计 7 项侧栏/浏览器、更新与 Inspector 5 项、遥测 16 项、Host 服务 26 项，另有添加插件/冷启动 4 项；18 个安装 JavaScript 和全部 30 个归档文件均匹配。使用 `PRISM_BROWSER_LINK_OPENING=sidebar|new-tab` 分别复测链接目标；更新套件验证 rc.3 的 scoped `listBundles({ names })` 与真实 GitHub 目录，冲突重复身份由聚焦单测覆盖。上游整体迁移仍在继续，保持 `completeParity:false`。

**v0.0.40 复测。** 固定 beta.10 夹具下 272 个测试文件、4,234 项测试通过，类型检查、构建和包验证通过。Harness 0.3.0-rc.2 隔离安装态通过 37 项不重复功能检查：壁纸设置/运行时色板 5 项、侧栏/浏览器 6 项、Host 服务 26 项；另通过添加插件/冷启动 4 项。18 个安装 JavaScript 与全部 30 个归档文件均匹配。壁纸定向运行使用受控 runtime-status 事件验证安装态摘要色板；控制台中的 4 条 503 是刻意构造的恢复夹具。使用 `.artifacts` 下相互独立的配置运行 `node tests/native-wallpaper.mjs --runtime-status-only` 和 `node tests/native-browser-isolated.mjs`。上游整体迁移仍在继续，保持 `completeParity:false`。

**v0.0.38 复测。** 固定 beta.10 夹具全量通过 272 个测试文件、4,231 项测试，类型、构建和包验证通过。原生隔离验收使用 Harness 0.3.0-rc.2：壁纸 48、侧栏/浏览器 18、Host 服务 26，共 92 项功能检查；添加插件和冷启动各 2 项。复跑壁纸可用 `node tests/native-wallpaper.mjs`，仅测中英文运行状态用 `--runtime-status-only`，透明度拖动用 `--opacity-drag`。本地视频/图片为合成夹具，实际 Host Blob 通路受验，不能据此宣称全量壁纸导演兼容。[证据](upstream-evidence/native-v0.0.38.json)。

**v0.0.37 复测。** 用 wallpaper-selection-summary.client.spec.tsx 与 settings-concurrency.client.spec.tsx 验证语言、草稿和拒绝保存。隔离配置中的 node tests/native-wallpaper.mjs 会先验证真实键盘展开、零写入和 390px 摘要，再展开微调执行原有流程。固定上游全量 271 文件、4,219 项通过。[安装范围](upstream-evidence/native-v0.0.37.json)。

v0.0.36 固定上游检查通过 4,207 项测试。当前构建隔离安装态覆盖壁纸、侧栏/浏览器、代码折叠、设置搜索、自定义 CSS、字体、更新、四项宠物核心动效与 26 项 Host 检查。完整冬季/酒馆/图鉴原生验收及翻译缓存原生场景仍待复测，详见[范围记录](upstream-evidence/native-v0.0.36.json)。只用 `.artifacts` 隔离配置、隐藏 Host 和本地模拟服务；阻止真实会话提示提交。

设置就绪回归只使用隔离 Host profile：首次 `/api/settings/describe` 受控延迟时确认 Prism 不显示开关、不写配置；Host 恢复后再确认真实快照。另一项仅覆盖描述响应的夹具检查 `enabled:false` 仍显示关闭且没有 mutation。设置 `PRISM_BROWSER_TEST_HOME` 与 `PRISM_BROWSER_OUTPUT` 到 `.artifacts` 下的隔离路径，再运行 `pnpm run test:native:settings-readiness:isolated`。

[v0.0.34 安装态实测](upstream-evidence/native-v0.0.34.json)：在 Harness 0.3.0-rc.2 上，Horizon 会话底光（`horizon3-horizon`）12 项通过，壁纸定向复测（`horizon3-drag`）2 项通过。后者检查启动导入和一次鼠标拖动。

[v0.0.35 安装态证据](upstream-evidence/native-v0.0.35.json)记录同一隔离 Harness 版本上的 42 项不重复功能检查和 4 项添加插件/冷启动检查：7 项设置就绪（加载、受控 503 恢复、畸形 descriptor 重试、保留视图读取失败、响应层关闭快照与真实 `writable:false`）、6 项原生侧栏/浏览器、1 项共享旧配置导入、透明度与光学滑杆预览，以及 26 项冷启动 Host 服务检查。18 个 JavaScript 文件与最终归档一致，两个功能配置和安装主目录中的全部 30 个文件均匹配。固定上游夹具下 243 个测试文件、3,633 项测试通过。可用 `pnpm run test:native:settings-readiness:isolated` 复测设置，用 `node tests/native-browser-isolated.mjs` 复测侧栏/浏览器，再用 `node tests/native-wallpaper.mjs --opacity-drag` 与 `--optics-drag` 复测壁纸滑杆，全部使用 `.artifacts` 下的隔离配置。

## 复测 v0.0.34 的设置变更

以下是[设置改动](adaptation.zh.md)的验收标准。

**无需启动 Host。** 在仓库根目录运行定向测试。若设置 `PRISM_TEST_TMP`，请指定所有 Git 仓库之外的目录，用于存放测试文件和壁纸素材。

```sh
pnpm test tests/wallpaper-opacity-slider.client.spec.tsx tests/settings-concurrency.client.spec.tsx tests/wallpaper-theme-pause.client.spec.ts tests/appearance-search.client.spec.tsx
pnpm test tests/dock-config-import.client.spec.ts tests/runtime-settings-copy.client.spec.tsx
pnpm test tests/release-card-copy.client.spec.ts tests/release-card.client.spec.tsx
```

- **透明度与恢复提示。** 拖回初始值或在拖动中卸载控件时应撤销预览。若另一窗口的保存引发冲突，应保留草稿供核对。让鼠标悬停和键盘焦点同时停在六秒恢复提示上，分别尝试两种移出顺序。只有最后一项离开后才按剩余时间继续倒计时，至少保留 800 毫秒。恢复操作等待确认时或提示被替换后，原计时器都不应重新启动。
- **导入。** 对照仅含 `{"config":{"palette":"warm"}}` 的 JSON 和另含 `version: 1`、ISO 时间戳 `exportedAt` 的 Dock 导出文件。顶层混用 `config` 和 `settings`，或没有可用偏好时应拒绝导入。
- **九种语言。** 逐一核对启用按钮是否原样显示端点名称，撤销文案是否指明停用或删除。开启上下文保护时切换语言，自动压缩阈值应不变。关闭保护后应隐藏选择器。更新卡片应区分检查和安装进度，仅在需要时提示重启，处理建议应对应失败步骤。诊断信息中的网址应保持脱敏。

**复测已安装的候选包。** 准备 Playwright Chromium，在 `.artifacts/` 下使用已停机、可丢弃的 Harness 0.3.0-rc.2 测试主目录。在 `profiles/web` 中安装候选包，确保 `lib/*.js` 与本地构建逐字节一致。使用中文界面，启用 `ui-sidebar-browser` 和原生终端，关闭自动更新，仅使用 `http://127.0.0.1:5192` 上的模拟服务。准备至少两个标题以 `RC8 原生会话验收` 开头的已保存模拟会话。首个会话应有对话记录，输入框可编辑且草稿为空。不要提交提示词。将下例路径改为同一套 Harness 的安装路径和测试主目录。各脚本自行启停 Host，请串行运行（浏览器检查用 5193，壁纸检查用 5195）。每次在配置目录外另设输出目录。

**启动等待。** rc.2 的侧栏外框先出现，此时打开设置，首批会话加载时可能会替换刚打开的面板。设置搜索、字体、更新、侧栏 FLIP、Horizon 和涟漪 Worker 测试都调用 [`waitForNativeSettingsBoot`](../tests/fixtures/native-settings-click.mjs)。它先在 `[data-sidebar-root]` 下等待原生会话行 `[data-row-key^="session:"]` 或 Prism 会话行 `[data-prism-org-session]`，行内文字须包含 `RC8`、`Prism queue fixture` 或 `Prism · 原生对话与工作区`，再等待 `[data-composer-card]`。两步只要求节点挂载到 DOM，隐藏行也算。若等待超时，先核对预置会话。

```powershell
$prismInstall = 'C:/Program Files/DeepSeek Harness'
$env:PRISM_DESKTOP_EXECUTABLE = "$prismInstall/DeepSeek Harness.exe"
$env:PRISM_DESKTOP_CLI = "$prismInstall/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
$env:PRISM_BROWSER_TEST_HOME = '.artifacts/v34-synthetic'
$prismRun = ".artifacts/v34-$(Get-Date -Format yyyyMMdd-HHmmss)"
foreach ($prismFlag in '--settings-search','--typography') {
  $env:PRISM_BROWSER_OUTPUT = Join-Path $prismRun $prismFlag.Substring(2)
  node tests/native-browser-isolated.mjs $prismFlag
  if ($LASTEXITCODE -ne 0) { throw "Failed: $prismFlag" }
}
$env:PRISM_WALLPAPER_TEST_HOME = $env:PRISM_BROWSER_TEST_HOME
$env:PRISM_WALLPAPER_OUTPUT = Join-Path $prismRun 'opacity-drag'
node tests/native-wallpaper.mjs --opacity-drag
if ($LASTEXITCODE -ne 0) { throw 'Failed: opacity-drag' }
```

确认各输出目录的 `result.json` 中 `errors` 数组为空，再逐项核对测试记录。

- **`--settings-search`** 在 `settings-search.json` 中，`evidence.modifiedPair` 对应 `seasonalTouches` 的「开启 → 关闭」，`modifiedTheme` 对应「跟随系统 → 深色」。在 390 × 844 视口内应能完整看到对照和重置按钮。应有 `themeSearchWrites: 0`、`themeResetWrites: 1`、`settingsRestored: true`，且配色不变。将 `themeRestored` 与原生主题的初始偏好核对。
- **`--typography`** 在 `native-typography.json` 的 `checks` 中查看 Dock 导入记录。导入和还原后分别重载，配色应依次为 `host → warm → host`，导出的原生外观和其他 Prism 设置均应与导入前的快照一致。
- **`--opacity-drag`** 查看 `result.json` 的 `evidence.opacityDrag`。滑块从 `0.74` 起依次预览 `0.60 → 0.40 → 0.19`，可见 WebGL 层 `CANVAS` 的 CSS 计算透明度与各次滑块值相差均小于 `0.001`。拖动期间 `writesDuringDrag: 0`，已保存的透明度和修订号不变。松手、失焦再等待 350 毫秒后仅有 `releaseWrites: [0.19]`。还原测试初值是另一次编辑：`restoreWrites: [0.74]`，`restored: 0.74`。

[拖动脚本](../tests/native-wallpaper.mjs)核对图层样式和壁纸 `set-config` 请求，不测截图像素或手势中断。取消拖动、键盘输入和保存冲突由上方滑块及并发测试覆盖。若要检查浅色模式下恢复壁纸及拒绝过期修订，另设新输出目录，不带参数运行 `pnpm run test:native:wallpaper`，查看 `evidence.lightThemePause`。

### 核对原生设置中的 Prism 导航点击

沿用上面的环境，分别运行 `node tests/native-browser-isolated.mjs --update-check` 和 `node tests/native-browser-isolated.mjs --sidebar-followup`。每次为 `PRISM_BROWSER_OUTPUT` 指定新目录，等前一项退出再运行下一项。

- 在 `update-check.json` 中查看 `evidence.settingsClick`。`evidence.trustedClick` 单独记录手动点击「检查更新」的结果。查看 `evidence.catalogs` 时，区分实际读取的 `github` 和模拟空目录 `controlled-empty-catalog`。
- `--sidebar-followup` 依次运行侧栏 FLIP 和浏览器冒烟测试。在 `port-followup.json` 的 `attempts` 中找到通过的 `sidebar-flip` 记录，打开对应目录下的 `sidebar-flip.json`，逐项核对 `evidence.settingsClicks`。

[`clickNativePrismSettings`](../tests/fixtures/native-settings-click.mjs) 在设置面板重新布局时用 `elementFromPoint` 查找能命中「Prism 主题」或「Prism Theme」按钮的位置，找到后调用一次 `page.mouse.click`。

逐条检查 `pointerdown` 和 `click`。两者必须命中同一个按钮，且对话框内只有这一个同名可见按钮。两者的 `buttonId` 应一致，`expected` 和 `trusted` 均应为 `true`，`button` 均应为 `0`。`pointerdown.pointerType` 应为 `mouse`。将两个事件的坐标与采样点 `point` 两两比较，横纵坐标的偏差均不得超过 1 个 CSS 像素。

## 复测 v0.0.34 的会话底光

**运行 `--horizon` 前关闭 Prism 壁纸。** 使用带有 `.ag-cs-conv-aura-host` 的普通原生会话，输入卡不能处于浮层布局。[安装态脚本](../tests/native-horizon.mjs)先导出原始设置，再开启「输入框棱镜卡片化」`composerRestyle`，从首次采样到 WebGL 恢复检查都保持开启。无需手动修改开关。卡内透光和连续性阈值仅适用于开启时的半透明输入卡。关闭开关后应恢复原生背景。

沿用上方已停机的测试主目录和仅限本地的模拟服务。在 `.artifacts/` 下为 `PRISM_BROWSER_OUTPUT` 指定新的输出目录，与测试配置分开。等其他检查退出后，在仓库根目录运行以下命令。

```powershell
$env:PRISM_BROWSER_OUTPUT = Join-Path $prismRun 'horizon'
node tests/native-browser-isolated.mjs --horizon
if ($LASTEXITCODE -ne 0) { throw 'Failed: horizon' }
```

外层脚本核对已安装的 `lib/*.js` 与本地构建是否逐字节一致，在 5193 端口启动隔离 Host，结束时停止 Host 并还原配置补丁。会话底光测试拦截提示词提交，还原原始 Prism 设置并重新导出核对。检查 `horizon.json` 和 `result.json`，确认 `errors` 为空、`evidence.blockedPrompts` 为 `0`、`evidence.settingsRestored` 为 `true`。

- **局部像素。** `evidence.pixels.<label>` 依次记录输入卡左侧外部、右侧外部、视口底边上方 8 像素处和卡内高度 62% 处的差值。后两处均对准输入卡水平中心。对比底光可见与隐藏的截图，每个 32×6 像素区域先将 RGB 各通道均值四舍五入，再取各通道差值绝对值中的最大值。前三处均须 ≥5，半透明卡内须 ≥2。
- **卡内连续性。** 对照同一组截图，查看 `evidence.composerField.<label>` 的 5 行 17 列采样。每格取 11×9 像素内 RGB 通道差值绝对值的平均数，保留两位小数。每列五格的中位数（`columnMedians`）≥0.65 即计为有效。要求 `activeColumns` ≥14，连续无效列数的最大值 `longestGap` ≤2。

**实测结果。** 12 项检查共记录 13 组截图对照。卡内差值为 9–21，每组均有 17 列有效，`longestGap` 为 0。`browser-hidden` 复测注入当前会话的 rc.2 全屏浏览器面板结构，显示标签页时将底光画布移到宿主外。控制器清除了移走的画布，仅用 CSS 隐藏标签页后恢复了 1 张已绘制的画布（`evidence.fullscreen`）。此项未操作真实浏览器标签页。

在默认输入卡、画布重新挂回、多行输入、长内容滚动到顶部、中部和底部、遮挡恢复、`subtle` 动效及加宽视口后，逐项核对这两组数据。长内容高度和可见性响应由脚本模拟，视口依次为 2048×1114、1680×970 和 2560×1392。切回 `standard` 动效后，检查 `evidence.rim` 中描边画布顶部六行的采样。指针移到左右两侧时，所在一侧均须至少有 16 个彩色像素，且不少于另一侧的两倍。

常规对照隐藏整个底光宿主，WebGL 恢复对照只隐藏实时画布。对 `webgl-baseline`、`webgl-recovered-1` 和 `webgl-recovered-2` 核对相同的像素和连续性阈值。脚本在 `performance` 模式下禁用 `OffscreenCanvas` 和画布转移，用 `WEBGL_lose_context` 两次强制丢失上下文。`evidence.webglRecovery.losses` 记录了两次可信事件，均在新画布上完成 WebGL2 直接绘制。局部采样无法证明整卡亮度均匀、整帧像素一致，也未验证真实 GPU 故障或系统窗口遮挡。

**单独复测关闭开关。** 运行 `pnpm test tests/horizon-mask.chromium.spec.ts`。这项[离线 Chromium 测试](../tests/horizon-mask.chromium.spec.ts)找不到可执行文件时会跳过。它让编辑器保持焦点，先记录原生样式，再将 `data-ag-cs-composer` 从 `on` 切到 `off`。开启时应移除背景图并应用 8px 背景模糊，关闭时背景色、背景图和背景滤镜应恢复原值，焦点仍在编辑器。测试还分别检查输入卡浮层、启用壁纸和缺少底光宿主时不应用透光样式。

## v0.0.33 在 Harness 0.3.0-rc.2 上的验收标准

[v0.0.33 安装结果](upstream-evidence/native-v0.0.33.json)列出受控输入和验证范围。打开应用页面前，在独立空白页生成并解码两段 VP8 视频。连续测试右键命令时，用键盘清空上一条草稿，并等待两个原生草稿标记清除。

验收 [v0.0.33 的改动](releases/v0.0.33.md)时，沿用下节的隔离环境配置，安装候选包，另设 `v33` 测试目录和输出目录。三项浏览器检查分别运行 `node tests/native-browser-isolated.mjs`，每次附加下文中的一个参数。创意工坊检查单独设置 `PRISM_WALLPAPER_TEST_HOME` 和 `PRISM_WALLPAPER_OUTPUT`，运行 `pnpm run test:native:wallpaper`，使用端口 **5195**。

### 对话底光恢复与设备像素比（DPR）

- **`--horizon`** 只移除正在显示的画布，保持当前会话和窗口尺寸。原画布应自动挂回原父节点，且只有一张。查看 `horizon.json` 中 `evidence.pixels` 的 `reattached`、`scroll-0`、`scroll-50` 和 `scroll-100`。与临时隐藏光晕的对照图相比，左侧、右侧和底边的每个 32×6 像素采样区都应至少有一个 RGB 通道的均值变化 ≥5。
- 在禁用 OffscreenCanvas 的独立页面使用性能模式，两次分别调用 `WEBGL_lose_context`，检查 `evidence.webglRecovery`。每轮都应收到浏览器生成的上下文丢失事件，更换画布并完成 WebGL2 绘制，且上面三处显隐像素对照均通过。这项测试验证浏览器恢复，不模拟物理显卡故障。
- **切换会话时恢复底光** 在同尺寸切换、新旧视图之间短暂无内容、窗口被模拟遮挡三种情况下，[模拟直接渲染时 WebGL 上下文丢失](../tests/conv-aura-worker-upgrade.client.spec.ts)。恢复可见后应只有一张已绘制的画布，保留原动画阶段的起始时间，延迟重试不应重复创建画布。[离线 Chromium 测试](../tests/horizon-mask.chromium.spec.ts)中的独立滚动视图应保留输入区原生背景。退出后，底边最后一行像素应恢复光效，滚到底再返回时正文渐隐应回到原位置。
- **仅改变像素密度** [Worker 测试](../tests/ripple-worker-bridge.client.spec.ts)固定 CSS 尺寸，模拟设备 DPR 从 1 升至 2。`quality` 的有效 DPR 从 1 升至 2，`balanced` 从 0.75 升至 1.25，两者均须调整画布尺寸并重绘保留帧。`performance` 保持 0.5，不应发送额外消息。[WebGL 直接渲染测试](../tests/beta10-horizon.client.spec.ts)在 DPR 1.5 下检查仅对会话生效的像素上限。CSS 尺寸为 1920×540 时，会话画布应为 1279×360，首页为 2880×810。缩至 640×160 CSS 像素后，两者均应为 960×240。

### 水晶滑块、设置搜索与创意工坊

- **`--effort-settings`** 在正常尺寸下、模拟上下文恢复后及拖动预览到端点时，读取当前 WebGL2 程序的 `u_reduce`，计算颜色分界与滑钮中心的距离，误差须 ≤1 CSS 像素。[2D 测试](../tests/effort-crystal-interaction.client.spec.ts)覆盖各档位及尺寸变化。边缘高光应跟随指针，距滑钮中心超过 56 CSS 像素时，即使指针仍在轨道内也应消退。悬停和拖动预览不改变选中档位，松手只提交一次。
- **`--settings-search`** 关闭 `sidebarRestyle` 后分别搜索 `sidebarCompact` 和 `sidebarNavFold`，关闭 `composerRestyle` 后搜索 `placeholderStyle`。每项结果都应提示需先开启哪个上级设置。按回车应聚焦并高亮上级当前选中的“关闭”按钮，父子项的值均保持不变。高亮消失后 `evidence.disabledParentWrites` 仍须为零。[客户端测试](../tests/settings-scan-lifecycle.client.spec.tsx)检查手动开启上级后焦点回到指定子项，若用户已回到搜索框，则保留搜索框焦点。
- **创意工坊** 扫描作品 `31001` 后，在选择前临时移走测试文件 `motion.webm`。应加载 `preview.png`，`activeRecentId` 随媒体改变，`steamArtworkId` 保持不变，`steamSceneId` 为空。只有原视频卡片显示 ✓ 和 `aria-pressed="true"`。恢复视频后不重新扫描，再次选择原卡片。[安装版测试](../tests/native-wallpaper.mjs)检查原媒体 ID 和视频播放是否恢复，再将 `videoRestored` 记入 `evidence.workshopCoverFallback`，保存在 `result.json` 中。[切换目录测试](../tests/wallpaper-workshop-identity.client.spec.tsx)还要求保留路径草稿，新授权目录中的同号作品须等用户明确选择后才显示选中。

## 在 Harness 0.3.0-rc.2 上复测 v0.0.32

在 `.artifacts/` 下准备已停止、可丢弃且包含 `profiles/web` 的测试目录。通过原生插件管理器安装 v0.0.32，已安装的 `lib/*.js` 须与本地构建逐字节一致。使用中文界面，启用 `ui-sidebar-browser`，关闭自动更新，模型供应商只允许 `http://127.0.0.1:5192`。预置两条标题含 `RC8` 的会话（第一条有可选正文、草稿为空）和两个 DeepSeek 模型，当前模型须支持 Low、High 和 Max。只用合成数据，不提交提示词。

安装 Playwright Chromium 后，在仓库根目录打开 PowerShell，按实际情况调整安装目录和测试目录。可执行文件与 ASAR 内的 CLI 须来自同一套 rc.2。每次调用在 **5193** 自行启停 Host，串行运行，每个进程只传一个参数，输出到与测试目录互不嵌套的新目录。

```powershell
$prismInstall = 'C:/Program Files/DeepSeek Harness'
$env:PRISM_DESKTOP_EXECUTABLE = "$prismInstall/DeepSeek Harness.exe"
$env:PRISM_DESKTOP_CLI = "$prismInstall/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
$env:PRISM_BROWSER_TEST_HOME = '.artifacts/v32-synthetic'
$prismRun = ".artifacts/v32-rc2-$(Get-Date -Format yyyyMMdd-HHmmss)"
foreach ($prismFlag in '--motion-foundation','--horizon','--settings-search','--home-studio-followup','--effort-settings') {
  $env:PRISM_BROWSER_OUTPUT = Join-Path $prismRun $prismFlag.Substring(2)
  node tests/native-browser-isolated.mjs $prismFlag
  if ($LASTEXITCODE -ne 0) { throw "Failed: $prismFlag" }
}
```

逐项检查 `<名称>.json` 和 `result.json`（含已安装文件的哈希）。不要将测试配置、日志或截图提交到 Git。

- **`--motion-foundation`** 检查原生按钮行为、选区展开与 Chromium IME 合成期间的光标可见性、多行草稿、减少动态效果及右键菜单命令。应有 `promptRequests: 0`。
- **`--horizon`** 在 2048×1114、1680×970 和 2560×1392 下对比光晕显示与隐藏的画面。左、右、底边各取 32×6 像素，每块至少一个 RGB 通道的均值变化须 ≥5。标准动效下，输入框描边顶部六行中，指针所在侧须有 ≥16 个彩色像素，且至少为另一侧的 2 倍。长正文高度由脚本模拟。
- **`--settings-search`** 修改 `seasonalTouches`、筛选已修改项并重置该字段，检查控件没有被重新扫描。验证回车聚焦、切换标签后清除高亮及 390px 布局。
- **`--home-studio-followup`** 检查键盘展开、额度能力、390px 布局，以及同一浏览器上下文内重载前后的 localStorage 和 IndexedDB（1–600 条记录）。查看 `evidence.scopes`，`scoped` 表示仍有未验证项。原生导航可能创建空会话。重载结果不能证明重启后仍可恢复。
- **`--effort-settings`** 检查拖动预览、松手只提交一次，以及切换模型后恢复 Low。在 DPR 1 下将水晶画布宽度缩小 40 CSS px 再还原：透明度通道 α ≥128 的像素须超过一半，且至少有 8 种 RGB 颜色。支持 WebGL 时模拟上下文丢失与恢复事件。

底部光效与推理强度测试使用受控的窗口可见性响应（遮挡比例 79% → 80% → 20%）。检查切换会话和调整窗口后仍复用同一光晕画布，同一颗星依次运行、暂停、恢复。这些采样无法验证真实窗口遮挡、GPU 故障或整帧像素一致性。

## 在 Harness 0.3.0-rc.2 上复测 v0.0.31

使用同一套已安装的 rc.2 可执行文件和 ASAR 内的 CLI。按实际安装目录和预先准备的测试目录调整下方 PowerShell 示例。显式将 `PRISM_DESKTOP_CLI` 指向 `resources/app.asar` 内的入口，保留宿主原有 CLI。

```powershell
$prismInstall = 'C:/Program Files/DeepSeek Harness'
$env:PRISM_DESKTOP_EXECUTABLE = "$prismInstall/DeepSeek Harness.exe"
$env:PRISM_DESKTOP_CLI = "$prismInstall/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
$env:PRISM_BROWSER_TEST_HOME = '.artifacts/v31-synthetic'
$env:PRISM_MASCOT_TEST_HOME = $env:PRISM_BROWSER_TEST_HOME
$prismRun = ".artifacts/v31-rc2-$(Get-Date -Format yyyyMMdd-HHmmss)"
```

- 只使用 `.artifacts/` 下已停止、可丢弃的合成 profile。两个 `TEST_HOME` 变量都指向包含 `profiles/web` 的目录。禁止使用日常 profile、真实凭据或私人会话。通过原生插件管理器安装完整的 v0.0.31，已安装的 `lib/*.js` 须与当前构建逐字节一致。
- 使用中文界面，启用 `ui-sidebar-browser`，关闭自动更新，模型供应商只允许 `http://127.0.0.1:5192`。预置至少两条标题以 `RC8 原生会话验收` 开头的会话，并准备一条长回复，可沿用 `Prism local content acceptance.` 会话。复测时不提交提示词。
- 在仓库根目录串行运行。浏览器脚本在 **5193**、伙伴脚本在 **5195** 自行启停 Host，每次等上一个进程退出后再继续。每次运行都在 `.artifacts/` 下使用新的输出目录，与 profile 互不嵌套。不要将 profile、日志、带认证信息的地址或截图提交到 Git。

### 对话底部光效：6 项安装检查通过

[实测记录](upstream-evidence/native-v0.0.31.json)比较光效正常和临时隐藏的画面，在 2048×1114、1680×970、2560×1392 下检查输入框两侧与屏幕底边。长正文高度与遮挡比例是受控输入。

```powershell
$env:PRISM_BROWSER_OUTPUT = "$prismRun/horizon"
node tests/native-browser-isolated.mjs --horizon
```

1. 在浅色会话中检查输入框两侧和屏幕底边最后一行像素。光晕应延伸至底边，不应出现灰白横条。调整窗口大小、切换已有会话后再检查一次。
2. 将长文滚动到底再向上滚动。应只有经过输入框背后的正文淡出，滚到底时最后一行应完整可读。
3. 聚焦输入区，将草稿扩展到多行再清空。淡出边界应随输入框高度变化，光标、控件和伙伴应保持可见，输入区应能正常编辑。

### Worker、更新与伙伴复测

```powershell
$env:PRISM_BROWSER_OUTPUT = "$prismRun/ripple-workers"
node tests/native-browser-isolated.mjs --ripple-workers
$env:PRISM_BROWSER_OUTPUT = "$prismRun/update-check"
node tests/native-browser-isolated.mjs --update-check
$env:PRISM_MASCOT_OUTPUT = "$prismRun/mascot"
pnpm run test:native:mascot
```

- **`--ripple-workers`** 检查 Worker 首帧交付前旧画布是否可见，切换已有会话时是否复用已绘制的画布。受控遮挡率从 79% → 80% → 20% 时，应依次继续绘制、暂停、恢复。另查 Worker 故障回退和禁用后的资源清理。
- **`--update-check`** 核对 `update-check.json` 中的 `hostVersion` 为 `0.3.0-rc.2`，手动检查时 `listBundles` 返回安装版本 `0.0.31`，安装包写入记录 `writes` 为空。检查延迟的 HTTP 503 是否无法覆盖新渠道结果，以及原渠道是否恢复。分别记录受控空目录 `controlled-empty-catalog` 和真实 `github` 查询。
- **伙伴（mascot）** 在伙伴测试的 `result.json` 中检查切换已有会话时是否保留同一舞台、角色和画布。新建会话时应依次播放 `dive-out` 和 `pop-in`，结束后移除临时覆盖层。

## 历史复测记录

**v0.0.30 复测。** 设置 PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1 后运行 `pnpm test tests/beta10-conversation-optics.spec.ts tests/conv-aura-worker-upgrade.client.spec.ts tests/stream-runtime-review.client.spec.ts`，执行固定上游代码对照 1,416 组光学参数。按下方说明使用隔离配置，依次运行 `node tests/native-browser-isolated.mjs --ripple-workers` 和 `node tests/native-browser-isolated.mjs --typography`，分别使用独立输出目录。观察首帧消息交付前旧画布是否可见、切换聊天后是否停绘、故障后是否只补绘一次，以及三档暗色、暖色和还原后的颜色。[范围及受控输入](upstream-evidence/native-v0.0.30.json)。

**v0.0.29 复测。** 启用固定上游夹具后运行 `pnpm test tests/beta10-horizon.client.spec.ts tests/home-ripple-foreground.client.spec.ts tests/upstream-beta10-optics.client.spec.ts tests/ripple-aura.client.spec.ts`。核对 12 个二维参考帧、静止画面的配色更新，以及选区越过输入框边界的行为。用相同归档在隔离配置中串行运行 `tests/native-browser-isolated.mjs --ripple-workers` 和 `tests/native-wallpaper.mjs`。检查首页关闭后的会话、受控的 79% → 80% → 20% 遮挡、同一绘制线程换色、关闭与恢复、宿主保存底部光晕设置。[实测范围](upstream-evidence/native-v0.0.29.json)。

**v0.0.28 复测。** 使用固定的 beta.10 仓库，设置 PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1，运行 `pnpm test tests/appearance-search.client.spec.tsx tests/font-editing.client.spec.tsx tests/native-appearance.client.spec.tsx`。先对照 34 个适用搜索项，再检查输入法合成、写入失败、重试及旧回执。

在隔离配置中安装同一归档，串行运行 tests/native-typography.mjs、tests/native-custom-css.mjs 和 tests/native-wallpaper.mjs。编辑中导入冲突的原生字体，在同一终端核对冲突处理、Ctrl+S 及随后失焦的写入次数。保留 CSS 草稿，搜索原生内容字号再返回，核对编辑器节点和磁盘文件。开关壁纸时检查三条提示与控件的可编辑状态。检查范围为搜索过滤和标签切换，完整退出设置页后的草稿恢复仍需另验。[安装记录](upstream-evidence/native-v0.0.28.json)。

**v0.0.27 复测步骤。** 将固定的 beta.10 上游仓库放在 `.artifacts/upstream-prism-audit`，核对[外观、工作区和伙伴页的源码审查](adaptation.zh.md)与分段清单，再运行定向测试：

```sh
node scripts/audit-upstream-segments.mjs --check
pnpm test tests/upstream-segment-audit.spec.ts tests/appearance-groups.spec.ts tests/telemetry-settings.client.spec.tsx
pnpm test tests/mascot-settings.client.spec.tsx tests/mascot-lite-stage.client.spec.tsx tests/mascot-roster-copy.spec.ts
```

[安装结果](upstream-evidence/native-v0.0.27.json)：实测预览三档深色光晕的透明度为 9%、20%、27%。复测时还需比较恢复前后的气泡渐变，检查插入 CSS 模板、取消及确认重载均未写文件。

**安装态复测。** 在 `.artifacts/` 下已停止运行的临时配置中安装同一构建。伙伴套件使用 `PRISM_MASCOT_TEST_HOME`（5195），浏览器套件使用 `PRISM_BROWSER_TEST_HOME`（5193）。中文浏览器测试配置需启用 `ui-sidebar-browser`，服务商仅指向 `127.0.0.1:5192`。依次执行，伙伴结果写入 `PRISM_MASCOT_OUTPUT`，每轮浏览器检查另设 `PRISM_BROWSER_OUTPUT`，输出目录与配置目录分开。

1. 运行 `pnpm run test:native:mascot`。用方向键切换阵容，停用后撤销，再选单只鲸鱼。依次搜索 `bond xp`、`star pixel`、`mascot full`，点击结果应只移动焦点，保留鲸鱼。对最后一项按空格应用预设，在 390px 宽度检查五张卡片。脚本会阻断 `client.mascot-stage.js`，在轻量面板关闭龙后重试。完整画布与阵容标签都应保留这次修改。
2. 运行 `node tests/native-browser-isolated.mjs --typography`，再换用 `--custom-css`。确认视觉点缀的两项设置一次写入，在对应组合折叠时搜索 `userBubbleStyle` 和 `terminalFont`，检查同一终端恢复原字体。切换已保存样式表的应用状态时，未保存的草稿应保留。Harness 字体与 Prism 设置分别写入，写入失败和并发编辑由受控测试覆盖。
3. 运行 `node tests/native-browser-isolated.mjs --telemetry-preferences`。以 `five,week,context` 为初值，分别在「模块」和 Pulse 齿轮菜单中对上下文指标按空格。应显示提示，保留焦点与勾选，不发出指标写入请求。导出值应仍包含原来的隐藏配额项。

本次回执单独保存。历史图鉴和 CSS 验收仅对应当时的构建。页签源码审查不覆盖完整渲染器、全部搜索目标、桌面缩放或主题包能力。

**图鉴入口验证。** 在隔离的伙伴套件中，先从舞台用空格打开图鉴，再重载并核对工作区进度。按 Enter 直达图鉴后，检查焦点、新旧入口的同一份存档和窄屏布局。

**酒馆验证。** 在隔离配置运行 `test:native:mascot`。可见性测试使用受控的 79%、80%、20% 遮挡样本，统计同一画布的 WebGL2 最终输出或 2D 绘制。重叠暂停、阵容回退和减弱动画下的图集补画由 `tests/tavern-visibility.client.spec.ts` 检查。

**验证服务关联。** 在隔离 Host 中让两个本地服务使用不同路径，记录每次请求。通过原生设置页检查 390px 下的关联标签和不可用状态。停用最后一个服务，重新启用另一个：联想选择应为空，目录、测试和生成均不发送请求。显式选择后只请求该服务目录。受控测试另行检查模型联动、写入失败补偿、旧回执和撤销冲突。

**服务配置验收。** 隔离增强器 Host 测试核对模型筛选和两页同时编辑服务，验证旧版本写入被拒绝、显式重试后才切换。联想设置测试另用模拟服务配置和页面内剪贴板替身验证新密钥操作。

**切换渠道验收。** 在关闭自动更新的隔离配置中运行浏览器测试 `--update-check`，核对首次与手动检查。测试会延迟一次合成的 HTTP 503，切换后恢复原渠道，并拦截安装请求。

**目录诊断验收。** 已安装增强器测试还会在 390px 下检查四种模型目录响应。Host 核对所选模型，诊断面板不展示完整模型列表或服务的原始回复。

**翻译提示词验收。** 通过已安装增强器的测试核对 Ctrl+S 保存、390px 按钮、独立草稿和重载。第二个页面用合成思考区块验证同一配置版本下清缓存后重译。输入法组合输入与迟到回执由组件测试覆盖。

**双窗口验证。** 在空白隔离配置中通过「添加插件」安装后，运行 `--verify --enhancer-host`。第二页共享浏览器上下文，核对自动刷新、冲突、取消、开关切换、AI 目录诊断、缓存替换和三种翻译风格。另用 `--suggester-settings` 验证 5、15、30、60 分钟联想缓存预设。

**提示词优化器。** 在新装的一次性配置中运行 `tests/native-installation.mjs --verify --enhancer-host`，验证设置页和真实 Host 往返。模拟服务独占 127.0.0.1:5192，不得使用含有日常服务凭据的配置。另用 `tests/native-browser-isolated.mjs --runtime-adaptation` 验证真实输入框的草稿交互，该组使用受控回复。

使用 .artifacts 下的一次性 PRISM_BROWSER_TEST_HOME、5192 本地模拟服务和演示工作区运行 `node tests/native-browser-isolated.mjs --partitions`。脚本会创建一条空白 Pure 会话、移动归属并恢复导出的设置。建议每次验收使用新测试配置。rc.1 使用带作用域的 getAll，旧版使用 definitions。[验证记录](upstream-evidence/native-post-v0023-partitions.json)。

使用 `.artifacts` 下的可丢弃 `PRISM_BROWSER_TEST_HOME` 配置运行 `node tests/native-browser-isolated.mjs --custom-css`。编辑器会写入临时测试样式，并验证保存前读取延迟返回时的行为。请勿使用日常配置。

**v0.0.23 验证。** 在隔离的 web 配置中使用 `resources/app.asar` 内的 rc.1 桌面 Host CLI。先核对归档 30 个文件和 18 份脚本摘要。冷启动回执前两项计入安装检查，后四项计入联想 Host 检查。[验收记录](upstream-evidence/native-v0.0.23.json)。

**档位与变速。** 隔离验收需两个原生 DeepSeek 模型和四档梯度。检查未选中模型的档位文字和真实选择请求数。仅对连续可见的粒子要求动画身份保持不变。[安装记录](upstream-evidence/native-post-v0022-catalog.json)。

**推理档位。** 固定上游测试核对 58 个别名。用中文无头浏览器和隔离配置运行 `tests/native-browser-isolated.mjs --effort-settings`。正向与反向切换验证原生四档，额外的临时模型入口用于验证本地化名称。[验收记录](upstream-evidence/native-post-v0022-coexist.json)。

**联想设置验收。** 在隔离浏览器配置中运行 `tests/native-browser-isolated.mjs --suggester-settings`，验证延迟返回、缓存计数和复制草稿。仅在全新、可丢弃的配置中通过原生“添加插件”安装后运行 `tests/native-installation.mjs --verify --suggester-host`。后者会写入合成配置，独占本机 5192 端口，验证实际插件服务落盘、模型查询、连接测试和缓存清理。[验收记录](upstream-evidence/native-post-v0022-suggester.json)。

**原生标签栏重建。** 切换时 DockKit 可能重建整条标签栏。请在相同会话和面板中按标签 ID 和实例 ID 重新查找上一个标签。[安装检查](upstream-evidence/native-post-v0022-glide.json)记录两个真实终端的双向滑动、指示条位置、图标动画和资源清理。

**悬停与快捷键。** 原生设置表单保存 sidePanelHoverExpand，默认关闭。原生边界脚本检查跨间隙停留 360 毫秒、搜索焦点、重载持久化、快捷键标记和 390px 键盘菜单。[安装记录](upstream-evidence/native-post-v0022-hover.json)。请用 parseAudit 还原第 5 版清单的分段 SHA-256 和状态索引，也可读取第 2 至 4 版记录。

**起始页切换。** `nativeSidebarGuide` 默认关闭。开启时只撤销 Prism 起始页的注册，由原生侧栏提供工具卡和菜单。[安装检查](upstream-evidence/native-post-v0022-guide.json)验证菜单可打开、切换前后终端 ID 相同及 Prism 入口恢复，不执行菜单中的插件管理命令。

**标签标记与 Shell 选择。** 串行运行原生边界检查和带 `--sidebar-followup` 的隔离浏览器检查。核对选择器由内置终端提供，Esc 后焦点返回，隐藏入口仍保留两个终端 ID。将全部 18 个 JS 摘要与[候选包记录](upstream-evidence/native-post-v0022-sidebar.json)对照。上游图标、调色板与子代理状态单独验证，不启动真实子代理。

**v0.0.22 发布后的验证。** 使用下文的隔离浏览器脚本，依次传入 `--runtime-adaptation`、`--telemetry-preferences`、`--effort-settings`、`--typography`、`--sidebar-followup`，各组使用独立输出目录。壁纸套件在另一份隔离配置上使用 `--shared-size`，验证从悬浮工具栏返回原生图库。合并记录前核对全部 18 个 JS 文件的摘要。[安装记录](upstream-evidence/native-post-v0022-bridge.json)。

**v0.0.22 · 2026-12-13**　Harness 0.3.0-rc.1 下，推理滑轨、选中模型与输入框旁的档位颜色随 Off → Low → High → Max 及反向选择同步。原生插件查询和 GitHub 更新目录均返回 HTTP 200。隔离配置未启用实验性诊断插件，右下角浮标以中英文控件标记验证。

隔离环境中将 `PRISM_DESKTOP_CLI` 指向当前安装的 `resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js`，沿用下文的测试配置，依次运行 `node tests/native-browser-isolated.mjs --effort-settings` 和 `node tests/native-browser-isolated.mjs --update-check`，使用不同输出目录。检查 `catalogs` 中手动查询来源为 `github`，且无安装写入。 [安装记录](upstream-evidence/native-v0.0.22.json) · [归档校验](upstream-evidence/release-v0.0.22.json)

将 `PRISM_BROWSER_TEST_HOME` 和 `PRISM_BROWSER_OUTPUT` 指向 `.artifacts` 下的隔离目录，运行 `node tests/native-browser-isolated.mjs --sidebar-followup`，在同一个隐藏 Host 上[复查侧栏和浏览器](upstream-evidence/native-sidebar-commands.json)。插件观察原生 AppFrame 的布局变化，快捷键与宽度由 Harness 管理。网页测试在输入框聚焦时使用 Ctrl+Alt+B。后续迁移及此验收组均排除模型周期表。

**v0.0.21 · 2026-12-13**　固定 beta.10 上游夹具下，199 个测试文件、2,666 项测试全部通过。相同的 18 个 JavaScript 文件通过 106 项安装态功能检查，另有 4 项添加插件和冷启动检查。安装的 30 个文件逐一匹配，配置保持原值。[安装记录](upstream-evidence/native-v0.0.21.json) · [归档校验](upstream-evidence/release-v0.0.21.json)

窗口失焦后宠物继续运行。受控 79% → 80% → 20% 遮挡测试中，14 个场景动画在新会话切换时暂停 1.3 秒，随后在原画布完成潜入和弹出。图鉴的抚摸、右键喂食、Alt 单击喂食均用真实指针动作验证。字体支持即时预览和 180 毫秒延迟保存。字体访问、单档 Auto 和遮挡比例使用受控输入。无头软件渲染环境中 3D 模式打开耗时 3.088 至 4.848 秒，仍有明显延迟。

固定上游的 `src/runtime` 目录 26 个文件均已逐段审查。[全仓 750 个路径](upstream-segment-audit.md)中 72 个完成逐行审查、13 个部分审查、665 个待审，含工具、测试和文档。完整适配仍在推进，`completeParity:false`。

用 `.artifacts` 内独立的 `PRISM_BROWSER_TEST_HOME` 和 `PRISM_BROWSER_OUTPUT` 运行 `node tests/native-browser-isolated.mjs --compat-followup`，同一隐藏 Host 会依次检查设置、思考强度和侧栏。受控字体和 Auto 用例不触发系统授权或模型提交。

**上一轮 elapsed-animation 构建 · 候选 0.0.20。** [精确构建回执](upstream-evidence/native-post-v0.0.20-elapsed-animation.json)记录构建 `post-v0020-elapsed-animation-r3-18js`：固定 beta.10 夹具下通过 **194 个文件／2,576 项测试**，类型检查、构建和包校验通过。相同 18 个 JavaScript 文件通过 **84 项具名安装态检查**：主页 6、Worker 8、侧栏／浏览器 6、宠物图鉴 8、周期表 8、壁纸 48；Add Plugin 与冷启动另通过 **4 项安装检查**（各 2 项），回执合计 **84 + 4**。回执保留哈希和夹具边界。主页验证真实 localStorage／IndexedDB 写入与 ready 后重载一致；尚未触发 loading 缓存首屏。Worker 验证实际 Chromium messageerror 监听、回退画布绘制、释放和受控 79%／80%／20% 暂停恢复。

上述结果仅属于上一轮 elapsed-animation 构建。之后的产品变化，包括 Auto 单档状态语义及任何 `host-style-index` 生产入口调整，均需在新构建上独立验收，不计入既有 **84 + 4**。`host-style-index` 调查仅保留源码审读边界：当前 Harness 使用 hashed CSS Modules，没有 `compiled_tailwind.css`，该上游入口不能证明有效的生产适配。

该构建的周期表加入 `elapsedAnimationTime:true`：短动效按未暂停的实际时间结束，弹簧最多十个 50ms 子步、每帧一次绘制，避免低帧率把过时动画拉长。保留完整 shader／美术和原生模型写入。9 项 renderer 与 10 项 picker 集成回归通过；回执中的周期表安装组通过 8 项功能检查，并完成模型、设置和导航恢复。无头软件渲染中，两次 3D 打开耗时为 **3.636 和 6.300 秒**，6 次 3D 选择从输入到 picker 的观测为 **4.35–6.92 秒**；合并开窗数据中的 0.34 秒最小值属于 standard 模式。功能验收保留明确延迟限制，不证明硬件性能或完整 renderer 等效性；旧 r2 超时／模型恢复失败仍作为诊断保留。上述结果不代表全部上游代码移植完成；**completeParity:false**。

**候选 0.0.20 的源码状态。** beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456` 上的完整连续行段审读覆盖：[Home Studio](upstream-evidence/home-studio-runtime-review.json) 的展开 523 行与存储 161 行，共 **684 行／41 段**；[Codex](upstream-evidence/mascot-codex-runtime-review.json) **688 行／22 段**；[Ripple Worker](upstream-evidence/ripple-worker-runtime-review.json) **333 行／19 段**。每份审查保留原始源码身份、片段哈希、native 映射与差异。源码覆盖不等于完整实现或安装态全量通过；上方具名安装结果仅属于上一轮 elapsed-animation 构建，其周期表保留软件渲染延迟边界。保留 **completeParity:false**。下方 v0.0.20 及更早段落仅保留各自历史构建的范围。

Home 工作覆盖保留的展开／取消编排、快速反向切换 ARIA、偏好同步、动效关闭结算、真实配额轨道及有能力时的刷新。有效缓存链路为 `src/client.tsx` → `NativeHomeUsageCache` → `HomeStudioStorage`，使用有界 localStorage／IndexedDB。浏览器读取和发起新保存要求原生设置 ready 且 `enabledStudio`（`enabled && homeLayout === 'studio'`）。disabled／classic 仍发布原生遥测并阻止迟到 hydration 发布；已经捕获的私有写入可以完成。Harness `sessions.list` 为权威：ready 记录替换缓存内容，loading 只接纳与当前原生身份／投影精确匹配的数据，列表已 ready 时无需强制缓存读取。此入口不使用独立 history collector，也不引入外来 session／scope bridge、cold 折叠或归档语义。上一轮安装回执验证了实际缓存写入与 ready 后重载一致；loading hydration／首屏仍未触发。

Codex 保留美术、CSS 和懒加载，修正焦点／Tab／Escape、外壳语言标签、宿主 modal 异常、独立实例／样式清理、舞台恢复及激活重试；宿主 modal 标签更新仍受接口限制。Worker 修正 probe／重试代际、ready 前命令与 cell 快照、首帧通知、初始化回退和销毁。native CPU 模拟、调度与遮挡所有权保留；聚焦 VM／jsdom 测试不证明真实 GPU 行为或这些改动的整合安装结果。

周期表 native adapter 仅对本插件启用 `deferInputRendering:true` 与 `elapsedAnimationTime:true`。输入绘制共享 rAF；短效按未暂停经过时间推进，弹簧每帧最多十个 50ms 稳定子步、只绘制一次。隐藏／显式暂停不累计时间；通用 renderer 默认仍保留 beta.10 时序。保留 shader、美术及原生模型写入所有权。[renderer 套件](../tests/periodic-render-scheduling.client.spec.ts)检查绘制契约；[picker 集成套件](../tests/periodic-picker-scheduling.client.spec.ts)运行真实 adapter／mount／open，只替换 renderer factory，检查选项透传、resize／state／intro 后开窗可达、连续更新保留开窗回调、暂停及清理。两者不测量 GL 或布局延迟，可在不构建、不启动 Host 的情况下复现：

```sh
pnpm test tests/periodic-render-scheduling.client.spec.ts tests/periodic-picker-scheduling.client.spec.ts
```

旧 r2 headless 超时／模型恢复失败仍保留为历史诊断；上一轮 elapsed-animation 构建通过 8 项 2D／3D 周期表功能检查并完成设置、模型和导航恢复。该构建两次无头软件渲染 3D 打开为 **3.636 和 6.300 秒**、6 次选择从输入到 picker 为 **4.35–6.92 秒**；这些功能时序观测**不构成可靠 A/B、硬件性能或完整 renderer 等效性证据，3D 仍有可见延迟**。

[v0.0.20 安装验证](upstream-evidence/native-v0.0.20.json) · [侧栏动效审查](upstream-evidence/sidebar-flip-followup.json)。固定上游夹具下通过 184 个文件的 2,407 项测试，类型检查、构建和包校验通过。相同 18 个 JavaScript 文件通过 **104 项安装态功能检查**。原生添加插件和冷启动另通过 4 项检查，30 个安装文件逐一匹配，配置保持不变。

v0.0.20 补充长代码折叠、用量、上下文水瓶、思考强度、模型周期表和建议提示的有界源码审查与回归。[当前集成记录](verification.md)区分本构建与已发布 v0.0.19 的证据。设置 `PRISM_BROWSER_TEST_HOME` 和 `PRISM_BROWSER_OUTPUT` 为 `.artifacts` 内两个独立路径后，运行 `node tests/native-browser-isolated.mjs --port-followup`，在同一个隐藏 Host 中串行验收；启动前逐一比对所有安装 JS，使用 headless Chromium、拦截用户模型提交，并恢复原 profile patch。各子回执区分受控信号与真实原生操作。源码证据不能代替安装验证；保留 **completeParity:false**。


v0.0.19 已通过 **173 文件／2,103 项测试**及类型、构建和包注册校验；相同 18 个 JavaScript 文件通过 **88 项安装态检查**：动效／输入／菜单 13、增强器／焦点／运行时 9、原生侧栏／浏览器 6、本地真实流式 4、宠物 8、壁纸 48。[安装回执](upstream-evidence/native-v0.0.19.json)记录精确哈希与夹具范围。保留原生资源所有权、浅灰侧栏、白色聊天区和基于覆盖率的动态策略。

六份新审查覆盖八个固定上游文件的连续哈希行段：[动效](upstream-evidence/motion-engine-runtime-review.json)、[焦点／主题](upstream-evidence/focus-theme-runtime-review.json)、[光标](upstream-evidence/caret-runtime-review.json)、[流式](upstream-evidence/stream-runtime-review.json)、[图标／模型](upstream-evidence/animated-icons-runtime-review.json)、[右键菜单](upstream-evidence/context-menu-runtime-review.json)。完整审查与完整移植分别计量，每段保留原生映射及差异；精确侧栏 FLIP、部分光标缓存／桥接和流式／图标策略仍为部分适配。保持 **completeParity:false**。

[English](development.md) · 简体中文

v0.0.18 的[同行源码核查](peer-source-review.md)记录独立代码检查与报告修正。
报告提供线索，实现前须核实实际源码与原生契约。

已发布的 **v0.0.17** 通过 **157 个测试文件／1656 项测试**和 **92 项安装态功能检查**，
其中壁纸 48 项已完成；添加插件与冷启动另通过四项检查。
[最终安装回执](upstream-evidence/native-v0.0.17.json)记录相同构建的 18 个 JavaScript
哈希和各套件范围。后续源码改动须独立验证，不能沿用发布版结果。

**v0.0.18 产品已冻结**，完整检查通过 **166 个测试文件／1,905 项测试**，包含已完成的阅读与季节输入修正；typecheck 和 build 均通过，随后独立 `verify` 通过。**同一组 18 个 JavaScript 文件通过 109 项安装态功能检查：设置 11、控件 8、节能策略 3、原生侧栏／浏览器 6、性能 10、宠物 8、壁纸 49、阅读 14。原生添加插件和冷启动另通过四项，30 个安装文件与归档逐一一致，profile 配置保持不变。**[本构建安装回执](upstream-evidence/native-v0.0.18.json)与[归档回执](upstream-evidence/release-v0.0.18.json)记录确切字节和夹具边界。上方发布版回执保留各自的构建和范围。

保留的生命周期行为、已完成源码改进及聚焦证据包括：

- [图库生命周期](upstream-evidence/thumbnail-lifecycle-review.json)：四槽覆盖请求与 decode，沿用八秒截止时间；离屏和卸载释放来源、监听器及计时器，迟到 decode 与旧注册不能完成新尝试。真实有界缩略图生成、缓存上限和浏览器／GPU 内存立即回收仍需单独核实。
- [雪景生命周期](upstream-evidence/seasonal-next-review.json)：输入栏不可用时解除挂载，退役主动画／碎雪帧及尺寸／可见性订阅；输入栏可见后复用同一绘制器和画布，旧挂载回调不能调整尺寸或唤醒。既有日期、绘制档位与可见性策略继续有效。
- [季节输入与 IME](upstream-evidence/seasonal-next-review.json)：真实编辑包括等长替换、插入／删除／历史操作和 IME 提交，也涵盖清空文本的空提交。无变化的普通通知和已接纳提交后 40ms 内无变化的最终输入不再重复触发碎雪；新的真实编辑仍立即有效。编辑器输入／组合流继续由 Harness 管理。
- [设置缓存与清理](upstream-evidence/settings-scan-review.json)：从 All 页签实际挂载树缓存标签、聚焦目标和分组行键。普通设置编辑、查询和筛选复用元数据，仅相关结构／身份／标签或语言变化时刷新。页签／语言切换和卸载释放本区域 observer、行标记和高亮计时器；原生 slot 与带版本配置写入不变。
- [主题语言别名](upstream-evidence/i18n-core-review.json)：`resolvePrismLocale` 支持下划线、编码／修饰后缀、语言名称、澳门／繁体、`jp`、`kr` 及粤语别名。既有调用方直接使用该 resolver；字典、显式／auto 优先级、英语回退和 Harness 界面本地化所有权保持原样。

以下命令仅复现聚焦客户端覆盖，不构建或启动原生 Host：

```sh
node scripts/test.mjs tests/wallpaper-thumbnail-pool.client.spec.ts tests/seasonal-next-parity.client.spec.ts tests/settings-scan-lifecycle.client.spec.tsx tests/i18n-upstream-parity.spec.ts
```

i18n oracle 使用固定的 beta.10 fixture，可设置 `PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1`
要求其存在。未提供可选 fixture 时，上游 oracle 明确跳过，原生别名断言仍运行。
这些测试验证生命周期和规范化行为，不等同于安装态解码、内存测量或硬件性能结果。

[同行补查](peer-source-followup-20261212.md)记录四个同行文件的五个审查主题、34 个带摘要
比较行段（同行 13 个、本项目 21 个）。已完成的[阅读补查](upstream-evidence/reading-runtime-review.json)
落实键盘所有权：Alt+ArrowUp/Down 跟随事件来源的活跃聊天正文；用鼠标主按钮点击正文（不按修饰键）
还可为 body／原生滚动区键盘事件建立上下文，不移动焦点或添加 `tabindex`。原生编辑器、
控件、对话框、资源面板及已消费／输入法事件保留所有权。无关焦点或失效的路由／上下文
会清除该上下文，隐藏／非活跃轮次不参与跳转。中键按住／巡航尊重嵌套阅读区，目标或对话失效时取消。
主题工作不扩展到 IPv6/TUN 兼容；源码审查与安装结果分别记录。

七份 runtime review 及剩余边界见[适配状态](adaptation.zh.md)。保留 `completeParity:false`；
上游精确的 sidebar chat／composer FLIP 在原生布局所有权下仍为 `partial`。

v0.0.18 安装验收可运行 `node tests/native-browser-isolated.mjs --next-version`，
设置 `PRISM_BROWSER_TEST_HOME` 与 `PRISM_BROWSER_OUTPUT` 为 `.artifacts` 内的隔离配置和输出。
同一后台 Host 依次验证服务端 HTML 隔离、原生液体瓶 uniforms、侧栏/浏览器和配置损坏拒写。
损坏用例最后执行，只修改自有合成配置，退出前恢复原字节；Host 随后关闭。
翻译缓存 runner 增加延迟新版本回执，验证旧译文持续可读、复用同一容器及原生正文/图标节点。
壁纸 runner 增加真实性能设置下 WebM 暂停/恢复，以及模拟 NotAllowedError 后仅可信键盘输入重试。
沿用下文端口串行要求，全程 headless，不打开日常应用窗口。

## 环境要求

使用 Node.js 24+ 与 pnpm 11.7.0。v0.0.31 复测目标为已安装的 Harness `0.3.0-rc.2`。早期集成验收使用 `0.2.2-rc.5`。无需克隆 Harness 源码或替换其 CLI。

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run pack:plugin
```

`check` 检查核心配置、schema、发行、布局和 Chat 策略类型，运行插件测试，构建两个入口及十六个延迟模块，并检查包注册与文档链接。浏览器适配器由 esbuild 编译，再通过下方的宿主安装验收验证。生成的 `lib/` 和 `.tgz` 文件不进入 Git。

## 源码目录

| 路径 | 用途 |
| --- | --- |
| `src/` | 原生 Host/Client 入口、配置桥接与布局适配。 |
| `src/theme/` | 插件视觉模块、本地服务和保留的已授权主题资源。 |
| `assets/`、`locale/` | 透明小鲸标识与原生插件介绍。 |
| `tests/` | 插件单元测试与宿主安装后的浏览器验收。 |
| `scripts/` | 构建、隔离测试启动器与包校验。 |
| `docs/` | 安装、开发、验证和截图。 |

文件系统测试使用 `PRISM_TEST_TMP`，该目录必须位于 Git 仓库和操作系统保护目录之外。默认使用仓库旁的 `.dsh-prism-test-temp`，CI 则使用独立的 runner 临时目录。单元测试使用确定性本地服务，不发出真实模型请求。

## 验证安装包

将生成的 tarball 安装到隔离的 Harness `web` profile，再启动该现有应用。原生验收需要中文界面和预先准备的演示对话，覆盖控件、统计、光效、宠物叠放及六次会话切换，同时检查插件标识与顶部升级面板。

```sh
pnpm exec playwright install chromium
```

把 `PRISM_PROBE_URL` 设为该测试环境带认证信息的回环地址，可通过 `PRISM_PROBE_OUTPUT` 指定截图目录，然后运行 `pnpm run test:native`。普通原生验收只接受隔离的 5189/5193 端口，单独的 DS Bot 脚本只接受 5194；也不要把日常桌面 profile 放到这些端口上用于测试。

`pnpm run test:native:host-perf` 在专用 **5195** 端口自行启动并停止隔离的原生 Web
宿主。把 `PRISM_PERF_TEST_HOME` 设为 `.artifacts/` 中已安装当前构建的中文合成
profile。脚本先核对全部已安装 JavaScript 文件与当前构建一致，再验证动态节点/类名、真实 CSS
暂停恢复、性能模式失焦豁免、原生编辑器输入、关闭清理及配额缺失控件。
失焦信号是模拟事件，不代表原生操作系统焦点或帧率测量；脚本阻止模型提交，输出不包含
认证地址。退出时恢复所改设置。使用已停止且仅配置 5192 回环供应商的合成 profile。

`pnpm run test:native:studio` 同样独占 **5195** 宿主端口。把 `PRISM_STUDIO_TEST_HOME`
设为 `.artifacts/` 中的合成 profile，测试模型供应商指向 `http://127.0.0.1:5192`。
脚本自带本地模型服务，不能同时运行另一个 Messages 测试服务。它核对安装字节，验证真实
分块请求、桌面/390px 展开、模式指令保存、7 次真实本地系统提示词请求、完整宿主重启、
Code 隔离，以及独立加载的增强/焦点/上下文生命周期。合成会话及其指令快照保留在该
测试 profile，不请求外部供应商。它与 host-perf 必须顺序运行。

`pnpm run test:native:chat-tools` 使用同样的合成 profile 要求，与 Studio 和
host-perf 顺序独占 **5195/5192**。脚本在输出目录生成仅供测试的补丁，挂载原生
工具测试模块，验证实际声明、全局/直接注册工具的拒绝、额外/MCP 名称工具实际执行、
规则上下文加入、修改/重启后的策略冻结、当前会话定时约束、零工具、Code 及桌面/390px
编辑器布局。**5196** 上的三个真实本地 Streamable HTTP MCP 服务验证发现、指令、
工具与资源请求；完整切换执行器重启后使用原生 Node PTC 验证嵌套调用及零工具。
另测标准委派/定制排除、显式技能注入、原生文件读取/项目内写入、越界拒绝和提权拒绝。
脚本仅临时把合成 profile 的工作区指向本次输出目录，退出时恢复工作区配置文件。
Code PTC 用原生菜单明确选择只读权限：本机继承的工作区 ACL 拒绝宿主可写进程授权，
Windows PTC 运行时报告沙箱执行约束为部分生效；脚本不改 OS ACL 或放宽沙箱。
PTC 完成等待覆盖原生 120 秒执行期限及 Windows 进程收尾，逐次核对模型续传中
对应调用的错误状态。运行前核对已由管理器安装的主客户端与 Host 入口字节一致。
控件及边界见 [Chat 策略](chat-policies.zh.md)。

`pnpm run test:native:beta10` 同样独占 **5195**，使用
`PRISM_BETA10_TEST_HOME` 指定上述已填充的合成 profile。先比对全部已安装 JavaScript
分块，再用已保存的 `Prism local content acceptance.` 1,800 行回复验证中键按住/巡航、
死区、取消、实际路由切换、编辑器/链接保护及关闭后重启用。透明 Canvas/WebGL 观察器
记录均衡空闲、性能空闲、关闭动效和受控失焦/聚焦时的真实光晕绘制调用；这不代表硬件
帧率或操作系统焦点保证。脚本不启动模型服务，阻止提交提示词，退出时还原设置和合成草稿。

`pnpm run test:native:boundaries` 也独占 **5195**，通过
`PRISM_BOUNDARIES_TEST_HOME` 指定合成 profile。它用独立 `fs.stat` 读取当前 JSONL
代次的大小，与认证存储响应逐项比对，不读取日志或 header；同时验证关闭态零请求、
认证、仅 GET、缓存/手动刷新，以及超过 30 秒缓存期后无后台轮询。延迟真实响应并注入
一次 HTTP 503，检查旧统计和原时间保留，再通过真实原生重试恢复。真实原生终端标签
覆盖入口隐藏/恢复、标签及资源 occurrence 不变、键盘导航、直接输入且不执行命令、
重载持久化和 390px 布局；只关闭
本脚本新建的标签。`--preflight-only` 可仅检查字节和独立文件清单，不启动宿主。
两套脚本都必须与 Studio/chat-tools/host-perf 顺序运行，不使用日常 profile。

`pnpm run test:native:translation-cache` 独占 **5195**，使用
`PRISM_TRANSLATION_TEST_HOME` 指定上述合成 profile；已保存的 RC8 会话须包含真实
思考过程与折叠区。全部已安装 JS 逐字节核对，只有翻译/get-config 响应是浏览器确定
样本，原生折叠、路由重挂载、MutationObserver、微任务和首个动画帧均实际执行。
脚本检查暖缓存复用、原始 markdown/图标节点归属及关闭/重开，阻止提交提示词，退出
还原设置并停止自建宿主。这不衡量实际翻译质量、OS 绘制时间或供应商端到端延迟。
与其他 5195 脚本顺序运行，通过 `PRISM_TRANSLATION_OUTPUT` 指定证据目录。

季节效果验收将浏览器日期固定在官方原始假期内，动画时钟和宿主时钟保持正常。
同时检查窗口失焦后宠物画布仍有像素，并只在隔离环境拦截模型目录响应，
验证浏览第二供应商时显示强度且不提交选择。
[雪效来源](seasonal-source.md)记录原始算法、提取位置和校验值。运行 `node tests/dom-observation.browser.mjs` 可验证 Chromium 真实的内容跳过和页内定位唤醒事件。壁纸安装测试的 `--shared-size` 还会核对真实滚轮活动期间与停止后的雪景绘制间隔。

`pnpm run test:native:performance` 在实际 Windows 桌面中采样首页静止/指针、
对话静止/切换、输入和本地流式发送六个场景。把 `PRISM_DESKTOP_TEST_HOME`
设为 `.artifacts/` 中已准备好的合成 profile，并在 5192 启动
`tests/fixtures/native-messages.mjs`。脚本强制验证本地模型服务，记录 JS/布局耗时、
帧间隔、长任务和 CPU profile，并检查停止按钮不会形成属性变更循环。
对照时必须使用相同设置、像素密度和窗口尺寸。只为这个隔离测试窗口关闭后台限速，
避免自动化期间焦点变化污染前台采样；结果不代表所有硬件或后台窗口的帧率保证。
诊断文件均不进入 Git，详见[性能验收](performance.md)。

`pnpm run test:native:browser` 检查右侧起始页、本地真实网页、两种链接打开方式、
标题栏颜色及 390px 布局。它只接受隔离的 5189/5193 端口。需要在测试 profile 中
启用宿主自带的 `ui-sidebar-browser`；Web 默认关闭它，Desktop 提供原生浏览器。
测试自行启动本地网页，不发送真实模型请求。

`pnpm run test:native:settings` 检查原生设置表单、全部分段选项、真实侧栏行高和提示变化、
首页布局、原生鲸鱼绘制像素、翻译、九种语言与原生字体预设。
`pnpm run test:native:controls` 补充全部宠物/场景选择、预设、季节效果卸载、自定义字体与 JSON 下载/导入。
`pnpm run test:native:telemetry` 验证真实指标选择、独立/合并速率卡、保存字段、内容顺序与 390px 布局。
`pnpm run test:native:typography` 修改原生界面/终端字体和字号，打开真实 xterm，检查面板/正文独立字号，
并在上游字体配置导入和 JSON 往返后还原原生外观。
controls 和 scroll 脚本需要下方长代码样本生成的合成会话，标题为 `Prism local content acceptance.`。

`pnpm run test:native:adaptation` 检查原版周期键盘与原生目录、实际键盘选择、渠道保存、项目分区与独立 Chat 权限。
`pnpm run test:native:dsbot` 需要另一个安装 DS Bot 0.4.7 的合成 profile，创建测试 Bot 后检查新建/草稿/清空/窄窗口输入尺寸、原生语音控件与可见宠物。
`pnpm run test:browser:context` 将真实统计组件与明确的合成样本一起构建，检查上游 WebGL 液体、鲸鱼/喷水运动、深色、关闭动效后精确稳定的像素、零用量/未知容量/临界用量及卸载。
`pnpm run test:browser:telemetry-rate` 使用明确的合成 assistant 计时，检查持续速率、短突发抑制与首字延迟/token 总量保留。聚焦单测将原生事件映射与固定 beta.10 分类器对照，覆盖压缩流时间戳、工具独占窗口、已开始重试和 provider/model MAD。安装队列验收会通过同一分类器处理真实本地合成回复；只有该套件向 localhost:5192 发送提示。
`pnpm run test:native:telemetry:isolated` 在隔离的 Harness Web Host（5193）启动前逐个比对安装 JS 与构建产物，并在停止的合成浏览器 profile 中检查原生偏好、已完成事件窗口样本、关闭/重开订阅、实时投影与窄屏布局；阻止模型提交。

任务用量适配器读取 Harness 已结算的 `tokenUsage` 与 `subagentCatalog` 投影，映射 Pulse 的递归任务汇总行为。聚焦测试区分普通分叉、确认的零用量与缺失/外部目录项，覆盖嵌套统计、重复 Session 行、安全整数和溢出，并检查九种语言的部分覆盖提示。运行：
`pnpm exec vitest run tests/native-task-usage.client.spec.ts tests/telemetry-cards.client.spec.tsx tests/usage-history.client.spec.ts tests/i18n.client.spec.ts`。
Session 创建和结算仍由 Harness 管理；这些测试不伪造原生子代理树，也不声称迁移上游轨迹数据库。

`pnpm run test:native:services` 在仓库外生成真实本地 PNG/WebM，检查壁纸层位置、媒体参数、
刷新/重新开启、跨窗口配置与 Lexical 接受预测；仅预测输出使用替身响应。
`pnpm run test:native:scroll` 检查真实平滑/即时回到底部、滚轮中断、宿主跟随状态和 Studio 焦点返回。
这些会修改设置的脚本在**同一个 profile 中顺序执行**；独立 profile 可并行。
修改范围限定在合成测试 profile。

`pnpm run test:native:wallpaper` 独占 **5195**，由 `PRISM_WALLPAPER_TEST_HOME`
指定 `.artifacts/` 中已停止的合成 profile，全部已安装 JS 必须与当前构建一致。
它检查真实程序背景与本地 PNG 选择、认证字节范围、缩略图队列、收藏、延迟移除响应
后继续编辑再撤销，以及保留九语言词典的悬浮光学栏、实际光学参数/透视/开关、
跨窗口同步、重载和 390px 布局；同时验证实际静态 Mica 纹理、原始 WebGL 模糊的
完整纹理释放、主页铭牌、欣赏模式和共享环境光/视频取样。真实生成的 WebM 验证原生 360ms 圆形主题切换、
同一视频元素暂停/恢复，以及减少动态效果时跳过动画。脚本阻止模型提交，停止自建
Host 后还原壁纸文件，媒体保存在仓库外；必须与所有其他 5195 脚本顺序执行。
对于 `scene.png`，Host 会查找同目录中的 `scene.fg.png` 和 `scene.depth.png`。每份通过校验的同名素材上限为 8 MiB。验收覆盖前景图优先、16 位深度图回退、自动前景提取、鉴权范围读取、悬浮栏开关和切换会话后释放。前景图层只覆盖原生铭牌与输入栏不重叠的区域。日光百叶验收覆盖原版素材上传、实际 WebGL 像素、程序壁纸回退和换素材时释放画布。选择本地静态图后，展开悬浮栏的暗房微控，点击 **原图对照**。可拖动分隔线，也可用方向键或 Home/End 在 10% 到 90% 范围内调整，按 Esc 退出。安装态测试取样对照会话窗格内外的实际像素。用真实指针操作检查舞台视差。在原生编辑器外按住 **Alt+Shift+P** 透视原图，松开按键退出。验收覆盖编辑器保护，以及透视和减少动态效果时的视差清理。验收同时核对生成的 beta.10 样式在原生舞台/媒体 DOM 中生效，以及 390px 铭牌兼容布局；这些证据只确认对应图库/悬浮栏/主题过渡行为，完整上游 24 文件光学管线和
Wallpaper Engine 传输的限制仍见[通道审计](upstream-channels.md)。

壁纸安装验收用两张作品核对策展重置。只读遥测随当前作品的自定义配方标志和实际 APCA 对比度更新。延迟真实视频响应验证首帧等待及 350ms 渐显，原生曝光滑条支持 95% 并保留至重载后。重置应用当前作品的推荐值并删除其自定义配方，重新选择另一张作品会恢复其保存的舞台和色板。单独恢复曝光或模糊保留其他取景，整套重置删除当前作品的配方和取景记忆。验收还核对按作品恢复填充适配和遮罩浓度，并保留会话底色。追加 `--shared-size` 可验收壁纸与雪景共用 ResizeObserver、关闭壁纸后雪景仍绘制，以及原生雪脊采样生成真实雾/尘画布并在 390px 下自动释放。**切换浅色时暂停壁纸**默认关闭。开启后，显式选择浅色会在原生主题偏好保存后暂停壁纸。六秒内的恢复操作要求壁纸仍是本次暂停保存的修订。

壁纸动态分静态、环境动效和随会话响应三档，旧配置默认沿用随会话响应。静态关闭指针位移和视频环境光，安装测试确认切档保留同一 WebM 播放器。共享观察测试也检查编辑器描边的尺寸订阅，以及切换聊天后解除旧首页的可见性观察。

壁纸图库的 **Steam** 筛选项支持连接本地创意工坊目录。Windows 可从 Steam 注册表和 VDF
库记录查找目录，用户连接后再扫描。可播放的视频和场景静态封面会显示在图库，选用的媒体加入
本地最近使用。断开目录会清除图库访问及缩略图入口。安装测试使用生成的 WebM 和 PNG
核对范围读取、收藏、播放、390px 布局和断开连接。

Windows x64 可通过本地采集桥播放包含有效封面和场景入口的 Workshop 作品。
准备固定 beta.10 夹具和 .NET 8 SDK 后，运行
`node scripts/build-wallpaper-scene-bridge.mjs wallpaper-scene-bridge`。
`PRISM_WGC_DOTNET` 可指向独立 SDK 的可执行文件。启动 Harness 前设置
`PRISM_WALLPAPER_ENGINE` 为可信 Wallpaper Engine 可执行文件的绝对路径，
`PRISM_WALLPAPER_SCENE_BRIDGE` 为生成的采集桥路径，
`PRISM_WALLPAPER_SCENE_BRIDGE_SHA256` 为构建收据中的摘要。更新变量后重启
Harness，再从已授权的创意工坊图库选择场景。冷启动时重新校验保存的场景并更新播放凭证。未配置采集桥或播放失败时显示静态封面。
采集桥独立于插件归档构建和安装。选中场景后，可在图库中查看并编辑作品定义的
开关、滑块、选项、颜色和文本。应用到具名预览时按场景保存参数。
实时场景之间切换时复用采集桥和 Worker 画布。设置 `PRISM_WALLPAPER_FFMPEG` 为
FFmpeg 可执行文件的绝对路径后，图库可将 15 秒、60 fps 的 H.264 视频录制到当前
Harness 配置目录，并设为本地壁纸。录制中切换作品会取消录制并清理未完成文件。
缓存复用前会验证完整 MP4，并核对实际场景参数、时长及授权作品目录内的文件元数据。
录制期间发生变更的作品不能用该次结果覆盖当前壁纸。
「场景参数」中的「使用已有录制」可直接应用匹配当前参数的缓存视频，也支持未配置
采集工具的环境。Host 还可通过 24 位录制哈希选定当前配置内的缓存视频。
Windows 下，实时采集桥不可用或录制失败时，可通过已配置的 FFmpeg 录制专用
Wallpaper Engine 预览。Host 会应用作品参数，并将临时预览静音。
图库会保留录制视频与已授权 Workshop 作品的关联。重启后继续播放视频，
可从「场景参数」选择「切回实时场景」。实时场景启动失败时继续播放原视频。
两种模式共用作品的光学配方和取景设置。
Harness 在当前配置内登记每个实时预览。下次启动实时场景时，若登记进程已退出，
且记录中的引擎与当前配置一致，Host 会回收该预览。关闭命令成功后移除对应记录。

运行 `tests/` 下的场景录制、采集桥和登记专项测试可验证生命周期。
登记测试包含实际退出的 Node 进程，Wallpaper Engine 关闭命令由夹具接管。
交互式验收会打开和关闭可见的
Wallpaper Engine 预览窗口。使用 `.artifacts` 下的隔离配置、Wallpaper Engine 副本与采集桥，
设置 `PRISM_ALLOW_VISIBLE_SCENE_TEST=1` 后运行
`node tests/native-wallpaper-live-scene.mjs <新的结果目录名>`。隔离副本需包含自带
Deep Space 场景。测试占用 5195，验证真实 Worker 绘制、输入栏 Mica、减少动态效果、
进程清理和冷启动恢复。与其他 5195 测试串行运行。

媒体验收注入一次及连续的视频响应失败，检查重试、临时程序背景与作品配置保留。
图片流失败时通过 Host 的有界 Blob 读取恢复，Host 会核对当前选中的作品。
一段先黑后亮的 WebM 验证导演逻辑会在同一解码器上重新取色。

运行 `node scripts/audit-upstream-inventory.mjs > .artifacts/upstream-beta10-file-inventory.json` 可查看固定上游 Git 树的全部路径、通道引用、对应原生代码和证据。清单包括源码、素材、测试、文档和工具。

用同一隔离浏览器配置运行 `node tests/native-browser-isolated.mjs --ripple-workers`，可验证 OffscreenCanvas 渲染。脚本记录首页光效、字符场和会话光晕的首帧，检查禁止创建 Blob Worker 时的回退，以及禁用插件后的 Worker 和 URL 清理。

`pnpm run test:native:sidebar-scroll` 只在浏览器 DOM 中临时添加合成会话行，
滚动原生项目树，并断言应用导航、项目标题和外层侧栏保持固定；不修改 profile 中的数据。

`pnpm run test:native:attachments` 通过 Chromium 可信输入拖入真实文本/PNG 文件，
覆盖新建/已有会话、对话区/输入栏，检查原生上传响应、每次只上传一次、预览与移除。
文件保存在仓库之外，不发送模型请求。该浏览器验收不等同资源管理器到 Electron 的 OLE 拖拽。

[适配状态](adaptation.zh.md)记录上游对照，并区分保存选项、观察运行效果和未移植功能。

`pnpm run test:native:resilience` 在禁用客户端模块、系统与应用明暗相反时检查首屏，
并验证关闭输入框卡片化后的雪效/卡片/宠物层级、长模型名称、强度菜单宽度和三次完整主题启停。
`pnpm run test:browser:caret` 独立检查真实 Chromium 在 100/125/150/200% DPI 下的引用芯片与空格光标定位。

`pnpm run test:native:content` 向保留的本地模型端口 5192 上的
`tests/fixtures/native-messages.mjs` 发起一次真实原生流式请求。
将 `PRISM_CONTENT_HOME` 指向本仓库 `.artifacts/` 中的测试 home；脚本先核实使用本地服务，
再检查宽表格的 20 列、24 行与分栏后的键盘/横向可达性、未被翻译改写的 1,800 行代码和原生菜单点击层级。

`pnpm run test:native:soak` 在另一个含合成对话的 profile 中循环检查会话、统计菜单、
模型菜单与主题生命周期，默认持续一分钟。可通过 `PRISM_SOAK_DURATION_MS` 设置更长的真实运行时间，
并用 `PRISM_SOAK_INTERVAL_MS`（100–30000ms）控制间隔。输出目录保留实时状态、DOM/监听器数量和
垃圾回收后的堆采样。测试 profile 需要启用会话光效和 quad-minis 宠物组合。
长时间运行还会在模拟可见窗口失焦 50 秒后检查宠物画布。该受控浏览器测试不能证明原生系统窗口焦点行为，
也不能作为不同设备上的性能保证。

`pnpm run test:native:browser:isolated` 独占 **5193**。用
`PRISM_BROWSER_TEST_HOME` 指定 `.artifacts/` 内停止运行的中文合成 profile，
要求预置 RC8 会话、启用原生浏览器且只配置本地 5192 供应商。它核对全部安装 JavaScript，
阻止模型提交，启停原生 Host，验证本地网页、内外链去向和 390px，并恢复 profile patch。
`PRISM_BROWSER_OUTPUT` 指定证据目录。

壁纸原生验收分别验证“自适应色调”和“品牌共振”的保存状态，通过真实 CSS 级联检查
  五组上游品牌变量，并覆盖设置页恢复默认、浮动 HUD 和重载；关闭品牌共振后，自适应
  光谱仍保持开启。专注/均衡/通透三档取自 beta.10 `OPTICAL_PRESETS` 运行时表，和
  `recipe-store.mjs` 的作品预设分开；透明度、模糊、遮罩一次写入并通过重载验证，手动滑条
  会清除选中态。阅读遮罩仍由分区光学求解器计算。`mascotResonance` 保存在配置中并按
  上游切换 rim 属性，但固定 beta.10 没有读取该属性并产生实际绘制的消费者。

壁纸 runner 使用带 BOM 的 beta.10 V2 配置启动真实 Host，检查一次性浅槽迁入
dark，再从原生图库选中启动时未选中的本地作品，恢复旧配方及取景。配置投影仅映射
已有身份，媒体读取和校验继续经过受保护的原生缩略图及选择路径。配置单测还直接
对照固定上游 `sanitizeStoredConfig` 核对迁移来源槽位的内置壁纸默认值，并用
`applySlotPatchObject` 核对浅色槽光学预设。

同一隔离配置下执行 `node tests/native-wallpaper.mjs --inactive-slot` 可验证另一份
V2 夹具。Host 保留已选的深色作品，恢复只有旧收藏记录的浅色槽本地作品。验收从收藏
点选作品，检查实际图片解码、光学、取景和重载持久化。随后通过有版本校验的
Host 请求编辑 `slots.light`，核对目标作品配方恢复、同步重置、重载和图库恢复。编辑时
当前作品及 Harness 主题偏好照常保留。配置单测还覆盖旧版按槽清除与原生清除动作。

同一轮还通过已鉴权的 Host 接口验证作品局部补丁。读取 `get-config` 后，将其
revision 作为 `expectedRevision` 随 `mediaRecipes` 或 `mediaPresets` 提交。
对象条目合并受支持的配方或取景字段，null 删除条目。验收通过 beta.10 历史标识
更新未选中的内置作品，在原生图库点选以恢复设置，并检查删除后重选的结果。

使用同一停止运行的合成 profile 执行
`node tests/native-browser-isolated.mjs --effort-settings`，可检查滑块保留的九语言设置。
可信 Shift+F10 和静止 500ms 长按打开面板；验证选中按钮的节点与焦点、真实剪贴板诊断、
Escape 返回滑块且保留原生模型菜单、恢复默认后重载和 390px 边界。
只向本地测试来源授予剪贴板访问，阻止模型提交并恢复 Prism 设置。
九语言词典均有单测，安装验收使用中文词典。

`pnpm run test:native:mascot` 独占 **5195**，`PRISM_MASCOT_TEST_HOME` 位于
`.artifacts/`。原有八项安装检查覆盖聊天切换保留同一角色/画布、冬季像素、酒馆/图鉴
按需分块、可信键盘经验、阵容/Bond 保存、390px 和关闭清理。只固定浏览器日历日期，
动画与 Host 时钟保持真实；阻止模型提交并恢复设置/Bond。`PRISM_MASCOT_OUTPUT`
指定输出。runner 会等待原生新会话替换旧 composer，再检查真实绘制的两阶段跳跃、
同一演员/画布和临时视口 overlay 的清理；普通聊天路由是否复用编辑器也单独记录。
聚焦单测覆盖导航空档、过期视口几何、快速切换、目标卸载、隐藏/减少动态效果和销毁。

使用独立合成 profile 运行 `pnpm run test:native:mascot-queue:isolated`。
测试在 5192 暂停无工具的本地合成回复，通过 5193 的真实 Harness
队列验证起跳、落地、折叠和展开。390px 下检查减少动态效果和原生删除，
同时核对舞台与画布连续性，并确认已完成事件窗口样本进入短突发保护、未保留
文本或工具参数。随后通过原生菜单切换模型，检查工作鲸鱼的图鉴记录。只有该队列
夹具向 localhost:5192 发送提示；完成后恢复设置并释放端口。

## 发版

`pnpm run test:browser:pets` 按实际脚底像素检查四只主宠和三只迷你宠物，覆盖
100/125/150/200% 缩放、桌面与 390px 宽度，以及静止、趴下、睡眠、叠放、抛起和落地。
截图与坐标证据保存在 `.artifacts/companion-baseline`。

同步更新 `package.json`、`src/theme/shared/prism-release.ts` 和语言描述中的版本。运行 `pnpm run pack:plugin`，核对归档清单、版本及 Harness 兼容范围。

按 `package.json` 中的版本号命名公开安装包：`dsh-obsidian-prism-<version>.tgz`。核对下载地址并随包发布 `SHA256SUMS.txt`，保持已发布的版本标签和资产不变。

新增验收：`test:native:runtime` 验证原版增强/还原/冲突、焦点、上下文保护及不发送模型请求的可编辑重开摘要；`test:native:power` 验证模拟电池状态；`test:native:custom-css` 验证实际样式、热更新和冲突。`test:native:desktop-attachments` 在 Windows 独立桌面配置开启防抢焦点功能后运行真实资源管理器拖拽，覆盖八种组合及引用草稿的切换和整次重启恢复。不要与日常应用共用配置。

共享 DOM 适配器为输入结构和会话变化提供可延长的活动期限，兼容新旧尺寸观测数据且不强制测量布局。`node tests/dom-observation.browser.mjs` 验证真实可见性事件、原生调度取消和局部视口冷翻译。通过 `pnpm run test:native:browser:isolated --live-dna` 运行安装态合成解码验收；需要时以 `PRISM_LIVE_DNA_FFMPEG` 指定已有 FFmpeg。夹具在本地生成黑、绿、蓝 H.264 画面，验证真实 WebCodecs Worker 恢复及换景，并接着执行六项侧栏与浏览器检查。它不验证 Wallpaper Engine/WGC 采集。

## v0.0.16 可见性动效验收

动效不再按鼠标位置、失焦或闲置暂停。Windows Host 懒启动一个隐藏、只读的 Win32 几何助手，唯一主窗口的上层不透明窗口按裁剪后并集面积计算覆盖率；达到 80% 时暂停。多窗口归属不明确或平台不可用时不猜测，继续遵守真实 hidden/minimized 和减少动态偏好。特殊透明/异形窗口与 Chromium 合成器调度不能等同于精确像素遮挡率。

执行 `node tests/window-visibility.win32.mjs` 验证自有非激活离屏窗口的 79%/80%/恢复和焦点不变。`test:native:wallpaper` 验证安装态持续飘雪与同画布暂停/恢复；OS 样本在该套件中受控。`test:native:host-perf` 检查失焦继续、覆盖状态暂停 CSS 和活动输入豁免。所有 Host 必须后台、隔离且串行运行；仅队列套件允许 localhost:5192 的具名 fixture 请求。

v0.0.19 基础安装验收使用一台隐藏 Host 串行验证动效、原生运行时、浏览器和本地流式；设置 `PRISM_BROWSER_TEST_HOME`、`PRISM_BROWSER_OUTPUT` 后运行 `pnpm run test:native:browser:isolated --foundation-review`。仅两条带标记的用户提示允许提交到 localhost:5192，宿主内部请求另行计数；其余用户提示被拦截。`PRISM_FOUNDATION_STREAM_ONLY=1` 可只重跑流式组。所有 profile/output 必须位于 `.artifacts`，不启动日常应用。
