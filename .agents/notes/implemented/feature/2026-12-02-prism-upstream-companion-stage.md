# Agent Note: Use the pinned upstream companion stage

Status: implemented

English | [中文](2026-12-02-prism-upstream-companion-stage.zh.md)

## Problem

Prism's previous companion engine reproduced only a subset of the upstream whale behavior. Click, hold, drag, throw, stacking and animation differed in timing and felt uneven during interaction. Users asked for the upstream roster and exact interaction behavior before further visual personalization.

## Decision

Prism vendors [Obsidian Prism's `dual-mascot-rig.js`](https://github.com/RMvdesi/obsidian-prism/blob/bf64fdc9ced2e485b60816e334601a565e1e144b/dual-mascot-rig.js) at commit `bf64fdc9ced2e485b60816e334601a565e1e144b`. The copy retains its actor palettes, pointer physics, animation ticks, keyboard activation, long-press reaction, dragging, throwing and stack layout. Harness adapter changes are limited to explicit ESM exports, mounting in the native composer stage, a Deepy canvas painter for the whale actor, keyboard focus restoration and habitat visibility.

The `mascot` setting selects `whale`, `clawd`, `cat`, `dragon`, `crew` or `off`. The crew composition uses the upstream crab, cat and whale rig. Other actors retain upstream artwork; the whale paints the existing DeepSeek-blue Deepy image. The plugin enable switch in the native Plugins list remains independent of this setting.

Harness continues to translate native session state into upstream streaming, error, waiting and reduced-motion inputs. The rig owns animation scheduling after it is mounted. The Harness controller does not add a second animation loop or per-companion polling timer.

## Verification

Unit tests exercise the upstream renderer hooks, actor roster, keyboard poke, pointer drag, cancellation and stacking operations. The [native plugin smoke](../../../../plugin/tests/native-smoke.mjs) installs the package into an isolated Harness `0.2.2-rc.5` profile, verifies the six settings choices, compares the whale canvas before and after keyboard activation, drags the whale onto the cat and checks the resulting stack transform. Reduced-motion tests assert that the custom Harness controller owns no animation timers.

## Alternatives considered

**Keep the clean-room Deepy interaction engine.** Its timing, event handling and physics intentionally differed from upstream and produced the behavior under repair. Matching selected outcomes would still require reproducing the upstream scheduler and state machine.

## Consequences

Interaction and animation now execute the pinned upstream code path inside the Harness stage. Personalization is confined to the whale painter and settings integration until a later visual pass. The vendored file remains GPL-3.0-only and carries its source commit, copyright and dated modification notice. Runtime performance still depends on the browser and hardware, while both Prism and upstream use the same actor physics and frame scheduling.
