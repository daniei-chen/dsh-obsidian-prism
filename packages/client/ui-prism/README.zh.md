# @deepseek-ai/dsh-client-ui-prism

[English](README.md) | 中文

面向 DeepSeek Harness 的光学 UI、可视化遥测与工作台增强插件——基于 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)（原作者 [@RMvdesi](https://github.com/RMvdesi)）打造的 Cordis 双半区移植版，围绕 DeepSeek 鲸鱼品牌形象完成适配改造，并彻底移除所有非鲸鱼宠物素材。

> **非官方声明**：本包为遵循 [`BRAND_GUIDELINES.md`](../../../BRAND_GUIDELINES.zh.md) 在 DeepSeek Harness 基础上构建的独立社区移植版本，并非 DeepSeek AI 或 `@RMvdesi` / Obsidian Prism 的官方发布版。

## 激活与快速开始

`@deepseek-ai/dsh-client-ui-prism` 已通过 [`packages/bundle/web-app/cordis.patch.yml`](../../bundle/web-app/cordis.patch.yml) 直接编入 `@deepseek-ai/dsh-web-app`（声明 `dsh.client`、`platform: "web"` 与 `immediately: true`）。请勿对该包执行 `dsh plugin add`；在仓库根目录完成构建后，可直接启动无密钥离线模拟或连接真实 DeepSeek Web UI：

```sh
pnpm install
pnpm run build

# Keyless 127.0.0.1 offline simulation (http://127.0.0.1:3080, isolated .dsh-mock home)
pnpm run dev:mock

# Or live DeepSeek API mode
DEEPSEEK_API_KEY=your_api_key pnpm dsh web
```

进入 Web UI 后，打开 **设置 → Prism**（或点击侧栏底部快捷切换器）即可自定义配色、场景预设、鲸鱼伙伴与工作台模块，也可导入 [`config.example.json`](./config.example.json)。

## 已实现能力

| 模块领域 | 已实现行为 | 配置键 / 核心模块 |
| :--- | :--- | :--- |
| **配色与跟随宿主** | 4 套配色（`obsidian`、`warm`、`crystal`、`alabaster`）+ `host` 系统同步，配套启动前防闪白注入 | `palette`、`lightPreset`、`src/host/preboot.ts` |
| **强调色与光学表面** | 5 档强调色（`follow`、`cobalt`、`iris`、`amber`、`mono`）、3 档圆角（`sharp`、`balanced`、`soft`）、Smoked Obsidian 切面与五级 `CSS.highlights` 水墨流式淡入 | `accentTone`、`cornerStyle`、`ambientIntensity`、`darkAura`、`darkAuraStyle` |
| **DeepSeek 鲸鱼与 Deepy** | DeepSeek 鲸鱼棱镜徽标 + 可交互 `Deepy` 像素鲸鱼伙伴（`whale` / `off`，支持拖拽、抚摸、喷水及休眠/流式状态；零螃蟹素材） | `mascot`、`logoInk`、`src/client/runtime/whale-rig.ts`、`WhaleCastingStage.tsx` |
| **Home Studio 与着色器** | Home Studio 仪表盘（`概览`、`模型`、`配额`）、WebGL2/2D ASCII 矩阵波纹（空闲 `0fps` 休眠）与 32% 地平线余晖 | `homeLayout`、`homeRipple`、`convRipple`、`PrismHomeStudio.tsx` |
| **512K 遥测与控制** | 512K 物理水柱试管（`Vial` / `Bar`、`compact` / `both`）、模型星标、切工水晶条、推理等级滑块与 `420ms` 长按 3D 元素周期表选模器 | `telemetryModule`、`telemetryQuotaMode`、`effortSliderModule`、`effortMemory`、`periodicModelPicker` |
| **工作台与 Omni** | `/btw` 右键菜单（`Shift+右键` 呼出原生菜单）、行内 Diff 卡片、Omni 裸链接/本地文件侧栏检视台、吸顶/可折叠长代码块（`>= 48` 行）、右侧导轨大纲 | `contextMenu`、`omniModule`、`linkTarget`、`sidebarRestyle`、`sidebarCompact`、`sidebarNavFold` |
| **AI 与 Beta 模块** | 思考转译器（`off` / `machine` / `ai`，`immersive` / `bilingual`）、幽灵提示词补全、自定义壁纸 Beta、侧栏 Chat 对话模式 Beta（默认关闭） | `thoughtTranslate`、`thoughtTrigger`、`thoughtView`、`sidebarStudio` |
| **动效与 9 语种国际化** | 4 档二阶阻尼弹簧动效引擎（`off`、`subtle`、`standard`、`ultra`）+ 3 档场景预设（`ultra`、`focus`、`eco`）、21 个微动图标、9 语种 UI + 宿主 `zh-CN` 汉化 | `motionLevel`、`targetFps`、`language`、`hostLocalization`、`src/shared/i18n.ts` |

## 快捷键、斜杠指令与配置

- **键盘快捷键**：`Alt+ArrowUp` / `Alt+ArrowDown` 在对话轮次间快速跳转；`Shift+Right-Click` 绕过 Prism `/btw` 菜单直接呼出浏览器原生右键菜单；`Tab` 采纳幽灵提示词补全；在模型选择器上长按 `420ms` 打开 3D 元素周期表选模器。
- **斜杠指令**：`/btw` 从右键菜单发起基于上下文的侧边追问；`/compact`、`/plan`、`/learn` 与 `/grill-me` 将预设指令填入输入框。
- **54 键 Schema 与脱敏备份**：[`src/shared/schema.ts`](./src/shared/schema.ts) 在持久化的 `ui-prism` 命名空间下注册了 54 项标准配置键及 `enabled` 总开关，支持自动脱敏的 JSON 导入导出（`obsidian-prism-config-v1`）与 [`config.example.json`](./config.example.json)。

## 宿主网关与安全边界

- **纯回环 `/prism-api/*` 隔离**：[`src/host/prism-gateway.ts`](./src/host/prism-gateway.ts) 仅为本机回环请求（校验 `Host`、非跨站 `sec-fetch-site` 与同源 `Origin`）提供 `inline-diff`、`omni/*`、`thought/rpc`、`suggester/rpc`、`wallpaper/*` 与 `studio/rpc` 接口，并强制验证每次启动随机生成的 64 位十六进制 `X-Prism-Token`（Omni HTML 沙盒另采用目录作用域 HMAC-SHA256 令牌）。
- **路径与 SSRF 加固**：关于 `realpath`/UNC/符号链接/`.git` 阻断、思考转译 SSRF 防护与 `0o600` 凭据存储以及壁纸文件魔数校验，请参见 [`SECURITY.md`](./SECURITY.md)。

## 架构、许可证与署名

- **Cordis 双半区设计**：[`src/index.ts`](./src/index.ts) 负责注册宿主侧 `ui-prism` 设置作用域、`/prism-api/*` 网关及 `webserver/index-inject` 启动前防闪白注入；[`src/client/index.ts`](./src/client/index.ts) 纯在浏览器端运行，通过 `ctx.theme`、`ctx.slots`、`ctx.settingsScope` 与 `ctx.locale` 与宿主协同。
- **`GPL-3.0-only` 与第 7 条署名义务**：本包依据 [`GPL-3.0-only`](./LICENSE) 授权开源，并在 [`NOTICE`](./NOTICE) 中保留第 7 条必需的署名及修改日志，在 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) 中保留上游 MIT 声明，版本记录见 [`CHANGELOG.md`](./CHANGELOG.md)，贡献规范见 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。移植自 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)（原作者 [@RMvdesi](https://github.com/RMvdesi)）。

## 模型体验

无。本包仅负责浏览器端光学主题、遥测 HUD 与客户端工作台交互增强；没有任何内容会修改或进入模型提供方请求。

#### KV Cache 影响

无；本包既不组装也不修改提供方提示词、前缀或工具 Schema。

## 已知限制与暂缓事项

- **Beta 模块默认关闭**：侧栏 Chat 对话模式（`sidebarStudio: "off"`）与自定义壁纸仍属于默认关闭的 Beta 可选能力，以保持零后台资源占用。
- **思考转译 AI 润色端点**：内置 `machine` 机器翻译可离线开箱即用，而 `ai` 流式润色模式需要用户自行配置本地（Ollama/LM Studio/vLLM）或外部 OpenAI 兼容接口。
- **本地交付定位**：遵循项目禁止对外发布的约束，[`package.json`](./package.json) 保持 `"private": true`，未配置 `publishConfig` 或外部 npm 发布目标。
