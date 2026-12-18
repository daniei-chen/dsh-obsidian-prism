# Third-Party Open Source Notices & Upstream Credits

Roster cards, the reduced Tavern editor, appearance switches and metric selection
adapt `vendor/prism-dock/dock-tab-mascot.js`, `dock-tab-appearance.js`,
`dock-tab-workspace.js`, `dock-bridges.js` and `dock-i18n-{,v2-}{cjk,latin}.js`.
RMvdesi and Obsidian Prism contributors, GPL-3.0-only, beta.10 commit
`6a8919dd41ee5db907692d79cbf7094f18787456`. The React adapter retains native
preference ownership and localizes only the controls available to this plugin.

The workspace Bond summary and direct Codex entry adapt `vendor/prism-dock/dock-tab-mascot.js`.
The Star Tavern panel adapts `vendor/prism-dock/dock-mascot-stage.js` with a native
visibility clock and roster refresh. RMvdesi and Obsidian Prism contributors,
GPL-3.0-only, beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456`.

Translation presets, manual retranslation, mode-specific diagnostics and enhancer
invalidation adapt `vendor/thought-translator/translator-service.mjs`,
`vendor/thought-translator/thought-client.js`, `vendor/prism-dock/dock-tab-ai.js`,
`vendor/prism-dock/dock-tab-ai-profiles.js`, `vendor/prism-dock/dock-tab-system-about.js`,
`src/daemon/llm-profiles-service.mjs`, `src/daemon/llm-profiles-ops.mjs`
and `src/daemon/prompt-enhancer-rpc.mjs` by RMvdesi and Obsidian Prism contributors,
GPL-3.0-only, beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456`.
The native plugin uses its own authenticated HTTP exchange and Harness settings.

The optional host reverse-localization rules adapt
`vendor/host-i18n/reverse-patterns.js` by RMvdesi and Obsidian Prism contributors,
GPL-3.0-only, beta.10 commit
`6a8919dd41ee5db907692d79cbf7094f18787456`. The Harness adapter limits rewriting
to the plugin's optional host-localization mode and preserves a lossless rollback path.

Prompt enhancement, output checks, request budgets, provider formats and bounded
parameter retries adapt `vendor/prompt-enhancer/enhancer-service.mjs` and
`enhancer-helpers.mjs`, RMvdesi and Obsidian Prism contributors, GPL-3.0-only,
beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456`. The Harness plugin
uses its own settings, profile selection, cancellation and transport guards.

Star timing, brightness, slider motion and model effort recall adapted from
vendor/effort-slider/upstream-client.js, RMvdesi and Obsidian Prism contributors,
beta.10 commit 6a8919dd41ee5db907692d79cbf7094f18787456, GPL-3.0-only.
Native selections use the Harness model directory and confirmed session state.

Reasoning-level display aliases adapted from vendor/effort-slider/slider-coexist.js,
RMvdesi and Obsidian Prism contributors, GPL-3.0-only, beta.10 commit
6a8919dd41ee5db907692d79cbf7094f18787456. Native provider IDs remain unchanged.

Prompt suggestion settings, cache feedback and profile controls adapted from
RMvdesi and Obsidian Prism contributors, GPL-3.0-only, beta.10 commit
6a8919dd41ee5db907692d79cbf7094f18787456, vendor/prompt-suggester/suggester-settings-ui.js.
The native settings editor owns shared profiles and never duplicates credentials.

The native sidebar navigator adapts role and toggle SVGs, category palettes, occurrence numbering, running markers, delayed hover, pointer corridor, context controls, selection glide and title icon spring from RMvdesi and Obsidian Prism contributors, GPL-3.0-only, beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456`, `vendor/side-panel-vtabs/vtabs-constants.js`, `vtabs-dom-actions.js`, `vtabs-collapsed-ux.js`, `vtabs-motion.js` and `vtabs-theme.css`. Native resource identities and session projections replace Antigravity DOM and fiber access.

Project partition actions, relative times, paging and translations adapt
vendor/project-partitions/{partitions-client,partitions-ui}.js, RMvdesi and
Obsidian Prism contributors, GPL-3.0-only at beta.10 commit
6a8919dd41ee5db907692d79cbf7094f18787456. Harness supplies workspace and
session identities, menus and persistent settings.

The post-v0.0.23 custom CSS and typography bridge adapts the three-tier
font variables, file state and user stylesheet ordering of
`vendor/custom-assets/custom-assets-client.js` and its nine-locale
`custom-assets-i18n.js`, RMvdesi and Obsidian Prism
contributors, GPL-3.0-only, beta.10 commit
`6a8919dd41ee5db907692d79cbf7094f18787456`. The Harness adapter uses
scoped font overrides and cancels stale reads after editor saves.

The post-v0.0.22 changes adapt `vendor/effort-slider/model-sync-helper.js`,
`vendor/pulse-dashboard/{telemetry-speed-card,capsule-skin}.js`,
`vendor/prompt-enhancer/prompt-enhancer-{client,panel,i18n}.js`,
`vendor/custom-assets/terminal-font-sync.js` and the three wallpaper HUD
modules credited below. Source: RMvdesi and Obsidian Prism contributors,
GPL-3.0-only at `6a8919dd41ee5db907692d79cbf7094f18787456`. The adapters use
Harness model and editor actions, native rate records, terminal preferences
and the native settings shell. The existing Pulse MIT credits still apply.

The post-v0.0.21 integration adapts `vendor/pulse-dashboard/telemetry-popover-layout.js`,
`vendor/prism-dock/dock-wp-gallery*.js`, `vendor/composer-drafts`, `vendor/inline-diff`
and `vendor/context-guard` from RMvdesi/obsidian-prism (GPL-3.0-only, commit
`6a8919dd41ee5db907692d79cbf7094f18787456`). The native adapters use the Harness
editor, commands and configuration instead of injecting another host or reading
private application state. The installed editor bundles used in tests are not distributed.

> **Non-Affiliation & Trademark Disclaimer**: **DSH Prism (`@deepseek-ai/dsh-client-ui-prism`) and upstream Obsidian Prism are independent open-source projects and are not affiliated with, sponsored by, or endorsed by DeepSeek AI or Google LLC.** "DeepSeek Harness" is referenced solely to describe compatibility ("built on DeepSeek Harness") in accordance with [`BRAND_GUIDELINES.md`](https://github.com/deepseek-ai/deepseek-harness/blob/master/BRAND_GUIDELINES.md), and "Antigravity" and "Google" are trademarks of Google LLC referenced solely for historical upstream context ("Optical UI & Motion Suite for Antigravity").

---

## Google Antigravity seasonal canvas

`src/theme/client/runtime/antigravity-seasonal.js` contains the original snow
particle, drift, deterministic generator, palette, canvas-size and date-gate
routines extracted from Google Antigravity 2.38.0. Their statements are
retained verbatim; this provenance does not classify the routines as an MIT
or GPL upstream component. [Source record](docs/seasonal-source.md) documents
the exact packaged member and checksums. `seasonal-snow.ts` contains the
separate Harness mounting, settings and cleanup adapter.

## Obsidian Prism beta.10 seasonal snow shed

`src/theme/client/runtime/upstream-snow-shed.cjs` adapts the snow-coverage
sampler and mist/dust/flake particle formulas from
`src/runtime/holiday-snow-enhancer.js` in Obsidian Prism 1.0.9-beta.10, pinned
to commit `6a8919dd41ee5db907692d79cbf7094f18787456`. The adapter samples its
own native seasonal canvas and owns the added canvas and animation frame. It
does not patch a foreign host's requestAnimationFrame, pointer handlers or
canvas methods. These modifications remain under the repository's GPL-3.0-only
license. [Source hash and limits](docs/upstream-channels.json).

The private observer, task scheduler and performance caps in
`src/theme/client/runtime/` adapt scroll pacing, mutation delivery, rendering
limits, intersection pooling and visibility events from Obsidian Prism
beta.10 `src/runtime/dom-bus.js` by RMvdesi and contributors under GPL-3.0-only.
Harness supplies session and document state through its native interfaces.
[Pinned source mappings](docs/upstream-evidence/dom-bus-source-review.json).

---

## 0. Project License & Downstream Attribution Summary

**Obsidian Prism** (`https://github.com/RMvdesi/obsidian-prism`, Copyright (C) 2026 RMvdesi) and its DeepSeek Harness port **`@deepseek-ai/dsh-client-ui-prism`** (DeepSeek Harness Prism Contributors, 2026-11-27..2026-11-28) as a combined work are licensed under the **GNU General Public License v3.0 (`GPL-3.0-only`)**, subject to the attribution preservation, modification marking, and non-endorsement conditions in [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).

Any derivative work or modified redistribution MUST remain open-source under **GPL-3.0** and preserve full attribution to **RMvdesi / Obsidian Prism** as well as the upstream notices below.

---

## 1. Absorbed & Unified Core Upstream Projects (MIT License — GPL-3.0 Compatible)

**Obsidian Prism** and this DeepSeek Harness port unify, refactor, and build upon components from the following MIT-licensed open-source repositories. Under the terms of the MIT License (which is upward-compatible with GPL-3.0), their original copyright notices and permission statements are preserved in full below:

### 1.1 `0DNANCY/agy-claude-style`
- **Repository**: <https://github.com/0DNANCY/agy-claude-style>
- **Copyright**: `Copyright (c) 2026 0DNANCY`
- **Original License**: MIT License
- **Scope in Obsidian Prism / DSH Port**: Optical UI theme foundation, 4-tier spring choreography base (`src/theme/client/runtime/motion-engine.ts`), WebGL2 horizon glow & character matrix ripple field (`src/theme/client/runtime/ripple-core.ts`, `src/theme/client/runtime/conv-aura.ts`), the pinned upstream mascot roster and interaction rig with Deepy's canvas painter, and core CSS sheets (`src/theme/client/styles/`).

### 1.2 `ATtacK030130/antigrative-dashboard` (`v0.9.1`)
- **Repository**: <https://github.com/ATtacK030130/antigrative-dashboard>
- **Upstream Baseline**: `v0.9.1`
- **Copyright**: `Copyright (c) 2026 AG Pulse contributors`
- **Original License**: MIT License (compatible with `GPL-3.0-only`)
- **Scope in Obsidian Prism / DSH Port**: Absorbed upstream in `vendor/pulse-dashboard/` and adapted in DSH under `src/theme/client/runtime/usage-core.ts`, `src/theme/client/runtime/telemetry-core.ts`, `src/theme/client/runtime/native-task-usage.ts`, `src/theme/client/ui/PrismTelemetryBar.tsx`, and `src/theme/client/ui/PrismHomeStudio.tsx` for live token throughput (TPS / TTFT), summary rate classification, cache hit rate telemetry, context occupancy readouts, dual-window (`5h` / weekly) model quota tracking & linear depletion forecasting, and checked main-session/subagent usage attribution over Harness-owned settled projections. The beta.10 task summary contract is adapted without copying its foreign trajectory store or RPC.

### 1.3 `LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider`
- **Repository**: <https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider>
- **Copyright**: `Copyright (c) 2026 月上寒 (LLYSH-HANNARI)`
- **Original License**: MIT License (compatible with `GPL-3.0-only`)
- **Scope in Obsidian Prism / DSH Port**: Absorbed upstream in `vendor/effort-slider/` and adapted in DSH under `src/theme/client/runtime/crystal-prism-bar.ts` and `src/theme/client/runtime/effort-slider.ts` and `src/theme/client/runtime/upstream-effort-i18n.cjs` for the interactive reasoning effort slider, original nine-language settings labels and hints inside the model selector menu, effort memory persistence, and smart coexistence yielding.

### 1.4 `yiheng8023/antigravity-chinese` (`v3.3.63`)
- **Repository**: <https://github.com/yiheng8023/antigravity-chinese>
- **Upstream Baseline**: `v3.3.63` (Author: `yiheng8023`)
- **Copyright**: `Copyright (c) 2026 Antigravity Chinese Localization Contributors`
- **Original License**: MIT License (compatible with `GPL-3.0-only`)
- **Scope in Obsidian Prism / DSH Port**: Upstream `zh-CN` dictionary source (`vendor/host-i18n/zh-CN.json`) and DOM translation matching pattern reference; adapted in DSH under `src/theme/client/runtime/host-i18n.ts` and `src/theme/shared/i18n.ts` as an optional non-invasive host `zh-CN` localization runtime featuring `WeakMap`-backed lossless rollback and a ping-pong circuit breaker.

---

## 2. Upstream Design Inspiration & Component Credits

Obsidian Prism and this DeepSeek Harness port acknowledge the UI/UX concepts, silhouettes, and interaction patterns established by the following upstream open-source projects:

### 2.1 `Nwflower/dsh-claude-style`
- **Repository**: <https://github.com/Nwflower/dsh-claude-style>
- **Contribution**: Studio-style minimalist typography, clean composer framing, and warm editorial surface aesthetics (`src/theme/client/styles/`).

### 2.2 `Microqian2th/dsh-codex-effort-slider`
- **Repository**: <https://github.com/Microqian2th/dsh-codex-effort-slider>
- **Contribution**: Starfield energy track, hysteresis detent snapping, and continuous damped motion curves for reasoning effort controls (`src/theme/client/runtime/effort-slider.ts`).

### 2.3 `mobius/dsh-performance-slider`
- **Repository**: <https://github.com/mobius/dsh-performance-slider>
- **Contribution**: Interactive performance tier slider concepts and responsive visual feedback patterns (`src/theme/client/ui/PrismSettingsSection.tsx`).

### 2.4 `claudenoshujin/claude-web` (by `lulu`)
- **Repository**: <https://github.com/claudenoshujin/claude-web>
- **Contribution**: Upstream Obsidian Prism credits this project for mascot physics and micro-ecology interaction inspiration. DSH uses the separately licensed upstream pet stage listed below.

### 2.5 `wp3171216237/dsh-TUI` (`MIT License`)
- **Repository**: <https://github.com/wp3171216237/dsh-TUI>
- **Original License**: MIT License
- **Contribution**: Deepy pixel whale silhouette, water-spout motion concept, and DeepSeek whale mascot visual inspiration adapted into `src/theme/client/runtime/whale-rig.ts`, `src/theme/client/runtime/whale-mark.ts`, and `src/theme/client/ui/WhaleCastingStage.tsx`.

### 2.6 Obsidian Prism upstream pet stage (`GPL-3.0-only`)
- **Repository**: <https://github.com/RMvdesi/obsidian-prism>
- **Pinned source**: `dual-mascot-rig.js` at commit `bf64fdc9ced2e485b60816e334601a565e1e144b`.
- **Contribution**: The copied and Harness-adapted roster, pixel actors, click/hold/drag interactions, stacking physics and animation lifecycle live in `src/theme/client/runtime/upstream-dual-mascot-rig.js`. The whale actor uses the existing Deepy blue artwork through the upstream renderer callback. The source file retains its license and dated modification notice; see [`NOTICE`](./NOTICE).

### 2.7 Obsidian Prism visual accents (`GPL-3.0-only`)
- **Repository**: <https://github.com/RMvdesi/obsidian-prism>
- **Pinned source**: `src/runtime/visual-accents.js` at commit `f9294d6bb617ed45a1830b441ac5e1ca2795d6b7`.
- **Contribution**: `src/theme/client/styles/prism-user-bubbles.css` retains the upstream Prism and Aura bubble finishes and theme/accent token matrices. `src/theme/client/runtime/upstream-permission-artwork.ts` retains the original SVG factory and path data; `prism-permission-icons.css` retains its permission tokens and interaction rules. The native adapters scope these rules to Harness, keep original React-owned nodes, and restore them on disable. Antigravity-specific permission detection and React-internal inspection are not included.

### 2.8 Obsidian Prism wallpaper HUD and gallery (`GPL-3.0-only`)
- **Repository**: <https://github.com/RMvdesi/obsidian-prism>
- **Pinned source**: `vendor/wallpaper/hud-i18n.js`, `hud-styles.js`, `wallpaper-hud.js`, `vendor/prism-dock/dock-wp-gallery-filter.js`, `dock-wp-gallery.js` and `src/runtime/theme-toggle.js` at `6a8919dd41ee5db907692d79cbf7094f18787456` (beta.10).
- **Contribution**: `src/theme/client/runtime/wallpaper-upstream/` retains the HUD's original nine-language dictionaries, CSS, SVG factory and controls in private CommonJS modules. `wallpaper-hud.ts` supplies native supported capabilities, guarded persistence, preview rollback and lifetime ownership. The React gallery and thumbnail pool adapt source/search/favorite/recent/undo behavior and four-slot/eight-second loading. Adaptive tint and brand resonance are separate persisted settings; the surface reconciler owns the original five brand variables and restores preexisting native values. The native theme transition retains the circular reveal timing while Harness owns preference changes. `wallpaper-optical-presets.ts` projects the exact focus/balanced/airy tuples from `vendor/wallpaper/optics-color.js` `OPTICAL_PRESETS` and the runtime `apply-preset` command; it deliberately does not merge the separate `recipe-store.mjs` profiles. `wallpaper-config-file.ts` maps supported V1/V2 active-dark data, one-time light-to-dark migration, selected local/builtin aliases, BOM handling and bounded single-descriptor reads onto the revisioned native service. The runtime zonal metadata is persisted for compatibility but has no pinned vars-applier consumer. Each copied module identifies its upstream file and modifications; external WE transport and the complete upstream optical pipeline are not claimed by these adapters.
- **Daylight Blinds media**: The pinned `vendor/wallpaper/masters/daylight-blinds.avif` and `daylight-blinds-depth.png` are retained byte for byte as Obsidian Prism GPL-3.0-only assets in `src/theme/client/runtime/wallpaper-upstream/masters/`. The optional wallpaper chunk embeds both files for the native WebGL stage. Harness supplies the settings and window lifecycle.
- **Steam Workshop**. The native catalog adapts `steam-connector.mjs`, `steam-selection.mjs` and `wallpaper-actions-helper.mjs` at the same pin. `src/theme/host/wallpaper-upstream/steam-vdf.mjs` retains the parser from `src/daemon/wallpaper-we-vdf.mjs`. The settings gallery reads user-authorized local Workshop media through the Host.

### 2.9 v0.0.17 theme normalization and lifecycle adaptations (`GPL-3.0-only`)

- **Repository and author**: <https://github.com/RMvdesi/obsidian-prism>, Copyright (C) 2026 RMvdesi and contributors; beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456`.
- **Theme locale aliases, modified 2026-12-12**: `src/theme/shared/i18n.ts` adapts string normalization from `i18n-core.js` within `resolvePrismLocale`. Native `auto` selection, explicit preference priority, English fallback, existing exports and the nine dictionaries remain. This does not enable the upstream no-op DOM translator or transfer Harness UI localization ownership. [Source segments and native regression evidence](docs/upstream-evidence/i18n-core-review.json).
- **Gallery lifetime, modified 2026-12-12**: `wallpaper-thumbnail-pool.ts` retains the four-slot/eight-second contract reviewed in `vendor/prism-dock/dock-wp-gallery-filter.js` and `dock-wp-gallery.js`. Waiting for exposed `image.decode()`, offscreen source release, per-attempt cleanup and stale-callback isolation are native improvements beyond the pinned load-only behavior. They do not establish resized thumbnail generation or immediate browser-cache/GPU memory release. [Bounded review](docs/upstream-evidence/thumbnail-lifecycle-review.json).
- **Seasonal lifetime, modified 2026-12-12**: `seasonal-snow.ts` maps the reviewed seasonal ownership in `src/runtime/holiday-snow-enhancer.js` to the existing native adapter. Unavailable composers retire their frames, transient shed surface and subscriptions; a visible composer resumes the same renderer/canvas. The separately attributed Antigravity renderer remains unchanged; these cleanup changes do not relicense it. [Source and lifecycle review](docs/upstream-evidence/seasonal-next-review.json).
- **Settings metadata and cleanup, modified 2026-12-12**: `PrismSettingsSection.tsx` caches metadata from its mounted controls and scopes observation/highlight cleanup to its React lifetime. The comparison covers `settings-panel.js` and the Prism Dock shell/trigger/UI helpers; native settings slots and revision-aware writes remain Harness-owned. This is a native lifecycle adaptation, not a copied Dock settings owner. [Settings review](docs/upstream-evidence/settings-scan-review.json).

---

### 2.10 v0.0.19 motion, input and stream adaptations (`GPL-3.0-only`)

RMvdesi / Obsidian Prism 1.0.9-beta.10, fixed commit
`6a8919dd41ee5db907692d79cbf7094f18787456`: `motion-engine.js`,
`animated-icons.js`, `model-glyph-crystal.js`, `smooth-caret.js`,
`stream-choreography.js`, `context-menu-btw.js`, `src/runtime/strict-input-focus.js`
and `src/runtime/theme-toggle.js`. Native adapters retain original attribution,
apply Harness selectors and lifecycle ownership, and preserve existing branded
artwork and native actions. Complete hashed line reviews, actual mappings and
differences are recorded in `docs/upstream-evidence/*-runtime-review.json`.
These bounded adaptations do not establish whole-upstream parity or change
the licenses of retained upstream components.

### 2.11 v0.0.20 runtime follow-up (`GPL-3.0-only`)

RMvdesi / Obsidian Prism beta.10, fixed commit
`6a8919dd41ee5db907692d79cbf7094f18787456`: reviewed portions of
`host-workbench-enhancer.js`, `src/runtime/sidebar-motion.js`, effort runtime/client,
periodic picker/view/sync/bridge sources, plus `usage-core.js`, `vial-core.js`,
`prompt-suggester.js` and its service. Native adaptations preserve source attribution,
existing MIT/GPL notices and Deepy artwork. Native session projections, model/effort
identities, draft/input, layout and resource ownership remain with Harness.
The individual `docs/upstream-evidence/` reviews distinguish exact hashed source
ranges, differences, focused regression and installed acceptance. Unlisted ranges
and the whole upstream migration remain incomplete.

Post-v0.0.20 source maintenance also reviews all pinned lines of
`src/runtime/home-studio-expand.js`, `home-studio-storage.js`,
`mascot-codex-ui.js` and `ripple-worker.js`. Their private native adapters retain
the GPL notices and distinguish native cache/session identity, focus ownership
and coverage-based motion policy from foreign host contracts. Bounded periodic
renderer scheduling ranges retain the original graphics and choreography. The
corresponding source reviews record remaining differences; installed receipts
certify only their named build and checks.

## Peer source review acknowledgments (2026-12-12)

Independent source review of the Neflibata02, Lumid0uce, IuriX234, Xintao-H,
sshanersshaner, xzjhhh, Tirtrid, twhiteriver5-dotcom and yhPrime Harness ports
informed the native adapter review. IuriX234's real composition/selection wiring
and Lumid0uce's semantic token coverage informed changes to our existing
telemetry and theme adapters. No peer source or artwork was copied in this review.
Repository links, reviewed sections, local hashes, license observations and
adoption decisions are recorded in `docs/peer-source-review.md` and
`docs/upstream-evidence/peer-source-review-20261212.json`. Existing notices for
retained Obsidian Prism and its separately licensed modules remain applicable.

The [bounded follow-up](docs/peer-source-followup-20261212.md) and its
[source record](docs/upstream-evidence/peer-source-followup-20261212.json) cover
five review topics over four peer files, with 34 hashed comparison ranges
(13 peer and 21 native). These findings supply future plans, not additional
copied code, artwork, keyboard features or installed acceptance. The snapshot
license observations preserve inherited GPL/MIT provenance. The current theme
work makes no IPv6/TUN compatibility claim.

## 3. Preserved Upstream MIT License Text

```text
MIT License

Copyright (c) 2026 0DNANCY (agy-claude-style)
Copyright (c) 2026 AG Pulse contributors (antigrative-dashboard)
Copyright (c) 2026 月上寒 / LLYSH-HANNARI (antigravity-Codex-Claude-effort-slider)
Copyright (c) 2026 Antigravity Chinese Localization Contributors (yiheng8023/antigravity-chinese)
Copyright (c) 2026 wp3171216237 (dsh-TUI)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
- The December 12 settings follow-up adapts `src/runtime/settings-ext-beta4.js` and the nine-language text from `src/runtime/i18n-ext-beta4.js` into `useCustomFontEditor.ts`, `PrismSettingsSection.tsx` and `settings-extension-copy.ts`. The native font owner validates family names before preview and persistence. The retained `mascot-hop-transition.js` choreography and companion rig now pause on native coverage signals. Source attribution belongs to RMvdesi and Obsidian Prism contributors at beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456` under GPL-3.0-only.

The optional CSS starter in `src/theme/client/ui/custom-css-template.ts` adapts `src/utils/custom-css-io.cjs` and `vendor/prism-dock/dock-tab-appearance.js` from RMvdesi / Obsidian Prism beta.10 (GPL-3.0-only). The native settings editor inserts an inert draft and saves only on request. The native path-guard also reviews the beta.10 src/utils/fs-atomic.cjs, src/utils/fs-safe.cjs and src/utils/process-file-lock.cjs safety models at the same GPL source pin; it keeps one Host writer with compare-and-swap and atomic replacement rather than installing a second lock protocol.

`src/theme/client/ui/appearance-search.ts`, `appearance-wallpaper-copy.ts`, `FontSaveControl.tsx` and the typography editors adapt the search aliases, wallpaper notices and font save interactions from RMvdesi / Obsidian Prism beta.10 `vendor/prism-dock/dock-tab-appearance.js` (GPL-3.0-only). Harness keeps its native font setters, color scheme and settings navigation.

The beta.10 conversation glow and home interaction changes adapt RMvdesi's
Obsidian Prism ripple-core.js (horizon shader, color banks, 2D sampling and
uniforms), conv-aura.js and home-ripple-host.js, GPL-3.0-only, commit
6a8919dd41ee5db907692d79cbf7094f18787456. Harness uses per-draw palette
state and retains ownership of composer interactions and session selection.

The v0.0.32 adaptations use RMvdesi / Obsidian Prism 1.0.9-beta.10,
commit 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only):
dock-shell.js keyboard navigation, smooth-caret.js, prism-rim-canvas.js,
crystal-prism-core.js shaders and canvas drawing, home-studio-panel.js,
dock-we-props-parser.js, steam-selection.mjs and slot-media-resolver.mjs.
Native settings, model identities, editor selection and media authorization
remain under Harness control. Existing component notices continue to apply.

The v0.0.34 adaptations use RMvdesi / Obsidian Prism 1.0.9-beta.10,
commit 6a8919dd41ee5db907692d79cbf7094f18787456, GPL-3.0-only:
Dock modified values, slider preview and toast timing (dock-host-trigger.js,
dock-ui-kit.js, dock-tab-wallpaper-optics.js, dock-bridges.js), compatible
preference imports (prism-dock-reset.mjs) and Dock localization references.
Native Harness retains theme, profile and configuration ownership.

The v0.0.33 adaptations use RMvdesi / Obsidian Prism 1.0.9-beta.10,
commit 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only):
conv-aura.js and ripple-core.js resolution and GL backing-store controls,
orch-crystal-panel.js and style.css knob geometry and pointer light,
dock-shell.js and dock-host-trigger.js dependent search navigation.
Prism retains the Harness conversation seat, native model selection and
Workshop media authorization. Existing component notices continue to apply.

The v0.0.35 adaptations use RMvdesi / Obsidian Prism 1.0.9-beta.10,
commit 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only):
dock-ui-kit.js, dock-tab-wallpaper-optics.js and wallpaper-settings-ui.js
for local slider preview and single-commit release behavior, plus
src/runtime/settings-ext-beta4.js for settings relevance and recovery
presentation. Native Harness retains settings snapshots, permissions,
language sources and write ownership.


Post-v0.0.36 wallpaper settings adaptation: compact confirmed-selection summary, native Path & Quick Tune disclosure and nine-language validation labels are adapted from RMvdesi/obsidian-prism 1.0.9-beta.10 vendor/wallpaper/wallpaper-settings-ui.js and settings-ui-i18n.js at 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only). The Harness adapter preserves unsaved path drafts, uses confirmed native revisions for the summary, and retains native settings ownership.


Post-v0.0.37 wallpaper runtime-status adaptation: localized readiness, decoded-media and bounded fallback summaries are adapted from RMvdesi/obsidian-prism 1.0.9-beta.10 vendor/wallpaper/wallpaper-settings-ui.js at 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only). Renderer status events do not transfer wallpaper persistence or rendering ownership from DeepSeek Harness.
