# Prism 与 DeepSeek Harness 的宿主锚点测绘

本文件记录 **Prism 依赖的宿主选择器在官方 Harness 0.2.2-rc.5 上是否真的存在**，以及 Harness 提供哪些稳定锚点。数据来自真实页面的运行时查询（CDP `Runtime.evaluate`），不是源码推断。

测绘日期：2026-12-03
页面状态：官方 `@deepseek-ai/dsh@0.2.2-rc.5`，隔离 profile，首页（未登录、无对话）
方法：从 `packages/client/ui-prism/src/client` 提取全部 `querySelector*` 字面量（104 个唯一值），逐一在页面求值

## 一、Harness 的稳定锚点契约

Harness 用 `data-slot="<slot 名>"` 标注每一个组合位。首页实测有 **43 个** `[data-slot]` 节点、**44 个**唯一 slot 名：

```
conversation.composer              conversation.input.activity      sidebar
conversation.composer.bar          conversation.input.attachments   sidebar.brand.mark
conversation.header                conversation.input.dock          sidebar.brand.name
conversation.header.leading        conversation.input.left          sidebar.footer.action
conversation.hero.agentPreset      conversation.input.model         sidebar.panellist
conversation.hero.brand.mark       conversation.input.overlay       sidebar.session.action
conversation.hero.frame            conversation.input.permission    sidebar.settings
conversation.hero.options          conversation.input.plan          sidebar.workspaces
conversation.hero.workspace        conversation.input.right         sidebar.workspaces.directoryFlow
conversation.hero.workspace.directoryFlow
conversation.session               main                             settings.launcher
conversation.session.header        main.conversation                settings.launcher.notifications
conversation.session.header.corner rightbar                         settings.models.sign-in
shell.bottom                       rightbar.session                  settings.onboarding
shell.overlay                      root
```

这是官方 slot 系统的组合位名称，比任何 DOM 类名或 Antigravity 式属性都稳定。**Prism 在 Harness 上应当以 `data-slot` 为主要锚点。**

另外实测到：
- `data-plugin` / `data-plugin-css` 各 162 个，但只出现在 `<style>` 元素上，标记样式归属，不是元素钩子。
- 宿主组件的类名是 CSS Module 样式（如 `_7KE1Ra_trigger`、`uV2eYG_card`），随构建变化，不可作为锚点。

## 二、实测存在（10 / 39 抽样）

| 选择器 | 命中 |
| --- | --- |
| `[data-composer-card]` | 1 |
| `[data-composer-card] [contenteditable="true"]` | 1 |
| `[data-composer-card] [role="textbox"]` | 1 |
| `[data-conversation-scroll]` | 1 |
| `[data-sidebar-root]` | 1 |
| `[data-sidebar-workspaces]` | 1 |
| `[data-slot="sidebar"]` | 1 |
| `[data-slot="sidebar.workspaces"]` | 1 |
| `[data-anim-icon]` | 2 |
| `[data-slot]` | 43 |

## 三、实测缺失（29 / 39 抽样）

**模型选择器系列（5 个全缺）**

```
[data-model-selector-root]      [data-model-indicator]     [data-model-brand-icon]
[data-model-selector-panel]     [data-model-label]         [data-model-native-effort]
```

Harness 的模型控件是 `button._7KE1Ra_trigger[aria-haspopup="menu"]`，没有任何 `data-*` 标识。宿主提供了 `conversation.input.model` 这个 slot 可挂载，但 Prism 目前按 Antigravity 的属性找，因此**模型徽标、推理档位滑条在 Harness 上无法挂载**。

**`data-testid` 系列（全缺）**

```
[data-testid="session-title"]  [data-testid="composer-input"]
[data-testid="model-selector-trigger"]  [data-testid="stop-button"]
```

Harness 不使用 `data-testid`。依赖它们的代码路径全部失效。

**会话内容锚点（首页无对话，需在有对话后复测）**

```
[data-user-message]  [data-user-bubble]  [data-assistant-markdown]  [data-chat-flow]
[data-reasoning-content]  [data-approval-panel]  [data-approval-key]
[data-disclosure-row]  [data-queue-dock]  [data-input-mirror]  [data-skeleton]
```

这一组不能据首页缺失就判定失效：首页本来没有消息。但其中 `[data-input-mirror]`、`[data-queue-dock]`、`[data-disclosure-row]` 属于输入区与步骤区，**首页缺失即为真实缺失**。

**其他结构性缺失**

```
[data-session-row]  [data-session-row][data-session-selected="true"]
[data-workspace-row]  [data-settings-trigger]  [data-settings-nav-item="prism"]
[data-agent-state-dot]  [data-composer-submit][data-composer-stop]
[data-composer-root] textarea
```

`[data-session-row]` 在首页无会话时可能本就不渲染，需在有会话列表后复测；其余为真实缺失。

## 四、结论与修复路径

1. **锚点层面存在系统性错配**：Prism 沿用上游 Antigravity 的 `data-ag-*`、`data-model-*`、`data-testid` 命名，而 Harness 用 `data-slot` 加语义类名。凡是"效果没出现"的地方，先查锚点是否命中，再怀疑渲染逻辑。
2. **可用替代已存在**：`conversation.input.model`、`conversation.input.left/right/dock/overlay`、`conversation.hero.*`、`sidebar.*` 等 slot 足以承载 Prism 想插入的内容，不需要宿主改造。
3. **修复优先级**：先改"用错锚点但宿主有对应 slot"的部分（模型徽标、推理滑条、输入区附件），再改"宿主确实没有对应物"的部分（这些应明确记为原生替代或不移植）。

## 五、复现

页面处于可调试状态时：

```powershell
# .verify/probe.js 写入待求值表达式，然后
node .verify/eval.mjs
```

`eval.mjs` 通过 CDP 连接独立的 Chrome（`--remote-debugging-port=9333`，独立 user-data-dir），只读求值，不干扰日常实例。
