<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/readme-banner.svg" width="100%" alt="Obsidian Prism — a little light, a little company">
</p>

<div align="center">

<img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/assets/icon.svg" width="88" alt="Prism whale">

# DSH · Obsidian Prism

**Soft light, pixel companions, and room to focus.**

An optical theme for **DeepSeek Harness**: a continuous horizon, a small companion stage,<br>and carefully adapted native controls, with updates inside your workspace.

[English](README.md) · [简体中文](README.zh.md)

<p>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.36"><img src="https://img.shields.io/badge/release-v0.0.36-526EF0?style=flat-square" alt="Release v0.0.36"></a>
  <a href="docs/installation.md"><img src="https://img.shields.io/badge/Harness-0.3.0--rc.2-1688BC?style=flat-square" alt="Harness 0.3.0-rc.2 integration target"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-667085?style=flat-square" alt="GPL-3.0-only"></a>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml"><img src="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml/badge.svg" alt="Plugin checks"></a>
</p>
<p>
  <a href="#experience"><img src="https://img.shields.io/badge/appearance-light%20%26%20dark-7570C9?style=flat-square" alt="Light and dark appearance"></a>
  <a href="#install"><img src="https://img.shields.io/badge/updates-native%20installer-249C80?style=flat-square" alt="Native in-place updates"></a>
  <a href="https://github.com/RMvdesi/obsidian-prism"><img src="https://img.shields.io/badge/built%20upon-RMvdesi%2Fobsidian--prism-3D78C4?style=flat-square" alt="Built upon RMvdesi/obsidian-prism"></a>
</p>

[Releases](https://github.com/daniei-chen/dsh-obsidian-prism/releases) · [Install & update](#install) · [What's new](#v0036) · [Credits](#credits)

</div>

> Built upon [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) by [@RMvdesi](https://github.com/RMvdesi), licensed under [GPL-3.0](LICENSE). This independently maintained Harness adaptation preserves the upstream attribution chain in [NOTICE](NOTICE), [NOTICE.upstream](NOTICE.upstream), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

<a id="experience"></a>

![Prism home with its horizon and pixel companions](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-home.jpg)

Static appearance preview from the published v0.0.17 assets.

## A calmer place to work

| | Included in the plugin |
| --- | --- |
| **Light that stays with you** | Glyph ripples on a new chat, a soft horizon after sending, and a continuous glow across existing conversations. |
| **Companions with memory** | Pixel companions keep their positions, interactions, and towers when you switch chats. |
| **Seasonal touches** | The original Antigravity snow renderer adds flakes and a snowy composer edge during its official holiday window. |
| **Native controls** | Projects, permissions, tools, provider models, and reasoning levels stay under Harness control. |
| **Clear telemetry** | Separate speed, cache-hit, and context cards show recorded values, with missing capacity stated explicitly. |

![Prism conversation in DeepSeek Harness](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-chat.jpg)

<details>
<summary><strong>A closer look · models, telemetry, commands, and the browser</strong></summary>

| Models & reasoning | Cache details | Compact commands |
| :---: | :---: | :---: |
| ![Expanded models and effort slider](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-models.jpg) | ![Compact cache readout](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-cache.jpg) | ![White localized add menu](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-add.jpg) |

![Native browser start page](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-browser.jpg)

</details>

<a id="v0036"></a>

## What's new in v0.0.36

- Moving sessions between workspace groups checks the destination and running state first; batch moves are preflighted before commit while Harness keeps session, route, and permission ownership.
- Thought translation now applies request deadlines, cancellation cleanup, and final output cleanup so hidden `<think>` text does not leak into translated results. Language and proxy endpoints follow the pinned upstream validation rules.
- File previews add XHTML handling, external protocol checks, stream disposal, and retries for transient file locks. Human-readable errors are redacted and retryable.
- Native sidebar completion, workbench code navigation and folding, Home Studio usage states, and mascot typing and scroll interactions are improved.
- Workshop gallery filtering, video fallback, and scene settings move closer to upstream while Harness retains native browser and conversation ownership.

[Release notes and integration scope](docs/releases/v0.0.36.md#integration-status)

<a id="v0035"></a>

## What's new in v0.0.35

- Settings wait for a confirmed Harness snapshot, show localized loading or recovery status, and never write the temporary disabled default over saved values.
- Prism controls become read-only when the Host says the profile cannot be edited; a confirmed disabled preference stays disabled.
- Wallpaper opacity, blur, dim, and conversation-overlay sliders preview in the current window and save once when committed.

[Release notes and integration scope](docs/releases/v0.0.35.md#integration-status)

<a id="v0034"></a>

## What's new in v0.0.34

- In regular chats the horizon now shines softly through the restyled composer. It returns when you leave a fullscreen browser tab.
- Drag wallpaper opacity for a local preview. Release to save once or return to the starting value to skip saving.
- Compare default and current values in Modified only. Reset the native theme without changing the Prism palette.
- Import supported theme preferences from a Dock export. Hover or focus the light-theme pause notice to keep it visible.
- Update cards, auto-compact thresholds and profile actions now use all nine interface languages.

[Release notes and integration scope](docs/releases/v0.0.34.md#integration-status)

<a id="v0033"></a>

## What's new in v0.0.33

- The bottom glow returns automatically if its canvas detaches or if the WebGL context is lost while switching chats.
- The effort slider’s color boundary lines up with the knob at every level. A highlight follows the pointer around the crystal rim.
- Search can take you to the switch that enables a disabled sidebar or composer setting.
- If a Workshop video falls back to its cover, the original artwork stays selected in the gallery.

[Release notes and integration scope](docs/releases/v0.0.33.md#integration-status)

<a id="v0028"></a>

## What's new in v0.0.32

- Press `/` in Prism settings, move through matches with the arrow keys and press Enter to focus a control. IME composition keeps the current page in place.
- Refine the caret, rim lighting and effort crystal while keeping the native editor and model menu.
- Keep Home Studio statistics in sync with the current workspace.

[Release notes and integration scope](docs/releases/v0.0.32.md#integration-status)

<a id="v0027"></a>

## What's new in v0.0.27

- Choose a companion preset in Workspace. Undo a dismissal within eight seconds. If Star Tavern cannot load, you can still edit individual companions.
- Toggle visual accents together and preview aura strength and bubble materials. Switching the font and CSS group preserves the current CSS draft.
- Pulse keeps at least one visible metric when editing the list.

[Release notes and integration scope](docs/releases/v0.0.27.md#integration-status)

<a id="v0026"></a>

## What's new in v0.0.26

- Check Bond progress in Workspace and press Enter to open the Codex. Star Tavern keeps animating on blur and pauses at 80% coverage.
- Service settings show the translation, suggestion and enhancement accounts separately. Save drafts before switching profiles and filter fetched models locally.

[Release notes and integration scope](docs/releases/v0.0.26.md#integration-status)

<a id="v0025"></a>

## What's new in v0.0.25

- Each translation service can have its own model. Save multiline instructions separately with Ctrl/Cmd+S. Clearing translations refreshes connected windows.
- Diagnostics distinguish listed models, missing listings, empty catalogs and access issues. Use Send Test to verify a translation.
- Switching update channels starts a fresh check and ignores late results. Enhancer settings preserve edits in other windows.

[Release notes and integration scope](docs/releases/v0.0.25.md#integration-status)

<a id="v0024"></a>

## What's new in v0.0.24

- **Reasoning effort.** The label shows the selected level immediately. As the knob settles, tick colors, fill opacity and star speed follow its position frame by frame.
- **Custom CSS.** Set separate fonts for the interface, chat and code in `custom.css`. A late reload can no longer undo a newer editor save.
- **Project partitions.** Create a partition as you move a project, reorder partitions and search folded groups. Clearing the search restores your previous folds.
- **Chat tools.** Chat uses the tool list for its own scope on Harness 0.3.0-rc.1 and rc.2. If that list is unavailable, Chat blocks tool calls until it can check them again.
- **Prompt enhancer.** Enter a model ID or fetch the selected endpoint’s catalog on demand. If a pinned endpoint becomes unavailable, Prism stops instead of sending the draft to another service. Connection tests use a fixed message and exclude your draft and chat history.

[Release notes and integration scope](docs/releases/v0.0.24.md#integration-status)

<a id="v0023"></a>

## What's new in v0.0.23

- Each model remembers its last supported reasoning level. Low, High and Max use matching colors on the slider, in the menu and beside the composer. Drag to preview; release to apply once.
- Stars change speed without starting over. Moving the pointer away keeps them animated; measured window coverage of 80% pauses them.
- The native sidebar gains shell selection, tab numbering and smoother tab switches. Suggestion profiles keep their model lists separate, and duplicating a profile leaves its key behind.

[Release details and verification](docs/releases/v0.0.23.md#integration-status)

<a id="v0020"></a>

## What's new in v0.0.20

- Harness 0.3.0-rc.1 and rc.2: update checks use the new plugin manager contract. The duplicate Inspector shortcut is hidden while the theme is active.
- Low, High and Max use consistent colors on the slider, active model and composer. Sidebar shortcuts move the chat and composer together.
- Hold a telemetry section to reorder it, or open the gear to adjust metrics. The wallpaper gallery separates Workshop media and scenes.
- Ghost suggestions protect input, IME and existing drafts, rejecting stale replies after disable.
- Stable-column sidebar motion adds chat/composer translation while the native grid and resource panes retain ownership.

[Source, verification and package details](docs/releases/v0.0.20.md#integration-status). Existing layout, artwork and motion policy remain. The full upstream migration continues; `completeParity:false`.

<a id="v0019"></a>

## What's new in v0.0.19

**v0.0.19: caret, menu and streaming-motion adaptation.** The pinned-fixture full check passes 173 files / 2,103 tests; the same 18 JavaScript files pass 88 installed functional checks. [Validation and package details](docs/releases/v0.0.19.md#integration-status).

- **Micro-interactions follow the intended control.** Delegated events resolve the nearest icon/control, press springs exclude native model, permission, send/stop and session controls, and button geometry is read before icon animation writes.
- **Focus and theme changes keep one owner.** Completion handling follows the current composer's visible suggestions or linked portal, and Stop is distinct from Send. Native theme reveals gain bounded cleanup and cancellation settlement while Harness owns the preference.
- **Caret geometry follows native selection.** Reference chips, line breaks, scroll/border offsets and device-pixel snapping receive focused parity work. IME composition or unusable selection restores the native caret; retired callbacks and disabled overlays release their effects.
- **Stream effects follow live prose.** Native response markup joins the ink path, existing text is snapshotted before highlighting appended ranges, and pending batches, highlights and timed fallbacks retire on disable/detach. Completion accents target the native composer and diff headers.
- **Animated icons gain the right rail.** Shared DOM/React descriptors and motion states add `panel-right`, with safer alias and absent-attribute handling. The actual native right-panel toggle now uses the right rail and still opens the native resource guide.
- **Context menus respect native controls.** Selected quotes, copy, keyboard navigation, draft preservation and stale-menu cleanup are covered. Editors, links, model menus and resource panes retain native actions; commands appear only when the native catalog exposes them.

Harness keeps ownership of input, sessions, models, permissions, layout and UI/terminal resources; the pale sidebar, white chat and companion artwork remain. Exact sidebar FLIP stays partial, `completeParity:false` remains, and the full-source audit is incomplete. [v0.0.19 source, evidence and integration status](docs/releases/v0.0.19.md)

<a id="v0013"></a>

<a id="v0018"></a>

## What's new in v0.0.18

- **Reading stays in its conversation.** Alt+ArrowUp/Down yields to native editors, controls and dialogs. Middle-button reading respects nested readers and cancels when its conversation changes.
- **Snow follows real edits.** Equal-length replacements and IME commits trigger the typing effect; unchanged notifications and the duplicate event after a commit do not repeat it. The original seasonal renderer and same-canvas recovery remain.
- **Custom fonts are more reliable.** Font names are validated consistently, local choices are filtered and deduplicated, and empty custom code input keeps the native default. Existing presets, ligatures and independent UI/terminal preferences remain.
- **Battery saving and reduced motion cooperate.** Late battery replies cannot disturb a newer probe, cleanup respects current settings, and theme transitions follow the active reduced-motion policy. Pointer exit, blur and idle still leave ambient motion running.
- **Bond keeps pending progress.** Failed saves retain retryable XP, and progress shown in open companion views refreshes before level/discovery feedback.
- **Performance controls clean up together.** Media hints and animation controllers follow the same enable/disable lifetime, preserving later native edits and rejecting stale callbacks.
- **Bubbles and icons keep their scope.** User bubbles stay on user messages; reused permission icons shed stale decoration while native meanings and confirmation remain authoritative.

Harness keeps ownership of input, sessions, models, permissions, layout and UI/terminal resources. Exact sidebar FLIP remains partial, and `completeParity:false` remains. [v0.0.18 notes and validation status](docs/releases/v0.0.18.md)

<a id="v0017"></a>

## What's new in v0.0.17

- Gallery images release their source outside the visible range, and reload on return; four slots cover asynchronous decoding as well as loading.
- Snow detaches cleanly when its composer is unavailable, then resumes on the same canvas. Pointer exit, blur and idle still continue motion.
- Settings search reuses mounted metadata, tracks conditional controls and clears focus highlights on close. Native telemetry feeds the vial's actual segments; translation setting changes retain the old readable result until replacement.
- Local HTML previews gain server-enforced isolation; damaged wallpaper files are preserved. Language aliases and semantic colors are expanded while native resources and the custom layout remain owned by Harness. [v0.0.17 notes](docs/releases/v0.0.17.md)

<a id="v0016"></a>

## What's new in v0.0.16

- Snow and ambient motion continue when the pointer leaves, focus changes or input is idle. Windows pauses at 80% measured window coverage or when minimized, then resumes when visible.
- Wallpaper director and legacy recipe integration now include static parallax, performance-mode grain, native busy throttling for live scenes, exposure precedence and historical artwork resets.
- Shared DOM observation adds cached sizes, detached-target cleanup, and drain/discard/replay of captured records. [v0.0.16 notes](docs/releases/v0.0.16.md)

<a id="v0015"></a>

## What's new in v0.0.15

- Legacy wallpaper slots retain independent artwork, presets and framing through sparse edits, reset and reload. Workshop videos keep their Steam identity and can reuse matching recordings.
- Live palette sampling recovers after black startup frames and resets correctly when the scene changes. Built-in atmosphere and seasonal snow share native activity and size observation.
- Native new-session navigation completes both pet transition phases while retaining the actors and canvases. [v0.0.15 notes](docs/releases/v0.0.15.md)

## What's new in v0.0.13

- The wallpaper gallery adds authorized local Workshop videos and scene covers, per-artwork framing, comparison preview and optical presets. Mica, WebGL depth, video recovery and Light pause work through native settings.
- Companions keep their actors and canvases across new sessions. Seasonal snow sheds particles based on sampled coverage and wakes from idle on keyboard or pointer activity.
- Telemetry reads settled native session usage and shows partial subtask coverage. Browser, sidebar and terminal controls stay native to Harness.

[v0.0.13 release notes](docs/releases/v0.0.13.md) · [Settings and compatibility](docs/adaptation.md) · [Verification](docs/verification.md)

<a id="v0012"></a>


## What's new in v0.0.12

**More of Prism 1.0.9-beta.10 adapted for the native Harness UI.** The settings add upstream optical controls, two companions and a smoother native theme transition while Harness keeps ownership of its browser, tabs and sidebars.

- **Optical wallpaper controls.** Built-in and local backgrounds gain the portable upstream stage, color mood, focal point, adaptive tint, film grain and readability controls, with persisted native settings.
- **Codex and Bond companions.** Lazy-loaded companion panels, winter details and hop transitions join the existing pixel stage without replacing native navigation.
- **Native controls follow live state.** The conversation menu shows only commands registered for the active session; optional terminal titles follow public native metadata. Turkish host chrome uses a bounded exact-match dictionary.
- **Smoother native appearance.** The light/dark control uses a circular reveal and follows reduced-motion and performance settings. Existing browser and sidebar owners remain in place.
- **More reliable adaptation.** Chat policy cancellation, keyboard focus, session changes and wallpaper lifecycle handling receive additional regression coverage.
- **Find any setting.** Search by localized title or key across Prism settings, show only changed rows and reset one field to its native default.
- **Periodic model details and telemetry.** Both native renderers use the upstream nine-language detail pack; live context, cache and speed reach the picker only when the same session has real native samples. Unknown capacity stays unknown.

The release includes 15 independently loaded optional chunks. [v0.0.12 release notes](docs/releases/v0.0.12.md) · [Previous v0.0.11 notes](docs/releases/v0.0.11.md) · [Settings and compatibility coverage](docs/adaptation.md) · [Verification](docs/verification.md)

<a id="v0011"></a>

## What's new in v0.0.11

**Upstream adaptation through Obsidian Prism 1.0.9-beta.10.** This release brings the audited optics, Home Studio and native sidebar/Chat integrations into the published package.

- **Optics and scrolling.** Middle-button autoscroll, low-rate idle aura, geometry/reflection fixes and warm translation cache hydration preserve native input and content ownership.
- **Home Studio and Chat policies.** Pure/Spark snapshots keep independent instructions, exact tool/MCP grants and initial file permissions. Later native permission edits remain authoritative after restart.
- **Native sidebar tools.** Hide or restore individual guide entries and navigate existing tabs vertically. Switching tabs preserves native autofocus; keyboard navigation handles closing tabs and Escape.
- **Read-only log statistics.** Load current-session-file sizes on demand, with a 30-second cache and explicit refresh. Pending or failed refreshes retain the last successful data and sample time.
- **Runtime isolation and verification.** Fourteen deferred modules load independently. Actual native MCP/PTC paths, terminal input, narrow layouts and storage response recovery have recorded acceptance coverage.

Upgrade through the native update card; profile settings are retained. Optional idle installation remains off by default.

<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.11/docs/images/prism-context-bottle.png" width="284" alt="Actual context bottle with an explicitly synthetic half-full sample">
</p>

[v0.0.11 release notes](docs/releases/v0.0.11.md) · [Settings and compatibility coverage](docs/adaptation.md) · [Visual review](docs/design-qa.md) · [Verification](docs/verification.md)

The [implementation audit](docs/upstream-audit.md) and [native Chat policies](docs/chat-policies.md)
describe the released behavior. [Native boundaries](docs/host-capabilities.md) retain
explicit limits for dynamic tab titles, full-screen sidebar integration, global hook
isolation, unattributed tool aliases, the absent built-in image provider and exit
archiving. Log statistics exclude attachments and obsolete file generations.

The bottle image uses a declared test capacity to show the water level. Real
readouts depend on native samples. Antigravity quota/process data and an
application-exit archive hook are unavailable through the verified Harness API;
these differences are documented rather than exposed as working settings.

<a id="install"></a>

## Install and keep up to date

1. Download [dsh-obsidian-prism-0.0.36.tgz](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.36/dsh-obsidian-prism-0.0.36.tgz).
2. In **Harness → Plugins → Add Plugin**, choose the file or paste its download URL, then enable **Prism Theme**.
3. Open **Settings → Prism Theme** for appearance and companions. Update cards at the top of plugin details and theme settings check GitHub automatically; select **Install update** to upgrade in place.

**Install the `.tgz` directly; do not select a manually extracted directory.** For `ENOENT`, missing `lib/index.js` or `locale`, reinstall from the release URL in **Add Plugin**, then **fully quit and reopen Harness**. Keep your chats and profile settings. The [missing-file recovery steps](docs/installation.md#missing-package-files) were verified in an isolated v0.0.9 installation.

Automatic installation is optional and off by default. Enable it in Prism
settings to install while all sessions are idle; select Stable or Beta there.
Harness reports whether the installed update needs a refresh or restart.

**Coming from v0.0.1 or v0.0.2?** If the old update button fails, paste the download URL of a published archive into **Add Plugin**. Keep the existing installation and profile settings. Since v0.0.4 the plugin explicitly declares the Remote service needed by its update card; published older clients cannot acquire that declaration retroactively.

Integration target: **Harness 0.3.0-rc.2**. Declared compatibility: `>=0.2.2-rc.5 <0.3.0 || 0.3.0-rc.1 || 0.3.0-rc.2`. Harness owns profile settings and reports whether a refresh or restart is required. [Installation details](docs/installation.md) · [SHA-256 checksums](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.36/SHA256SUMS.txt)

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
