# Upstream adaptation and settings status

English · [简体中文](adaptation.zh.md)

The December 7, 2026 source audit is pinned to [Obsidian Prism 1.0.9-beta.7](https://github.com/RMvdesi/obsidian-prism/tree/d6c4d93f2dfc1dbb1ece0c7f18869b495389a1d5).
All **81 upstream configuration keys** are classified exactly once in the [machine-readable ledger](upstream-coverage.json), with implementation and evidence paths. Portable features are implemented; seven Antigravity-specific keys have explicit [native host boundaries](host-capabilities.md). Complete Antigravity runtime parity is not claimed.

This pass reviews 23 additional commits after the previous `fb2484d` audit. The 81-key configuration blob is unchanged from beta.5. Portable changes are carried into native session-switch cancellation, bounded translation and usage caches, detached-node cleanup, viewport animation tracking, non-destructive asynchronous decoding hints for large static images, and idle optical backing-store release. Native sessions, drafts, archives and pane tabs retain Harness ownership; Antigravity-specific archive/process/Dock changes are recorded against the host boundaries.

This is an updated source audit; existing release tags and downloads remain unchanged. The integration target is Harness **0.2.2-rc.5**; this repository contains only the standalone plugin.

## Feature coverage

| Area | Native behavior | Evidence |
| --- | --- | --- |
| Palettes, motion and optical effects | Original choreography, budgets and scenes; white Crystal surfaces; theme-tinted native DeepSeek animation with unchanged timing. | Settings, controls, resilience and six exact-snapshot conversation switches. |
| Navigation and reading | Left-aligned compact new chat; hover/focus project actions; fixed app navigation and heading; independent project scrolling; outline, code folding and interruptible tail navigation. | Sidebar, scroll, content and browser acceptance. |
| Companions and snow | Original roster, miniatures, habitats, stacking and seasonal renderer; visible unfocused windows retain painted pets. | Controls, smoke, lifecycle and isolated DS Bot 0.4.7 acceptance. |
| Models and effort | Native catalog/effort commits, memory, original crystal/starfield control and original 2D DOM / 3D periodic pickers. Legacy on keeps 3D; missing capacity is a dash. | Installed browse-without-selection, model/effort changes, Escape and reload. |
| Bubble and permission artwork | Retained Classic/Prism/Aura matrices and duotone SVG factory with reversible native markers and native confirmation. | Actual hover/reload, full-access confirmation and cleanup. |
| Fonts and appearance | Real native UI/terminal families and sizes, separate prose/code/panel sizes, upstream font import and sanitized backups. | Six installed checks including actual xterm measurements and JSON round trips. |
| Telemetry and bottle | Real speed/cache/context, metric choices, independent speed card, six block orders and original water/optical solver in an upright whale bottle. | Telemetry acceptance and Chromium moving-whale, motion-off, zero/unknown/critical capacity and narrow-layout checks. |
| Prompt enhancement | Original enhance/preview/restore runtime and prompt/output guards over native input actions. Shared endpoints, independent model/context settings, cancellation and draft/route conflict preservation. | Host regressions and installed real-editor replacement, restore, late-response preview, save/reload and teardown. Output is deterministic in tests. |
| Context guard | Original eight-second countdown, cancel, snooze/cooldown, scroll shield and redacted clean restart. Actual capacity/input/inbox/running facts protect native /compact submission. | Countdown plus unknown capacity, changed session, draft/reference/image, running and approval regressions. Installed threshold, unknown-capacity and real clean-restart draft checks; no real model compaction request. |
| Focus and host performance | Original reversible strict-focus guard and viewport animation observer with native selectors. Clicks, Tab, IME and trusted file drops remain native; active session indicators stay live. | Prototype restoration, offscreen pause/exemption and installed enable/edit/disable checks. Coalesced updates; no cross-device FPS promise. |
| Battery saver | Original charging guard pauses motion only at runtime and restores the latest saved baseline. | Unit and installed deterministic battery-signal checks, not a physical unplug test. |
| Local CSS | Original lexical sanitizer, bounded 256 KiB profile file, authenticated editor, conditional saves and enabled/visible-only polling. | Real composer styling, reload, external file update, stale conflict and complete disable cleanup. |
| Translation, wallpaper and prediction | Retained profile/proxy/workbench controls, actual local image/video wallpaper and native draft prediction acceptance. | Settings/services, peer-window synchronization and disposal regressions. |
| Projects, Chat and DS Bot | Native project partitions and distinct Chat permissions; DS Bot retains horizontal input and voice controls with snow/pets/background, without added Prism telemetry. | Create/assign/reload/permission and isolated DS Bot new/draft/empty/narrow checks. |
| Links and updates | Native default internal/external destinations, white guide/titlebar, quiet focus and no recent history; Stable/Beta discovery, explicit install, opt-in idle installation and awaiting-restart state. | Browser, release/scheduler and installed channel/settings acceptance. Published assets are immutable. |

## File intake and draft ownership

Real Windows Explorer acceptance covers **eight OLE drops**: new/existing chat × composer/conversation × text/image, with **strict input focus enabled** throughout. Every event is trusted and carries a native path. Images produce painted previews and exactly one new normalized Host attachment object; text files become semantic reference chips without duplicate uploads. The reference-bearing draft survives route return and a **complete isolated Electron application restart**. All ten checks finish with zero page errors. The independent Chromium eight-drop matrix also passes.

## Verification standard

The settings runner exercises **48 segmented groups** through the real native form. Selected-state checks are supplemented by actual layout, renderer, font, input, service, persistence and teardown assertions. The ledger inventory test alone is not runtime proof.

See [verification](verification.md) for results and [development](development.md) for commands. Tests use synthetic profiles and deterministic output; the daily profile and installed application files are not changed. Windows evidence does not establish macOS/Linux desktop behavior or universal performance.
