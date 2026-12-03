# Obsidian Prism — Harness 插件

[English](README.md) | 中文

这是安装到**现有 DeepSeek Harness** 的主题插件，包含 Host 和浏览器两侧及配置补丁。它不包含 Harness CLI、桌面程序、模型提供方或独立启动器。`v0.0.1-rc.1` / `rc.2` 的 ZIP 是此前的独立应用实验包，不适用于插件安装。

`0.0.1-rc.7` 包面向 Harness `0.2.2-rc.5` 接口。Prism 基于 [RMvdesi 的 Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)。本项目独立维护 Harness 适配。

## 安装到已有桌面版

在 Harness 侧栏打开「插件」，通过安装入口填写本插件 `.tgz` 文件的绝对路径，或指向该 `.tgz` 的发行链接。也可以使用现有 Harness 的 CLI：

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.1-rc.7.tgz"
```

Web 版使用自己的 `web` profile。由原生插件管理器决定安装后需要刷新页面还是重启应用。不要运行 `npm start`，也不需要注册 npm 账号。

## 设置与升级

打开 **设置 → Prism 主题** 管理外观、动效、字体、桌宠和可选模块。Prism 也会在 **设置 → 插件** 中提供独立标签页，设置页的发行卡可直接检查公开的 GitHub 发行包，并通过 Harness 原生包管理器安装较新的已校验 `.tgz`，无需跳转页面。包的启停和卸载仍在原生插件列表中操作。Prism 不切换整套 Harness。

外观控件保存 Harness 原生的 `light`、`dark` 或 `system` 偏好，与 Prism 的 `host`（默认）、`obsidian`、`warm` 配色分别设置。工作区设置直接使用上游像素桌宠及选角舞台，四种主宠和三只迷你蟹组独立开关，共有 32 种组合。`quad-minis` 启用全部七个角色。

发行卡会先核对候选标签、确切的压缩包地址、SHA-256 摘要和大小，再交给原生管理器安装。npm 来源仍可使用 Harness 自带的版本列表和 Git 更新流程。

配置保存在现有 Harness profile 的原生配置层；会话、密钥、工作区和其他插件继续由原应用管理。同时启用多款全局主题会产生样式覆盖，测试 Prism 时应通过原生界面选择要启用的主题。

## 适配范围

主题通过原生 slots、主题 token、Config Forms 和包内分块扩展应用。上下文卡读取 Harness 的已采样 projections；缺少容量时不推测占用率。未提供的额度保留为空。当前原生适配不从历史日志重建完整的逐日用量，Studio 的汇总只包含 Host 已公布的会话摘要。

壁纸、思维链翻译、补全和文件预览等本地服务依赖 Web Host 的 `/prism-api`。未提供该 HTTP 服务的桌面环境不保证这些可选功能可用。浏览器验收使用已安装 Harness CLI 的隔离 `web` profile；桌面 IPC、真实模型回复和其他平台仍需单独实测。

## 构建

开发使用父仓库的依赖。从仓库根目录执行：

```sh
node plugin/build.mjs
cd plugin
npm pack --ignore-scripts
```

打包内容只有此插件及所需声明。源代码依赖与测试用 Harness 工作区不属于插件安装依赖。
