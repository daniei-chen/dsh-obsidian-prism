# Agent Note: Prism idle glyph field restores upstream spatial modulation

Status: implemented

English | [中文](2026-12-03-prism-idle-field-modulation.zh.md)

## Problem

Running the Prism plugin against the official DeepSeek Harness 0.2.2-rc.5 filled the home workspace background with evenly spaced glyphs, reading as a wall of characters rather than the sparse nebula upstream produces. Window blur also froze every animation in the host.

## Root cause

**Glyph field**: upstream `ripple-core.js` computes idle opacity as the product of three factors — `idleAlpha × colClouds[column][row] × breath`. `colClouds` comes from thresholding three octaves of fractal noise in `cloudClear()` (returning 0.22–1), and `breath` is a sine whose phase is seeded per cell (0.76–1). This repository kept only the constant `idleAlpha`, dropping both spatial factors, so every grid cell appeared at the same opacity. It also folded the nebula brightness `nebBoost` into alpha, where upstream applies nebula to colour only.

**Blur freeze**: `prism-core.css` combined `[data-ag-cs-win-blur="1"]` with `*` to disable `backdrop-filter` wholesale and collapse `animation-duration` and `transition-duration` to `0.001ms`. Upstream `style.css:634` instead sets `animation-play-state: paused` on an explicit element list, only under `perf-mode=performance|eco`, and never touches glass or transition timing.

## Decision

1. Port upstream's `valueNoise` / `fractalNoise` / `cloudClear` / breath phase rather than substituting a cheaper approximation. The field's shape is decided by the noise threshold; an approximation would change the look and stop being the same effect.
2. Cache the cloud mask per column and the breath phase per grid cell. Recomputing per-cell noise on every paint costs hundreds of thousands of hashes; cached, each frame is a sine plus a table lookup.
3. Move nebula out of alpha so it survives only in the colour channel.
4. Remove `win-blur` from the CSS downgrade rules while still publishing the attribute at runtime — Prism's own canvases read it to pause drawing. What was wrong was its side effect on host CSS, not the attribute.
5. Make stepped rotation `linear` to match upstream, where `steps(` appears zero times.

## Evidence

- Before/after captures: the field goes from an even wall to sparse clouds with the horizon gradient showing through.
- Visual comparison against upstream `assets/screenshots/hero-light.webp` shows matching density and halo direction.
- `scripts/verify-prism-parity.mjs` holds 9 assertions; reverse-tested by injecting a violating form, which failed 2 immediately and exited 1, then passed 9/9 once restored.
- `tsc -b packages/client/ui-prism` passes.
- All of it ran in an isolated profile (separate `DSH_HOME`, port 52380, official npm packages); the daily instance was untouched.

## Not covered

The live conversation path (needs an API key), performance figures, Linux, and pixel-difference analysis against upstream are unverified; see `PRISM-VERIFICATION.zh.md`.

## Alternatives considered

Keeping a constant opacity and only tuning `idleAlpha` was rejected: it changes overall brightness but cannot produce per-cell variation, which is the whole effect. Precomputing a single static cloud bitmap was rejected because the breath phase advances per frame. Leaving `win-blur` in the CSS downgrade was rejected once the upstream behaviour was read — it pauses animation on a fixed element list under a perf mode, and disabling every filter in the host is a much larger change than that.

## Consequences

The glyph field now costs one sine and one table lookup per painted cell instead of recomputing fractal noise, so the spatial modulation arrived without a paint-budget regression. Blur no longer freezes the host, which means Prism's canvases are the only thing that stops drawing — the attribute keeps that job and loses only its CSS side effect.
