<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/readme-banner.svg" width="100%" alt="Obsidian Prism：柔和光效，伙伴相伴">
</p>

<div align="center">

<img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/assets/icon.svg" width="88" alt="Prism 小鲸">

# DSH · Obsidian Prism

**柔和光效、像素伙伴，留出专注的空间。**

为 **DeepSeek Harness** 适配的光学主题：持续的地平线、小小的伙伴舞台，<br>配合打磨后的原生控件，在熟悉的工作区内持续升级。

[English](README.md) · [简体中文](README.zh.md)

<p>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.7"><img src="https://img.shields.io/badge/release-v0.0.7-526EF0?style=flat-square" alt="正式版 v0.0.7"></a>
  <a href="docs/installation.zh.md"><img src="https://img.shields.io/badge/Harness-0.2.2--rc.5-1688BC?style=flat-square" alt="已验证 Harness 0.2.2-rc.5"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-667085?style=flat-square" alt="GPL-3.0-only"></a>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml"><img src="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml/badge.svg" alt="插件检查"></a>
</p>
<p>
  <a href="#experience"><img src="https://img.shields.io/badge/appearance-light%20%26%20dark-7570C9?style=flat-square" alt="浅色与深色主题"></a>
  <a href="#install"><img src="https://img.shields.io/badge/updates-native%20installer-249C80?style=flat-square" alt="原生管理器升级"></a>
  <a href="https://github.com/RMvdesi/obsidian-prism"><img src="https://img.shields.io/badge/built%20upon-RMvdesi%2Fobsidian--prism-3D78C4?style=flat-square" alt="基于 RMvdesi/obsidian-prism"></a>
</p>

[下载正式版](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.7) · [安装与升级](#install) · [本版更新](#v007) · [上游致谢](#credits)

</div>

> 基于 [@RMvdesi](https://github.com/RMvdesi) 的 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)，遵循 [GPL-3.0](LICENSE)。本项目是独立维护的 Harness 适配版，在 [NOTICE](NOTICE)、[NOTICE.upstream](NOTICE.upstream) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 中保留上游完整署名链。

---

<a id="experience"></a>

![Prism 新会话：地平线光效与像素伙伴](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-home.jpg)

## 更舒服的工作界面

| | 插件提供的体验 |
| --- | --- |
| **持续的光效** | 新会话保留字符波纹，发送后呈现柔和地平线；已有会话之间切换，底部光效持续保留。 |
| **有记忆的伙伴** | 像素伙伴的位置、互动与叠放状态不受会话切换影响。 |
| **季节飘雪** | 使用 Antigravity 原版飘雪渲染器，在官方节日期间呈现雪粒和输入框边沿积雪。 |
| **原生操作** | 项目、权限、工具、供应商模型与推理档位仍由 Harness 管理。 |
| **清楚的数据** | 速度、缓存命中率和上下文分别显示真实读数；宿主未提供容量时明确说明。 |

![Prism 在 DeepSeek Harness 中的对话界面](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-chat.jpg)

<details>
<summary><strong>细节预览 · 模型、统计、指令与浏览器</strong></summary>

| 模型与推理 | 缓存详情 | 紧凑指令 |
| :---: | :---: | :---: |
| ![默认展开模型与推理滑块](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-models.jpg) | ![紧凑的真实缓存读数](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-cache.jpg) | ![纯白、跟随语言的添加菜单](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-add.jpg) |

![原生浏览器起始页](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-browser.jpg)

</details>

<a id="v007"></a>

## v0.0.7 更新

本版将已完成的原生适配和 Windows 验收正式打包。上游 81 个配置键逐项对照，并核查最新后续提交。[查看完整适配记录](docs/adaptation.zh.md)。

- **设置真正生效。** 原生界面/终端字体、独立对话与面板字号、统计指标和卡片顺序、本地 CSS、离电省电均有实际运行验证。
- **保留上游原版交互。** 2D/3D 模型周期表、提示词增强/预览/还原、防抢焦点和上下文保护接入原生模型与草稿。
- **真实 Windows 拖拽验收。** 开启焦点保护后，8 种资源管理器拖拽组合通过；文件引用草稿在切换会话和完整隔离应用重启后仍恢复。
- **持续光效与紧凑布局。** 现有会话切换保留光效与伙伴，固定导航、悬停项目操作、紧凑统计卡、季节飘雪和 DS Bot 兼容继续保留。
- **持续升级。** 正式/Beta 发现、手动安装、可选空闲自动升级和准确的待重启状态沿用当前 profile 设置。

<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.7/docs/images/prism-context-bottle.png" width="284" alt="实际上下文漂流瓶，图中为明确提供容量的半满测试样本">
</p>

[v0.0.7 更新说明](docs/releases/v0.0.7.md) · [设置与兼容范围](docs/adaptation.zh.md) · [视觉核对](docs/design-qa.md) · [验证记录](docs/verification.md)

图中明确提供了测试容量，用于展示水位；实际读数以原生采样为准。
已验证的 Harness 接口未提供 Antigravity 配额/进程数据和退出归档钩子，
这些差异已记录，不作为有效设置展示。

<a id="install"></a>

## 安装与持续升级

1. 下载 [dsh-obsidian-prism-0.0.7.tgz](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.7/dsh-obsidian-prism-0.0.7.tgz)。
2. 在 **Harness → 插件 → 添加插件** 中选择文件或粘贴下载地址，然后启用 **Prism 主题**。
3. 进入 **设置 → Prism 主题** 调整外观与伙伴。插件详情和主题设置顶部的升级卡会自动检查 GitHub，发现后续正式版后点击 **安装更新**，通过原生管理器原地升级。

自动安装默认关闭，可在 Prism 设置中开启，等待所有会话空闲时安装，
并选择 Stable 或 Beta 渠道。刷新或重启要求由 Harness 提示。

**从 v0.0.1 或 v0.0.2 升级？** 如果旧版按钮失败，在 **添加插件** 中粘贴 v0.0.7 下载地址覆盖安装一次即可，保留现有主题和 profile 配置。自 v0.0.4 起已显式声明升级卡所需的 Remote 服务；已发布的旧版客户端无法事后获得该声明。是否需要刷新或重启，由 Harness 提示。

实际验收宿主为 **Harness 0.2.2-rc.5**，声明兼容范围为 `>=0.2.2-rc.5 <0.3.0`。配置仍由 Harness 的 profile 管理，需要刷新或重启时会提示。[安装详情](docs/installation.zh.md) · [SHA-256 校验文件](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.7/SHA256SUMS.txt)

## 开发插件

本仓库只维护独立插件的源码、资源和测试。宿主应用由已安装的 Harness 提供。

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

需要 Node.js 24+ 与 pnpm 11.7.0。[开发与测试](docs/development.zh.md) · [验证记录](docs/verification.md)

<a id="credits"></a>

## 上游、致谢与许可

**Obsidian Prism · Copyright © 2026 RMvdesi** 提供原始主题设计、光学效果、像素美术与伙伴舞台。感谢 [@RMvdesi](https://github.com/RMvdesi) 和[上游社区贡献者](https://github.com/RMvdesi/obsidian-prism/blob/main/docs/CONTRIBUTORS.md)。本仓库维护原生 Harness 适配、状态保持、界面布局、统计呈现与升级渠道，作为独立衍生版本按 **GPL-3.0-only** 分发，并公开对应源码。

以下完整保留上游 README 与声明中列出的仓库致谢。表内说明的是它们在上游的贡献与参考关系；本适配版实际提供的功能以上文介绍为准。

| 致谢仓库 | 上游贡献与参考关系 |
| --- | --- |
| [0DNANCY / agy-claude-style](https://github.com/0DNANCY/agy-claude-style) | 基础配色、弹簧动效、WebGL 地平线与字符波纹、像素伙伴底座及初始打包方案。MIT。 |
| [ATtacK030130 / antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard) | 上游吞吐、缓存、配额及进程归属遥测。MIT；上游采用 v0.9.1。 |
| [LLYSH-HANNARI / antigravity-Codex-Claude-effort-slider](https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider) | 推理等级滑块与智能共存逻辑。MIT；月上寒 / LLYSH-HANNARI。 |
| [yiheng8023 / antigravity-chinese](https://github.com/yiheng8023/antigravity-chinese) | 中文词库与运行时界面本地化思路。MIT；上游参考 v3.3.63。 |
| [Nwflower / dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) | 极简排版、输入框结构与暖白配色参考。 |
| [Microqian2th / dsh-codex-effort-slider](https://github.com/Microqian2th/dsh-codex-effort-slider) | 分档刻度、迟滞吸附与阻尼运动曲线参考。 |
| [mobius / dsh-performance-slider](https://github.com/mobius/dsh-performance-slider) | 性能档位交互与实时视觉反馈参考。 |
| [claudenoshujin / claude-web](https://github.com/claudenoshujin/claude-web) · lulu | 宠物堆叠与微生态互动设计参考。 |
| [wp3171216237 / dsh-TUI](https://github.com/wp3171216237/dsh-TUI) · chimney | Deepy 蓝鲸轮廓、配色和喷水动画概念参考。MIT。 |

上游还将 [RMvdesi / prism-periodic-console](https://github.com/RMvdesi/prism-periodic-console) 标为周期表模型选择器的设计研究来源。当前源码保留的是 **obsidian-prism** 中的 GPL 键盘，并接入 Harness 原生目录；独立研究仓库的源码许可仍以其自身声明为准。上下文漂流瓶直接改自上游 `vial-core.js` 的求解器、光学 Shader 和刻度渲染，来源版本与修改记录见 [NOTICE](NOTICE)。

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供宿主与原生插件接口，保留的接口材料沿用其 [MIT 声明](LICENSE.harness)。Google Antigravity 季节算法在[来源记录](docs/seasonal-source.md)中单独标明。本适配版不是 RMvdesi、DeepSeek AI 或 Google 的官方发行版。

[GPL-3.0-only](LICENSE) · [修改与来源声明](NOTICE) · [原始上游声明](NOTICE.upstream) · [第三方署名](THIRD_PARTY_NOTICES.md) · [保留的 Harness MIT 声明](LICENSE.harness)
