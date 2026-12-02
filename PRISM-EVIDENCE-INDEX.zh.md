# Prism 证据索引

每一行都是**可复放**的：写下复现命令或脚本路径，以及它证明的是哪一条结论。没有对应证据的结论不在此表里。

## 一、按阶段

| 阶段 | 结论 | 证据载体 | 复放方式 |
|---|---|---|---|
| 0 基线重放 | 插件能装进官方 `0.2.2-rc.5` 并正常运行 | `PRISM-HOST-ANCHORS.zh.md` §1 | 打包 → `dsh plugin --profile web add` → 启动 |
| 1 服务面适配 | settings / webServer 注入可用，`/prism-api` 前缀注册成功 | 同上 §2 | 启动日志 + gateway 路由探测 |
| 2 私有钩子重构 | 7 个可选 chunk 走 `__ModuleLoader__`，不依赖宿主 `dsh.client.deferred` | 同上 §7.4 | 检查 `lib/client.<name>.js` 内容与 `deferredCount` 为 0 |
| 3 契约层与门禁 | `data-slot` 44 个锚点、`data-row-key`、`aria-selected` 均按宿主约定取样 | `PRISM-HOST-ANCHORS.zh.md` §3–§6 | `node scripts/verify-prism-parity.mjs` |
| 4 通道矩阵 | 16 实现 / 0 部分 / 0 未实现 / 1 不移植 | `PRISM-CHANNEL-MATRIX.zh.md` | 逐通道实测记录（见该文） |
| 5 视觉对等 | ink 1.45×、strong 12.8×（未调整） | `PRISM-VISUAL-PARITY.zh.md` | `python density.py` |
| 6 性能预算 | 滚动 P95 6.3 ms（10k 节点）；**30 分钟内存斜率 0 MB/min** | `PRISM-PERF-BUDGET.zh.md` | `node heap-soak.mjs 32` |
| 7 证据与收口 | `doc-sync` 28/28 且已进 CI | `.github/workflows/prism.yml` | `pnpm run doc-sync` |

## 二、按通道（17 项）

逐条判定与实测细节在 `PRISM-CHANNEL-MATRIX.zh.md`，此处只标出**关键证据的复放入口**：

| 通道 | 判定 | 关键证据 |
|---|---|---|
| 1–6、8、11、12、14–16 | 已实现 | 通道矩阵对应行 |
| 7 上下文计量 | 明确不移植 | 官方产物中 `conversation.input.context` 出现 0 次；`ContextMeter` 硬编码在 composer dock |
| 9 推理滑条 | 已实现 | 两级菜单实测：4 个 `menuitemradio`、`aria-valuetext="Low"`、拖动后触发按钮变为「推理等级 Max」 |
| 10 侧边栏 | 已实现 | glide pill 两个动画（`ag-cs-glide-fade` 250 ms + 弹簧 240 ms，`linear()` 峰值 1.0057）；fold「更多 (1)」→「收起」→「更多 (1)」 |
| 13 思维链翻译 | 已实现 | RPC 返回 `engine:"machine"`、DOM 容器 `cjkRatio 0.931`、无 fallback 徽标 |
| 17 设置面板 | 已实现 | `Ctrl+Alt+,` 打开设置，导航含「Prism 主题」，分区显示 `v0.0.1-rc.5` |

## 三、造数据的正确方式

侧边栏 fold、会话相关验证都需要真实会话。**唯一可靠路径**是在目标 workspace 目录下跑 headless：

```sh
cd <目标 workspace 目录>
DSH_HOME=<隔离 home> DEEPSEEK_API_KEY=... DEEPSEEK_BASE_URL=... dsh --profile headless "<task>"
```

两个必须记住的约束：会话 header 的 `cwd` 取**进程工作目录**，跑错目录就归属到别的 workspace；`workspace.json` 的 `sessionIds` **不会自动重建**，新会话要手工写进去才会被 UI 渲染。

## 四、观测能力的边界

**不要在同一轮里用 CDP 边发消息边观测。** 发送后 CDP 的 WebSocket 端点会失效：`Browser.getVersion` 同样超时（它不进页面执行 JS），而 `http://127.0.0.1:9333/json/list` 仍能响应、Chrome 主进程 CPU 正常。这是测试脚手架的限制，不是产品缺陷。

另有一条与性能采样相关：**页面内计时器在后台标签页会被节流**；即使改成 Node 侧 CDP 轮询，也要先实测单轮往返延迟再决定间隔，否则窗口不收敛。实测单轮往返中位数为 0 ms、最大 2 ms。

## 五、明确未完成

以下三项**没有**对应证据，不应被读作已完成：

- **持续交互下的内存斜率**：30 分钟空闲态已达标（0 MB/min），带交互的长时间采样未做。
- **真实 10k 消息会话的滚动**：压力测试用的是合成节点，测的是大流量滚动的布局成本，不是会话渲染器。
- **Linux 与像素级视觉对比**：全部测量在 Windows 完成；上游是 Antigravity 布局，不具备同布局像素差条件。
