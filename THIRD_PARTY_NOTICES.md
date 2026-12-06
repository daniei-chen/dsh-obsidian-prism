# Third-Party Open Source Notices & Upstream Credits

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
- **Scope in Obsidian Prism / DSH Port**: Absorbed upstream in `vendor/pulse-dashboard/` and adapted in DSH under `src/theme/client/runtime/usage-core.ts`, `src/theme/client/ui/PrismTelemetryBar.tsx`, and `src/theme/client/ui/PrismHomeStudio.tsx` for live token throughput (TPS / TTFT), cache hit rate telemetry, context occupancy readouts, dual-window (`5h` / weekly) model quota tracking & linear depletion forecasting, and main session vs. subagent token attribution.

### 1.3 `LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider`
- **Repository**: <https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider>
- **Copyright**: `Copyright (c) 2026 月上寒 (LLYSH-HANNARI)`
- **Original License**: MIT License (compatible with `GPL-3.0-only`)
- **Scope in Obsidian Prism / DSH Port**: Absorbed upstream in `vendor/effort-slider/` and adapted in DSH under `src/theme/client/runtime/crystal-prism-bar.ts` and `src/theme/client/ui/PrismModelControls.tsx` for interactive reasoning effort slider inside the model selector menu, effort memory persistence, and smart coexistence yielding.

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
- **Contribution**: Starfield energy track, hysteresis detent snapping, and continuous damped motion curves for reasoning effort controls (`src/theme/client/ui/PrismModelControls.tsx`).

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

---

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
