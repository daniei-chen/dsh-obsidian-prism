# Agent Note: 在原生插件设置中显示 Prism 发布渠道

Status: implemented

[English](2026-12-02-prism-plugin-release-channel.md) | 中文

## 问题

已安装 Prism 的用户需要在应用内确认版本，并找到下一版的下载入口。

## 决策

Prism 通过 Harness 已有的设置插槽，把 Obsidian Prism 标签页加入原生插件设置。卡片采用 Harness 配色和主题自带的像素小鲸，展示 Prism 发布标签与实测渠道，并直达 GitHub 发布页。关闭光学主题后仍可访问卡片。没有插件设置页面的组合仍能使用主题，插槽出现时才挂载卡片。

Prism 主题设置与插件标签页共用这张卡片。卡片显示 Prism 的发布标签，Harness CLI 另有自己的版本。准备新版时在 [prism-release.ts](../../../../packages/client/ui-prism/src/shared/prism-release.ts) 设置发行标签。用户主动检查时，卡片从 GitHub 获取适用的发行版。由 ZIP 启动器管理的安装提供安装更新操作，源码检出和其他安装提供对应 ZIP 的下载入口。

通过认证的本地 Host 用 GitHub 提供的 SHA-256 核对 ZIP，并把包安装到独立目录。新版 CLI 成功启动后才选中新版。[启动器](../../../../scripts/release/launch-prism-preview.mjs) 下一次启动时读取所选版本，并沿用同一配置和 Agent 数据目录。需要时可通过 `npm start -- --base-install` 启动初始安装。

## 验证

[原生设置回放](../../../../apps/web/tests/prism-settings-recovery.e2e.ts) 在构建后的 Harness 中打开插件和 Prism 主题设置，验证窄屏卡片，以及两个更新操作如何处理模拟 Host 回复。[安装测试](../../../../packages/client/ui-prism/tests/prism-release-update.client.spec.ts) 验证校验值不匹配时拒绝安装，并用测试发行包和启动器运行完整的本地 npm 安装。

## 考虑过的方案

**仅在 Prism 主题设置中放置链接。** 从原生插件页查找已安装插件的用户看不到下载入口。

## 影响

卡片继承原生标签页的生命周期与设置导航。更新安装需要联网和存放第二份安装的磁盘空间。正在运行的 Harness 继续工作，直到用户重启。
