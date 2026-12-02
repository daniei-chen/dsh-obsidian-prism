# Agent Note: 在原生插件设置中显示 Prism 发布渠道

Status: implemented

[English](2026-12-02-prism-plugin-release-channel.md) | 中文

## 问题

已安装 Prism 的用户需要在应用内确认版本，并找到下一版的下载入口。

## 决策

Prism 通过 Harness 已有的设置插槽，把 Obsidian Prism 标签页加入原生插件设置。卡片采用 Harness 配色和主题自带的像素小鲸，展示 Prism 发布标签与实测渠道，并直达 GitHub 发布页。关闭光学主题后仍可访问卡片。没有插件设置页面的组合仍能使用主题，插槽出现时才挂载卡片。

用户从 GitHub 下载并手动安装更新。标签页使用本地版本信息，打开时不联网，也不启动安装程序。卡片显示 Prism 的发布标签，打包依赖另有统一的 Harness CLI 版本。准备新发行版时更新 [PrismPluginTab.tsx](../../../../packages/client/ui-prism/src/client/ui/PrismPluginTab.tsx) 中的标签。

## 验证

[原生设置回放](../../../../apps/web/tests/prism-settings-recovery.e2e.ts) 在构建后的 Harness 中打开插件标签页，核对发布链接，验证卡片适应窄视口，并确认关闭设置后保留输入草稿。

## 考虑过的方案

**仅在 Prism 主题设置中放置链接。** 从原生插件页查找已安装插件的用户看不到下载入口。

## 影响

卡片继承原生标签页的生命周期与设置导航。用户按照发布说明安装新版。
