# Agent Note: 从交互式 mock 命令路由中排除注入上下文

Status: implemented

[English](2026-11-29-mock-workspace-instruction-routing.md) | 中文

## 问题

`dev:mock` 的展示请求 `Showcase markdown, tables, alerts, and long TypeScript code` 可能执行 `write`，并返回 Tool Execution Summary，而非 Markdown。工作区指令和可用技能目录以 user 角色消息进入模型历史，位置在用户请求之后。从仓库内工作区捕获的请求将技能目录放在运行时快照之后，其中 `dsh-find-simplifications` 的描述包含 `write`。即使跳过工作区指令和运行时快照，该描述仍会被选作命令。

## 决定

[交互式规划器](../../../../packages/test-support/llm-mock-server/src/interactive.ts) 在选择最新用户请求、判断是否存在待汇总工具结果以及收集这些结果时，会排除运行时快照、完整工作区指令框和完整可用技能目录。工作区指令框必须具有 `<system-reminder>` 框架，并以[指令渲染器](../../../../packages/context/agent-instructions/src/render.ts) 生成的基线、指令变更或紧凑预算介绍开头；允许前置字节预算说明。技能目录必须具有相同的外层框架、[`tool-skill`](../../../../packages/skill/tool-skill/src/index.ts) 生成的初始或替换目录介绍，以及 `<available_skills>` 框。字符串内容与文本片段数组使用同一识别规则。完整请求仍用于用量统计。

普通提醒标签、单独的指令标题，以及带有其他用户文本的指令框示例仍视为用户请求。核心指令组装和模型提示词保留既有行为。

## 考虑过的替代方案

**跳过所有系统提醒。** 通用标签不能标识注入上下文，也可能出现在普通用户请求中。要求提供方特有的介绍文本，可以限制识别范围。

**从 mock 会话中移除注入上下文。** 这会掩盖规划器的错误分类，并使离线应用无法验证实际发布的指令组装和技能发现。

## 结果与影响

协议请求不携带 Harness 消息来源元数据，因此识别依赖指令提供方的公开文本。若用户消息与完整提供方指令框完全相同，则无法在该协议上区分。提供方框架发生变更时，需要同步更新 mock 夹具。

规划器回归检查覆盖捕获的目录顺序、指令基线和更新、初始和替换技能目录、工具摘要续接，以及普通提醒文本。HTTP／SSE（Server-Sent Events）检查发送展示请求，同时提供 write 工具，并在末尾附加指令、运行时和目录消息。使用仓库内工作区的真实构建后 host，在目录修正前复现了工具调用，修正后渲染了展示响应。完整的 `dev:mock` 浏览器流程还检查标题生成、工具执行和模型切换。
