# Agent Note: 在原生插件设置中显示 Prism 发布渠道

Status: implemented

[English](2026-12-02-prism-plugin-release-channel.md) | 中文

## 问题

已安装 Prism 的用户需要在应用内确认版本，并找到下一版的下载入口。

## 决策

Prism 通过 Harness 已有的设置插槽，把 Prism 主题标签页加入原生插件设置。卡片采用 Harness 配色和 DeepSeek 小鲸素材，展示 Prism 发布标签及其正式或预览渠道，并直达 GitHub 发布页。关闭光学主题后仍可访问卡片。没有插件设置页面的组合仍能使用主题，插槽出现时才挂载卡片。

Prism 主题设置、插件设置标签页和原生插件包详情共用这张卡片。卡片显示 Prism 的发布标签，Harness CLI 另有自己的版本。准备新版时在 [prism-release.ts](../../../../packages/client/ui-prism/src/shared/prism-release.ts) 设置发行标签。原生卡片进入时自动检查，也提供手动刷新。发行发现核对准确的文件名、地址、SHA-256 摘要和大小。正式版按数字比较，同版本的预发行版低于正式版。

安装按钮留在当前卡片内，通过 Harness 原生 `pluginManager.installBundle` 传入已校验的地址、准确包名和版本。Harness 返回更新已在当前进程生效，或需要重启。启用、停用与卸载仍由原生插件列表负责。

各入口共用一个安装锁和待应用版本状态。重开卡片仍会提示刷新或重启，不提供重复安装。升级沿用原生配置键，保留当前 profile 的设置。

插件图标与发行卡复用透明背景的原生小鲸标识。插件包详情通过局部 CSS 顺序将升级区放到 README 上方，原生 React 所有者、启用控件和安装回调保持原位。介绍按项目功能、安装、升级和上游署名分别组织。

## 验证

[原生插件 smoke](../../../../plugin/tests/native-smoke.mjs) 把压缩包安装到隔离的 Harness profile，在 Prism 主题设置中检查发行卡，打开原生插件设置中的 Prism 主题标签，并验证窄屏卡片布局。[发行发现测试](../../../../packages/client/ui-prism/tests/prism-release-update.client.spec.ts) 选择最新的有效公开压缩包，并拒绝草稿、非准确地址和缺少摘要的资源。

## 考虑过的方案

**每次都要求用户手动安装压缩包。** 原生管理器支持 URL 安装，Prism 可以发现已校验的发行版，并在设置和插件详情提供相同动作。

## 影响

卡片继承原生标签页的生命周期与设置导航。安装更新需要网络和压缩包所需空间。是否立即生效或需要重启由 Harness 决定。npm 版本发现与 GitHub 压缩包发现仍相互独立。
