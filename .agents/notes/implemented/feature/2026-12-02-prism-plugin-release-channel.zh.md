# Agent Note: 在原生插件设置中显示 Prism 发布渠道

Status: implemented

[English](2026-12-02-prism-plugin-release-channel.md) | 中文

## 问题

已安装 Prism 的用户需要在应用内确认版本，并找到下一版的下载入口。

## 决策

Prism 通过 Harness 已有的设置插槽，把 Prism 主题标签页加入原生插件设置。卡片采用 Harness 配色和 DeepSeek 小鲸素材，展示 Prism 发布标签与实测渠道，并直达 GitHub 发布页。关闭光学主题后仍可访问卡片。没有插件设置页面的组合仍能使用主题，插槽出现时才挂载卡片。

Prism 主题设置与插件标签页共用这张卡片。卡片显示 Prism 的发布标签，Harness CLI 另有自己的版本。准备新版时在 [prism-release.ts](../../../../packages/client/ui-prism/src/shared/prism-release.ts) 设置发行标签。用户主动检查时，卡片从 GitHub 获取适用的压缩包发行版，并核对准确的文件名、地址、SHA-256 摘要和大小。

安装按钮留在当前卡片内，通过 Harness 原生 `pluginManager.installBundle` 传入已校验的地址、准确包名和版本。Harness 返回更新已在当前进程生效，或需要重启。启用、停用与卸载仍由原生插件列表负责。

## 验证

[原生插件 smoke](../../../../plugin/tests/native-smoke.mjs) 把压缩包安装到隔离的 Harness profile，在 Prism 主题设置中检查发行卡，打开原生插件设置中的 Prism 主题标签，并验证窄屏卡片布局。[发行发现测试](../../../../packages/client/ui-prism/tests/prism-release-update.client.spec.ts) 选择最新的有效公开压缩包，并拒绝草稿、非准确地址和缺少摘要的资源。

## 考虑过的方案

**打开原生插件详情页完成更新。** 这会中断主题设置，并要求用户手动安装压缩包。原生包管理器 API 可在卡片保持可见时完成同一套已校验安装。

## 影响

卡片继承原生标签页的生命周期与设置导航。安装更新需要网络和压缩包所需空间。是否立即生效或需要重启由 Harness 决定。npm 版本发现与 GitHub 压缩包发现仍相互独立。
