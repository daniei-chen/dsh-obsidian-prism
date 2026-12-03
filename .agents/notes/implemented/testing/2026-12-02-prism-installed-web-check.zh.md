# Agent Note: Prism 安装后的 Web 检查

Status: implemented

[English](2026-12-02-prism-installed-web-check.md) | 中文

## Problem

即使压缩包内容与安装后的命令行版本检查通过，Web 仍可能无法加载打包后的主题资源或发送消息。

## Decision

[打包安装检查](../../../../scripts/release/verify-packed-install.ts)可用 Chromium 打开安装后的 Web。本地模拟服务提供固定回复，独立安装使用打包后的命令行、应用配置和主题。检查打开临时工作区，进入 Prism 设置，打开原生 Flash 菜单，并在会话中等待模拟回复。Windows 上的打包和安装直接调用对应的包管理器入口。

## Consequences

命令可以保存截图。清理临时安装目录前会关闭浏览器和宿主。服务商和公开发行的检查入口见 [Prism 当前状态](../../../../PRISM-STATUS.zh.md)。

## Alternatives considered

把主题包加载到已构建的工作区会沿用工作区的应用和依赖。独立安装可以测试实际交付给用户的应用配置。
