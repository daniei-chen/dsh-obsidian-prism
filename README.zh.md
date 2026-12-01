# DSH Obsidian Prism

[English](README.md) | 中文

面向 DeepSeek Harness 的社区版 Obsidian Prism 适配：在 Harness 原生布局内，完善光学材质、背景、动效和组件细节。

**开发状态：**正在实现。当前不是稳定发布版，也不宣称已经完成全部视觉还原或兼容性审计。实际证据与待办见[实现与验收记录](PRISM-PLAN.md)。

## 设计原则

侧栏、会话区、输入框、工作区控件、权限控件和设置界面由 Harness 原生结构负责，Prism 提供视觉风格。主题设置位于 **Harness 设置 → Prism 棱镜**。默认保留原生首页与输入占位文案。

可选的 Home Studio 仪表盘显示在首页输入区上方，在“设置 → Prism 棱镜 → 外观与材质 → 首页布局模式”开启。面板上的 × 按钮可以关闭并保存偏好，之后可从设置恢复。关闭仪表盘会保留原生输入框和草稿。

<a id="run"></a>

<a id="run-from-source"></a>

## 从源码运行

使用 Node 24 或 [package.json](package.json) 声明的受支持版本，以及 pnpm 11.7.0。

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run dev:mock
```

模拟应用在本地运行，无需 API Key，模型回复为模拟数据。它能验证本地组合和交互，不能证明真实 DeepSeek API 行为。真实模式请参考随附的 [Harness guide](README.harness.md) / [中文](README.harness.zh.md)；凭据只保存在本地环境，不要提交到版本库。

## 验证修改

```sh
pnpm run test:prism:unit
```

该命令在所有平台使用工作区相邻、Git 工作树以外的临时测试目录并限制并发，覆盖 Prism、原生输入区集成、模块加载、热重载和浏览器工厂产物。完整构建检查组合后的工作区。浏览器交互、视觉对比、真实服务商和平台验证仍是独立验收项。

当前 [CI 工作流](.github/workflows/prism.yml)在 Windows 与 Linux 上构建并执行定向测试。导入的上游发布和仓库管理工作流保存在 [.github/upstream-workflows](.github/upstream-workflows/README.zh.md)，仅供参考，不会执行。

## 源码结构

- [主题包](packages/client/ui-prism/README.zh.md)：宿主端、浏览器端、设置、渲染和测试。
- [Harness workspace](README.harness.md) / [中文](README.harness.zh.md)：保留真实宿主，便于构建和验证适配。
- [验收计划](PRISM-PLAN.md)：完整要求及验证状态。
- [续接记录](CONTINUATION.md)：任务连续性与用户授权的九十轮自动续接规则。

## 功能与限制

导入版本包含四套配色、原生主题变量、启动防闪、像素鲸鱼、上下文遥测、模型控件、光学特效，以及可选壁纸、翻译和工作区增强。各模块的验证程度不同；有代码不等于所有路径都已完成。

机器翻译调用在线 Google GTX 服务，不是离线翻译。没有真实提供者时，配额显示不可用。实际执行权限由 Harness 负责。可选模块通过延迟工厂加载，常驻主题和设置代码仍会随插件加载。

## 来源与许可

基于 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)（Copyright (C) 2026 RMvdesi）和用户提供的 DeepSeek Harness Prism 适配。此项目为独立社区项目，不是 DeepSeek 或 Obsidian Prism 官方发布。

Prism 适配与组合衍生版本使用 [GPL-3.0-only](LICENSE)，保留 [NOTICE](NOTICE)、[上游声明](NOTICE.upstream)和[主题声明](packages/client/ui-prism/NOTICE)。随附 Harness 源码保留 [MIT 声明](LICENSE.harness)，第三方组件保留各自许可证。npm 包保持禁止发布；创建源码仓库不会发布任何 npm 包。
