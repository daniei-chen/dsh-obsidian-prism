# Prism 验证用 Messages mock（可复放）

## 为什么需要它

仓库自带的 `@deepseek-ai/dsh-llm-mock-server` 说的是 **OpenAI** 的 `/chat/completions`，而随附宿主里的 DeepSeek 适配器（`dsh-llm-deepseek`）说的是 **Messages** 协议：

```
const baseURL = config.baseURL ?? environment?.get('DEEPSEEK_BASE_URL')?.value ?? 'https://api.deepseek.com/anthropic'
```

实测三条路径确认了协议边界：`/v1/messages` → 404、`/messages` → 404、`/v1/chat/completions` → 401（缺 Bearer）。所以仓库自带 mock 不能直接驱动对话，`scripts/prism-messages-mock.mjs` 补的就是这一层。

## 两个必须知道的事实

1. **`DEEPSEEK_BASE_URL` 只从受信层读取**，普通进程环境变量不算。我把 `$env:DEEPSEEK_BASE_URL` 设了也没有用，请求仍走默认端点并以 404/相对路径失败。必须在 profile 的 `cordis.patch.yml` 里写 `baseURL`。
2. **未登录时模型目录仍可用**：适配器的模型目录来自配置而不是网络，所以接上 mock 后模型菜单立即有内容，无需 `/v1/models`。

## 复放步骤

```powershell
# 1. 起 mock（默认 8001；MOCK_THINKING=0 可只发正文）
node scripts/prism-messages-mock.mjs 8001

# 2. 让 profile 指向它：$DSH_HOME/profiles/<name>/cordis.patch.yml
#    - id: llm-deepseek
#      config:
#        baseURL: http://127.0.0.1:8001

# 3. 只需 apiKey 存在即通过适配器校验（mock 接受任意 token）
$env:DSH_HOME = '.verify\home'
$env:DEEPSEEK_API_KEY = 'mock-key'
.verify\node_modules\.bin\dsh.cmd web --no-open --port 52380
```

mock 返回一条 thinking 块 + 一条正文，正文里带

```
Prism probe reply: the mock Messages provider is streaming through the harness.
```

这句话本身就是证据：页面上出现它，说明响应确实流过这条本地链路，而不是被缓存或伪造。

## 已用它验证到的东西

- **模型菜单可打开**：显示「模型 DeepSeek-V4.1-Flash」「推理等级 High」。
- **推理档位是四个 `role="menuitemradio"`**（Off / Low / High / Max），不是滑条。
- **思维链渲染为折叠行**：`div[role="button"][data-disclosure-row][data-expandable][aria-expanded="false"]`，摘要文本在 `[data-disclosure-header]` 里。
- **流式对话完整链路**：消息发出、思维链正文到达、用量与速率显示（`36 tok`、`12000 tok/s`）。

## 已踩过的坑

- **点击发送会导航**，第一次 `Runtime.evaluate` 的执行上下文随之销毁，表现为「求值超时」。这看起来像渲染进程卡死，其实不是——`.verify/eval.mjs` 现在会在新会话上重试（最多 4 次，单次 9 秒）。**不要**据一次超时就断定页面冻结；先用 `Page.captureScreenshot` 交叉验证：截图也超时才说明渲染主线程真的没有让出。
- **强制非流式会得到 `STREAM_CLOSED`**（`DeepSeek Messages stream ended before message_stop`）：适配器按 SSE 解析，返回 JSON 会被判为流被提前关闭。排查时不要用「改成非流式」当隔离手段。
- **`document.execCommand('insertText')` 是可靠的写入方式**；写入后立刻读 `textContent` 可能为空，等两个 rAF 再读。
- **偶发**出现过真正的主线程冻结（发送后截图与求值同时超时），但同一条路径在后续复跑中正常完成，CPU profile 全程 `idle`。到目前为止**无法稳定复现**，因此不把它记为已确认缺陷，只记录为待观察项。

## 边界

这套 mock 只替代提供方协议行为，不调用真实模型，也不代表真实服务商的流式节奏、错误码或限流行为。它证明的是「界面在收到合法流式响应时的表现」，不能替代真实 provider 验证。
