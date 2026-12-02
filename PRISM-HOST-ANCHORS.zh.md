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

## 三·补、必须排除的误判：Prism 会自己桥接锚点

原始 DOM 里不存在的属性，不等于 Prism 用不到——它会给宿主元素补标记。统计 `setAttribute('data-*')` 得到 **91 个 Prism 自建属性**，其中几个正是「缺失清单」里的名字。

**已确认由桥接提供，不是缺口**：

- `data-composer-submit` / `data-composer-stop`：`motion-choreography.ts:211` 在 `[data-composer-card]` 内按 `aria-label`（发送/停止，中英双语正则）认出官方按钮，回退到 `*_primary` 类名，再写入这两个标记。实测发送按钮已带 `data-composer-submit=""`、`data-ag-cs-own-submit="1"`、`data-ag-cs-icon-injected="arrow-up-launch"`——说明图标规则本来就在工作。
- `data-ag-prism-sidebar-anchor`、`data-ag-cs-icon-injected`：同为桥接产物，实测均已出现在页面上。

**判定方法**：某属性在 Prism 代码里**只读不写**，才是真缺口。按此复核：

| 属性 | 有桥接 | 结论 |
| --- | --- | --- |
| `data-session-row` / `data-session-selected` | 无 | 真缺口，已修（第 7 项） |
| `data-model-selector-root` / `data-testid="model-selector-trigger"` | 无 | 真缺口，已修（第 6 项） |
| `data-model-label` / `data-model-indicator` | 无 | 缺口，但 glyph 可回退到按钮文本，品牌识别正常 |
| `data-input-mirror` | 无 | 真缺口；光标层 `.ag-cs-smooth-caret` 本身已注入 |
| `data-settings-trigger` / `data-queue-dock` / `data-disclosure-row` / `data-reasoning-content` / `data-testid="session-title"` | 无 | 真缺口，均需要会话或队列才有验证条件 |

## 四、结论与修复路径

1. **锚点层面存在系统性错配**：Prism 沿用上游 Antigravity 的 `data-ag-*`、`data-model-*`、`data-testid` 命名，而 Harness 用 `data-slot` 加语义类名。凡是"效果没出现"的地方，先查锚点是否命中，再怀疑渲染逻辑。
2. **可用替代已存在**：`conversation.input.model`、`conversation.input.left/right/dock/overlay`、`conversation.hero.*`、`sidebar.*` 等 slot 足以承载 Prism 想插入的内容，不需要宿主改造。
3. **修复优先级**：先改"用错锚点但宿主有对应 slot"的部分（模型徽标、推理滑条、输入区附件），再改"宿主确实没有对应物"的部分（这些应明确记为原生替代或不移植）。

## 五、运行时关键错配：`conversation.input.context`

上游 `optics.webp` 展示的三件核心光学组件是 512K 云瓶、上下文遥测面板、推理等级滑条。实测结果：

**事实链**

1. 遥测条注入的是 `conversation.input.context`（`packages/client/ui-prism/src/client/index.ts:626` 与 `:637`）。
2. 该 slot 由**本仓 fork 的宿主**声明：`packages/client/ui-conversation/src/client/apply.ts:291`，并由 `skeleton/InputBar.tsx:821` 渲染。本仓 `README.zh.md` 称之为「原生插槽」，即在 fork 语境里是原生的。
3. 官方 `@deepseek-ai/dsh@0.2.2-rc.5` 的 slot 表里**没有这个名字**：实测 44 个 slot 名（见第一节），与输入区相关的只有 `activity` / `attachments` / `dock` / `left` / `model` / `overlay` / `permission` / `plan` / `right`。
4. `slots.inject` 对未声明的 slot 只是挂起等待，不会报错，因此失败是静默的。实测页面 `telemetryNodes = 0`，Prism 实际渲染到页面的只有 10 类节点：字符场（`ag-cs-ripple-host` / `brand-glow` / `ripple-canvas`）、光标（`ag-cs-smooth-caret`）、桌宠（`ag-cs-mascot-stage`、`ag-v2-*` 六个）。

**结论**：上下文遥测整条功能在官方 Harness 上不渲染。根因不是渲染代码，而是绑定了一个只存在于本仓 fork 的私有 slot 名。

**官方对应物**：`conversation.input.activity` —— `kind: 'single'`、`scope: 'session'`、owner 为 `{ locked, onActiveChange }`，官方注释为「模型选择器之后的紧凑动作，可在保留编辑器与提交按钮的前提下横向展开」。语义与本仓那个「发送按钮旁的 28px 单入口 + 自有弹出面板」一致。

**为什么不能直接改名**：Prism 编译时把 `@deepseek-ai/dsh-client-ui-conversation` 解析到 workspace 内的 fork，fork 的 SlotMap 只声明 `context`、没有 `activity`；改名后编译直接失败：

```
error TS2344: Type '"conversation.input.activity"' does not satisfy the constraint
  '"root" | "sidebar" | ... | "sidebar.footer.action"'
```

这条编译错误本身就是证据：**插件的类型来源与运行时宿主已经不是同一份契约**。把宿主源码留在插件仓库里，结果就是插件只能对着 fork 编程，而运行时跑在官方宿主上，两边静默错位。

**修复前提**：让 Prism 的类型解析指向官方发布包（或在 Prism 内显式 augment 它消费的 slot），再改运行时 slot 名。两者必须同时做——只改一边，类型与运行时必有一边是错的。

**尝试与判定**：先给遥测条同时注入 `activity` 与 `context` 两个座位（类型窄化后可编译）。官方宿主上 `[data-slot="conversation.input.activity"]` 存在，但 `childElementCount = 0`。继续查证后，这个现象不能作为失败证据，也不足以支撑任何结论，原因有两层：

1. 组件在无用量数据时按设计返回 `null`：`PrismTelemetryBar.tsx:262` 的 `if (hiddenByState) return null`，而 `hiddenByState` 包含 `!hasUse && sampledContext === undefined`。空会话必然命中。
2. 更硬的一条：组件第一行就调用 `props.useInput`（`:143`），而官方 `activity` 的渲染调用只传两个参数 —— `renderSlot('conversation.input.activity', { locked, onActiveChange: setActivity })`，没有输入机通道。把 props 类型直接改成 activity 时编译器同样报 `useInput` 不存在。

**官方实现层的关键事实**：官方的 `ContextMeter` **不是 slot 渲染的**，而是硬编码在 composer dock 里：

```js
div.dock[data-composer-dock]
  children: [
    variant === 'composer' && input !== undefined && sessionId !== undefined
      ? renderSlot('conversation.composer.dock', {})
      : null,
    activity ? null : <ContextMeter useProjection t />,
  ]
```

同一个文件里 `conversation.input.context` 出现 **0 次**，`conversation.input.activity` 出现 **2 次**。

**结论**：上下文计量座位在官方 Harness 上不存在，且它的 `ContextMeter` 硬编码在 dock 中，**无法通过 slot 替换**。`conversation.input.activity` 在语义上是「工具栏活动面板」——展开时把 `ContextMeter` 整个隐藏——不是那个 28px 计量座位。因此 Prism 的上下文遥测在官方契约下**没有可替换座位**，只有两条路，且都得明确取舍：

- **(a) 作为独立活动面板挂 `conversation.input.activity`**：位置与形态都变了，且该座位不提供 `useInput` / `inputActions`，取数逻辑要按 activity 的 owner 重写。
- **(b) 判定为原生替代**：上下文信息保留在 Prism 自己的面板里，不动宿主 dock 内的 `ContextMeter`。

两条路都需要先有真实会话数据才能验证表现，当前隔离实例不具备条件。双注入改动已回滚：在没有判定之前，它既不会被证明有效，也只是「看似兼容」。

## 六、复现

页面处于可调试状态时：

```powershell
# .verify/probe.js 写入待求值表达式，然后
node .verify/eval.mjs
```

`eval.mjs` 通过 CDP 连接独立的 Chrome（`--remote-debugging-port=9333`，独立 user-data-dir），只读求值，不干扰日常实例。

## 七、两个待接管的原生面板（实测结构）

接入本地 Messages mock（见 [PRISM-MOCK-RIG.zh.md](PRISM-MOCK-RIG.zh.md)）之后，这两块第一次可以真正看到，结论都是**锚点不匹配**，不是功能缺失。

### 7.1 推理档位：官方是四个单选，不是滑条

菜单结构：

```
[role="menu"]
  ├─ div.<hash>_groups.scrollable
  │    └─ button.<hash>_option[role="menuitemradio"][aria-checked]   ← Off / Low / High / Max
  └─ 「启用智能体团队协作」
```

触发按钮是 `button.<hash>_trigger`，内部 `span.<hash>_triggerEffort` 显示当前档位（如 `High`）。

Prism 侧有两层依赖同时落空：

1. `effort-slider.ts:938` 只查 `[data-model-selector-panel]`，官方没有该属性 → 整个 `syncDom` 直接 return。
2. 即使面板能定位，`this.modelState` 来自自定义事件（`onModelState`，`:599`），而该事件的桥接同样建立在 Antigravity 的属性上 → 状态永远是 `null`，`:939` 仍然 return。

**所以这不是改一个选择器就能修好的**：要让滑条工作，需要一条不依赖 `modelState` 的路径——直接观察 `[role="menu"]` 内出现 `[role="menuitemradio"]` 组，读它们的档位文本，插入滑条，并把滑条交互转成点击对应 radio。这是一段新的接管实现（约 150 行），不是补丁。

### 7.2 思维链：靠标题文本判别，正文不在行内

折叠行结构与「上下文注入」等其它行**完全同构**，无法靠属性区分：

```
div[data-disclosure-row="true"][data-expandable="true"][role="button"][aria-expanded="false|true"]
  ├─ span.<hash>_leading > svg[data-icon="dsw-icon-chevron-*"]
  └─ span > span > span.<hash>_title     ← 折叠时是摘要，展开后固定为「思考」
```

实测四条行里三条标题是「上下文注入」、一条是「思考」。**判别只能按 `[class*="title"]` 的文本**（`思考` / 可能的 `Thinking`、`Reasoning`）。

两个必须注意的点：

- **标题文本会随展开状态改变**：折叠时显示 thinking 正文的摘要前缀，展开后换成固定文案「思考」。任何缓存都必须以 `aria-expanded` 一起作为 key，否则展开瞬间会误判成新节点。
- **正文不在这个 `div` 里**：展开后该行 `childElementCount` 仍是 2（图标 + 标题），父容器也只有它一个子元素。正文的挂载位置尚未定位，这是继续实现翻译前必须先确认的一点。

Prism 现在查的是 `[data-variant="think"]`、`[data-testid="reasoning-row"]`、`[data-reasoning-content]`。**其中 `[data-variant="think"]` 是命中的**——展开后的节点形如 `div.lcKema_root[data-variant="think"][data-state="ok"]`，正文在 `div.lcKema_thinkBody` 里。所以这里不是选择器写错，而是引擎根本没有接管：默认 `thoughtTranslate` 为 `'off'`，改成 `machine` 之后 `data-ag-prism-thought-view` 出现了，但 `data-ag-prism-thought-rendered` 仍然是 0。

还差一层没查清：`thought` 控制器由 `engines.configureOptional()` 配置（`index.ts:337` 调用），`enabled: settings.thoughtTranslate !== 'off'` 应为真，但它的动态加载失败会走 `onModuleError` → `ctx.logger.error`，而当前隔离实例只在启动时写日志文件，抓不到运行期的这条记录。下一步要么把这条错误引到可读的地方，要么直接验证模块是否被加载。

### 7.3 配置落到哪里（改设置时必须知道）

Prism 的设置不是 localStorage，也不是 `storages/*.json`。它走宿主的 configuration form（`plugin/src/settings.ts` 的 `NativeForm`），落点是 profile patch 里该插件那一行的 `config`。**行 id 是 `ui-prism`，不是包名 `dsh-obsidian-prism`**——用包名写 patch 不会报错，但也不会生效：

```yaml
- id: ui-prism
  config:
    thoughtTranslate: machine
    thoughtTrigger: preload
    thoughtView: immersive
```

`theme-tokens` 把这些设置投影成 `data-ag-cs-*` / `data-ag-prism-thought-view` 一类根属性，所以**根属性出现只能证明设置到位，不能证明对应的引擎已经工作**——这两件事在本轮就分开了。

### 7.4 可选引擎的加载链路（这一节曾写错，已按实测改正）

`engines.ts` 的可选引擎都按需加载，涉及的七个是 `context-menu`、`inline-diff`、`omni`、`omni-pane`、`thought`、`suggester`、`wallpaper`。真实链路有三段，**和宿主 `dsh.client.deferred` 无关**：

1. **构建**由 [`plugin/build.mjs`](plugin/build.mjs) 负责，不是 tsdown。它对七个名字各产出一个 `lib/client.<name>.js`，每块自己注册：

   ```js
   window.__ModuleLoader__.load({ id: 'dsh-obsidian-prism', chunk: 'client.thought.js', factory(__prismRequire) { … } })
   ```

   同时把 `prism:deferred-assets` 这个虚拟模块填成 `{ "thought": "./client.thought.js", … }`。

2. **查找**由 [`plugin/src/deferred.ts`](plugin/src/deferred.ts) 完成：`loadDeferredFactory(id)` 取 id 末段当名字，查 `assets[name]` 得到相对路径，再 `__prismRequire.async(path)`。找不到就 `Unknown Prism optional factory`。

3. **传输**走宿主已有的 `/plugins/<pkg>/<file>` 路由，与 `dsh.client.deferred` 无关。

因此有两件事必须纠正：

- **`window.__DSH_BOOT__.entries` 里没有 deferred 行是正常的**，那 76 行只有主行（`dsh-obsidian-prism`）；不能用它判断可选引擎是否注册。宿主侧确实有一套 `dsh.client.deferred` 机制（`packages/client/modules/src/index.ts:496` 的 `processOne` / `:513` 的 `${entryName}/deferred/${name}`），那是给走 tsdown 动态布局的包用的，Prism 不走它。给 `plugin/package.json` 补 `deferred` 和 `./deferred/*` 是照错图纸施工，已经撤销。
- **删掉 `lib/client.<name>.js` 就是删掉引擎本体**。这些文件是 `plugin/build.mjs` 的产物，`plugin/lib` 也在 `.gitignore` 之外单独维护，所以它们丢了不会有任何构建报错，只会让七个引擎在浏览器里 404。判断是否健康，看 `/plugins/dsh-obsidian-prism/client.<name>.js` 是否 200，以及 `performance.getEntriesByType('resource')` 里有没有这些请求。

**当前状态**：chunk 加载正常（实测 `client.thought.js`、`client.context-menu.js`、`client.inline-diff.js`、`client.omni.js`、`client.omni-pane.js` 均被请求），思维链引擎也**能接管**——但只在节点展开之后。

### 7.5 思维链接管：折叠时不接管是正确行为

展开前 `[data-variant="think"]` 上没有正文，`scanNow()` 找不到可翻译的 body，跳过是对的。展开后实测立刻出现：

```
data-ag-prism-thought-rendered = "thought::machine::zh-CN::I should look at the repository layout first, …"
data-ag-prism-thought-source   = 原文
data-ag-prism-thought-view     = "immersive"   （写在正文节点上）
```

内部 DOM 同时被换成 Prism 自己的结构（`_root_l4nv8_9` → `_header_l4nv8_16` → `_row_l4nv8_26`），说明接管不是只打了个标记。

**但译文没有产生**：`cjkRatio = 0`，且文本长度与原文严格相等。原因是 `machine` / `ai` 两档要调 `/prism-api/thought/rpc`，而 `plugin/src/host.ts` 只注册了 `/prism-api/update/`，宿主上没有这个路由，于是回退原文。所以这一项的准确说法是「接管可用、翻译后端未移植」，不是「未实现」。

### 7.6 思维链翻译要能出译文，必须先有配置文件

`machine` 档并不联网，但它仍会先读 `$DSH_HOME/ui-prism-thought.json`。**文件缺失时它会退到网络路径并报 `fetch failed`**，看起来像"没有后端"，实际只是没配置。补上这个文件后（`profiles` 为空也可以），机器翻译在本地完成，RPC 返回：

```json
{"ok":true,"translatedText":"我应该首先查看存储库布局，然后决定要触摸哪个表面。","engine":"machine"}
```

译文写在 `bodyEl` **之后**新建的 `.ag-prism-thought-translated` 容器里（`thought-translator.ts:332`），原 body 保持原文。所以**判断翻译是否成功不能看原 body 的文字**，要看那个容器：实测 CJK 占比 0.931，且 meta 区只有标准「重试翻译」按钮、没有 `prism-thought-fallback-badge` 徽章，才算非降级结果。

`ai` 档才走 OpenAI 兼容上游，profile 存在同一文件的 `profiles[].{id,name,baseUrl,apiKey,model}`，`isKeylessAllowedEndpoint` 明确放行 keyless 的 `127.0.0.1`，所以本地 mock 可用。
因此判断这一项是否健康，要分两层看：**DOM 接管**看 `data-ag-prism-thought-rendered` 有没有出现；**翻译产物**看正文的 CJK 比例。两者会分离，混在一起看就会得出错误结论。

### 7.7 发送消息后页面失去响应：已排除三个假设

现象：点「发送消息」之后约 10 秒内，`Runtime.evaluate` 与 `Page.captureScreenshot` **同时**超时，但 CPU profile 显示 6510/6510 采样是 idle、`Profiler.stop` 正常返回；磁盘 `sessions/` 也没有新增，说明这一轮请求没走完。

为了不等它自己好，做了三组对照，每组都是"改配置 → 停服务 → 杀掉 Chrome → 新 token → 重新导航 → 发送 → +10s 截图"：

| 组 | `thoughtTranslate` | `sidebarNavFold` | mock | 结果 |
|---|---|---|---|---|
| A | `machine` | `on` | 原进程 | 卡死 |
| B | `off` | `on` | 原进程 | 卡死 |
| C | `off` | `on` | **重启后** | 卡死 |
| D | `off` | `off` | 重启后 | 卡死 |

所以可以排除：**不是思维链翻译**、**不是侧边栏 fold**、**不是 mock 进程状态**。这三者是当时唯一新增的变量，全排掉之后，"卡死"与 Prism 的开关无关。

在拿到 `Profiler.stop` 之外的第二类证据（例如 `Page.startScreencast` 的帧，或主线程任务队列快照）之前，不把它记为 Prism 的缺陷，也不拿它当 fold 验证失败的借口——它只是让"发消息造会话"这条路暂时不可用。

**后续已改判：挂掉的是 CDP 的 WebSocket 端点，不是页面。** 卡住时 `Browser.getVersion` 同样超时，而它根本不进页面执行任何 JS；同一时刻 `http://127.0.0.1:9333/json/list`（普通 HTTP）仍能正常返回页面目标；Chrome 主进程累计 CPU 仅 15.2s、占用 292MB，没有打满。三条合起来说明是 WebSocket 通道在发送后被压垮，页面本身未必失去响应。因此这件事**不是 Prism 的缺陷**，而是测试脚手架在「发消息」这条路径上会失效——它让 CDP 观测手段不可用，但不代表产品有问题。

为了这条线不再重复付学费：**不要在同一轮里用 CDP 边发消息边观测**。需要会话数据时优先考虑不经过 UI 发送的路径（例如直接调宿主 HTTP 接口），或者接受该轮无法测量。
顺带记一个环境事实：**空会话不落盘**。连点 6 次「新建会话」后侧边栏项数仍是 3；伪造会话目录会被 `assertStoredIdentity` 拒绝（文件内 header id 必须与目录名一致），且会连带让 workspace 服务无法激活。所以 fold 那条要真验，得先解决上面这个发送问题。
### 7.8 fold 为什么在当前环境验不了：四条路都走过了

要有 9 个以上侧边栏项才会出现 `.ag-cs-sb-more-btn`（`SIDEBAR_FOLD_LIMIT = 8`）。当前实例只有 3 项，为此试了四条路：

| 做法 | 结果 |
|---|---|
| 连点「新建会话」6 次 | 空会话不落盘，项数仍是 3 |
| 复制 `sessions/<id>/` 目录 | `assertStoredIdentity` 拒绝，且让 workspace 服务无法激活 |
| 只改 `workspace.json` 的 `sessionIds` + 复制 `session_projcache` | 服务**接受**了 9 条记录，但 UI 仍只渲染 3 条 |
| 解压多帧 zstd、改写 header 帧的 `id`、原样拼接其余帧 | 宿主**接受**（无 corrupt 报错、服务正常启动），UI 仍只渲染 3 条 |

第四条是把 header 帧单独改写后与其余 24 帧原样拼接做的，`clone-session.mjs` 就是这段；它证明"让存储层认下来"是做得到的，**缺的是让前端认**——前端显然还依赖 `session_projcache` 之外的某个东西（真实 turn 事件或某个只由运行期写入的字段），而这只能靠真正跑一轮对话产生。

所有伪造数据已回滚（`sessions/`、`session_projcache/`、`workspace.json` 都恢复为 3 条），实例状态干净。

结论：**fold 的代码路径清楚，但端到端证据拿不到**，因为它需要一个有 9 个以上真实会话的实例，而造这种实例在当前环境里依赖"发送消息"，后者又卡在上面 7.7 描述的现象里。
### 7.9 造会话数据的正确路径（fold 卡了很多轮才找到）

要点只有一句：**用 `dsh --profile headless` 造，不要用浏览器发消息**。

```sh
cd <目标 workspace 目录>
DSH_HOME=<隔离 home> DEEPSEEK_API_KEY=... DEEPSEEK_BASE_URL=... \
  dsh --profile headless "任意任务"
```

两条容易踩的坑：

1. **必须在目标 workspace 目录下执行**。会话 header 的 `cwd` 取进程工作目录；在别处跑出来的会话属于另一个 workspace，侧边栏不会显示。曾因此在实例目录跑了 7 轮，全部落在 `.verify` 这个 cwd 下，UI 一条也看不到。
2. **`workspace.json` 不会自动重建**。headless 只写 `sessions/<id>/` 和 `session_projcache/`，**不更新** `tables.workspaces.<id>.sessionIds`；即使重启 web 服务也不会扫盘重建。要把新会话显示出来，得手动把 id 写进 `sessionIds`。

这条路径完全绕开浏览器，因此也不受 7.7 那个 CDP WebSocket 失效的影响，是目前唯一可靠的造数方式。用它把项数推到 9 以上之后，`.ag-cs-sb-more-btn` 立即出现，fold 的折叠/展开/收起三步都能观测到。
### 7.10 设置页的入口是快捷键，不是账号菜单

曾经把「设置页只能在账号菜单里打开」当成结论，于是把通道 17 判成不可达。真实机制是两条独立的路：

- `settings.launcher` 这个 slot **自带 fallback**（`dsh-client-ui-settings-general`），也就是即使没人贡献入口，也会渲染一个带 Tooltip 的设置按钮；
- 更稳的是命令 `settings.open`，web 构建的默认键位是 `{code:"Comma", modifiers:["primary","alt"]}`，即 **Windows 上 Ctrl+Alt+,**（desktop 版是单 `primary`）。按下后 `[data-shortcut-modal="settings"]` 直接打开。

账号菜单只负责账号相关的两项（`data-signed-out` 时的「浏览更多插件 / 创建你的插件」），它**不是**设置页的唯一入口。把 `data-signed-out` 当成设置页的渲染门是误读——那个属性只驱动 CSS 布局（`yHnPSG_trigger[data-signed-out=true]` 的高度和内边距）。

用 CDP 发键时注意 `Input.dispatchKeyEvent` 的 `modifiers` 是位掩码：Alt=1、Ctrl=2，所以 Ctrl+Alt 是 **3**；`code` 用 `Comma`、`windowsVirtualKeyCode` 用 188。
