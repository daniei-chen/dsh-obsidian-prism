# DSH Obsidian Prism

[English](README.md) | 中文

**为 DeepSeek Harness 打造的原生光学主题。** 在熟悉的工作台上加入光影、材质、动效和一只像素小鲸。

[快速开始](#run) · [云端开发](#cloud) · [功能一览](#highlights) · [开发进度](#development-status) · [致谢与许可](#attribution-and-license)

这是一个独立社区项目，基于 **RMvdesi 的 Obsidian Prism** 和已有的 DeepSeek Harness 移植版本。本仓库围绕 Harness 原生体验继续迭代。 [Obsidian Prism 上游](https://github.com/RMvdesi/obsidian-prism)

![Prism 首页，展示 Harness 原生工作区、输入框、地平线光效和像素小鲸](docs/assets/readme/home.png)

*首页预览来自本地模拟应用的实际运行截图。*

<a id="highlights"></a>

## 功能一览

| 功能 | 使用体验 |
| --- | --- |
| **光学主题** | 提供四套深浅外观。在 **设置 → Prism 棱镜** 中调整字体、环境光、动效和可选壁纸。 |
| **原生模型控件** | 在 Harness 模型菜单里选择 Flash、Pro 或已配置的服务商。推理档位升高时，滑条由蓝色渐变为紫色。 |
| **上下文与用量** | 打开上下文浮窗即可查看已用和剩余容量、缓存与速度。小鲸在浪峰后方轻轻向右游，浪尖标记最近一次模型采样的占用位置。需要宿主声明该上下文插槽；Harness `0.2.2-rc.5` 未声明，因此在官方宿主上由宿主自带的 dock 控件承担。 |
| **桌宠与 Home Studio** | 保留 DeepSeek 蓝色小鲸，或切换蟹、猫、龙和伙伴小队；也可在输入框上方打开可选仪表盘。桌宠沿用上游点击、长按、拖动、抛掷和叠放交互。 |
| **Harness 原生集成** | 保留熟悉的侧栏、工作区、会话布局和权限控件，通过原生设置管理 Prism。 |

| 推理强度 | 小鲸上下文视图 |
| --- | --- |
| ![原生模型菜单里的推理强度滑条](docs/assets/readme/effort-slider.png) | ![像素鲸鱼标记 43.6% 的上下文占用](docs/assets/readme/context-whale.png) |

[查看模拟应用中的小鲸游动](docs/assets/readme/context-whale-motion.gif)

<a id="run"></a>

## 安装到现有 Harness

在 [GitHub 发布页](https://github.com/daniei-chen/dsh-obsidian-prism/releases) 下载 `dsh-obsidian-prism-0.0.1-rc.4.tgz`，通过现有 Harness 的插件管理器安装。插件适配 Harness `0.2.2-rc.5`，提供独立的 **设置 → Prism 主题**；发行卡可在当前设置页检查并通过原生插件管理器安装已校验的更新。[安装与升级说明](plugin/README.zh.md)

`rc.1` 和 `rc.2` 的 ZIP 属于独立应用实测包。接入现有应用请使用 `rc.4` 插件压缩包。从本地文件或 GitHub tarball 安装时，可直接在发行卡安装下一版已校验压缩包；该安装来源不提供 npm 版本发现。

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

修改前先读仓库说明和验收计划。主题源码位于 `packages/client/ui-prism`，浏览器用例与回放快照位于 `apps/web/tests`。 [仓库说明](AGENTS.md) · [项目交接](CONTINUATION.md) · [验收计划](PRISM-PLAN.md)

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

当前为持续维护的源码预览。验收计划记录已验证的功能，以及浏览器与平台覆盖、上游视觉比对和真实服务商验证等后续工作。在线思考翻译使用 Google GTX。配额信息取决于服务商提供的数据。 [验收计划](PRISM-PLAN.md) · [主题包与配置](packages/client/ui-prism/README.zh.md)

<a id="attribution-and-license"></a>

## 致谢与许可

原始设计与实现由 RMvdesi 创作，Copyright © 2026。本版本将原主题适配到 DeepSeek Harness，并在这里持续进行独立开发。 [Obsidian Prism 上游](https://github.com/RMvdesi/obsidian-prism) · [上游声明](NOTICE.upstream)

Prism 适配及组合衍生版本采用 GPL-3.0-only。随附的 Harness 源码保留 MIT 声明，第三方组件保留各自许可证。 [GPL-3.0-only](LICENSE) · [项目声明](NOTICE) · [主题声明](packages/client/ui-prism/NOTICE) · [Harness MIT 声明](LICENSE.harness)
