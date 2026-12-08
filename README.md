<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/readme-banner.svg" width="100%" alt="Obsidian Prism — a little light, a little company">
</p>

<div align="center">

<img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/assets/icon.svg" width="88" alt="Prism whale">

# DSH · Obsidian Prism

**Soft light, pixel companions, and room to focus.**

An optical theme for **DeepSeek Harness**: a continuous horizon, a small companion stage,<br>and carefully adapted native controls, with updates inside your workspace.

[English](README.md) · [简体中文](README.zh.md)

<p>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.10"><img src="https://img.shields.io/badge/release-v0.0.10-526EF0?style=flat-square" alt="Release v0.0.10"></a>
  <a href="docs/installation.md"><img src="https://img.shields.io/badge/Harness-0.2.2--rc.5-1688BC?style=flat-square" alt="Verified Harness 0.2.2-rc.5"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-667085?style=flat-square" alt="GPL-3.0-only"></a>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml"><img src="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml/badge.svg" alt="Plugin checks"></a>
</p>
<p>
  <a href="#experience"><img src="https://img.shields.io/badge/appearance-light%20%26%20dark-7570C9?style=flat-square" alt="Light and dark appearance"></a>
  <a href="#install"><img src="https://img.shields.io/badge/updates-native%20installer-249C80?style=flat-square" alt="Native in-place updates"></a>
  <a href="https://github.com/RMvdesi/obsidian-prism"><img src="https://img.shields.io/badge/built%20upon-RMvdesi%2Fobsidian--prism-3D78C4?style=flat-square" alt="Built upon RMvdesi/obsidian-prism"></a>
</p>

[Download](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.10) · [Install & update](#install) · [What's new](#v0010) · [Credits](#credits)

</div>

> Built upon [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) by [@RMvdesi](https://github.com/RMvdesi), licensed under [GPL-3.0](LICENSE). This independently maintained Harness adaptation preserves the upstream attribution chain in [NOTICE](NOTICE), [NOTICE.upstream](NOTICE.upstream), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

<a id="experience"></a>

![Prism home with its horizon and pixel companions](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-home.jpg)

## A calmer place to work

| | Included in the plugin |
| --- | --- |
| **Light that stays with you** | Glyph ripples on a new chat, a soft horizon after sending, and a continuous glow across existing conversations. |
| **Companions with memory** | Pixel companions keep their positions, interactions, and towers when you switch chats. |
| **Seasonal touches** | The original Antigravity snow renderer adds flakes and a snowy composer edge during its official holiday window. |
| **Native controls** | Projects, permissions, tools, provider models, and reasoning levels stay under Harness control. |
| **Clear telemetry** | Separate speed, cache-hit, and context cards show recorded values, with missing capacity stated explicitly. |

![Prism conversation in DeepSeek Harness](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-chat.jpg)

<details>
<summary><strong>A closer look · models, telemetry, commands, and the browser</strong></summary>

| Models & reasoning | Cache details | Compact commands |
| :---: | :---: | :---: |
| ![Expanded models and effort slider](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-models.jpg) | ![Compact cache readout](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-cache.jpg) | ![White localized add menu](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-add.jpg) |

![Native browser start page](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-browser.jpg)

</details>

<a id="v0010"></a>

## What's new in v0.0.10

**Upstream adaptation through Obsidian Prism 1.0.9-beta.9.** This release carries the audited endpoint, locale, layout and seasonal alignment fixes into the native Harness integration.

- **Reliable translation discovery.** Custom translation API paths stay intact; `/v1/models` is probed only after a bare-origin `/models` returns 404.
- **Native locale and layout resilience.** Automatic language follows configured and browser locales, optical geometry refreshes when the sidebar or side pane moves, and seasonal snow aligns with the upstream composer offset.
- **Prior fixes retained.** Includes the real context capacity/ring correction from [v0.0.9](docs/releases/v0.0.9.md), plus the typing, streaming and conversation-switch performance work from [v0.0.8](docs/releases/v0.0.8.md).
- **Verified behavior.** Endpoint fallback, locale selection, optical geometry and seasonal alignment have regression coverage. See [adaptation coverage](docs/adaptation.md) and [verification](docs/verification.md).


Upgrade through the native update card; profile settings are retained. Optional idle installation remains off by default.

<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.10/docs/images/prism-context-bottle.png" width="284" alt="Actual context bottle with an explicitly synthetic half-full sample">
</p>

[v0.0.10 release notes](docs/releases/v0.0.10.md) · [Settings and compatibility coverage](docs/adaptation.md) · [Visual review](docs/design-qa.md) · [Verification](docs/verification.md)

The [source follow-up audit](docs/upstream-audit.md) now covers **1.0.9-beta.10**:
middle-button autoscroll, low-rate idle aura, geometry/reflection fixes and warm
translation cache hydration, alongside independent runtime chunks and Home Studio.
Pure/Spark [native Chat policies](docs/chat-policies.md) freeze instructions, exact
tool/MCP grants and initial file permissions; later native permission edits survive
restart. Right-pane guide entries can be hidden/restored, existing native tabs have
optional vertical navigation, and current-session-file storage statistics load on
demand. [Native boundaries](docs/host-capabilities.md) still include partial sidebar
parity, global hook isolation, unattributed tool aliases, no built-in image provider
and no awaitable exit-archive transaction. Actual local MCP and native PTC paths
are covered. These source changes are not yet in the published v0.0.10 archive.

The bottle image uses a declared test capacity to show the water level. Real
readouts depend on native samples. Antigravity quota/process data and an
application-exit archive hook are unavailable through the verified Harness API;
these differences are documented rather than exposed as working settings.

<a id="install"></a>

## Install and keep up to date

1. Download [dsh-obsidian-prism-0.0.10.tgz](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.10/dsh-obsidian-prism-0.0.10.tgz).
2. In **Harness → Plugins → Add Plugin**, choose the file or paste its download URL, then enable **Prism Theme**.
3. Open **Settings → Prism Theme** for appearance and companions. Update cards at the top of plugin details and theme settings check GitHub automatically; select **Install update** to upgrade in place.

**Install the `.tgz` directly; do not select a manually extracted directory.** For `ENOENT`, missing `lib/index.js` or `locale`, reinstall from the release URL in **Add Plugin**, then **fully quit and reopen Harness**. Keep your chats and profile settings. The [missing-file recovery steps](docs/installation.md#missing-package-files) have been verified in an isolated environment.

Automatic installation is optional and off by default. Enable it in Prism
settings to install while all sessions are idle; select Stable or Beta there.
Harness reports whether the installed update needs a refresh or restart.

**Coming from v0.0.1 or v0.0.2?** If the old update button fails, paste the v0.0.10 download URL into **Add Plugin** once. Keep the existing installation and profile settings. Since v0.0.4 the plugin explicitly declares the Remote service needed by its update card; published older clients cannot acquire that declaration retroactively.

Verified with **Harness 0.2.2-rc.5**. Declared compatibility: `>=0.2.2-rc.5 <0.3.0`. Harness owns profile settings and reports whether a refresh or restart is required. [Installation details](docs/installation.md) · [SHA-256 checksums](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.10/SHA256SUMS.txt)

## Develop the plugin

This repository contains the standalone plugin source, its assets, and its tests. An existing Harness provides the host application.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

Node.js 24+ and pnpm 11.7.0 are required. [Development and testing](docs/development.md) · [Verification record](docs/verification.md)

<a id="credits"></a>

## Upstream, credits, and license

**Obsidian Prism · Copyright © 2026 RMvdesi** is the original theme, optical design, pixel artwork, and companion stage. Thank you to [@RMvdesi](https://github.com/RMvdesi) and the [upstream contributors](https://github.com/RMvdesi/obsidian-prism/blob/main/docs/CONTRIBUTORS.md). This repository maintains its native Harness adaptation, persistence, layout, telemetry presentation, and update channel; it is an independent derivative, distributed under **GPL-3.0-only** with corresponding source.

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

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) provides the application and native plugin interfaces; retained interface material keeps its [MIT notice](LICENSE.harness). Google Antigravity's seasonal routines are identified separately in the [source record](docs/seasonal-source.md). This adaptation is not an official release of RMvdesi, DeepSeek AI, or Google.

[GPL-3.0-only](LICENSE) · [Modification and source notices](NOTICE) · [Original upstream notice](NOTICE.upstream) · [Third-party credits](THIRD_PARTY_NOTICES.md) · [Retained Harness MIT notice](LICENSE.harness)
