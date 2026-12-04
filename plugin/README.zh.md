# DSH Obsidian Prism

[English](README.md) | 中文

**为 DeepSeek Harness 打造的光学主题。** 以像素伙伴、柔和光效和原生工具组织你的对话。

## 安装 v0.0.1

在 **插件 → 添加插件** 中选择本地 `.tgz` 或粘贴发布包地址。验证使用的宿主为 Harness `0.2.2-rc.5`。 [GitHub 发行页](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.1)

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.1.tgz"
```

Web 版使用 `web` profile。激活方式和重启提示由 Harness 决定。

## 设置与升级

**设置 → Prism 主题** 提供配色、动效、字体和伙伴选项。**插件 → Prism 主题** 和主题设置都可自动检查 GitHub 新版。点击 **安装更新** 后，Harness 在当前 profile 原地安装，沿用已有设置。安装源包括本地 `.tgz` 和 GitHub 发行包。

升级卡验证公开记录中的包名、精确下载地址、SHA-256 摘要字段和文件大小，再交给原生插件管理器。自动审查由 Harness 的 **自动授权审查** 插件提供，启用后可在输入框访问模式中选择。

## 兼容性

速度、缓存和上下文取自 Harness 的会话采样信息。缺少容量时只显示已知值。壁纸、思考翻译、建议和文件预览的可选本地服务需要宿主提供 `/prism-api`。

Prism 基于 RMvdesi 的 Obsidian Prism，按 GPL-3.0-only 分发。 [源码与致谢](https://github.com/daniei-chen/dsh-obsidian-prism) · [上游](https://github.com/RMvdesi/obsidian-prism)
