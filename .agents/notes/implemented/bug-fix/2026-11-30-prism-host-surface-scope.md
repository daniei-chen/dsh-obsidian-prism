# Agent Note: Prism surface scope and readable action colors

Status: implemented

English | [中文](2026-11-30-prism-host-surface-scope.zh.md)

## Problem

Harness defines native color aliases on `body`. A dependent Prism variable defined on `html` cannot read its descendant's aliases: Follow Host panel and popover colors resolve their dark fallback even when native labels and cards are light. The resulting model-dialog title has approximately 1.13:1 contrast in the built light host.

White text on the dark Obsidian accent reaches only 2.72:1. Bright dark-mode accents and some light-mode warm action colors also need foreground/background pairs suitable for small labels.

## Decision

Follow Host tonal, panel and popover variables resolve on `body`, where native aliases are available. Other Prism palettes retain their explicit root values. The change affects inherited colors without changing native layout or writing host variables.

Bright dark-mode accents use dark foregrounds. Light warm and amber action colors use deeper tones while retaining white foregrounds. Owned fill and hover token pairs retain at least 4.5:1 contrast across palette/accent combinations; Follow Host with no accent override retains native ownership.

Small picker metadata uses secondary text rather than the lower-contrast tertiary token. Model symbols use the semantic bluish text token instead of the fill color, preserving contrast on selected-card washes.

The keyboard's OLED gradient has an opaque dark base, so pale host content cannot pass through its light foreground labels. The GPU standby overlay also owns its dark background and light ink instead of inheriting dark text from a light host. Background-only browser captures sample the pixels beneath each label rectangle separately from glyph antialiasing; the reported minimum is conservative across that rectangle, rather than a sampled glyph-edge ratio.

## Consequences

Portaled dialogs and in-flow dashboard surfaces inherit the same native colors. Built-browser coverage checks both model views across dark/light palettes and short windows; token regressions check owned action fill/hover pairs. Browser screenshots retain before/after evidence. These checks do not establish contrast for every application label, background image or third-party theme.

## Alternatives considered

A light-only fallback patch would leave dark and custom host palettes disconnected from actual aliases. Copying Harness tokens onto `html` would give the theme another owner for native colors. Fixing only the picker would leave dashboard and popover consumers with the same inherited defect. Keeping bright fills with white labels preserves an inaccessible pair; changing the text ink retains the dark palette's accent identity.
