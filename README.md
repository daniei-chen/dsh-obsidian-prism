<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/readme-banner.svg" width="100%" alt="Obsidian Prism — DeepSeek Harness">
</p>

<h1 align="center">DSH · Obsidian Prism</h1>

<p align="center">
  <strong>A softer workspace. A little company.</strong><br>
  A quiet horizon, pixel companions, and the native tools you already use.
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/releases/latest"><img src="https://img.shields.io/github/v/release/daniei-chen/dsh-obsidian-prism?style=flat-square&amp;label=release&amp;color=6366D9" alt="Latest release"></a>
  <a href="docs/installation.md"><img src="https://img.shields.io/badge/Harness-0.3.0--rc.2-248A9A?style=flat-square" alt="Integration target: Harness 0.3.0-rc.2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-697386?style=flat-square" alt="GPL-3.0-only"></a>
</p>

<p align="center">
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/releases/latest"><strong>Download Prism →</strong></a> ·
  <a href="#install">Get started</a> · <a href="#gallery">Gallery</a> · <a href="#documentation">Documentation</a>
</p>

---

## Less clutter. More room for the conversation.

A pale sidebar, a white conversation surface, and a composer that stays at the bottom. Soft light gives the workspace depth; a small cast of pixel companions makes it feel lived in.

![Prism conversation, bottom horizon and pixel companions](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/prism-chat.jpg)

<p align="center"><sub>Representative interface preview. Native controls may vary with your Harness version.</sub></p>

| A quiet horizon | Companions that stay | Familiar native tools |
| --- | --- | --- |
| Gentle light, glyph ripples and a continuous conversation glow. Choose light or dark appearance and tune the motion to suit you. | Pick a roster, interact with the stage and explore Bond and Codex. Switching chats preserves the companion actors and canvases. | Keep Harness sessions, projects, models, permissions, browser and terminal. Prism adapts their appearance and interaction. |

<a id="gallery"></a>

## Take a closer look

<details>
<summary><strong>The home screen · light, space and a small companion stage</strong></summary>

![Prism home with glyph ripples and companions](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/prism-home.jpg)

</details>

| Models & reasoning | Browser & workspace |
| :---: | :---: |
| ![Native model menu with the Prism reasoning slider](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/prism-models.jpg) | ![Native Harness browser start page](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/prism-browser.jpg) |
| Native model choices, with effort colors that follow the selected level. | Your existing browser and resource panels, styled to sit alongside the conversation. |

<details>
<summary><strong>Small details · telemetry and the composer menu</strong></summary>

| Cache details | Composer actions |
| :---: | :---: |
| ![Cache details](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/prism-cache.jpg) | ![Composer actions](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/main/docs/images/prism-add.jpg) |

</details>

## Make it your space

- **Light and atmosphere.** Tune the palette, glow, wallpaper, blur and readability. Local images and videos can become a background, with per-artwork settings.
- **Companions and seasonal touches.** Choose a preset or build a roster. Seasonal snow follows the theme’s holiday window; motion respects reduced-motion and visibility settings.
- **Typography and layout.** Adjust interface, conversation and code fonts, add custom CSS, and search settings by name. The interface follows your Harness language selection.
- **Useful detail, when you need it.** Choose status-bar metrics, inspect context and cache usage, and enable optional translation or writing assistance. Missing native data stays explicitly unknown; service features need their own configuration.

<a id="install"></a>

## Get started

1. Download the **.tgz** asset from the [latest release](https://github.com/daniei-chen/dsh-obsidian-prism/releases/latest). [Direct download for v0.0.36](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.36/dsh-obsidian-prism-0.0.36.tgz).
2. Open **Harness → Plugins → Add Plugin**, select the archive or paste its download URL, then enable **Prism Theme**.
3. Open **Settings → Prism Theme** to choose your appearance, companions and optional features.

Install the **archive directly**, without extracting it. Future updates are available in plugin details and at the top of Prism settings. Automatic installation is optional and off by default; Harness reports when a refresh or restart is needed.

[Installation & recovery](docs/installation.md) · [Checksums](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.36/SHA256SUMS.txt) · [Release history](https://github.com/daniei-chen/dsh-obsidian-prism/releases)

<details>
<summary><strong>Compatibility and adaptation scope</strong></summary>

The current integration target is **Harness 0.3.0-rc.2**. Declared compatibility: <code>&gt;=0.2.2-rc.5 &lt;0.3.0 &#124;&#124; 0.3.0-rc.1 &#124;&#124; 0.3.0-rc.2</code>. Settings remain in the native Harness profile.

This is an independent adaptation of **Obsidian Prism 1.0.9-beta.10**. Upstream features are still being reviewed and adapted; full parity is not claimed. Features that depend on Antigravity services or unavailable host interfaces retain documented limits.

[Adaptation coverage](docs/adaptation.md) · [Host capabilities](docs/host-capabilities.md) · [Installed verification](docs/verification.md)

</details>

<a id="documentation"></a>

## Documentation & development

| I want to… | Start here |
| --- | --- |
| Install, upgrade or recover a missing file | [Installation guide](docs/installation.md) |
| Understand supported features and differences | [Adaptation guide](docs/adaptation.md) |
| Review what was actually tested | [Verification record](docs/verification.md) |
| Build or contribute to the plugin | [Development guide](docs/development.md) |

This repository contains the standalone plugin, its assets and tests. Development requires **Node.js 24+** and **pnpm 11.7.0**; an existing Harness installation provides the host.

~~~sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
~~~

<a id="credits"></a>

## Upstream, credits, and license

**Obsidian Prism · Copyright © 2026 RMvdesi** is the original theme, optical design, pixel artwork, and companion stage. Thank you to [@RMvdesi](https://github.com/RMvdesi) and the [upstream contributors](https://github.com/RMvdesi/obsidian-prism/blob/main/docs/CONTRIBUTORS.md). This repository maintains its native Harness adaptation, persistence, layout, telemetry presentation, and update channel; it is an independent derivative, distributed under **GPL-3.0-only** with corresponding source.

<details>
<summary><strong>Full upstream credits and source references</strong></summary>

The following credits are carried forward from upstream's README and notices. Descriptions identify their upstream contributions; the features actually provided by this port are listed above.

| Credited repository | Upstream contribution / reference |
| --- | --- |
| [0DNANCY / agy-claude-style](https://github.com/0DNANCY/agy-claude-style) | Palette, spring motion, WebGL horizon and glyph field, pixel companion foundation, and initial bundling. MIT. |
| [ATtacK030130 / antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard) | Upstream throughput, cache, quota, and process-attribution telemetry. MIT; upstream pins v0.9.1. |
| [LLYSH-HANNARI / antigravity-Codex-Claude-effort-slider](https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider) | Reasoning effort slider and coexistence behavior. MIT; 月上寒 / LLYSH-HANNARI. |
| [yiheng8023 / antigravity-chinese](https://github.com/yiheng8023/antigravity-chinese) | Chinese dictionary and runtime UI localization reference. MIT; upstream pins v3.3.63. |
| [Nwflower / dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) | Minimalist layout, composer framing, and warm daylight palette inspiration. |
| [Microqian2th / dsh-codex-effort-slider](https://github.com/Microqian2th/dsh-codex-effort-slider) | Detents, hysteresis, and damped effort-slider motion. |
| [mobius / dsh-performance-slider](https://github.com/mobius/dsh-performance-slider) | Performance-tier interaction and visual feedback. |
| [claudenoshujin / claude-web](https://github.com/claudenoshujin/claude-web) · lulu | Mascot stacking and micro-ecology interaction inspiration. |
| [wp3171216237 / dsh-TUI](https://github.com/wp3171216237/dsh-TUI) · chimney | Deepy blue-whale silhouette, palette, and water-spout animation inspiration. MIT. |

Upstream also identifies [RMvdesi / prism-periodic-console](https://github.com/RMvdesi/prism-periodic-console) as the design study behind its periodic model picker. Current source retains the GPL keyboard from **obsidian-prism**, with a native Harness catalog bridge; the separate study's source license remains its own. The context bottle directly adapts upstream's `vial-core.js` solver, optical shader and scale renderer; source pins and modifications are recorded in [NOTICE](NOTICE).

</details>

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) provides the application and native plugin interfaces; retained interface material keeps its [MIT notice](LICENSE.harness). Google Antigravity's seasonal routines are identified separately in the [source record](docs/seasonal-source.md). This adaptation is not an official release of RMvdesi, DeepSeek AI, or Google.

[GPL-3.0-only](LICENSE) · [Modification and source notices](NOTICE) · [Original upstream notice](NOTICE.upstream) · [Third-party credits](THIRD_PARTY_NOTICES.md) · [Retained Harness MIT notice](LICENSE.harness)
