# Agent Note: Use the pinned upstream companion stage

Status: implemented

English | [中文](2026-12-02-prism-upstream-companion-stage.zh.md)

## Problem

Prism's previous companion engine reproduced only a subset of the upstream whale behavior. Click, hold, drag, throw, stacking and animation differed in timing and felt uneven during interaction. Users asked for the upstream roster and exact interaction behavior before further visual personalization.

## Decision

Prism vendors [Obsidian Prism's `dual-mascot-rig.js`](https://github.com/RMvdesi/obsidian-prism/blob/bf64fdc9ced2e485b60816e334601a565e1e144b/dual-mascot-rig.js) at commit `bf64fdc9ced2e485b60816e334601a565e1e144b`. The copy retains its pixel artwork, actor palettes, pointer physics, animation ticks, keyboard activation, long-press reaction, dragging, throwing and stack layout, including the upstream pixel whale renderer. The Harness adapter exports `mountDualMascotStage` for the native composer and `createMascotCastingStage` for Settings, and integrates keyboard focus restoration and habitat visibility.

The `mascot` setting represents four independent main-pet switches for Claude Crab, Gemini Cat, GPT Dragon and DeepSeek Whale, plus one switch for three miniature crabs. These provide 32 combinations, including all off and miniature crabs alone. `quad` enables all four main pets, and `quad-minis` adds the three miniature crabs. Custom selections use the upstream `r:` encoding. The native settings schema exposes the 32 combinations as serializable literal-union values so they survive schema transport and validation. The plugin enable switch in the native Plugins list remains independent of this setting.

Settings mounts the upstream interactive casting stage on the Workspace and All tabs. Stage selections use the same native `mascot` persistence as the roster controls. A failed save restores the latest confirmed roster. Leaving those tabs disposes the casting stage, whose component lifetime is separate from the composer stage.

Harness continues to translate native session state into upstream streaming, error, waiting and reduced-motion inputs. The rig owns animation scheduling after it is mounted. The Harness controller does not add a second animation loop or per-companion polling timer.

One composer rig survives conversation replacement and temporary route gaps. The adapter reparents the existing stage, preserving selected companions, positions, towers and poke counters. It writes `aria-hidden` only when its value changes so its own observer cannot repeatedly trigger itself.

## Verification

Unit tests cover the upstream pixel whale renderer, all 32 roster combinations through serialized native settings schemas and JSON import/export, settings casting controls, actor preservation during roster changes, native composer replacement, keyboard poke, pointer drag, cancellation and stacking. Reduced-motion tests assert that the Harness controller owns no animation timers.

The [native plugin smoke](../../../../plugin/tests/native-smoke.mjs) requires a package already installed into an isolated Harness `0.2.2-rc.5` profile supplied through `PRISM_PROBE_URL`. It checks the roster presets and casting-stage entry, selects `quad-minis`, verifies four main actors and three painted miniature-crab canvases, compares the whale canvas before and after keyboard activation, and checks the transform produced by pointer dragging and stacking. Runtime results belong to the [Prism status](../../../../PRISM-STATUS.zh.md).

## Alternatives considered

**Keep the clean-room Deepy interaction engine.** Its timing, event handling and physics intentionally differed from upstream and produced the behavior under repair. Matching selected outcomes would still require reproducing the upstream scheduler and state machine.

## Consequences

The native composer and Settings casting stage execute the pinned upstream actor and rendering code. Harness owns settings persistence, native session-state mapping and stage lifetime. The vendored file remains GPL-3.0-only and carries its source commit, copyright and dated modification notice. Runtime performance depends on the browser and hardware, while Prism and upstream use the same actor physics and frame scheduling.
