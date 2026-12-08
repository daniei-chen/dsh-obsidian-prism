# Native host boundaries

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
| `storageGuard` | On-demand authenticated, read-only statistics use native `sessionPersistence.list/stat`. The visible settings card supports explicit refresh and a 30-second cache without automatic polling. | Counts cover current materialized session files, including their actual compression. They exclude attachments and obsolete generations. Unknown sizes remain unknown. Native listing is unpaginated; plugin processing caps cannot bound all backend listing work. No automatic archive or deletion is performed. |
| Initial Chat sandbox | Pure starts read-only. Spark's sandbox switch defaults on and requests at most workspace-write, preserving an already read-only native default. Off inherits the native default. A public native command activates the Session, a sandbox setter applies the policy, and a native plugin record plus flush confirms durability before UI admission. | Later user permission changes remain authoritative, including after restart. Existing sessions without a permission snapshot are not retrofitted. This maps to native file permissions, rather than an independent operating-system enforcement switch. |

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

Native semantic drafts, UI/terminal preferences, input, models, permissions and
package management remain authoritative. Provider quotas, process attribution
and absent context capacity are not invented. See [Chat policies](chat-policies.md)
and the [implementation audit](upstream-audit.md).

## 中文说明

本轮已深入复核 Harness 0.2.2-rc.5 的原生接口。此前列为受限的三个设置已有可用映射：
`hiddenDockTabs` 管理真实右栏引导入口，`sidePanelVerticalTabs` 提供真实标签的附加纵向
导航，`storageGuard` 按需只读统计当前会话文件。纵向导航不替换原生横向标签，存储统计
不包含附件和旧文件代次，也不执行自动归档或删除。

新 Pure Chat 在接纳前确认原生只读权限；Spark 沙箱开关默认开启，最多使用项目内写入，
关闭时继承原生默认权限。公开命令激活、权限设置、持久化回执与 flush 共同完成初始化；
重启保留用户后来修改的权限，旧会话不补写权限。

剩余四个上游键依赖尚未转换的 DLC、不可关闭的 iframe Dock 或可等待的退出归档事务。
Sidebar Studio 仍受全局插件/hook 生命周期、第三方工具别名缺少归属元数据和缺失的内置
图片供应商限制。原生 MCP 图片结果投影确实存在，不将它误称为完全没有图片能力。
详情见[实现复核](upstream-audit.zh.md)、[会话策略](chat-policies.zh.md)与
[验证记录](verification.md)。
