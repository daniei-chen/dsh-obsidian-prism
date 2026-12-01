# Agent Note: 重试 Windows 上暂时失败的文件替换

Status: implemented

[English](2026-12-01-windows-settings-replace-retry.md) | 中文

## Problem

在 Windows 上快速切换 Prism 栖息地时，如果准备好的设置文件在执行 `rename` 时遇到 `EPERM`，界面可能报告保存失败。Windows 上未允许删除共享的文件句柄可能暂时阻止替换目标文件。

## Decision

原子写入器在 Windows 上遇到 `EPERM` 或 `EBUSY` 时，按有限的退避时间重试替换同一个准备好的文件。写入方一直持有原有锁，直到替换成功或写入失败。只有成功的 rename 才会改变目标文件。其他错误立即返回。重试耗尽后，写入器清除临时文件并传播文件系统错误，使设置保留最后确认的值。

## Alternatives considered

在界面里重复发送设置请求会新增一次带版本的写入，而且可能在用户完成更新的操作后重放。重试准备好的 rename 可以沿用原事务及其版本校验。

## Consequences

重试为一次写入最多增加 300 毫秒的等待。单元回归注入暂时的 rename 错误，并确认提交仍使用原来的暂存文件。错误持续存在或与重试无关时，会保留目标原内容并移除准备好的临时文件。
