# 提示词：对 Antigravity 做像素级复刻

把下面整段（从「你是接手者」到末尾）复制给另一个 AI。

---

你是接手者。你在一台 Windows 机器上，接手一个已经在进行中的项目，**不要问我要背景，先读文件**。

## 第一步：读这两份，不要跳过

```
D:\AI\codex\dsh-obsidian-prism\dsh-obsidian-prism\HANDOFF-PIXEL-PARITY.zh.md
D:\AI\codex\dsh-obsidian-prism\dsh-obsidian-prism\PRISM-CONV-AURA-FIX.zh.md
```

第一份是完整交接：项目是什么、三个运行环境、Antigravity 的 CDP 通道怎么用、七个已踩过的坑、门禁命令、文件地图。第二份是最近修掉的一个真 bug 的根因分析，能让你明白这类问题的典型形态。

读完再动手。**不要凭猜测行动**——这个项目里已经有五条被推翻的判断，全部来自「看到一个现象就急着定性，没先核对对方那一侧的事实」。

## 项目是什么

`dsh-obsidian-prism` 是一个 **DSH 插件**（不是 Harness 源码仓，绝对不要往里面塞 Harness 本体），把 Antigravity 编辑器里的「Obsidian Prism」视觉语言移植到 DeepSeek Harness 的 Web GUI。

- 插件仓库：`D:\AI\codex\dsh-obsidian-prism\dsh-obsidian-prism\`（git，`main`）
- 工作区：`D:\AI\codex\dsh-obsidian-prism\`（不是 git，放验证脚本 `.verify\` 和上游参考 `obsidian-prism\`）
- 宿主：外部安装的官方 `@deepseek-ai/dsh@0.2.2-rc.5`

## 你要做的事

**把「视觉对等」升级为「像素级复刻」。**

之前的验收标准是四条主观判据（光学语言可识别、参数忠实、交互一致、差异可解释）。现在不够了。新标准是：**同一个元素、同样的视口尺寸、同样的设置，两边的计算样式和渲染像素要能对上，对不上的每一处都要给出原因。**

具体做法：

1. **建立可比对的环境**。把隔离实例的视口调成和 Antigravity 一样（`Emulation.setDeviceMetricsOverride`，先读 Antigravity 实际是多少），两边统一 `palette`、`theme`、`motion`、`light-preset`。注意 Antigravity 现在跑的是 `palette=host`（它自己的设置），而上游默认是 `obsidian` 且和本仓默认一致——**要比默认值就先都切回默认**。

2. **逐元素对照计算样式**。从输入框卡片 `.surface-composer-card` 开始，把 `background-image`、`box-shadow`、`border-radius`、`padding`、`font-size` 这些两边都读出来，列成对照表。交接文档第 2 节已经给了上游的实测值，你可以直接验。

3. **再做像素比对**。同尺寸截图，用**确定的裁剪区域**（卡片本体、侧栏某一行），不要用整幅——交接文档第 5 节解释了为什么整幅统计会骗人。

4. **交互也要测**。这是新开放的权限：Antigravity 通过 CDP 可以被**真实点击**。

## 你可以对 Antigravity 做什么

它就在这台机器上运行着，Electron 应用，界面是真实网页，CDP 端口 **`127.0.0.1:56175`**，页面 `https://127.0.0.1:56180/c/<id>?project=<id>`。

已有脚本 `.verify\ag-probe.mjs` 只读。**你要把它扩展到能写**：

- `Input.dispatchMouseEvent`（点击、hover）
- `Input.dispatchKeyEvent` + `Input.insertText`（输入文字）
- `Input.dispatchMouseEvent` 的 `mouseWheel`（滚动）
- 必要时 `Runtime.evaluate` 触发元素 `.click()`

**可以测的东西包括但不限于**：创建文件夹、新建会话、切换会话、选中会话、打开设置面板、逐个翻设置项、hover 每个按钮、输入文字看光标与边框光、发送消息、切换主题、改 palette、拖拽面板、滚动列表。

**唯一红线：不要 kill 或重启 Antigravity 进程**（pid 会变，用户在同时用它）。用 CDP 操作它，不要动进程。

同样不要重启用户的 Harness GUI（`http://127.0.0.1:51451`，`desktop` profile）。要折腾就在隔离实例（`DSH_HOME=.verify\home`，端口 52380）里折腾。

## 工作方式

- **中文回复**，代码/路径/标识符保持原样。
- **自己决断**，不要每步问我。遇到不确定的，先读代码和实测，不要猜。
- **改完必须验证**：`pnpm run doc-sync`（28 gates）、`node scripts/verify-prism-parity.mjs`（12 断言）、`pnpm run test:prism:unit`（期望 `5 failed / 1109 passed`，那 5 个是基线就红的，**不要修它们**）。
- **每处改动都要有实测证据**，不接受「应该可以」。
- 要装进用户 profile 时：改 `plugin\package.json` 版本号 → `node build.mjs` → `pnpm pack` → `dsh plugin --profile desktop add <tgz>`。`pnpm` 不会重装同版本。

## 已知的高价值线索

这几个方向还没做透，你可以从这里切入：

1. **`prism-rim-canvas.ts` 只有 341 行，上游 `prism-rim-canvas.js` 是 674 行**。少了一半。读上游那 674 行，看缺的是什么。
2. **`.ag-v2-habitat-frame` 在 CSS 里有一整套光晕样式**（`--ag-habitat-halo-core/mid/edge`、`data-habitat-light` 的 warm/prism 两套配色），但**整个仓库没有任何代码创建这个元素**。上游那排像素小动物（螃蟹、章鱼、猫）就住在这个帧里。查上游 `data-ag-cs-has-crab` 和 `data-ag-cs-crab-anchor` 是怎么用的。
3. **`palette=host` 在 Harness 里取不到色**：Antigravity 的 `--dsw-accent` 一类变量是空的。如果用户想用 host 调色板，这条链是断的。
4. **上游有独立的字符矩阵波纹 canvas**（`ag-cs-ripple-canvas`），受 `convRipple` 控制，和 32% 光晕是两个东西。本仓可能只有后者。

## 起点

先跑这三条，确认链路通：

```powershell
cd 'D:\AI\codex\dsh-obsidian-prism\.verify'
node ag-probe.mjs ag-probe1.json          # 能读到 Antigravity 的 DOM
node eval.mjs                             # 能读到 52380（需先启动隔离实例）
node cdp.mjs Runtime.evaluate empty.json  # 通用调用
```

然后建对照表，从 `.surface-composer-card` 开始。

我期待你交回的是：**一份逐元素的样式对照表、若干张同尺寸同设置的对照截图、以及一份「哪些对上了、哪些没对上、没对上的原因」的清单**。不是一份「已完成」的声明。

---

## 附：启动隔离实例

```powershell
$env:DSH_HOME='D:\AI\codex\dsh-obsidian-prism\.verify\home'
$env:DEEPSEEK_API_KEY='mock-key'
Set-Location 'D:\AI\codex\dsh-obsidian-prism\.verify'
dsh web --no-open --port 52380
```

端口占用：`Stop-Process -Id (Get-NetTCPConnection -LocalPort 52380 -State Listen).OwningProcess -Force`
