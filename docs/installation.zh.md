# DSH Obsidian Prism

[English](installation.md) | 中文

**柔和光效、像素伙伴，留出专注的空间。** Prism 将 Obsidian Prism 的视觉体验带进你现有的 DeepSeek Harness。

## 在你的项目中

| | 主题体验 |
| --- | --- |
| 光效与伙伴 | 新会话的字符波纹、对话底部持续存在的地平线，以及保留位置与叠放状态的像素伙伴。 |
| 清爽的布局 | 白色阅读区、接近白色的项目侧栏、紧凑操作，以及留有呼吸空间的输入框。 |
| 原生控制 | 当前供应商的模型、推理等级、项目访问模式，以及原有的文件、终端和浏览器工具。 |
| 清晰的统计 | 速度、缓存和上下文各有独立卡片，使用真实会话采样；缺少容量时明确说明。 |

## 安装 v0.0.1

在 **插件 → 添加插件** 中选择已下载的 `.tgz` 或粘贴发布包地址，然后启用 **Prism 主题**。验证使用的宿主为 Harness `0.2.2-rc.5`。 [下载 v0.0.1](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.1)

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.1.tgz"
```

Web 版使用 `web` profile。激活方式和重启提示由 Harness 决定。

## 设置与升级

**设置 → Prism 主题** 提供配色、动效、字体和伙伴选项。升级卡位于此详情页顶部，也可在主题设置中打开。两个入口在进入时自动检查 GitHub 新版。发现新版后点击 **安装更新**，Harness 在当前 profile 原地安装，沿用已有设置。本地 `.tgz` 和 GitHub 发行包使用相同的升级路径。

升级卡验证公开记录中的包名、精确下载地址、SHA-256 摘要字段和文件大小，再交给原生插件管理器。自动审查由 Harness 的 **自动授权审查** 插件提供，启用后可在输入框访问模式中选择。

## 兼容性

速度、缓存和上下文取自 Harness 的会话采样信息。缺少容量时只显示已知值。壁纸、思考翻译、建议和文件预览的可选本地服务需要宿主提供 `/prism-api`。

## 上游与许可

本项目是将 **RMvdesi 的 Obsidian Prism** 适配到 **DeepSeek Harness** 的独立维护版本，按 GPL-3.0-only 分发。原始美术与光效保留上游署名，Harness 保留其 MIT 声明。 [源码与致谢](https://github.com/daniei-chen/dsh-obsidian-prism) · [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)
