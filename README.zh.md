<div align="center">

<img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/assets/icon.svg" width="56" alt="Prism 小鲸">

# DSH Obsidian Prism

[English](README.md) · 简体中文

**柔和光效、像素伙伴，融入原生 Harness 工作区。**

[下载 v0.0.4](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.4) · [安装](#install) · [开发](docs/development.zh.md) · [上游与许可](#credits)

`v0.0.4` · `Harness 插件` · `GPL-3.0-only`

</div>

![Prism 新会话：地平线光效与像素伙伴](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-home.jpg)

## 更舒服的工作界面

| | 插件提供的体验 |
| --- | --- |
| **持续的光效** | 新会话保留字符波纹，发送后呈现柔和地平线；已有会话之间切换，底部光效持续保留。 |
| **有记忆的伙伴** | 像素伙伴的位置、互动与叠放状态不受会话切换影响。 |
| **季节飘雪** | 使用 Antigravity 原版飘雪渲染器，在官方节日期间呈现雪粒和输入框边沿积雪。 |
| **原生操作** | 项目、权限、工具、供应商模型与推理档位仍由 Harness 管理。 |
| **清楚的数据** | 速度、缓存命中率和上下文分别显示真实读数；宿主未提供容量时明确说明。 |

**v0.0.4** 让网页链接遵循默认浏览器设置，加入简洁的原生浏览器起始页，并将 Windows
顶部菜单与窗口按钮区域改成纯白。232px 的紧凑数据卡贴近输入栏展开，不再避让宠物。
两个升级入口共享检查与安装状态，保留原生错误诊断，并从已安装的版本恢复待重启提示。[雪效来源记录](docs/seasonal-source.md)
说明 Antigravity 原始渲染器、校验值，以及 2026 年 12 月至 2027 年 1 月 1 日的官方季节日期。
季节飘雪可以在主题设置中关闭。

![Prism 在 DeepSeek Harness 中的对话界面](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-chat.jpg)

| 模型与推理 | 缓存详情 | 紧凑指令 |
| :---: | :---: | :---: |
| ![默认展开模型与推理滑块](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-models.jpg) | ![紧凑的真实缓存读数](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-cache.jpg) | ![纯白、跟随语言的添加菜单](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-add.jpg) |

<a id="install"></a>

## 安装与持续升级

1. 下载 [dsh-obsidian-prism-0.0.4.tgz](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.4/dsh-obsidian-prism-0.0.4.tgz)。
2. 在 **Harness → 插件 → 添加插件** 中选择文件或粘贴下载地址，然后启用 **Prism 主题**。
3. 进入 **设置 → Prism 主题** 调整外观与伙伴。插件详情和主题设置顶部的升级卡都会自动检查 GitHub，发现新版后点击 **安装更新** 即可原地升级。旧版按钮失败时，在原生 **添加插件** 中粘贴本版下载地址覆盖安装一次即可，不必卸载主题或删除设置。

实际验收宿主为 **Harness 0.2.2-rc.5**，声明兼容范围为 `>=0.2.2-rc.5 <0.3.0`。配置仍由 Harness 的 profile 管理，需要刷新或重启时会提示。[安装详情](docs/installation.zh.md) · [SHA-256 校验文件](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.4/SHA256SUMS.txt)

## 开发插件

本仓库只维护独立插件的源码、资源和测试。宿主应用由已安装的 Harness 提供。

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

需要 Node.js 24+ 与 pnpm 11.7.0。[开发与测试](docs/development.zh.md) · [验证记录](docs/verification.md)

<a id="credits"></a>

## 上游关系与许可

**DSH Obsidian Prism 是独立维护的适配版**，不是任一上游项目的官方发行版。

| 项目 | 与本插件的关系 |
| --- | --- |
| [RMvdesi / Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) | 提供原始设计、光学效果、像素美术和伙伴舞台。保留的代码与资源遵循 GPL-3.0-only，并保留署名。 |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | 提供宿主应用及原生插件接口。Harness 单独安装，本插件仓库不再包含它的应用源码。 |
| Google Antigravity | 提供原版季节飘雪算法，在[来源记录](docs/seasonal-source.md)与[第三方声明](THIRD_PARTY_NOTICES.md)中单独标明。 |
| **本仓库** | 维护 Harness 适配、持续光效与宠物状态、原生布局和统计，以及 GitHub 升级渠道。 |

[GPL-3.0-only](LICENSE) · [修改与来源声明](NOTICE) · [原始上游声明](NOTICE.upstream) · [第三方署名](THIRD_PARTY_NOTICES.md) · [保留的 Harness MIT 声明](LICENSE.harness)
