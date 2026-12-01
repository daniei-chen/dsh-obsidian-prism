# DSH Prism

[English](README.harness.md) | 中文

**DSH Prism** 将 [@RMvdesi](https://github.com/RMvdesi) 的 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) 主题适配到原生 **DeepSeek Harness**（`dsh`）Web 工作区。[主题包](packages/client/ui-prism/README.zh.md) 提供光学材质、配色、动效与鲸鱼伙伴；Harness 保留侧栏、导航、设置、会话、输入框和权限控件。随附本地模拟在 `127.0.0.1` 运行，无需 API Key。

> **独立开发基线**：遵循 [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.zh.md)，**DSH Prism** 是社区适配，并非 DeepSeek AI 或 `@RMvdesi` / Obsidian Prism 的官方发布版。npm 发布保持禁用（`ui-prism` 维持 `"private": true`）。当前核验结果与剩余工作记录于[验收计划](PRISM-PLAN.md)；源码不代表稳定版本声明。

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

### 真实 DeepSeek API（从源码运行）

通过本地环境变量、本地 `.env` 或 **设置 → 模型** 配置 API Key，然后启动已构建工作区：

```sh
pnpm install
pnpm run build
pnpm dsh --profile web
```

不要将凭据提交到版本库。模拟演示不能验证真实服务商行为。详见 [模型提供方指南](docs/user/guide/providers.zh.md)。

## Prism Studio 核心亮点（`@deepseek-ai/dsh-client-ui-prism`）

- **四套核心配色 + 跟随宿主与五档强调色**：支持 `深空黑曜`（`obsidian`）、`暖炭玄岩`（`warm`）、`白昼冷晶`（`crystal`）、`暖白画册`（`alabaster`）与 `跟随宿主`（`host`），搭配启动前防闪白注入、5 档强调色（`follow`、`cobalt`、`iris`、`amber`、`mono`）、Smoked Obsidian 烟熏切面与五级 `CSS.highlights` 水墨流式淡入。
- **DeepSeek 鲸鱼品牌与 `Deepy` 伙伴**：DeepSeek 鲸鱼棱镜徽标及可交互 `Deepy` 像素鲸鱼桌面伙伴（`whale` / `off`，零螃蟹/Clawd 素材）。
- **着色器、遥测与模型控制**：可选且可关闭的 Home Studio 仪表盘（`概览`、`模型`、`配额`）、空闲休眠的 WebGL2/2D ASCII 矩阵波纹、会话光晕，以及原生上下文浮窗内的水试管。有模型元数据时使用真实容量；配额需要明确提供者。可选模型徽标、晶体推理控件和周期表选模器保留原生模型选择。
- **工作台、网关与 9 语种国际化**：`/btw` 右键菜单（`Shift+右键` 呼出原生菜单）、行内 Diff、Omni 链接/文件侧栏检视台、思考转译器、幽灵提示词补全和壁纸 Beta（默认关闭）、阻尼弹簧动效、脱敏 JSON 备份，以及 9 语种 UI 与宿主 `zh-CN` 汉化。可选翻译会按插件文档所述发起外部请求。

完整配置与能力说明请参见 [`packages/client/ui-prism/README.zh.md`](packages/client/ui-prism/README.zh.md)。

## 文档与治理规范

- **插件文档**：[`packages/client/ui-prism/README.zh.md`](packages/client/ui-prism/README.zh.md)
- **开发与架构**：[开发指南](docs/development.zh.md)、[架构文档](docs/architecture.zh.md) 与 [AGENTS.md](AGENTS.md)
- **安全与变更记录**：[`SECURITY.md`](SECURITY.md) 与 [`CHANGELOG.md`](CHANGELOG.md)
- **贡献与品牌规范**：[`CONTRIBUTING.md`](CONTRIBUTING.zh.md) 与 [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.zh.md)

## 许可证与署名说明

- **许可证**：Prism 适配与组合衍生版本使用 [`GPL-3.0-only`](LICENSE)，原作者署名保留于 [`packages/client/ui-prism/NOTICE`](packages/client/ui-prism/NOTICE)。随附 Harness 源码保留其 [`MIT 声明`](LICENSE.harness)；第三方组件保留各自声明。
- **法律声明**：仓库级归属说明见 [`NOTICE`](NOTICE)，工作区第三方依赖许可证见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
