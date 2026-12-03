# Agent Note: Prism 托管仓库覆盖率检查

Status: implemented

[English](2026-12-02-prism-hosted-repository-coverage.md) | 中文

## Problem

Prism 浏览器和定向单元测试覆盖主题及其宿主集成。仓库覆盖率检查还验证这些套件以外的 Harness 组件。部分本地 Windows 机器会拒绝创建测试所需的符号链接，导致路径处理和文件系统行为无法验证。

## Decision

托管工作流分别在 Ubuntu 和 Windows 上执行 Harness 仓库覆盖率命令，覆盖率任务和构建后的浏览器任务各自报告结果。临时 Windows runner 为需要创建符号链接的测试启用开发人员模式。Ubuntu 为 Linux 沙箱测试准备 bubblewrap。Ubuntu 集成任务还检查生成的契约和打包产物的代码与包规范。

NodeNext 消费方检查把构建生成的声明包链接到独立的 `node_modules`。Windows 使用目录联接，因为这项检查只需要通过目录解析包。清理时先移除联接与符号链接，再删除消费方目录。

Windows 覆盖率检查把生成的测试文件放在检出目录的同级目录，以便验证受保护的 AppData 之外的普通路径。打包器生成相对路径或位于另一磁盘上的绝对路径时，浏览器源映射都会将已识别的仓库路径转换为项目内的浏览器地址。

## Consequences

两个平台沿用现有覆盖率阈值和耗时较长的测试套件。[Prism 当前状态](../../../../PRISM-STATUS.zh.md)记录当前发行版和验证入口。

## Alternatives considered

仅运行定向套件能更快反馈主题变更，但其他 Harness 检查依赖开发者机器。单独的托管覆盖率任务为这些检查提供一致的环境，即使覆盖率失败也能看到浏览器结果。
