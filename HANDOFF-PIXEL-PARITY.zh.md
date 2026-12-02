# 交接：对 Antigravity 做像素级复刻

这份文档写给**接手本项目的另一个 AI**。它不需要读之前的对话，读完这份就能开工。

---

## 1. 这是什么

`dsh-obsidian-prism` 是一个 **DSH 插件**，把 Antigravity 编辑器里的视觉语言「Obsidian Prism」移植到 DeepSeek Harness 的 Web GUI 上。

**它只是插件，不是 Harness 源码仓。** 用户明确要求过：不许往这个仓库里塞 Harness 软件本体。宿主是外部安装的官方 `@deepseek-ai/dsh@0.2.2-rc.5`。

**目标已从「视觉对等」升级为「像素级复刻」** —— 不再是「看起来像」，而是逐元素对照上游的真实计算样式与像素。

### 两个目录

| 路径 | 是什么 |
|---|---|
| `D:\AI\codex\dsh-obsidian-prism\` | 工作区外壳，**不是 git 仓库**。放验证脚本 `.verify\` 和上游参考 `obsidian-prism\` |
| `D:\AI\codex\dsh-obsidian-prism\dsh-obsidian-prism\` | **git 仓库**，插件本体（pnpm monorepo），`main` 分支 |

上游 Antigravity 的 Prism 源码在 `obsidian-prism\`（构建产物，`workbench\app.js`、`settings-panel.js`、`ui-runtime.js`、`prism-rim-canvas.js` 等）。**这是 GPL-3.0-only 代码**，许可边界见仓库内 `PRISM-LICENSE-BOUNDARY.zh.md`。

---

## 2. 最重要的事：Antigravity 可以被实时读取和操作

**这是本轮的突破，也是像素级复刻的基础。**

Antigravity 是 Electron 应用，界面就是一个真实网页。它在本机运行着，并且**已经开着 Chrome DevTools Protocol 端口**：

```
CDP 端点:  http://127.0.0.1:56175
页面 URL:  https://127.0.0.1:56180/c/<conversation-id>?project=<project-id>
视口:      1278×940（随窗口变化）
身份:      Antigravity/2.37.0  Chrome/152.0.7977.167  Electron/44.9.1
```

### 怎么用

已经写好脚本：`.verify\ag-probe.mjs`

```powershell
cd 'D:\AI\codex\dsh-obsidian-prism\.verify'
node ag-probe.mjs ag-probe1.json          # 结果打印到 stdout
node ag-probe.mjs ag-probe1.json out.json # 或写文件
```

探测文件是一个 JSON 数组：

```json
[
  { "name": "任意名字", "expression": "(() => ({ ... }))()" }
]
```

脚本会连到 `/c/` 那个 page target，逐个 `Runtime.evaluate`。端口可用环境变量 `AG_CDP_PORT` 覆盖。

**它目前只读不写。** 但 CDP 本身能派发点击、键盘、滚动（`Input.dispatchMouseEvent`、`Input.dispatchKeyEvent`、`Input.insertText`）。**要做交互测试就扩展这个脚本** —— 用户可以接受，明确说了「创建文件夹呀、选择绘画呀、乱七八糟的全都可以测试」。

### 端口是怎么发现的

```powershell
Get-NetTCPConnection -State Listen | ForEach-Object {
  $p = Get-Process -Id $_.OwningProcess -EA SilentlyContinue
  if ($p -and $p.ProcessName -match 'Antigravity') { "$($_.LocalAddress):$($_.LocalPort) pid=$($_.OwningProcess)" }
}
# 然后对每个端口试 http://127.0.0.1:<port>/json/version
# 56175 返回 CDP 元数据；56179 / 52012 返回 401，51938 返回 404
```

### 已确认的上游结构（2026-12-03 实测）

```html
<html data-ag-cs-style="1"
      data-ag-cs-theme="light"              <!-- dark / light -->
      data-ag-cs-palette="host"             <!-- obsidian / host / warm（默认 obsidian）-->
      data-ag-cs-light-preset="crystal"     <!-- crystal / alabaster -->
      data-ag-cs-motion="ultra"             <!-- off / subtle / standard / ultra -->
      data-ag-cs-ambient="1"                <!-- 0 / 0.35 / 0.7 / 1 -->
      data-ag-cs-dark-aura="balanced"
      data-ag-cs-dark-aura-style="prism"
      data-ag-cs-composer="on"
      data-ag-cs-home="classic"
      data-ag-cs-has-crab="1"
      data-ag-cs-win-blur="1"
      data-ag-cs-lang="zh-CN"
      data-ag-prism="1.0.9-beta.2">
```

**注意：没有 `data-ag-cs-conv-ripple` 属性**（默认 `off` 时不写）。这一条曾导致一个真 bug，见第 5 节。

输入框结构（从内到外）：

```
div.max-h-[300px]                      ← 可编辑区
div.relative[data-ag-cs-caret-host]    ← Prism 光标宿主
div.relative
div.w-full.rounded-lg
div.relative
div.surface-composer-card[data-ag-cs-prism-box][data-ag-cs-crab-anchor][data-ag-cs-prism-cv]
div.surface-composer.rounded-2xl
```

`.surface-composer-card` 实测计算样式（light）：

```css
background-image: linear-gradient(176deg, rgba(255,255,255,0.96), rgba(241,246,255,0.55));
box-shadow: rgba(255,255,255,0.94) 0 1px 0 0 inset, rgba(0,0,0,0.24) 0 8px 24px -6px;
```

会话光晕：

```html
<div class="ag-cs-conv-aura-host" data-aura-phase="idle" data-aura-sleep="1"
     aria-hidden="true" style="inset: auto 0 0 0 !important; height: 32% !important;">
  <canvas class="ag-cs-conv-glow"></canvas>
</div>
```

- 休眠时 canvas backing 是 `0×0`，把最后一帧快照成 `background-image`（base64 PNG）贴在宿主上
- 上游 `workbench/app.js:1869` 的休眠条件：`data-dormant="${isHome || state.scene === 'settings' || isM3Lab}"`

---

## 3. 两个 Harness 环境

### A. 用户的 GUI（不要动）

```
URL:  http://127.0.0.1:51451
进程: DeepSeek Harness  (Electron)
profile: %USERPROFILE%\.dsh\profiles\desktop
已装插件: dsh-obsidian-prism 0.0.1-rc.6
```

**这是用户自己在用的窗口。** 可以连 CDP 读，但**不要重启它、不要改它的状态**，除非用户明确要求。

### B. 隔离验证实例（自己随便折腾）

```powershell
$env:DSH_HOME='D:\AI\codex\dsh-obsidian-prism\.verify\home'
$env:DEEPSEEK_API_KEY='mock-key'
Set-Location 'D:\AI\codex\dsh-obsidian-prism\.verify'
dsh web --no-open --port 52380
```

- CDP 端口 **9333**，页面 `http://127.0.0.1:52380/`
- 里面已经有 mock provider（`messages-mock.mjs` :8001、`translate-mock.mjs` :8002）和历史会话
- 探测用 `.verify\eval.mjs`（读 `probe.js`，超时由 `PRISM_EVAL_TIMEOUT` 控制，默认 9000，长任务给 40000–90000）
- 通用 CDP 调用用 `.verify\cdp.mjs <method> [paramsJsonFile] [outFile]`（**端口硬编码 9333/52380**）

端口占用时：

```powershell
Stop-Process -Id (Get-NetTCPConnection -LocalPort 52380 -State Listen).OwningProcess -Force
```

---

## 4. 改代码 → 看到效果 的完整回路

```powershell
cd 'D:\AI\codex\dsh-obsidian-prism\dsh-obsidian-prism\plugin'
node build.mjs                 # esbuild + lightningcss，直接从 src 读，不吃 tsc
# 装到隔离实例
Copy-Item 'lib\*' 'D:\AI\codex\dsh-obsidian-prism\.verify\home\profiles\web\node_modules\dsh-obsidian-prism\lib' -Recurse -Force
# 重启 52380，或 CDP Page.reload
```

**要装进用户 profile 时**（pnpm 不会重装同版本，必须先改版本号）：

```powershell
# 1. 改 plugin\package.json 的 version
# 2. node build.mjs
# 3. pnpm pack --pack-destination 'D:\AI\codex\dsh-obsidian-prism\.verify\packs'
# 4. Copy-Item <tgz> "$env:USERPROFILE\.dsh\profiles\desktop\local\plugins\"
# 5. dsh plugin --profile desktop add "<那个 tgz 的绝对路径>"
# 6. 用户重启 GUI
```

`plugin\lib` 是构建产物、已 gitignore。CSS 改动只需要 `node build.mjs`，不需要 `tsc`。

---

## 5. 已经踩过的坑（照着躲）

### 光晕被错误的开关关掉（本轮修的真 bug）

`conv-aura-controller.ts` 曾把 32% 光晕绑到 `convRipple` 上：

```ts
if (!this.config.enabled || this.config.convRipple === 'off' || ...) return false
```

`convRipple` 默认 `off`，乘数表 `off: 0` → 宿主从不挂载。**上游根本不这么判定**（见第 2 节）。已修为只看 `enabled` 与 `ambientMul > 0`，强度由 `ambientMul` + `darkAura` 决定。

**教训**：看到「配置开着却没效果」，先去读上游对应元素的真实条件，不要从本仓代码反推语义。

### `pnpm` 不会重装同版本

必须 bump `plugin\package.json` 的 version，否则 `dsh plugin add` 什么都不做。

### `npx tsc -b` 的增量缓存会藏住已有错误

用 `--force` 才看得全。且 `pnpm run typecheck --filter <pkg>` **不支持**，会报 `TS5083`。单包用 `npx tsc -b packages/client/ui-prism`。

### 那 5 个单元测试失败是**既有**的

```
packages/client/ui-prism/tests/engines-conditional.client.spec.ts   (3)
packages/client/ui-prism/tests/engines-observation.client.spec.ts   (2)
```

报 `expected "observe" to not be called at all, but actually been called 1 times`。**已用 `git stash` 验证过是基线就红的。不要改测试让它变绿。** 判断是否引入回归，比的是「还是不是这 5 个」：

```powershell
pnpm run test:prism:unit    # 期望 5 failed / 1109 passed / 106 files
```

⚠️ 不要用 `npx vitest run packages/client/ui-prism/tests` —— 那是另一套配置，会报 30 failed，不是回归。

### 背景标签页会把 rAF 掐到 1 帧/600ms

任何测帧率的实验，先 `Page.bringToFront`。

### `Emulation.setEmulatedMedia` 只影响设置它的那条 CDP 连接

换一条连接读 Prism 的 CSS 变量会拿到浅色值，即使刚才按深色截过图。要验证主题，在**同一条连接**上读。

### 定位元素只能用稳定锚点

`data-slot="<name>"`、`data-row-key`、`aria-selected`、`data-ag-cs-*`、`data-phase`。

**类名是 CSS Modules 哈希**（如 `wtg9ga_root`、`mP3x-q_sidebarCol`），每次构建都变，绝不能当选择器。但**读它们做诊断可以**——宿主侧栏就是 `mP3x-q_sidebarCol`（`rgb(232,238,246)`）被 `wtg9ga_root`（`rgb(255,255,255)`）盖住。

### 不要用整幅像素统计当判据

试过三条路线，全部失败：

1. **整幅对整幅** —— 宿主近黑底占 65%，Prism 只覆盖 34.83%，比例测的是屏幕不是表面
2. **Prism 自有像素 vs 上游整幅** —— 局部对全局，且上游没有 Prism-off 对照图，拿不到「自有像素」集合
3. **裁上游窗口** —— 渐变背景 + 圆角 + 投影让边界检测给出 `(244, 0, 2398, 1349)`，上下贴边，不可用

**低对比度大面积渐变（比如那层光晕）在整幅 p05/p95 上几乎不动。** 并排目视一眼就能看到，统计却测不到。

**像素级复刻的正确姿势**：找一个确定的区域（比如输入框卡片本身、侧栏某一列），**两边同尺寸、同 palette、同设置**，逐像素比。

### 其他

- `.NET` 的 `File.ReadAllText`/`WriteAllText` 相对路径按进程 CWD 解析 —— 传绝对路径
- `git commit -m $m1` 里 `$m1` 未赋值会静默不提交 —— 提交后 `git log --oneline -1` 确认
- String `.Replace` 带 `\r\n` 字面量会静默失败 —— 用 `edit` 工具
- `EADDRINUSE 52380` 用第 3 节的 `Stop-Process` 处理

---

## 6. 门禁

改完必须全绿（或至少与基线一致）：

```powershell
cd 'D:\AI\codex\dsh-obsidian-prism\dsh-obsidian-prism'
pnpm run doc-sync                                   # 28 gates
pnpm run hygiene                                    # 13 gates
node scripts/verify-prism-parity.mjs                # 12 assertions
pnpm run test:prism:unit                            # 5 failed / 1109 passed（基线）
```

---

## 7. 文件地图

### 仓库内（`dsh-obsidian-prism\`）

| 文件 | 内容 |
|---|---|
| `PRISM-CONV-AURA-FIX.zh.md` | 光晕 bug 的根因与修复（本轮最重要） |
| `PRISM-PIXEL-OWNERSHIP.zh.md` | Prism 覆盖 34.83% 像素的测量 |
| `PRISM-PHASE5-*` | 视觉对等的四次尝试与被推翻的结论 |
| `PRISM-VISUAL-PARITY-CRITERIA.zh.md` | 四条判据（**像素级复刻时代已不够用**） |
| `PRISM-GOAL-ASSESSMENT.zh.md` | 八阶段逐条判定 |
| `CONTINUATION.md` | 旧交接（历史归档） |
| `PRISM-LICENSE-BOUNDARY.zh.md` | GPL/MIT 边界 |
| `packages/client/ui-prism/src/client/styles/prism-core.css` | **全部视觉样式**，2467 行 |
| `packages/client/ui-prism/src/client/runtime/conv-aura-controller.ts` | 会话光晕（592 行） |
| `packages/client/ui-prism/src/client/runtime/prism-rim-canvas.ts` | 输入框边框光（341 行，上游 `prism-rim-canvas.js` 是 674 行） |
| `packages/client/ui-prism/src/client/runtime/crystal-prism-bar.ts` | 水晶条（50.5KB） |
| `packages/client/ui-prism/src/shared/schema.ts` | 全部设置项与默认值 |

### 工作区（`.verify\`）

| 脚本 | 用途 |
|---|---|
| **`ag-probe.mjs`** | **读 Antigravity（CDP 56175）** |
| `eval.mjs` | 读隔离实例（读 `probe.js`） |
| `cdp.mjs` | 通用 CDP 调用（9333） |
| `shot-1440.mjs` / `shot-dark.mjs` | 1440×810 截图 |
| `prism-diff.mjs` | Prism on/off 差分截图 |
| `parity-themes.py` / `parity-whole.py` | 上游对照统计（**已证明不可用**） |
| `sidebyside.py` / `sizes.py` / `conv.py` | 并排与尺寸工具 |
| `messages-mock.mjs` / `translate-mock.mjs` | mock provider |

---

## 8. 起点建议

1. **先跑通链路**：`node ag-probe.mjs ag-probe1.json` 能读到 Antigravity；`eval.mjs` 能读到 52380
2. **建同尺寸对照**：把隔离实例视口设成和 Antigravity 一样（`Emulation.setDeviceMetricsOverride` 1278×940），两边同 palette（上游默认 `obsidian`，Antigravity 现在是 `host`，**要统一**）、同 theme、同 motion
3. **逐元素比**：从 `.surface-composer-card` 开始 —— 它的 `background-image`、`box-shadow`、`border-radius`、padding 全部可以两边读到计算值，直接对照
4. **再比像素**：同尺寸截图，用确定的裁剪区域（卡片本体、侧栏行）做逐像素差
5. **交互测试**：扩展 `ag-probe.mjs` 支持 `Input.dispatchMouseEvent` / `Input.insertText`，在上游真机里创建文件夹、切换会话、开设置、hover 按钮，记录每步的 DOM/CSS 与像素变化，然后在 Harness 里复现同一序列

---

## 9. 不要做的事

- **不要往这个仓库塞 Harness 源码**。它是插件仓库。
- **不要重启用户正在用的 Antigravity**（它会丢状态）。用 CDP 读/点，不要 kill。
- **不要重启用户的 GUI（51451）**，除非用户要求。
- **不要为了让测试变绿去改测试**。
- **不要用整幅像素统计下结论**（见第 5 节）。
- **不要用类名哈希做选择器**。
- 上游 `obsidian-prism\` 是 **GPL-3.0-only**。搬运代码前先读 `PRISM-LICENSE-BOUNDARY.zh.md`。
