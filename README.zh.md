# DSH Prism

[English](README.md) | 中文

**DSH Prism** 是基于 **DeepSeek Harness**（`dsh`）构建的开源本地桌面智能体工作台发行版，集成了 [`@deepseek-ai/dsh-client-ui-prism`](packages/client/ui-prism/README.zh.md) 光学 UI 与工作台增强套件（移植自 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)，原作者 [@RMvdesi](https://github.com/RMvdesi)）、DeepSeek 鲸鱼品牌视觉适配（零螃蟹/Clawd 素材），以及无需 API Key 即可开箱运行的 `127.0.0.1` 本地离线模拟栈。

> **非官方声明与本地运行约束**：遵循 [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.zh.md)，**DSH Prism** 为基于 DeepSeek Harness 构建的独立社区衍生版本，并非 DeepSeek AI 或 `@RMvdesi` / Obsidian Prism 的官方发布版。按照禁止对外发布约束，仓库保持本地交付定位（`ui-prism` 维持 `"private": true` 且禁用外部发布）。

<a id="run"></a>

## 运行

### 离线本地演示（`pnpm run dev:mock`，免密钥）

无需外部 API Key，也不触碰真实 `~/.dsh` 目录，即可在 `127.0.0.1` 完整体验 Web UI、Prism Studio 与流式思考/Markdown/工具调用模拟：

```sh
pnpm install
pnpm run build
pnpm run dev:mock
```

默认情况下，`dev:mock` 会初始化隔离的 `.dsh-mock` 目录，在 `127.0.0.1` 启动本地交互式模拟 LLM 与搜索服务，并打开 `http://127.0.0.1:3080`。可传入 `-- --no-open --port 3080 --reset` 自定义端口或重置模拟状态。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

<a id="run-from-source"></a>

### 生产环境 DeepSeek API（从源码运行）

使用真实 DeepSeek API Key 从已构建工作区启动：

```sh
pnpm install
pnpm run build
DEEPSEEK_API_KEY=your_api_key pnpm dsh web
```

你也可以通过 `.env`、环境变量或 Web UI 内的 **设置 → 模型** 配置 API Key。详见 [模型提供方指南](docs/user/guide/providers.zh.md)。

## Prism Studio 核心亮点（`@deepseek-ai/dsh-client-ui-prism`）

- **四套核心配色 + 跟随宿主与五档强调色**：支持 `深空黑曜`（`obsidian`）、`暖炭玄岩`（`warm`）、`白昼冷晶`（`crystal`）、`暖白画册`（`alabaster`）与 `跟随宿主`（`host`），搭配启动前防闪白注入、5 档强调色（`follow`、`cobalt`、`iris`、`amber`、`mono`）、Smoked Obsidian 烟熏切面与五级 `CSS.highlights` 水墨流式淡入。
- **DeepSeek 鲸鱼品牌与 `Deepy` 伙伴**：DeepSeek 鲸鱼棱镜徽标及可交互 `Deepy` 像素鲸鱼桌面伙伴（`whale` / `off`，零螃蟹/Clawd 素材）。
- **着色器、遥测与模型控制**：Home Studio 仪表盘（`概览`、`模型`、`配额`）、WebGL2/2D ASCII 矩阵波纹（空闲 `0fps` 休眠）、32% 地平线余晖、512K 物理水柱试管 HUD、模型星标、切工水晶条、推理等级滑块与 `420ms` 长按 3D 元素周期表选模器。
- **工作台、网关与 9 语种国际化**：`/btw` 右键菜单（`Shift+右键` 呼出原生菜单）、行内 Diff、Omni 链接/文件侧栏检视台、思考转译器、幽灵提示词补全、自定义壁纸与侧栏 Chat 对话 Beta（默认关闭）、4 档阻尼弹簧动效引擎 + 21 个微动图标、54 键 Schema + 脱敏 JSON 备份，以及 9 语种 UI 与宿主 `zh-CN` 汉化。

完整配置与能力说明请参见 [`packages/client/ui-prism/README.zh.md`](packages/client/ui-prism/README.zh.md)。

## 文档与治理规范

- **插件文档**：[`packages/client/ui-prism/README.zh.md`](packages/client/ui-prism/README.zh.md)
- **开发与架构**：[开发指南](docs/development.zh.md)、[架构文档](docs/architecture.zh.md) 与 [AGENTS.md](AGENTS.md)
- **安全与变更记录**：[`SECURITY.md`](SECURITY.md) 与 [`CHANGELOG.md`](CHANGELOG.md)
- **贡献与品牌规范**：[`CONTRIBUTING.md`](CONTRIBUTING.zh.md) 与 [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.zh.md)

## 许可证与署名说明

- **双许可证结构**：DeepSeek Harness 宿主、CLI 与基础工作区包采用 [`MIT`](LICENSE) 许可证；[`@deepseek-ai/dsh-client-ui-prism`](packages/client/ui-prism/README.zh.md) 采用 [`GPL-3.0-only`](packages/client/ui-prism/LICENSE) 许可证，并在 [`packages/client/ui-prism/NOTICE`](packages/client/ui-prism/NOTICE) 中保留第 7 条署名声明。
- **法律声明**：仓库级归属说明见 [`NOTICE`](NOTICE)，工作区第三方依赖许可证见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
