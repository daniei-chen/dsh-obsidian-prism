# beta.10 上游通道覆盖审计

基线为 Harness **DeepSeek Harness 0.2.2-rc.5**、已发布 native **v0.0.11**（`a1b040819b`）；上游固定为 Prism **1.0.9-beta.10**（`6a8919dd41ee5db907692d79cbf7094f18787456`，2026-12-08）。本清单按 `src/channels/channel-specs.cjs` 和 `registry.cjs` 的静态规格与实际 registry 逐项审计，分母是 **26 个通道**，不是 81 个 config keys。清单及独立 fixture contract 测试：[JSON](upstream-channels.json) · [测试](../tests/upstream-channels.spec.ts)。

## 覆盖口径

上游固定规格声明 120 个源文件，fixture 中逐字节校验摘要为 `4488069a54960bc9c6a39460b82a2a473db3e37fd53554584f4a02127023f123`。此外，检查 builder 显式延迟加载的 wallpaper L1/HUD、workbench overlay scrollbar，以及 Prism Dock 的 stage/gallery/WE parser/配置快照/AI profile/translator 支撑模块；这不是对整个 vendor/daemon/DLC 的完整调用图。

| Requirement 级状态 | 数量 | 含义 |
|---|---:|---|
| `portable-implemented` | 36 | Named narrow behavior has native source mapping and focused unit/source evidence. Does not mean channel complete, fresh native acceptance or byte-identical upstream.
| `native-owned` | 4 | Native public owner supplies behavior; upstream implementation is not installed. Mapping and exact limits stated. |
| `host-boundary` | 10 | Required upstream host surface/contract/assets absent or not public in adapter. No equivalent capability/implementation claimed. |
| `portable-gap` | 0 | No remaining concrete gap in this audited set lacks a native mapping after installed v0.0.12 acceptance.
| `pending-validation` | 7 | Concurrent work or incomplete beta.10 integration/acceptance. Existence/names/older results cannot promote to implemented. |

合计 **57 项**；`completeParity=false`。Requirement 状态只适用于该行具体行为，不能外推为整个 channel 完成。

## 26 个通道

每个通道列出静态规格文件和 builder 支撑文件；行为行则列出对应上游文件、native 映射、证据 ID 和限制。完整证据路径、SHA-256 与原始断言范围在 JSON 中。

### 2 · `omni` — Omni File Viewer

**规格文件（1）：** `vendor/omni-viewer/omni-client.js`
**builder/support 文件（1）：** `vendor/omni-viewer/omni-server.mjs`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **previews** — Incremental path/URL highlighting and bounded text, Markdown, table, SVG/image, audio/video, PDF, HTML and font previews. | `vendor/omni-viewer/omni-client.js` | `src/theme/client/runtime/omni-client.ts`<br>`src/theme/client/runtime/omni-highlight.ts`<br>`src/theme/client/ui/OmniSidePane.tsx`<br>`src/theme/host/omni-server.ts` | `omni-specs` | `portable-implemented` — Authenticated native service/pane mapping; not every Antigravity editor preview fallback has installed acceptance. |
| **native-open-owners** — Built-in website tabs, external open and editor handoff use native resource owners. | `vendor/omni-viewer/omni-client.js`<br>`vendor/omni-viewer/omni-server.mjs` | `src/native-links.ts`<br>`src/theme/client/runtime/omni-pane-handoff.ts`<br>`src/client.tsx` | `omni-specs`<br>`host-boundary-review` | `native-owned` — Native provider availability determines actions; no private iframe/React-fiber handoff port. |

### 3 · `sidebar` — Sidebar Studio

**规格文件（2）：** `vendor/sidebar-studio/sidebar-client.js`<br>`vendor/sidebar-studio/sidebar-i18n.json`
**builder/support 文件（2）：** `vendor/sidebar-studio/sidebar-service.mjs`<br>`vendor/sidebar-studio/state-machine.mjs`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **organization-and-policy** — Code/Chat organization, Pure/Spark projects, independent instructions, frozen per-session tool/MCP policies and permission admission. | `vendor/sidebar-studio/sidebar-client.js`<br>`vendor/sidebar-studio/sidebar-i18n.json` | `src/native-organization.tsx`<br>`src/theme/shared/organization.ts`<br>`src/theme/host/chat-tools.ts`<br>`src/theme/host/chat-permissions.ts`<br>`src/theme/host/chat-instructions.ts` | `chat-specs`<br>`native-chat`<br>`native-studio` | `portable-implemented` — Uses Harness Sessions/executor/PTC; historical native records do not accept newer async-cancellation fixes. |
| **chat-row-placement** — Existing-Chat move-chat-session placement among knowledge folders/projects. | `vendor/sidebar-studio/sidebar-client.js`<br>`vendor/sidebar-studio/sidebar-service.mjs`<br>`vendor/sidebar-studio/state-machine.mjs` | `src/native-organization.tsx`<br>`src/theme/shared/organization.ts` | `chat-placement-specs` | `portable-implemented` — Admitted Chat rows expose a placement selector, persist Prism metadata, preserve frozen instructions/permissions and can return to ungrouped Chat. It does not move native files, change the Harness workspace or mutate Code sessions. |
| **isolation-and-image-boundaries** — Per-session agent/plugin/hook isolation, built-in image generation and exact upstream runtime override graph. | `vendor/sidebar-studio/sidebar-client.js` | `src/theme/host/chat-tools.ts`<br>`src/theme/host/chat-permissions.ts` | `native-chat`<br>`host-boundary-review` | `host-boundary` — No public per-session global hook unload or installed built-in image provider. Explicit MCP image results exist. Own-scope declarations can remain visible while execution is guarded; executor stays native. |

### 4 · `hostI18n` — Host UI Localization

**规格文件（4）：** `vendor/host-i18n/reverse-patterns.js`<br>`vendor/host-i18n/host-i18n-runtime.js`<br>`vendor/host-i18n/zh-CN.json`<br>`vendor/host-i18n/tr.json`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **zh-chrome** — Reversible native chrome localization, content exclusions, external-localizer yield and conflict rollback. | `vendor/host-i18n/reverse-patterns.js`<br>`vendor/host-i18n/host-i18n-runtime.js`<br>`vendor/host-i18n/zh-CN.json` | `src/theme/client/runtime/host-i18n.ts`<br>`src/native-copy.ts` | `chrome-specs` | `portable-implemented` — Native scoped dictionary/markers replace Antigravity selectors; no translated prose or whole-dictionary parity claim. |
| **turkish-chrome** — Turkish host chrome dictionary and language-specific selection, separate from Prism settings locales. | `vendor/host-i18n/tr.json`<br>`vendor/host-i18n/host-i18n-runtime.js` | `src/theme/client/runtime/host-i18n.ts`<br>`src/client.tsx` | `chrome-specs` | `portable-implemented` — Narrow exact-match Turkish chrome dictionary follows the native locale priority, excludes conversation prose and restores the original text when locale changes or localization stops. It does not port the full Antigravity dictionary. |

### 4.5 · `swarmI18n` — Swarm Board Localization

**规格文件（3）：** `vendor/host-i18n/swarm-i18n-runtime.js`<br>`vendor/host-i18n/swarm-zh-CN.json`<br>`vendor/host-i18n/swarm-tr.json`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **swarm-board-surface** — Dedicated plugin://swarm--swarm_board-<port>/ OOPIF board chrome/select localization with dynamic-content exclusion and restore. | `vendor/host-i18n/swarm-i18n-runtime.js`<br>`vendor/host-i18n/swarm-zh-CN.json`<br>`vendor/host-i18n/swarm-tr.json` | — | `host-boundary-review` | `host-boundary` — No corresponding Antigravity Swarm board/OOPIF/URI surface in Harness adapter. Native subagents/generic localization are not a port. This channel has no native mapping and is not implemented. |

### 5 · `thought` — Thought Stream Translator

**规格文件（3）：** `vendor/thought-translator/tool-step-verbs.js`<br>`vendor/thought-translator/thought-client.js`<br>`vendor/thought-translator/thought-settings-ui.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **translation-and-settings** — Machine/AI translation, expand/preload, immersive/bilingual/original view, optional title/tool summaries and endpoint settings. | `vendor/thought-translator/tool-step-verbs.js`<br>`vendor/thought-translator/thought-client.js`<br>`vendor/thought-translator/thought-settings-ui.js` | `src/theme/client/runtime/thought-translator.ts`<br>`src/theme/host/thought-proxy.ts`<br>`src/theme/client/ui/PrismSettingsSection.tsx` | `thought-specs` | `portable-implemented` — Uses existing native disclosure; provider quality and every optional title/tool path have no new native acceptance here. |
| **microtask-cache-backfill** — Independent cache backfill on disclosure reopen/native route remount before first observed rAF; off restores owners and re-enable can warm again. | `vendor/thought-translator/thought-client.js` | `src/theme/client/runtime/thought-translator.ts`<br>`src/theme/client/runtime/text-cache.ts` | `thought-specs`<br>`native-thought` | `portable-implemented` — Historical deterministic browser RPC record; text/icon identities and trusted clicks observed. No replacement controller, OS paint or live provider quality claim. |

### 6 · `inlineDiff` — Inline Diff Preview

**规格文件（1）：** `vendor/inline-diff/inline-diff-client.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **read-only-diff** — Read-only git/untracked/snapshot/binary previews, cancellation, path boundaries and original trigger ownership. | `vendor/inline-diff/inline-diff-client.js` | `src/theme/client/runtime/inline-diff-client.ts`<br>`src/theme/host/inline-diff.ts` | `diff-specs` | `portable-implemented` — Preview/Omni handoff only; no native patch application, executor replacement or private Antigravity file-open port. |

### 7 · `wallpaper` — Background Wallpaper Studio

**规格文件（3）：** `vendor/wallpaper/wallpaper-client.js`<br>`vendor/wallpaper/settings-ui-i18n.js`<br>`vendor/wallpaper/wallpaper-settings-ui.js`
**builder/support 文件（29）：** `vendor/wallpaper/optics-color.js`<br>`vendor/wallpaper/optics-vision.js`<br>`vendor/wallpaper/optics-dna.js`<br>`vendor/wallpaper/optics-tokens.js`<br>`vendor/wallpaper/optics-css-stages.js`<br>`vendor/wallpaper/optics-css-theater.js`<br>`vendor/wallpaper/optics-css-surfaces.js`<br>`vendor/wallpaper/optics-css-secondary.js`<br>`vendor/wallpaper/optics-css.js`<br>`vendor/wallpaper/optics-layout.js`<br>`vendor/wallpaper/mica-sampler.js`<br>`vendor/wallpaper/living-stage.js`<br>`vendor/wallpaper/home-plaque.js`<br>`vendor/wallpaper/webgl-stage.js`<br>`vendor/wallpaper/master-shaders.js`<br>`vendor/wallpaper/wallpaper-procedural.js`<br>`vendor/wallpaper/runtime-curator.js`<br>`vendor/wallpaper/stage-bridge.js`<br>`vendor/wallpaper/optics-vars-applier.js`<br>`vendor/wallpaper/runtime-dom.js`<br>`vendor/wallpaper/live-scene-worker-src.js`<br>`vendor/wallpaper/live-scene-stage.js`<br>`vendor/wallpaper/wallpaper-admire.js`<br>`vendor/wallpaper/wallpaper-runtime.js`<br>`vendor/wallpaper/hud-i18n.js`<br>`vendor/wallpaper/hud-styles.js`<br>`vendor/wallpaper/wallpaper-hud.js`<br>`src/daemon/wallpaper-runtime-lifecycle.mjs`<br>`src/daemon/wallpaper-we-bridge.mjs`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **local-media-shell** — Local image/video, fit/opacity/blur/dim controls, authenticated stream and pause/cleanup. | `vendor/wallpaper/wallpaper-client.js`<br>`vendor/wallpaper/settings-ui-i18n.js`<br>`vendor/wallpaper/wallpaper-settings-ui.js` | `src/theme/client/runtime/wallpaper-controller.ts`<br>`src/theme/host/wallpaper-service.ts`<br>`src/theme/client/ui/PrismSettingsSection.tsx` | `wallpaper-specs` | `portable-implemented` — Narrow existing local-media scope. Three-file L0 shell is not the complete beta.10 optical/curator pipeline. |
| **optics-runtime-and-director** — 24-file L1: color/vision/DNA, token/CSS stages, mica sampling, living/WebGL/procedural/live-scene stages, plaque, curator, stage bridge, admire and runtime. | `vendor/wallpaper/optics-color.js`<br>`vendor/wallpaper/optics-vision.js`<br>`vendor/wallpaper/optics-dna.js`<br>`vendor/wallpaper/optics-tokens.js`<br>`vendor/wallpaper/optics-css-stages.js`<br>`vendor/wallpaper/optics-css-theater.js`<br>`vendor/wallpaper/optics-css-surfaces.js`<br>`vendor/wallpaper/optics-css-secondary.js`<br>`vendor/wallpaper/optics-css.js`<br>`vendor/wallpaper/optics-layout.js`<br>`vendor/wallpaper/mica-sampler.js`<br>`vendor/wallpaper/living-stage.js`<br>`vendor/wallpaper/home-plaque.js`<br>`vendor/wallpaper/webgl-stage.js`<br>`vendor/wallpaper/master-shaders.js`<br>`vendor/wallpaper/wallpaper-procedural.js`<br>`vendor/wallpaper/runtime-curator.js`<br>`vendor/wallpaper/stage-bridge.js`<br>`vendor/wallpaper/optics-vars-applier.js`<br>`vendor/wallpaper/runtime-dom.js`<br>`vendor/wallpaper/live-scene-worker-src.js`<br>`vendor/wallpaper/live-scene-stage.js`<br>`vendor/wallpaper/wallpaper-admire.js`<br>`vendor/wallpaper/wallpaper-runtime.js` | `src/theme/client/runtime/wallpaper-controller.ts`<br>`src/theme/host/wallpaper-service.ts`<br>`src/theme/client/runtime/wallpaper-optics.ts`<br>`src/theme/client/runtime/wallpaper-upstream/optics-color.cjs`<br>`src/theme/client/runtime/wallpaper-upstream/optics-vision.cjs`<br>`src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs`<br>`src/theme/client/runtime/wallpaper-upstream/optics-tokens.cjs`<br>`src/theme/client/runtime/wallpaper-upstream/wallpaper-procedural.cjs`<br>`src/theme/client/runtime/wallpaper-upstream/master-shaders.cjs` | `work-in-progress`<br>`wallpaper-specs` | `pending-validation` — Main owns active builtin/director/stage/tint/bottomAura work; optics adapter/vendor files appeared during this audit. Source presence/basic media specs do not accept all 24 L1 modules. BottomAura also crosses Ch1, outside the 26 channels. |
| **floating-hud** — Separate localized on-demand floating wallpaper HUD and styles. | `vendor/wallpaper/hud-i18n.js`<br>`vendor/wallpaper/hud-styles.js`<br>`vendor/wallpaper/wallpaper-hud.js` | `src/theme/client/ui/PrismSettingsSection.tsx` | `work-in-progress` | `pending-validation` — No standalone native HUD acceptance located; unresolved wallpaper work, not implemented parity. |
| **we-capture-boundary** — Antigravity daemon/WGC/Wallpaper Engine scene runtime and cross-process lifecycle. | `src/daemon/wallpaper-runtime-lifecycle.mjs`<br>`src/daemon/wallpaper-we-bridge.mjs` | `src/theme/host/wallpaper-service.ts` | `host-boundary-review` | `host-boundary` — No native WGC/Steam/WE transport supplied. Static images/video do not implement external live scenes. |

### 8 · `periodicPicker` — Periodic Model Picker

**规格文件（15）：** `vendor/periodic-picker/periodic-picker-stub.js`<br>`vendor/periodic-picker/periodic-i18n-9loc.js`<br>`vendor/periodic-picker/pbr-grain-assets.js`<br>`vendor/periodic-picker/audio-fx.js`<br>`vendor/periodic-picker/model-catalog.js`<br>`vendor/periodic-picker/host-bridge.js`<br>`vendor/periodic-picker/orch-live-badge.js`<br>`vendor/periodic-picker/oled-cyber-screen.js`<br>`vendor/periodic-picker/keyboard-3d-gl.js`<br>`vendor/periodic-picker/bento-ui.js`<br>`vendor/periodic-picker/periodic-picker.js`<br>`vendor/periodic-picker/periodic-2d-style.js`<br>`vendor/periodic-picker/periodic-2d-view.js`<br>`vendor/periodic-picker/periodic-2d-sync.js`<br>`vendor/periodic-picker/periodic-2d-picker.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **catalog-and-renderers** — Lazy 2D table/3D keyboard, catalog/bridge, PBR grain, audio, OLED, Bento and selection synchronization/lifecycle. | `vendor/periodic-picker/periodic-picker-stub.js`<br>`vendor/periodic-picker/pbr-grain-assets.js`<br>`vendor/periodic-picker/audio-fx.js`<br>`vendor/periodic-picker/model-catalog.js`<br>`vendor/periodic-picker/host-bridge.js`<br>`vendor/periodic-picker/orch-live-badge.js`<br>`vendor/periodic-picker/oled-cyber-screen.js`<br>`vendor/periodic-picker/keyboard-3d-gl.js`<br>`vendor/periodic-picker/bento-ui.js`<br>`vendor/periodic-picker/periodic-picker.js`<br>`vendor/periodic-picker/periodic-2d-style.js`<br>`vendor/periodic-picker/periodic-2d-view.js`<br>`vendor/periodic-picker/periodic-2d-sync.js`<br>`vendor/periodic-picker/periodic-2d-picker.js` | `src/theme/client/runtime/native-periodic.ts`<br>`src/theme/client/runtime/native-periodic-2d.ts`<br>`src/theme/client/runtime/native-periodic-bridge.ts`<br>`src/theme/client/runtime/periodic-upstream/pbr-grain-assets.cjs`<br>`src/theme/client/runtime/periodic-upstream/audio-fx.cjs`<br>`src/theme/client/runtime/periodic-upstream/model-catalog.cjs`<br>`src/theme/client/runtime/periodic-upstream/host-bridge.cjs`<br>`src/theme/client/runtime/periodic-upstream/orch-live-badge.cjs`<br>`src/theme/client/runtime/periodic-upstream/oled-cyber-screen.cjs`<br>`src/theme/client/runtime/periodic-upstream/keyboard-3d-gl.cjs`<br>`src/theme/client/runtime/periodic-upstream/bento-ui.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-picker.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-2d-style.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-2d-view.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-2d-sync.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-2d-picker.cjs` | `periodic-specs` | `portable-implemented` — Real native provider/model/effort IDs; modules/selection specs are not exhaustive installed 3D/audio/GPU/locale acceptance. Native lazy loading replaces CDP stub; retained badge is not working Orchestrator. |
| **extended-detail-nine-locales** — Separate 3D nine-locale group/effort/element lore/scenes/auxiliary detail dictionary and resolver. | `vendor/periodic-picker/periodic-i18n-9loc.js`<br>`vendor/periodic-picker/periodic-picker.js` | `src/theme/client/runtime/native-periodic.ts`<br>`src/theme/client/runtime/native-periodic-2d.ts`<br>`src/theme/client/runtime/native-periodic-bridge.ts`<br>`src/theme/client/runtime/periodic-upstream/periodic-i18n-9loc.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-picker.cjs`<br>`src/theme/client/runtime/periodic-upstream/periodic-2d-picker.cjs` | `periodic-native-gap-specs` | `portable-implemented` — Exact upstream locale pack loaded by both native lazy renderers; Prism preference supplies locale. Unit coverage exists; installed renderer-language acceptance remains pending. |
| **real-telemetry-binding** — Bind known native context/cache/speed observations into OLED/Bento instead of permanent offline placeholders. | `vendor/periodic-picker/host-bridge.js`<br>`vendor/periodic-picker/periodic-picker.js`<br>`vendor/periodic-picker/bento-ui.js` | `src/theme/client/runtime/native-periodic-bridge.ts`<br>`src/theme/client/runtime/periodic-telemetry.ts`<br>`src/theme/client/runtime/telemetry-core.ts`<br>`src/theme/client/ui/PrismTelemetryBar.tsx`<br>`src/client.tsx` | `periodic-native-gap-specs`<br>`telemetry-specs` | `portable-implemented` — Per-session in-memory bridge passes only real native projections; missing capacity stays offline, with no fabricated capacity, pulse or quota. Installed Bento projection acceptance remains pending. |
| **orchestrator-live-badge** — Antigravity Orchestrator live badge and host-specific model/agent state. | `vendor/periodic-picker/orch-live-badge.js`<br>`vendor/periodic-picker/host-bridge.js` | `src/theme/client/runtime/native-periodic-bridge.ts` | `host-boundary-review` | `host-boundary` — No matching native Orchestrator contract. A bundled badge module, native subagent count or placeholder does not establish this capability. |

### 9 · `settings` — Settings Panel & Full Locales

**规格文件（8）：** `src/runtime/i18n-tr-locale.js`<br>`i18n-locales.js`<br>`assets/brand-mark-svg.js`<br>`vendor/clawd-mascot/tavern-atlas-data.js`<br>`vendor/clawd-mascot/octopath-stage-webgl.js`<br>`src/runtime/i18n-ext-beta4.js`<br>`settings-panel.js`<br>`src/runtime/settings-ext-beta4.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **native-settings-and-extensions** — Native settings, nine-language Prism UI, performance/reduced-motion/quota/font extensions, brand and reversible access. | `src/runtime/i18n-tr-locale.js`<br>`i18n-locales.js`<br>`assets/brand-mark-svg.js`<br>`src/runtime/i18n-ext-beta4.js`<br>`settings-panel.js`<br>`src/runtime/settings-ext-beta4.js` | `src/theme/client/ui/PrismSettingsSection.tsx`<br>`src/theme/client/ui/RuntimeSettings.tsx`<br>`src/theme/client/ui/NativeTypographySettings.tsx`<br>`src/theme/shared/i18n.ts`<br>`src/client.tsx` | `settings-specs`<br>`assets-specs` | `portable-implemented` — Native forms/theme setters replace CDP panel injection. Bounded settings behavior is not every Dock submodule. |
| **existing-casting-stage** — Embedded tavern atlas and WebGL/Canvas2D casting stage, species switches, fallback and close cleanup. | `vendor/clawd-mascot/tavern-atlas-data.js`<br>`vendor/clawd-mascot/octopath-stage-webgl.js` | `src/theme/client/runtime/upstream-dual-mascot-rig.js`<br>`src/theme/client/ui/PrismSettingsSection.tsx` | `mascot-specs` | `portable-implemented` — Native file embeds upstream f471395 art/stage modules. Existing component evidence exercises Canvas2D fallback; beta.10 lazy-stage wrapper/actual WebGL are not accepted by it. |

### 10 · `mascot` — Dual Mascot Rig

**规格文件（3）：** `src/runtime/mascot-hop-transition.js`<br>`src/runtime/mascot-winter-decor.js`<br>`dual-mascot-rig.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **species-rig** — Original multi-species/mini art, roster, pointer interaction and reversible stage lifetime. | `dual-mascot-rig.js` | `src/theme/client/runtime/upstream-dual-mascot-rig.js`<br>`src/theme/client/runtime/deepy-mascot.ts` | `mascot-specs` | `portable-implemented` — Existing rig only. Concurrent bond/Codex, beta.10 hop and winter wardrobe are separate requirements. |
| **hop-and-winter** — Separate hop transition across surfaces and winter companion decoration modules. | `src/runtime/mascot-hop-transition.js`<br>`src/runtime/mascot-winter-decor.js` | `src/theme/client/runtime/deepy-mascot.ts`<br>`src/theme/client/runtime/upstream-dual-mascot-rig.js`<br>`src/theme/client/runtime/upstream-mascot-hop-transition.cjs`<br>`src/theme/client/runtime/upstream-mascot-winter-decor.cjs` | `work-in-progress` | `pending-validation` — Known coordinated Lagrange/main work: hop/winter modules and integration appeared during this audit; not accepted here. Seasonal snow is not wardrobe, and file presence is not proof of installed cross-surface transition/lifecycle. |

### 10.5 · `mascotBond` — Mascot Bond & Codex UI

**规格文件（3）：** `src/runtime/mascot-bond-core.js`<br>`src/runtime/mascot-bond-i18n.js`<br>`src/runtime/mascot-codex-ui.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **bond-and-codex** — Distinct channel 10.5: affinity/progression/event persistence, localization and on-demand Codex discovery UI. | `src/runtime/mascot-bond-core.js`<br>`src/runtime/mascot-bond-i18n.js`<br>`src/runtime/mascot-codex-ui.js` | `src/theme/client/runtime/mascot-codex.ts`<br>`src/theme/client/runtime/upstream-mascot-bond-core.cjs`<br>`src/theme/client/runtime/upstream-mascot-bond-i18n.cjs`<br>`src/theme/client/runtime/upstream-mascot-codex-ui.cjs`<br>`src/theme/client/deferred/mascot-codex.ts` | `work-in-progress`<br>`mascot-work-specs` | `pending-validation` — Lagrange owns full implementation/15th chunk. Files/new specs exist; installed save/reload/disable/unload acceptance not supplied for this work. |

### 11 · `suggester` — Prompt Suggester

**规格文件（2）：** `vendor/prompt-suggester/suggester-client.js`<br>`vendor/prompt-suggester/suggester-settings-ui.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **ghost-and-config** — Opt-in next-prompt ghost, Tab/Escape/IME rules, session/turn/locale TTL cache, streaming/menu suppression and provider/model/expiry settings. | `vendor/prompt-suggester/suggester-client.js`<br>`vendor/prompt-suggester/suggester-settings-ui.js` | `src/theme/client/runtime/prompt-suggester.ts`<br>`src/theme/host/suggester-service.ts`<br>`src/theme/client/ui/PrismSettingsSection.tsx` | `suggester-specs` | `portable-implemented` — Existing cache/stale-request specs; no fresh background-completion/provider-quality native run. Shared profile protocol/lifecycle gaps under prismDock. |

### 12 · `homeStudio` — Home Studio Dashboard

**规格文件（4）：** `usage-core.js`<br>`src/runtime/home-studio-storage.js`<br>`src/runtime/home-studio-expand.js`<br>`home-studio-panel.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **usage-expand-and-storage** — Real usage cards, persisted responsive compact/expanded columns and on-demand read-only Session storage statistics. | `usage-core.js`<br>`src/runtime/home-studio-storage.js`<br>`src/runtime/home-studio-expand.js`<br>`home-studio-panel.js` | `src/theme/client/ui/HomeStudioPanel.tsx`<br>`src/theme/client/ui/PrismHomeWidget.tsx`<br>`src/theme/client/runtime/usage-core.ts`<br>`src/theme/client/runtime/upstream-home-expand.cjs`<br>`src/theme/client/ui/NativeStorageSettings.tsx`<br>`src/theme/host/native-storage.ts` | `home-specs`<br>`native-studio`<br>`native-boundaries` | `portable-implemented` — Native current-file stats differ from Antigravity storage analysis: no attachments/old generations, auto archive/deletion or fabricated process/provider metrics. |
| **upstream-data-boundaries** — Antigravity process/cascade/storage attribution and quota pools absent from public native projections. | `usage-core.js`<br>`src/runtime/home-studio-storage.js`<br>`home-studio-panel.js` | `src/theme/client/runtime/usage-collector.ts`<br>`src/theme/host/native-storage.ts` | `home-specs`<br>`host-boundary-review` | `host-boundary` — Available native data shown; absent data stays unknown. Native Session listing is unpaginated, so client caps do not bound all backend work. |

### 13 · `telemetry` — Telemetry Bar & Physical Vial

**规格文件（6）：** `vial-core.js`<br>`vendor/pulse-dashboard/capsule-skin.js`<br>`vendor/pulse-dashboard/telemetry-popover-layout.js`<br>`vendor/pulse-dashboard/telemetry-speed-card.js`<br>`pulse-vial-bridge.js`<br>`vendor/pulse-dashboard/inline-fallback.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **vial-popovers-and-speed-card** — Vial/capsule, anchored popovers, speed/TTFT/cache/tokens, separate speed card, card order and inline fallback. | `vial-core.js`<br>`vendor/pulse-dashboard/capsule-skin.js`<br>`vendor/pulse-dashboard/telemetry-popover-layout.js`<br>`vendor/pulse-dashboard/telemetry-speed-card.js`<br>`pulse-vial-bridge.js`<br>`vendor/pulse-dashboard/inline-fallback.js` | `src/theme/client/runtime/upstream-context-vial.cjs`<br>`src/theme/client/runtime/context-bottle.ts`<br>`src/theme/client/runtime/telemetry-core.ts`<br>`src/theme/client/ui/PrismTelemetryBar.tsx`<br>`src/theme/client/ui/TelemetrySettings.tsx`<br>`src/theme/client/ui/useTelemetryPopoverPosition.ts` | `telemetry-specs` | `portable-implemented` — Native projection/React mapping for six upstream modules; no fresh complete native visual/GPU run. Missing capacity stays unknown. |
| **native-quota-and-subagents** — Usage/quota/subagent observations and live Session status stay native. | `pulse-vial-bridge.js`<br>`vendor/pulse-dashboard/inline-fallback.js` | `src/theme/client/runtime/usage-collector.ts`<br>`src/client.tsx`<br>`src/theme/client/ui/PrismTelemetryBar.tsx` | `telemetry-specs`<br>`home-specs` | `native-owned` — Only supplied quota groups/metrics rendered. Native subagents are not Antigravity Swarm or Orchestrator. |

### 14 · `effortSlider` — Reasoning Effort Slider

**规格文件（5）：** `crystal-prism-core.js`<br>`src/runtime/orch-crystal-panel.js`<br>`vendor/effort-slider/model-sync-helper.js`<br>`vendor/effort-slider/upstream-client.js`<br>`vendor/effort-slider/slider-coexist.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **native-effort-and-crystal** — Reasoning-effort memory, model sync and material/crystal controls over native effort radios. | `crystal-prism-core.js`<br>`vendor/effort-slider/model-sync-helper.js`<br>`vendor/effort-slider/upstream-client.js`<br>`vendor/effort-slider/slider-coexist.js` | `src/theme/client/runtime/effort-slider.ts`<br>`src/theme/client/runtime/effort-menu-bridge.ts`<br>`src/theme/client/runtime/crystal-prism-bar.ts` | `effort-specs` | `portable-implemented` — Ordinary native model reasoning; crystal lifecycle/native focus/selection tests are not an upstream Orchestrator Auto mode. |
| **orchestrator-auto-panel** — Separate orch-crystal-panel detects Antigravity Orchestrator rows and displays the untunable Auto/status crystal. | `src/runtime/orch-crystal-panel.js` | — | `host-boundary-review`<br>`effort-specs` | `host-boundary` — No native Orchestrator model-row contract. data-orch-crystal-canvas on an ordinary native crystal is a rendering marker, not proof of this panel. |

### 15 · `workbenchEnhancer` — Workbench Deep-Surface Enhancer

**规格文件（4）：** `src/runtime/host-style-index.js`<br>`src/runtime/sidebar-motion.js`<br>`src/runtime/middle-autoscroll.js`<br>`host-workbench-enhancer.js`
**builder/support 文件（1）：** `vendor/workbench/overlay-scrollbar-clip.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **native-workbench-and-scroll** — Sidebar fold/restyle/selection motion, long-code/step handling, bottom-scroll motion and cancellable middle hold/cruise. | `src/runtime/host-style-index.js`<br>`src/runtime/sidebar-motion.js`<br>`src/runtime/middle-autoscroll.js`<br>`host-workbench-enhancer.js` | `src/theme/client/runtime/workbench-enhancer.ts`<br>`src/theme/client/runtime/motion-choreography.ts`<br>`src/theme/client/runtime/middle-autoscroll.ts`<br>`src/native-layout.ts` | `workbench-specs`<br>`native-middle` | `portable-implemented` — Native selectors/geometry owners replace Antigravity style-index/fiber routes; not blanket pixel/behavior parity. |
| **fixed-overlay-scrollbar-clip** — Builder prepends guard for Antigravity fixed overlay-scrollbars escaping the autoscroll viewport. | `vendor/workbench/overlay-scrollbar-clip.js` | `src/native-layout.ts`<br>`src/native-layout.css` | `workbench-specs`<br>`chrome-specs` | `host-boundary` — Harness owns scrollport/scrollbar geometry. No corresponding fixed overlay scrollbar mapped; extra builder module is accounted for, not silently marked ported. |

### 16 · `contextMenu` — Context Menu & /btw Side Chat

**规格文件（1）：** `context-menu-btw.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **selection-menu-and-draft** — Localized selection menu, copy, draft-preserving slash-text insertion; Shift+right-click yields native menu. | `context-menu-btw.js` | `src/theme/client/runtime/context-menu-btw.ts`<br>`src/theme/client/runtime/prism-api.ts` | `context-menu-specs` | `portable-implemented` — Draft preparation only; no model submission or host execution semantics inferred from a string. |
| **native-command-availability** — Check real native command availability before presenting semantic BTW/Learn/Grill-me actions as commands. | `context-menu-btw.js` | `src/theme/client/runtime/context-menu-btw.ts`<br>`src/native-command-availability.ts`<br>`src/client.tsx` | `command-review`<br>`context-menu-specs` | `portable-implemented` — The active session's public Harness command catalog gates menu entries; command/preset changes and reconnect refresh the fail-closed snapshot, and stale rows are checked again before insertion. Skill discovery and command handlers remain owned by Harness. |

### 17 · `projectPartitions` — Project Partitions 3-Level Hierarchy

**规格文件（3）：** `vendor/project-partitions/partitions-ui.js`<br>`vendor/project-partitions/partitions-host.js`<br>`vendor/project-partitions/partitions-client.js`
**builder/support 文件（2）：** `src/cdp/partitions-binding.cjs`<br>`src/daemon/project-partitions-rpc.mjs`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **native-project-assignment** — Create/edit/collapse partitions and assign existing workspaces through persistent metadata/native actions. | `vendor/project-partitions/partitions-ui.js`<br>`vendor/project-partitions/partitions-host.js`<br>`vendor/project-partitions/partitions-client.js`<br>`src/cdp/partitions-binding.cjs`<br>`src/daemon/project-partitions-rpc.mjs` | `src/native-organization.tsx`<br>`src/theme/shared/organization.ts`<br>`src/client.tsx` | `chat-specs` | `portable-implemented` — Accessible native selects replace host DOM drag/drop. Archive/deletion/execution stay native; organization does not move files or bypass Chat admission. |

### 18 · `sidePanelVtabs` — Side Panel Vertical Tabs

**规格文件（12）：** `vendor/side-panel-vtabs/vtabs-constants.js`<br>`vendor/side-panel-vtabs/vtabs-dom.js`<br>`vendor/side-panel-vtabs/vtabs-dom-actions.js`<br>`vendor/side-panel-vtabs/vtabs-fiber.js`<br>`vendor/side-panel-vtabs/vtabs-sash.js`<br>`vendor/side-panel-vtabs/vtabs-collapsed-ux.js`<br>`vendor/side-panel-vtabs/vtabs-motion.js`<br>`vendor/side-panel-vtabs/vtabs-controller.js`<br>`vendor/side-panel-vtabs/vtabs-layout.css`<br>`vendor/side-panel-vtabs/vtabs-layout-cluster.css`<br>`vendor/side-panel-vtabs/vtabs-theme.css`<br>`vendor/side-panel-vtabs/vtabs-theme-light.css`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **additive-native-navigator** — Optional vertical keyboard navigator selects existing current-session tab IDs, preserving resource lifetime/focus. | `vendor/side-panel-vtabs/vtabs-constants.js`<br>`vendor/side-panel-vtabs/vtabs-dom.js`<br>`vendor/side-panel-vtabs/vtabs-dom-actions.js`<br>`vendor/side-panel-vtabs/vtabs-fiber.js`<br>`vendor/side-panel-vtabs/vtabs-sash.js`<br>`vendor/side-panel-vtabs/vtabs-collapsed-ux.js`<br>`vendor/side-panel-vtabs/vtabs-motion.js`<br>`vendor/side-panel-vtabs/vtabs-controller.js`<br>`vendor/side-panel-vtabs/vtabs-layout.css`<br>`vendor/side-panel-vtabs/vtabs-layout-cluster.css`<br>`vendor/side-panel-vtabs/vtabs-theme.css`<br>`vendor/side-panel-vtabs/vtabs-theme-light.css` | `src/native-sidebar.tsx`<br>`src/native-guide.tsx`<br>`src/theme/shared/native-sidebar.ts` | `sidebar-specs`<br>`native-boundaries` | `portable-implemented` — Additive public header utility, not the twelve-file Antigravity rail just because navigation is vertical. |
| **rail-fiber-sash-and-fullscreen** — Strip replacement, fiber actions, sash sizing, pinned/hover/corridor/close guard/top cluster/motion and rail CSS. | `vendor/side-panel-vtabs/vtabs-constants.js`<br>`vendor/side-panel-vtabs/vtabs-dom.js`<br>`vendor/side-panel-vtabs/vtabs-dom-actions.js`<br>`vendor/side-panel-vtabs/vtabs-fiber.js`<br>`vendor/side-panel-vtabs/vtabs-sash.js`<br>`vendor/side-panel-vtabs/vtabs-collapsed-ux.js`<br>`vendor/side-panel-vtabs/vtabs-motion.js`<br>`vendor/side-panel-vtabs/vtabs-controller.js`<br>`vendor/side-panel-vtabs/vtabs-layout.css`<br>`vendor/side-panel-vtabs/vtabs-layout-cluster.css`<br>`vendor/side-panel-vtabs/vtabs-theme.css`<br>`vendor/side-panel-vtabs/vtabs-theme-light.css` | `src/native-sidebar.tsx` | `host-boundary-review`<br>`sidebar-specs`<br>`native-boundaries` | `host-boundary` — No public fullscreen header append slot or provider dynamic-title/layout subscription. Adopted titles sampled on open/notification. Fullscreen rail/horizontal-strip replacement remains unimplemented. |

### 19 · `customAssets` — Custom CSS & Global UI/Terminal Fonts

**规格文件（3）：** `vendor/custom-assets/custom-assets-i18n.js`<br>`vendor/custom-assets/terminal-font-sync.js`<br>`vendor/custom-assets/custom-assets-client.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **custom-css-and-body-fonts** — Custom CSS editor/hot reload with upstream sanitizer; native UI/chat/code typography and safe custom font stacks. | `vendor/custom-assets/custom-assets-i18n.js`<br>`vendor/custom-assets/terminal-font-sync.js`<br>`vendor/custom-assets/custom-assets-client.js` | `src/theme/host/upstream-custom-css.js`<br>`src/theme/host/custom-css-service.ts`<br>`src/theme/client/runtime/custom-css.ts`<br>`src/theme/client/runtime/font-customizer.ts`<br>`src/theme/client/ui/CustomCssSettings.tsx`<br>`src/theme/client/ui/NativeTypographySettings.tsx` | `assets-specs` | `portable-implemented` — Native profile paths/authenticated settings replace Antigravity config; no iframe CSS injection or terminal renderer replacement. |
| **terminal-font-owner** — Native theme typography preference owns terminal font application. | `vendor/custom-assets/terminal-font-sync.js` | `src/client.tsx`<br>`src/theme/client/ui/NativeTypographySettings.tsx`<br>`src/theme/shared/native-appearance.ts` | `assets-specs` | `native-owned` — Native setters map preference; upstream observer/terminal bridge internals not ported. Native typography script not rerun here. |

### 20 · `prismDock` — Unified Prism Dock & Settings Studio

**规格文件（23）：** `vendor/prism-dock/dock-shell.js`<br>`vendor/prism-dock/dock-tokens.css`<br>`vendor/prism-dock/dock-layout.css`<br>`vendor/prism-dock/dock-components.css`<br>`vendor/prism-dock/dock-i18n-cjk.js`<br>`vendor/prism-dock/dock-i18n-latin.js`<br>`vendor/prism-dock/dock-i18n-v2-cjk.js`<br>`vendor/prism-dock/dock-i18n-v2-latin.js`<br>`vendor/prism-dock/dock-bridges.js`<br>`vendor/prism-dock/dock-store.js`<br>`vendor/prism-dock/dock-ui-kit.js`<br>`vendor/prism-dock/dock-tab-appearance.js`<br>`vendor/prism-dock/dock-tab-wallpaper-optics.js`<br>`vendor/prism-dock/dock-tab-wallpaper.js`<br>`vendor/prism-dock/dock-tab-workspace.js`<br>`vendor/prism-dock/dock-tab-mascot.js`<br>`vendor/prism-dock/dock-tab-ai-profiles.js`<br>`vendor/prism-dock/dock-tab-ai.js`<br>`vendor/prism-dock/dock-tab-system-modules.js`<br>`vendor/prism-dock/dock-tab-system-about.js`<br>`vendor/prism-dock/dock-tab-system.js`<br>`src/runtime/theme-toggle.js`<br>`vendor/prism-dock/dock-host-trigger.js`
**builder/support 文件（11）：** `vendor/prism-dock/dock-mascot-stage.js`<br>`vendor/prism-dock/dock-wp-gallery-filter.js`<br>`vendor/prism-dock/dock-wp-gallery.js`<br>`vendor/prism-dock/dock-we-props-parser.js`<br>`vendor/prism-dock/dock-we-props.js`<br>`src/daemon/llm-profiles-service.mjs`<br>`src/daemon/llm-profiles-ops.mjs`<br>`src/daemon/llm-legacy-sync.mjs`<br>`src/daemon/config-snapshot-service.mjs`<br>`src/daemon/prism-dock-rpc.mjs`<br>`vendor/thought-translator/translator-service.mjs`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **native-settings-navigation** — Native tabs/panels, appearance/workspace/mascot/AI/system controls, localized shell, exact launcher visibility and plugin actions. | `vendor/prism-dock/dock-shell.js`<br>`vendor/prism-dock/dock-tokens.css`<br>`vendor/prism-dock/dock-layout.css`<br>`vendor/prism-dock/dock-components.css`<br>`vendor/prism-dock/dock-i18n-cjk.js`<br>`vendor/prism-dock/dock-i18n-latin.js`<br>`vendor/prism-dock/dock-i18n-v2-cjk.js`<br>`vendor/prism-dock/dock-i18n-v2-latin.js`<br>`vendor/prism-dock/dock-bridges.js`<br>`vendor/prism-dock/dock-store.js`<br>`vendor/prism-dock/dock-ui-kit.js`<br>`vendor/prism-dock/dock-tab-appearance.js`<br>`vendor/prism-dock/dock-tab-wallpaper-optics.js`<br>`vendor/prism-dock/dock-tab-wallpaper.js`<br>`vendor/prism-dock/dock-tab-workspace.js`<br>`vendor/prism-dock/dock-tab-mascot.js`<br>`vendor/prism-dock/dock-tab-ai-profiles.js`<br>`vendor/prism-dock/dock-tab-ai.js`<br>`vendor/prism-dock/dock-tab-system-modules.js`<br>`vendor/prism-dock/dock-tab-system-about.js`<br>`vendor/prism-dock/dock-tab-system.js`<br>`vendor/prism-dock/dock-host-trigger.js` | `src/theme/client/ui/PrismSettingsSection.tsx`<br>`src/theme/client/ui/EnhancerSettings.tsx`<br>`src/theme/client/ui/TelemetrySettings.tsx`<br>`src/native-guide.tsx`<br>`src/native-release.ts`<br>`src/client.tsx` | `settings-specs`<br>`sidebar-specs`<br>`native-boundaries` | `portable-implemented` — Native forms/provider UI replaces Dock shell/store/bridge; bounded controls do not establish full six-tab Dock/submodule parity. |
| **field-search-and-modified-view** — Cross-tab field index, keyboard search cards, destination focus/highlight and modified-only/per-field reset view. | `vendor/prism-dock/dock-shell.js`<br>`vendor/prism-dock/dock-ui-kit.js` | `src/theme/client/ui/PrismSettingsSection.tsx`<br>`src/theme/client/ui/PrismSettings.module.css`<br>`src/theme/shared/i18n.ts` | `settings-search-specs` | `portable-implemented` — Search setting title/key, filter modified values, focus/highlight its native row and reset one field through the existing revision-safe setter. Component acceptance exists; installed UI acceptance remains pending. |
| **bounded-config-snapshots** — Redacted max-five config snapshot history, list/diff/preview and deliberate restore independent of secrets. | `vendor/prism-dock/dock-tab-system.js`<br>`src/daemon/config-snapshot-service.mjs` | `src/theme/client/ui/PrismSettingsSection.tsx`<br>`src/theme/host/config-snapshot-service.ts`<br>`src/theme/host/prism-gateway.ts`<br>`src/theme/shared/schema.ts`<br>`src/settings.ts`<br>`tests/config-snapshot-service.spec.ts` | `settings-gap-review`<br>`native-prism-gaps` | `portable-implemented` — Host stores only sanitized Prism settings, retains at most five snapshots, supports list/preview/diff and creates a pre-restore snapshot before revision-safe restore; credentials, native Sessions and arbitrary host configuration remain excluded. |
| **auxiliary-provider-protocols** — Auxiliary profiles with OpenAI-compatible/Gemini/Anthropic protocol-specific discovery/testing and per-feature binding. | `vendor/prism-dock/dock-tab-ai-profiles.js`<br>`src/daemon/llm-profiles-service.mjs`<br>`src/daemon/llm-profiles-ops.mjs`<br>`src/daemon/llm-legacy-sync.mjs`<br>`vendor/thought-translator/translator-service.mjs` | `src/theme/host/thought-proxy.ts`<br>`src/theme/host/suggester-service.ts`<br>`src/theme/host/enhancer-service.ts`<br>`src/theme/host/prism-gateway.ts`<br>`src/theme/client/ui/PrismSettingsSection.tsx`<br>`tests/auxiliary-profiles-protocols.spec.ts` | `profile-gap-review`<br>`native-prism-gaps` | `portable-implemented` — Gemini and Anthropic discovery/testing now use protocol-specific native envelopes for optional Prism auxiliary endpoints. Harness remains the main-chat provider owner; shared SSRF and permission policy remains in force. |
| **auxiliary-profile-lifecycle** — Profile enable/disable/delete, binding fallback or paused-needs-profile, undo and stale-model reconciliation across auxiliary features. | `vendor/prism-dock/dock-tab-ai-profiles.js`<br>`src/daemon/llm-profiles-service.mjs`<br>`src/daemon/llm-profiles-ops.mjs`<br>`src/daemon/llm-legacy-sync.mjs` | `src/theme/host/thought-proxy.ts`<br>`src/theme/host/suggester-service.ts`<br>`src/theme/host/enhancer-service.ts`<br>`src/theme/host/prism-gateway.ts`<br>`tests/auxiliary-profiles-protocols.spec.ts` | `profile-gap-review`<br>`native-prism-gaps` | `portable-implemented` — Disable/delete now select fallback or paused-needs-profile, reconcile stale models and coordinate revision-guarded undo across Suggester and Enhancer. The host event boundary is coordinated without claiming a broader filesystem transaction. |
| **circular-theme-transition** — 360ms circular light/dark reveal using native theme preference. | `src/runtime/theme-toggle.js` | `src/theme/client/runtime/native-theme-transition.ts`<br>`src/theme/client/ui/NativeThemeToggle.tsx` | `work-in-progress` | `pending-validation` — Main owns implementation. Source/new unit spec existence is not installed motion/reduced-motion/focus acceptance. |
| **beta10-lazy-casting-panel** — Dock on-demand mascot-stage-open bundle and panel wrapper around existing tavern engine. | `vendor/prism-dock/dock-mascot-stage.js`<br>`vendor/prism-dock/dock-tab-mascot.js` | `src/theme/client/runtime/upstream-dual-mascot-rig.js`<br>`src/theme/client/ui/PrismSettingsSection.tsx` | `mascot-specs`<br>`work-in-progress` | `pending-validation` — Older native casting stage exists; beta.10 dock-mascot-stage wrapper/concurrent Codex integration not accepted by old Canvas2D test. |
| **wallpaper-gallery-and-filters** — Lazy two-zone gallery, source/search/favorites/recent undo and bounded thumbnail pool. | `vendor/prism-dock/dock-wp-gallery-filter.js`<br>`vendor/prism-dock/dock-wp-gallery.js`<br>`vendor/prism-dock/dock-tab-wallpaper.js` | `src/theme/host/wallpaper-service.ts`<br>`src/theme/client/ui/PrismSettingsSection.tsx` | `work-in-progress`<br>`wallpaper-specs` | `pending-validation` — Within main wallpaper audit. Local selection is not complete gallery; builtin/director/stage/tint remain unaccepted. |
| **we-scene-properties** — Lazy safe WE schema/condition/color parser and localized scene property editor. | `vendor/prism-dock/dock-we-props-parser.js`<br>`vendor/prism-dock/dock-we-props.js`<br>`vendor/prism-dock/dock-tab-wallpaper.js` | — | `host-boundary-review` | `host-boundary` — Pure parser is portable; working native scene editor needs absent WE schema/control/capture transport. Local wallpaper picker does not satisfy it. |
| **dock-host-dlc-and-system-services** — Pinned nonclosable iframe Dock, core/DLC lifecycle/catalog, archive/restore and daemon/Go diagnostics. | `vendor/prism-dock/dock-host-trigger.js`<br>`vendor/prism-dock/dock-tab-system-modules.js`<br>`vendor/prism-dock/dock-tab-system.js`<br>`vendor/prism-dock/dock-tab-system-about.js`<br>`src/daemon/prism-dock-rpc.mjs` | `src/native-release.ts`<br>`src/native-guide.tsx` | `host-boundary-review` | `host-boundary` — Native plugin manager/theme registration owns packages. No converted DLC assets or awaitable exit archive transaction; keepMounted is not pinned Dock. Portable snapshots remain separate gap. |

### 22 · `visualAccents` — Visual Accents (Bubble Material & Duotone Permission Icons)

**规格文件（1）：** `src/runtime/visual-accents.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **bubble-and-permission-art** — Classic/prism/aura user bubbles and reversible permission artwork on real native controls. | `src/runtime/visual-accents.js` | `src/native-layout.ts`<br>`src/native-permission-icons.ts`<br>`src/theme/client/runtime/upstream-permission-artwork.ts`<br>`src/theme/client/styles/prism-core.css` | `visual-specs` | `portable-implemented` — Native permission meanings remain authoritative. Artwork does not recreate Antigravity request_review/default/auto/turbo execution policy. |

### 23 · `promptEnhancer` — Prompt Enhancer

**规格文件（3）：** `vendor/prompt-enhancer/prompt-enhancer-i18n.js`<br>`vendor/prompt-enhancer/prompt-enhancer-panel.js`<br>`vendor/prompt-enhancer/prompt-enhancer-client.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **explicit-enhance-and-restore** — Three upstream i18n/panel/client modules behind separate native chunk; explicit enhance, same-draft replacement and restore. | `vendor/prompt-enhancer/prompt-enhancer-i18n.js`<br>`vendor/prompt-enhancer/prompt-enhancer-panel.js`<br>`vendor/prompt-enhancer/prompt-enhancer-client.js` | `src/theme/client/runtime/adaptation-upstream/prompt-enhancer-i18n.cjs`<br>`src/theme/client/runtime/adaptation-upstream/prompt-enhancer-panel.cjs`<br>`src/theme/client/runtime/adaptation-upstream/prompt-enhancer-client.cjs`<br>`src/theme/client/deferred/adaptation-prompt.ts`<br>`src/theme/host/enhancer-service.ts`<br>`src/theme/client/ui/EnhancerSettings.tsx` | `enhancer-specs`<br>`native-studio` | `portable-implemented` — References/attachments/pending/session changes refuse unsafe replacement; no auto submit. Auxiliary profile gaps under prismDock. |

### 24 · `contextGuard` — Context Guard & Auto-Compact

**规格文件（3）：** `vendor/context-guard/context-guard-i18n.js`<br>`vendor/context-guard/context-guard-shield.js`<br>`vendor/context-guard/context-guard-client.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **pressure-and-safe-compact** — Three shield/i18n/client modules with known native pressure, countdown/idle guards, approval/reference/attachment protection and native /compact. | `vendor/context-guard/context-guard-i18n.js`<br>`vendor/context-guard/context-guard-shield.js`<br>`vendor/context-guard/context-guard-client.js` | `src/theme/client/runtime/adaptation-upstream/context-guard-i18n.cjs`<br>`src/theme/client/runtime/adaptation-upstream/context-guard-shield.cjs`<br>`src/theme/client/runtime/adaptation-upstream/context-guard-client.cjs`<br>`src/theme/client/deferred/adaptation-context.ts` | `enhancer-specs`<br>`native-studio` | `portable-implemented` — Specs cover branches; historical native case is idle/below threshold and does not prove auto compaction in a real high-pressure session. Unknown capacity disables auto behavior. |
| **editable-clean-restart** — Prepare editable conversation brief in new native blank chat on deliberate action. | `vendor/context-guard/context-guard-client.js` | `src/client.tsx`<br>`src/theme/client/deferred/adaptation-context.ts` | `enhancer-specs` | `portable-implemented` — No hidden prompt submit/executor takeover. Native runtime script exists but no fresh installed result created here. |

### 25 · `composerDrafts` — Composer Draft Persistence

**规格文件（2）：** `vendor/composer-drafts/composer-drafts-dom.js`<br>`vendor/composer-drafts/composer-drafts-client.js`
**builder/support 文件（2）：** `src/daemon/composer-drafts-store.mjs`<br>`src/daemon/composer-drafts-rpc.mjs`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **native-semantic-drafts** — Restore actual native semantic draft including reference chips/attachments across route/restart. | `vendor/composer-drafts/composer-drafts-dom.js`<br>`vendor/composer-drafts/composer-drafts-client.js`<br>`src/daemon/composer-drafts-store.mjs`<br>`src/daemon/composer-drafts-rpc.mjs` | `src/client.tsx`<br>`src/theme/client/runtime/prism-api.ts` | `native-draft-contract`<br>`draft-acceptance-script` | `native-owned` — Harness dsh.conversation sole owner; no duplicate plain-text store/80-entry policy or fake off toggle. Upstream daemon persistence code is not ported. |

### 26 · `hostPerf` — Antigravity Host Performance Accelerator

**规格文件（2）：** `src/runtime/host-perf-accelerator.js`<br>`src/runtime/host-media-reclaim.js`

| 上游行为 / requirement | 对应上游文件 | Native 映射 | Evidence | 状态与适用限制 |
|---|---|---|---|---|
| **offscreen-and-blur** — Historical/offscreen containment, running/input exemptions and reversible performance blur/visibility policy. | `src/runtime/host-perf-accelerator.js` | `src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs`<br>`src/theme/client/runtime/native-performance-dom.ts`<br>`src/theme/client/deferred/adaptation-performance.ts` | `performance-specs`<br>`native-studio` | `portable-implemented` — Native projections/selectors replace upstream flags. Load/cleanup evidence is not measured CPU/GPU/FPS gain. |
| **media-reclaim** — Separate media reclaim plus native late-image decode/loading hints and bounded DOM observation. | `src/runtime/host-media-reclaim.js` | `src/theme/client/runtime/adaptation-upstream/host-media-reclaim.cjs`<br>`src/theme/client/runtime/native-performance-dom.ts`<br>`src/theme/client/deferred/adaptation-performance.ts` | `performance-specs` | `portable-implemented` — Existing regressions cover late media/teardown; no fresh installed long-run video/GPU/heap-reclaim acceptance. |

## 本轮已完成的便携适配

本轮已通过安装后的 v0.0.12 Windows Harness 验收，补齐了这组三项可实现的便携能力：脱敏配置快照、辅助 AI profile 协议和辅助 profile 生命周期。账本中的 `portable-gap` 已为 0；周期表扩展详情词典、原生 telemetry 桥接、设置字段搜索和 Chat placement 仍保留各自的边界说明。

| 通道 | 已完成的便携适配 | 上游证据文件 | 当前 native 关系与实现边界 |
|---|---|---|---|
| 20 · `prismDock` | **Redacted max-five config snapshot history, list/diff/preview and deliberate restore independent of secrets.** | `vendor/prism-dock/dock-tab-system.js`<br>`src/daemon/config-snapshot-service.mjs` | `src/theme/client/ui/PrismSettingsSection.tsx`<br>`src/theme/shared/schema.ts`<br>`src/settings.ts`<br>Host stores only sanitized Prism settings, retains at most five snapshots, supports list/preview/diff and creates a pre-restore snapshot before revision-safe restore; credentials, native Sessions and arbitrary host configuration remain excluded. |
| 20 · `prismDock` | **Auxiliary profiles with OpenAI-compatible/Gemini/Anthropic protocol-specific discovery/testing and per-feature binding.** | `vendor/prism-dock/dock-tab-ai-profiles.js`<br>`src/daemon/llm-profiles-service.mjs`<br>`src/daemon/llm-profiles-ops.mjs`<br>`src/daemon/llm-legacy-sync.mjs`<br>`vendor/thought-translator/translator-service.mjs` | `src/theme/host/thought-proxy.ts`<br>`src/theme/host/suggester-service.ts`<br>`src/theme/host/enhancer-service.ts`<br>`src/theme/client/ui/PrismSettingsSection.tsx`<br>Gemini and Anthropic discovery/testing now use protocol-specific native envelopes for optional Prism auxiliary endpoints. Harness remains the main-chat provider owner; shared SSRF and permission policy remains in force. |
| 20 · `prismDock` | **Profile enable/disable/delete, binding fallback or paused-needs-profile, undo and stale-model reconciliation across auxiliary features.** | `vendor/prism-dock/dock-tab-ai-profiles.js`<br>`src/daemon/llm-profiles-service.mjs`<br>`src/daemon/llm-profiles-ops.mjs`<br>`src/daemon/llm-legacy-sync.mjs` | `src/theme/host/thought-proxy.ts`<br>`src/theme/host/suggester-service.ts`<br>`src/theme/host/enhancer-service.ts`<br>Disable/delete now select fallback or paused-needs-profile, reconcile stale models and coordinate revision-guarded undo across Suggester and Enhancer. The host event boundary is coordinated without claiming a broader filesystem transaction. |

三项能力均已进入 `portable-implemented`：配置快照范围限制为脱敏 Prism 设置，辅助协议范围限于 Prism 可选 endpoint，生命周期同步通过 revision/undo 保护。仍有 7 项 `pending-validation`，主要等待主题过渡、mascot 和 wallpaper 的安装后视觉/宿主验收。

## Host 边界与并行待验收项

`swarmI18n` 对应 Swarm/OOPIF board 没有 native 表面，所有该通道行为均为 `host-boundary`，没有伪造移植映射。其它 `host-boundary` 行明确保留其缺失的宿主契约，例如 Orchestrator 专属面板、WE capture/scene transport、完整 vertical-tab rail/fiber/sash/fullscreen、固定 overlay scrollbar clip、Dock pinned iframe/DLC/daemon archive 生命周期。便携 config snapshot 和 WE 纯解析能力仍按各自 requirement 单独标注，不能与宿主执行面混为一谈。

以下并行工作均保持 **pending-validation**，源码或单测文件存在不算验收：theme-toggle 圆形 360ms 过渡；mascot hop/winter 与 mascotBond/Codex；wallpaper optics/director 与 HUD；beta.10 lazy casting panel；wallpaper gallery/filter。已存在的旧 tavern casting stage 只证明旧能力，不证明 beta.10 lazy wrapper 或 Codex 集成。

## Verification scope

`tests/upstream-channels.spec.ts` 独立硬编码 beta.10 的 26 个 ID、编号（含 4.5/10.5 且无 21）、order、tier、injectMode 和 120 条声明路径，不从 JSON 自举预期值。测试固定来源 spec/registry/source digest，验证 builder 发现的额外模块、0 个便携缺口、Host boundary、并行 pending 状态，以及 JSON 中每个 native/evidence 路径确实存在；历史 native 运行记录和 v0.0.12 安装后验收的摘要存放在 `docs/upstream-evidence/`，完整原始记录仍保留在本地 `.artifacts/` 供复核。Fixture 存在时还会校验 Git HEAD、spec/registry 与全部 120 个源文件的字节摘要，并加载真实 `CHANNEL_STATIC_SPECS` 和 registry binding；fixture 缺失时默认只跳过这些 byte/metadata checks，可用 `PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1` 强制要求。

本次清单覆盖固定 beta.10 来源；v0.0.12 当前实现修改已运行对应命令菜单与 HostI18n 定向单测。其余 JSON runtime records 的历史边界仍按记录说明，不能外推为本版 acceptance。完整 suite 和当前隔离 Harness 安装验收结果记录在验证文档；测试不提交模型 prompt。


审计机器日期：2026-12-09。
