# Agent Note: 使用固定版本的上游桌宠舞台

Status: implemented

[English](2026-12-02-prism-upstream-companion-stage.md) | 中文

## Problem

Prism 原有的桌宠引擎只复刻了上游鲸鱼交互的一部分。点击、长按、拖动、抛掷、叠放和动画的时序不一致，交互时会显得卡顿。用户要求先直接使用上游阵容和交互，再进行后续个性化。

## Decision

Prism 在提交 `bf64fdc9ced2e485b60816e334601a565e1e144b` 上引入 [Obsidian Prism 的 `dual-mascot-rig.js`](https://github.com/RMvdesi/obsidian-prism/blob/bf64fdc9ced2e485b60816e334601a565e1e144b/dual-mascot-rig.js)。源码副本保留角色调色板、指针物理、动画节拍、键盘触发、长按反应、拖动、抛掷和叠放布局。Harness 适配只增加 ESM 导出、挂载到原生输入区舞台、鲸鱼角色的 Deepy 画布、键盘焦点恢复和栖息地显隐。

`mascot` 设置可选择 `whale`、`clawd`、`cat`、`dragon`、`crew` 或 `off`。伙伴小队使用上游的蟹、猫和鲸鱼组合。其他角色保留上游素材；鲸鱼使用现有 DeepSeek 蓝色 Deepy 图片。原生插件列表中的启停开关与这个选择相互独立。

Harness 继续把原生会话状态转换为上游的生成、错误、等待和减少动效输入。舞台挂载后由上游引擎负责动画调度。Harness 控制器不会另加动画循环或逐桌宠轮询定时器。

## Verification

单元测试覆盖上游渲染钩子、角色阵容、键盘戳动、指针拖动、取消和叠放操作。[原生插件 smoke](../../../../plugin/tests/native-smoke.mjs) 把压缩包安装到隔离的 Harness `0.2.2-rc.5` profile，验证六个设置选项，对比键盘触发前后的鲸鱼画布，把鲸鱼拖到猫上并检查叠放后的 transform。减少动效测试确认 Harness 自建控制器没有动画定时器。

## Alternatives considered

**继续使用自行复刻的 Deepy 交互引擎。** 它的事件处理、时序和物理本来就有意不同于上游，并产生了本轮要修复的体验。只对齐几个结果仍需要重做上游调度器和状态机。

## Consequences

交互和动画现在在 Harness 舞台中执行固定版本的上游代码路径。鲸鱼画法与设置接线是当前个性化范围，视觉重设计留到后续。引入文件保持 GPL-3.0-only，并保留来源提交、版权和带日期的修改说明。实际性能仍取决于浏览器与硬件，但 Prism 与上游使用相同的角色物理和帧调度。
