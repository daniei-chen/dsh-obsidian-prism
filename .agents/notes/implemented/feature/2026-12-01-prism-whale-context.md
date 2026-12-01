# Agent Note: Prism whale context view and native model menu

Status: implemented

English | [中文](2026-12-01-prism-whale-context.zh.md)

## Problem

DeepSeek's principal text models fit in the native Harness menu. A duplicate model dialog adds an alternate navigation path and renderer for the same operation. The upstream water vial also duplicates the numeric context readout and keeps a GPU renderer in a small utility popover.

## Decision

The Harness model menu owns selection and provider browsing. Prism supplies model glyphs and the reasoning slider inside that menu. The duplicate dialog, its factory and its settings are absent. Import normalization ignores its retired keys.

The context popover renders a rightward breaking wave with the pixel whale behind the crest. The water ends at the fraction given by estimated tokens and advertised capacity from the latest sampled model. The toggle hides the decorative view and persists the choice. Both views retain the figures and size. With motion enabled, the wave sweeps in on open and moves when the sampled position changes. The wave uses a lower crest below 10% occupancy. Escape belongs to the active card and leaves composition events alone. The `/compact` action writes to the owning native editor only when the input is idle and empty.

The illustration mirrors the bundled sprite to face right and clips its tail so it can move independently. A short glide conveys the direction when the popover opens. Keeping the repeating motion at the tail leaves the whale near the same point as the user reads the figures. CSS ties both movements to the open view and removes them when motion is disabled or the system prefers reduced motion.

The positioning effect owns the current trigger and card. It clears the coordinates when either element is absent and publishes an update only when a measurement changes the coordinates or size limits. This keeps an unchanged scroll or resize notification from scheduling a React update.

The card takes focus when its measured position makes it visible. Later measurements preserve the current focus, so keyboard users can continue to operate the card during a page zoom.

The context trigger indicates missing data with a dashed ring and an accessible explanation. When a usage sample exists without its route's capacity, the card shows the reported token count. Occupancy percentages, the wave, and `/compact` require both values. A later route's capacity does not replace that of the sampled route. If the sample predates route logging, the card keeps its token count and leaves the model and capacity unavailable. The selected model menu does not participate in usage attribution. The progress bar uses the host’s context breakdown when available. Its segments divide the displayed occupancy proportionally, and their readouts keep the original estimates. Without a breakdown, the bar has a single fill. A zero-sized segment creates no keyboard stop. The context and speed cards display an unavailable cache rate when a billed step omitted its provider cache read count. The native chat strip omits the same rate and keeps token totals. The Studio rollup evaluates availability for each displayed model and date range. The durable projection invalidates its old checkpoints, and the Studio keeps old totals while revalidating cached history.

## Consequences

The assembled browser tests exercise native Flash, Pro and manually configured model selection, draft and permission retention, viewport constraints, sample attribution and the compact choice. Component tests cover telemetry details, focus return and the missing context state. The packaged README records user controls. A local mock supplies provider usage in the browser scenarios.

## Alternatives considered

A new visual model switch would still duplicate the native catalog and require another entry point for configured providers. A GPU ocean would repeat the cost of the vial. A decorative whale without the numeric label would make occupancy harder to read and would obscure the precision of the sample.
