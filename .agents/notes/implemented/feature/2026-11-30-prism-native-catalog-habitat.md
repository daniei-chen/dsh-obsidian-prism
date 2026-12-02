# Agent Note: Prism native catalog views and companion scenery

Status: implemented

English | [中文](2026-11-30-prism-native-catalog-habitat.zh.md)

The [whale context and native menu decision](2026-12-01-prism-whale-context.md) supersedes the model-picker portion of this note. The [upstream companion-stage decision](2026-12-02-prism-upstream-companion-stage.md) supersedes its single-whale roster and original-companion exclusion.

## Problem

Prism 1.0.9 distinguishes a default 2D model table from its optional 3D keyboard and separates home glow from matrix motion. A faithful Harness adaptation must preserve real model identities and native layout while supporting those choices and companion scenery.

## Decision

`periodicPickerMode` defaults to `standard`; `keyboard3d` enables the existing renderer. Both consume the native model directory and selection bridge, preserve the ordinary model menu, contain dialog focus and restore the opener. Catalog positions replace invented atomic or capacity numbers. The standard view mounts no canvas.

`homeGlow` and `homeRipple` independently own their canvases inside one home effect controller. Changing either retires the old renderers. Wallpaper, browser holes, reduced motion and the shared frame clock retain their existing authority.

`mascotHabitat` selects automatic, disabled or eleven bundled upstream props. PNGs losslessly rasterize the pinned source grid, palette and clipping. Automatic scenery uses device-local time on companion updates; only an active native pending interaction selects the hourglass. Manual choices remain authoritative. Decorative images introduce no independent subscription, polling timer, focus stop or composer geometry change.

Illuminated props adapt the [upstream rig’s lighting](https://github.com/RMvdesi/obsidian-prism/blob/bf64fdc9ced2e485b60816e334601a565e1e144b/dual-mascot-rig.js#L85) as two CSS layers on the same decoration. The radial halo and floor reflection use a lower intensity in light palettes. The companion stage permits the slow opacity animation when motion is available. Reduced motion, performance mode and a suspended stage leave the layers static. This keeps the existing stage responsible for the decoration and avoids another canvas or timer.

## Consequences

Harness remains the authority for provider metadata, selection, native permissions and session state. The pinned upstream rig supplies its whale, crab, cat, dragon and crew roster; Deepy's canvas painter supplies the whale. Static scenery conserves resources; local-time scenery advances on a companion update rather than waking an idle or hidden page. The package README documents configuration and limitations. Unit and built-host browser scenarios cover settings persistence, both model views, focus, narrow geometry and native draft retention; these checks do not establish every platform or genuine-provider behavior.

## Alternatives considered

Replacing the native model menu would remove the user's ordinary selection path; the additional table instead shares its authoritative operation. Copying the upstream fixed catalog would invent models and capacities unavailable in Harness. A dedicated habitat clock would wake an idle companion only for decoration; repaint-time selection keeps the existing lifecycle owner.
