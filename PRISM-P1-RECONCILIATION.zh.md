# P1-8 与 P1-10 复核：两项「缺失」都站不住

审计里这两条都记为 ⚠️，实际核对源码后，一条是**载体替换**、另一条**整个功能都在**。

## P1-10：Casting Stage 没有消失

审计原述：「Mascot Casting Stage 整体消失——没有舞台页、没有逐位开关、没有 3D 排布」。

实际：

| 审计断言 | 源码事实 |
|---|---|
| 没有舞台页 | `whale-casting-stage.ts` 448 行 / 14.6KB，`WhaleCastingStageController` 驱动一对 WebGL canvas（`CASTING_VERT_SHADER` / `CASTING_FRAG_SHADER`） |
| 没有逐位开关 | `CASTING_POSES` 定义 5 个姿态（`stand`/`whaleSpout`/`happy`/`loaf`/`stretch`），设置页 `PrismSettingsSection.tsx:2022` 用 `CASTING_POSES.map` 渲染逐项按钮，带 `aria-pressed` |
| 没有 3D 排布 | 控制器跑的是 `#version 300 es` 顶点/片元着色器，不是 2D 贴图 |

设置页里的接线也是全的：`castingContainerRef`（挂载点）、`castingPause`（`!settings.enabled || effectiveMotion === 'off'` 时暂停）、`castingPose` 状态、`onPoseChange` 回调。

**这条审计记录与当前源码不符**，可能写于该模块落地之前。`git log` 显示它随 `3f5d669`（原生主题集成）一起进入，早于这份审计。

## P1-8：载体换了，能力还在

审计原述：「512K 物理水试管被水晶条替代——上下文面板失去『液面』语义」。

实际：

- **512K 语义在数据层保留**：`schema.ts:297` 的 `telemetryModule` 注释仍写作「512K Physical Water Vial telemetry module mode」
- **遥测条是 WebGL 实现**：`crystal-prism-bar.ts`（50.5KB）跑着色器，`fillRatio`（0–1）驱动 `fillU` 水位线，另有 `actMask` 活动掩码、`knobCast` 光斑、`eBoost` 能量增强、`seam` 接缝高光
- **水位语义没丢**：填充比驱动液面高度，和试管是同一套数据模型，只是渲染载体从「玻璃管中的水」变成「棱镜水晶」

所以这不是「功能被砍」，是**同一能力的两种视觉表达**。审计把它记成 ⚠️ 是对的——它确实是一次**有意的载体替换**；但「失去液面语义」不成立。

## 判定

| 项 | 判定 | 动作 |
|---|---|---|
| P1-10 | **记录有误**，功能完整存在 | 无代码动作；修正记录 |
| P1-8 | **有意的载体替换**，能力等价 | 无代码动作；保留为视觉选择 |

**两项都不需要写代码。** 需要的是审计记录与源码对齐——这份文档就是那个对齐。

## 未验证

没有比对上游 Casting Stage 的**具体** 3D 排布参数（上游是 minis 徽章 + 视差 + 快捷胶囊的组合，本仓是单角色 canvas 舞台）。两者**交互形态不同**，这里只能确认「舞台、开关、3D 渲染三者都在」，不能确认「与上游逐像素等价」。
