# Agent Note: 使用固定版本的上游桌宠舞台

Status: implemented

[English](2026-12-02-prism-upstream-companion-stage.md) | 中文

## Problem

Prism 原有的桌宠引擎只复刻了上游鲸鱼交互的一部分。点击、长按、拖动、抛掷、叠放和动画的时序不一致，交互时会显得卡顿。用户要求先直接使用上游阵容和交互，再进行后续个性化。

## Decision

Prism 在提交 `bf64fdc9ced2e485b60816e334601a565e1e144b` 上引入 [Obsidian Prism 的 `dual-mascot-rig.js`](https://github.com/RMvdesi/obsidian-prism/blob/bf64fdc9ced2e485b60816e334601a565e1e144b/dual-mascot-rig.js)。源码副本保留像素素材、角色调色板、指针物理、动画节拍、键盘触发、长按反应、拖动、抛掷和叠放布局，包括上游像素鲸的绘制实现。Harness 适配导出 `mountDualMascotStage` 供原生输入区使用，导出 `createMascotCastingStage` 供设置页使用，并接入键盘焦点恢复和栖息地显隐。

`mascot` 设置表示 Claude 蟹、Gemini 猫、GPT 白龙、DeepSeek 蓝鲸四种主宠的独立开关，以及三只迷你蟹组的开关，共有 32 种组合，包括全关和仅迷你蟹。`quad` 启用四种主宠，`quad-minis` 另加三只迷你蟹。自定义选择使用上游 `r:` 编码。原生设置 schema 将这 32 种组合列为可序列化的 literal union 值，使其能够通过 schema 传输和校验。原生插件列表中的启停开关与这个选择相互独立。

设置页在工作区和全部选项卡挂载上游互动选角舞台。舞台选择与阵容控件共用原生 `mascot` 持久化。保存失败时恢复最新确认的阵容。离开这两个选项卡会销毁选角舞台，其组件生命周期与输入区舞台独立。

Harness 继续把原生会话状态转换为上游的生成、错误、等待和减少动效输入。舞台挂载后由上游引擎负责动画调度。Harness 控制器不会另加动画循环或逐桌宠轮询定时器。

输入区使用同一套 rig，跨会话替换和短暂路由空档保留。适配器移动已有舞台，保留选中伙伴、位置、叠放和戳动计数。`aria-hidden` 仅在值变化时写入，避免自身观察器反复触发。

## Verification

单元测试覆盖上游像素鲸绘制、全部 32 种阵容通过序列化原生设置 schema 和 JSON 导入导出、设置选角控件、阵容变更时保留已有角色、原生输入区替换、键盘戳动、指针拖动、取消和叠放。减少动效测试确认 Harness 控制器没有动画定时器。

[原生插件 smoke](../../../../plugin/tests/native-smoke.mjs) 要求通过 `PRISM_PROBE_URL` 提供已安装插件的隔离 Harness `0.2.2-rc.5` profile。脚本检查阵容预设和选角舞台入口，选择 `quad-minis`，验证四种主宠和三张已绘制的迷你蟹画布，对比键盘触发前后的鲸鱼画布，并检查指针拖动和叠放产生的 transform。运行时验证结果归入 [Prism 当前状态](../../../../PRISM-STATUS.zh.md)。

## Alternatives considered

**继续使用自行复刻的 Deepy 交互引擎。** 它的事件处理、时序和物理本来就有意不同于上游，并产生了本轮要修复的体验。只对齐几个结果仍需要重做上游调度器和状态机。

## Consequences

原生输入区和设置选角舞台执行固定版本的上游角色及绘制代码。Harness 负责设置持久化、原生会话状态映射和舞台生命周期。引入文件保持 GPL-3.0-only，并保留来源提交、版权和带日期的修改说明。实际性能取决于浏览器与硬件，Prism 与上游使用相同的角色物理和帧调度。
