# Native host boundaries

**Harness 0.3.0-rc.1 tool directory / 工具目录。** The native scope now offers getAll(scope) and attaches the captured definition to the execution. The older API uses definitions(scope) and the resolved tool set. A failed current-scope read closes Chat tool admission until the registry recovers. A program-only registry can return only run_code; nested entries without verifiable identity are not inferred. The [installed test](upstream-evidence/native-post-v0023-partitions.json) covered ordinary catalog discovery and the effective read-only permission receipt. Program-only behavior is component-tested. 新版工具目录按当前作用域读取。目录失效时保留限制，恢复后再同步；只暴露程序入口的模式不推断内部工具。安装实测覆盖普通工具目录和只读权限回执。

The December 8, 2026 source audit compares Obsidian Prism **1.0.9-beta.10**,
commit `6a8919dd41ee5db907692d79cbf7094f18787456`, with the installed
DeepSeek Harness **0.2.2-rc.5**. The complete 81-key inventory and each status
are recorded in [upstream-coverage.json](upstream-coverage.json).

Reinspection found usable public interfaces for three previously unsupported
settings and for initial Chat file permissions. These mappings preserve native
ownership; their scope differs from the Antigravity implementation.

| Setting or feature | Implemented native mapping | Remaining scope |
| --- | --- | --- |
| `hiddenDockTabs` | Hide or restore individual native guide entries by exact `provider:entry-id` or `kind:entry-id` identity. Existing open tabs remain open. Unknown provider identities survive a round trip. | Upstream bare IDs cannot safely identify a native provider; importing those IDs produces a validation error. |
| `sidePanelVerticalTabs` | An optional vertical navigation popover reads the actual current-session tab registry and focuses its existing native tab IDs. | This is an additional header utility. It does not replace the native horizontal strip or reproduce Antigravity auxiliary conversation panes and full-screen rail behavior. |
| `storageGuard` | On-demand authenticated, read-only statistics use native `sessionPersistence.list/stat`. The visible settings card supports explicit refresh and a 30-second cache without automatic polling. Pending or failed refreshes retain the last successful sample and its original timestamp, with an explicit note. | Counts cover current materialized session files, including their actual compression. They exclude attachments and obsolete generations. Unknown sizes remain unknown. Native listing is unpaginated; plugin processing caps cannot bound all backend listing work. No automatic archive or deletion is performed. |
| Initial Chat sandbox | Pure starts read-only. Spark's sandbox switch defaults on and requests at most workspace-write, preserving an already read-only native default. Off inherits the native default. A public native command activates the Session, a sandbox setter applies the policy, and a native plugin record plus flush confirms durability before UI admission. | Later user permission changes remain authoritative, including after restart. Existing sessions without a permission snapshot are not retrofitted. This maps to native file permissions, rather than an independent operating-system enforcement switch. |

The sidebar reinspection distinguishes adopted tab metadata from provider-rendered
titles. `tabsIn()` exposes the adopted title, while `openTabs` projects resource
inventory and `mounted` exposes the on-screen session. Neither is a live layout
or dynamic-title subscription. Native terminal/browser titles render through
provider-owned title slots; repeatedly reading the inventory cannot recover those
titles. The navigator therefore uses the adopted title and resamples metadata when
opened or notified, without polling or rescanning on every React snapshot read.

The conversation header supplies the additive utility slot used by the navigator.
The native full-screen sidebar header supplies no equivalent append slot, and its
layer sits above `shell.overlay`. No private header, provider context or full-screen
navigation rail is replaced. Selecting a different tab no longer returns focus to
the navigator trigger; native resources retain control of their own autofocus.
Escape or an explicit navigator dismissal returns focus to its trigger. The public
`focus(tabId)` selects layout state and does not guarantee DOM input focus when
reselecting an already-visible resource.

The remaining **four** upstream keys require contracts or assets not supplied
by this adapter:

| Upstream keys | Source and native contracts reviewed | Decision |
| --- | --- | --- |
| `themeId`, `showDownloadableContent` | Upstream `src/dlc/dlc-manager.mjs`, `dlc-config.mjs`; native `ui-theme.register` and token overrides. | Native theme registration can accept converted tokens, but no converted DLC catalog, manifests or assets are supplied. Antigravity downloaded scripts are not executed or presented as working native themes. |
| `prismDockPinned` | Upstream `src/daemon/channel-services.mjs`, `channel-sync-engine.mjs`; native sidebar tab registry and docking controller. | Native `keepMounted` controls pane lifetime. It does not supply the upstream non-closable pinned iframe Dock behavior. |
| `autoArchiveOnExit` | Upstream `storage-guard-coordinator.mjs`, `storage-guard-actions.mjs`, `conversation-archive.mjs`; native workspace archive actions and persistence. | Native archiving updates the workspace registry and runs activity/lifecycle hooks. It neither frees the session JSONL file nor supplies a public awaitable exit transaction for this workflow. Unloading Prism does not archive or edit sessions. Normal native archiving remains available. |

Sidebar Studio also retains explicit limits. Native `tools.restrict` deliberately
exempts tools registered directly in an agent scope from declaration masks. The
execution guard compares a granted tool's definition identity with its inherited
definition, so replacing an allowed name cannot gain execution permission. The
own-scope declaration can still be model-visible. Native tool definitions expose
no general category/source/capability attribution that would identify arbitrary
third-party delegation aliases. Global plugin and hook lifecycle cannot be
unloaded for one Chat through the reviewed public registry interfaces.

The installed registry supplies no built-in image-generation provider. Native
MCP image-result projection does exist, including attachment persistence; an
explicitly granted provider tool can use that native path. These facts do not
establish a built-in image-generation service or justify a nonfunctional switch.
Native executor selection is privately owned; replacing the exclusive public
executor would take over native/PTC behavior rather than transparently wrap it.

Source inspection covered the shipped settings slots, sidebar registry and
navigation, command execution, sandbox policy/presets, session query/persistence,
workspace archive and tool/MCP/executor packages. No installed application file
was modified. A bounded REA static inventory of the permission-presets package
is retained in ignored audit output as evidence
`ev_f60e1a9f2e510d06495f108a1d60f0c3964fb808873532066b7deea14e0bf9cc`
and summary
`ev_f3ffd6c2f4fb95b504b0f8aa6c66c53bcd50fb600b729c00e60ce7e2a638fd29`.
Its semantic analysis was partial and is not runtime proof. Installed-host
acceptance and its exact limits are recorded in [verification](verification.md).

The beta.10 live wallpaper stage requires an authenticated loopback H.264 stream
with a scene descriptor containing a port, token and frame rate. The upstream
stage and its WebCodecs worker consume that stream. The upstream daemon uses
Wallpaper Engine, Windows Graphics Capture and an encoder to produce it and
owns scene selection, hot switches and capture teardown. The installed Harness
media interface exposes the validated image and video files used by the native
wallpaper service. An authorized Steam catalog can supply videos and static scene
covers. Live scenes and their property controls need the capture producer and
its scene-control contract. [Channel audit](upstream-channels.md)

A read-only probe on December 10 found Wallpaper Engine **2.8.42** through its
HKCU registration. The upstream detector found no FFmpeg on its search paths,
the fixture DLC directory contains no WGC bridge executable, and the machine
has .NET runtimes but no SDK. This is an environment result, not proof that a
companion cannot be implemented. The upstream encoder factory also has a Media
Foundation path, so its legacy FFmpeg readiness flag does not cover every bridge
design. A plugin-owned process still needs a reproducible build, authenticated
transport, scene controls and lifecycle acceptance. The probe did not launch or
change any live wallpaper. [Environment evidence](upstream-evidence/wallpaper-live-scene-environment.json)

On December 11 the pinned bridge built with an isolated, checksum-verified .NET
SDK. An owned synthetic WinForms window supplied actual pixels through WGC,
including pause and resume. NVIDIA Media Foundation encoded a 320×240 H.264
frame. Chromium's upstream Worker decoded it over an authenticated loopback
connection and painted the expected color. The stream token was rejected on
the control endpoint. The installed Harness gallery also starts a real Wallpaper Engine scene through the optional Windows companion. The Worker feeds composer Mica. Reduced-motion changes control the capture rate, and disable releases the bridge. A cold restart revalidates the saved scene and obtains a fresh stream credential.
[Installed scene evidence](upstream-evidence/native-wallpaper-live-scene.json)
[Component evidence](upstream-evidence/wallpaper-live-scene-components.json)

Native semantic drafts, UI/terminal preferences, input, models, permissions and
package management remain authoritative. Provider quotas, process attribution
and absent context capacity are not invented. See [Chat policies](chat-policies.md)
and the [implementation audit](upstream-audit.md).

## 中文说明

本轮已深入复核 Harness 0.2.2-rc.5 的原生接口。此前列为受限的三个设置已有可用映射：
`hiddenDockTabs` 管理真实右栏引导入口，`sidePanelVerticalTabs` 提供真实标签的附加纵向
导航，`storageGuard` 按需只读统计当前会话文件。纵向导航不替换原生横向标签，存储统计
不包含附件和旧文件代次，也不执行自动归档或删除。

进一步复核确认：`tabsIn()` 提供接纳时的标签标题，`openTabs` 与 `mounted` 不订阅
提供者动态标题或全部布局变化。终端、浏览器的动态标题属于各自原生标题插槽，重复读取
清单无法取得这些标题；导航只在打开或收到通知时重新采样，不轮询、不随每次 React
快照读取重复扫描。原生全屏侧栏没有相应的附加标题栏插槽，且层级高于 `shell.overlay`，
因此不替换私有标题栏或提供者上下文。切换标签不再把焦点拉回入口，资源自己管理自动
聚焦；Escape 和主动关闭导航回到入口按钮。公开 `focus(tabId)` 只选择布局状态，不能
保证再次选择已可见资源时的 DOM 输入焦点。存储刷新期间或失败后保留上次成功数据与原时间，并明确提示；
离开面板仍释放请求和样本。

新 Pure Chat 在接纳前确认原生只读权限；Spark 沙箱开关默认开启，最多使用项目内写入，
关闭时继承原生默认权限。公开命令激活、权限设置、持久化回执与 flush 共同完成初始化；
重启保留用户后来修改的权限，旧会话不补写权限。

剩余四个上游键依赖尚未转换的 DLC、不可关闭的 iframe Dock 或可等待的退出归档事务。
Sidebar Studio 仍受全局插件/hook 生命周期、第三方工具别名缺少归属元数据和缺失的内置
图片供应商限制。原生 MCP 图片结果投影确实存在，不将它误称为完全没有图片能力。
详情见[实现复核](upstream-audit.zh.md)、[会话策略](chat-policies.zh.md)与
[验证记录](verification.md)。

beta.10 的实时场景舞台及 WebCodecs Worker 需要带端口、鉴权令牌和帧率的 H.264
回环流。上游 daemon 通过 Wallpaper Engine、Windows Graphics Capture 和编码器
提供该流，并负责热切换和回收。Harness 的壁纸服务可以提供经校验的本地视频和静态封面。
实时场景及其参数控件还依赖采集端和场景控制接口。[通道审计](upstream-channels.md)

12 月 10 日只读检查通过 HKCU 注册表发现 Wallpaper Engine **2.8.42**。
上游探测路径未找到 FFmpeg，fixture DLC 目录中没有 WGC 桥可执行文件；本机有 .NET
运行时但没有 SDK。这只是本次环境结果，不能证明独立伴生程序无法实现。
上游编码工厂也有 Media Foundation 分支，因此旧 FFmpeg 就绪标志不能代表所有实现方向。
插件自己管理的伴生进程仍需可复现构建、鉴权传输、场景控制与生命周期验收。
本次检查没有启动或改变任何实时壁纸。[环境证据](upstream-evidence/wallpaper-live-scene-environment.json)

12 月 11 日使用独立目录中校验过的 .NET SDK 构建了固定上游采集桥。合成
WinForms 窗口经 WGC 实际采集，通过暂停和恢复检查。NVIDIA Media Foundation
编码出 320×240 H.264 帧，上游 Chromium Worker 通过鉴权回环连接解码并绘制了
预期颜色。控制端拒绝了流凭证。Harness 安装态也通过了真实 Wallpaper Engine 场景选择、Worker 绘制、输入栏 Mica、减少动态效果、关闭清理和冷启动恢复。[安装态证据](upstream-evidence/native-wallpaper-live-scene.json) · [组件验收证据](upstream-evidence/wallpaper-live-scene-components.json)
