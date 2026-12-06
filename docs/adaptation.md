# Upstream adaptation and settings status

English · [简体中文](adaptation.zh.md)

This record describes the **v0.0.6** adaptation. Previous release archives and
tags are unchanged. It distinguishes verified behavior from upstream
capabilities that need a different host interface.

The unreleased follow-up retains upstream `userBubbleStyle` and
`permissionIconTone`, including the original Prism/Aura token matrices and
two-tone SVG factory. Native message and permission nodes are decorated
reversibly; selection, confirmation and editing remain owned by Harness.
Installed-host acceptance has passed. This source also adds hover/focus project
actions, disables dependent settings while their parent is off, and repairs
the context card's `/compact` action for the native contenteditable editor.
These changes are not in the published v0.0.6 package.

Seven sidebar checks verify the compact left-aligned new-chat row, project
actions hidden at rest, hover/keyboard reveal without geometry changes, native
search and fixed navigation while only the project/session tree scrolls. Touch
devices retain visible project controls. Bubble and permission acceptance
checks actual hover/reload effects, native full-access confirmation and cleanup.

Eight trusted Chromium drops use real disk text/PNG files over conversation and
composer areas in new and existing chats. All eight native upload responses
return 200, exactly once per drop, followed by preview and removal. This proves
the browser-to-upload path; **the reported Explorer-to-Electron OLE failure is
still under investigation** and is not recorded as resolved.

The comparison uses [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism)
at [`f9294d6`](https://github.com/RMvdesi/obsidian-prism/tree/f9294d6bb617ed45a1830b441ac5e1ca2795d6b7)
(upstream README: 1.0.9-beta.4), inspected on December 5, 2026.
Optical and companion source pins are retained separately in [NOTICE](../NOTICE).

## Functional coverage

| Upstream area | Harness behavior in this source | Evidence / limit |
| --- | --- | --- |
| Dark and daylight palettes, accent, corners, ambient light | Retained controls and shared optical code. Crystal uses the requested white main and near-white sidebar; Alabaster remains warm. | Token/schema/controller regressions; native settings save and root synchronization. This intentionally differs from upstream's blue-gray Crystal surfaces. |
| Motion, performance budgets and frame limits | Retained motion levels, OS reduced-motion handling, scene presets and frame budgets. | Controller tests; native settings; visible native scroll motion and cancellation. Upstream's 300Hz performance figure is not a measurement of this port. |
| New-chat glyphs and horizon | Licensed upstream choreography. Existing-chat switches retain the same canvas, snapshot and actors. | Six-switch installed acceptance and lifecycle tests. |
| Native DeepSeek whale | Original Harness click-to-play canvas and timing, tinted by the active theme accent; suppressed when motion is off. | Actual painted-pixel assertion and a capture during the finite animation. It is separate from the Prism glyph field. |
| Main companions, miniatures, habitats and casting | Retained licensed roster, sprites, interactions and scenery. Visible unfocused windows keep painted companions. | Installed roster/scenery, pointer/keyboard/stacking and visible-blur checks; roster and rig unit suites. |
| Models and reasoning effort | Native provider catalog plus retained starfield/crystal effort control and effort memory. An optional original periodic keyboard includes WebGL and its Canvas 2D fallback; model choices go through the native directory. | Installed keyboard opening, actual model then effort selection without closing, Escape and native menu/preview checks. Provider/model IDs remain opaque; no invented benchmark scores. |
| Usage, cache, context and Home Studio | Native samples and compact speed/cache cards. The context bottle directly adapts upstream `vial-core.js`, preserving its real shallow-water physics and glass renderer with Deepy artwork. Missing capacity remains explicit. | Native cards, physical-solver tests and real Chromium rendering. No invented provider quotas or 512k capacity. |
| Thought, title and tool-summary translation | Local translation service, profiles, proxy settings, optional title/tool flags, two presentation modes and cache controls. | Service/concurrency tests and installed native reasoning disclosure using a deterministic translation response. Live third-party translation endpoints are not exercised. |
| Prompt predictions | Real native active-session context and Lexical acceptance, with service-owned configuration and cache lifecycle. | Installed suggestion/accept/off-on checks; deterministic prediction response. |
| Local image/video wallpaper | Read-only local media, opacity, blur, dim, fit, independent conversation scrim and pause-on-blur. Presentation edits preserve the existing decoder. | Real PNG/WebM installed tests, measured scrim, follow-theme reset, reload/off-on and peer-window updates. |
| Workbench and reading tools | Native projects, permissions, tools and slash commands remain host-owned. Optional navigation folding, real placeholder changes, sticky/manual code folds, outlines and return-to-tail motion are adapted. | Native shell/scroll/content acceptance and workbench regressions. |
| Browser, files and inline diff | Native browser/tool tabs and link destination preference; plugin file and diff viewers remain deferred modules. The start page has no recent-history feature. | Native guide/link checks and viewer/service tests. Native host tab availability determines the tools shown. |
| Languages, fonts, configuration | Nine Prism locales, native prose/code font overrides, sanitized JSON backup/restore and actual-version download names. | Installed locale/font/backup checks; schema/import/concurrency tests. Font availability remains OS-dependent. |
| Project partitions and Chat/Code | Optional three-level native project grouping and a separate Chat organization. Chat projects create distinct native sessions with their selected read-only/project-write permission, without changing Code sessions. | Installed create/assign/reload, distinct session/permission, mode switching and feature-off restoration; normalized bounded JSON storage. |
| DS Bot coexistence | Keep DS Bot's horizontal native input and voice controls, with snow, background and companions. Prism does not add metrics inside the DS Bot input. | Installed DS Bot 0.4.7: new Bot, draft, empty draft, 390px geometry and painted pets after visible blur. |
| Updates | Stable/Beta discovery, explicit native installation and optional automatic installation while all sessions are idle. Shared retry, channel fences and pending-restart state; no automatic application restart. | Controller/scheduler tests, installed channel persistence and live GitHub checks. Automatic installation is opt-in and checks visibility/activity again immediately before writing. |
| Sidebar scrolling | Brand, new-chat action, registered app navigation, project heading and footer stay fixed. Only the native project/session tree scrolls. | Installed browser test adds temporary synthetic rows, wheels inside the list and asserts that only its native list scrollport changes; no session or project data is written. |

## Settings fixes in this adaptation

The follow-up installed settings runner exercises **42 segmented groups** through the
actual native form. Selection/save checks are supplemented by behavior checks
for compact row geometry, Lexical placeholders, the three home layouts, native
whale pixels, reasoning translation, all nine locales and font presets.

Separate installed runners cover roster/scenery choices, presets, seasonal
lifetime, custom fonts and JSON round trips; real local image/video rendering;
prompt acceptance; peer-window service configuration; smooth versus instant
tail navigation and Studio focus return. Unit tests cover invalid input,
conflicts, remounts, stale reads and disposal. Passing a selected-state check
alone is not treated as proof of visual or service behavior.

The fixes include native body-level font variables, an early-save revision
race, synchronization of every mounted settings store, local media layer
placement, decoder preservation and service refresh in windows that never open
settings. Native quota controls without a data source are not shown.

Upgrade completion distinguishes a failed package transaction from an exact
package that Harness installed but could not hot-enable over its already-loaded
client. The native result must confirm the target bundle and version, a changed
package and an `enable` failure; that case is shown as awaiting restart. A
non-changing activation failure retains its native error.

## Remaining upstream differences

The pinned upstream `config.example.json` has 76 top-level keys. The current
Harness core schema has 61. An absent key does not automatically mean a missing
user feature: some are internal or owned by Harness. The rows below classify
the remaining keys and keep unported behavior visible instead of presenting it
as supported.

| Capability | Current state |
| --- | --- |
| Antigravity model menus | The original periodic keyboard and its fallback are retained. The ordinary two-dimensional selector remains the native Harness provider/model menu. Reserved upstream keycaps are not advertised as installed providers. |
| Antigravity quota forecasts and process attribution | The required provider quota/process samples are not present in the verified Harness projection. The cards report available native facts only. |
| Prism Dock: `themeId`, `showDownloadableContent`, `hiddenDockTabs`, `prismDockPinned`, `sidePanelVerticalTabs` | The upstream Dock uses an Antigravity sidecar and extension-panel hooks. This adapter uses the native Harness plugin manager and right panel; equivalent Dock ownership/layout APIs have not been verified. These settings are not exposed. |
| Prompt enhancer: `promptEnhancer` | The local adapter provides native session-aware suggestions, not the upstream profile/model rewrite workflow. An equivalent native model invocation and control have not been implemented. |
| Context guard: `contextGuard`, `compactThreshold` | No guard control is exposed. Capacity can be absent from native model samples, so the context view reports that absence and does not invent a threshold. |
| Telemetry presentation: `telemetryMetrics`, `telemetrySpeedCard`, `telemetryCardOrder` | Native speed, cache and context cards use a fixed compact layout. User-selected metrics and card ordering are not yet ported. |
| UI and terminal typography: `themeOverride`, `uiFontSize`, `uiFont`, `uiFontCustom`, `terminalFont`, `terminalFontCustom` | Native Harness appearance settings own the app-wide theme/font surface; Prism controls conversation and code fonts. The native theme service exposes `setFontFamily` and `setFontSize`, and its terminal observes theme snapshots; equivalent interfaces exist, but the upstream per-Dock controls have not yet been mapped to them in Prism settings. |
| Custom CSS: `customCss` | Arbitrary user CSS editing is not exposed by this adapter. |
| Storage guard: `storageGuard` | The upstream guard operates on Antigravity storage and archive state. Harness owns its profile/session storage; no equivalent guard is implemented here. |
| Archive on application exit: `autoArchiveOnExit` | The verified native API has no application-exit archive hook. Use Harness's native archive action; disabling the theme does not archive sessions. |
| Internal theme metadata: `configVersion` | Upstream migration metadata has no user-facing feature equivalent; Harness owns plugin-config persistence and migration. |
| Antigravity CDP injection and extension iframe propagation | Host-specific infrastructure is replaced by native Harness plugin slots/tokens. It is not copied into the plugin or represented by nonfunctional controls. |

See [verification](verification.md) and [development](development.md) for exact
test coverage, reproducible checks and platform limits. These differences are
not a claim of complete Antigravity runtime, Dock, or process-data compatibility.
