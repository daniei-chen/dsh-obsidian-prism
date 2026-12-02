# Agent Note: 为现有 Harness 打包 Prism 插件

Status: implemented

[English](2026-12-02-prism-external-plugin.md) | 中文

## Problem

安装到现有 Harness 的主题必须使用该应用的设置、会话和插件管理器。包含完整 Harness 的应用发行版无法满足这一安装要求。

## Decision

[独立插件包](../../../../plugin/README.zh.md) 使用共享的 Prism 视觉模块，并为 Harness `0.2.2-rc.5` 构建 Host 和 Client 适配。配置补丁仅插入 Prism 条目。原生 Config Forms 持久化偏好，原生会话 projections 提供已知用量，设置卡片通过原生插件管理器安装已校验的发行包，无需离开 Prism 设置。包版本决定界面显示的版本号。

浏览器构建内嵌 Schemastery，共享模块表只需提供 React、React DOM 和 Harness client store。可选模块注册为包内 `client.*.js` 分块，通过 `require.async` 加载。Host 暴露现有主题服务，同时拒绝独立应用的整套运行时更新路由。

## Alternatives considered

**交付完整应用。** 这会创建另一个应用，无法通过现有 Harness 的插件管理器安装。

**将延迟 JavaScript 作为包资源提供。** 原生资源路由仅接受图片。包内分块可以使用官方支持的带版本浏览器和桌面加载通道。

## Consequences

现有应用继续管理配置、会话和密钥。插件压缩包不包含 CLI 或启动器。原生更新能力取决于安装来源：本地文件和 HTTP tarball 属于固定来源，需要显式安装新版压缩包。npm 版本发现需要另行发布到注册表。构建共享视觉模块仍需本仓库的开发工作区。
