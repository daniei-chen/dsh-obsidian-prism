<div align="center">

<img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/assets/icon.svg" width="56" alt="Prism whale">

# DSH Obsidian Prism

English · [简体中文](README.zh.md)

**Soft light. Pixel companions. Your native Harness workspace.**

[Download v0.0.4](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.4) · [Install](#install) · [Development](docs/development.md) · [Upstream & license](#credits)

`v0.0.4` · `Harness plugin` · `GPL-3.0-only`

</div>

![Prism home with its horizon and pixel companions](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-home.jpg)

## A calmer place to work

| | Included in the plugin |
| --- | --- |
| **Light that stays with you** | Glyph ripples on a new chat, a soft horizon after sending, and a continuous glow across existing conversations. |
| **Companions with memory** | Pixel companions keep their positions, interactions, and towers when you switch chats. |
| **Seasonal touches** | The original Antigravity snow renderer adds flakes and a snowy composer edge during its official holiday window. |
| **Native controls** | Projects, permissions, tools, provider models, and reasoning levels stay under Harness control. |
| **Clear telemetry** | Separate speed, cache-hit, and context cards show recorded values, with missing capacity stated explicitly. |

**v0.0.4** follows your default browser choice, adds a clean native browser
start page, and keeps the Windows title row white. Compact 232px metric cards
open just above the input, without pet avoidance. Update entries now share
checks and installation status, retain native diagnostics, and recover a
pending restart from the installed manifest. The [seasonal source record](docs/seasonal-source.md)
documents the original Antigravity renderer and its December 2026–January 1,
2027 date window. Seasonal touches can be switched off in theme settings.

![Prism conversation in DeepSeek Harness](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-chat.jpg)

| Models & reasoning | Cache details | Compact commands |
| :---: | :---: | :---: |
| ![Expanded models and effort slider](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-models.jpg) | ![Compact cache readout](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-cache.jpg) | ![White localized add menu](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.4/docs/images/prism-add.jpg) |

<a id="install"></a>

## Install and keep up to date

1. Download [dsh-obsidian-prism-0.0.4.tgz](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.4/dsh-obsidian-prism-0.0.4.tgz).
2. In **Harness → Plugins → Add Plugin**, choose the file or paste its download URL, then enable **Prism Theme**.
3. Open **Settings → Prism Theme** for appearance and companions. Update cards in both plugin details and theme settings check GitHub automatically; select **Install update** to upgrade in place. If an older release's button fails, paste this release's download URL into the native **Add Plugin** dialog once; keep your existing installation and settings.

Verified with **Harness 0.2.2-rc.5**. Declared compatibility: `>=0.2.2-rc.5 <0.3.0`. Harness owns profile settings and reports whether a refresh or restart is required. [Installation details](docs/installation.md) · [SHA-256 checksums](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.4/SHA256SUMS.txt)

## Develop the plugin

This repository contains the standalone plugin source, its assets, and its tests. An existing Harness provides the host application.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

Node.js 24+ and pnpm 11.7.0 are required. [Development and testing](docs/development.md) · [Verification record](docs/verification.md)

<a id="credits"></a>

## Upstream and license

**DSH Obsidian Prism is an independently maintained adaptation**, not an official release of either upstream project.

| Project | Relationship |
| --- | --- |
| [RMvdesi / Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) | Original visual design, optical effects, pixel artwork, and companion stage. Retained code and artwork keep their GPL-3.0-only attribution. |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | Host application and native plugin interfaces. Harness is installed separately; its application source is not part of this plugin repository. |
| Google Antigravity | The original seasonal snow routines, identified separately in the [source record](docs/seasonal-source.md) and [notices](THIRD_PARTY_NOTICES.md). |
| **This repository** | Harness integration, persistent effects and companions, native layout and telemetry, and the GitHub update channel. |

[GPL-3.0-only](LICENSE) · [Modification and source notices](NOTICE) · [Original upstream notice](NOTICE.upstream) · [Third-party credits](THIRD_PARTY_NOTICES.md) · [Retained Harness MIT notice](LICENSE.harness)
