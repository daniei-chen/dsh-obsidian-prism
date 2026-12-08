# Native host boundaries

The December 6, 2026 audit compares Obsidian Prism **1.0.9-beta.5**, commit
`264a4d1fbe5298734c4f0ed73a3944fe7a606d24`, with DeepSeek Harness
**0.2.2-rc.5**. The complete 81-key inventory is
[upstream-coverage.json](upstream-coverage.json).
The follow-up [implementation audit](upstream-audit.md) distinguishes these host
boundaries from the remaining Sidebar Studio policy work. Studio expansion and
session instruction/tool snapshots have since been verified in the native host;
[Chat policies](chat-policies.md) records the implemented native mappings.
The December 8 follow-up also isolates attributed MCP instructions/resources,
disables standard native delegation/customization and validates actual Node PTC
calls. Global plugin/hook lifecycle isolation, custom tool aliases, an absent
built-in image provider and independent sandbox switching retain explicit limits.

| Upstream keys | Source reviewed | Native decision |
| --- | --- | --- |
| `themeId`, `showDownloadableContent` | `src/dlc/dlc-manager.mjs`, `dlc-config.mjs` | Antigravity DLC manifests and injected theme scripts are not Harness plugin bundles. The native manager owns plugin installation and enabled themes. Incompatible downloaded scripts are not executed. |
| `hiddenDockTabs`, `prismDockPinned` | `src/daemon/channel-services.mjs`, `channel-sync-engine.mjs` | These configure the upstream Prism iframe Dock. This plugin contributes native settings, Plugins tabs and detail sections instead; no nonexistent iframe controls are exposed. |
| `sidePanelVerticalTabs` | `vendor/side-panel-vtabs/vtabs-fiber.js`, `vtabs-controller.js` | Upstream reads Antigravity Fiber/Redux agent state and auxiliary conversation panes. Harness exposes its own tab registry, keyed pane bodies and docking controller. The native browser guide uses those public seats; the upstream auxiliary-conversation tab format is incompatible. |
| `storageGuard`, `autoArchiveOnExit` | `src/daemon/storage-guard-coordinator.mjs`, `storage-guard-actions.mjs`, `sidecars/daemon/conversation-archive.mjs` | Upstream requires Antigravity cascade RPC, a trajectory catalog, archive locks and an application-exit transaction. Harness owns JSONL/session persistence and native archive actions. The verified plugin contract supplies no compatible exit-archive transaction. Unloading Prism never edits or archives sessions. |

Native contracts were inspected in the installed application's
`dsh-client-ui-settings/src/client/contract/slots.ts`,
`dsh-client-ui-sidebar-right/src/client/index.ts`, `tab-registry.ts` and
`dsh-client-ui-workspace/src/client/navigation.ts`. No installed application
file was modified. This boundary concerns the upstream automatic archive
workflow; normal native archiving remains available.

Implemented ownership mappings are also verified: native semantic drafts
replace upstream DOM storage, real UI/terminal preferences replace duplicate
font settings, and native input/model/permission/session/package interfaces
remain authoritative. File-reference drafts survive route return and a complete
isolated desktop restart. Missing quota, process attribution and context capacity
are never invented.

## 中文说明

上游 81 个配置键均有逐项记录，Studio 展开、会话指令与工具快照已补齐；Sidebar Studio
现已隔离有归属的 MCP 指令/资源、禁用标准原生委派/定制工具并验证实际 Node PTC。
全局插件/hook 生命周期隔离、自定义工具别名、缺失的内置图片供应商和独立沙箱开关
仍有明确限制，见
[实现复核](upstream-audit.zh.md)。上表七项
依赖 Antigravity 专属 DLC、iframe Dock、Fiber/Redux 辅助会话或退出归档事务，不作为
无效开关展示。原生项目、会话、归档、模型、权限与安装仍由 Harness 管理，不修改宿主
程序或接管会话文件。详见[适配记录](adaptation.zh.md)和[验证记录](verification.md)。
