# 插件开发

[English](development.md) · 简体中文

## 环境要求

使用 Node.js 24+ 与 pnpm 11.7.0。实际集成验收针对已安装的 Harness `0.2.2-rc.5`，无需克隆 Harness 源码或替换其 CLI。

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

`check` 检查核心配置、schema、发行、布局和 Chat 策略类型，运行插件测试，构建两个入口及十四个延迟模块，并检查包注册与文档链接。浏览器适配器由 esbuild 编译，再通过下方的宿主安装验收验证。生成的 `lib/` 和 `.tgz` 文件不进入 Git。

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
profile。脚本先核对三个已安装入口及四个功能分块与当前构建一致，再验证动态节点/类名、真实 CSS
暂停恢复、性能模式失焦豁免、原生编辑器输入、关闭清理及配额缺失控件。
失焦信号是模拟事件，不代表原生操作系统焦点或帧率测量；脚本阻止模型提交，输出不包含
认证地址。不能与运行中的应用共用该测试 profile。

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
[雪效来源](seasonal-source.md)记录原始算法、提取位置和校验值。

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

`pnpm run test:native:services` 在仓库外生成真实本地 PNG/WebM，检查壁纸层位置、媒体参数、
刷新/重新开启、跨窗口配置与 Lexical 接受预测；仅预测输出使用替身响应。
`pnpm run test:native:scroll` 检查真实平滑/即时回到底部、滚轮中断、宿主跟随状态和 Studio 焦点返回。
这些会修改设置的脚本在**同一个 profile 中顺序执行**；独立 profile 可并行。
修改范围限定在合成测试 profile。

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

## 发版

`pnpm run test:browser:pets` 按实际脚底像素检查四只主宠和三只迷你宠物，覆盖
100/125/150/200% 缩放、桌面与 390px 宽度，以及静止、趴下、睡眠、叠放、抛起和落地。
截图与坐标证据保存在 `.artifacts/companion-baseline`。

保持 `package.json`、`src/theme/shared/prism-release.ts` 和语言描述中的版本一致。构建和验证通过后，生成 `dsh-obsidian-prism-<version>.tgz` 并在 GitHub Release 附上 SHA-256 校验文件。包名、资源文件名与下载地址格式共同构成持续升级渠道。已发布的发行版和标签保持不变，后续源码维护先进入 `main`，随下一版本发布。

新增验收：`test:native:runtime` 验证原版增强/还原/冲突、焦点、上下文保护及不发送模型请求的可编辑重开摘要；`test:native:power` 验证模拟电池状态；`test:native:custom-css` 验证实际样式、热更新和冲突。`test:native:desktop-attachments` 在 Windows 独立桌面配置开启防抢焦点功能后运行真实资源管理器拖拽，覆盖八种组合及引用草稿的切换和整次重启恢复。不要与日常应用共用配置。
