# Agent Note: Keep injected context out of interactive mock command routing

Status: implemented

English | [中文](2026-11-29-mock-workspace-instruction-routing.zh.md)

## Problem

The `dev:mock` showcase request, `Showcase markdown, tables, alerts, and long TypeScript code`, can execute `write` and return a Tool Execution Summary instead of Markdown. Workspace instructions and available-skill catalogs enter model history as user-role messages after the human request. A captured request from a repository-contained workspace places the skill catalog after the runtime snapshot; its `dsh-find-simplifications` description contains `write`. Skipping only workspace instructions and runtime snapshots still selects that description as a command.

## Decision

The [interactive planner](../../../../packages/test-support/llm-mock-server/src/interactive.ts) excludes runtime snapshots, complete workspace-instruction frames, and complete available-skill catalogs when selecting the latest human request, deciding whether tool results are pending, and collecting those results. Workspace frames require `<system-reminder>` framing and a baseline, instruction-change, or compact-budget introduction emitted by the [instruction renderer](../../../../packages/context/agent-instructions/src/render.ts); a leading byte-budget notice is permitted. Skill catalogs require the same outer frame, the initial or replacement introduction emitted by [`tool-skill`](../../../../packages/skill/tool-skill/src/index.ts), and the `<available_skills>` envelope. String content and text-part arrays use the same recognition. The complete request remains available for usage accounting.

Generic reminder tags, bare instruction headings, and framed examples with surrounding human text remain user requests. Core instruction assembly and model prompts retain their existing behavior.

## Alternatives considered

**Skip every system reminder.** A generic tag does not identify injected context and can appear in an ordinary human request. Producer-specific introductions keep that distinction narrow.

**Remove injected context from mock sessions.** This conceals the planner's misclassification and stops the offline application from exercising the shipped instruction assembly and skill discovery.

## Consequences

The wire request omits Harness message-source metadata, so recognition depends on the instruction producer's public text. A human message identical to a complete producer frame is indistinguishable on that wire. Changes to the producer's framing require corresponding mock fixtures.

Planner regressions cover the captured catalog ordering, instruction baselines and updates, initial and replacement skill catalogs, tool-summary continuation, and ordinary reminder text. The HTTP/SSE check sends the showcase with a write tool and trailing instruction/runtime/catalog messages. A real built host with a repository-contained workspace reproduces the tool call before the catalog correction and renders the showcase after it. The complete `dev:mock` browser journey additionally checks title generation, tool execution, and model switching.
