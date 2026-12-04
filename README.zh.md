<div align="center">

# DSH Obsidian Prism

[English](README.md) | 中文

**地平线光效、像素伙伴与原生对话体验。**

[下载 v0.0.1](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.1) · [安装](#run) · [功能](#highlights) · [源码运行](#run-from-source)

**v0.0.1 · Harness 插件 · GPL-3.0-only**

</div>

![Prism 新会话，居中标题、像素伙伴和底部光效](docs/assets/readme/prism-home.jpg)

*DeepSeek Harness 实际界面，使用隔离的本地演示配置。*

<a id="highlights"></a>

## 功能一览

| | 在 Harness 中体验 |
| --- | --- |
| **光效与伙伴** | 新会话保留字符波纹和地平线光效。发送后用柔和的光衬托对话。切换会话时，伙伴保留位置和叠放状态。 |
| **专注对话** | 浅灰项目栏、白色阅读区和留有底边距的输入框。用左侧圆点跳转轮次，从右上角菜单查看轨迹和统计。 |
| **模型和用量** | 打开模型菜单即显示当前服务商的模型和推理档位。输入框内可分别查看生成速度、缓存命中率和上下文用量。 |
| **原生工具** | Harness 管理项目、访问模式和右侧工具。已启用的自动授权审查可以从输入框选择。 |

![Prism 对话界面，项目导航、轮次圆点和行内用量](docs/assets/readme/prism-chat.jpg)

| 模型与推理 | 清晰的数据卡片 | 紧凑的原生操作 |
| :---: | :---: | :---: |
| ![当前服务商模型与推理滑块](docs/assets/readme/prism-models.jpg) | ![缓存命中率与实际 Token 统计](docs/assets/readme/prism-cache.jpg) | ![纯白、跟随语言的添加菜单](docs/assets/readme/prism-add.jpg) |

<a id="run"></a>

## 安装与升级

1. 在 Harness 的 **插件 → 添加插件** 中输入 `v0.0.1` 的 `.tgz` 下载地址，或选取已下载的本地文件。目标宿主为 Harness `0.2.2-rc.5`。 [下载插件](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.1/dsh-obsidian-prism-0.0.1.tgz)
2. 启用 **Prism 主题**，进入 **设置 → Prism 主题** 调整配色、动效和伙伴。
3. 在 **插件 → Prism 主题** 或 **设置 → Prism 主题** 查看更新。页面会检查公开发布包，发现新版后可点击 **安装更新** 原地升级。 [安装与兼容性](plugin/README.zh.md)

<a id="run-from-source"></a>

## 从源码运行

使用 Node.js 24 或工作区声明的受支持版本，以及 pnpm 11.7.0。 [工作区版本要求](package.json)

```sh
git clone https://github.com/daniei-chen/dsh-obsidian-prism.git
cd dsh-obsidian-prism
pnpm install --frozen-lockfile
pnpm run build
pnpm run dev:mock
```

模拟应用默认运行在 `http://127.0.0.1:3080`，使用模拟回复，无需 API Key。真实服务商的配置方法见 [Harness guide](README.harness.md) / [中文](README.harness.zh.md)。

进入 **设置 → Prism 棱镜** 调整主题。 [设置预览](docs/assets/readme/settings.png)点击输入区的模型按钮可打开 Harness 模型目录。在 **外观与材质 → 首页布局模式** 选择 **Studio** 即可试用仪表盘，点击 **×** 可关闭。

<a id="cloud"></a>

## 云端开发

在云端工作区打开本仓库的 `main` 分支。如果工作区是空的，按上面的命令克隆。然后在仓库根目录按锁文件安装依赖并构建。运行 `pnpm run dev:mock --port 3080 --no-open` 启动模拟应用，在云端工作区的浏览器访问 `http://127.0.0.1:3080`，也可以私有转发 `3080` 端口。模拟服务监听工作区的回环地址，运行状态存放在 `.dsh-mock/`。

修改前先读仓库说明和 Prism 当前状态。主题源码位于 `packages/client/ui-prism`，浏览器用例与回放快照位于 `apps/web/tests`。 [仓库说明](AGENTS.md) · [Prism 当前状态](PRISM-STATUS.zh.md)

## 验证修改

```sh
pnpm run test:prism:unit
```

定向测试覆盖插件、原生输入区集成、模块加载和浏览器工厂产物。构建后可以安装 Chromium，回放 Prism 的主要浏览器场景。这些场景使用本地模拟服务，默认只读比对快照。

```sh
pnpm --filter @deepseek-ai/dsh-web-frontend exec playwright install chromium
pnpm run test:prism:unit --config vitest.web.config.ts apps/web/tests/prism-upstream-parity.e2e.ts apps/web/tests/prism-native-light-reference.e2e.ts apps/web/tests/prism-native-layout.e2e.ts
```

要使用已安装的 Chromium，可将 `DSH_E2E_BROWSER_EXECUTABLE` 设为其可执行文件路径，再跳过浏览器下载。如果测试运行器拒绝临时路径，将 `PRISM_TEST_TMP` 设为任意 Git 工作区之外的可写目录。修改应用后先重新构建，再执行回放。GitHub Actions 在 Windows 和 Linux 上运行构建、定向测试、浏览器回放及仓库覆盖率检查。Linux 还运行无密钥快照、代码检查和发布包检查。 [Prism 集成检查](https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/prism.yml)

构建后运行 `pnpm run test:prism:zoom`，验证浏览器缩放到 200% 时的键盘焦点、上下文读数和卡片位置。将 `PRISM_NATIVE_BROWSER_HEADED` 设为 `1` 可打开可见窗口。可通过 `PRISM_NATIVE_CHROMIUM_PATH` 指定支持加载未打包扩展的 Chromium。截图和测量结果保存在 `.artifacts/prism-native-context-zoom/`。

要验证打包产物，先按[保留的 Harness 工作流](.github/upstream-workflows/release.yml)完成打包，再运行 `pnpm run release:verify-packed-install --family dsh --from dist/npm --from dist/npm-vendor --from dist/npm-landlock --web-smoke`。命令把产物安装到临时目录，用 Chromium 打开安装后的 Web，检查原生 Prism 设置、Flash 模型菜单和本地模拟回复。添加 `--screenshot <path>` 可保存截图。

<a id="development-status"></a>

## 开发进度

插件按 GitHub Releases 发布，源码工作区用于开发和验证。验证命令、发行方式和宿主边界集中记录在 [Prism 当前状态](PRISM-STATUS.zh.md)。在线思考翻译使用 Google GTX。配额信息取决于服务商提供的数据。 [主题包与配置](packages/client/ui-prism/README.zh.md)

<a id="attribution-and-license"></a>

## 致谢与许可

本项目是将 **RMvdesi 的 Obsidian Prism** 适配到 **DeepSeek Harness** 的独立维护版本，不属于任一上游项目的官方发行版。

| 项目 | 与本仓库的关系 |
| --- | --- |
| [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) | 原始设计、光学效果、像素美术与宠物舞台。Copyright © 2026 RMvdesi，采用 GPL-3.0-only。固定上游版本与适配修改记录见 [NOTICE](NOTICE)。 |
| DeepSeek Harness | 提供原生应用、插件接口、模型、项目、权限与工具。保留的开发工作区遵循其 [MIT 声明](LICENSE.harness) 和 [上游指南](README.harness.md)。下载的 Prism 插件安装到现有 Harness 中运行。 |
| DSH Obsidian Prism | 本仓库维护 Harness 适配、对话布局、持续光效与宠物状态、原生统计及 GitHub 更新渠道。 |

Prism 适配及组合衍生版本采用 GPL-3.0-only。各上游组件保留各自声明。 [许可证](LICENSE) · [上游声明](NOTICE.upstream) · [主题声明](packages/client/ui-prism/NOTICE) · [第三方声明](THIRD_PARTY_NOTICES.md)
