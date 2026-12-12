# DSH Obsidian Prism

[English](installation.md) | 中文

**柔和光效、像素伙伴，留出专注的空间。** Prism 将 Obsidian Prism 的视觉体验带进你现有的 DeepSeek Harness。

## 在你的项目中

| | 主题体验 |
| --- | --- |
| 光效与伙伴 | 新会话的字符波纹、对话底部持续存在的地平线，以及保留位置与叠放状态的像素伙伴。 |
| 清爽的布局 | 白色阅读区、接近白色的项目侧栏、紧凑操作，以及留有呼吸空间的输入框。 |
| 原生控制 | 当前供应商的模型、推理等级、项目访问模式，以及原有的文件、终端和浏览器工具。 |
| 清晰的统计 | 速度、缓存和上下文各有独立卡片，使用真实会话采样；缺少容量时明确说明。 |

## 安装 v0.0.19

v0.0.19 的[安装态回执](upstream-evidence/native-v0.0.19.json)记录相同 18 个 JavaScript 文件通过的 88 项功能检查。安装包、SHA-256 和原生添加插件／冷启动验证见[本版发布记录](releases/v0.0.19.md#integration-status)。

在 **插件 → 添加插件** 中选择已下载的 `.tgz` 或粘贴发布包地址，然后启用 **Prism 主题**。集成目标为 Harness `0.2.2-rc.5`。[下载 v0.0.19](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.19) · [SHA-256 校验文件](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.19/SHA256SUMS.txt)

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.19.tgz"
```

Web 版使用 `web` profile。激活方式和重启提示由 Harness 决定。

## v0.0.19 改进

在 [v0.0.18](releases/v0.0.18.md) 之后，当前改动继续校准委托微交互的目标、原生控件按压排除，以及动画写入前的几何读取。严格焦点区分补全、发送与停止的所有权；单一原生主题过渡所有者为停滞渐显设置清理时限，并完成取消结算。

光标补查覆盖原生选区回退、IME、引用／换行几何、滚动和过期回调。流式效果识别原生实时正文，高亮追加范围，并在关闭／分离时清理待处理效果。动画图标描述加入 `panel-right`，实际原生右面板按钮已接入右侧栏线，并保留原生操作。输入、会话、模型、权限、布局及 UI／终端资源继续由 Harness 管理。[完整 v0.0.19 源码与验证](releases/v0.0.19.md)。

<a id="missing-package-files"></a>

## `ENOENT` / 缺少入口或语言文件

`failed to import ... lib/index.js` 或 `scandir ... locale` 表示 Harness 正在读取的安装目录缺少这些文件。
例如报错指向 `Desktop\prism-install\package\package` 时，需要检查实际依赖来源；目录名本身不是损坏证据。
请安装包含入口、图标、延迟模块与语言文件的完整发行包，并使用同一发行版的
`SHA256SUMS.txt` 核对 SHA-256。[v0.0.19 安装回执](upstream-evidence/native-v0.0.19.json)
仅验证相同构建中具名通过的行为。

1. 保留当前 profile、会话、设置及其他插件，在 **插件 → 添加插件** 中直接粘贴下方 `.tgz` 地址。
2. 安装完成后启用 **Prism 主题**。如果启动失败或仍显示旧路径，**完全退出 Harness（包括托盘进程）再重新打开**；只刷新网页不能保证清除宿主模块缓存。
3. 安装 v0.0.19 后，确认插件页显示 **Prism 主题 / 0.0.19**，原来的缺文件诊断消失。不要继续从不完整的解压目录加载。

```text
https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.19/dsh-obsidian-prism-0.0.19.tgz
```

也可通过 Harness 自带的 CLI 修复同一桌面 profile 的依赖来源：

```powershell
dsh plugin --profile desktop add "https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.19/dsh-obsidian-prism-0.0.19.tgz"
```

随后完整重启。以上恢复流程在 v0.0.9 已覆盖全新安装、缺少文件的本地目录覆盖修复和冷重启，
当时的 24 个文件与对应公开包逐字节一致。第三方机器为何最初指向那个目录，仍需其 profile 依赖清单和安装日志确认。
反馈时提供 Harness 版本、安装步骤、报错全文及原生安装日志即可；不要提供 API Key 或整个凭证文件。

## 设置与升级

**设置 → Prism 主题** 提供配色、动效、字体和伙伴选项。升级卡位于此详情页顶部，也可在主题设置中打开。两个入口在进入时自动检查 GitHub 新版。发现新版后点击 **安装更新**，Harness 在当前 profile 原地安装，沿用已有设置。本地 `.tgz` 和 GitHub 发行包使用相同的升级路径。

升级卡验证公开记录中的包名、精确下载地址、SHA-256 摘要字段和文件大小，再交给原生插件管理器。自动审查由 Harness 的 **自动授权审查** 插件提供，启用后可在输入框访问模式中选择。

0.0.4 已显式声明原生 Remote 安装服务。已发布旧版的按钮无法事后修改；若旧版按钮
失败，请在 **插件 → 添加插件** 中粘贴新版发行包地址覆盖安装一次。安装沿用当前
profile 和配置，不必卸载。之后的更新可以直接使用主题升级卡。
如果 Harness 已安装目标版本，但无法热启用已加载的客户端，升级卡会显示“已安装，等待重启”，
不会把成功写入的升级误报为失败。

两个入口共享一分钟内的自动检查结果；点击 **检查更新** 会重新检查。正式版只提供
后续正式版，Beta 渠道还提供公开的 beta/rc 版本。自动安装默认关闭，可在 Prism
设置中开启：只在所有会话空闲且应用可见时安装，并在写入前再次核对这些条件，
不会自动重启 Harness。手动与自动安装共用同一流程，同一时刻只执行一次。升级卡会将原生安装
结果和磁盘上的实际清单与目标包名、版本核对。磁盘版本高于仍在运行的客户端版本时，
即使旧模块重载，也会恢复“等待重启”提示。保存正在进行的工作后再重启 Harness。

失败时显示检查、安装或启用阶段、处理建议，以及宿主提供的日志路径。迁移 DSH
数据目录后可能出现 `ERR_PNPM_UNEXPECTED_VIRTUAL_STORE`；需要先通过 Harness
修复该 profile 的依赖路径。反复下载主题不能修复宿主的路径不一致。网络、空间、
写入权限、构建脚本与宿主兼容性也会分别显示原因。

网页链接跟随 **通用设置 → 网页链接默认打开方式**。未启用内置浏览器时回退到系统
浏览器。右侧起始页只列出当前宿主实际注册的工具；输入框可以筛选工具或打开网址，
不提供宿主尚未暴露的全局文件搜索。
起始页不展示或记录最近访问的网站。

在 Prism 设置中开启可选周期模型键盘后，可从模型菜单进入或长按模型按钮打开。
它使用原生模型和思考强度目录，不提高权限。可选项目分区与独立 Chat 组织同样
使用原生会话。

## 兼容性

速度、缓存和上下文取自 Harness 的会话采样信息。缺少容量时只显示已知值，上下文瓶保持空瓶。DS Bot 0.4.7 保留自己的输入栏和语音控件，不额外添加 Prism 指标按钮。壁纸、思考翻译、建议和文件预览由本插件通过 Harness 原生 HTTP 接口提供本地服务。平台差异及已验证设置见[适配核对表](adaptation.zh.md)。

保留 `completeParity:false`。上游精确的 sidebar chat／composer FLIP 仍为部分完成，布局继续由原生宿主管理，[全量源码分段审计](upstream-segment-audit.md)尚未完成。保留浅灰侧栏、白色聊天区和伙伴美术。本地字体可用性取决于浏览器支持和权限；受控字体／电池夹具不代表真实 OS 字体权限或物理电池已经验收。光标、流式、主题、图标与菜单的安装态检查以 v0.0.19 回执中的具名行为和夹具为界；右键命令只准备草稿，不提交。物理输入法、OS 绘制与全部图标重渲染分支保留独立边界。

## 上游与许可

本项目是将 **RMvdesi 的 Obsidian Prism** 适配到 **DeepSeek Harness** 的独立维护版本，按 GPL-3.0-only 分发。原始美术与光效保留上游署名，Harness 保留其 MIT 声明。 [源码与致谢](https://github.com/daniei-chen/dsh-obsidian-prism) · [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)
