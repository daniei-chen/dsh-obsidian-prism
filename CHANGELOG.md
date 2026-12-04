# Changelog — DSH Prism

All notable milestones for the DeepSeek Harness Prism (`deepseek_harness_prism`) repository are summarized below.

## DSH Obsidian Prism 0.0.1 — 2026-12-04

- First stable external plugin for DeepSeek Harness `0.2.2-rc.5`, with pure white conversation surfaces, a near-white sidebar, faint separators, compact navigation, and a bottom composer with breathing room.
- Preserve the exact horizon frame, canvas, and companion actors across existing conversations and loading gaps. New-chat and first-send effects retain the pinned upstream choreography. Pet towers and interaction state survive navigation.
- Open current-provider models and reasoning controls together, retain native selection, and align reasoning label typography. Keep native permissions and official Auto review enablement reachable.
- Provide separate speed, cache, and context cards with recorded values and explicit missing capacity. Format turn durations and token counts compactly, and hide context injection only in the conversation display.
- Automatically check for GitHub updates from plugin details and theme settings, then install through the native plugin manager with shared operation state and preserved settings.
- Refresh bilingual documentation, real native screenshots, upstream attribution, and installed-package acceptance coverage.

## DSH Prism plugin 0.0.1-rc.7 — 2026-12-03

- Replaced the local mascot approximation with the upstream WebGL companion rig, including independent Claude, Gemini, GPT and DeepSeek main pets plus three miniature companions in a persisted casting stage.
- Connected the upstream rim canvas and conversation aura to native pointer and send lifecycles, preserving the colored resting field after replies complete.
- Matched the Antigravity light composer geometry, padding, radius, background, shadow, idle border, footer controls and Lexical placeholder metrics.
- Replaced the dashed context loading ring with the upstream `11px` conic ring, `2.2px` center cutout and neutral unavailable state.
- Restored native sidebar selection emphasis, removed the bottom sidebar shadow, and added exact native theme and palette switching.
- Cleared the full TypeScript, lint and parity gates; the only unit-test failures are the five documented baseline assertions.

## DSH Prism plugin 0.0.1-rc.6 — 2026-12-03

- Published the native Harness plugin tarball with the upstream ripple, conversation aura, home ripple, rim canvas and companion-stage runtime adapters.
- Enabled the Prism settings release card to discover and install newer GitHub tarballs through the Harness plugin manager with release metadata and SHA-256 verification.
- Completed the upstream mascot snapshot type contract and removed the stale `rc.4` release marker from the current source build.

## [0.1.1-rc.2] — 2026-11-28

### M4 — Open-Source Packaging, Documentation & Static Audits
- Added root `CHANGELOG.md`, `SECURITY.md`, and `NOTICE`, and updated root `README.md` / `README.zh.md` with DSH Prism branding, offline `pnpm run dev:mock` quickstart, `DEEPSEEK_API_KEY` production quickstart, and dual-licensing documentation.
- Completed `@deepseek-ai/dsh-client-ui-prism` open-source packaging: bilingual `README.md` + `README.zh.md` + `README.i18n.yaml`, unwrapped `THIRD_PARTY_NOTICES.md`, reconciled `NOTICE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, and validated `config.example.json`.
- Synced repository doc gates (`docs/config-catalog.zh.md`, `scripts/translation-pairing.manifest.json`) and hardened `scripts/dev-mock.ts` (`~/.dsh/*` subpath & `--reset` ancestor protection), `packages/test-support/llm-mock-server` (`404`-before-`405` routing), and `scripts/publish-npm-baseline.ts` (R3 no-publish guard).

### M3 — DeepSeek Whale Brand & Visual Modules
- Adapted all branding and mascot modules around the DeepSeek Whale identity (`Deepy` pixel whale rig and 24x24 whale emblem, zero crab/Clawd assets).
- Implemented Home Studio dashboard, WebGL2/2D Matrix Ripple & 32% Horizon Aura, 512K Physical Water Vial telemetry HUD, Cut-Crystal bar, Effort Slider, 3D Periodic Model Picker, `/btw` context menu, Inline Diff, Omni viewer, Thought Translator, Ghost Suggester, Wallpaper Beta, Sidebar Studio Chat Beta, 4-tier Motion Engine, 21 animated icons, and 7-tab Prism Control Center UI.

### M2 — Prism Core Theme & 54-Key Schema
- Created `@deepseek-ai/dsh-client-ui-prism` dual-half Cordis plugin with 54-key settings schema, pre-boot anti-flash injection, 4 palettes + Follow Host, 5 accents, 3 corner scales, Smoked Obsidian surfaces, 5-step `CSS.highlights` ink streaming, typography controls, sidebar/composer/markdown/outline restyles, and 9-language i18n.

### M1 — Workspace Bootstrap & Offline Simulation Backend
- Bootstrapped `deepseek_harness_prism` with external push remotes removed and R3 no-publish guards enforced.
- Added minimal core theme/slot/pre-boot hooks and built the keyless `127.0.0.1` `pnpm run dev:mock` offline simulation stack (streaming reasoning/markdown, auto titles, simulated tool calls, offline search, and onboarding bypass).
