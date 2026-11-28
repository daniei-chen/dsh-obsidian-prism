# Changelog — `@deepseek-ai/dsh-client-ui-prism`

All notable changes to the DeepSeek Harness port of Obsidian Prism are documented in this file.

## [0.1.1-rc.2] — 2026-11-28 (M4 Open-Source Packaging & Documentation)

### Added
- Bilingual package documentation (`README.md`, `README.zh.md`, `README.i18n.yaml`) aligned with the complete M2+M3 feature surface and DSH doc-pairing gates.
- Canonical [`config.example.json`](./config.example.json) matching `DEFAULT_PRISM_SETTINGS` (`"mascot": "whale"`, 0 secrets) with automated schema import validation.
- [`CHANGELOG.md`](./CHANGELOG.md), [`CONTRIBUTING.md`](./CONTRIBUTING.md), and [`SECURITY.md`](./SECURITY.md) covering port architecture, contribution hygiene, and `/prism-api/*` security boundaries.

### Changed
- Updated `package.json` `description` to cover all implemented M2+M3 modules while preserving `"private": true`, `GPL-3.0-only`, and the exact `files` allowlist.
- Updated [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) and [`NOTICE`](./NOTICE) with single-line paragraphs (`verify-md-wrap`), DeepSeek Harness `BRAND_GUIDELINES.md` non-affiliation notice, `wp3171216237/dsh-TUI (MIT)` credit, DSH source path mappings, and reconciled `yiheng8023/antigravity-chinese` (`v3.3.63`) attribution.

## [0.1.1-rc.2] — 2026-11-27 (M2 Core Theme + M3 DeepSeek Whale & Visual Modules)

### Added (M3 — Visual Modules & DeepSeek Whale Brand Adaptation)
- **DeepSeek Whale Brand & Deepy Mascot**: Clean-room DeepSeek Whale refraction emblem (`src/client/runtime/whale-mark.ts`) and interactive `Deepy` pixel whale companion (`src/client/runtime/whale-rig.ts`, `src/client/ui/WhaleCastingStage.tsx`) with zero legacy crab or non-whale mascot sprites/assets (R2).
- **Home Studio & WebGL2 Shaders**: `PrismHomeStudio.tsx` (`Overview`, `Models`, `Quotas`), `ripple-core.ts` WebGL2/2D ASCII Matrix Ripple (`0fps` idle sleep), and `conv-aura.ts` 32% semantic Horizon Aura.
- **Telemetry & Model Controls**: 512K Physical Water Vial (`vial-core.ts`, `pulse-vial-bridge.ts`, `PrismTelemetryBar.tsx`), Model Glyphs, Cut-Crystal bar (`crystal-prism-bar.ts`), Effort Slider, and `420ms` long-press 3D Periodic Model Picker (`PrismModelControls.tsx`).
- **Workbench, Host Gateway & Beta Modules**: `/prism-api/*` loopback gateway (`prism-gateway.ts`), `/btw` context menu, Inline Diff (`inline-diff.ts`), Omni viewer (`omni-server.ts`), Thought Translator (`thought-proxy.ts`), Ghost Suggester (`suggester-service.ts`), Wallpaper Beta (`wallpaper-service.ts`), Sidebar Studio Chat Beta (`sidebar-studio-service.ts`), 4-tier Motion Engine (`motion-engine.ts`), 21 animated SVG icons (`animated-icons.tsx`), and 7-tab Prism Control Center (`PrismSettingsSection.tsx`).

### Added (M2 — Core Theme, 54-Key Schema & 9-Language I18n)
- Complete 54-key schema + `enabled` master toggle (`src/shared/schema.ts`), durable `ui-prism` host settings scope (`src/index.ts`), and pre-boot anti-flash CSS/attribute injection (`src/host/preboot.ts`).
- 4 palettes (`obsidian`, `warm`, `crystal`, `alabaster`) + `host`, 5 accents (`follow`, `cobalt`, `iris`, `amber`, `mono`), 3 corner scales, Smoked Obsidian surface bevels, 5-step `CSS.highlights` ink streaming, font customizer (`src/shared/fonts.ts`), sidebar/composer/markdown/outline restyles, and 9 UI locales + non-invasive host `zh-CN` localizer (`src/shared/i18n.ts`, `src/client/runtime/host-i18n.ts`).

### Upstream Baseline
- Derived from [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) (`v1.0.7` / `v1.0.8-beta.5`, Copyright (C) 2026 RMvdesi, `GPL-3.0-only`).
